import { expect } from 'vitest';
import type { ActorDefinition, EnvironmentId, GroundPoint, VehicleProfile } from '../../contracts';
import { boxPolygon, DT, poseLearner } from '../actor-schedules-test-utils';
import {
  actorBoxes, actorPoses, createActorWorld, stepActors, type ActorBox, type ActorPose, type ActorWorldState,
  type LearnerState,
} from '../actors';
import { ambientSchedules, scheduleForMode } from '../actor-schedules';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import type { MapLayout } from './layout';
import { blockingColliders, colliderPolygon, footprintAtAxle, yawOf, type AxlePose } from './layout-test-utils';

// Shared by the traffic tests of the maps on level ground.

/** A learner standing or, at a signed speed, driving at (x, z). */
export function learnerAtPose(profile: VehicleProfile, x: number, z: number, yawRad: number,
  signedSpeedMps = 0): LearnerState {
  return signedSpeedMps === 0 ? poseLearner(profile, x, z, yawRad)
    : { ...poseLearner(profile, x, z, yawRad), signedSpeedMps, gear: signedSpeedMps > 0 ? 'D' : 'R', parkingBrake: false };
}

/** A learner well off the map, so that the actors only meet each other. */
export const away = (profile: VehicleProfile): LearnerState => learnerAtPose(profile, 0, 300, 0);

/** A learner driving forwards through a rear-axle pose. */
export const learnerOnAxle = (profile: VehicleProfile, pose: AxlePose, speedMps: number): LearnerState => ({
  ...away(profile), footprint: footprintAtAxle(profile, pose),
  headingRad: Math.atan2(-pose.heading[0], -pose.heading[1]),
  signedSpeedMps: speedMps, gear: 'D', parkingBrake: false,
});

export const boxOf = (seen: readonly ActorBox[], id: string) => seen.find((box) => box.id === id);

/** Every box position of an actor along its path, at most 5 cm apart, with the segment it is on. */
export function* sweep(actor: ActorDefinition) {
  for (let segment = 1; segment < actor.path.length; segment += 1) {
    const [from, to] = [actor.path[segment - 1]!, actor.path[segment]!];
    const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 0.05);
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const at: GroundPoint = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      yield { at, segment: segment - 1, polygon: orientedRectangle([at[0], 0, at[1]], actor.halfExtentsM[0],
        actor.halfExtentsM[2], yawOf(from, to)) };
    }
  }
}

/** Fails where any of the map's free-drive actors, driven along its path, touches a solid or prop. */
export function expectClearPaths(layout: MapLayout): void {
  const boxes = blockingColliders(layout).map((box) => ({ box, polygon: colliderPolygon(box) }));
  for (const { actor } of ambientSchedules[layout.id]) {
    for (const { at, polygon } of sweep(actor)) {
      for (const { box, polygon: solid } of boxes) {
        // Traffic alone goes on past the boundaries.
        if (box.boundary && actor.kind === 'car') continue;
        if (!polygonsOverlap(polygon, solid)) continue;
        expect.fail(`${actor.id} hits ${box.id} at (${at.map((v) => v.toFixed(2)).join(', ')})`);
      }
    }
  }
}

type Doors = Readonly<Record<string, { readonly at: GroundPoint; readonly facing: GroundPoint }>>;

/** Fails unless each walker goes from one of the doors to another, and each door is on a building's front. */
export function expectDoorToDoor(layout: MapLayout, doors: Doors): void {
  const doorAt = ([x, z]: GroundPoint) => Object.entries(doors).find(([, { at, facing }]) =>
    Math.hypot(at[0] + facing[0] * 0.4 - x, at[1] + facing[1] * 0.4 - z) < 1e-9)?.[0];
  for (const { actor } of ambientSchedules[layout.id]) {
    if (actor.kind !== 'pedestrian') continue;
    const [from, to] = [doorAt(actor.path[0]!), doorAt(actor.path.at(-1)!)];
    expect(from, actor.id).toBeDefined();
    expect(to, actor.id).toBeDefined();
    expect(to, actor.id).not.toBe(from);
  }
  for (const [id, { at, facing }] of Object.entries(doors)) {
    const eastWest = facing[0] !== 0;
    const onFront = layout.solids.some(({ art, centerM: [cx, , cz], halfExtentsM: [hx, , hz] }) =>
      art === 'building' && (eastWest
        ? Math.abs((at[0] - cx) * facing[0] - hx) < 1e-9 && Math.abs(at[1] - cz) <= hz - 0.4
        : Math.abs((at[1] - cz) * facing[1] - hz) < 1e-9 && Math.abs(at[0] - cx) <= hx - 0.4));
    expect(onFront, `door ${id} is on a house front`).toBe(true);
  }
}

export interface TrafficRun {
  /** When each actor set out. */
  readonly startedAtS: ReadonlyMap<string, readonly number[]>;
  /** When each actor got to the end of its route. */
  readonly finishedAtS: ReadonlyMap<string, readonly number[]>;
  /** When each actor was gone after going back to its start. */
  readonly wentBackAtS: ReadonlyMap<string, readonly number[]>;
  /** The longest each actor stood still in one go, and when that ended. */
  readonly longestStop: ReadonlyMap<string, { readonly forS: number; readonly untilS: number }>;
  /** The most actors out at once. */
  readonly peak: number;
}

/**
 * Runs a map's free-drive traffic, failing on any overlap of two actors, contact with the learner, or
 * car that vanishes anywhere but at an end of its route. The learner sees the actors as they stood
 * a step ago. `visit` sees every step, and ends the run by returning true. With `from` the run goes on
 * from that state, for `seconds` more.
 */
export function runTraffic(environmentId: EnvironmentId,
  learnerAt: (atS: number, seen: readonly ActorBox[]) => LearnerState, seconds: number, label: string,
  visit?: (atS: number, poses: readonly ActorPose[], learner: LearnerState, state: ActorWorldState) =>
    boolean | void,
  from?: ActorWorldState): TrafficRun {
  const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId });
  let state = from ?? createActorWorld(schedule, rules);
  const fromS = state.timeS;
  const ids = schedule.entries.map(({ actor }) => actor.id);
  const startedAtS = new Map<string, number[]>(ids.map((id) => [id, []]));
  const finishedAtS = new Map<string, number[]>(ids.map((id) => [id, []]));
  const wentBackAtS = new Map<string, number[]>(ids.map((id) => [id, []]));
  const longestStop = new Map(ids.map((id) => [id, { forS: 0, untilS: 0 }]));
  const stoppedS = ids.map(() => 0);
  let peak = 0;
  let boxes: readonly ActorBox[] = actorBoxes(state);
  for (let i = 1; i <= Math.round(seconds / DT); i += 1) {
    const atS = fromS + i * DT;
    const before = state.cursors;
    const learner = learnerAt(atS, boxes);
    const result = stepActors(state, learner, DT);
    state = result.state;
    if (result.contactId !== null) {
      expect.fail(`${label}: ${result.contactId} touches the learner at ${atS.toFixed(2)} s`);
    }
    boxes = actorBoxes(state);
    peak = Math.max(peak, boxes.length);
    for (let a = 0; a < boxes.length; a += 1) {
      for (let b = a + 1; b < boxes.length; b += 1) {
        const [first, second] = [boxes[a]!, boxes[b]!];
        // Two cars' corners are at most 5.2 m apart from their middles together.
        if (Math.hypot(first.centerM[0] - second.centerM[0], first.centerM[2] - second.centerM[2]) < 6
          && polygonsOverlap(boxPolygon(first), boxPolygon(second))) {
          expect.fail(`${label}: ${first.id} and ${second.id} overlap at ${atS.toFixed(2)} s`);
        }
      }
    }
    state.cursors.forEach((cursor, k) => {
      const id = ids[k]!;
      if (cursor.cycle !== before[k]!.cycle) startedAtS.get(id)!.push(atS);
      if (cursor.activeSinceS === null || before[k]!.finished) {
        stoppedS[k] = 0;
        return;
      }
      stoppedS[k] = cursor.speedMps < 0.05 ? stoppedS[k]! + DT : 0;
      if (stoppedS[k]! > longestStop.get(id)!.forS) longestStop.set(id, { forS: stoppedS[k]!, untilS: atS });
      if (!cursor.finished) return;
      const route = state.paths[k]!, path = cursor.detour ?? route;
      const last = path.points.at(-1)!;
      const at = (end: readonly [number, number]) => cursor.distanceM === path.lengthM
        && Math.hypot(last[0] - end[0], last[1] - end[1]) < 1e-9;
      if (at(route.points.at(-1)!)) finishedAtS.get(id)!.push(atS);
      else if (at(route.points[0]!)) wentBackAtS.get(id)!.push(atS);
      else if (schedule.entries[k]!.actor.kind === 'car') expect.fail(`${label}: ${id} vanishes at ${atS.toFixed(2)} s`);
    });
    if (visit?.(atS, actorPoses(state), learner, state) === true) break;
  }
  return { startedAtS, finishedAtS, wentBackAtS, longestStop, peak };
}

/** A place where a learner stands: what it is called, x, z and yaw. */
export type Stand = readonly [label: string, x: number, z: number, yawRad: number];

/**
 * Runs a map's traffic for 600 s with a learner standing in one place for the first half and gone for
 * the second. Fails, besides on what `runTraffic` fails on, unless at most five actors are out at
 * once and every one flows once the learner is gone.
 */
export function runStand(environmentId: EnvironmentId, profile: VehicleProfile,
  [label, x, z, yawRad]: Stand): TrafficRun {
  const name = `${profile.id} ${label}`;
  const run = runTraffic(environmentId,
    (atS) => (atS < 300 ? learnerAtPose(profile, x, z, yawRad) : away(profile)), 600, name);
  expect(run.peak, name).toBeLessThanOrEqual(5);
  for (const { actor: { id, kind }, periodS } of ambientSchedules[environmentId]) {
    // A walker held too long between two cars goes back to its door, and comes again.
    const gone = [...run.finishedAtS.get(id)!, ...(kind === 'pedestrian' ? run.wentBackAtS.get(id)! : [])];
    expect(gone.filter((atS) => atS > 300).length, `${name}: ${id} flows once the learner is gone`)
      .toBeGreaterThanOrEqual(Math.floor(300 / periodS) - 1);
  }
  return run;
}
