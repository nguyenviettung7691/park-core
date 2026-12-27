import { expect } from 'vitest';
import type { ActorDefinition, EnvironmentId, GroundPoint, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon, DT, placedAlong, poseLearner } from '../actor-schedules-test-utils';
import {
  actorBoxes, actorPoses, createActorWorld, stepActors, type ActorBox, type ActorPose, type ActorWorldState,
  type LearnerState,
} from '../actors';
import { ambientSchedules, scheduleForMode } from '../actor-schedules';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import type { MapLayout } from './layout';
import { mapLayouts } from './index';
import { reachablePlaces } from './sight-lines';
import { blockingColliders, colliderPolygon, footprintAtAxle, yawOf, type AxlePose } from './layout-test-utils';

// Shared by the traffic tests of every map but the basement.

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

/** Every box position of an actor along its path as it goes it, bends rounded off, at most 5 cm apart, with the segment it is on. */
export function* sweep(actor: ActorDefinition) {
  const placedAt = placedAlong(actor);
  let fromM = 0;
  for (let segment = 1; segment < actor.path.length; segment += 1) {
    const [from, to] = [actor.path[segment - 1]!, actor.path[segment]!];
    const lengthM = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const steps = Math.ceil(lengthM / 0.05);
    for (let step = 0; step <= steps; step += 1) {
      const { x, z, yawRad } = placedAt(fromM + lengthM * step / steps);
      const at: GroundPoint = [x, z];
      yield { at, segment: segment - 1, polygon: orientedRectangle([x, 0, z], actor.halfExtentsM[0],
        actor.halfExtentsM[2], yawRad) };
    }
    fromM += lengthM;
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

/** Two actors whose floors are further apart than this are on different decks. */
const DECKS_APART_M = 1.4;

/** The ids of two actors that overlap, or null. */
function overlappingPair(boxes: readonly ActorBox[]): readonly [string, string] | null {
  for (let a = 0; a < boxes.length; a += 1) {
    for (let b = a + 1; b < boxes.length; b += 1) {
      const first = boxes[a]!, second = boxes[b]!;
      const dx = first.centerM[0] - second.centerM[0], dz = first.centerM[2] - second.centerM[2];
      // Two cars' corners are at most 5.2 m apart from their middles together.
      if (dx * dx + dz * dz < 36
        && Math.abs(first.centerM[1] - first.halfExtentsM[1] - second.centerM[1] + second.halfExtentsM[1]) < DECKS_APART_M
        && polygonsOverlap(boxPolygon(first), boxPolygon(second))) return [first.id, second.id];
    }
  }
  return null;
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

/** Where on its scheduled route the actor of an entry, finished in this state, has left: null when at neither end. */
function leftAt({ cursors, paths }: ActorWorldState, index: number): 'end' | 'start' | null {
  const cursor = cursors[index]!, route = paths[index]!, path = cursor.detour ?? route;
  const last = path.points.at(-1)!;
  const at = (end: GroundPoint) => cursor.distanceM === path.lengthM && Math.hypot(last[0] - end[0], last[1] - end[1]) < 1e-9;
  return at(route.points.at(-1)!) ? 'end' : at(route.points[0]!) ? 'start' : null;
}

/** No walker is out longer than this, however often it turns round, unless a learner stands right up against it. */
const LONGEST_WALK_S = 120;

/** A walker that has been out for LONGEST_WALK_S, or null. */
function outTooLong({ cursors, schedule, timeS }: ActorWorldState): string | null {
  const index = cursors.findIndex(({ activeSinceS, finished }, k) => schedule.entries[k]!.actor.kind === 'pedestrian'
    && !finished && activeSinceS !== null && timeS - activeSinceS > LONGEST_WALK_S);
  return index < 0 ? null : `${schedule.entries[index]!.actor.id} is out for ${LONGEST_WALK_S} s at ${timeS.toFixed(2)} s`;
}

/** An actor that has just left where a learner may see it go: who, where and when. */
function vanishing(state: ActorWorldState, index: number): string {
  const { id, positionM: [x, , z] } = actorPoses(state)[index]!;
  return `${id} vanishes at (${x.toFixed(2)}, ${z.toFixed(2)}) at ${state.timeS.toFixed(2)} s`;
}

export interface TrafficRun {
  /** When each actor set out. */
  readonly startedAtS: ReadonlyMap<string, readonly number[]>;
  /** When each actor got to the end of its route. */
  readonly finishedAtS: ReadonlyMap<string, readonly number[]>;
  /** When each actor was gone after going back to its start. */
  readonly wentBackAtS: ReadonlyMap<string, readonly number[]>;
  /** The walkers that left anywhere but at an end of their route. Only the basement's may: elsewhere the run fails. */
  readonly leftInOpen: readonly string[];
  /** The longest each actor stood still in one go, and when that ended. */
  readonly longestStop: ReadonlyMap<string, { readonly forS: number; readonly untilS: number }>;
  /** The most actors out at once. */
  readonly peak: number;
}

/**
 * Runs a map's free-drive traffic, failing on any overlap of two actors, contact with the learner, or
 * actor that vanishes anywhere but at an end of its route, and on a walker out for too long. In the
 * basement walkers may do either (see `leftInOpen`). The learner sees the actors as they stood a step
 * ago. `visit` sees every step, and ends the run by returning true. With `from` the run goes on from
 * that state, for `seconds` more.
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
  const leftInOpen: string[] = [];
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
    const pair = overlappingPair(boxes);
    if (pair !== null) expect.fail(`${label}: ${pair.join(' and ')} overlap at ${atS.toFixed(2)} s`);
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
      const left = leftAt(state, k);
      if (left !== null) (left === 'end' ? finishedAtS : wentBackAtS).get(id)!.push(atS);
      else if (schedule.entries[k]!.actor.kind === 'car') expect.fail(`${label}: ${vanishing(state, k)}`);
      else leftInOpen.push(vanishing(state, k));
    });
    const tooLong = environmentId === 'garage' ? null : outTooLong(state);
    if (tooLong !== null) expect.fail(`${label}: ${tooLong}`);
    if (visit?.(atS, actorPoses(state), learner, state) === true) break;
  }
  if (environmentId !== 'garage') expect(leftInOpen, label).toEqual([]);
  return { startedAtS, finishedAtS, wentBackAtS, leftInOpen, longestStop, peak };
}

/** A place where a learner stands: what it is called, x, z and yaw. */
export type Stand = readonly [label: string, x: number, z: number, yawRad: number];

/**
 * Runs a map's traffic for 600 s with a learner standing in one place for the first half and gone for
 * the second. Fails, besides on what `runTraffic` fails on, unless at most five actors are out at
 * once and every one flows once the learner is gone: cars get to the end of their route each time, and
 * a map's walkers, whom two cars may send back to the door they came from, more often than not. Some walk only
 * three times in the second half, so it is all of them together that are counted.
 */
export function runStand(environmentId: EnvironmentId, profile: VehicleProfile,
  [label, x, z, yawRad]: Stand): TrafficRun {
  const name = `${profile.id} ${label}`;
  const run = runTraffic(environmentId,
    (atS) => (atS < 300 ? learnerAtPose(profile, x, z, yawRad) : away(profile)), 600, name);
  expect(run.peak, name).toBeLessThanOrEqual(5);
  let walkersThere = 0, walkersBack = 0;
  for (const { actor: { id, kind }, periodS } of ambientSchedules[environmentId]) {
    const [gotThere, wentBack] = [run.finishedAtS, run.wentBackAtS].map((leftAtS) =>
      leftAtS.get(id)!.filter((atS) => atS > 300).length) as [number, number];
    const label = `${name}: ${id}, there ${gotThere} times and back ${wentBack} once the learner is gone`;
    if (kind === 'pedestrian') {
      walkersThere += gotThere;
      walkersBack += wentBack;
    }
    expect(kind === 'pedestrian' ? gotThere + wentBack : gotThere, label)
      .toBeGreaterThanOrEqual(Math.floor(300 / periodS) - 1);
  }
  expect(walkersThere, `${name}: walkers there, and ${walkersBack} times back`).toBeGreaterThan(walkersBack);
  return run;
}

/** Where a wandering learner may start: the places within 3 m of some actor's path. */
function placesByPaths(environmentId: EnvironmentId, places: ReturnType<typeof reachablePlaces>) {
  const paths = ambientSchedules[environmentId].flatMap(({ actor: { path } }) => path.slice(1).map((to, i) => [path[i]!, to] as const));
  return places.filter(({ x, z }) => paths.some(([[x0, z0], [x1, z1]]) => {
    const [dx, dz] = [x1 - x0, z1 - z0];
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - x0 - dx * t, z - z0 - dz * t) <= 3;
  }));
}

/**
 * One run of a map's traffic with a learner wandering over `places` on a 0.5 m grid, whatever is in its way:
 * every 3 s it either holds still or picks a new velocity, and it stops where the places end. Returns the
 * first actor that vanishes anywhere but at an end of its route, walker out for too long, or overlap of two
 * actors, looked for at every 5th step; or null.
 */
function wander(environmentId: EnvironmentId, places: ReturnType<typeof reachablePlaces>,
  starts: ReturnType<typeof reachablePlaces>, profile: VehicleProfile, runSeed: number, seconds: number): string | null {
  // Deterministic LCG, stirred so that neighbouring seeds do not begin alike.
  let seed = Math.imul(runSeed + 1, 2654435761) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const key = (x: number, z: number) => Math.round(x * 2) * 65_536 + Math.round(z * 2);
  const open = new Set(places.map(({ x, z }) => key(x, z)));
  let { x, z } = starts[Math.floor(random() * starts.length)]!;
  const yawRad = Math.floor(random() * 4) * Math.PI / 2;
  let vx = 0, vz = 0;
  const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId });
  let state = createActorWorld(schedule, rules);
  for (let i = 0; i < seconds / DT; i += 1) {
    if (i % (120 * 3) === 0) {
      const hold = random() < 0.5;
      vx = hold ? 0 : (random() - 0.5) * 3;
      vz = hold ? 0 : (random() - 0.5) * 3;
    }
    if (open.has(key(x + vx * DT, z + vz * DT))) {
      x += vx * DT;
      z += vz * DT;
    } else {
      vx = 0;
      vz = 0;
    }
    const before = state.cursors;
    state = stepActors(state, { ...poseLearner(profile, x, z, yawRad), signedSpeedMps: Math.hypot(vx, vz), gear: 'D',
      parkingBrake: false }, DT).state;
    const vanished = state.cursors.findIndex(({ finished }, k) => finished && !before[k]!.finished && leftAt(state, k) === null);
    if (vanished >= 0) return `${environmentId} run ${runSeed}: ${vanishing(state, vanished)}`;
    const tooLong = outTooLong(state);
    if (tooLong !== null) return `${environmentId} run ${runSeed}: ${tooLong}`;
    if (i % 5 !== 0) continue;
    const pair = overlappingPair(actorBoxes(state));
    if (pair !== null) return `${environmentId} run ${runSeed}: ${pair.join(' and ')} overlap at ${((i + 1) * DT).toFixed(2)} s`;
  }
  return null;
}

/** Fails where a learner wandering the map, `runs` runs of 150 s, makes one actor go through another, vanish in the open or stay out. */
export function expectNoOverlapWandering(environmentId: EnvironmentId, runs: number): void {
  const places = reachablePlaces(mapLayouts[environmentId]!, 0.5);
  const starts = placesByPaths(environmentId, places);
  const vehicles = Object.values(profiles);
  const faults = Array.from({ length: runs }, (_, run) =>
    wander(environmentId, places, starts, vehicles[run % vehicles.length]!, run, 150)).filter((found) => found !== null);
  expect(faults).toEqual([]);
}
