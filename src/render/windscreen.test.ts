import { expect, it } from 'vitest';
import {
  clipBlade, emptyDrops, stepDrops, WIPER_BLADES, WIPER_CYCLE_S, wiperAngleRad, type DropsState,
} from './windscreen';

const random = () => 0.5;
function run(seconds: number, rain: number, wipers: boolean, start: DropsState = emptyDrops()) {
  let state = start;
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) state = stepDrops(state, 1 / 60, rain, wipers, random);
  return state;
}

it('builds up rain x 12 drops per second', () => {
  expect(run(2, 1, false).drops).toHaveLength(24);
});
it('caps the build-up at 150 drops', () => {
  expect(run(20, 1, false).drops).toHaveLength(150);
});
function grid(): DropsState {
  const drops = [];
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) drops.push({ x: (i + 0.5) / 20, y: (j + 0.5) / 20, radiusPx: 2 });
  return { ...emptyDrops(), drops };
}
it('one wiper cycle clears at least 90% of a dry-weather glass', () => {
  expect(run(WIPER_CYCLE_S, 0, true, grid()).drops.length).toBeLessThanOrEqual(40);
});
it('clears only drops a blade has passed: a quarter cycle leaves drops the blades have not reached', () => {
  const after = run(WIPER_CYCLE_S / 4, 0, true, grid()).drops.length;
  expect(after).toBeGreaterThan(40);
  expect(after).toBeLessThan(400);
});
it('keeps the glass mostly clear in a storm with wipers on', () => {
  const s = run(10, 1, true);
  expect(s.drops.length).toBeLessThan(run(10, 1, false).drops.length / 3);
});
it('wipers off leaves the blades parked and drops untouched', () => {
  const s = run(2, 0, false, grid());
  expect(s.wiper.phase).toBe(0);
  expect(s.drops).toHaveLength(400);
});
it('switching off mid-stroke finishes the cycle, then parks', () => {
  const mid = run(0.3, 0, true);
  expect(mid.wiper.phase).toBeGreaterThan(0);
  const parked = run(0.75, 0, false, mid);
  expect(parked.wiper.phase).toBe(0);
  expect(run(1, 0, false, parked).wiper.phase).toBe(0);
});
it('turning on again mid-return continues from the current phase', () => {
  const returning = run(0.3, 0, false, run(0.4, 0, true));
  const resumed = stepDrops(returning, 1 / 60, 0, true, random);
  expect(resumed.wiper.phase).toBeCloseTo(returning.wiper.phase + 1 / 60 / WIPER_CYCLE_S, 6);
});
it('no time passing means no blade motion', () => {
  const s = run(0.2, 0, true, grid());
  expect(stepDrops(s, 0, 0, true, random)).toEqual(s);
});
it('wiperAngleRad is 0 parked and largest mid-cycle', () => {
  expect(wiperAngleRad(0)).toBe(0);
  expect(wiperAngleRad(0.5)).toBeGreaterThan(wiperAngleRad(0.25));
  expect(wiperAngleRad(1)).toBeCloseTo(0, 9);
});
it('adds no drops without rain', () => {
  expect(run(5, 0, false).drops).toHaveLength(0);
});

it('clips a blade to the glass and drops a blade that is off it', () => {
  for (const blade of WIPER_BLADES) {
    expect(clipBlade(blade, 0)).toBeNull(); // parked below the glass
    for (const phase of [0.2, 0.5 * 0.7, 0.4]) {
      const clipped = clipBlade(blade, wiperAngleRad(phase))!;
      expect(clipped).not.toBeNull();
      for (const value of clipped.flat()) {
        expect(value).toBeGreaterThanOrEqual(-1e-9);
        expect(value).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  }
  // Straight up from its pivot, the left blade crosses the whole glass.
  const [from, to] = clipBlade(WIPER_BLADES[0]!, Math.PI / 2)!;
  expect(from[0]).toBeCloseTo(0.28); expect(from[1]).toBeCloseTo(1);
  expect(to[0]).toBeCloseTo(0.28); expect(to[1]).toBeCloseTo(0);
});
