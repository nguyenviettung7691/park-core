import { describe, expect, it } from 'vitest';
import type { Checkpoint, ScenarioDefinition } from '../contracts';
import { scenarios } from './scenarios';
import { STAGE_IDS } from './stage-ids';
import { lessonGear, lessonSide, rearAxlePath } from './lesson-direction';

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
  it('drives lessons 1, 3 and 7 forward and reverses every other current lesson', () => {
    const forward = [1, 3, 7];
    for (const stageId of forward) expect(lessonGear(scenarios[stageId as 1 | 3 | 7])).toBe('D');
    for (const stageId of STAGE_IDS.filter((id) => !forward.includes(id))) {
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

describe('rearAxlePath', () => {
  const options = { radiusM: 5, gear: 'D' as const, spacingM: 0.04 };

  it('turns through a heading change and ends at the end pose', () => {
    // Forward from yaw 0 (heading -Z): 2 m straight, a 5 m right arc to -60 degrees, 3 m straight.
    const yaw = -Math.PI / 3;
    const end: [number, number, number] = [
      5 * (1 - Math.cos(yaw)) + 3 * Math.sin(Math.PI / 3), 0,
      -2 + 5 * Math.sin(yaw) - 3 * Math.cos(Math.PI / 3)];
    const path = rearAxlePath({ rearM: [0, 0, 0], yawRad: 0 }, { rearM: end, yawRad: yaw }, options);
    const last = path[path.length - 1];
    expect(path[0].rearM).toEqual([0, 0, 0]);
    last.rearM.forEach((value, axis) => expect(value).toBeCloseTo(end[axis], 6));
    expect(last.yawRad).toBeCloseTo(yaw, 6);
  });

  it('throws when the target is too close for the arc', () => {
    expect(() => rearAxlePath({ rearM: [0, 0, 0], yawRad: 0 },
      { rearM: [0.5, 0, -1], yawRad: -Math.PI / 3 }, options)).toThrow(/too close/);
  });
});

/** The scenario with every indicator checkpoint set to `value`, or removed when it is null. */
function withIndicator(scenario: ScenarioDefinition, value: 'left' | 'right' | null): ScenarioDefinition {
  return {
    ...scenario,
    steps: scenario.steps.map((step) => ({
      ...step,
      required: step.required.flatMap<Checkpoint>((checkpoint) => checkpoint.kind !== 'indicator' ? [checkpoint]
        : value === null ? [] : [{ ...checkpoint, value }]),
    })),
  };
}

describe('lessonSide', () => {
  it('gives right to lessons 3, 4, 5, 7, 8 and 9 and no side to 1, 2 and 6', () => {
    const right = [3, 4, 5, 7, 8, 9];
    for (const stageId of STAGE_IDS) {
      expect(lessonSide(scenarios[stageId]), `stage ${stageId}`).toBe(right.includes(stageId) ? 'right' : null);
    }
  });

  it('reads the indicator checkpoint before geometry', () => {
    expect(lessonSide(withIndicator(scenarios[3], 'left'))).toBe('left');
  });

  it('falls back to geometry without an indicator checkpoint', () => {
    const scenario = withIndicator(scenarios[3], null);
    expect(scenario.steps.flatMap((step) => step.required).some((c) => c.kind === 'indicator')).toBe(false);
    expect(lessonSide(scenario)).toBe('right');
  });
});
