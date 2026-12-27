import { expect, test, type Page } from '@playwright/test';
import { choose, enterLessonMenu } from '../ui-journey';
import type { StageId, VehicleId } from '../../src/contracts';
import { calibrationForProfile } from '../../src/input/profiles';
import { lessonGear } from '../../src/lessons/lesson-direction';
import { scenarios } from '../../src/lessons/scenarios';
import { STAGE_IDS, nextStageId } from '../../src/lessons/stage-ids';
import { vi } from '../../src/messages';
import {
  calibrateThroughUi, driveLesson, ensureGamepadReady, installObservationAndPad, releasePad, tapPad,
  useLightGraphics,
} from './lesson-driver';

// A hang guard: each drive is bounded in simulated time (lesson-driver.ts), and on software GL
// the simulation runs at about half of wall time.
const JOURNEY_TIMEOUT_MS = 30 * 60_000;

async function openMenuAfterReload(page: Page) {
  await page.reload();
  await expect(page.locator('#start-stage')).toBeVisible();
  await ensureGamepadReady(page);
}

async function startStage(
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

async function completeStage(
  page: Page, vehicleId: VehicleId, stageId: StageId, log: (line: string) => void,
  capture?: (name: string) => Promise<void>,
) {
  await startStage(page, vehicleId, stageId, capture);
  const result = await driveLesson(page, stageId, vehicleId, log);
  expect(result.summary).toMatchObject({ stageId, vehicleId, outcome: 'success', failureReason: null });
  // The lessons ask for the belt on, the hazard off again and the engine off at the finish (#98).
  expect(result.switches).toEqual({ seatbelt: true, hazard: false, ignition: false });
  // The driver looks before every reverse, so each recorded reverse check is complete.
  const reverses = result.summary.observations.filter((record) => record.moment === 'reverse');
  if (lessonGear(scenarios[stageId]) === 'R') expect(reverses.length).toBeGreaterThan(0);
  for (const record of reverses) expect(record, JSON.stringify(record)).toMatchObject({ missed: [] });

  await expect(page.getByRole('heading', { name: vi.successTitle, exact: true })).toBeVisible({ timeout: 15000 });
  await capture?.('lesson-recap.png');
  await page.getByText(vi.metricDetails, { exact: true }).click();
  await expect(page.getByText(vi.historyPeakSpeed, { exact: true })).toBeVisible();
  await expect(page.locator('#screen-layer')).not.toContainText(vi.failTitle);
  await releasePad(page);
  await page.getByRole('button', { name: vi.continue, exact: true }).click();
  await expect(page.locator(`[data-stage-id="${stageId}"]`)).toContainText(vi.completedStage);
  return result;
}

async function verifyPersistence(page: Page, vehicleId: VehicleId, stageId: StageId) {
  await openMenuAfterReload(page);
  await expect(page.locator(`[data-stage-id="${stageId}"]`)).toContainText(vi.completedStage);
  const next = nextStageId(stageId);
  if (next !== null) {
    await expect(page.locator(`[data-stage-id="${next}"]`)).not.toHaveAttribute('data-locked', 'true');
    const afterNext = nextStageId(next);
    if (afterNext !== null) {
      await expect(page.locator(`[data-stage-id="${afterNext}"]`)).toHaveAttribute('data-locked', 'true');
    }
  } else {
    await expect(page.locator('[data-stage-id]')).toHaveCount(STAGE_IDS.length);
  }
  await page.getByRole('button', { name: vi.openHistory, exact: true }).click();
  const attempts = page.locator('[data-attempt-id]');
  await expect(attempts).toHaveCount(STAGE_IDS.indexOf(stageId) + 1);
  await expect(attempts.first()).toContainText(vi[`stage${stageId}`]);
  await expect(attempts.first()).toContainText(vehicleId === 'sedan' ? vi.sedan : vi.cuv);
  await expect(attempts.first()).toHaveAttribute('data-outcome', 'success');
  await expect(attempts.first().locator('[data-outcome-badge]')).toHaveText(vi.outcomeSuccess);
  await attempts.first().click();
  await page.getByText(vi.metricDetails, { exact: true }).click();
  await expect(page.getByText(vi.historyPeakSpeed, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: vi.backToHistory, exact: true }).click();
  await page.getByRole('button', { name: vi.closePreview, exact: true }).click();
  await expect(page.locator('#start-stage')).toBeVisible();
  await ensureGamepadReady(page);
}

for (const vehicleId of ['sedan', 'cuv'] as const) {
  test(`${vehicleId} completes every lesson through real gamepad and keyboard journey`, async ({ page }, testInfo) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    const errors: string[] = [];
    const lines: string[] = [];
    const log = (line: string) => { lines.push(line); };
    page.on('pageerror', (error) => errors.push(error.message));
    await installObservationAndPad(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    if (vehicleId === 'sedan') {
      await expect(page.locator('[data-onboarding-step="0"]')).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('onboarding.png') });
    }
    await enterLessonMenu(page);
    await expect(page.locator('#start-stage')).toBeVisible();
    expect(await page.evaluate(() => ['park-core.progress.v1', 'park-core.settings.v1',
      'park-core.calibration.v1'].map((key) => localStorage.getItem(key)))).toEqual([null, null, null]);
    await calibrateThroughUi(page);
    await expect(page.locator('#start-stage')).toBeEnabled();
    await useLightGraphics(page);
    await openMenuAfterReload(page);

    try {
      for (const stageId of STAGE_IDS) {
        await test.step(`stage ${stageId} ${vehicleId}`, async () => {
          const capture = vehicleId === 'sedan' && stageId === 1
            ? async (name: string) => { await page.screenshot({ path: testInfo.outputPath(name) }); }
            : undefined;
          const result = await completeStage(page, vehicleId, stageId, log, capture);
          const line = `RESULT stage=${stageId} vehicle=${vehicleId} wallMs=${result.wallMs}` +
            ` simS=${result.simulationS.toFixed(1)} elapsedS=${result.summary.elapsedSimulationS.toFixed(1)}` +
            ` observations=${JSON.stringify(result.summary.observations)}` +
            ` finalPos=${result.finalPositionM?.map((v) => v.toFixed(2)).join(',') ?? 'n/a'}` +
            ` headingErrDeg=${result.headingErrDeg?.toFixed(2) ?? 'n/a'}`;
          log(line);
          console.log(line);
          await verifyPersistence(page, vehicleId, stageId);
        });
      }
      expect(errors).toEqual([]);
    } finally {
      await testInfo.attach('drive-log', { body: lines.join('\n'), contentType: 'text/plain' });
    }
  });
}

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
