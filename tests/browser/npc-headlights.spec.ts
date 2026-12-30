import { expect, test } from '@playwright/test';
import { choose, enterLessonMenu, startFreeDrive } from '../ui-journey';
import type { HeadlampView } from './fixtures/headlamps';
import { renderStats, untilSimulated, waitForFrames, waitForSimulation } from './frames';

test.use({ viewport: { width: 1280, height: 720 } });

test('night two-way drive: NPC beams and the L switch compile no new programs', async ({ page }) => {
  // A hang guard: on CI's software GL the 25 simulated seconds below take about 1.5 minutes.
  test.setTimeout(6 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await enterLessonMenu(page);
  await choose(page, 'free-drive-map', 'two-way');
  await choose(page, 'free-drive-time', 'night');
  await choose(page, 'free-drive-weather', 'clear');
  await expect(page.locator('#world-cars')).toBeChecked();
  await startFreeDrive(page);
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

test('the halo of a headlamp shows from ahead, not from the side or through a wall', async ({ page }) => {
  await page.goto('/tests/browser/fixtures/headlamps.html');
  await page.waitForFunction(() => window.measureHeadlamps !== undefined);
  for (const model of ['sedan', 'cuv'] as const) {
    const measure = (view: HeadlampView) => page.evaluate(([car, from]) => window.measureHeadlamps!(car, from), [model, view] as const);
    const ahead = await measure({ roundDeg: 0 });
    // The panels alone are about 110 pixels.
    expect(ahead.changed, `${model} from ahead`).toBeGreaterThan(1000);
    // It gets weaker towards the side, and is not seen from there or from behind.
    const slanting = await measure({ roundDeg: 45 });
    expect(slanting.added).toBeGreaterThan(0.2 * ahead.added);
    expect(slanting.added).toBeLessThan(0.75 * ahead.added);
    expect((await measure({ roundDeg: 88 })).added).toBeLessThan(0.1 * ahead.added);
    expect((await measure({ roundDeg: 180 })).changed, `${model} from behind`).toBe(0);
    for (const roundDeg of [0, 45]) {
      // A wall hides it all, even one right before the car. The car itself never cuts it.
      expect((await measure({ roundDeg, wallAheadM: 0.05 })).changed, `${model} behind a wall, ${roundDeg} degrees`).toBe(0);
      const whole = await measure({ roundDeg, bare: true }), onCar = await measure({ roundDeg });
      expect(Math.abs(onCar.changed - whole.changed), `${model} cut by its body, ${roundDeg} degrees`)
        .toBeLessThan(0.05 * whole.changed);
      // It lights what is behind it. Only the panels cover that.
      expect(whole.covered, `${model} covers, ${roundDeg} degrees`).toBeLessThan(0.15 * whole.changed);
    }
  }
});
