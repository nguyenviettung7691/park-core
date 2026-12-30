import type { AttemptPath, SensorSnapshot, StageId, VehicleId, VehicleTelemetry } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { createPathRecorder } from './attempt-path';
import { scenarios } from './scenarios';

const STEP_S = 1 / 120;

export interface Leg {
  /** Forward above 0, back below; 0 stands. */
  readonly speedMps: number;
  readonly forS: number;
}

/** The path of a car that drives these legs straight on from the start of a lesson. */
export function pathOf(stageId: StageId, vehicleId: VehicleId, legs: readonly Leg[], options: {
  readonly failedAt?: readonly [xM: number, zM: number];
  /** What the sensor in the middle of the rear bumper reads at the end. */
  readonly behindM?: number;
} = {}): AttemptPath {
  const { spawnByVehicle, target } = scenarios[stageId];
  const { positionM, yawRad } = spawnByVehicle[vehicleId];
  const recorder = createPathRecorder(profiles[vehicleId], target.region);
  let [x, , z] = positionM;
  let timeS = 0;
  const at = (speedMps: number) => ({
    simulationTimeS: timeS, headingRad: yawRad, signedSpeedMps: speedMps, totalSpeedMps: Math.abs(speedMps),
    pose: { positionM: [x, positionM[1], z], rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)] },
  }) as unknown as VehicleTelemetry;
  recorder.step(at(0), null);
  for (const { speedMps, forS } of legs) {
    for (let step = 0; step < Math.round(forS / STEP_S); step++) {
      timeS += STEP_S;
      x -= Math.sin(yawRad) * speedMps * STEP_S;
      z -= Math.cos(yawRad) * speedMps * STEP_S;
      recorder.step(at(speedMps), null);
    }
  }
  if (options.behindM !== undefined) {
    recorder.step(at(0), {
      sampledAtS: timeS, readings: [{ id: 'rear-center', distanceM: options.behindM, obstacleId: '1', band: 'red' }],
    } satisfies SensorSnapshot);
  }
  return recorder.finish(at(0), options.failedAt ?? null);
}
