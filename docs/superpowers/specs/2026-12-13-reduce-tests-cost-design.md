# Reduce tests cost (#65) — design

## Intent

Keep test cost flat as park-core grows. Most of the cost today is the
pre-PR loop of each Claude session: the full local browser suite takes about
13 minutes (`workers: 1`), `npm test` takes about 80 s, and CI takes about
6 minutes per run (it runs on the PR and again on main). The goal is a fast
default loop that runs only what a change can break, with the full browser
suite moved to a nightly run and an on-demand PR label.

Measured on 2026-12-13 (main at 0e7fbe3):

| Suite | Cost | Dominated by |
|---|---|---|
| Vitest, 2,247 tests | ~80 s CI wall | `src/world/actor-schedules.test.ts`, 64 s, of which four ambient-traffic sweeps take 54 s (20.4, 17.9, 9.1, 6.8 s) |
| Playwright full, 106 tests | ~797 s local wall | `lesson-completion.spec.ts`, 437 s (sedan and CUV journeys, ~213 s each); `driving.spec.ts`, 180 s (graphics benchmark test, 72 s) |
| CI `validate` | ~6 min | asset-review step 135 s on every PR; `playwright install` 32 s, not cached; smoke 64 s; `npm test` 80 s |

## Goals

- `npm test` wall time well under the current 80 s, with no unit coverage dropped.
- A single local command, `npm run test:affected`, that runs the unit tests and
  browser specs a branch's changes can affect, plus `@smoke` specs. It falls back
  to the full suite when it cannot tell.
- A full browser suite (every spec in `tests/browser`) that runs nightly on main
  and on any PR carrying the `full-tests` label.
- Cheaper PR CI: asset review only when asset-related files change; Playwright
  browsers cached.
- No fixed sleeps (`waitForTimeout`) left in browser specs.

## Non-goals

- Sharding CI across runners. Option (b) was rejected in favor of nightly runs.
- Shortening or removing the lesson-completion journeys. They move to the nightly
  run and are not rewritten.
- Changing `workers: 1` or `fullyParallel: false`. Parallel browser workers on
  SwiftShader and real GPUs are a separate risk. Park it as a follow-up.
- Production tests (`tests/production`) keep running on every PR (10 s).

## Anti-goals (this would be a failure even if it technically works)

- `test:affected` runs **nothing** for a change that can break a spec. An unknown
  path must fall back to the full browser suite, never to "smoke only".
- The asset candidate review gates (docs/asset-pipeline.md) get weaker. Asset
  specs must still run on every PR that touches asset inputs or outputs.
- A unit test is quietly deleted or loses cases while being moved.
- A nightly failure goes unnoticed. It must surface as a failed workflow run on
  main, which GitHub emails to the repo owner by default.

## Approaches considered (for local browser spec selection)

1. **Affected-spec script with an in-repo map (picked).** A node script diffs the
   branch against main and maps changed paths to specs through a small manifest.
   It falls back to everything when a path is unmapped or shared. Cost: the map
   needs upkeep. A unit test guards it.
2. **Tags and judgment.** Sessions pick specs by hand from AGENTS.md guidance.
   Nothing to build, but misses only show up nightly, after merge.
3. **Playwright `--only-changed`.** Built in, but it follows imports only. Specs
   drive the app through the page and rarely import `src`, so most app changes
   select nothing. Rejected.

Where the full suite runs: the user picked **nightly + `full-tests` label**,
over sharding every PR (b) and keeping it local-only (c).

## Design

### Sub-issue A — CI tiers and caching (`.github/workflows/pages.yml`, new workflow)

- New workflow `full-tests.yml`. Triggers:
  - `schedule` (nightly, a fixed off-peak minute)
  - `workflow_dispatch`
  - `pull_request` of types `labeled`, `synchronize`, `opened` and `reopened`.
    A job-level `if` checks that the PR has the `full-tests` label.

  It runs `npm ci`, `build`, a cached Playwright install, then the whole browser
  suite under `xvfb-run ... --headed` and the production suite. It uploads
  `test-results` as an artifact and emits a JSON report (see D). Timeout around
  60 min.
- Create the `full-tests` repo label.
- `pages.yml validate`:
  - Keep `npm test`, `assets:check`, typecheck, build, the WebGL probe, `@smoke`
    and production.
  - Gate the asset-review step (`phase-8-assets.spec.ts asset-review.spec.ts`) on
    changes to asset paths. Use a `git diff --name-only` step against the PR base,
    with no third-party action. The trigger paths are `public/assets/**`,
    `tools/**`, `src/world/assets*`, `src/render/**`, `tests/browser/asset-review.spec.ts`,
    `tests/browser/phase-8-assets.spec.ts` and `tests/browser/fixtures/**`.
    Final list: builder's call, confirmed against the asset pipeline doc.
  - On push to main, the asset review always runs, so main is never deployed
    without it.
- Cache `~/.cache/ms-playwright` keyed on the `@playwright/test` version from
  `package-lock.json`. On a cache hit, still run `npx playwright install-deps chromium`
  for the system libraries.

### Sub-issue B — faster unit suite

- Move the four slowest ambient-traffic sweeps, and any other test over about
  1.5 s in `actor-schedules.test.ts`, into a new file. For example,
  `src/world/actor-schedules.sweeps.test.ts`. Put shared helpers (`simulate`,
  `parked`, `spawnPose`, constants) in a non-test module next to it, so both files
  import them. If one sweep alone still dominates, split it across two files by
  vehicle profile. Vitest runs files in parallel, so wall time follows the longest
  file.
- Proof of no loss: the total test count reported by `vitest run` stays at 2,247
  (or rises), and the test names in the moved file match the originals.
- Add `npm run test:unit:changed` → `vitest run --changed origin/main` for a quick
  unit-only loop. The affected script (C) adds its own fallback rules on top.

### Sub-issue C — local affected selection and deterministic waits

- `tools/affected-tests.mjs` plus `npm run test:affected`:
  1. Collect changed files: `git diff --name-only <base>...HEAD` plus uncommitted
     and untracked files. `<base>` defaults to `origin/main` (builder's call:
     worktrees often hold a stale local `main`). The script runs `git fetch origin
     main` first and warns but carries on if offline. `--base` overrides it. The
     same base goes to vitest, so both halves agree.
  2. Unit side, deny-by-default like the browser side (builder's call):
     - Run `vitest run --changed <base>` when every changed path is under `src/`
       or is docs.
     - Otherwise run the full `vitest run`. That includes `public/**`, `tools/**`,
       `package*.json`, `vite.config.ts` and `tsconfig.json`. Some unit tests read
       `public/assets` and `tools` at runtime, and `--changed` cannot see those
       reads.
  3. Map paths to browser specs through `tests/browser/affected-map.json`. Each
     entry pairs path globs with a list of specs. Rules (builder's call):
     - **Deny by default.** Only `docs/**`, root `*.md`, `.github/**` and `LICENSE`
       map to nothing.
     - Any other path the map does not match triggers the **full** browser suite.
       That covers `index.html`, `benchmark.html`, `vite.config.ts`,
       `tsconfig.json`, `playwright*.config.ts`, `package*.json`,
       `tests/ui-journey.ts`, `tests/browser/lesson-driver.ts`,
       `tests/browser/fixtures/**` and the shared `src` files listed below.
  4. Always run the **tests tagged `@smoke`**, not whole files, matching CI.
  5. Print the chosen specs and the reason for each, then run Playwright twice
     (builder's call: `--grep` filters every file in one invocation, so the two
     sets cannot be merged):
     - `playwright test --grep @smoke`
     - `playwright test <mapped specs> --grep-invert @smoke`, skipped when no spec
       is mapped

     A full-suite fallback is a single `playwright test`.
  - `--dry-run` prints the selection without running anything.
- The map is guarded by a unit test, `tools/affected-tests.test.mjs`, or under
  `src/test` to fit vitest `include`. The test checks that:
  - every spec in `tests/browser` appears in at least one entry
  - every glob matches at least one existing file
  - unmapped paths outside the docs/.github allow-list (src, root html, configs) fall back to the full suite
  - docs-only changes select only the `@smoke` tests and run vitest `--changed` (which selects nothing)
- Initial map (builder refines it by reading each spec):
  - `src/lessons/**`: lesson-completion, lesson-driver-timing, phase-6, phase-7
  - `src/world/**`: maps, weather, npc-headlights, phase-8-assets, phase-5
  - `src/render/**`: maps, npc-headlights, phase-8-assets, phase-5, shell, driving
  - `src/vehicle/**`: driving, lesson-completion, phase-8-assets
  - `src/input/**` and `src/haptics/**`: driving, phase-7, lesson-completion
  - `src/ui/**` and `src/views/**`: phase-7, shell, phase-6
  - `src/storage/**`: phase-6, phase-7
  - `src/audio/**` and `src/sensors/**`: driving
  - `src/benchmark/**`: driving
  - `public/assets/**` and `tools/**`: asset-review, phase-8-assets, environment-review, phase-5

  `src/app*.ts`, `src/main.ts`, `src/contracts.ts`, `src/messages.ts`,
  `src/style.css` and `src/runtime-types.ts` are shared and trigger the full
  suite.
- Replace every `waitForTimeout` in `tests/browser` (18 calls, in
  `driving.spec.ts` and `npc-headlights.spec.ts`) with waits on an observable
  condition, using `expect.poll` or a DOM state.
- Waits that exist to let simulation time pass or frames settle need a counter to
  wait on. Today tests can only see `window.__parkCoreRenderStats` in
  `src/render/preview.ts`, which returns `{programs, npcBeams}`.
  - Builder's call: extend that same dev-only hook with a rendered-frame count and
    the drive's simulation seconds, under the existing gating and cleanup. The
    hook already exists and is removed on cleanup, so this adds no new mechanism.
  - Then wait on that counter. Examples: "NPC beam absent until sim 1 s",
    "ArrowLeft held for 1 sim-second", "N frames rendered before a canvas
    comparison".
  - A unit test covers the new fields.
- If a wait has no honest condition even then, it stays and gets a one-line
  comment saying why. That is the only allowed exception.
- Update `AGENTS.md`. Before a PR, run `npm run test:affected`. Add the
  `full-tests` label when the change is broad or the script fell back to the full
  suite and you skipped it. Do not run the full suite by default.
- Update the memory note that tells sessions to run the full `npm run test:browser`
  before PRs.

### D — duration tracking (folded into A)

The nightly workflow writes the Playwright JSON report to
`test-results/report.json` and adds a short slowest-10 table to the job summary
(`$GITHUB_STEP_SUMMARY`). Spotting slow specs then takes no extra tooling.

## Order and delivery

GitHub sub-issues under #65, delivered in three PRs in this order:

1. **B**, unit split: smallest change, immediate gain.
2. **A**, CI tiers: the nightly run becomes the safety net before local selection
   narrows.
3. **C**, the affected script, deterministic waits and AGENTS.md.

Each PR body says "Closes #<sub> · Part of #65". The user reviews and says when to
merge.

## Constraints

- Windows locally (PowerShell plus Git Bash), so the script must be node-only with
  no shell-isms. CI runs on ubuntu.
- Node `^22.22.2 || ^24.15.0 || >=26`. Prefer node built-ins for globbing
  (`path.matchesGlob` / `fs.glob` where available, otherwise a tiny internal
  matcher). Add no new dependencies unless a built-in is unavailable on 22.22.
- Pinned action SHAs as in `pages.yml`.
- AGENTS.md: do not infer performance or training readiness from software tests.
  Unchanged by this work.

## Left to the builder

- Exact map entries after reading each spec.
- The exact asset-path filter list, checked against docs/asset-pipeline.md.
- The nightly cron minute.
- Which sweeps move, as long as no file exceeds about 20 s.
- The condition each `waitForTimeout` becomes.
