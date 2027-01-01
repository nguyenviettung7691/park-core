import type { Page } from '@playwright/test';
import { waitForAnimationFrames } from './frames';

interface Place { readonly x: number; readonly y: number }

/** Moves one finger over the page, as the browser itself sees it: it may take the movement for a scroll. */
export async function swipe(page: Page, from: Place, by: Place): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', share: number) =>
    client.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x: from.x + by.x * share, y: from.y + by.y * share }],
    });
  await touch('touchStart', 0);
  for (let step = 1; step <= 10; step++) {
    await touch('touchMove', step / 10);
    await waitForAnimationFrames(page, 1);
  }
  await touch('touchEnd', 1);
  await client.detach();
}
