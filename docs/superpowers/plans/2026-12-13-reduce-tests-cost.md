# Reduce Tests Cost Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut the default pre-PR test cost by speeding up the unit suite, moving the full browser suite to a nightly run plus a `full-tests` PR label, and giving sessions a `npm run test:affected` command that runs only what a change can break.

**Architecture:** There are three independent PRs, one per sub-issue, each branched from `main`:
- #69 splits the slow actor-schedule sweeps across files, so Vitest's file parallelism balances them.
- #70 adds a `full-tests.yml` workflow and trims `pages.yml`: it path-filters the asset review and caches Playwright browsers.
- #71 adds a pure selection module plus CLI (`tools/affected-tests.mjs`), driven by a deny-by-default JSON map. It also extends the dev-only `__parkCoreRenderStats` hook with a frame count and simulated seconds, so browser specs can drop their fixed sleeps.

**Tech Stack:** Node ≥22.22 (built-ins only: `node:child_process`, `node:path` `matchesGlob`, `node:fs` `globSync`), Vitest 5, Playwright 1.64, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-13-reduce-tests-cost-design.md`

## Global Constraints

- Node `^22.22.2 || ^24.15.0 || >=26.0.0`; tools are node-only (no shell-isms), and they must run on Windows (PowerShell/Git Bash) and ubuntu CI.
- No new dependencies.
- GitHub Actions use pinned SHAs exactly as in `pages.yml`: checkout `3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`, setup-node `949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0`, upload-artifact `cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2`. For `actions/cache`, pin a SHA and verify it with `gh api repos/actions/cache/git/ref/tags/<tag>`.
- Unit test count never drops below 2,247.
- Deny by default: only `docs/**`, root `*.md`, `.github/**` and `LICENSE` may select nothing. Every other unmapped path selects the full suite.
- The base ref is `origin/main` (fetched first).
- Each PR body reads "Closes #<sub> · Part of #65". Never merge; the user says when.
- Do not infer performance or training readiness from software tests (AGENTS.md).

## Review Focus

1. **Deleted or renamed files in the diff.** A deleted spec must not be passed to Playwright, which would fail with "no tests found". A deleted unmapped `src` file still selects the full suite. Covered by Task 5's tests `deleted spec is not selected` and `deleted unmapped src file selects full`.
2. **Windows git output.** Paths may come back with `\r` or `\`. Normalize them before matching. Covered by Task 5's test `normalizes CRLF and backslashes`.
3. **No network, or no `origin/main`.** The fetch fails: warn and fall back to local `main`. If neither ref resolves, select the full suite and full unit tests. Covered by Task 6's test `unresolvable base selects full`.
4. **New untracked spec in the working tree.** It selects itself. Covered by Task 5's test `changed spec selects itself`.
5. **Smoke tests inside mapped specs must not run twice.** The second Playwright call uses `--grep-invert @smoke`. Covered by Task 6's test `builds two playwright calls without duplicate smoke`.

---

## PR 1 — #69 faster unit suite (branch `claude/65-unit-split`: this worktree's branch, renamed; it also carries the spec and plan commits)

### Task 1: Split the actor-schedule sweeps

**Files:**
- Create: `src/world/actor-schedules-test-utils.ts`. Holds the helpers and constants shared by the tests: `DT`, `CAR_WHEEL_HALF_WIDTH_M`, `CAR_WHEEL_HALF_LENGTH_M`, `DETOUR_MIN_TRANSITION_M`, `DETOUR_MAX_YAW_RAD`, `stages`, `vehicles`, `spawnPose`, `parked`, `simulate`, `lessonWorld`, `boxPolygon`, plus `sandboxWorld` and `prototypeLearner` lifted out of `describe('ambient traffic')`. The name follows the existing `maps/layout-test-utils.ts` pattern, and it does not match the vitest `include`.
- Create:
  - `src/world/actor-schedules.ambient.test.ts`: the `ambient traffic` describe block minus the four sweeps.
  - `src/world/actor-schedules.sweep-wander.test.ts`: the "learner wandering the garage" test, ~20 s.
  - `src/world/actor-schedules.sweep-grid.test.ts`: the "stationary learner anywhere on a pose grid" test, ~18 s.
  - `src/world/actor-schedules.sweep-blocking.test.ts`: two tests. One is "a blocking learner never lifts…" (~9 s). The other is "a learner that parks across the garage aisle…" (~7 s).
- Modify: `src/world/actor-schedules.test.ts`. Remove the moved block (lines 329–742 today) and import the helpers from the utils module.
- Modify: `package.json`. Add `"test:unit:changed": "vitest run --changed origin/main --passWithNoTests"`.

Moved tests keep their exact `describe`/`it` titles: the outer `describe('actor schedules')` → `describe('ambient traffic')` → `it(...)`. Test names then still read `actor schedules ambient traffic <title>`.

- [ ] **Step 1: Record the baseline.** Run `npx vitest run --reporter=json --outputFile=<scratch>/before.json`. Expect `numTotalTests` 2247, 0 failed. Save the sorted list of `fullName`s.
- [ ] **Step 2: Move the code** as described above. This is a pure move; edit no test body.
- [ ] **Step 3: Verify nothing was lost.** Run `npx vitest run --reporter=json --outputFile=<scratch>/after.json`. Expect `numTotalTests` 2247, 0 failed, and the sorted `fullName` list identical to before.json.
- [ ] **Step 4: Verify the timing.** In after.json, no file's `endTime-startTime` exceeds 25 s. Record the `npx vitest run` wall time before and after for the PR body.
- [ ] **Step 5:** Run `npm run typecheck`. Expect it to pass. Run `npm run test:unit:changed`. Expect only the moved files and their importers to run.
- [ ] **Step 6: Commit** with `test(world): split slow actor-schedule sweeps across files (#69)`.
- [ ] **Step 7: Push and open a draft PR.** Title: "Reduce tests cost: faster unit suite". The body has the before/after wall times and the per-file table, and reads "Closes #69 · Part of #65".

---

## PR 2 — #70 CI tiers and caching (branch `claude/65-ci-tiers`)

### Task 2: Slowest-tests summary script

**Files:**
- Create: `tools/test-report-summary.mjs`
- Test: `src/test/test-report-summary.test.mjs`

**Interfaces:**
- Produces:
  - `export function slowestTests(report: PlaywrightJsonReport, limit = 10): { title: string; file: string; seconds: number }[]`. It walks `suites` recursively and sums the result durations per test.
  - `export function summaryMarkdown(report, limit = 10): string`. It returns a `### Slowest browser tests` heading, then a table with the columns `| s | spec | test |`, then a line `Total: <n> tests, <wall> s wall`.
  - CLI: `node tools/test-report-summary.mjs <report.json>` prints the markdown to stdout. When the file is missing, it prints `No browser report found.` and exits 0.

- [ ] **Step 1: Write the failing tests.**
  - `slowestTests orders by duration and caps at limit`: build a fixture with 12 tests in nested suites; expect 10 rows, sorted in descending order.
  - `summaryMarkdown has a header and one row per test`.
  - `CLI tolerates a missing report`: spawn the CLI with `process.execPath` on a path that does not exist; expect exit 0 and stdout containing `No browser report found.`
- [ ] **Step 2:** Run `npx vitest run src/test/test-report-summary.test.mjs`. Expect FAIL (module missing).
- [ ] **Step 3: Implement** the module and the CLI. Guard the CLI with `import.meta.url === pathToFileURL(process.argv[1]).href`.
- [ ] **Step 4:** Run the same command. Expect PASS.
- [ ] **Step 5: Commit** with `ci: add slowest browser tests summary (#70)`.

### Task 3: `full-tests.yml` workflow and label

**Files:**
- Create: `.github/workflows/full-tests.yml`

**Interfaces:**
- Consumes: `tools/test-report-summary.mjs` (Task 2).

Workflow content, decided:
- **Triggers:**
  - `schedule: - cron: '17 19 * * *'`: 19:17 UTC, which is 02:17 in Vietnam and off-peak.
  - `workflow_dispatch`
  - `pull_request: types: [labeled, opened, synchronize, reopened]`
- **`permissions`:** `contents: read`
- **`concurrency`:** `full-tests-${{ github.ref }}`, with `cancel-in-progress: true`.
- **Job `browser-full`:**
  - `if: github.event_name != 'pull_request' || contains(github.event.pull_request.labels.*.name, 'full-tests')`
  - `runs-on: ubuntu-latest`, `timeout-minutes: 75`
  - Steps:
    - checkout (`persist-credentials: false`)
    - setup-node 24.15.0 with the npm cache
    - `npm ci`
    - `npm run build`
    - the Playwright cache plus install, same as in Task 4
    - `xvfb-run --auto-servernum -- npm run test:browser -- --headed --reporter=line,json --output=test-results/browser`, with env `PLAYWRIGHT_JSON_OUTPUT_NAME: test-results/report.json`
    - `xvfb-run --auto-servernum -- npm run test:production -- --headed --output=test-results/production`, with `if: always()`
    - `node tools/test-report-summary.mjs test-results/report.json >> "$GITHUB_STEP_SUMMARY"`, with `if: always()`
    - upload-artifact `full-test-results`, retention 7 days, `if: always()`

- [ ] **Step 1:** Write the workflow.
- [ ] **Step 2:** Validate the YAML syntax with `node -e "require('node:fs').readFileSync('.github/workflows/full-tests.yml','utf8')"`. If `actionlint` is available via `npx --yes actionlint`, run that instead; skip it if it is not available.
- [ ] **Step 3:** Run `gh label create full-tests --color 5319e7 --description "Run the full browser suite on this PR"`. Expect it to be created. If the label already exists, that is fine.
- [ ] **Step 4: Commit** with `ci: nightly and label-triggered full browser suite (#70)`.

### Task 4: Path-filtered asset review and Playwright cache in `pages.yml`

**Files:**
- Modify: `.github/workflows/pages.yml`, in the `validate` job.

Decided:
- **Asset-change detection.** Add step `assets` (id `assets`) before the asset review:
  - For `pull_request`, run `git fetch --no-tags --depth=1 origin "$BASE_SHA"` with `BASE_SHA: ${{ github.event.pull_request.base.sha }}`.
  - Then `git diff --name-only "$BASE_SHA" HEAD`, grepped with `-E` for: `^(public/assets/|tools/|src/world/assets|src/render/|tests/browser/(asset-review|phase-8-assets|environment-review)\.spec\.ts|tests/browser/fixtures/|docs/asset-pipeline\.md)`.
  - Write `changed=true|false` to `$GITHUB_OUTPUT`.
  - For non-PR events, write `changed=true`.
  - Also write `changed=true` when the PR has the `full-tests` label. In that case the full-tests workflow runs the asset specs anyway, so it is harmless to keep this simple and run the review here as well.
- **The asset-review step** gets `if: steps.assets.outputs.changed == 'true'`.
- **Playwright cache.** Replace `npx playwright install --with-deps chromium` with:
  - `actions/cache` (pinned) on `~/.cache/ms-playwright`, key `playwright-${{ runner.os }}-${{ hashFiles('package-lock.json') }}`, id `pw-cache`
  - `npx playwright install --with-deps chromium` with `if: steps.pw-cache.outputs.cache-hit != 'true'`
  - `npx playwright install-deps chromium` with `if: steps.pw-cache.outputs.cache-hit == 'true'`

  Apply the same block in `full-tests.yml`.

- [ ] **Step 1:** Make the edits.
- [ ] **Step 2:** Check the filter regex locally against the real file lists.
  - `printf 'public/assets/vehicles/sedan.glb\nsrc/render/preview.ts\ndocs/README.md\nsrc/ui/ui.ts\n' | grep -E '<regex>'` must print exactly the first two lines.
- [ ] **Step 3: Commit** with `ci: run asset review only on asset changes; cache Playwright browsers (#70)`.
- [ ] **Step 4:** Push and open a draft PR. Check the PR run:
  - the asset review is skipped (this PR touches no asset paths)
  - the cache saves on the first run
- [ ] **Step 5:** Add the `full-tests` label to the PR and confirm that `full-tests.yml` starts and passes.
- [ ] **Step 6:** Write the PR body:
  - the before/after `validate` durations
  - a link to the full-tests run, with its slowest-tests summary
  - "Closes #70 · Part of #65"

---

## PR 3 — #71 affected selection and deterministic waits (branch `claude/65-affected-tests`)

### Task 5: Selection logic, map and guard tests

**Files:**
- Create: `tools/affected-tests.mjs` (pure logic in this task; the CLI comes in Task 6)
- Create: `tests/browser/affected-map.json`
- Test: `src/test/affected-tests.test.mjs`

**Interfaces:**
- Produces:
  - `export function normalizePaths(raw: string[]): string[]`. Trims, drops empties, turns `\` into `/`, strips `\r`, dedupes.
  - `export function selectTests({ changed, existing, map }): Selection`
    - `changed: string[]` are the normalized repo-relative paths.
    - `existing: (path) => boolean` reports file existence.
    - `map: AffectedMap` is the parsed JSON.
    - `Selection = { unit: 'none' | 'changed' | 'full'; browser: { mode: 'smoke' } | { mode: 'full'; reasons: string[] } | { mode: 'selected'; specs: string[]; reasons: Record<string, string[]> } }`
  - `AffectedMap` JSON shape: `{ "ignore": string[], "entries": [{ "paths": string[], "specs": string[] }] }`. Spec names are file names in `tests/browser`, such as `maps.spec.ts`.

Rules for `selectTests`:
1. If a path matches `map.ignore`, it contributes nothing.
2. If a path is a `tests/browser/*.spec.ts` file, it selects itself if it still exists. A deleted spec contributes nothing.
3. If a path matches one or more `entries[].paths`, it adds those entries' specs, with the path as the reason.
4. Any other path triggers `browser.mode = 'full'` and is recorded in `reasons`.
5. Unit side:
   - `full` if any changed path is neither under `src/` nor ignored
   - else `changed` if any path is under `src/`
   - else `none`
6. When no specs are selected and nothing triggered full, `browser.mode = 'smoke'`.
7. Match with `path.posix.matchesGlob`.

The map's `ignore` list: `["docs/**", "*.md", ".github/**", "LICENSE"]`. Start `entries` from the spec's initial map: `src/lessons/**`, `src/world/**`, `src/render/**`, `src/vehicle/**`, `src/input/**` + `src/haptics/**`, `src/ui/**` + `src/views/**`, `src/storage/**`, `src/audio/**` + `src/sensors/**`, `src/benchmark/**`, `public/assets/**` + `tools/**`. Then refine it by reading each spec's subject.
- `tests/browser/fixtures/**` stays unmapped, so it triggers full.
- `tests/ui-journey.ts` and `tests/browser/lesson-driver.ts` stay unmapped, so they trigger full.
- `src/test/**` maps to no spec: add it as an entry with `specs: []`. It is unit-only and is covered by the unit rule.
- `tools/affected-tests.mjs`, `tools/test-report-summary.mjs` and `tests/browser/affected-map.json` get an entry with `specs: []`, so editing the selector does not force the full browser run. The guard test covers them.

- [ ] **Step 1: Write the failing tests** in `src/test/affected-tests.test.mjs`. Use a small inline map where the test needs one; otherwise use the real map.
  - `docs-only change selects smoke and no unit tests`: `['docs/x.md','README.md']` → `{ unit:'none', browser:{mode:'smoke'} }`.
  - `src/world change selects mapped specs and changed units`: with the real map, `['src/world/actors.ts']` → `unit:'changed'`, and the specs include `maps.spec.ts` and `npc-headlights.spec.ts`.
  - `shared src file selects full`: `['src/app.ts']` → `browser.mode:'full'`, and `reasons` contains `src/app.ts`.
  - `root html and configs select full`: for each of `index.html`, `vite.config.ts`, `playwright.config.ts`, `package.json` → `browser.mode` is `'full'` and `unit` is `'full'`.
  - `test helper selects full`: `['tests/ui-journey.ts']` → `browser.mode` is `'full'`.
  - `changed spec selects itself`: `['tests/browser/weather.spec.ts']` with `existing → true` → `specs` equals `['weather.spec.ts']`.
  - `deleted spec is not selected`: same path with `existing → false` → `browser.mode` is `'smoke'`.
  - `deleted unmapped src file selects full`: `['src/old-module.ts']` with `existing → false` → `'full'`.
  - `public/assets change runs full unit tests`: `['public/assets/x.glb']` → `unit:'full'`, with the asset specs selected.
  - `normalizes CRLF and backslashes`: `normalizePaths(['src\\world\\a.ts\r', '', 'src/world/a.ts'])` → `['src/world/a.ts']`.
  - Guard tests against the real map and `fs.globSync`:
    - `every browser spec is reachable from the map`: every spec under `tests/browser/*.spec.ts` appears in some `entries[].specs`.
    - `every map glob matches an existing file`
    - `every mapped spec file exists`
- [ ] **Step 2:** Run `npx vitest run src/test/affected-tests.test.mjs`. Expect FAIL (module missing).
- [ ] **Step 3:** Implement `normalizePaths` and `selectTests`, and write `affected-map.json`.
- [ ] **Step 4:** Run the same command. Expect PASS.
- [ ] **Step 5: Commit** with `test: affected-spec selection logic and map (#71)`.

### Task 6: CLI and `npm run test:affected`

**Files:**
- Modify: `tools/affected-tests.mjs` (add the CLI)
- Modify: `package.json` (add `"test:affected": "node tools/affected-tests.mjs"`)
- Test: `src/test/affected-tests.test.mjs` (extend it)

**Interfaces:**
- Consumes: `selectTests` and `normalizePaths` (Task 5).
- Produces:
  - `export function resolveBase(git: (args: string[]) => { status: number; stdout: string }, requested?: string): string | null`.
    - It runs `git fetch --no-tags origin main` and warns on failure.
    - It returns the first ref that `git rev-parse --verify --quiet <ref>` resolves: `requested`, then `origin/main`, then `main`. If none resolves, it returns `null`.
  - `export function changedFiles(git, base: string): string[]`. It combines:
    - `git diff --name-only <base>...HEAD`
    - `git diff --name-only HEAD`
    - `git ls-files --others --exclude-standard`

    The result is passed through `normalizePaths`.
  - `export function commands(selection: Selection, base: string): { label: string; args: string[] }[]`. Commands run with `process.execPath`:
    - The unit command:
      - `node_modules/vitest/vitest.mjs run --changed <base> --passWithNoTests` when `unit` is `'changed'`
      - `node_modules/vitest/vitest.mjs run` when `unit` is `'full'`
      - no unit command when `unit` is `'none'`
    - The browser commands, using `node_modules/@playwright/test/cli.js test`:
      - `'smoke'` → one call, `--grep @smoke`
      - `'selected'` → two calls: `--grep @smoke`, then `<specs…> --grep-invert @smoke`
      - `'full'` → one call with no filter
  - CLI flags: `--base <ref>` and `--dry-run`. It prints the selection, with a reason per spec and the commands. With `--dry-run` it stops there. Otherwise it runs the commands in order with `spawnSync` (`stdio: 'inherit'`), stops at the first non-zero exit and exits with that code.
  - When `resolveBase` returns `null`, select full for both unit and browser, and print why.

- [ ] **Step 1: Write the failing tests.**
  - `builds two playwright calls without duplicate smoke`: `commands({unit:'none', browser:{mode:'selected', specs:['maps.spec.ts'], reasons:{}}}, 'origin/main')`.
    - Expect exactly two Playwright arg lists.
    - The second contains `maps.spec.ts` and `--grep-invert`, `@smoke`.
  - `full selection runs one unfiltered playwright call and full vitest`
  - `unresolvable base selects full`: a fake `git` that returns status 1 for everything → `resolveBase` returns `null`.
  - `fetch failure falls back to local main`: a fake `git` where `fetch` fails and only `main` verifies → `'main'`.
  - `changedFiles merges committed, staged and untracked`: a fake `git` returning overlapping lists with CRLF → a deduped, normalized list.
  - `--dry-run prints the selection and runs nothing`: spawn the CLI with `--dry-run` in the repo. Expect exit 0 and stdout containing `@smoke`.
- [ ] **Step 2:** Run `npx vitest run src/test/affected-tests.test.mjs`. Expect the new tests to FAIL.
- [ ] **Step 3:** Implement. Use the same `import.meta.url` CLI guard as Task 2.
- [ ] **Step 4:** Run the same command. Expect PASS.
- [ ] **Step 5:** Run `npm run test:affected -- --dry-run` on this branch. Because `package.json` and `tools/**` changed, expect full unit tests and the browser selection that matches the map. Paste the output into the PR body later.
- [ ] **Step 6: Commit** with `feat(tools): npm run test:affected (#71)`.

### Task 7: Frame and simulation-time fields on the dev test hook

**Files:**
- Modify: `src/render/preview.ts`.
  - Add `let renderedFrames = 0`, incremented once per rendered frame in the frame callback.
  - Add `frames: renderedFrames` and `simulationS: simulationTime` to the `__parkCoreRenderStats` return value. The hook stays inside `if (import.meta.env.DEV)`, with the same cleanup.
- Modify: `src/render/preview.test.ts`
- Create: `tests/browser/frames.ts` (browser helpers)

**Interfaces:**
- Produces:
  - `__parkCoreRenderStats(): { programs: number; npcBeams: number; frames: number; simulationS: number }`
  - In `tests/browser/frames.ts`:
    - `export async function waitForFrames(page: Page, count: number): Promise<void>` reads `frames`, then uses `expect.poll` until it is ≥ start + count.
    - `export async function waitForSimulation(page: Page, seconds: number): Promise<void>` does the same with `simulationS`.
    - Both throw `__parkCoreRenderStats missing: browser tests need a dev build` when the hook is absent.
    - Move `renderStats` from `npc-headlights.spec.ts` into this file and export it.

- [ ] **Step 1: Write the failing test** in the `preview lifecycle` describe of `src/render/preview.test.ts`:
  - `dev stats hook counts rendered frames and simulated seconds`
  - Start a preview with `fixture()` and drive two frames via `f.frame(t)`, 500 ms apart.
  - Expect `window.__parkCoreRenderStats().frames` to be ≥ 2 and `simulationS` to be > 0.
  - After `p.dispose()`, expect the hook to be `undefined`.
- [ ] **Step 2:** Run `npx vitest run src/render/preview.test.ts -t "dev stats hook"`. Expect FAIL (`frames` undefined).
- [ ] **Step 3:** Implement the counter and the fields, then write `tests/browser/frames.ts`.
- [ ] **Step 4:** Run the same command. Expect PASS. Then run `npm run typecheck`. Expect it to pass.
- [ ] **Step 5:** Check that the hook does not reach the production build. Run `npm run build`, then `grep -c "__parkCoreRenderStats" dist/assets/*.js`. Expect 0.
- [ ] **Step 6: Commit** with `test(render): frame and simulation-time fields on the dev stats hook (#71)`.

### Task 8: Replace the fixed sleeps

**Files:**
- Modify: `tests/browser/driving.spec.ts`
- Modify: `tests/browser/npc-headlights.spec.ts`

**Interfaces:**
- Consumes: `waitForFrames`, `waitForSimulation` and `renderStats` (Task 7).

Each line number below is from today's file.
- `driving.spec.ts:294,296`, `:370,372` and `:363`: gamepad button press and release during a drive. Replace with `waitForFrames(page, 3)`. Gamepads are polled once per frame.
- `driving.spec.ts:338,340` (calibration `hold`, before a drive, so there is no hook):
  - Replace the pre-apply wait with nothing.
  - Replace the hold with `expect.poll` until `[data-calibration-step]` changes from its value before `apply()`.
  - If a step does not change the attribute, keep `waitForTimeout(250)` and add a one-line `// No observable signal: …` comment. This is the spec's allowed exception.
- `driving.spec.ts:382`, LT held plus D-pad right for 500 ms to yaw the mirror: replace with `waitForFrames(page, 30)`.
- `driving.spec.ts:760,772`, settling before a canvas screenshot: replace with `waitForFrames(page, 5)`.
- `driving.spec.ts:766`, ArrowLeft held for 1 s: replace with `waitForFrames(page, 60)`. The existing `expect.poll(... yawDeg).toBeLessThan(-4)` remains the real assertion.
- `driving.spec.ts:855,857` (`centerLook`): replace with `waitForFrames(page, 5)` after each `lookByMouse`.
- `driving.spec.ts:929,937`: replace with `waitForFrames(page, 10)`.
- `npc-headlights.spec.ts:35`: replace with `waitForSimulation(page, 1)`. The first NPC is due at 2 s, so beams must still be 0.
- `npc-headlights.spec.ts:45,48`: replace with `waitForFrames(page, 30)`.

- [ ] **Step 1:** Make the replacements. Then run `grep -rn "waitForTimeout" tests/browser`. Expect only commented exceptions, if any.
- [ ] **Step 2:** Run `npx playwright test driving.spec.ts npc-headlights.spec.ts --trace off --repeat-each 3`. Expect all to pass, 3 times each.
- [ ] **Step 3: Commit** with `test(browser): wait on frames and simulation time instead of fixed sleeps (#71)`.

### Task 9: Guidance, full verification and PR

**Files:**
- Modify: `AGENTS.md`. Add a `# Tests` section with these points:
  - Before a PR, run `npm run test:affected`. Use `--dry-run` to preview it.
  - Do not run the full `npm run test:browser` by default.
  - Add the `full-tests` label to the PR when the change is broad or the script fell back to the full suite and you skipped running it.
  - Nightly CI runs everything on main.
  - When a new browser spec is added, add it to `tests/browser/affected-map.json`. The unit test fails until you do.
- Modify the memory file `C:\Users\Harry\.claude\projects\C--SOURCE-park-core\memory\issue-44-map-immersion.md`. Replace the line "run the full `npm run test:browser` locally before PRs" with a pointer to `test:affected` and the nightly/`full-tests` label. Add a `MEMORY.md` entry for #65 when it closes.

- [ ] **Step 1:** Edit `AGENTS.md`.
- [ ] **Step 2: Full verification** (once, for this PR):
  - `npm test`: expect PASS, with count ≥ 2,247 plus the new tests.
  - `npm run typecheck`: expect PASS.
  - `npm run build`: expect PASS.
  - `npx playwright test --trace off`: expect all 106 to pass, with 1 skipped.
  - Record the wall time and compare it with the 797 s baseline.
- [ ] **Step 3: Commit** with `docs: run test:affected before PRs (#71)`.
- [ ] **Step 4:** Push, open a draft PR and add the `full-tests` label, since this PR touches shared test helpers.
  - Body: "Closes #71 · Part of #65", the `--dry-run` output, and the wall-time comparison.
- [ ] **Step 5:** Update the memory file.
