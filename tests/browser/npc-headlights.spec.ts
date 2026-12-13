import { expect, test } from '@playwright/test';
import { enterLessonMenu } from '../ui-journey';
import { renderStats, untilSimulated, waitForFrames, waitForSimulation } from './frames';

test.use({ viewport: { width: 1280, height: 720 } });

test('night two-way drive: NPC beams and the L switch compile no new programs', async ({ page }) => {
  // A hang guard: on CI's software GL the 25 simulated seconds below take about 1.5 minutes.
  test.setTimeout(6 * 60_000);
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

  // Programs were pre-compiled at drive start. No NPC car is due before 2 s of drive time
  // (actor-schedules.ts), so no NPC beam lights the road yet.
  await waitForSimulation(page, 1);
  const before = await renderStats(page);
  expect(before.npcBeams).toBe(0);

  const headlights = page.locator('[data-lamp="headlights"]');
  await page.keyboard.press('l');
  await expect(headlights).toHaveAttribute('data-on', 'true');
  // An NPC beam appears while the learner's lamps are on, then the lamps go off again. The +X
  // car waits off the map while the learner sits at its start (twoWay.test.ts), so the first beam
  // is the -X car's, due at 17 s of drive time.
  await untilSimulated(page, 25, async () => (await renderStats(page)).npcBeams > 0, 'an NPC beam');
  await waitForFrames(page, 30);
  await page.keyboard.press('l');
  await expect(headlights).toHaveAttribute('data-on', 'false');
  await waitForFrames(page, 30);

  const after = await renderStats(page);
  expect(after.npcBeams).toBeGreaterThan(0);
  expect(after.programs).toBe(before.programs);
  expect(errors).toEqual([]);
});
