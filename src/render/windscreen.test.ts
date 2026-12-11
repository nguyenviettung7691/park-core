// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createWindscreenOverlay, emptyDrops, stepDrops, type DropsState } from './windscreen';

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
it('clears every drop after one second with wipers on', () => {
  const wet = run(5, 1, false);
  expect(wet.drops.length).toBeGreaterThan(0);
  expect(run(1, 1, true, wet).drops).toHaveLength(0);
});
it('adds no drops without rain', () => {
  expect(run(5, 0, false).drops).toHaveLength(0);
});

it('mounts a non-interactive hidden canvas and removes it on dispose', () => {
  const parent = document.createElement('div');
  const overlay = createWindscreenOverlay(parent);
  const canvas = parent.querySelector('canvas')!;
  expect(canvas.style.pointerEvents).toBe('none');
  expect(canvas.getAttribute('aria-hidden')).toBe('true');
  overlay.draw(run(2, 1, false), false);
  expect(canvas.hidden).toBe(true);
  overlay.draw(run(2, 1, false), true);
  expect(canvas.hidden).toBe(false);
  overlay.dispose();
  expect(parent.querySelector('canvas')).toBeNull();
});
