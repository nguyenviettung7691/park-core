import { expect, type Page } from '@playwright/test';
import { choose } from '../ui-journey';
import type { StageId, VehicleId } from '../../src/contracts';
import { STAGE_IDS } from '../../src/lessons/stage-ids';
import { vi } from '../../src/messages';
import { ensureGamepadReady } from './lesson-driver';

export async function openMenuAfterReload(page: Page) {
  await page.reload();
  await expect(page.locator('#start-stage')).toBeVisible();
  await ensureGamepadReady(page);
}

export async function startStage(
  page: Page, vehicleId: VehicleId, stageId: StageId, capture?: (name: string) => Promise<void>,
) {
  await choose(page, 'vehicle', vehicleId);
  for (const other of STAGE_IDS) {
    const choice = page.locator(`[data-stage-id="${other}"]`);
    if (STAGE_IDS.indexOf(other) <= STAGE_IDS.indexOf(stageId)) await expect(choice).not.toHaveAttribute('data-locked', 'true');
    else await expect(choice).toHaveAttribute('data-locked', 'true');
  }
  await page.locator(`[data-stage-id="${stageId}"]`).click();
  await expect(page.locator(`[data-stage-id="${stageId}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: vi.startStage, exact: true }).click();
  await expect(page.getByRole('heading', { name: vi[`stage${stageId}`], exact: true })).toBeVisible();
  await expect(page.locator('#screen-layer')).toContainText(vehicleId === 'sedan' ? vi.sedan : vi.cuv);
  await page.getByRole('button', { name: vi.startDriving, exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  await expect.poll(() => page.evaluate(() =>
    document.pointerLockElement === document.querySelector('#simulation'))).toBe(true);
  await expect(page.locator('#telemetry')).toBeVisible();
  await expect(page.locator('.proximity-warning')).toHaveCount(1);
  await capture?.('lesson-hud.png');
}
