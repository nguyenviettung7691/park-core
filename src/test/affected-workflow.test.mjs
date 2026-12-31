// The shell lines with which .github/workflows/affected-tests.yml chooses the browser tests, run as GitHub runs them.
// The choice looks at the files of the checkout, so whatever the workflow itself puts there must not count as a
// change: it once wrote its own report there and started every browser test for every pull request (#225).
import { execFileSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readMap, selectTests } from '../../tools/affected-tests.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const CHANGED = 'src/benchmark/page.ts';

/** The `run:` lines of the step with this id. */
function linesOf(id) {
  const workflow = readFileSync(join(root, '.github/workflows/affected-tests.yml'), 'utf8').replaceAll('\r\n', '\n');
  const step = workflow.split(/^ {6}- /m).find((text) => text.startsWith(`id: ${id}\n`));
  return /^ {8}run: \|\n((?: {10}.*\n)+)/m.exec(step)[1].replace(/^ {10}/gm, '');
}

/** On Windows the first bash on the path can be the one of WSL, which has no Node. Git brings its own. */
const bash = process.platform === 'win32'
  ? resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../bin/bash.exe') : 'bash';

let folder;
const inFolder = (name) => join(folder, name);
/** Playwright's cache goes into the folder too: each run has another path, and would leave its files behind. */
const environment = () => ({ ...process.env, PWTEST_CACHE_DIR: inFolder('cache') });
const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
  '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', ...args],
{ cwd: inFolder('checkout'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'park-core-choice-'));
  // What the tool and the browser tests read.
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate', '--',
    '.github', 'src', 'tests', 'tools', ':(glob)*', ':(exclude)*.test.*', ':(exclude)tools/asset-designs',
  ], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  for (const path of files) {
    mkdirSync(dirname(inFolder(`checkout/${path}`)), { recursive: true });
    cpSync(join(root, path), inFolder(`checkout/${path}`));
  }
  symlinkSync(join(root, 'node_modules'), inFolder('checkout/node_modules'), 'junction');
  git('init', '--quiet');
  // A link is no folder to `node_modules/` in .gitignore.
  appendFileSync(inFolder('checkout/.git/info/exclude'), 'node_modules\n');
  git('add', '--all');
  git('commit', '--quiet', '--message', 'main');
  appendFileSync(inFolder(`checkout/${CHANGED}`), '\nexport const changed = 1;\n');
  git('commit', '--quiet', '--all', '--message', 'the pull request');
  // Fills the cache. The tool asks for the tests of all jobs at once, and Windows lets only one of them write a file.
  execFileSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=line'],
    { cwd: inFolder('checkout'), env: environment(), stdio: ['ignore', 'ignore', 'inherit'] });
}, 60_000);

afterAll(() => {
  // The link first, so that nothing can follow it into the real folder.
  rmSync(inFolder('checkout/node_modules'), { force: true, recursive: false });
  rmSync(folder, { recursive: true, force: true });
});

it('chooses by the change of the pull request alone, whatever the workflow puts into the checkout', () => {
  // What an earlier step could leave behind.
  writeFileSync(inFolder('checkout/left-by-a-step.txt'), 'x');
  appendFileSync(inFolder('checkout/package.json'), '\n');
  const before = git('status', '--porcelain');

  mkdirSync(inFolder('runner'));
  writeFileSync(inFolder('choose.sh'), linesOf('choose'));
  const report = execFileSync(bash, ['--noprofile', '--norc', '-eo', 'pipefail', inFolder('choose.sh')], {
    cwd: inFolder('checkout'), encoding: 'utf8',
    env: {
      ...environment(), RUNNER_TEMP: inFolder('runner'),
      GITHUB_OUTPUT: inFolder('output'), GITHUB_STEP_SUMMARY: inFolder('summary.md'),
    },
  });

  const { specs } = selectTests({ changed: [CHANGED], existing: () => true, map: readMap(root) }).browser;
  expect(specs).toEqual(['settings.spec.ts']);
  expect(report).toContain(`+ settings.spec.ts (${CHANGED})`);
  expect(report).not.toContain('full suite');
  const jobs = JSON.parse(/^jobs=(.*)$/m.exec(readFileSync(inFolder('output'), 'utf8'))[1]);
  expect(jobs.map(({ name, args }) => [name, args.split('\n').at(-1)])).toEqual([['driving', 'settings.spec.ts']]);
  expect(readFileSync(inFolder('summary.md'), 'utf8')).toContain(report.trim());
  expect(git('status', '--porcelain')).toBe(before);
}, 60_000);
