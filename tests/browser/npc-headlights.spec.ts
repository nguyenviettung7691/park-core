import { expect, test, type Page } from '@playwright/test';
import { enterLessonMenu } from '../ui-journey';

test.use({ viewport: { width: 1280, height: 720 } });

interface RenderStats { readonly programs: number; readonly npcBeams: number }

/** Dev-only hook from preview.ts (absent from production builds). */
function renderStats(page: Page): Promise<RenderStats> {
  return page.evaluate(() => {
    const hook = (window as unknown as { __parkCoreRenderStats?: () => RenderStats })
      .__parkCoreRenderStats;
    if (!hook) throw new Error('__parkCoreRenderStats missing: browser tests need a dev build');
    return hook();
  });
}

test('night two-way drive: NPC beams and the L switch compile no new programs', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('#free-drive-map').selectOption('two-way');
  await page.locator('#free-drive-time').selectOption('night');
  await page.locator('#free-drive-weather').selectOption('clear');
  await expect(page.locator('#world-cars')).toBeChecked();
  await page.getByRole('button', { name: 'Lái tự do', exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();

  // Programs were pre-compiled at drive start. The first NPC car (+X) is not due until 2 s of
  // drive time and the -X car until 17 s (actor-schedules.ts), so no NPC beam lights the road yet.
  await page.waitForTimeout(1000);
  const before = await renderStats(page);
  expect(before.npcBeams).toBe(0);

  const headlights = page.locator('[data-lamp="headlights"]');
  await page.keyboard.press('l');
  await expect(headlights).toHaveAttribute('data-on', 'true');
  // An NPC beam appears while the learner's lamps are on, then the lamps go off again.
  await expect.poll(async () => (await renderStats(page)).npcBeams, { timeout: 40000 })
    .toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  await page.keyboard.press('l');
  await expect(headlights).toHaveAttribute('data-on', 'false');
  await page.waitForTimeout(1000);

  const after = await renderStats(page);
  expect(after.npcBeams).toBeGreaterThan(0);
  expect(after.programs).toBe(before.programs);
  expect(errors).toEqual([]);
});
