// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createPauseButtonWatch } from './pause-button';

afterEach(() => vi.restoreAllMocks());

function setup() {
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => { frames.delete(handle); });
  let state: boolean | null = false;
  const press = vi.fn();
  const watch = createPauseButtonWatch(() => state, press);
  return {
    watch, press, frames,
    /** Sets the button and runs one frame. */
    poll(next: boolean | null) {
      state = next;
      const [[handle, callback]] = [...frames];
      frames.delete(handle!);
      callback!(0);
    },
  };
}

it('ignores the press that paused until the button is released, then fires once per press', () => {
  const f = setup();
  f.watch.setActive(true);
  f.poll(true); f.poll(true);
  expect(f.press).not.toHaveBeenCalled();
  f.poll(false); f.poll(true); f.poll(true);
  expect(f.press).toHaveBeenCalledTimes(1);
  f.poll(false); f.poll(true);
  expect(f.press).toHaveBeenCalledTimes(2);
});

it('needs a fresh release after the button could not be read', () => {
  const f = setup();
  f.watch.setActive(true);
  f.poll(false); f.poll(null); f.poll(true);
  expect(f.press).not.toHaveBeenCalled();
});

it('keeps one loop and its state when activated again', () => {
  const f = setup();
  f.watch.setActive(true);
  f.poll(false);
  f.watch.setActive(true);
  expect(f.frames.size).toBe(1);
  f.poll(true);
  expect(f.press).toHaveBeenCalledOnce();
});

it('polls nothing while inactive, and needs a release again once reactivated', () => {
  const f = setup();
  f.watch.setActive(true);
  f.poll(false);
  f.watch.setActive(false);
  expect(f.frames.size).toBe(0);
  f.watch.setActive(true);
  f.poll(true);
  expect(f.press).not.toHaveBeenCalled();
});

it('stops when the press deactivates it', () => {
  const f = setup();
  f.press.mockImplementation(() => f.watch.setActive(false));
  f.watch.setActive(true);
  f.poll(false); f.poll(true);
  expect(f.press).toHaveBeenCalledOnce();
  expect(f.frames.size).toBe(0);
});
