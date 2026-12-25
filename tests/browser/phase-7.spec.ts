import { expect, test } from '@playwright/test';
import { guideUrl } from '../../src/guide-files';
import { vi } from '../../src/messages';
import { INFO_PAGES, INFO_TOPICS } from '../../src/ui/info-content';
import { enterLessonMenu, openSettings, closeSettings } from '../ui-journey';
import { installObservationAndPad, calibrateThroughUi, selectGamepadDevice } from './lesson-driver';

test('first visit teaches the goal before driving and remains skippable and replayable', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-onboarding-step="0"]')).toBeVisible();
  await expect(page.locator('#simulation')).toHaveCount(0);
  await page.getByRole('button', { name: vi.tutorialNext, exact: true }).click();
  await expect(page.locator('[data-onboarding-step="1"]')).toContainText('không phải lùi');
  await page.getByRole('button', { name: vi.tutorialNext, exact: true }).click();
  await expect(page.locator('[data-onboarding-step="2"]')).toContainText(vi.menuNotice);
  await page.getByRole('button', { name: vi.finishTutorial, exact: true }).click();
  await expect(page.locator('#start-stage')).toBeVisible();
  await page.reload();
  await expect(page.locator('#start-stage')).toBeVisible();
  await page.getByRole('button', { name: vi.help, exact: true }).click();
  await page.getByRole('button', { name: vi.replayTutorial, exact: true }).click();
  await expect(page.locator('[data-onboarding-step="0"]')).toBeVisible();
  await page.getByRole('button', { name: vi.skipTutorial, exact: true }).click();
  await expect(page.locator('#start-stage')).toBeVisible();
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
});

test('visual lesson goal remains a briefing until the learner explicitly starts', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('#start-stage').click();
  await expect(page.locator('[data-screen="briefing"] svg[role="img"]')).toBeVisible();
  await expect(page.locator('#simulation')).toHaveCount(0);
  await page.getByRole('button', { name: vi.startDriving, exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#simulation')).toHaveAccessibleName(vi.stage1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: vi.resumeLesson, exact: true })).toBeVisible();
});

test('the guide opens from Help on a paused drive, which stays paused and resumes', async ({ page, context }) => {
  await page.goto('/');
  await enterLessonMenu(page);
  await page.getByRole('button', { name: vi.freeDrive, exact: true }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.pointerLockElement))).toBe(true);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: vi.help, exact: true }).click();
  const opened = context.waitForEvent('page');
  // Headless Chromium downloads a PDF instead of showing it, so the request says where the tab went.
  const requested = context.waitForEvent('request', (request) => request.url().endsWith('.pdf'));
  await page.getByRole('dialog').getByRole('link', { name: vi.guideVi }).click();
  const tab = await opened;
  expect((await requested).url()).toBe(new URL(guideUrl('vi'), page.url()).href);
  await tab.close();
  await page.bringToFront();
  await page.getByRole('button', { name: vi.tutorialBack, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveAttribute('aria-labelledby', 'pause-dock-title');
  await page.getByRole('button', { name: vi.resumePreview, exact: true }).click();
  await expect(page.locator('#simulation')).toBeFocused();
});

test('pause help and settings contain focus and never resume driving on close', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('#start-stage').click();
  await page.getByRole('button', { name: vi.startDriving, exact: true }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.pointerLockElement))).toBe(true);
  await expect(page.locator('#view-controls')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: vi.help, exact: true }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const first = dialog.getByRole('button').first();
  const last = dialog.getByRole('button').last();
  await first.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(last).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: vi.help, exact: true })).toBeFocused();
  await openSettings(page, 'view');
  await expect(page.locator('#simulation')).toHaveJSProperty('inert', true);
  await page.locator('#camera-mode').selectOption('chase');
  await closeSettings(page);
  await expect(page.getByRole('button', { name: vi.settingsTitle, exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();
  await openSettings(page, 'view');
  await expect(page.locator('#camera-mode')).toHaveValue('chase');
});

test('footer information opens, scrolls and returns focus at 1024 x 768', { tag: '@smoke' }, async ({ page }) => {
  const viewport = { width: 1024, height: 768 };
  await page.setViewportSize(viewport);
  await page.goto('/');
  await enterLessonMenu(page);
  const footer = page.locator('.menu-info');
  expect(await footer.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  for (const topic of INFO_TOPICS) {
    const { title } = INFO_PAGES[topic];
    const item = footer.getByRole('button', { name: title, exact: true });
    await item.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    await expect(dialog).toBeVisible();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    const body = dialog.locator('.popup-body');
    expect(await body.evaluate((node) => node.scrollTop)).toBe(0);
    if (topic === 'license') {
      expect(await body.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    }
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
    if (topic === 'disclaimer') {
      // No links: the keyboard still reaches the end of the text.
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('End');
      await expect.poll(() => body.evaluate((node) =>
        node.scrollTop + node.clientHeight >= node.scrollHeight - 1)).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(item).toBeFocused();
  }
});

for (const [width, height] of [[1440, 900], [1024, 768]]) {
  test(`HUD reserves the real overhead inset at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await enterLessonMenu(page);
    await openSettings(page, 'view');
    await page.locator('#overhead-view').check();
    await closeSettings(page);
    await page.locator('#start-stage').click();
    await page.getByRole('button', { name: vi.startDriving, exact: true }).click();
    await expect(page.locator('#hud')).toHaveAttribute('data-overhead', 'true');
    await expect(page.locator('#lesson-strip')).toBeVisible();
    await expect(page.locator('.proximity-warning')).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => {
      const size = Number.parseFloat(document.querySelector<HTMLElement>('#app')!.style.getPropertyValue('--overhead-inset-size'));
      const inset = { x: innerWidth - size - 16, y: innerHeight - size - 16 };
      return [...document.querySelectorAll<HTMLElement>('#lesson-strip, #observation-checklist, #telemetry, .proximity-warning')]
        .every((node) => {
          const b = node.getBoundingClientRect();
          return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight &&
            (b.right <= inset.x || b.bottom <= inset.y);
        });
    })).toBe(true);
  });
}

test('grouped calibration supports long device names, cancel, save and disconnect', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await installObservationAndPad(page);
  await page.goto('/');
  await enterLessonMenu(page);
  await page.evaluate(() => { window.lessonPad.id = 'Long wheel device '.repeat(24); });
  await selectGamepadDevice(page);
  const setup = page.getByRole('button', { name: vi.calibrate, exact: true });
  await setup.click();
  // Guided calibration shows only the current step's controls (steering first).
  await expect(page.locator('.calibration fieldset')).toHaveCount(1);
  await expect(page.locator('.calibration fieldset legend')).toHaveText(vi.steeringGroup);
  await expect(page.locator('.calibration').getByText(vi.manualSteeringLeft, { exact: true })).toBeVisible();
  await expect(page.locator('.calibration [data-capture-progress]')).toContainText('0 / 7');
  await expect(page.locator('.calibration details')).not.toHaveAttribute('open');
  await expect(page.getByRole('button', { name: vi.saveCalibration, exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(setup).toBeFocused();
  await calibrateThroughUi(page);
  await expect(page.locator('#start-stage')).toBeEnabled();
  await setup.click();
  await page.evaluate(() => { window.lessonPad.connected = false; });
  await expect(page.getByRole('alert')).toContainText('ngắt kết nối');
  await expect(page.getByRole('button', { name: vi.saveCalibration, exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(setup).toBeFocused();
  await expect(page.locator('#simulation')).toHaveCount(0);
});

test('a non-standard profile-less device defaults manual calibration to the wheel kind', async ({ page }) => {
  await installObservationAndPad(page);
  await page.goto('/');
  await enterLessonMenu(page);
  await page.evaluate(() => { window.lessonPad.mapping = ''; });
  await selectGamepadDevice(page);
  await page.getByRole('button', { name: vi.calibrate, exact: true }).click();
  await expect(page.locator('[data-illustration-kind]')).toHaveValue('wheel');
  await expect(page.locator('.calibration [data-capture-progress]')).toContainText('0 / 9');
  await expect(page.locator('.calibration')).toContainText(vi.calibrationKindHint);
});

test('canceling scoped storage recovery retains unreadable data', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('park-core.settings.v1', '{unreadable'));
  await page.goto('/');
  await enterLessonMenu(page);
  await page.locator('[data-reset-record="settings"]').click();
  await page.getByRole('button', { name: vi.cancelReset, exact: true }).click();
  await expect(page.locator('[data-reset-record="settings"]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('park-core.settings.v1'))).toBe('{unreadable');
});

for (const [width, height] of [[2560, 1440], [1440, 900], [1280, 720], [1024, 768]]) {
  test(`lesson journey remains readable at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await enterLessonMenu(page);
    await expect(page.locator('#start-stage')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('#start-stage').click();
    const start = page.getByRole('button', { name: vi.startDriving, exact: true });
    await expect(start).toBeInViewport();
    await start.click();
    await expect(page.locator('#telemetry')).toBeVisible();
    await expect(page.locator('.proximity-warning')).toHaveCount(1);
    expect(await page.evaluate(() => {
      const bounds = [...document.querySelectorAll<HTMLElement>('#lesson-strip, #observation-checklist, #telemetry, .proximity-warning')]
        .map((node) => node.getBoundingClientRect());
      return bounds.every((box, index) => box.x >= 0 && box.y >= 0 &&
        box.right <= innerWidth && box.bottom <= innerHeight &&
        bounds.slice(index + 1).every((other) => box.right <= other.left || other.right <= box.left ||
          box.bottom <= other.top || other.bottom <= box.top));
    })).toBe(true);
    for (let cycle = 0; cycle < 2; cycle++) {
      await page.keyboard.press('Escape');
      await openSettings(page, 'view');
      await closeSettings(page);
      await page.getByRole('button', { name: vi.help, exact: true }).click();
      await page.keyboard.press('Escape');
      // Help has closed; the docked pause panel is the one dialog left.
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(page.getByRole('dialog')).toHaveAttribute('aria-labelledby', 'pause-dock-title');
      await expect(page.locator('#simulation')).toHaveCount(1);
      const resume = page.getByRole('button', { name: vi.resumeLesson, exact: true });
      await resume.click();
      await expect(page.locator('#simulation')).toBeFocused();
    }
    expect(await page.locator('#lesson-strip').evaluate((node) => {
      const style = getComputedStyle(node);
      return Number.parseFloat(style.transitionDuration) <= 0.0001 && style.animationName === 'none';
    })).toBe(true);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: vi.closePreview, exact: true }).click();
    await expect(page.locator('#simulation')).toHaveCount(0);
  });
}
