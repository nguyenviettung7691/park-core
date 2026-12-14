import { describe, expect, it } from 'vitest';
import type { ScenarioDefinition } from '../contracts';
import { scenarios } from './scenarios';
import { STAGE_IDS } from './stage-ids';
import { lessonGear } from './lesson-direction';

/** The scenario with every D/R gear checkpoint removed, so only its geometry decides. */
function withoutDriveGears(scenario: ScenarioDefinition): ScenarioDefinition {
  return {
    ...scenario,
    steps: scenario.steps.map((step) => ({
      ...step,
      required: step.required.filter((checkpoint) =>
        checkpoint.kind !== 'gear' || (checkpoint.gear !== 'D' && checkpoint.gear !== 'R')),
    })),
  };
}

describe('lessonGear', () => {
  it('drives lessons 1 and 3 forward and reverses every other current lesson', () => {
    expect(lessonGear(scenarios[1])).toBe('D');
    expect(lessonGear(scenarios[3])).toBe('D');
    for (const stageId of STAGE_IDS.filter((id) => id !== 1 && id !== 3)) {
      expect(lessonGear(scenarios[stageId]), `stage ${stageId}`).toBe('R');
    }
  });

  it('falls back to geometry when no D/R gear checkpoint exists (lesson 9)', () => {
    expect(scenarios[9].steps.flatMap((step) => step.required)
      .some((checkpoint) => checkpoint.kind === 'gear'
        && (checkpoint.gear === 'D' || checkpoint.gear === 'R'))).toBe(false);
    expect(lessonGear(scenarios[9])).toBe('R');
  });

  it('returns D for a scenario without D/R checkpoints whose target lies ahead', () => {
    expect(lessonGear(withoutDriveGears(scenarios[1]))).toBe('D');
  });

  it('throws when the target is neither ahead of nor behind the spawn', () => {
    const scenario = withoutDriveGears(scenarios[1]);
    const spawn = scenario.spawnByVehicle.sedan;
    const beside: ScenarioDefinition = {
      ...scenario,
      target: {
        ...scenario.target,
        region: { ...scenario.target.region,
          centerM: [spawn.positionM[0] + 3, 0, spawn.positionM[2]], headingRad: spawn.yawRad },
      },
    };
    expect(() => lessonGear(beside)).toThrow();
  });
});
