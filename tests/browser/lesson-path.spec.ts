import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/messages';
import { STAGE_IDS } from '../../src/lessons/stage-ids';
import { choose, enterLessonMenu } from '../ui-journey';
import { waitForAnimationFrames } from './frames';

// The learning path in the main menu: one row that slides, under a bar with the progress (#230).

// Tall enough for the whole row, and short enough for the menu to scroll.
test.use({ viewport: { width: 1280, height: 900 } });

const row = (page: Page) => page.locator('.stage-list');
const card = (page: Page, stageId: number) => page.locator(`[data-stage-id="${stageId}"]`);
const slid = (page: Page) => row(page).evaluate((list) => list.scrollLeft);
const pageTop = (page: Page) => page.locator('#screen-layer').evaluate((layer) => layer.scrollTop);

async function openMenu(page: Page, completed = 0) {
  await page.addInitScript((completedStages) => {
    localStorage.setItem('park-core.progress.v1', JSON.stringify({ version: 2, completedStages, lastVehicle: 'sedan' }));
  }, STAGE_IDS.slice(0, completed));
  await page.goto('/');
  await enterLessonMenu(page);
}

/** How far the card sticks out of the row at the left and at the right; 0 and 0 when all of it shows. */
function cutOff(page: Page, stageId: number) {
  return card(page, stageId).evaluate((element) => {
    const inside = element.parentElement!.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return [Math.max(0, Math.round(inside.left - box.left)), Math.max(0, Math.round(box.right - inside.right))];
  });
}

/** Waits until the row has stood still for a few frames. */
async function untilStill(page: Page) {
  let last = Number.NaN;
  await expect.poll(async () => {
    const before = last;
    last = await slid(page);
    await waitForAnimationFrames(page, 4);
    return last === before;
  }, { intervals: [20] }).toBe(true);
}

/** Presses the mouse on a card, moves it sideways and lets go. */
async function dragFrom(page: Page, stageId: number, byX: number, byY = 0) {
  const box = (await card(page, stageId).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + byX, y + byY, { steps: 6 });
  await page.mouse.up();
}

for (const [width, height] of [[1366, 768], [1920, 1080]] as const) {
  test(`the path is one row and at most 210 px high at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openMenu(page);
    const tops = await row(page).evaluate((list) =>
      [...list.children].map((element) => element.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    // It was 350 px high in two rows.
    expect((await page.locator('.menu-roadmap').boundingBox())!.height).toBeLessThanOrEqual(210);
    // A cut-off card at the edge shows that there is more.
    const cut = await Promise.all(STAGE_IDS.map(async (stageId) => {
      const { width: whole } = (await card(page, stageId).boundingBox())!;
      const [, right] = await cutOff(page, stageId);
      return right! > 0 && right! < whole - 20;
    }));
    expect(cut.filter(Boolean)).toHaveLength(1);
  });
}

test('the next lesson is in view when the menu opens, with the page at its top and no movement', async ({ page }) => {
  // Every place that the row has in the first frames.
  await page.addInitScript(() => {
    const places: number[] = [];
    (window as unknown as { places: number[] }).places = places;
    const look = () => {
      const list = document.querySelector('.stage-list');
      if (list) places.push(list.scrollLeft);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  for (const completed of [0, 5, 8]) {
    await openMenu(page, completed);
    await waitForAnimationFrames(page, 10);
    expect(await cutOff(page, completed + 1), `${completed} done`).toEqual([0, 0]);
    expect(new Set(await page.evaluate(() => (window as unknown as { places: number[] }).places)).size).toBe(1);
    expect(await pageTop(page)).toBe(0);
  }
});

test('the next lesson is in view again after another screen', async ({ page }) => {
  await openMenu(page, 5);
  await row(page).evaluate((list) => { list.scrollLeft = 0; });
  await page.getByRole('button', { name: vi.openHistory, exact: true }).click();
  await expect(row(page)).toHaveCount(0);
  await page.getByRole('button', { name: vi.popupClose, exact: true }).click();
  await expect(row(page)).toBeVisible();
  expect(await cutOff(page, 6)).toEqual([0, 0]);
});

test('a choice elsewhere in the menu leaves the row where it is', async ({ page }) => {
  await openMenu(page);
  await row(page).evaluate((list) => { list.scrollLeft = 300; });
  await choose(page, 'vehicle', 'cuv');
  await waitForAnimationFrames(page, 4);
  expect(await slid(page)).toBe(300);
});

test('a click on a lesson that is cut off at the edge brings all of it into view', async ({ page }) => {
  await openMenu(page);
  const [, hidden] = await cutOff(page, 6);
  expect(hidden).toBeGreaterThan(0);
  await card(page, 6).click({ position: { x: 20, y: 20 } });
  await expect(card(page, 6)).toHaveAttribute('aria-pressed', 'true');
  await untilStill(page);
  expect(await cutOff(page, 6)).toEqual([0, 0]);
  expect(await pageTop(page)).toBe(0);
});

test('dragging with the mouse slides the row and opens no lesson; a click opens one', async ({ page }) => {
  await openMenu(page);
  await dragFrom(page, 4, -260);
  await untilStill(page);
  expect(Math.abs(await slid(page) - 260)).toBeLessThanOrEqual(1);
  await expect(card(page, 1)).toHaveAttribute('aria-pressed', 'true');
  // A hand that shakes while it clicks still clicks, also up and down.
  await dragFrom(page, 4, 3, 20);
  await expect(card(page, 4)).toHaveAttribute('aria-pressed', 'true');
  // The drag left nothing behind that would swallow the next key or click.
  await dragFrom(page, 5, 120);
  await card(page, 3).focus();
  await page.keyboard.press('Enter');
  await expect(card(page, 3)).toHaveAttribute('aria-pressed', 'true');
});

test('a drag goes on outside the row and ends where the button is let go', async ({ page }) => {
  await openMenu(page);
  const box = (await card(page, 4).boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y - 200, { steps: 4 });
  expect(Math.abs(await slid(page) - 100)).toBeLessThanOrEqual(1);
  await page.mouse.up();
  await page.mouse.move(box.x - 300, box.y + 40);
  expect(Math.abs(await slid(page) - 100)).toBeLessThanOrEqual(1);
  await expect(card(page, 1)).toHaveAttribute('aria-pressed', 'true');
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true });

  test('a swipe slides the row and opens no lesson, a tap opens one, and up and down scrolls the page', async ({ page }) => {
    await openMenu(page);
    const client = await page.context().newCDPSession(page);
    const box = (await card(page, 3).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const swipe = async (byX: number, byY: number) => {
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', share: number) => client.send('Input.dispatchTouchEvent', {
        type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + byX * share, y: y + byY * share }],
      });
      await touch('touchStart', 0);
      for (let step = 1; step <= 10; step++) {
        await touch('touchMove', step / 10);
        await waitForAnimationFrames(page, 1);
      }
      await touch('touchEnd', 1);
    };
    await swipe(-250, 0);
    await untilStill(page);
    expect(await slid(page)).toBeGreaterThan(150);
    await expect(card(page, 1)).toHaveAttribute('aria-pressed', 'true');
    expect(await pageTop(page)).toBe(0);
    await card(page, 4).tap();
    await expect(card(page, 4)).toHaveAttribute('aria-pressed', 'true');
    const place = await slid(page);
    await swipe(0, -200);
    await expect.poll(() => pageTop(page)).toBeGreaterThan(100);
    expect(await slid(page)).toBe(place);
    await expect(card(page, 4)).toHaveAttribute('aria-pressed', 'true');
  });
});

test('a wheel turn over the row scrolls the page, and a sideways one the row', async ({ page }) => {
  await openMenu(page);
  await card(page, 3).hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => pageTop(page)).toBeGreaterThan(100);
  expect(await slid(page)).toBe(0);
  await card(page, 3).hover();
  const top = await pageTop(page);
  await page.mouse.wheel(200, 0);
  await expect.poll(() => slid(page)).toBeGreaterThan(100);
  expect(await pageTop(page)).toBe(top);
});

test('by keyboard the focused card is always fully in view, forwards and backwards', async ({ page }) => {
  await openMenu(page);
  for (const [forwards, backwards] of [['Tab', 'Shift+Tab'], ['ArrowRight', 'ArrowLeft']] as const) {
    await card(page, 1).focus();
    for (const [key, stages] of [[forwards, STAGE_IDS.slice(1)], [backwards, [...STAGE_IDS].reverse().slice(1)]] as const) {
      for (const stageId of stages) {
        await page.keyboard.press(key);
        await expect(card(page, stageId)).toBeFocused();
        await untilStill(page);
        expect(await cutOff(page, stageId), `${key} to lesson ${stageId}`).toEqual([0, 0]);
      }
    }
  }
});

test('the two buttons slide the row to both ends and keep the focus there', async ({ page }) => {
  await openMenu(page);
  const earlier = page.getByRole('button', { name: vi.earlierLessons, exact: true });
  const later = page.getByRole('button', { name: vi.laterLessons, exact: true });
  await expect(earlier).toHaveAttribute('aria-disabled', 'true');
  await expect(later).toHaveAttribute('aria-disabled', 'false');
  for (const [button, other, last] of [[later, earlier, 9], [earlier, later, 1]] as const) {
    await button.focus();
    for (let press = 0; press < STAGE_IDS.length && await button.getAttribute('aria-disabled') === 'false'; press++) {
      await page.keyboard.press('Enter');
      await untilStill(page);
    }
    expect(await cutOff(page, last)).toEqual([0, 0]);
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await expect(button).toBeFocused();
    await expect(other).toHaveAttribute('aria-disabled', 'false');
  }
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a button ${reducedMotion === 'reduce' ? 'puts the row in its place at once for a learner who asks for less motion'
    : 'lets the row glide'}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await openMenu(page);
    const places = await page.getByRole('button', { name: vi.laterLessons, exact: true })
      .evaluate(async (button: HTMLButtonElement) => {
        const list = document.querySelector('.stage-list')!;
        button.click();
        const seen = new Set([list.scrollLeft]);
        for (let frame = 0; frame < 60; frame++) {
          await new Promise(requestAnimationFrame);
          seen.add(list.scrollLeft);
        }
        return [...seen];
      });
    expect(places.at(-1)).toBeGreaterThan(100);
    if (reducedMotion === 'reduce') expect(places).toHaveLength(1);
    else expect(places.length).toBeGreaterThan(3);
  });
}

test('at twice the text size the cards and the line above them stay whole', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openMenu(page, 2);
  await page.addStyleTag({ content: 'html { font-size: 32px !important; }' });
  const problems = await page.locator('.menu-roadmap').evaluate((path) => {
    const found: string[] = [];
    const inside = path.getBoundingClientRect();
    for (const element of path.querySelectorAll<HTMLElement>('.stage-card, .section-head > *')) {
      const box = element.getBoundingClientRect();
      const name = element.dataset.stageId ?? element.className;
      if (element.scrollHeight > element.clientHeight + 1 && element.clientHeight > 0) found.push(`cut: ${name}`);
      if (!element.matches('.stage-card') && (box.left < inside.left - 1 || box.right > inside.right + 1)) {
        found.push(`outside: ${name}`);
      }
    }
    return found;
  });
  expect(problems).toEqual([]);
});
