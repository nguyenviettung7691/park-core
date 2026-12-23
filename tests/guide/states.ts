import { expect, type Page } from '@playwright/test';
import type { StageId } from '../../src/contracts';
import { STAGE_IDS } from '../../src/lessons/stage-ids';
import { vi } from '../../src/messages';
import { waitForSimulation } from '../browser/frames';

/* Brings a fresh page to each state the user guide pictures (#3). */

export type State = (page: Page, args: Record<string, unknown>) => Promise<void>;

/** Opens the lesson menu with the app's own saved records: tutorial dismissed, lessons completed. */
async function openMenu(page: Page, completedStages: readonly StageId[]): Promise<void> {
  await page.addInitScript((completed) => {
    localStorage.setItem('park-core.onboarding.v1', JSON.stringify({ version: 1, dismissed: true }));
    localStorage.setItem('park-core.progress.v1', JSON.stringify({
      version: 2, completedStages: completed, lastVehicle: 'sedan',
    }));
  }, completedStages);
  await page.goto('/');
  await expect(page.locator('#start-stage')).toBeVisible();
}

async function selectStage(page: Page, stage: StageId): Promise<void> {
  const card = page.locator(`[data-stage-id="${stage}"]`);
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
}

const menu: State = async (page, args) => {
  const { completed, select } = args as { completed: StageId[]; select: StageId };
  await openMenu(page, completed);
  await selectStage(page, select);
  // Clicking the card scrolled it into view; the picture starts at the header.
  await page.locator('.menu-header').evaluate((header) => {
    for (let element = header.parentElement; element; element = element.parentElement) element.scrollTop = 0;
  });
  // The roadmap ends below the 720 px fold, which would cut its cards in half: grow the window to
  // hold it, stopping short of the setup panel.
  const roadmap = await page.locator('.menu-roadmap').boundingBox();
  await page.setViewportSize({ width: 1280, height: Math.ceil(roadmap!.y + roadmap!.height) + 16 });
  // Off the cards, so none is pictured with its hover style.
  await page.mouse.move(0, 0);
};

/** The driving screen of a lesson, after its briefing, one simulated second in. */
const lesson: State = async (page, args) => {
  const { stage } = args as { stage: StageId };
  await openMenu(page, STAGE_IDS.slice(0, STAGE_IDS.indexOf(stage)));
  await selectStage(page, stage);
  await page.getByRole('button', { name: vi.startStage, exact: true }).click();
  await page.getByRole('button', { name: vi.startDriving, exact: true }).click();
  await expect.poll(() => page.evaluate(() =>
    document.pointerLockElement === document.querySelector('#simulation'))).toBe(true);
  await expect(page.locator('#telemetry')).toBeVisible();
  await expect(page.locator('.proximity-warning')).toBeVisible();
  await waitForSimulation(page, 1);
};

export const STATES: Record<string, State> = { menu, lesson };
