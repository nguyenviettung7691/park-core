import type { QuatData, ScenarioDefinition, Vec3Data } from '../contracts';
import { rearAxleCenter, rotate } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';

/** A heading's rotation and its right-hand and forward axes in world space. */
export interface HeadingFrame {
  readonly rotation: QuatData;
  readonly right: Vec3Data;
  readonly forward: Vec3Data;
}

export function headingFrame(yawRad: number): HeadingFrame {
  const rotation = [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)] as const;
  return { rotation, right: rotate(rotation, [1, 0, 0]), forward: rotate(rotation, [0, 0, -1]) };
}

/** `to - from` in the frame's ground plane: `lateralM` along its right axis, `alongM` along its forward. */
export function frameOffset(frame: HeadingFrame, from: Vec3Data, to: Vec3Data):
{ readonly lateralM: number; readonly alongM: number } {
  const dx = to[0] - from[0], dz = to[2] - from[2];
  return {
    lateralM: dx * frame.right[0] + dz * frame.right[2],
    alongM: dx * frame.forward[0] + dz * frame.forward[2],
  };
}

/**
 * The gear a lesson is driven in: the first D or R gear checkpoint in its steps. A lesson without one
 * (lesson 9 recalls the sequence unprompted) goes by geometry: R when the target's rear axle lies
 * behind the spawn's along the spawn's forward axis, D when ahead.
 */
export function lessonGear(scenario: ScenarioDefinition): 'D' | 'R' {
  for (const step of scenario.steps) {
    for (const checkpoint of step.required) {
      if (checkpoint.kind === 'gear' && (checkpoint.gear === 'D' || checkpoint.gear === 'R')) {
        return checkpoint.gear;
      }
    }
  }
  // Rear axles are measured for the sedan; the direction is the same for every profile.
  const profile = profiles.sedan;
  const spawn = scenario.spawnByVehicle.sedan;
  const frame = headingFrame(spawn.yawRad);
  const region = scenario.target.region;
  const startRear = rearAxleCenter({ positionM: spawn.positionM, rotation: frame.rotation }, profile);
  const targetRear = rearAxleCenter({
    positionM: [region.centerM[0], profile.centerOfMassHeightM, region.centerM[2]],
    rotation: headingFrame(region.headingRad).rotation,
  }, profile);
  const { alongM } = frameOffset(frame, startRear, targetRear);
  if (Math.abs(alongM) < 0.01) {
    throw new Error(`Lesson ${scenario.stageId} has no D/R gear checkpoint and its target is beside the spawn`);
  }
  return alongM < 0 ? 'R' : 'D';
}
