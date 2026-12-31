import { expect, test, type Page } from '@playwright/test';
import type { AppObservation } from '../../src/app-observation';
import { vi } from '../../src/messages';
import { closeSettings, enterLessonMenu, openSettings } from '../ui-journey';
import { untilSimulated, waitForSimulation } from './frames';
import { useLightGraphics } from './lesson-driver';

declare global {
  interface Window { movingActors: number | null }
}

test.use({ viewport: { width: 1280, height: 720 } });

/** Parts of the driving screen that leave the window or cover each other. */
const misplaced = (page: Page) => page.evaluate(() => {
  const parts = [...document.querySelectorAll<HTMLElement>(
    '#lesson-strip, #observation-checklist, #telemetry, .proximity-warning')].filter((node) => node.checkVisibility())
    .map((node) => ({ name: node.id || node.className, box: node.getBoundingClientRect() }));
  return parts.flatMap(({ name, box }, index) => [
    ...(box.x >= 0 && box.y >= 0 && box.right <= innerWidth && box.bottom <= innerHeight ? [] : [`${name} leaves the window`]),
    ...parts.slice(index + 1).filter(({ box: other }) => box.right > other.left && other.right > box.left
      && box.bottom > other.top && other.bottom > box.top).map((other) => `${name} covers ${other.name}`),
  ]);
});

/**
 * Brakes at the frame that shows a cue. The page itself presses the key: a slow runner answers so late that the car
 * would turn on, past the place the cue is for, and the next one would be on the screen.
 */
const brakeAtCue = (page: Page, action: string) => page.evaluate((awaited) => {
  const cue = document.querySelector<HTMLElement>('.steering-cue')!;
  new MutationObserver((_, observer) => {
    if (cue.dataset.action !== awaited) return;
    observer.disconnect();
    document.querySelector('#simulation')!.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', key: 's' }));
  }).observe(cue, { attributes: true, attributeFilter: ['data-action'] });
}, action);

/** A message with whatever key names it is filled in with. */
const filledIn = (message: string) => new RegExp(`^${message.split(/\{\w+\}/)
  .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`);

test('lesson 4 tells the learner when to steer, follows the car, and can be switched off (#140)', async ({ page }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('park-core.progress.v1',
      JSON.stringify({ version: 2, completedStages: [1, 2, 3], lastVehicle: 'sedan' }));
    window.movingActors = null;
    window.addEventListener('park-core:observation', (raw) => {
      const event = (raw as CustomEvent<AppObservation>).detail;
      if (event.kind === 'actors') window.movingActors = event.active;
    });
  });
  await page.goto('/');
  await enterLessonMenu(page);
  await useLightGraphics(page);
  await page.reload();
  await enterLessonMenu(page);
  await page.locator('[data-stage-id="4"]').click();
  await page.getByRole('button', { name: vi.startStage, exact: true }).click();
  await page.getByRole('button', { name: vi.startDriving, exact: true }).click();

  const cue = page.locator('.steering-cue');
  const instruction = page.locator('.step-instruction');
  const gear = page.locator('[data-telemetry="gear"]');
  /** The game asks for the movement keys to be let go first; the brake goes back on at once. */
  const resume = async () => {
    await page.keyboard.up('s');
    await page.getByRole('button', { name: vi.resumeLesson, exact: true }).click();
    await expect(page.locator('#simulation')).toBeFocused();
    await page.keyboard.down('s');
  };

  // The steps before the parking itself have their own instructions.
  await expect(instruction).toHaveText(filledIn(vi.lessonSignalRight));
  await expect(cue).toBeHidden();
  await page.keyboard.press('b');
  await page.keyboard.press('e');
  await expect(instruction).toHaveText(filledIn(vi.lessonSetParallel));
  await expect(async () => {
    await page.keyboard.press('f');
    await expect(instruction).toHaveText(filledIn(vi.lessonReverseParallel), { timeout: 500 });
  }).toPass();
  await expect(cue).toBeHidden();
  await page.keyboard.down('s');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  for (const [key, label] of [['ArrowRight', 'P…'], ['ArrowDown', 'R…'], ['ArrowLeft', 'R']]) {
    await page.keyboard.press(key);
    await expect(gear).toHaveText(label);
  }
  await page.keyboard.press('Space');

  // One line at a time: it takes the place of the step's instruction.
  await expect(cue).toBeVisible();
  await expect(cue).toHaveAttribute('aria-live', 'polite');
  await expect(cue.locator('p')).toHaveText([vi.cueFullRight + vi.cueThenBack, vi.cueWatchAngleKerb]);
  await expect(instruction).toBeHidden();
  expect(await misplaced(page)).toEqual([]);

  // The fullest the card gets: the longest cue, with four things still wrong with where the car stands.
  const real = await page.locator('#lesson-strip').evaluate((card, { longest, wrong }) => {
    const hints = card.querySelector<HTMLElement>('.parking-hints')!;
    const lines = [...card.querySelectorAll<HTMLElement>('.steering-cue p')];
    const before = lines.map((line) => line.textContent!);
    lines.forEach((line, index) => { line.textContent = longest[index]; });
    hints.hidden = false;
    hints.replaceChildren(...wrong.map((text) => {
      const hint = document.createElement('span');
      hint.className = 'parking-hint';
      hint.textContent = text;
      return hint;
    }));
    return before;
  }, {
    longest: [vi.cueLightRight + vi.cueThenAhead, vi.cueWatchGapsAhead],
    wrong: [vi.parkingFrontOutside, vi.parkingRightOutside, vi.parkingCrooked, vi.parkingKerbFar],
  });
  expect(await misplaced(page)).toEqual([]);
  await page.locator('#lesson-strip').evaluate((card, texts) => {
    card.querySelectorAll('.steering-cue p').forEach((line, index) => { line.textContent = texts[index]; });
    const hints = card.querySelector<HTMLElement>('.parking-hints')!;
    hints.replaceChildren();
    hints.hidden = true;
  }, real);

  // The next cue comes from where the car is, not from a timer.
  await untilSimulated(page, 30, () => page.evaluate(() => window.movingActors === 0), 'the car from behind gone past');
  await waitForSimulation(page, 3);
  await expect(cue.locator('.steering-cue-do')).toHaveText(vi.cueFullRight + vi.cueThenBack);
  await brakeAtCue(page, 'straighten');
  await page.keyboard.down('d');
  await page.keyboard.up('s');
  await untilSimulated(page, 15, async () => await cue.getAttribute('data-action') === 'straighten',
    'the car turned far enough to straighten the wheel');
  await expect(cue.locator('p')).toHaveText([vi.cueStraighten, vi.cueWatchCrossKerb]);
  await page.keyboard.down('s');
  await page.keyboard.up('d');
  expect(await misplaced(page)).toEqual([]);

  // Off: the step's own instruction is back, and the choice is saved.
  await page.keyboard.press('Escape');
  await openSettings(page, 'view');
  await expect(page.locator('#steering-cues')).toBeChecked();
  await page.locator('#steering-cues').uncheck();
  await closeSettings(page);
  await resume();
  await expect(cue).toBeHidden();
  await expect(instruction).toHaveText(filledIn(vi.lessonCorrectAlignment));
  await expect(instruction).toBeVisible();
  expect(await misplaced(page)).toEqual([]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('park-core.settings.v1')!).steeringCues)).toBe(false);

  // On again in the middle of the way in: a cue for where the car is now.
  await page.keyboard.press('Escape');
  await openSettings(page, 'view');
  await page.locator('#steering-cues').check();
  await closeSettings(page);
  await resume();
  await expect(cue).toBeVisible();
  await expect(cue.locator('.steering-cue-do')).not.toBeEmpty();
  expect(errors).toEqual([]);
});
