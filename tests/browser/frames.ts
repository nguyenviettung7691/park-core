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

/** Waits until the app has drawn `count` more frames (gamepads are polled once per frame). */
export async function waitForFrames(page: Page, count: number): Promise<void> {
  const start = (await renderStats(page)).frames;
  await expect.poll(async () => (await renderStats(page)).frames, { intervals: [16, 32, 50] })
    .toBeGreaterThanOrEqual(start + count);
}

/** Waits until `seconds` more of simulated drive time have passed. */
export async function waitForSimulation(page: Page, seconds: number): Promise<void> {
  const start = (await renderStats(page)).simulationS;
  await expect.poll(async () => (await renderStats(page)).simulationS, { intervals: [16, 32, 50] })
    .toBeGreaterThanOrEqual(start + seconds);
}
