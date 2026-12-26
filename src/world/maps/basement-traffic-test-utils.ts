import { expect } from 'vitest';
import type { ActorDefinition, ActorSchedule, GroundPoint, VehicleProfile } from '../../contracts';
import { vehicleFootprint } from '../../vehicle/geometry';
import { profiles } from '../../vehicle/profiles';
import { ambientSchedules, scheduleForMode } from '../actor-schedules';
import { boxPolygon, DT, poseLearner } from '../actor-schedules-test-utils';
import {
  actorBoxes, actorPoses, createActorWorld, stepActors, type ActorBox, type LearnerState,
} from '../actors';
import { sandboxSpawn } from '../colliders';
import { floorPoseAt } from '../floor-profile';
import { polygonsOverlap } from '../footprint';
import { boxQuaternion } from '../oriented-box';
import { basementFloor, basementLayout } from './basement';
import { blockingColliders, colliderPolygon, verticalExtent, type AxlePose } from './layout-test-utils';

// Shared by the basement's traffic tests (basement-traffic*.test.ts, split so that they run in parallel).

export const garageEntries = ambientSchedules.garage;
const garageActor = (id: string): ActorDefinition => {
  const entry = garageEntries.find(({ actor }) => actor.id === id);
  if (entry === undefined) throw new Error(`No ${id} in the basement`);
  return entry.actor;
};
/** Round by the north aisle, straight through, and round by the cross aisle. */
export const longCar = garageActor('car-garage-long');
export const shortCar = garageActor('car-garage-short');
export const crossCar = garageActor('car-garage-cross');
export const garageCars = [longCar, shortCar, crossCar] as const;
export const garageTraffic: ActorSchedule =
  scheduleForMode({ kind: 'sandbox', environmentId: 'garage' }).schedule;

/** Off the map altogether. */
export const AWAY = poseLearner(profiles.sedan, 0, 300);

/** A learner standing on the basement's floor, tilted with it: at rest, or at a signed speed. */
export function learnerOnFloor(profile: VehicleProfile, x: number, z: number, yawRad: number,
  signedSpeedMps = 0): LearnerState {
  const { y, pitchRad } = floorPoseAt(basementFloor, x, z, yawRad, profile.wheelbaseM / 2);
  const parked = signedSpeedMps === 0;
  return {
    footprint: vehicleFootprint({ positionM: [x, y, z], rotation: boxQuaternion(yawRad, pitchRad) }, profile),
    headingRad: yawRad, signedSpeedMps, gear: parked ? 'P' : signedSpeedMps > 0 ? 'D' : 'R',
    parkingBrake: parked, indicator: 'off',
  };
}

export function learnerAtSpawn(profile: VehicleProfile): LearnerState {
  const { positionM: [x, , z], yawRad } = sandboxSpawn('garage', profile);
  return learnerOnFloor(profile, x, z, yawRad);
}

/** A learner with its rear axle at `pose` (see `manoeuvre`). */
export function learnerAtAxle(profile: VehicleProfile, { rear, heading }: AxlePose, signedSpeedMps: number) {
  const ahead = profile.frontWeightFraction * profile.wheelbaseM;
  return learnerOnFloor(profile, rear[0] + heading[0] * ahead, rear[1] + heading[1] * ahead,
    Math.atan2(-heading[0], -heading[1]), signedSpeedMps);
}

/** The one-way directions at a point of a car's line: two where it turns from one to the next. */
export function directionsAt(x: number, z: number): readonly GroundPoint[] {
  const directions: GroundPoint[] = [];
  if (z < -33.5) directions.push([1, 0]); // the street
  else if (z > 12) directions.push([-1, 0]); // the south aisle
  else if (Math.abs(x) < 17 && (z < -12 || (z > -5 && z < 4.5))) directions.push([1, 0]); // north, cross
  if (x < -17 || (z > -30 && x < -7 && x > -17)) directions.push([0, -1]); // the ramp up, the west aisle
  if (x > 17 || (z > -30 && x > 7 && x < 17)) directions.push([0, 1]); // the ramp down, the east aisle
  return directions;
}

/** Cars may drift across a lane at up to 2 degrees while they drive along it. */
const DRIFT = Math.sin(2 * Math.PI / 180);

export interface Run {
  /** When each actor got to the end of its route. */
  readonly finishedAtS: ReadonlyMap<string, readonly number[]>;
  /** Walkers that turned back or gave up, with the time. */
  readonly gaveUp: readonly string[];
  /** The most actors out at once: how many, when first, and which. */
  readonly peak: { readonly count: number; readonly atS: number; readonly ids: readonly string[] };
  /** The longest a due start had to wait. */
  readonly latestStartS: number;
  /** The longest each car stood still in one go. */
  readonly longestStopS: ReadonlyMap<string, number>;
}

/**
 * Steps the world, failing on any overlap, contact, car that moves against the one-way direction or
 * car that vanishes short of its end. The learner sees the actors as they stood a step ago; null
 * ends the run. `visit` sees every step; `once` ends the run when every actor is done.
 */
export function simulate(schedule: ActorSchedule,
  learnerAt: (timeS: number, seen: readonly ActorBox[]) => LearnerState | null, seconds: number,
  label: string, options: {
    readonly once?: boolean;
    readonly visit?: (timeS: number, boxes: readonly ActorBox[]) => void;
  } = {}): Run {
  let state = createActorWorld(schedule, 'realistic');
  const { entries } = schedule;
  const finishedAtS = new Map<string, number[]>(entries.map(({ actor }) => [actor.id, []]));
  const longestStopS = new Map<string, number>(entries.map(({ actor }) => [actor.id, 0]));
  const stoppedS = entries.map(() => 0);
  const gaveUp: string[] = [];
  let peak: Run['peak'] = { count: 0, atS: 0, ids: [] };
  let latestStartS = 0;
  let boxes: readonly ActorBox[] = [];
  let before = actorPoses(state);
  for (let i = 1; i <= Math.round(seconds / DT); i += 1) {
    const atS = i * DT;
    const previous = state.cursors;
    const learner = learnerAt(atS, boxes);
    if (learner === null) break;
    const result = stepActors(state, learner, DT);
    state = result.state;
    if (result.contactId !== null) {
      expect.fail(`${label}: ${result.contactId} touches the learner at ${atS.toFixed(2)} s`);
    }
    boxes = actorBoxes(state);
    if (boxes.length > peak.count) peak = { count: boxes.length, atS, ids: boxes.map(({ id }) => id) };
    for (let a = 0; a < boxes.length; a += 1) {
      for (let b = a + 1; b < boxes.length; b += 1) {
        const first = boxes[a]!, second = boxes[b]!;
        const dx = first.centerM[0] - second.centerM[0], dz = first.centerM[2] - second.centerM[2];
        // Two cars' corners are at most 5.2 m apart from their middles together.
        if (dx * dx + dz * dz < 36
          && polygonsOverlap(boxPolygon(first), boxPolygon(second))) {
          expect.fail(`${label}: ${first.id} and ${second.id} overlap at ${atS.toFixed(2)} s`);
        }
      }
    }
    // The place on the road, not the box's centre: that leans as the car tilts.
    const poses = actorPoses(state);
    entries.forEach((entry, k) => {
      const { actor } = entry;
      const [cursor, was] = [state.cursors[k]!, previous[k]!];
      if ('periodS' in entry && cursor.activeSinceS === atS) {
        latestStartS = Math.max(latestStartS, (atS - entry.startS) % entry.periodS);
      }
      const [from, to] = [before[k]!, poses[k]!];
      if (actor.kind === 'car' && from.visible && to.visible) {
        const [dx, dz] = [to.positionM[0] - from.positionM[0], to.positionM[2] - from.positionM[2]];
        for (const [x, z] of directionsAt(from.positionM[0], from.positionM[2])) {
          if (dx * x + dz * z < -DRIFT * Math.hypot(dx, dz) - 1e-9) {
            expect.fail(`${label}: ${actor.id} moves against the traffic at ${atS.toFixed(2)} s`);
          }
        }
        stoppedS[k] = cursor.speedMps < 0.05 ? stoppedS[k]! + DT : 0;
        longestStopS.set(actor.id, Math.max(longestStopS.get(actor.id)!, stoppedS[k]!));
      }
      if (cursor.detour !== null && was.detour === null && cursor.detour.aside === undefined) {
        gaveUp.push(`${actor.id} turned back at ${atS.toFixed(2)} s`);
      }
      if (!cursor.finished || was.finished) return;
      const end = (cursor.detour ?? state.paths[k]!).points.at(-1)!;
      const last = actor.path.at(-1)!;
      if (end[0] === last[0] && end[1] === last[1]
        && cursor.distanceM === (cursor.detour ?? state.paths[k]!).lengthM) {
        finishedAtS.get(actor.id)!.push(atS);
      } else if (actor.kind === 'car') expect.fail(`${label}: ${actor.id} vanishes at ${atS.toFixed(2)} s`);
    });
    before = poses;
    options.visit?.(atS, boxes);
    if (options.once && state.cursors.every(({ finished }) => finished)) break;
  }
  return { finishedAtS, gaveUp, peak, latestStartS, longestStopS };
}

/** Each actor once, at the given start. */
export const onceEach = (starts: readonly (readonly [ActorDefinition, number])[]): ActorSchedule => ({
  kind: 'ambient', entries: starts.map(([actor, startS]) => ({ actor, startS, periodS: 10_000 })),
});

/** Fails unless every car of the run got to its end once. */
export function expectAllOut({ finishedAtS }: Run, label: string): void {
  for (const [id, times] of finishedAtS) {
    if (id.startsWith('car-')) expect(times.length, `${label}: ${id} drives out`).toBe(1);
  }
}

/** How long after its start a car, alone, has driven `distanceM` of its route. */
export function driveTimeS(car: ActorDefinition, distanceM: number): number {
  let drivenM = 0, reachedS: number | null = null;
  let last: readonly number[] = [car.path[0]![0], 0, car.path[0]![1]];
  simulate(onceEach([[car, 0]]), () => (reachedS === null ? AWAY : null), 150, car.id, {
    visit: (atS, [box]) => {
      if (box === undefined) return;
      // Level distance, as the route is measured.
      drivenM += Math.hypot(box.centerM[0] - last[0]!, box.centerM[2] - last[2]!);
      last = box.centerM;
      if (drivenM >= distanceM) reachedS ??= atS;
    },
  });
  if (reachedS === null) throw new Error(`${car.id} never drives ${distanceM} m`);
  return reachedS;
}

/** One place, both ways round, a vehicle for each in turn so that every size stands somewhere. */
export type LearnerPlace = readonly [name: string, x: number, z: number, yawRad: number];

/**
 * 900 s of traffic with the learner stopped at a place, facing along it (way 0) and then against it (way 1), and
 * 300 s more once it has gone: everything it held comes out, and every actor makes a whole run.
 */
export function holdThenLeave([name, x, z, yawRad]: LearnerPlace, nth: number, ways: readonly (0 | 1)[] = [0, 1]): void {
  const vehicles = Object.values(profiles);
  for (const turned of ways) {
    const profile = vehicles[(nth + turned) % vehicles.length]!;
    const learner = learnerOnFloor(profile, x, z, yawRad + turned * Math.PI);
    const label = `${profile.id} ${turned === 0 ? 'along' : 'against'} the ${name}`;
    for (const { id, polygon } of blockingColliders(basementLayout).map((box) =>
      ({ id: box.id, polygon: colliderPolygon(box), extent: verticalExtent(box) }))
      .filter(({ extent: [low, high] }) => {
        const y = floorPoseAt(basementFloor, x, z, yawRad, 0).y;
        return high > y + 0.15 && low < y + 1.5;
      })) {
      expect(polygonsOverlap(learner.footprint, polygon), `${label} stands clear of ${id}`).toBe(false);
    }
    const { finishedAtS } = simulate(garageTraffic, (atS) => (atS < 900 ? learner : AWAY), 1200, label);
    for (const [id, times] of finishedAtS) {
      expect(times.filter((atS) => atS > 900).length, `${label}: ${id} once it has gone`)
        .toBeGreaterThanOrEqual(1);
    }
  }
}
