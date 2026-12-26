import type {
  Checkpoint,
  InputAction,
  LessonRuntime,
  LessonStep,
  ScenarioDefinition,
  VehicleTelemetry,
} from '../contracts';
import { profiles } from '../vehicle/profiles';
import { wholeCarInTarget } from './parking';
import { containsPoint } from './region';

const STOPPED_SPEED_MPS = 0.1;

function wrapAngle(angleRad: number): number {
  return Math.atan2(Math.sin(angleRad), Math.cos(angleRad));
}

export function checkpointSatisfied(
  checkpoint: Checkpoint,
  step: LessonStep,
  scenario: ScenarioDefinition,
  runtime: LessonRuntime,
  telemetry: VehicleTelemetry,
): boolean {
  switch (checkpoint.kind) {
    case 'region': {
      // The bay counts once the whole car is in it, as for finishing; other places go by its middle.
      if (checkpoint.regionId === 'target') {
        return wholeCarInTarget(telemetry, profiles[telemetry.vehicleId], scenario.target);
      }
      const region = scenario.regions[checkpoint.regionId];
      return region !== undefined && containsPoint(telemetry.pose.positionM, region);
    }
    case 'heading':
      return Math.abs(wrapAngle(telemetry.headingRad - checkpoint.targetRad))
        <= checkpoint.toleranceRad;
    case 'stopped':
      return telemetry.totalSpeedMps < STOPPED_SPEED_MPS
        && runtime.stepDwellS >= checkpoint.dwellS;
    case 'gear':
      return telemetry.gear === checkpoint.gear;
    case 'parking-brake':
      return telemetry.parkingBrake === checkpoint.applied;
    case 'indicator':
      return telemetry.indicator === checkpoint.value;
    case 'seatbelt':
      return telemetry.seatbelt === checkpoint.buckled;
    case 'hazard':
      return telemetry.hazard === checkpoint.on;
    case 'ignition':
      return telemetry.ignition === checkpoint.on;
    case 'acknowledgement':
      return runtime.acknowledgedStepIds.includes(step.id);
  }
}

export function advanceLesson(
  scenario: ScenarioDefinition,
  runtime: LessonRuntime,
  telemetry: VehicleTelemetry,
  actions: readonly InputAction[],
  deltaS: number,
): LessonRuntime {
  const step = scenario.steps[runtime.stepIndex];
  if (!step) return runtime;

  const inAlternativeRegion = step.alternativeRegionId !== null
    && scenario.regions[step.alternativeRegionId] !== undefined
    && containsPoint(
      telemetry.pose.positionM,
      scenario.regions[step.alternativeRegionId],
    );
  if (inAlternativeRegion) {
    return { ...runtime, stepIndex: runtime.stepIndex + 1, stepDwellS: 0 };
  }

  const stoppedCheckpoints = step.required.filter(
    (checkpoint): checkpoint is Extract<Checkpoint, { kind: 'stopped' }> =>
      checkpoint.kind === 'stopped',
  );
  const isStopped = telemetry.totalSpeedMps < STOPPED_SPEED_MPS;
  const stepDwellS = stoppedCheckpoints.length === 0 || !isStopped
    ? 0
    : runtime.stepDwellS + deltaS;
  const requiresAcknowledgement = step.required.some(
    (checkpoint) => checkpoint.kind === 'acknowledgement',
  );
  const acknowledgesCurrentStep = requiresAcknowledgement
    && isStopped
    && actions.some((action) => action.type === 'acknowledge-step');
  const acknowledgedStepIds = acknowledgesCurrentStep
    && !runtime.acknowledgedStepIds.includes(step.id)
    ? [...runtime.acknowledgedStepIds, step.id]
    : runtime.acknowledgedStepIds;
  const updatedRuntime: LessonRuntime = {
    ...runtime,
    stepDwellS,
    acknowledgedStepIds,
  };

  if (step.required.every((checkpoint) => checkpointSatisfied(
    checkpoint,
    step,
    scenario,
    updatedRuntime,
    telemetry,
  ))) {
    return {
      ...updatedRuntime,
      stepIndex: runtime.stepIndex + 1,
      stepDwellS: 0,
    };
  }

  return updatedRuntime;
}
