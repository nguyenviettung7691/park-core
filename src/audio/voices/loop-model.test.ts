import { describe, expect, it } from 'vitest';
import { createWiperClock, steeringWhirrLevel, wiperSweepDue } from './loop-model';

describe('wiperSweepDue', () => {
  it('sweeps at once when switched on, then every 0.7 s without catch-up', () => {
    const clock = createWiperClock();
    expect(wiperSweepDue(clock, 0, false)).toBe(false);
    expect(wiperSweepDue(clock, 1, true)).toBe(true);
    expect(wiperSweepDue(clock, 1.5, true)).toBe(false);
    expect(wiperSweepDue(clock, 1.7, true)).toBe(true);
    expect(wiperSweepDue(clock, 5, true)).toBe(true);
    expect(wiperSweepDue(clock, 5.1, true)).toBe(false);
    expect(wiperSweepDue(clock, 5.7, true)).toBe(true);
  });

  it('is due at once again after being switched off and on', () => {
    const clock = createWiperClock();
    expect(wiperSweepDue(clock, 0, true)).toBe(true);
    expect(wiperSweepDue(clock, 0.1, false)).toBe(false);
    expect(wiperSweepDue(clock, 0.2, true)).toBe(true);
  });
});

describe('steeringWhirrLevel', () => {
  it('is silent with ignition off, bad input or a tiny rate', () => {
    expect(steeringWhirrLevel(1, false)).toBe(0);
    expect(steeringWhirrLevel(Number.NaN, true)).toBe(0);
    expect(steeringWhirrLevel(Infinity, true)).toBe(0);
    expect(steeringWhirrLevel(0.01, true)).toBe(0);
  });

  it('scales with the rate magnitude up to 1', () => {
    expect(steeringWhirrLevel(1, true)).toBeCloseTo(0.5);
    expect(steeringWhirrLevel(-1, true)).toBeCloseTo(0.5);
    expect(steeringWhirrLevel(5, true)).toBe(1);
  });
});
