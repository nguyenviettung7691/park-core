#!/usr/bin/env node
// Says whether the newest commit on main may be released, and if not, why. The release workflow
// (.github/workflows/release.yml) runs it before it creates anything. It only reads.
// Usage: GITHUB_REF, GITHUB_SHA and GITHUB_REPOSITORY set, and `gh` signed in.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** @typedef {{ event: string, status: string, conclusion: string | null, created_at: string }} Run */

const notesPath = (version) => `docs/releases/v${version}.md`;

/** What is wrong with a workflow's newest run for the commit; undefined when it passed. */
function runProblem(name, runs, advice) {
  // A pull request from a fork can have a branch called main too.
  const [newest] = runs.filter((run) => run.event !== 'pull_request')
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  if (!newest) return `${name} has not run on main for this commit. ${advice}`;
  if (newest.status !== 'completed') return `${name} is still running for this commit. Wait for it, then try again.`;
  if (newest.conclusion !== 'success') {
    return `${name} did not pass for this commit (${newest.conclusion}). Fix it or run it again, then try again.`;
  }
  return undefined;
}

/**
 * @param {{ ref: string, sha: string, mainTip: string, version: string, lockVersions: string[],
 *   tags: string[], notes: string | undefined, pagesRuns: Run[], fullTestsRuns: Run[] }} facts
 *   The runs are those of the commit `sha`.
 * @returns {string[]} The reasons to refuse. None: the release may go ahead.
 */
export function releaseProblems(facts) {
  const { ref, sha, mainTip, version, lockVersions, tags, notes, pagesRuns, fullTestsRuns } = facts;
  return [
    ref !== 'refs/heads/main' && `Start the release on main, not on ${ref}.`,
    sha !== mainTip && `${sha.slice(0, 7)} is no longer the newest commit on main. Start a new release run.`,
    !/^\d+\.\d+\.\d+$/.test(version) && `The version in package.json must be three numbers, not "${version}".`,
    lockVersions.some((locked) => locked !== version)
      && `package-lock.json does not say ${version}. Set the version with npm version.`,
    tags.includes(`v${version}`) && `v${version} already exists. Change the version in package.json first.`,
    notes === undefined && `There are no release notes. Write ${notesPath(version)}.`,
    notes?.includes('<!--') && `The release notes are not finished: ${notesPath(version)} still has a <!-- reminder -->.`,
    runProblem('Pages', pagesRuns, 'The site must be live first: start it on main.'),
    runProblem('Full tests', fullTestsRuns, 'Start it on main, wait for it to pass, then try again.'),
  ].filter(Boolean);
}

/** Reads the facts from the working copy and from GitHub. */
function gatherFacts(root, { ref, sha, repo }) {
  const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  // Only the needed fields: a whole answer, such as a large merge commit, can be too big for execFileSync.
  const api = (path, fields) =>
    JSON.parse(execFileSync('gh', ['api', `repos/${repo}/${path}`, '--jq', fields], { encoding: 'utf8' }));
  const runs = (workflow) => api(`actions/workflows/${workflow}/runs?branch=main&head_sha=${sha}&per_page=100`,
    '[.workflow_runs[] | {event, status, conclusion, created_at}]');
  const { version } = json('package.json');
  const lock = json('package-lock.json');
  const notes = join(root, notesPath(version));
  return {
    ref, sha, version,
    mainTip: api('git/ref/heads/main', '.object.sha | tojson'),
    lockVersions: [lock.version, lock.packages[''].version],
    tags: api('git/matching-refs/tags/v', '[.[].ref]').map((tag) => tag.replace('refs/tags/', '')),
    notes: existsSync(notes) ? readFileSync(notes, 'utf8') : undefined,
    pagesRuns: runs('pages.yml'),
    fullTestsRuns: runs('full-tests.yml'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GITHUB_REF: ref, GITHUB_SHA: sha, GITHUB_REPOSITORY: repo, GITHUB_OUTPUT: output } = process.env;
  if (!ref || !sha || !repo) {
    console.log('::error::Set GITHUB_REF, GITHUB_SHA and GITHUB_REPOSITORY.');
    process.exit(1);
  }
  const facts = gatherFacts(resolve(fileURLToPath(new URL('..', import.meta.url))), { ref, sha, repo });
  const problems = releaseProblems(facts);
  for (const problem of problems) console.log(`::error::${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log(`Ready to release v${facts.version}.`);
  if (output) appendFileSync(output, `version=${facts.version}\n`);
}
