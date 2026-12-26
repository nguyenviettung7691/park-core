#!/usr/bin/env node
// npm run test:affected: runs the unit tests and browser specs a branch's changes can affect,
// plus the @smoke tests. Deny by default: a path the map does not know runs the full suite (#65).
// Flags: --dry-run (print the selection only), --base <ref>, --no-fetch.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SPEC_PATH = /^tests\/browser\/([^/]+\.spec\.ts)$/;

/** Repo-relative POSIX paths: trimmed, `\` → `/`, empties dropped, duplicates removed. */
export function normalizePaths(raw) {
  const paths = raw.map((path) => path.replace(/\r/g, '').trim().replace(/\\/g, '/')).filter(Boolean);
  return [...new Set(paths)];
}

const matchesAny = (path, globs) => globs.some((glob) => posix.matchesGlob(path, glob));

/**
 * @param {{ changed: string[], existing: (path: string) => boolean,
 *   map: { ignore: string[], entries: { paths: string[], specs: string[] }[] } }} input
 */
export function selectTests({ changed, existing, map }) {
  const reasons = new Map();
  const fullReasons = [];
  let unit = 'none';
  const add = (spec, path) => reasons.set(spec, [...(reasons.get(spec) ?? []), path]);

  for (const path of changed) {
    if (matchesAny(path, map.ignore)) continue;
    unit = unit === 'full' || !path.startsWith('src/') ? 'full' : 'changed';
    const spec = SPEC_PATH.exec(path)?.[1];
    if (spec) {
      if (existing(path)) add(spec, path);
      continue;
    }
    const entries = map.entries.filter((entry) => matchesAny(path, entry.paths));
    if (entries.length === 0) {
      fullReasons.push(path);
      continue;
    }
    for (const entry of entries) for (const mapped of entry.specs) add(mapped, path);
  }

  if (fullReasons.length > 0) return { unit, browser: { mode: 'full', reasons: fullReasons } };
  if (reasons.size === 0) return { unit, browser: { mode: 'smoke' } };
  return {
    unit,
    browser: { mode: 'selected', specs: [...reasons.keys()].sort(), reasons: Object.fromEntries(reasons) },
  };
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
 */
export function changedFiles(git, base) {
  const calls = [
    ['diff', '--name-only', `${base}...HEAD`],
    ['diff', '--name-only', 'HEAD'],
    ['ls-files', '--others', '--exclude-standard'],
  ].map((args) => git(args));
  if (calls.some((result) => result.status !== 0)) return null;
  return normalizePaths(calls.flatMap((result) => result.stdout.split('\n')));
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

function describeSelection(selection, base) {
  const lines = [`test:affected: base ${base ?? '(none)'}`, `  unit tests: ${selection.unit}`];
  const { browser } = selection;
  if (browser.mode === 'full') {
    lines.push('  browser: full suite, because of:', ...browser.reasons.map((path) => `    ${path}`));
  } else {
    lines.push('  browser: @smoke tests');
    for (const spec of browser.specs ?? []) lines.push(`    + ${spec} (${browser.reasons[spec].join(', ')})`);
  }
  return lines.join('\n');
}

function main(argv) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const dryRun = argv.includes('--dry-run');
  const baseIndex = argv.indexOf('--base');
  const git = (args) => {
    // quotePath off: non-ASCII paths come back as written, so they match the map.
    const result = spawnSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: root, encoding: 'utf8' });
    return { status: result.status ?? 1, stdout: result.stdout ?? '' };
  };
  const base = resolveBase(git, baseIndex >= 0 ? argv[baseIndex + 1] : undefined,
    { fetch: !argv.includes('--no-fetch') });
  const changed = base === null ? null : changedFiles(git, base);
  const selection = changed === null
    ? {
      unit: 'full',
      browser: {
        mode: 'full',
        reasons: [base === null ? 'no base ref resolved (origin/main or main)' : `git could not diff against ${base}`],
      },
    }
    : selectTests({
      changed,
      existing: (path) => existsSync(join(root, path)),
      map: JSON.parse(readFileSync(join(root, 'tests/browser/affected-map.json'), 'utf8')),
    });
  const list = commands(selection, base);
  console.log(describeSelection(selection, base));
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
  process.exitCode = main(process.argv.slice(2));
}
