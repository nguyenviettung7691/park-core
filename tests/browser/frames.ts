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
  // Software GL can draw only a few frames per second: allow 250 ms per frame, at least 5 s.
  await expect.poll(async () => (await renderStats(page)).frames,
    { intervals: [16, 32, 50], timeout: Math.max(5000, count * 250) })
    .toBeGreaterThanOrEqual(start + count);
}

/** Waits until `seconds` more of simulated drive time have passed. */
export async function waitForSimulation(page: Page, seconds: number): Promise<void> {
  const start = (await renderStats(page)).simulationS;
  // Simulation time can fall behind wall time on slow frames: allow 15x, at least 5 s.
  await expect.poll(async () => (await renderStats(page)).simulationS,
    { intervals: [16, 32, 50], timeout: Math.max(5000, seconds * 15_000) })
    .toBeGreaterThanOrEqual(start + seconds);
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
