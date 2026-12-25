import { defineConfig, devices } from '@playwright/test';
import { gpuArgs, quietSetup } from './tools/quiet-browser.ts';

const baseURL = 'http://127.0.0.1:4174';

export default defineConfig({
  testDir: 'tests/production',
  globalSetup: quietSetup,
  fullyParallel: false,
  retries: 0,
  workers: 1,
  use: {
    baseURL,
    trace: 'retain-on-failure',
    launchOptions: { args: gpuArgs() },
    // page.route cannot see requests a service worker answers; only offline.spec.ts allows it (#4).
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run preview -- --port 4174 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
});
