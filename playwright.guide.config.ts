import { defineConfig, devices } from '@playwright/test';
import process from 'node:process';

/* The user guide's capture run (#3): tests/guide/shots.spec.ts. */

const baseURL = 'http://127.0.0.1:4175';

export default defineConfig({
  testDir: 'tests/guide',
  // Its own folder: a run empties it, and the browser tests' results stay.
  outputDir: 'test-results/guide',
  fullyParallel: false,
  retries: 0,
  // The first picture also pays for the dev server's cold start.
  timeout: 60_000,
  workers: 1,
  use: {
    ...devices['Desktop Chrome'],
    channel: process.env.GUIDE_CHANNEL || undefined,
    baseURL,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --port 4175 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
});
