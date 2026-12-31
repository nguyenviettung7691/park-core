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
full suite. A change to types or comments only starts no browser spec, and a changed text in
`src/messages.ts` starts the specs of the screens that show it.
- Do not run the full `npm run test:browser` by default. CI runs everything nightly on main.
- On GitHub the "Affected tests" workflow runs the same choice of browser specs and sweeps for each PR. A PR may be
  merged after only these: its checks are green, `affected-tests` among them (the owner's decision, #225). All tests
  run every night on main and before each release.
- `npm test` runs on every PR and has a budget of 120 s in CI; past it, CI warns and names the slowest files. Wide
  sweeps go in a `*.sweep.test.ts` file and take their cases from `src/world/sweep-test-utils.ts`: a few fixed ones in
  `npm test`, all of them in `npm run test:nightly` and the full-tests workflow. `npm run test:affected` and the
  "Affected tests" workflow run all cases of the sweeps that the change can affect.
- The `full-tests` label is optional. Add it when a change could break something that no chosen spec looks at. Every
  test then runs in the full-tests workflow instead, and `affected-tests` is green without running any: merge only
  when the full tests are green too.
- When the nightly run finds a fault that a PR let through, fix it, and make the map start the spec that found it for
  the file that caused it.
- Keep `tests/browser/affected-map.json` true when you add a browser spec or a file in `src/`. Name single files or
  small groups, never a whole folder. `src/test/affected-evidence.test.mjs` reads what each spec opens and looks for
  on the screen, and fails until the map starts that spec for those files.
- One spec file for one feature. A change to a menu panel, the driving panels or the settings may start at most a third
  of the spec files, so split a file that covers several features. No spec name may end another.
- Styles of a screen go in its own file in `src/ui/styles/`. `src/style.css` lists them, and its order decides which
  rule wins.
- Browser specs wait on the app, not the clock. Use the helpers in `tests/browser/frames.ts`.
  Use `page.waitForTimeout` only when nothing observable exists, with a comment saying why.
- The full-tests workflow runs all unit tests in one job, and the browser suite in seven jobs beside it: one lesson
  journey per vehicle, the driving and settings specs, the maps, the models, the cameras, and every other spec, new
  ones included. A unit test fails when a browser test would run in no job or in two. No browser job should take more
  than about 20 minutes on an ordinary runner; one that passes that, or 35 on a slow runner, needs splitting again: it
  is stopped at 45. Lesson journeys save the "performance" graphics preset (`useLightGraphics`) because they test
  lesson logic and software GL is slow. Wait on simulated time (`untilSimulated`, `untilText` in `drive-keys.ts`),
  never a wall-clock `timeout:`, for anything the drive produces. When a key must change at an exact moment of a
  drive, let the page press it (`brakeAtCue` in steering-cues.spec): a slow runner answers seconds late.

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
