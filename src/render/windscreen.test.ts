// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import {
  createWindscreenOverlay, emptyDrops, stepDrops, WIPER_CYCLE_S, wiperAngleRad, type DropsState,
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
    setTransform: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), fillStyle: '', strokeStyle: '',
    lineWidth: 1, lineCap: 'butt',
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

it('draws two blade strokes while the wipers are mid-cycle', () => {
  const context = fakeContext();
  const overlay = createWindscreenOverlay(document.createElement('div'));
  overlay.draw(run(0.25, 0, true), true);
  expect(context.lineTo).toHaveBeenCalledTimes(2);
  expect(context.stroke.mock.calls.length).toBeGreaterThanOrEqual(2);
});

it('draws no blades while parked', () => {
  const context = fakeContext();
  const overlay = createWindscreenOverlay(document.createElement('div'));
  overlay.draw(run(2, 1, false), true);
  expect(context.lineTo).not.toHaveBeenCalled();
});

it('clears once when the blades park on a dry glass, then stops repainting', () => {
  const context = fakeContext();
  const overlay = createWindscreenOverlay(document.createElement('div'));
  overlay.draw(run(0.25, 0, true), true);
  const parked = run(2, 0, false);
  overlay.draw(parked, true);
  overlay.draw(parked, true);
  expect(context.clearRect).toHaveBeenCalledTimes(2);
});
