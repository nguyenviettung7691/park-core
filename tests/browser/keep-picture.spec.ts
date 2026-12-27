import { expect, test, type Page } from '@playwright/test';
import { keepPicture } from './keep-picture';

const pageThatFails = (message: string) =>
  ({ screenshot: () => Promise.reject(new Error(message)) }) as unknown as Page;

test('a picture the browser cannot take is noted and does not stop the test', async ({}, testInfo) => {
  const before = testInfo.annotations.length;
  await keepPicture(pageThatFails('page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot\nCall log:'),
    testInfo, 'menu.png');
  expect(testInfo.annotations.slice(before).map(({ type, description }) => ({ type, description })))
    .toEqual([{ type: 'picture not taken', description: 'menu.png' }]);
});

test('any other failure while taking a picture still stops the test', async ({}, testInfo) => {
  await expect(keepPicture(pageThatFails('page.screenshot: Target page, context or browser has been closed'), testInfo, 'menu.png'))
    .rejects.toThrow('has been closed');
});
