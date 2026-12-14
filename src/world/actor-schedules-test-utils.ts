import type { StageId, VehicleProfile } from '../contracts';
import { scenarios } from '../lessons/scenarios';
import { STAGE_IDS } from '../lessons/stage-ids';
import { profiles } from '../vehicle/profiles';
import { vehicleFootprint } from '../vehicle/geometry';
import { car, scheduleForMode } from './actor-schedules';
import { createActorWorld, stepActors, type ActorWorldState, type LearnerState } from './actors';
import { prototypeSpawn } from './colliders';
import { orientedRectangle } from './footprint';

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

export const boxPolygon = (box: { centerM: readonly [number, number, number];
  halfExtentsM: readonly [number, number, number]; yawRad: number }) =>
  orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad);

export const sandboxWorld = (environmentId: 'garage' | 'roadside') => {
  const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId });
  return createActorWorld(schedule, rules);
};
export const prototypeLearner = (): LearnerState => ({
  footprint: vehicleFootprint({
    positionM: prototypeSpawn(profiles.sedan).positionM,
    rotation: [0, 0, 0, 1],
  }, profiles.sedan),
  headingRad: 0, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
});

export const poseLearner = (profile: VehicleProfile, x: number, z: number, yawRad = 0): LearnerState => ({
  footprint: vehicleFootprint({
    positionM: [x, 0, z], rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)],
  }, profile),
  headingRad: yawRad, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
});
