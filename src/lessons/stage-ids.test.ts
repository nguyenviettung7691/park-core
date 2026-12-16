import { describe, expect, it } from 'vitest';
import type { StageId } from '../contracts';
import { scenarios } from './scenarios';
import { LEGACY_STAGE_MAP, STAGE_IDS, isStageId, nextStageId } from './stage-ids';

describe('stage ids', () => {
  it('lists the lessons in path order, matching the scenario keys', () => {
    expect(STAGE_IDS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(Object.keys(scenarios).map(Number).sort((a, b) => a - b)).toEqual(STAGE_IDS);
    for (const [key, scenario] of Object.entries(scenarios)) expect(scenario.stageId).toBe(Number(key));
  });

  it('maps old lesson numbers to new ones', () => {
    expect(LEGACY_STAGE_MAP).toEqual({ 1: 1, 2: 2, 3: 4, 4: 6, 5: 9 });
  });

  it('recognises only listed ids', () => {
    expect(isStageId(3)).toBe(true);
    expect(isStageId(5)).toBe(true);
    expect(isStageId(7)).toBe(true);
    expect(isStageId(8)).toBe(true);
    expect(isStageId(10)).toBe(false);
    expect(isStageId(9)).toBe(true);
    expect(isStageId('1')).toBe(false);
    expect(isStageId(undefined)).toBe(false);
  });

  it('gives the next lesson on the path', () => {
    expect(nextStageId(2)).toBe(3);
    expect(nextStageId(3)).toBe(4);
    expect(nextStageId(4)).toBe(5);
    expect(nextStageId(5)).toBe(6);
    expect(nextStageId(6)).toBe(7);
    expect(nextStageId(7)).toBe(8);
    expect(nextStageId(8)).toBe(9);
    expect(nextStageId(9)).toBeNull();
    expect(nextStageId(10 as StageId)).toBeNull();
  });
});
