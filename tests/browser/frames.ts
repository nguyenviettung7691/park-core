import { expect, type Page } from '@playwright/test';

export interface RenderStats {
  readonly programs: number;
  readonly npcBeams: number;
  /** Frames drawn since the drive started. */
  readonly frames: number;
  /** Simulated seconds since the drive started (stops while paused). */
  readonly simulationS: number;
}

/** Dev-only hook from src/render/preview.ts (absent from production builds), during a drive only. */
export function renderStats(page: Page): Promise<RenderStats> {
  return page.evaluate(() => {
    const hook = (window as unknown as { __parkCoreRenderStats?: () => RenderStats })
      .__parkCoreRenderStats;
    if (!hook) throw new Error('__parkCoreRenderStats missing: browser tests need a dev build');
    return hook();
  });
}

/** Waits until the drive has drawn `count` more frames (for gamepad input use waitForAnimationFrames). */
export async function waitForFrames(page: Page, count: number): Promise<void> {
  const start = (await renderStats(page)).frames;
  // Software GL can draw only a few frames per second (CI: about 3.6 with NPC beams lit at night):
  // allow 700 ms per frame, at least 5 s.
  await expect.poll(async () => (await renderStats(page)).frames,
    { intervals: [16, 32, 50], timeout: Math.max(5000, count * 700) })
    .toBeGreaterThanOrEqual(start + count);
}

/**
 * Wall time allowed per simulated second. A frame advances the simulation by at most 1/15 s
 * (src/clock.ts), so at low frame rates it falls behind wall time: CI's software GL measured about
 * 0.47x on lesson maps and 0.24x (3.6 FPS) with NPC beams lit at night. Ten times leaves room for a
 * slower runner while a stalled drive still fails.
 */
export const WALL_MS_PER_SIMULATED_S = 10_000;

/** Waits until `seconds` more of simulated drive time have passed. */
export async function waitForSimulation(page: Page, seconds: number): Promise<void> {
  const start = (await renderStats(page)).simulationS;
  await expect.poll(async () => (await renderStats(page)).simulationS,
    { intervals: [16, 32, 50], timeout: Math.max(5000, seconds * WALL_MS_PER_SIMULATED_S) })
    .toBeGreaterThanOrEqual(start + seconds);
}

/** Simulated seconds of the drive, or null once it has ended: a lesson takes its counters with it. */
function simulatedS(page: Page): Promise<number | null> {
  return page.evaluate(() => (window as unknown as { __parkCoreRenderStats?: () => RenderStats })
    .__parkCoreRenderStats?.().simulationS ?? null);
}

/**
 * Polls `met` until it holds. Fails once `seconds` of simulated drive time pass without it, so the
 * budget is the app's time, not the runner's (wall time is capped only to catch a stalled drive).
 */
export async function untilSimulated(
  page: Page, seconds: number, met: () => Promise<boolean>, what: string,
): Promise<void> {
  const start = (await renderStats(page)).simulationS;
  let state: 'waiting' | 'met' | 'expired' = 'waiting';
  const message = `${what} within ${seconds} simulated seconds`;
  await expect.poll(async () => {
    if (await met()) state = 'met';
    else if ((await simulatedS(page) ?? start) - start > seconds) state = 'expired';
    return state;
  }, { intervals: [50, 100, 250], timeout: Math.max(5000, seconds * WALL_MS_PER_SIMULATED_S), message })
    .not.toBe('waiting');
  expect(state, message).toBe('met');
}

/**
 * Waits for `count` page animation frames. Unlike waitForFrames this also ticks in menus and while
 * a drive is paused, where gamepad buttons are still polled once per animation frame.
 */
export async function waitForAnimationFrames(page: Page, count: number): Promise<void> {
  await page.evaluate((n) => new Promise<void>((resolve) => {
    let left = n;
    const step = () => { left -= 1; if (left <= 0) resolve(); else requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), count);
}
