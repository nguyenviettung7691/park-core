#!/usr/bin/env node
// npm run test:affected: runs the unit tests and browser specs a branch's changes can affect,
// plus the @smoke tests. Deny by default: a path the map does not know runs the full suite (#65).
// Flags: --dry-run (print the selection only), --base <ref>, --no-fetch, and --matrix, with which the
// "Affected tests" workflow asks for the jobs that run the chosen browser tests on GitHub (#225). There only commits
// count as changes.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { changedTexts, sameProgram } from './change-kinds.mjs';
import { listTests, readJobs } from './full-test-jobs.mjs';

/**
 * @typedef {{ paths: string[], specs: string[], everyScreen?: boolean }} Entry `everyScreen`: every screen goes
 *   through these files, so that a text in one says nothing about the screen it is on.
 * @typedef {{ ignore: string[], noSpecs: string[], groups: Record<string, string[]>, entries: Entry[] }} AffectedMap
 *   In `specs`, `@name` stands for a group.
 * @typedef {{ specs: string[], note: string }} Narrowed What a change to a file needs, instead of what the map says.
 */

const SPEC_PATH = /^tests\/browser\/([^/]+\.spec\.ts)$/;
const MAP_PATH = 'tests/browser/affected-map.json';
const MESSAGES_PATH = 'src/messages.ts';

/** @returns {AffectedMap} The map, with the groups filled in. */
export function readMap(root) {
  const map = JSON.parse(readFileSync(join(root, MAP_PATH), 'utf8'));
  const fill = (specs) => [...new Set(specs.flatMap((spec) => {
    if (!spec.startsWith('@')) return [spec];
    const group = map.groups[spec.slice(1)];
    if (!group) throw new Error(`${MAP_PATH}: there is no group ${spec}`);
    return fill(group);
  }))];
  return {
    ...map,
    groups: Object.fromEntries(Object.entries(map.groups).map(([name, specs]) => [name, fill(specs)])),
    entries: map.entries.map((entry) => ({ ...entry, specs: fill(entry.specs) })),
  };
}

/** Repo-relative POSIX paths: trimmed, `\` → `/`, empties dropped, duplicates removed. */
export function normalizePaths(raw) {
  const paths = raw.map((path) => path.replace(/\r/g, '').trim().replace(/\\/g, '/')).filter(Boolean);
  return [...new Set(paths)];
}

const matchesAny = (path, globs) => globs.some((glob) => posix.matchesGlob(path, glob));

/**
 * @param {{ changed: string[], existing: (path: string) => boolean, map: AffectedMap,
 *   narrowed?: Map<string, Narrowed> }} input
 */
export function selectTests({ changed, existing, map, narrowed = new Map() }) {
  const reasons = new Map();
  const fullReasons = [];
  let unit = 'none';
  const add = (spec, reason) => reasons.set(spec, [...(reasons.get(spec) ?? []), reason]);

  for (const path of changed) {
    if (matchesAny(path, map.ignore)) continue;
    unit = unit === 'full' || !path.startsWith('src/') ? 'full' : 'changed';
    const spec = SPEC_PATH.exec(path)?.[1];
    if (spec) {
      if (existing(path)) add(spec, path);
      continue;
    }
    if (matchesAny(path, map.noSpecs)) continue;
    const less = narrowed.get(path);
    if (less) {
      for (const needed of less.specs) add(needed, `${path}: ${less.note}`);
      continue;
    }
    const entries = map.entries.filter((entry) => matchesAny(path, entry.paths));
    if (entries.length === 0) {
      fullReasons.push(path);
      continue;
    }
    for (const mapped of new Set(entries.flatMap((entry) => entry.specs))) add(mapped, path);
  }

  if (fullReasons.length > 0) return { unit, browser: { mode: 'full', reasons: fullReasons } };
  if (reasons.size === 0) return { unit, browser: { mode: 'smoke' } };
  return {
    unit,
    browser: { mode: 'selected', specs: [...reasons.keys()].sort(), reasons: Object.fromEntries(reasons) },
  };
}

/** The words a browser test looks for: its strings and patterns. Those of three letters or fewer say nothing. */
const wordsIn = (text) => [...text.matchAll(/'((?:[^'\\\n]|\\.)+)'|"((?:[^"\\\n]|\\.)+)"|\/((?:[^/\\\n]|\\.)+)\/[a-z]*/g)]
  .map((match) => (match[1] ?? match[2] ?? match[3]).toLowerCase()).filter((words) => words.length > 3);

/**
 * The browser specs for changed texts: those that check that the texts fit, those of the screens that show the text,
 * and those that look for it. Null when no source file names a text, as nobody can say then where it shows.
 * @param {{ texts: { key: string, wordings: string[] }[], map: AffectedMap, sources: Map<string, string>,
 *   specs: Map<string, string> }} input The contents of the source files and specs, by path and by name.
 * @returns {string[] | null}
 */
export function specsForTexts({ texts, map, sources, specs }) {
  const chosen = new Set(map.groups.texts);
  for (const { key, wordings } of texts) {
    const name = new RegExp(`\\b${key}\\b`);
    const users = [...sources].filter(([, source]) => name.test(source)).map(([path]) => path);
    if (users.length === 0) return null;
    for (const entry of map.entries) {
      if (entry.everyScreen || !users.some((path) => matchesAny(path, entry.paths))) continue;
      for (const spec of entry.specs) chosen.add(spec);
    }
    // Without the quotes, and long enough to say something.
    const said = wordings.map((wording) => wording.slice(1, -1).toLowerCase()).filter((words) => words.length > 3);
    for (const [spec, source] of specs) {
      if (name.test(source) || wordsIn(source).some((words) =>
        said.some((wording) => wording.includes(words) || words.includes(wording)))) chosen.add(spec);
    }
  }
  return [...chosen].sort();
}

const VITEST = 'node_modules/vitest/vitest.mjs';
const PLAYWRIGHT = 'node_modules/@playwright/test/cli.js';
/**
 * Full refs: a local branch literally named `origin/main` would shadow the short name. The
 * remote-tracking ref is preferred because worktrees often hold a stale local main.
 */
const BASE_CANDIDATES = ['refs/remotes/origin/main', 'refs/heads/main'];

/** The first base that resolves (`requested`, then origin/main, then main), or null. */
export function resolveBase(git, requested, { fetch = true } = {}) {
  if (fetch && git(['fetch', '--no-tags', '--quiet', 'origin', 'main']).status !== 0) {
    console.warn('test:affected: could not fetch origin/main; comparing against the last fetched copy.');
  }
  const candidates = requested ? [requested, ...BASE_CANDIDATES] : BASE_CANDIDATES;
  return candidates.find((ref) => git(['rev-parse', '--verify', '--quiet', ref]).status === 0) ?? null;
}

/**
 * Committed (since the merge base), staged, unstaged and untracked paths, or null when any git
 * call fails (no merge base, shallow clone, …): the caller then runs everything.
 * `onlyCommits` is for GitHub, where whatever else is in the checkout comes from the workflow, not from the change.
 */
export function changedFiles(git, base, { onlyCommits = false } = {}) {
  const calls = [
    ['diff', '--name-only', `${base}...HEAD`],
    ...(onlyCommits ? [] : [['diff', '--name-only', 'HEAD'], ['ls-files', '--others', '--exclude-standard']]),
  ].map((args) => git(args));
  if (calls.some((result) => result.status !== 0)) return null;
  return normalizePaths(calls.flatMap((result) => result.stdout.split('\n')));
}

/**
 * What the changes to single files come down to, where that is less than the map says for the file.
 * @returns {Promise<Map<string, Narrowed>>}
 */
export async function narrowChanges({ git, root, base, changed, map }) {
  const narrowed = new Map();
  const from = git(['merge-base', base, 'HEAD']).stdout.trim();
  const contents = (paths) => new Map(paths.map((path) => [path, readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n')]));
  const list = (glob) => globSync(glob, { cwd: root }).map((path) => path.replaceAll('\\', '/'));
  for (const path of changed) {
    if (!/^src\/.*\.ts$/.test(path) || matchesAny(path, map.noSpecs) || !existsSync(join(root, path))) continue;
    const before = git(['show', `${from}:${path}`]);
    if (before.status !== 0) continue; // A new file.
    const old = before.stdout.replaceAll('\r\n', '\n');
    const now = contents([path]).get(path);
    if (await sameProgram(path, old, now)) {
      narrowed.set(path, { specs: [], note: 'only types or comments' });
    } else if (path === MESSAGES_PATH) {
      const texts = await changedTexts(path, old, now);
      const specs = texts && specsForTexts({
        texts, map,
        sources: contents(list('src/**/*.ts').filter((file) => file !== path && !matchesAny(file, map.noSpecs))),
        specs: new Map([...contents(list('tests/browser/*.spec.ts'))].map(([file, text]) => [posix.basename(file), text])),
      });
      if (specs) narrowed.set(path, { specs, note: `${texts.length} ${texts.length === 1 ? 'text' : 'texts'}` });
    }
  }
  return narrowed;
}

/**
 * The node commands to run, in order: unit tests first, then browser tests. Vitest gets no `--project`, so it also
 * runs the affected sweeps with every case, which pull requests leave to the nightly run (#146).
 */
export function commands(selection, base) {
  const list = [];
  if (selection.unit === 'changed') {
    list.push({ label: 'unit tests (changed)', args: [VITEST, 'run', '--changed', base, '--passWithNoTests'] });
  } else if (selection.unit === 'full') {
    list.push({ label: 'unit tests (full)', args: [VITEST, 'run'] });
  }
  const { browser } = selection;
  if (browser.mode === 'full') {
    list.push({ label: 'browser tests (full)', args: [PLAYWRIGHT, 'test'] });
  } else {
    list.push({ label: 'browser smoke tests', args: [PLAYWRIGHT, 'test', '--grep', '@smoke'] });
    if (browser.mode === 'selected') {
      list.push({
        label: 'affected browser specs', args: [PLAYWRIGHT, 'test', ...browser.specs, '--grep-invert', '@smoke', '--pass-with-no-tests'],
      });
    }
  }
  return list;
}

/**
 * The jobs of the full tests that have some of the chosen browser tests, with the arguments for Playwright. The smoke
 * tests are left out: every pull request runs them already.
 */
export async function chosenJobs({ browser }, jobs, list) {
  if (browser.mode === 'smoke') return [];
  const files = browser.mode === 'full' ? [] : browser.specs;
  const chosen = jobs.map(({ name, flag, pattern }) => ({
    name,
    args: [...(flag === '--grep' ? [`--grep=${pattern}`, '--grep-invert=@smoke'] : [`--grep-invert=${pattern}|@smoke`]), ...files],
  }));
  const sizes = await Promise.all(chosen.map(async ({ args }) => (await list(args)).size));
  return chosen.filter((_, index) => sizes[index] > 0);
}

function describeSelection(selection, base) {
  const lines = [`test:affected: base ${base ?? '(none)'}`, `  unit tests: ${selection.unit}`];
  const { browser } = selection;
  if (browser.mode === 'full') {
    lines.push('  browser: full suite, because of:', ...browser.reasons.map((path) => `    ${path}`));
  } else {
    lines.push('  browser: @smoke tests');
    for (const spec of browser.specs ?? []) {
      const [first, second, ...more] = browser.reasons[spec];
      lines.push(`    + ${spec} (${[first, second].filter(Boolean).join(', ')}${more.length ? ` and ${more.length} more` : ''})`);
    }
  }
  return lines.join('\n');
}

async function main(argv) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dryRun = argv.includes('--dry-run');
  const baseIndex = argv.indexOf('--base');
  const git = (args) => {
    // quotePath off: non-ASCII paths come back as written, so they match the map.
    const result = spawnSync('git', ['-c', 'core.quotePath=false', ...args],
      { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    return { status: result.status ?? 1, stdout: result.stdout ?? '' };
  };
  const base = resolveBase(git, baseIndex >= 0 ? argv[baseIndex + 1] : undefined,
    { fetch: !argv.includes('--no-fetch') });
  const forGitHub = argv.includes('--matrix');
  const changed = base === null ? null : changedFiles(git, base, { onlyCommits: forGitHub });
  const map = readMap(root);
  const selection = changed === null
    ? {
      unit: 'full',
      browser: {
        mode: 'full',
        reasons: [base === null ? 'no base ref resolved (origin/main or main)' : `git could not diff against ${base}`],
      },
    }
    : selectTests({
      changed, map,
      existing: (path) => existsSync(join(root, path)),
      narrowed: await narrowChanges({ git, root, base, changed, map }),
    });
  console.log(describeSelection(selection, base));
  if (forGitHub) {
    const jobs = await chosenJobs(selection, readJobs(root), (args) => listTests(root, args));
    for (const { name, args } of jobs) console.log(`  job ${name}: ${args.join(' ')}`);
    // One argument a line: the job hands them on without the shell reading them.
    const matrix = jobs.map(({ name, args }) => ({ name, args: args.join('\n') }));
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `jobs=${JSON.stringify(matrix)}\n`);
    return 0;
  }
  const list = commands(selection, base);
  for (const command of list) console.log(`  $ node ${command.args.join(' ')}`);
  if (dryRun) {
    console.log('test:affected: dry run, nothing executed.');
    return 0;
  }
  for (const command of list) {
    console.log(`\ntest:affected: ${command.label}`);
    const result = spawnSync(process.execPath, command.args, { cwd: root, stdio: 'inherit' });
    if (result.status !== 0) return result.status ?? 1;
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
