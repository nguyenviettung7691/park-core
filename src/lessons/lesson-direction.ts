import type { ScenarioDefinition } from '../contracts';
import { rearAxleCenter, rotate } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';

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
  const spawnRotation = [0, Math.sin(spawn.yawRad / 2), 0, Math.cos(spawn.yawRad / 2)] as const;
  const region = scenario.target.region;
  const startRear = rearAxleCenter({ positionM: spawn.positionM, rotation: spawnRotation }, profile);
  const targetRear = rearAxleCenter({
    positionM: [region.centerM[0], profile.centerOfMassHeightM, region.centerM[2]],
    rotation: [0, Math.sin(region.headingRad / 2), 0, Math.cos(region.headingRad / 2)],
  }, profile);
  const forward = rotate(spawnRotation, [0, 0, -1]);
  const along = (targetRear[0] - startRear[0]) * forward[0] + (targetRear[2] - startRear[2]) * forward[2];
  if (Math.abs(along) < 0.01) {
    throw new Error(`Lesson ${scenario.stageId} has no D/R gear checkpoint and its target is beside the spawn`);
  }
  return along < 0 ? 'R' : 'D';
}
