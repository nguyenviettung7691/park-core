import { expect } from 'vitest';
import type { ActorDefinition, GroundPoint, VehicleProfile } from '../../contracts';
import { vehicleFootprint } from '../../vehicle/geometry';
import { profiles } from '../../vehicle/profiles';
import { ambientSchedules, scheduleForMode } from '../actor-schedules';
import { DT } from '../actor-schedules-test-utils';
import {
  createActorWorld, stepActors, type ActorBox, type ActorPose, type ActorWorldState, type LearnerState,
} from '../actors';
import { collidersForEnvironment } from '../colliders';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { boxQuaternion, groundBelow } from '../oriented-box';
import { CARPARK_FLOORS_Y, carparkDownRamps, carparkLayout, carparkRamps } from './carpark';
import type { AxlePose } from './layout-test-utils';
import { away, runTraffic, type TrafficRun } from './traffic-test-utils';

// Shared by the car park's traffic tests (carpark-traffic*.test.ts, split so that they run in parallel).

export const [L0, L1, L2] = CARPARK_FLOORS_Y;
/** Yaw of a car heading +X, -X, -Z and +Z. */
export const EAST = -Math.PI / 2, WEST = Math.PI / 2, NORTH = 0, SOUTH = Math.PI;
/** Middles of the aisles, and of the ramp lanes. */
export const A_X = -5.9, B_X = 9.7, NORTH_Z = -19.6, SOUTH_Z = 19.6;
export const UP_X = -15.7, DOWN_X = 20.3;

export const entries = ambientSchedules.carpark;
const actorOf = (id: string): ActorDefinition => {
  const entry = entries.find(({ actor }) => actor.id === id);
  if (entry === undefined) throw new Error(`No ${id} in the car park`);
  return entry.actor;
};
export const TOUR_ID = 'car-carpark-tour', L1_ID = 'car-carpark-l1';
export const tour = actorOf(TOUR_ID), l1Car = actorOf(L1_ID);
export const tourIndex = entries.findIndex(({ actor }) => actor === tour);
export const l1Index = entries.findIndex(({ actor }) => actor === l1Car);

export const grounds = collidersForEnvironment('carpark').filter(({ kind }) => kind === 'ground');
/** Height of the floor at (x, z) of the deck or ramp about `nearY` high. */
export function floorAt(x: number, z: number, nearY: number): number {
  const y = groundBelow(grounds, x, nearY + 0.4, z);
  if (y === null || y < nearY - 0.6) throw new Error(`No floor at (${x}, ${z}) about ${nearY} high`);
  return y;
}

/** A learner standing or, at a signed speed, driving on the deck or ramp about `nearY` high, tilted with it. */
export function learnerOn(profile: VehicleProfile, x: number, nearY: number, z: number, yawRad: number,
  signedSpeedMps = 0): LearnerState {
  const halfM = profile.wheelbaseM / 2;
  const [dx, dz] = [-Math.sin(yawRad) * halfM, -Math.cos(yawRad) * halfM];
  const [front, rear] = [floorAt(x + dx, z + dz, nearY), floorAt(x - dx, z - dz, nearY)];
  const parked = signedSpeedMps === 0;
  return {
    footprint: vehicleFootprint({
      positionM: [x, (front + rear) / 2 + profile.centerOfMassHeightM, z],
      rotation: boxQuaternion(yawRad, Math.atan((front - rear) / profile.wheelbaseM)),
    }, profile),
    headingRad: yawRad, signedSpeedMps, gear: parked ? 'P' : signedSpeedMps > 0 ? 'D' : 'R',
    parkingBrake: parked, indicator: 'off',
  };
}

/** A learner with its rear axle at `pose` (see `manoeuvre`). */
export function learnerAtAxle(profile: VehicleProfile, { rear, heading }: AxlePose, nearY: number,
  signedSpeedMps: number): LearnerState {
  const aheadM = profile.frontWeightFraction * profile.wheelbaseM;
  return learnerOn(profile, rear[0] + heading[0] * aheadM, nearY, rear[1] + heading[1] * aheadM,
    Math.atan2(-heading[0], -heading[1]), signedSpeedMps);
}

export const atStart = (profile: VehicleProfile): LearnerState => {
  const { x, z, yawRad } = carparkLayout.spawn;
  return learnerOn(profile, x, L0, z, yawRad);
};

/** The one-way direction at a place on a car's line, on every deck, or null where it turns from one to the next. */
export function directionAt(x: number, z: number): GroundPoint | null {
  const { footZ, headZ, laneX } = carparkRamps;
  if (z > 24) return Math.abs(z - 27) > 0.4 && x < 4 ? [z > 27 ? 1 : -1, 0] : null;
  if (x < laneX[1] && z > headZ && z < footZ) return [0, -1];
  if (x > carparkDownRamps.laneX[0] && z > headZ && z < footZ) return [0, 1];
  if (x > -8.1 && x < -3.7 && Math.abs(z) < 14) return [0, 1];
  if (x > 7.5 && x < 11.9 && Math.abs(z) < 14) return [0, -1];
  if (Math.abs(z) < 17.5) return null;
  if (x > -1 && x < 5) return [z < 0 ? -1 : 1, 0]; // between the aisles
  if ((x > -11 && x < -9) || (x > 14 && x < 16)) return [z < 0 ? 1 : -1, 0]; // to and from the ramps
  return null;
}

/** Cars may drift across a lane at up to 3 degrees while they drive along it. */
const DRIFT = Math.sin(3 * Math.PI / 180);

/** Nobody comes or goes in the open: cars do at the street's hidden ends, walkers at the core's doors. */
function expectAtEnd({ id, positionM: [x, , z] }: ActorPose, label: string): void {
  const { path } = entries.find(({ actor }) => actor.id === id)!.actor;
  if (![path[0]!, path.at(-1)!].some(([endX, endZ]) => Math.hypot(x - endX, z - endZ) < 0.1)) {
    expect.fail(`${label}: ${id} comes or goes in the open at (${x.toFixed(1)}, ${z.toFixed(1)})`);
  }
}

/**
 * What `runTraffic` checks, and no car against the one-way direction, nobody coming or going in the open,
 * nor more than five actors out.
 */
export function runCarpark(learnerAt: (atS: number, seen: readonly ActorBox[]) => LearnerState, seconds: number,
  label: string, visit?: (atS: number, poses: readonly ActorPose[], learner: LearnerState,
    state: ActorWorldState) => boolean | void, from?: ActorWorldState): TrafficRun & { readonly lapsAtS: readonly number[] } {
  let before: readonly ActorPose[] | null = null;
  let lapM = 0;
  const lapsAtS: number[] = [];
  const run = runTraffic('carpark', learnerAt, seconds, label, (atS, poses, learner, state) => {
    poses.forEach((to, k) => {
      const was = before?.[k];
      if (was !== undefined && was.visible !== to.visible) expectAtEnd(was.visible ? was : to, label);
      if (to.kind !== 'car' || !to.visible || was === undefined || !was.visible) return;
      const [dx, dz] = [to.positionM[0] - was.positionM[0], to.positionM[2] - was.positionM[2]];
      const way = directionAt(was.positionM[0], was.positionM[2]);
      if (way !== null && dx * way[0] + dz * way[1] < Math.cos(Math.PI / 2 - DRIFT) * -Math.hypot(dx, dz) - 1e-9) {
        expect.fail(`${label}: ${to.id} moves against the traffic at ${atS.toFixed(2)} s`);
      }
    });
    before = poses;
    const { distanceM } = state.cursors[l1Index]!;
    if (distanceM < lapM) lapsAtS.push(atS);
    lapM = distanceM;
    return visit?.(atS, poses, learner, state);
  }, from);
  expect(run.peak, label).toBeLessThanOrEqual(5);
  return { ...run, lapsAtS };
}

/** Where a learner stands: what it is called, x, deck or ramp height, z and yaw. */
export type Stand = readonly [label: string, x: number, y: number, z: number, yawRad: number];

/** The learner stands clear of the L1 car's whole lap. */
const clearOfLap = ({ footprint }: LearnerState): boolean => {
  if (Math.abs(footprint[0]![1] - L1) > 1.4) return true;
  return l1Car.path.slice(1).every(([x, z], i) => {
    const [fromX, fromZ] = l1Car.path[i]!;
    const steps = Math.ceil(Math.hypot(x - fromX, z - fromZ) / 0.25);
    return Array.from({ length: steps }, (_, k) => (k + 1) / steps).every((t) => !polygonsOverlap(footprint,
      orientedRectangle([fromX + (x - fromX) * t, 0, fromZ + (z - fromZ) * t], l1Car.halfExtentsM[0] + 0.3,
        l1Car.halfExtentsM[2] + 0.3, Math.atan2(fromX - x, fromZ - z))));
  });
};

/**
 * 900 s of traffic with a learner standing in one place for the first half and gone for the second: the
 * L1 car keeps circling past one that is not in its way, what the learner held up goes on, and every actor
 * gets to its end again and again.
 */
export function standThenLeave(profile: VehicleProfile, [label, x, y, z, yawRad]: Stand) {
  const name = `${profile.id} ${label}`;
  const learner = Math.abs(z) > 34 ? away(profile) : learnerOn(profile, x, y, z, yawRad);
  const run = runCarpark((atS) => (atS < 450 ? learner : away(profile)), 900, name);
  for (const { actor: { id }, periodS } of entries) {
    if (id === L1_ID) continue;
    expect(run.finishedAtS.get(id)!.filter((atS) => atS > 450).length, `${name}: ${id} once the learner is gone`)
      .toBeGreaterThanOrEqual(Math.max(1, Math.floor(450 / periodS) - 1));
  }
  if (clearOfLap(learner)) {
    expect(run.lapsAtS.filter((atS) => atS <= 450).length, `${name}: laps past the learner`).toBeGreaterThanOrEqual(6);
  }
  expect(run.lapsAtS.filter((atS) => atS > 450).length, `${name}: laps once the learner is gone`).toBeGreaterThanOrEqual(8);
  return run;
}

/** Distance along a path at which it first comes within 5 cm of a place at height y. */
export function pathMAt({ path, pathY }: ActorDefinition, x: number, z: number, y: number): number {
  let travelledM = 0, foundM = NaN, nearestM = Infinity;
  for (let i = 1; i < path.length; i += 1) {
    const [[x0, z0], [x1, z1]] = [path[i - 1]!, path[i]!];
    const lengthM = Math.hypot(x1 - x0, z1 - z0);
    const t = Math.min(1, Math.max(0, ((x - x0) * (x1 - x0) + (z - z0) * (z1 - z0)) / lengthM ** 2));
    const awayM = Math.hypot(x - x0 - (x1 - x0) * t, z - z0 - (z1 - z0) * t);
    const heightM = pathY![i - 1]! + (pathY![i]! - pathY![i - 1]!) * t;
    if (Math.abs(heightM - y) < 0.5 && awayM < nearestM - 1e-6) [foundM, nearestM] = [travelledM + lengthM * t, awayM];
    travelledM += lengthM;
  }
  if (nearestM > 1) throw new Error(`No way past (${x}, ${z}) at ${y}`);
  return foundM;
}

/** The car park's cars alone, each at a place on its route (null: not out yet, and due at `tourStartS`). */
export function carsAt(tourM: number | null, l1M: number, tourStartS = 1e6): ActorWorldState {
  const { rules } = scheduleForMode({ kind: 'sandbox', environmentId: 'carpark' });
  const world = createActorWorld({ kind: 'ambient', entries: [
    { actor: tour, startS: tourStartS, periodS: 1e6 }, { actor: l1Car, startS: 0, periodS: 1e6 }] }, rules);
  const [first, second] = world.cursors;
  return { ...world, cursors: [
    tourM === null ? first! : { ...first!, activeSinceS: 0, cycle: 0, distanceM: tourM, speedMps: tour.cruiseMps },
    { ...second!, distanceM: l1M }] };
}

/** How long the tour takes with nobody in its way. */
export function tourTimeS(): number {
  let state = createActorWorld({ kind: 'ambient', entries: [{ actor: tour, startS: 0, periodS: 1e6 }] }, 'realistic');
  while (!state.cursors[0]!.finished) state = stepActors(state, away(profiles.sedan), DT).state;
  return state.timeS;
}

export type Line = Pick<ActorDefinition, 'path' | 'pathY'>;

/** Middle, floor height and heading along a car's line, for a learner who drives it; a circuit runs on. */
export const onLine = ({ path, pathY }: Line) => {
  const cumulativeM = [0];
  for (let i = 1; i < path.length; i += 1) {
    cumulativeM.push(cumulativeM[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
  }
  return (atM: number) => {
    const wrappedM = atM % cumulativeM.at(-1)!;
    const i = Math.max(1, cumulativeM.findIndex((m) => m > wrappedM));
    const [[x0, z0], [x1, z1]] = [path[i - 1]!, path[i]!];
    const t = (wrappedM - cumulativeM[i - 1]!) / (cumulativeM[i]! - cumulativeM[i - 1]!);
    return { x: x0 + (x1 - x0) * t, y: pathY![i - 1]! + (pathY![i]! - pathY![i - 1]!) * t, z: z0 + (z1 - z0) * t,
      yawRad: Math.atan2(x0 - x1, z0 - z1) };
  };
};
