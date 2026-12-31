/*
 * The browser jobs of the full tests, read from .github/workflows/full-tests.yml, and the tests each one takes.
 * The unit tests check that every test is in one job (#197); affected-tests.mjs runs the chosen tests in the same
 * jobs on a pull request (#225).
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

/** @typedef {{ name: string, flag: '--grep' | '--grep-invert', pattern: string, production: boolean }} Job */

/** The text of the workflow's browser job. */
export function browserJobText(root) {
  const workflow = readFileSync(join(root, '.github/workflows/full-tests.yml'), 'utf8').replaceAll('\r\n', '\n');
  return workflow.split(/^ {2}(?=[\w-]+:$)/m).find((text) => text.startsWith('browser-full:'));
}

/**
 * The matrix entries. A filter must be one --grep or --grep-invert, or nothing here knows what it takes.
 * @returns {Job[]}
 */
export function readJobs(root) {
  return browserJobText(root).split(/^ {8}include:$/m)[1].split(/^ {4}steps:$/m)[0].split(/^ {10}- name: /m).slice(1)
    .map((entry) => {
      const name = entry.split('\n')[0];
      const filter = /^ {12}filter: (--grep|--grep-invert)=(?:"([^"]*)"|([^\s"']+))$/m.exec(entry);
      if (!filter) throw new Error(`full-tests.yml: cannot read the filter of the job ${name}`);
      const [, flag, quoted, bare] = filter;
      return { name, flag, pattern: quoted ?? bare, production: /^ {12}production: true$/m.test(entry) };
    });
}

/**
 * The tests Playwright would run with these arguments, by id. `--list` starts no browser and no server.
 * @returns {Promise<Map<string, { file: string, title: string }>>}
 */
export async function listTests(root, args) {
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
