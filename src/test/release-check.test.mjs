import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { releaseProblems } from '../../tools/release-check.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

const passed = { event: 'push', status: 'completed', conclusion: 'success', created_at: '2026-12-26T10:00:00Z' };
const later = { ...passed, created_at: '2026-12-26T11:00:00Z' };
const ready = {
  ref: 'refs/heads/main', sha: 'a'.repeat(40), mainTip: 'a'.repeat(40),
  version: '0.2.0', lockVersions: ['0.2.0', '0.2.0'], tags: ['v0.1.9'], notes: '# Notes\n',
  pagesRuns: [passed], fullTestsRuns: [{ ...passed, event: 'workflow_dispatch' }],
};

describe('release check', () => {
  it('lets a live, tested commit with notes through', () => expect(releaseProblems(ready)).toEqual([]));

  it.each([
    ['another branch', { ref: 'refs/heads/x' }, /main/],
    ['a commit that main has left behind', { mainTip: 'b'.repeat(40) }, /no longer the newest/],
    ['a version that is not three numbers', { version: '0.2', lockVersions: ['0.2', '0.2'] }, /0\.2/],
    ['a lock file with another version', { lockVersions: ['0.2.0', '0.1.0'] }, /package-lock\.json/],
    ['a version already released', { tags: ['v0.2.0'] }, /v0\.2\.0 already exists/],
    ['no notes', { notes: undefined }, /docs\/releases\/v0\.2\.0\.md/],
    ['notes with a reminder left in them', { notes: '<!-- confirm -->' }, /not finished/],
    ['no deployment', { pagesRuns: [] }, /Pages has not run/],
    ['no full tests', { fullTestsRuns: [] }, /Full tests has not run.*start it/i],
    ['full tests under way', { fullTestsRuns: [{ ...later, status: 'in_progress', conclusion: null }, passed] }, /still running/],
    ['a newest run that failed', { fullTestsRuns: [passed, { ...later, conclusion: 'failure' }] }, /Full tests did not pass/],
    ['only a pull request run', { fullTestsRuns: [{ ...passed, event: 'pull_request' }] }, /Full tests has not run/],
  ])('refuses %s', (_, change, message) => {
    const problems = releaseProblems({ ...ready, ...change });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(message);
  });

  it('stops when GitHub has not said which commit to release', () => {
    const env = { ...process.env, GITHUB_REF: '', GITHUB_SHA: '', GITHUB_REPOSITORY: '' };
    const run = spawnSync(process.execPath, [join(root, 'tools/release-check.mjs')], { encoding: 'utf8', env });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('::error::');
    expect(run.stdout).toContain('GITHUB_REF');
  });
});

it('has notes for the version in package.json, with links that work on a release page', () => {
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const { version } = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  expect([lock.version, lock.packages[''].version]).toEqual([version, version]);
  const notes = read(`docs/releases/v${version}.md`);
  const links = [...notes.matchAll(/\]\(([^)]+)\)/g)].map(([, link]) => link);
  expect(links.length).toBeGreaterThan(0);
  expect(links.filter((link) => !link.startsWith('https://'))).toEqual([]);
});

it('has notes with each paragraph and bullet on one line, as a release page keeps line breaks', () => {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const lines = readFileSync(join(root, `docs/releases/v${version}.md`), 'utf8').split(/\r?\n/);
  expect(lines.filter((line, i) => i > 0 && line && lines[i - 1] && !/^(- |<!--)/.test(line))).toEqual([]);
});

it('checks again in the job that publishes, which GitHub can re-run on its own', () => {
  const publish = readFileSync(join(root, '.github/workflows/release.yml'), 'utf8').split(/^ {2}publish:/m)[1];
  const check = publish.indexOf('node tools/release-check.mjs');
  expect(check).toBeGreaterThan(-1);
  expect(check).toBeLessThan(publish.indexOf('gh release create'));
});
