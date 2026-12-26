# Version 0.2.0 and Release Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare 0.2.0 and a hand-started release workflow, then hold everything in a draft pull request until #117 is closed.

**Architecture:** A small script gathers facts from the files and GitHub, and a pure function turns them into a list of reasons to refuse. The workflow runs it in a read-only job. A second job, the only one that can write, creates the tag and release.

**Tech Stack:** Node 24 ES modules, Vitest, GitHub Actions, `gh`.

**Spec:** [2026-12-25-version-release-design.md](../specs/2026-12-25-version-release-design.md)

## Global Constraints

- Version `0.2.0`, tag `v0.2.0`, release title `Park-Core 0.2.0`, notes `docs/releases/v0.2.0.md`.
- Nothing is merged, tagged or released before #117 is closed and the owner says go.
- No new dependencies. Actions are pinned by commit, with the same pins as the other workflows.
- Dated records in `docs/superpowers/` keep 0.1.0.
- Do not start a drive in a visible browser. Do not run the full browser suite locally.

## Review Focus

- **`main` moved on, or an old run is re-run:** refuse, because that commit is no longer live. (Task 1)
- **Tests or deployment still running:** say "still running", not "failed". (Task 1)
- **An older run passed but the newest failed:** refuse. (Task 1)
- **A pull request's run on the same commit:** it does not count as a run on `main`. (Task 1)
- **Relative links in the notes:** they break on a release page, so the notes may hold only full addresses. (Task 2)

---

### Task 1: The release check

**Files:**
- Create: `tools/release-check.mjs`
- Test: `src/test/release-check.test.mjs`
- Modify: `tests/browser/affected-map.json` (an entry with both files and `"specs": []`)

**Interfaces:**
- Produces: `releaseProblems(facts): string[]`, empty when the release may go ahead. `facts` is
  `{ ref, sha, mainTip, version, lockVersions: string[], tags: string[], hasNotes: boolean, pagesRuns: Run[], fullTestsRuns: Run[] }`,
  where `Run` is GitHub's own `{ event, status, conclusion, created_at }`.
- Produces: `node tools/release-check.mjs`, which reads `GITHUB_REF`, `GITHUB_SHA` and `GITHUB_REPOSITORY`, prints each
  problem as `::error::<text>` and exits 1, or prints `Ready to release v<version>.` and appends `version=<version>` to
  `$GITHUB_OUTPUT` when that is set.

- [ ] **Step 1: Write the failing tests**

```js
const passed = { event: 'push', status: 'completed', conclusion: 'success', created_at: '2026-12-26T10:00:00Z' };
const ready = {
  ref: 'refs/heads/main', sha: 'a'.repeat(40), mainTip: 'a'.repeat(40),
  version: '0.2.0', lockVersions: ['0.2.0', '0.2.0'], tags: ['v0.1.9'], hasNotes: true,
  pagesRuns: [passed], fullTestsRuns: [{ ...passed, event: 'workflow_dispatch' }],
};
const later = { ...passed, created_at: '2026-12-26T11:00:00Z' };

it('lets a live, tested commit with notes through', () => expect(releaseProblems(ready)).toEqual([]));

it.each([
  ['another branch', { ref: 'refs/heads/x' }, /main/],
  ['a commit that main has left behind', { mainTip: 'b'.repeat(40) }, /no longer the newest/],
  ['a version that is not three numbers', { version: '0.2', lockVersions: ['0.2', '0.2'] }, /0\.2/],
  ['a lock file with another version', { lockVersions: ['0.2.0', '0.1.0'] }, /package-lock\.json/],
  ['a version already released', { tags: ['v0.2.0'] }, /v0\.2\.0 already exists/],
  ['no notes', { hasNotes: false }, /docs\/releases\/v0\.2\.0\.md/],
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
```

- [ ] **Step 2: Run them.** `npx vitest run src/test/release-check.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `tools/release-check.mjs`.** Version form `/^\d+\.\d+\.\d+$/`. Runs are judged by the newest
  `created_at` after pull request runs are dropped. `lockVersions` are the lock file's top `version` and
  `packages[""].version`. Gather the rest with `execFileSync('gh', ['api', …])`:
  - `repos/{repo}/commits/main` for `mainTip`
  - `repos/{repo}/git/matching-refs/tags/v` for `tags`
  - `repos/{repo}/actions/workflows/{pages.yml,full-tests.yml}/runs?branch=main&head_sha={sha}&per_page=100`

  Run the gathering only when the file is the entry point, as `tools/test-report-summary.mjs` does. A missing environment
  variable or a failing `gh` must end with a non-zero exit.
- [ ] **Step 4: Run the tests again.** Expected: PASS.
- [ ] **Step 5: Try it against GitHub, read-only.** With `GITHUB_REF=refs/heads/main`, `GITHUB_REPOSITORY=nguyenviettung7691/park-core`
  and `GITHUB_SHA` set to `git rev-parse origin/main` after a fetch. Expected: exit 1, naming the missing notes and any run
  that commit really lacks, and nothing else. Compare with `gh run list -b main`.
- [ ] **Step 6: Commit.** `feat: check that a commit may be released`

### Task 2: Version 0.2.0, notes and README badge

**Files:**
- Modify: `package.json`, `package-lock.json`, `src/ui/info-content.test.ts`, `README.md`
- Create: `docs/releases/v0.2.0.md`
- Test: `src/test/release-check.test.mjs`

- [ ] **Step 1: Write the failing test**

```js
it('has notes for the version in package.json, with links that work on a release page', () => {
  const read = (path) => readFileSync(join(root, path), 'utf8');
  const { version } = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  expect([lock.version, lock.packages[''].version]).toEqual([version, version]);
  const links = [...read(`docs/releases/v${version}.md`).matchAll(/\]\(([^)]+)\)/g)].map(([, link]) => link);
  expect(links.length).toBeGreaterThan(0);
  expect(links.filter((link) => !link.startsWith('https://'))).toEqual([]);
});
```

- [ ] **Step 2: Run it.** Expected: FAIL, no `docs/releases/v0.1.0.md`.
- [ ] **Step 3: Change the version.** `npm version 0.2.0 --no-git-tag-version`. The diff of the two package files must hold
  only three version lines. Change the four `0.1.0` in `info-content.test.ts` to `0.2.0`.
- [ ] **Step 4: Write the notes.** English, about one screen, taken from `docs/features.md` and the merged pull requests,
  with no claim those do not support. The page title is `# Park-Core 0.2.0`, then:
  1. two sentences: the first release, and what Park-Core is
  2. a link to the live app, and what browser and window it needs
  3. `## What it offers`: nine lessons, free drive, road users, two cars, controls, offline use
  4. `## New maps`: the one-way street and basement (#126, #130) and, marked `<!-- #117: confirm before release -->`,
     the alley, two-way street and park (#135) and the car park
  5. `## User guide`: both PDFs, at `https://github.com/nguyenviettung7691/park-core/blob/v0.2.0/docs/guide/…`
  6. `## Limits`: the README's prototype limits, and that a learner already using the app moves over with *Cập nhật ngay*
- [ ] **Step 5: Add the README badge** after the "Live site" badge:

```markdown
[![Version](https://img.shields.io/github/package-json/v/nguyenviettung7691/park-core?label=version)](https://github.com/nguyenviettung7691/park-core/releases)
```

- [ ] **Step 6: Verify.** `npx vitest run src/test src/ui/info-content.test.ts` passes, wiki tests included. The badge
  address answers with an SVG that says `v0.1.0`, which is what `main` still holds. `git grep -n "0\.1\.0" -- ':!docs/superpowers'`
  finds no version of this app.
- [ ] **Step 7: Commit.** `chore: version 0.2.0 with release notes`

### Task 3: The button and its instructions

**Files:**
- Create: `.github/workflows/release.yml`
- Modify: `docs/development.md` ("Deployment and recovery")

**Interfaces:**
- Consumes: `node tools/release-check.mjs` and its `version` output.

- [ ] **Step 1: Write the workflow.** Name `Release`, trigger `workflow_dispatch` only with no inputs, top-level
  `permissions: contents: read`, concurrency group `release` that does not cancel. A comment at the top says what it is
  for, like the other workflows.
  - Job `check`: `contents: read`, `actions: read`; checkout without saved credentials, Node 24.15.0, then the script with
    `GH_TOKEN`. No `npm ci`: the script has no dependencies. Its output is `version`.
  - Job `publish`: `needs: check`, `contents: write`; checkout without saved credentials, then this, with `VERSION` and
    `GH_TOKEN` from `env`:

```bash
gh release create "v$VERSION" --target "$GITHUB_SHA" --title "Park-Core $VERSION" --notes-file "docs/releases/v$VERSION.md"
```

- [ ] **Step 2: Check the workflow.** Parse it with a YAML parser and compare its action pins with `pages.yml`.
  Expected: it parses, and the pins are the same.
- [ ] **Step 3: Update `docs/development.md`.** Rename the "Release" bullet to "Deploy". Add `### Making a release` with the
  steps: change the version with `npm version <x.y.z> --no-git-tag-version`; write `docs/releases/v<x.y.z>.md` with full
  addresses only; merge; wait for Pages; start Full tests on `main`; start Release on `main`. Say that merging anything in
  between means testing again, and that a refused run creates nothing and says why.
- [ ] **Step 4: Verify.** `npm test`, `npm run typecheck`, `npm run build` and `npm run guide:check` pass.
- [ ] **Step 5: Commit.** `feat: release workflow started by hand`

### Task 4: Open the pull request on hold

- [ ] **Step 1:** Run `npm run test:affected -- --dry-run`. `package.json` is not in its map, so expect the full suite. Do
  not run that locally: run the smoke tests, `npm run test:browser -- --grep @smoke`, and use the `full-tests` label.
- [ ] **Step 2:** Push, and open a draft pull request titled `Version 0.2.0 and a release button (on hold for #117)`, with the
  `full-tests` label. Its first line says not to merge before #117 is closed. Do not use a word that closes #117.
- [ ] **Step 3:** Report the checks, then stop. **This is the hold.**

### Task 5: Release, after #117 is closed and the owner says go

- [ ] **Step 1:** Confirm #117 is closed and the car park pull request is merged. Merge `origin/main` in.
- [ ] **Step 2:** Bring the notes in line with what shipped and remove the `#117: confirm` comment. Run Task 3's step 4
  again, and commit.
- [ ] **Step 3:** Push, mark the pull request ready, wait for its checks, and ask the owner before merging.
- [ ] **Step 4:** After the merge, wait for Pages, then run `gh workflow run full-tests.yml --ref main` and wait for it.
- [ ] **Step 5:** `gh workflow run release.yml --ref main`. Expected: both jobs pass.
- [ ] **Step 6:** Check that `gh release view v0.2.0` shows the notes, the tag is on the merged commit, the README badge says
  0.2.0, and the live About page says `Phiên bản 0.2.0` with that commit.
