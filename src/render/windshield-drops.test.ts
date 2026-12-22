import { expect, it } from 'vitest';
import { windshieldHalfWidthM, windshields } from '../vehicle/asset-contract';
import {
  emptyDrops, fullDrops, stepDrops, wiperAngleRad, WIPER_CYCLE_S, type Drop, type DropsState,
} from './windshield-drops';

const glass = windshields.sedan;
const middle = () => 0.5;

/** A repeatable stand-in for Math.random. */
function seeded(seed = 1): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

function run(seconds: number, rain: number, wipers: boolean, start: DropsState = emptyDrops(),
  random: () => number = middle, on = glass) {
  let state = start;
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) state = stepDrops(state, 1 / 60, rain, wipers, random, on);
  return state;
}

/** 400 drops spread over the whole glass. */
function grid(on = glass): DropsState {
  const drops: Drop[] = [];
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) {
    const yM = (j + 0.5) / 20 * on.heightM;
    drops.push({ xM: ((i + 0.5) / 10 - 1) * windshieldHalfWidthM(on, yM), yM, radiusM: 0.003 });
  }
  return { ...emptyDrops(), drops };
}

it('builds up rain x 12 drops per second', () => {
  expect(run(2, 1, false).drops).toHaveLength(24);
});
it('caps the build-up at 150 drops', () => {
  expect(run(20, 1, false).drops).toHaveLength(150);
});
it('adds no drops without rain', () => {
  expect(run(5, 0, false).drops).toHaveLength(0);
});
it.each(['sedan', 'cuv'] as const)('lands every drop on the %s glass, 2 to 6 mm in radius', (id) => {
  const on = windshields[id];
  const { drops } = run(13, 1, false, emptyDrops(), seeded(), on);
  expect(drops).toHaveLength(150);
  for (const { xM, yM, radiusM } of [...drops, ...fullDrops(on, seeded(7)).drops]) {
    expect(yM).toBeGreaterThanOrEqual(0);
    expect(yM).toBeLessThanOrEqual(on.heightM);
    expect(Math.abs(xM)).toBeLessThanOrEqual(windshieldHalfWidthM(on, yM));
    expect(radiusM).toBeGreaterThanOrEqual(0.002);
    expect(radiusM).toBeLessThanOrEqual(0.006);
  }
});
it('starts full with 150 drops at the given wiper phase', () => {
  const state = fullDrops(glass, seeded(), 0.25);
  expect(state.drops).toHaveLength(150);
  expect(state.wiper.phase).toBe(0.25);
  expect(emptyDrops(0.4).wiper.phase).toBe(0.4);
});
it.each(['sedan', 'cuv'] as const)('one wiper cycle clears at least 70%% of the %s glass', (id) => {
  const on = windshields[id];
  const left = run(WIPER_CYCLE_S, 0, true, grid(on), middle, on).drops.length;
  expect((400 - left) / 400).toBeGreaterThanOrEqual(0.7);
});
it('clears only drops a blade has passed', () => {
  const quarter = run(WIPER_CYCLE_S / 4, 0, true, grid()).drops.length;
  const whole = run(WIPER_CYCLE_S, 0, true, grid()).drops.length;
  expect(quarter).toBeGreaterThan(whole);
  expect(quarter).toBeLessThan(400);
});
it('never clears drops outside both arcs', () => {
  const once = run(WIPER_CYCLE_S, 0, true, grid());
  expect(once.drops.length).toBeGreaterThan(0);
  expect(run(10 * WIPER_CYCLE_S, 0, true, once).drops).toEqual(once.drops);
});
it('a slow frame across the turn clears the same drops as many short ones', () => {
  const start = run(0.2, 0, true, grid());
  const slow = stepDrops(start, 0.6, 0, true, middle, glass);
  expect(slow.drops).toEqual(run(0.6, 0, true, start).drops);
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
  const resumed = stepDrops(returning, 1 / 60, 0, true, middle, glass);
  expect(resumed.wiper.phase).toBeCloseTo(returning.wiper.phase + 1 / 60 / WIPER_CYCLE_S, 6);
});
it('no time passing changes nothing', () => {
  const s = run(0.2, 0, true, grid());
  expect(stepDrops(s, 0, 0, true, middle, glass)).toEqual(s);
});
it('keeps the same drops array while nothing lands or is wiped', () => {
  const s = grid();
  expect(stepDrops(s, 1 / 60, 0, false, middle, glass).drops).toBe(s.drops);
});
it('turns the arm from rest to the full sweep at mid-cycle and back', () => {
  expect(wiperAngleRad(0, 1.6)).toBe(0);
  expect(wiperAngleRad(0.5, 1.6)).toBeCloseTo(1.6, 9);
  expect(wiperAngleRad(0.25, 1.6)).toBeCloseTo(0.8, 9);
  expect(wiperAngleRad(1, 1.6)).toBeCloseTo(0, 9);
});
