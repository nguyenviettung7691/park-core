import { expect, type Locator, type Page } from '@playwright/test';
import { vi } from '../src/messages';
import type { OfflineStatus } from '../src/pwa/offline';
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

/** Leaves a drive whose car has moved by this button of the pause menu, which asks first (#234). */
export async function leaveDrive(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.getByRole('alertdialog', { name: `${label}?`, exact: true })
    .getByRole('button', { name: label, exact: true }).click();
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

/** For a start that is to fail or be cancelled, click this one: `startFreeDrive` waits for the drive. */
export const freeDriveStart = (page: Page): Locator =>
  page.getByRole('button', { name: vi.startFreeDrive + vi.startFreeDriveSuffix, exact: true });

/**
 * Waits until a drive that is loading has its canvas. Reading the models and building the scene keep the page busy
 * for more than the usual 5 s on a slow CI runner with software GL, so this is a hang guard, not a speed check.
 */
export async function untilDriveShows(page: Page): Promise<void> {
  await expect(page.locator('#simulation')).toBeVisible({ timeout: 60_000 });
}

export async function startFreeDrive(page: Page): Promise<void> {
  await freeDriveStart(page).click();
  await untilDriveShows(page);
}

/**
 * Shows the menu's header in a state that only the published app reaches: the development server saves no
 * release and offers no installation.
 */
export async function showInHeader(page: Page, status: Partial<OfflineStatus>, install = false): Promise<void> {
  await page.evaluate(async ({ status, install }) => {
    const path = '/src/ui/offline-status.ts';
    const { refreshOfflineStatus } = await import(path) as typeof import('../src/ui/offline-status');
    refreshOfflineStatus(document.body, {
      ready: false, checking: false, fetching: false, updateReady: false, outdated: false, ...status,
    });
    document.querySelector<HTMLElement>('#install-app')!.hidden = !install;
  }, { status, install });
}
