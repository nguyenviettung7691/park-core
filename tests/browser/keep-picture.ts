import type { Page, TestInfo } from '@playwright/test';

/**
 * Saves a picture that is only kept to look at later; nothing in the test compares it. On CI, Chromium now and
 * then answers "Unable to capture screenshot" while the first page is still loading. That says nothing about the
 * app, so the test notes the missing picture and goes on.
 */
export async function keepPicture(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  try {
    await page.screenshot({ path: testInfo.outputPath(name) });
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('Unable to capture screenshot')) throw error;
    testInfo.annotations.push({ type: 'picture not taken', description: name });
  }
}
