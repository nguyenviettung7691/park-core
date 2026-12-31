import { expect, test } from '@playwright/test';
import { enterLessonMenu } from '../ui-journey';
import { calibrationForProfile } from '../../src/input/profiles';
import { vi } from '../../src/messages';
import {
  calibrateThroughUi, driveLesson, installObservationAndPad, releasePad, tapPad, useLightGraphics,
} from './lesson-driver';
import { openMenuAfterReload, startStage } from './lesson-start';

test('a gamepad alone completes a lesson with a step to confirm, and switches the views (#141)', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // An Xbox layout saved by an earlier version: it knows nothing of the confirm and view buttons.
  const calibration = calibrationForProfile('xbox-series-x', 'Lesson journey wheel');
  await page.addInitScript((entry) => {
    localStorage.setItem('park-core.progress.v1',
      JSON.stringify({ version: 2, completedStages: [1], lastVehicle: 'sedan' }));
    localStorage.setItem('park-core.calibration.v1', JSON.stringify({ version: 1, entries: [entry] }));
    window.addEventListener('keydown', (event) => {
      const root = document.documentElement;
      root.dataset.keysPressed = `${root.dataset.keysPressed ?? ''} ${event.code}`;
    }, true);
  }, calibration);
  await installObservationAndPad(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await enterLessonMenu(page);
  await useLightGraphics(page);
  await openMenuAfterReload(page);
  await startStage(page, 'sedan', 2);

  const camera = page.locator('[data-quick-setting="camera"]');
  await expect(camera.locator('kbd')).toHaveText('Menu ↑');
  await tapPad(page, [9, 12]);
  await expect(camera).toContainText(vi.chaseCamera);
  // Menu + D-pad still works in the chase view: it is the way back inside.
  await tapPad(page, [9, 12]);
  await expect(camera).toContainText(vi.driverCamera);
  for (const [setting, direction] of [
    ['overhead', 15], ['reversing-camera', 3], ['trajectory', 14], ['sensors', 13],
  ] as const) {
    const chip = page.locator(`[data-quick-setting="${setting}"]`);
    const before = await chip.getAttribute('data-active');
    await tapPad(page, [9, direction]);
    await expect(chip).toHaveAttribute('data-active', before === 'true' ? 'false' : 'true');
    await tapPad(page, [9, direction]);
    await expect(chip).toHaveAttribute('data-active', before!);
  }

  const result = await driveLesson(page, 2, 'sedan', undefined, undefined, { padOnly: true });
  expect(result.summary).toMatchObject({ stageId: 2, outcome: 'success', failureReason: null });
  expect(result.summary.acknowledgedStepIds.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.dataset.keysPressed ?? '')).toBe('');
  expect(errors).toEqual([]);
});

test('stage 6 reverse without observation fails', async ({ page }) => {
  test.setTimeout(3 * 60_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // A missed reverse check fails from stage 5 (the first medium lesson) on. Stages 1 to 5 are
  // already completed, so stage 6 is open without driving them first.
  await page.addInitScript(() => localStorage.setItem('park-core.progress.v1',
    JSON.stringify({ version: 2, completedStages: [1, 2, 3, 4, 5], lastVehicle: 'sedan' })));
  await installObservationAndPad(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await enterLessonMenu(page);
  await calibrateThroughUi(page);
  await expect(page.locator('#start-stage')).toBeEnabled();
  await useLightGraphics(page);
  await openMenuAfterReload(page);
  await startStage(page, 'sedan', 6);

  const result = await driveLesson(page, 6, 'sedan', undefined, undefined, { skipObservation: true });
  expect(result.summary).toMatchObject({
    stageId: 6, vehicleId: 'sedan', outcome: 'fail', failureReason: 'missed-observation', obstacleId: null,
  });
  const reverses = result.summary.observations.filter((record) => record.moment === 'reverse');
  expect(reverses).toHaveLength(1);
  expect(reverses[0]).toMatchObject({
    performed: [], missed: ['mirror-rear', 'mirror-left', 'mirror-right', 'rear-window'],
  });
  await releasePad(page);
  await expect(page.getByRole('heading', { name: vi.failTitle, exact: true })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#screen-layer')).toContainText(vi.failureMissedObservation);
  await expect(page.locator('#screen-layer')).not.toContainText(vi.successTitle);
  expect(errors).toEqual([]);
});
