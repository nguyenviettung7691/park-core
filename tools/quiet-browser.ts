/*
 * Keeps browser tests away from the developer's mouse (#136). A drive takes pointer lock, and any
 * browser with a real window, even installed Chrome in headless mode, then moves the desktop cursor
 * and confines it. Playwright's headless shell has no window, so it cannot.
 * Every Playwright config names this file as its global setup.
 */
import process from 'node:process';
import { fileURLToPath } from 'node:url';

type Env = Readonly<Record<string, string | undefined>>;
interface BrowserUse {
  headless?: boolean;
  channel?: string;
  launchOptions?: { headless?: boolean; channel?: string };
}
interface BrowserProject { name: string; use: BrowserUse }

/** An absolute path, so a scratch config elsewhere that spreads one of ours keeps the guard. */
export const quietSetup = fileURLToPath(import.meta.url);

/** GitHub's tests are headed on a virtual display. `CI` is not enough: people set it for quieter output. */
const onGitHub = (env: Env) => Boolean(env.GITHUB_ACTIONS);

/** What in the projects would take the cursor, one line each. */
export function cursorProblems(projects: readonly BrowserProject[], env: Env): string[] {
  if (onGitHub(env) || env.PARK_CORE_REAL_CURSOR === '1') return [];
  return projects.flatMap(({ name, use }) => {
    const channel = use.channel ?? use.launchOptions?.channel;
    const problems: string[] = [];
    if (use.headless === false || use.launchOptions?.headless === false) problems.push(`${name}: headed`);
    if (channel && channel !== 'chromium-headless-shell') problems.push(`${name}: channel "${channel}"`);
    return problems;
  });
}

/** The headless shell draws in software unless told otherwise, which is slow for the 3D scenes. */
export function gpuArgs(env: Env = process.env, platform: string = process.platform): string[] {
  return platform === 'win32' && !onGitHub(env) ? ['--use-angle=d3d11'] : [];
}

export default function setup(config: { projects: readonly BrowserProject[] }) {
  const problems = cursorProblems(config.projects, process.env);
  if (problems.length === 0) return;
  throw new Error([
    'This run would take over the mouse cursor of this computer (#136):',
    ...problems.map((problem) => `  ${problem}`),
    'Run it without --headed and without a channel, in Playwright\'s headless shell.',
    'If that is missing: npx playwright install chromium --only-shell',
    'To watch a test on purpose, set PARK_CORE_REAL_CURSOR=1.',
  ].join('\n'));
}
