import { expect, type Locator, type Page } from '@playwright/test';
import { vi } from '../src/messages';
import type { SettingsTab } from '../src/runtime-types';

export async function enterLessonMenu(page: Page): Promise<void> {
  const screen = page.locator('main[data-screen]');
  await expect(screen).toBeVisible();
  if (await screen.getAttribute('data-screen') === 'onboarding') {
    await page.getByRole('button', { name: vi.skipTutorial, exact: true }).click();
  }
  await expect(page.locator('#start-stage')).toBeVisible();
}

export async function openSettings(page: Page, tab: SettingsTab): Promise<void> {
  if (await page.evaluate(() => document.pointerLockElement !== null)) {
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button', { name: vi.settingsTitle, exact: true }).click();
  await page.getByRole('tab', { name: vi[`${tab}Tab`], exact: true }).click();
}

export async function closeSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: vi.tutorialBack, exact: true }).click();
}

type MenuChoice = 'vehicle' | 'input-source' | 'input-device' | 'free-drive-map' | 'free-drive-time' | 'free-drive-weather';

/** The chosen tile of a group in the menu (#133). */
export const chosen = (page: Page, group: MenuChoice): Locator => page.locator(`#${group} input:checked`);

/** Picks one value; the device, and every group outside the menu, is a list instead of tiles. */
export async function choose(page: Page, group: MenuChoice, value: string): Promise<void> {
  const control = page.locator(`#${group}`);
  if (await control.evaluate((element) => element instanceof HTMLSelectElement)) {
    await control.selectOption(value);
    return;
  }
  await control.locator(`input[value="${value}"]`).check();
  await expect(chosen(page, group)).toHaveValue(value);
}

export const freeDriveStart = (page: Page): Locator =>
  page.getByRole('button', { name: vi.startFreeDrive + vi.startFreeDriveSuffix, exact: true });

export async function startFreeDrive(page: Page): Promise<void> {
  await freeDriveStart(page).click();
}
