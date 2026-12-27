import { afterEach, expect, it, vi } from 'vitest';
import { measureDisplayPace } from './display-pace';

/** A browser that calls back every `intervals()` ms. */
function fakeFrames(interval: (index: number) => number) {
  let pending: { id: number; callback: FrameRequestCallback } | null = null;
  let id = 0, stamp = 1000, index = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending = { id: ++id, callback };
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => { if (pending?.id === handle) pending = null; });
  return {
    get waiting() { return pending !== null; },
    run(count = 100) {
      for (let i = 0; i < count && pending; i++) {
        const { callback } = pending;
        pending = null;
        stamp += interval(index++);
        callback(stamp);
      }
    },
  };
}
afterEach(() => vi.unstubAllGlobals());

it.each([[60], [30], [144]])('finds the pace of a %i Hz screen', (hz) => {
  const frames = fakeFrames(() => 1000 / hz);
  const done = vi.fn();
  measureDisplayPace(done);
  frames.run();
  expect(done).toHaveBeenCalledOnce();
  expect(done.mock.calls[0]![0]).toBeCloseTo(1000 / hz, 6);
  expect(frames.waiting).toBe(false);
});

it('is not misled by the panel being drawn, or by a hidden tab that stopped the frames for a minute', () => {
  const frames = fakeFrames((index) => index === 1 ? 60_000 : index < 7 ? 50 : 1000 / 60);
  const done = vi.fn();
  measureDisplayPace(done);
  frames.run();
  expect(done.mock.calls[0]![0]).toBeCloseTo(1000 / 60, 6);
});

it('takes a third of a second at 60 Hz', () => {
  let elapsed = 0;
  const frames = fakeFrames(() => { elapsed += 1000 / 60; return 1000 / 60; });
  measureDisplayPace(vi.fn());
  frames.run();
  expect(elapsed).toBeLessThan(360);
});

it('stops when told to, without an answer', () => {
  const frames = fakeFrames(() => 1000 / 60);
  const done = vi.fn();
  const stop = measureDisplayPace(done);
  frames.run(5);
  stop();
  expect(frames.waiting).toBe(false);
  frames.run();
  expect(done).not.toHaveBeenCalled();
});
