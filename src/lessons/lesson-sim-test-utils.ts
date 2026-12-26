import type {
  InputAction, InputFrame, LessonRuntime, ScenarioDefinition, StageId, VehicleId, VehicleProfile, VehicleTelemetry,
} from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { vehicleFootprint } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';
import { createVehicleRig } from '../vehicle/rig';
import { scheduleForMode } from '../world/actor-schedules';
import { activeActorCount, createActorWorld, stepActors, type ActorWorldState } from '../world/actors';
import { addColliderBoxes, collidersForScenario, createWorld } from '../world/colliders';
import { gripMultiplier } from '../world/weather/conditions';
import { isCovered } from '../world/weather/covered';
import { advanceLesson } from './checkpoints';
import { curbTouchBegan } from './edge-warnings';
import { updateFailure, type FailureEvent } from './failure';
import { updateParking, type ParkingUpdate } from './parking';
import { scenarios } from './scenarios';

export const STEP_S = 1 / 120;

/** Where the car stands at the start, off the lesson's own start: to its right, forward, turned left. */
export interface StartOffset {
  readonly rightM?: number;
  readonly aheadM?: number;
  readonly leftRad?: number;
}

export interface LessonSim {
  readonly scenario: ScenarioDefinition;
  readonly profile: VehicleProfile;
  readonly curb: ColliderBox | null;
  readonly telemetry: VehicleTelemetry;
  readonly runtime: LessonRuntime;
  readonly parking: ParkingUpdate;
  readonly timeS: number;
  readonly actorsActive: number;
  readonly curbTouches: number;
  readonly failure: FailureEvent | null;
  readonly success: boolean;
  step(input: InputFrame, actions?: readonly InputAction[]): void;
  dispose(): void;
}

/** A lesson on the real vehicle physics, stepped in the order of `src/render/preview.ts`, without a screen. */
export function createLessonSim(stageId: StageId, vehicleId: VehicleId, offset: StartOffset = {}): LessonSim {
  const scenario = scenarios[stageId];
  const profile = profiles[vehicleId];
  const boxes = collidersForScenario(scenario);
  const curb = boxes.find(({ id }) => id === scenario.target.curbId) ?? null;
  const world = createWorld();
  const colliders = addColliderBoxes(world, boxes);
  const rig = createVehicleRig(world, profile, colliders.idForBody, colliders.edges);
  const { positionM: [x, y, z], yawRad } = scenario.spawnByVehicle[vehicleId];
  const right = offset.rightM ?? 0, ahead = offset.aheadM ?? 0;
  rig.settle({
    positionM: [x + right * Math.cos(yawRad) - ahead * Math.sin(yawRad), y,
      z - right * Math.sin(yawRad) - ahead * Math.cos(yawRad)],
    yawRad: yawRad + (offset.leftRad ?? 0),
  });
  const plan = scheduleForMode({ kind: 'lesson', scenario });
  let actors: ActorWorldState = createActorWorld(plan.schedule, plan.rules);
  let contactId: string | null = null;
  const offContact = rig.onContact((id) => { contactId ??= id; });
  let snapshot = rig.snapshot(0);
  let timeS = 0;
  let runtime: LessonRuntime = {
    stageId, stepIndex: 0, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [],
  };
  let parking = updateParking(snapshot.telemetry, profile, scenario.target, curb, 0, 0);
  let speedDwellS = 0;
  let curbTouches = 0;
  let failure: FailureEvent | null = null;
  let success = false;
  return {
    scenario, profile, curb,
    get telemetry() { return snapshot.telemetry; },
    get runtime() { return runtime; },
    get parking() { return parking; },
    get timeS() { return timeS; },
    get actorsActive() { return activeActorCount(actors); },
    get curbTouches() { return curbTouches; },
    get failure() { return failure; },
    get success() { return success; },
    step(input, actions = []) {
      if (failure || success) return;
      rig.applyInput(input, actions, STEP_S);
      contactId = null;
      world.step(STEP_S);
      timeS += STEP_S;
      const previous = snapshot;
      snapshot = rig.snapshot(timeS);
      const { telemetry } = snapshot;
      rig.setGrip(gripMultiplier(
        scenario.conditions.weather, isCovered(scenario.environmentId, telemetry.pose.positionM)));
      const moved = stepActors(actors, {
        footprint: vehicleFootprint(telemetry.pose, profile),
        headingRad: telemetry.headingRad,
        signedSpeedMps: telemetry.signedSpeedMps,
        gear: telemetry.gear,
        parkingBrake: telemetry.parkingBrake,
        indicator: telemetry.indicator,
      }, STEP_S);
      actors = moved.state;
      const failed = updateFailure(scenario, profile, telemetry, boxes, contactId ?? moved.contactId,
        snapshot.wheelEdges, speedDwellS, STEP_S);
      speedDwellS = failed.speedEnvelopeDwellS;
      if (failed.event) { failure = failed.event; return; }
      if (curbTouchBegan(previous.wheelEdges, snapshot.wheelEdges)) curbTouches += 1;
      runtime = advanceLesson(scenario, runtime, telemetry, actions, STEP_S);
      parking = updateParking(telemetry, profile, scenario.target, curb, runtime.parkingDwellS, STEP_S);
      runtime = { ...runtime, parkingDwellS: parking.dwellS };
      success = parking.complete && runtime.stepIndex >= scenario.steps.length;
    },
    dispose() { offContact(); rig.dispose(); },
  };
}
