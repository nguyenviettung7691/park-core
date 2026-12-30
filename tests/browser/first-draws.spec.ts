import { expect, test } from '@playwright/test';
import { ENVIRONMENT_IDS } from '../../src/world/environments';
import type { FirstDrawsPlan, FirstDrawsReport } from './fixtures/first-draws';

/*
 * The picture hitched whenever something drew for the first time: the first car with its headlights on,
 * its first turn signal, its first time in the overhead view (#171), and again for the first car in the
 * reversing camera, which draws into another kind of picture (#195). All of that is done while loading now.
 * This counts it, so it says the same on a slow computer as on a fast one.
 */

/** Long enough for every car and walker to come by and light all its lamps (the last one is due at 60 s). */
const DRIVE_S = 75;
const LESSON_S = 40;
test.use({ viewport: { width: 640, height: 360 } });

const drives: readonly (FirstDrawsPlan & { readonly name: string })[] = [
  ...ENVIRONMENT_IDS.map((environmentId, i) => ({
    name: `free drive, ${environmentId}`, environmentId, seconds: DRIVE_S, pictures: 'low' as const,
    vehicleId: i % 2 === 0 ? 'sedan' as const : 'cuv' as const,
    conditions: { timeOfDay: 'night', weather: 'storm' } as const,
  })),
  // The other way to drive, in the lesson where the traffic has its headlights on. Also the better pictures:
  // once, because software GL takes long over them.
  {
    name: 'lesson 7', environmentId: 'garage', lesson: 7, seconds: LESSON_S, vehicleId: 'sedan', pictures: 'high',
    conditions: { timeOfDay: 'noon', weather: 'clear' },
  },
];

for (const { name, ...plan } of drives) {
  test(`draws nothing for the first time after loading: ${name}`, async ({ page }) => {
    test.setTimeout(6 * 60_000);
    await page.goto('/tests/browser/fixtures/first-draws.html');
    await page.waitForFunction(() => window.firstDraws !== undefined);
    const report: FirstDrawsReport = await page.evaluate((p) => window.firstDraws!(p), plan);
    test.info().annotations.push({ type: 'first-draws', description: JSON.stringify(report) });
    expect(report.stopped).toBeNull();
    // Traffic came by, and lights went on and off: without them there is nothing to prepare.
    expect(report.mostActors).toBeGreaterThan(0);
    expect(report.lightCounts.length).toBeGreaterThan(2);
    // The marked bay to practise in is new in a free drive too. In the alley none is near the start.
    expect(report.outlined).toBe(!('lesson' in plan) && plan.environmentId !== 'alley');
    expect(report.late).toEqual([]);
  });
}
