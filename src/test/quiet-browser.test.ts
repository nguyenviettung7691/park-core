import { describe, expect, it } from 'vitest';
import guideConfig from '../../playwright.guide.config.ts';
import productionConfig from '../../playwright.production.config.ts';
import browserConfig from '../../playwright.config.ts';
import { cursorProblems, gpuArgs, quietSetup, standInEnv } from '../../tools/quiet-browser.ts';

const project = (use: object) => [{ name: 'chromium', use }];

describe('the cursor guard', () => {
  it.each([
    ['the default browser', {}],
    ['an explicit headless run', { headless: true }],
    ['the headless shell by name', { channel: 'chromium-headless-shell' }],
  ])('allows %s', (_, use) => {
    expect(cursorProblems(project(use), {})).toEqual([]);
  });

  it.each([
    ['installed Chrome', { channel: 'chrome' }, 'channel "chrome"'],
    ['the full Chromium', { channel: 'chromium' }, 'channel "chromium"'],
    ['a headed run', { headless: false }, 'headed'],
    ['a channel in launchOptions', { launchOptions: { channel: 'msedge' } }, 'channel "msedge"'],
    ['a headed run in launchOptions', { launchOptions: { headless: false } }, 'headed'],
  ])('refuses %s', (_, use, reason) => {
    expect(cursorProblems(project(use), {})).toEqual([`chromium: ${reason}`]);
  });

  it('still applies when CI is set by hand', () => {
    expect(cursorProblems(project({ headless: false }), { CI: '1' })).toHaveLength(1);
  });

  it.each([{ GITHUB_ACTIONS: 'true' }, { PARK_CORE_REAL_CURSOR: '1' }])('stands aside for %o', (env) => {
    expect(cursorProblems(project({ headless: false, channel: 'chrome' }), env)).toEqual([]);
  });

  it.each([
    ['playwright.config.ts', browserConfig],
    ['playwright.production.config.ts', productionConfig],
    ['playwright.guide.config.ts', guideConfig],
  ])('is the global setup of %s', (_, config) => {
    expect(config.globalSetup).toBe(quietSetup);
  });
});

describe('the stand-in pointer lock', () => {
  it('is on for local runs, off on GitHub and for a person who wants the real cursor', () => {
    expect(standInEnv({ CI: '1' })).toEqual({ PARK_CORE_STAND_IN_LOCK: '1' });
    expect(standInEnv({ GITHUB_ACTIONS: 'true' })).toEqual({});
    expect(standInEnv({ PARK_CORE_REAL_CURSOR: '1' })).toEqual({});
  });

  it.each([['playwright.config.ts', browserConfig], ['playwright.guide.config.ts', guideConfig]])(
    'reaches the development server of %s', (_, config) => {
      expect(config.webServer).toMatchObject({ env: standInEnv() });
    });
});

describe('the GPU arguments', () => {
  it('uses Direct3D on Windows only, and never on GitHub', () => {
    expect(gpuArgs({}, 'win32')).toEqual(['--use-angle=d3d11']);
    expect(gpuArgs({}, 'linux')).toEqual([]);
    expect(gpuArgs({}, 'darwin')).toEqual([]);
    expect(gpuArgs({ GITHUB_ACTIONS: 'true' }, 'win32')).toEqual([]);
  });
});
