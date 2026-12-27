import type {
  ActorDefinition, AmbientActorEntry, EnvironmentId, GroundPoint, PedestrianYield, StageId, Vec3Data, VehicleProfile,
} from '../contracts';
import { scenarios } from '../lessons/scenarios';
import { STAGE_IDS } from '../lessons/stage-ids';
import { profiles } from '../vehicle/profiles';
import { vehicleFootprint } from '../vehicle/geometry';
import { car, GARAGE_CAR_MPS, pedestrian, scheduleForMode, turnBackDetour } from './actor-schedules';
import { actorPoses, createActorWorld, stepActors, type ActorWorldState, type LearnerState } from './actors';
import { sandboxSpawn } from './colliders';
import { orientedRectangle } from './footprint';
import { toBoxWorld, type OrientedBox } from './oriented-box';
import { convexHull } from './pedestrian-gap';

/** Shared helpers for the actor-schedule test files (split for parallel runs, #69). */
export const DT = 1 / 120;
/** Kerb checks use the wheel footprint of a car, not its body box (bodies overhang a kerb). */
export const CAR_WHEEL_HALF_WIDTH_M = 0.78;
export const CAR_WHEEL_HALF_LENGTH_M = 1.7;
export const DETOUR_MIN_TRANSITION_M = 2;
export const DETOUR_MAX_YAW_RAD = Math.PI / 9;
export const stages: readonly StageId[] = STAGE_IDS;
export const vehicles = Object.values(profiles);

export function spawnPose(profile: VehicleProfile, stageId: StageId) {
  const spawn = scenarios[stageId].spawnByVehicle[profile.id];
  return {
    positionM: spawn.positionM,
    rotation: [0, Math.sin(spawn.yawRad / 2), 0, Math.cos(spawn.yawRad / 2)] as const,
    yawRad: spawn.yawRad,
  };
}

export function parked(profile: VehicleProfile, stageId: StageId): LearnerState {
  const pose = spawnPose(profile, stageId);
  return {
    footprint: vehicleFootprint(pose, profile), headingRad: pose.yawRad, signedSpeedMps: 0,
    gear: 'P', parkingBrake: true, indicator: 'off',
  };
}

/** Steps with a fresh learner object each time (the module keeps the previous one). */
export function simulate(
  state: ActorWorldState,
  profile: VehicleProfile,
  stageId: StageId,
  seconds: number,
  visit: (state: ActorWorldState, contactId: string | null) => void,
): ActorWorldState {
  let current = state;
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i += 1) {
    const result = stepActors(current, { ...parked(profile, stageId) }, DT);
    current = result.state;
    visit(current, result.contactId);
  }
  return current;
}

export function lessonWorld(stageId: StageId) {
  const { schedule, rules } = scheduleForMode({ kind: 'lesson', scenario: scenarios[stageId] });
  return createActorWorld(schedule, rules, { forceTriggersAtS: 0 });
}

/** Where an actor is, and how it faces, that far along its route: as it goes it, with the bends rounded off. */
export function placedAlong(actor: ActorDefinition):
  (distanceM: number) => { readonly x: number; readonly y: number; readonly z: number; readonly yawRad: number } {
  const world = createActorWorld({ kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1e6 }] }, 'realistic');
  return (distanceM) => {
    const cursors = [{ ...world.cursors[0]!, activeSinceS: 0, cycle: 0, distanceM }];
    const { positionM: [x, y, z], yawRad } = actorPoses({ ...world, cursors })[0]!;
    return { x, y: y - actor.halfExtentsM[1], z, yawRad };
  };
}

const SIGNS = [-1, 1] as const;
/** The eight corners of a box as it stands, tilted or level. */
export const boxCorners = (box: OrientedBox): readonly Vec3Data[] =>
  SIGNS.flatMap((x) => SIGNS.flatMap((y) => SIGNS.map((z) => toBoxWorld(box,
    [x * box.halfExtentsM[0], y * box.halfExtentsM[1], z * box.halfExtentsM[2]]))));

/**
 * What a box covers in plan. A car on a slope leans: its roof reaches further one way than its
 * floor, so it covers the outline of all eight corners.
 */
export const boxPolygon = (box: OrientedBox): readonly Vec3Data[] => (box.pitchRad
  ? convexHull(boxCorners(box).map(([x, , z]) => [x, z] as const)).map(([x, z]) => [x, 0, z])
  : orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));

export const sandboxWorld = (environmentId: EnvironmentId) => {
  const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId });
  return createActorWorld(schedule, rules);
};

/**
 * A lane of traffic with a car that turns back from whoever holds it too long, for the tests of that
 * rule: a car going +X along z = -2.53 and three walkers beside the walls, two of them across its line.
 */
export const turnBackLane: readonly AmbientActorEntry[] = (() => {
  const walker = (id: string, path: readonly GroundPoint[], yields: readonly PedestrianYield[],
    startS: number, periodS: number): AmbientActorEntry =>
    ({ actor: pedestrian(id, path, turnBackDetour, { yields }), startS, periodS });
  const along = (side: 'left' | 'right', roomM: readonly [number, number]): PedestrianYield =>
    ({ kind: 'along', side, lateralM: 0.41, roomM });
  const crossing = (roomM: readonly [number, number]): PedestrianYield => ({ kind: 'crossing', roomM });
  return [
    walker('ped-round', [[12.83, -18.4], [12.83, -9.7], [12.83, -3.7], [10.7, -1.17], [-10.7, -1.17],
      [-12.83, -0.7], [-12.83, 5.2], [-12.83, 11.5]],
    [along('left', [0.44, 1.38]), along('left', [0.44, 2.1]), crossing([2.4, 1.48]),
      along('left', [0.44, 2.1]), crossing([0.5, 3.84]), along('right', [2.1, 0.44]),
      along('right', [1.38, 0.44])], 5, 60),
    { actor: car('car-turning-back', [[-8.1, -2.53], [10.2, -2.53]], GARAGE_CAR_MPS, turnBackDetour),
      startS: 20, periodS: 40 },
    walker('ped-north', [[-12.83, -8.4], [-12.83, -3.7], [-12.83, -0.7], [-12.83, 5.2], [-12.83, 11.5]],
      [along('right', [2.1, 0.44]), crossing([2.1, 1.84]), along('right', [2.1, 0.44]),
        along('right', [1.38, 0.44])], 30, 40),
    walker('ped-south', [[-11.17, 5], [-11.17, -0.7], [-11.17, -5.1], [-11.17, -8.4]],
      [along('right', [2.1, 0.44]), crossing([2.1, 0.44]), along('right', [2.1, 0.44])], 50, 60),
  ];
})();
export const turnBackWorld = () => createActorWorld({ kind: 'ambient', entries: turnBackLane }, 'realistic');

/** A learner who has not set off yet in free drive. */
export function spawnLearner(environmentId: EnvironmentId, profile: VehicleProfile = profiles.sedan): LearnerState {
  const { positionM: [x, , z], yawRad } = sandboxSpawn(environmentId, profile);
  return poseLearner(profile, x, z, yawRad);
}

export const poseLearner = (profile: VehicleProfile, x: number, z: number, yawRad = 0): LearnerState => ({
  footprint: vehicleFootprint({
    positionM: [x, 0, z], rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)],
  }, profile),
  headingRad: yawRad, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
});
