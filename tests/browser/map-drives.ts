import { expect, type Page } from '@playwright/test';
import { choose, startFreeDrive } from '../ui-journey';
import { renderStats } from './frames';
import type {} from './lesson-driver';

/** Starts free drive and returns the set of environment GLB ids requested while it loads. */
export async function driveOn(page: Page, id: string): Promise<string[]> {
  const requested = new Set<string>();
  const onRequest = (request: { url(): string }) => {
    const match = /\/assets\/environments\/([^/?]+)\.glb/.exec(request.url());
    if (match) requested.add(match[1]!);
  };
  page.on('request', onRequest);
  const loaded = page.waitForResponse((response) =>
    response.url().includes(`/assets/environments/${id}.glb`) && response.status() === 200);
  await startFreeDrive(page);
  await loaded;
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();
  page.off('request', onRequest);
  return [...requested];
}

/** Picks a map with nothing moving in it, which makes a drive there repeatable. */
export async function pickQuietMap(page: Page, id: string) {
  await choose(page, 'free-drive-map', id);
  for (const id of ['world-cars', 'world-pedestrians']) {
    await page.locator(`label[for="${id}"]`).click();
    await expect(page.locator(`#${id}`)).not.toBeChecked();
  }
}

/** After a contact: `take` accepts the offer to put the car back nearby, and the same drive goes on there (#203). */
export async function putBackNearby(page: Page, take: () => Promise<void>) {
  const telemetry = async () =>
    (await page.evaluate(() => window.parkObs.poll({ steering: 0, throttle: 0, brake: 0 }))).telemetry;
  await expect(page.getByRole('button', { name: 'Đặt lại gần đây', exact: true })).toBeFocused();
  const hit = (await telemetry())!;
  const { simulationS } = await renderStats(page);
  await take();
  await expect(page.locator('.pause-dock')).toHaveCount(0);
  await expect.poll(async () => (await telemetry())?.gear).toBe('P');
  const stood = (await telemetry())!;
  expect(stood.parkingBrake).toBe(true);
  expect(stood.totalSpeedMps).toBeLessThan(0.05);
  const [x, , z] = stood.pose.positionM;
  // The last reading before the contact can be a little back, so less than the 5 m of the way itself.
  const backM = Math.hypot(x - hit.pose.positionM[0], z - hit.pose.positionM[2]);
  expect(backM).toBeGreaterThan(3);
  // Both would begin again in a new drive.
  expect(stood.simulationTimeS).toBeGreaterThan(hit.simulationTimeS);
  expect((await renderStats(page)).simulationS).toBeGreaterThanOrEqual(simulationS);
  return { x, z };
}
