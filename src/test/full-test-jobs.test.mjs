// Every browser test runs in exactly one job of the full tests (#197). The jobs pick their tests with --grep
// patterns, so Playwright itself says which tests each one takes: `--list` starts no browser and no server.
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const workflow = readFileSync(join(root, '.github/workflows/full-tests.yml'), 'utf8').replaceAll('\r\n', '\n');
const browserJob = workflow.split(/^ {2}(?=[\w-]+:$)/m).find((text) => text.startsWith('browser-full:'));

/** The matrix entries. A filter must be one --grep or --grep-invert, or this test does not know what it takes. */
const jobs = browserJob.split(/^ {8}include:$/m)[1].split(/^ {4}steps:$/m)[0].split(/^ {10}- name: /m).slice(1)
  .map((entry) => {
    const name = entry.split('\n')[0];
    const filter = /^ {12}filter: (--grep|--grep-invert)=(?:"([^"]*)"|([^\s"']+))$/m.exec(entry);
    if (!filter) throw new Error(`full-tests.yml: cannot read the filter of the job ${name}`);
    const [, flag, quoted, bare] = filter;
    return { name, flag, pattern: quoted ?? bare, production: /^ {12}production: true$/m.test(entry) };
  });

/** The tests Playwright would run with these arguments, by id. */
async function listTests(args) {
  const env = { ...process.env };
  // Any of these would send the report to a file instead of back to here.
  for (const name of ['NAME', 'FILE', 'DIR']) delete env[`PLAYWRIGHT_JSON_OUTPUT_${name}`];
  const { stdout } = await promisify(execFile)(process.execPath,
    [join(root, 'node_modules/@playwright/test/cli.js'), 'test', '--list', '--reporter=json', '--pass-with-no-tests', ...args],
    { cwd: root, env, maxBuffer: 16 * 1024 * 1024 });
  const tests = new Map();
  const walk = (suite, titles) => {
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
    for (const spec of suite.specs ?? []) tests.set(spec.id, { file: spec.file, title: [...titles, spec.title].join(' › ') });
  };
  for (const suite of JSON.parse(stdout).suites) walk(suite, [suite.title]);
  return tests;
}

describe('the browser jobs of the full tests', () => {
  /** Every browser test, and the tests of each job in the order of `jobs`. */
  let all;
  let taken;
  beforeAll(async () => {
    [all, ...taken] = await Promise.all([[], ...jobs.map(({ flag, pattern }) => [`${flag}=${pattern}`])].map(listTests));
  }, 60_000);

  it('gives each job its filter', () => {
    expect(browserJob).toMatch(/npm run test:browser -- .* \$\{\{ matrix\.filter \}\}$/m);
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
