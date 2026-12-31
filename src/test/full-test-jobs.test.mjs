// Every browser test runs in exactly one job of the full tests (#197). The jobs pick their tests with --grep
// patterns, so Playwright itself says which tests each one takes: `--list` starts no browser and no server.
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { browserJobText, listTests, readJobs } from '../../tools/full-test-jobs.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const jobs = readJobs(root);

describe('the browser jobs of the full tests', () => {
  /** Every browser test, and the tests of each job in the order of `jobs`. */
  let all;
  let taken;
  beforeAll(async () => {
    [all, ...taken] = await Promise.all([[], ...jobs.map(({ flag, pattern }) => [`${flag}=${pattern}`])]
      .map((args) => listTests(root, args)));
  }, 60_000);

  it('gives each job its filter', () => {
    expect(browserJobText(root)).toMatch(/npm run test:browser -- .* \$\{\{ matrix\.filter \}\}$/m);
  });

  it('runs every browser test in exactly one job', () => {
    const wrong = [...all].map(([id, test]) => ({ test, in: jobs.filter((_, i) => taken[i].has(id)).map((job) => job.name) }))
      .filter(({ in: names }) => names.length !== 1)
      .map(({ test, in: names }) => `${test.title}: in ${names.join(' and ') || 'no job'}`);
    expect(wrong).toEqual([]);
  });

  it('has a test from every spec file, or that file would run nowhere', () => {
    const listed = new Set([...all.values()].map((test) => test.file));
    const files = readdirSync(join(root, 'tests/browser'), { recursive: true })
      .map((file) => file.replaceAll('\\', '/')).filter((file) => /\.(spec|test)\.[cm]?[jt]sx?$/.test(file));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => !listed.has(file))).toEqual([]);
  });

  it('has no job without tests, which Playwright would fail', () => {
    expect(jobs.filter((_, i) => taken[i].size === 0).map((job) => job.name)).toEqual([]);
  });

  it('takes a new spec file into one job without a change of the workflow', () => {
    // The title Playwright matches: project, file, then the titles. It ignores case.
    const title = 'chromium a-new-feature.spec.ts does something';
    const takers = jobs.filter(({ flag, pattern }) => new RegExp(pattern, 'i').test(title) === (flag === '--grep'));
    expect(takers.map((job) => job.name)).toHaveLength(1);
  });

  it('runs the production tests in one job', () => {
    expect(jobs.filter((job) => job.production)).toHaveLength(1);
  });
});
