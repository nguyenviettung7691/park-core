import { describe, expect, it } from 'vitest';
import type { Gear } from '../contracts';
import {
  GATE_GEARS, PARKED_SHIFTER, engagedGear, pathTo, seatedAt, shifterOf, stepShifter,
  type ShifterState,
} from './shifter';

function replay(from: ShifterState, path: readonly ('left' | 'right' | 'up' | 'down')[]): ShifterState[] {
  const states = [from];
  for (const move of path) {
    const next = stepShifter(states[states.length - 1], move);
    expect(next).not.toBeNull();
    states.push(next as ShifterState);
  }
  return states;
}

describe('shifter', () => {
  it('moves only along the gate', () => {
    expect(stepShifter(PARKED_SHIFTER, 'right')).toEqual({ row: 0, seated: false });
    expect(stepShifter(PARKED_SHIFTER, 'up')).toBeNull();
    expect(stepShifter(PARKED_SHIFTER, 'down')).toBeNull();
    expect(stepShifter(PARKED_SHIFTER, 'left')).toBeNull();
    expect(stepShifter({ row: 0, seated: false }, 'up')).toBeNull();
    expect(stepShifter({ row: 3, seated: false }, 'down')).toBeNull();
    expect(stepShifter({ row: 1, seated: false }, 'right')).toBeNull();
    expect(stepShifter({ row: 2, seated: false }, 'left')).toEqual({ row: 2, seated: true });
  });

  it('engages only when seated', () => {
    expect(engagedGear({ row: 3, seated: true })).toBe('D');
    expect(engagedGear({ row: 3, seated: false })).toBe('N');
  });

  it('plans the shortest gate path', () => {
    expect(pathTo(PARKED_SHIFTER, 'D')).toEqual(['right', 'down', 'down', 'down', 'left']);
    expect(pathTo(seatedAt('D'), 'R')).toEqual(['right', 'up', 'up', 'left']);
    expect(pathTo(seatedAt('N'), 'N')).toEqual([]);
    expect(pathTo({ row: 1, seated: false }, 'P')).toEqual(['up', 'left']);
    for (const from of GATE_GEARS) {
      for (const to of GATE_GEARS) {
        const states = replay(seatedAt(from), pathTo(seatedAt(from), to));
        expect(states[states.length - 1]).toEqual(seatedAt(to));
      }
    }
  });

  it('never seats R on the way to D or N', () => {
    for (const target of ['D', 'N'] as Gear[]) {
      const states = replay(PARKED_SHIFTER, pathTo(PARKED_SHIFTER, target));
      for (const s of states.slice(0, -1)) expect(engagedGear(s)).not.toBe('R');
    }
  });

  it('falls back to the seated gear when telemetry has no shifter', () => {
    expect(shifterOf({ gear: 'R' })).toEqual({ row: 1, seated: true });
    expect(shifterOf({ gear: 'D', shifter: { row: 2, seated: false } })).toEqual({ row: 2, seated: false });
  });
});
