import type { Page } from '@playwright/test';

/** Milliseconds from one frame to the next, as the page's own clock tells it. */
export interface Pace {
  /** While the car can be driven. */
  readonly drivingMs: number;
  /** While a panel is open and the app draws nothing: how fast the screen itself is. */
  readonly idleMs: number;
}

declare global {
  interface Window { testPace: Pace }
}

/**
 * Gives the page a clock that moves by a set amount with every frame, whatever this computer needs to draw one. So a
 * slow drive, a slow screen and a fast computer look the same on every test runner. Call it before `page.goto`.
 */
export async function paceFrames(page: Page, pace: Pace): Promise<void> {
  await page.addInitScript((initial) => {
    window.testPace = initial;
    const nextFrame = window.requestAnimationFrame.bind(window);
    let now = 0, lastId = 0, scheduled = false;
    const waiting = new Map<number, FrameRequestCallback>();
    function frame() {
      scheduled = false;
      const driving = document.querySelector<HTMLElement>('#hud')?.dataset.session === 'running';
      now += driving ? window.testPace.drivingMs : window.testPace.idleMs;
      for (const [id, callback] of [...waiting]) {
        // One callback may cancel the next.
        if (waiting.delete(id)) callback(now);
      }
    }
    window.requestAnimationFrame = (callback) => {
      waiting.set(++lastId, callback);
      if (!scheduled) { scheduled = true; nextFrame(frame); }
      return lastId;
    };
    window.cancelAnimationFrame = (id) => { waiting.delete(id); };
    performance.now = () => now;
  }, pace);
}

export const setPace = (page: Page, pace: Pace): Promise<void> =>
  page.evaluate((next) => { window.testPace = next; }, pace);
