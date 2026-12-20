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
- Add the `full-tests` label to a PR when the change is broad, or when the script fell back to the
  full suite and you did not run it. The label runs every browser spec on that PR.
- When you add a browser spec, add it to `tests/browser/affected-map.json`. A unit test fails
  until you do.
- Browser specs wait on the app, not the clock. Use the helpers in `tests/browser/frames.ts`.
  Use `page.waitForTimeout` only when nothing observable exists, with a comment saying why.
- The full-tests workflow runs four jobs side by side: one lesson journey per vehicle, `driving.spec.ts`, and every other
  spec. Lesson journeys save the "performance" graphics preset (`useLightGraphics`) because they test lesson logic and
  software GL is slow. Wait on simulated time (`untilSimulated`, `untilText` in driving.spec), never a wall-clock
  `timeout:`, for anything the drive produces.
