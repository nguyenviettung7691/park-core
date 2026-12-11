// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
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

afterEach(() => vi.restoreAllMocks());

function fakeContext() {
  const context = {
    clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(),
    setTransform: vi.fn(), fillStyle: '', strokeStyle: '', lineWidth: 1,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(context as unknown as CanvasRenderingContext2D);
  return context;
}

it('skips repainting a glass that was and still is dry', () => {
  const context = fakeContext();
  const overlay = createWindscreenOverlay(document.createElement('div'));
  overlay.draw(emptyDrops(), true);
  overlay.draw(emptyDrops(), true);
  expect(context.clearRect).not.toHaveBeenCalled();
  overlay.draw(run(1, 1, false), true);
  expect(context.clearRect).toHaveBeenCalledTimes(1);
  expect(context.arc).toHaveBeenCalledTimes(12);
  // Wiped dry: one clear, then nothing more while it stays dry.
  overlay.draw(emptyDrops(), true);
  overlay.draw(emptyDrops(), true);
  expect(context.clearRect).toHaveBeenCalledTimes(2);
});

it('sizes the backing store on resize with the device pixel ratio, not per frame', () => {
  const context = fakeContext();
  const parent = document.createElement('div');
  const overlay = createWindscreenOverlay(parent);
  const canvas = parent.querySelector('canvas')!;
  const clientWidth = vi.spyOn(canvas, 'clientWidth', 'get');
  overlay.resize(400, 200, 2);
  expect([canvas.width, canvas.height]).toEqual([800, 400]);
  expect(context.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);
  overlay.draw(run(1, 1, false), true);
  expect(clientWidth).not.toHaveBeenCalled();
  // Drops are placed in CSS pixels: x = 0.5 of a 400 px wide glass.
  expect(context.arc.mock.calls[0]?.[0]).toBe(200);
  expect(context.clearRect).toHaveBeenLastCalledWith(0, 0, 400, 200);
});

it('hides the overlay on request', () => {
  fakeContext();
  const parent = document.createElement('div');
  const overlay = createWindscreenOverlay(parent);
  const canvas = parent.querySelector('canvas')!;
  overlay.draw(run(1, 1, false), true);
  expect(canvas.hidden).toBe(false);
  overlay.hide();
  expect(canvas.hidden).toBe(true);
});
