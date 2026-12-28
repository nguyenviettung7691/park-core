# Asset tasks

For vehicle references, generated GLBs, cockpit or mirror changes, read
[the asset workflow](docs/asset-pipeline.md) before editing. It defines reference
intake, dependency checks, candidate generation and visual approval.

Use the existing TypeScript/Three.js/Cannon-es architecture. Keep changes scoped,
preserve unrelated work, and do not infer performance or training readiness from
software tests.

# Tests

Before a PR, run `npm run test:affected` (`-- --dry-run` previews it). It diffs the branch
against `origin/main`. Then it runs the affected unit tests, the `@smoke` browser tests and the
browser specs mapped in `tests/browser/affected-map.json`. Any path the map does not know runs the
full suite.
- Do not run the full `npm run test:browser` by default. CI runs everything nightly on main.
- `npm test` runs on every PR and has a budget of 120 s in CI; past it, CI warns and names the slowest files. Wide
  sweeps go in a `*.sweep.test.ts` file and take their cases from `src/world/sweep-test-utils.ts`: a few fixed ones in
  `npm test`, all of them in `npm run test:nightly` and the full-tests workflow. `npm run test:affected` also runs all
  of them, so run it when you change traffic or maps: a PR without the `full-tests` label does not.
- Add the `full-tests` label to a PR when the change is broad, or when the script fell back to the
  full suite and you did not run it. The label runs every browser spec on that PR.
- When you add a browser spec, add it to `tests/browser/affected-map.json`. A unit test fails
  until you do.
- Browser specs wait on the app, not the clock. Use the helpers in `tests/browser/frames.ts`.
  Use `page.waitForTimeout` only when nothing observable exists, with a comment saying why.
- The full-tests workflow runs all unit tests in one job, and the browser suite in six jobs beside it: one lesson
  journey per vehicle, `driving.spec.ts`, the map and first-draw specs, the camera, car shadow and graphics offer
  specs, and every other spec, new ones included. A unit test fails when a browser test would run in no job or
  in two. No browser job should take more than about 20 minutes on an ordinary runner; one that passes that, or
  35 on a slow runner, needs splitting again: it is stopped at 45. Lesson journeys save the "performance" graphics
  preset (`useLightGraphics`) because they test lesson logic and software GL is slow. Wait on simulated time
  (`untilSimulated`, `untilText` in driving.spec), never a wall-clock `timeout:`, for anything the drive produces.

# Keep the cursor free

The developer works on this computer while tests run. A drive takes pointer lock. Installed Chrome, even in headless
mode, then moves the real mouse cursor and confines it. Playwright's headless shell also confines it, on every screenshot
or resize during a drive.
- Run browser tests and picture builds with the repo's configs as they are: no `--headed`, no `channel`. A guard
  (`tools/quiet-browser.ts`) stops a run that breaks this. Outside CI the configs also give pages a stand-in for pointer
  lock (`tools/stand-in-lock.ts`); CI tests the real one. If the browser is missing, ask to run
  `npx playwright install chromium --only-shell`; do not fall back to installed Chrome.
- In a one-off script, use `chromium.launch()` with no `channel`, and start the development server with
  `PARK_CORE_STAND_IN_LOCK=1` in its environment. Without that server, call `page.addInitScript(installStandInLock)`.
  On Windows add `args: ['--use-angle=d3d11']` to draw on the GPU.
- Do not start a drive in a visible browser (the desktop app's browser pane, Claude in Chrome, the Playwright plugin)
  or use computer use for this app, unless the developer asks for it. Reading a page there is fine.
- `PARK_CORE_REAL_CURSOR=1` turns the guard and the stand-in off. Only the developer decides to use it.

# User guide

The PR that changes what a learner sees or does also updates the user guide in `docs/guide`.
[docs/guide/README.md](docs/guide/README.md) says how: tokens, pictures, and what the check does not notice.
- Update the text in `docs/guide/vi` and `docs/guide/en`, and add a row at the top of `docs/guide/changelog.json`.
- Run `npm run guide:build` and commit the result.
- `npm run guide:check` fails a PR whose guide is stale or misses a lesson, map or control. A PR that changes
  nothing the guide depends on only gets warnings. The check cannot judge wording, so read the affected topic
  yourself.
- If pictures or PDFs conflict, merge main and run the build again; never merge them by hand.
