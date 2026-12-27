# Development

How to set up, test, measure and release Park-Core. For the code structure, see
[architecture](architecture.md). For 3D models, see the [asset pipeline](asset-pipeline.md).

## Set up

You need Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`.

```powershell
npm ci
```

```powershell
npm run dev
```

Browser tests need Playwright's headless shell once:

```powershell
npx playwright install chromium --only-shell
```

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Starts the local development server |
| `npm run build` | Type check and production build into `dist` |
| `npm run preview` | Serves the last build locally |
| `npm run typecheck` | Type check only |
| `npm test` | All unit, DOM, physics and asset tests, the wide sweeps with a few cases each |
| `npm run test:nightly` | The wide sweeps (traffic, curbs) with all their cases |
| `npm run test:unit:changed` | Unit tests affected since `origin/main` |
| `npm run test:affected` | The unit and browser tests affected by the branch; add `-- --dry-run` to preview |
| `npm run test:browser` | The whole browser suite, which is slow |
| `npm run test:production` | Checks the last build as it would be served |
| `npm run assets:generate` | Rebuilds the 3D models from their sources |
| `npm run assets:check` | Fails if a published model is stale or over its limits |
| `npm run assets:review` | Takes comparison pictures of a candidate model |
| `npm run menu:pictures` | Retakes the main menu's pictures of the cars and maps |
| `npm run guide:build` | Retakes outdated user guide pictures and prints its PDFs |
| `npm run guide:check` | Fails if the user guide is outdated or misses a lesson, map or control |
| `npm run icons:generate` | Redraws the app icons |

After changing `public/park-core-mark.svg`, run `npm run icons:generate` and commit the PNGs in
`public/icons/`. Add `-- --channel chrome` to use an installed Chrome.

## Tests

| When | What runs |
|---|---|
| Before a pull request | `npm run test:affected` |
| Every pull request and `main` | Unit tests, model check, type check, build, `@smoke` browser tests, production checks, user guide check. Model review runs on `main`, and on pull requests that change 3D files or their code |
| Every night, on request, or with the `full-tests` label | The whole browser suite, and all unit tests, the wide sweeps with all their cases |

`npm test` has a budget of 120 seconds in CI. Past it, CI shows a warning with the slowest files. It does
not fail, because the same tests take twice as long on a slow CI runner as on a fast one. To stay
within it, a test that tries many places or times goes in a file named `*.sweep.test.ts`. Such a file
runs a few fixed cases in `npm test` and every case in `npm run test:nightly`
(`src/world/sweep-test-utils.ts`). A few run only at night, where a neighbouring file keeps a case for
every pull request; `npm test` lists those as skipped. `npm run test:affected` runs both when a branch changes code they check.

The rules for writing and labelling tests are in [AGENTS.md](../AGENTS.md). Browser tests
cover Chromium only.

On your computer the browser tests leave your mouse alone. Their pages get a stand-in for pointer
lock, which CI tests for real, and the Playwright configs refuse installed Chrome and `--headed`.
To watch a test with the real lock, install the full browser (`npx playwright install chromium`), set
`PARK_CORE_REAL_CURSOR=1` and add `-- --headed`.

## User guide

A pull request that changes what a learner sees or does also updates the guide in `docs/guide`.
Its check fails only a pull request that changes something the guide depends on; otherwise it
warns. [Changing the user guide](guide/README.md) explains how.

## Performance benchmark

The target is 2560x1440 at 60 Hz: p95 frame interval <=17.5 ms, mean >=57 FPS and no lost
simulation time. The reference computer met it on 27 December 2026 with workload version 4. No
computer has been measured with version 5, and no minimum computer has been set.
[Results](#results-so-far) has the numbers.

`/benchmark.html` runs six fixed cases with the traffic running: one for every map, time of day and
weather. Each warms up for 10 seconds and is measured for 60, so a full run takes about seven
minutes, and about eight with the loading and clicks in between.

| Case | Map | Time and weather | Car and view | Place |
| --- | --- | --- | --- | --- |
| 1 | Basement (`garage`) | Noon, clear | Sedan, inside | On the ramp down |
| 2 | Two-way street (`two-way`) | Morning, cloudy | CUV, chase | At the zebra crossing |
| 3 | Alley (`alley`) | Afternoon, heavy rain | CUV, inside | The narrow lane with parked motorbikes |
| 4 | Park (`park`) | Daybreak, fog | Sedan, chase | The lane at the east end |
| 5 | Multi-storey car park (`carpark`) | Sunset, light rain | CUV, inside | The open roof |
| 6 | One-way street (`oneWay`, saved as `roadside`) | Night, storm | Sedan, chase | Across both lanes near the south end |

The car stands still, with the headlights, wipers and hazard lights a driver would use there. Each
place is one of the two with the most draw calls among the places tried on its map, mirrors and
overhead view included. In timed whole frames at 2560x1440, case 6 was the slowest. The traffic is
the same on every run, and the rain uses the same random numbers.

Every case is drawn with the graphics a new learner gets: the highest preset, edge smoothing
included. The overhead view and the path lines are on as well, though a new learner has them off.

The report is workload version 5. Version 5 replaced four basement cases with cases 1 to 5, so only
case 6 (`one-way-night-storm`) can be compared with version 4. Reports older than version 4 cannot be
compared with either: they were drawn without edge smoothing.

### Measuring on two computers

Measure the reference computer and an ordinary laptop with built-in graphics. The reference computer
has a Ryzen 7 7800X3D, a Radeon RX 7700 XT (12 GB) and 32 GB of DDR5-5600, with Windows 11 and a
2560x1440 screen; every report lists these parts. Set each screen to 60 Hz.

The target is for 2560x1440. Any other screen, such as a 1920x1200 laptop, is measured full screen at
its own size: the report gives that size, says of each limit whether it was kept there, and gives no
verdict on the target. Do this on each:

1. On a laptop, plug in the charger. Close other programs and browser tabs.
2. In Windows **Settings > System > Display**, choose the screen's own (recommended) resolution and,
   under **Advanced display**, set it to 60 Hz. Leave the scale (125%, 150%) as it is. Under
   **Accessibility > Text size**, set 100%: Chrome enlarges the page with it.
3. Update Chrome, and leave **Use graphics acceleration when available** on in its settings. On a
   computer with two graphics chips, add Chrome under **System > Display > Graphics** and choose
   **High performance**, or Windows may use the weaker chip. Then close and reopen Chrome.
4. Open a private window (**Ctrl+Shift+N**), which holds no saved copy of an older version, and go to
   <https://park-core.nguyenviettung.id.vn/benchmark.html>. Check that the page says six cases
   (`6 tình huống`). Set the zoom to 100% (**Ctrl+0**) and go full screen (**F11**).
5. Fill in all seven boxes: processor, graphics chip, memory, Windows version and build, graphics
   driver version, browser version and `60` for the refresh rate. Tick the box that confirms the zoom.
6. Press the button that loads the case, then the one that locks the pointer. Take your hands off the
   mouse and keyboard until the settings page comes back, about 70 seconds later.
7. Repeat step 6 until the button says all six are done. Any input, resize or loss of focus makes a
   case invalid; the same button then runs it again.
8. Press **Xuất báo cáo JSON**. The file, `park-core-benchmark-v5-<time>.json`, lands in Downloads.
   `renderer` in the file names the chip that did the drawing: check that it is the one you meant.
9. Send both files, saying which computer each is from. Attach them to
   [issue #144](https://github.com/nguyenviettung7691/park-core/issues/144).

If a case is refused because the page does not fill the screen, press **F11** and run it again.
A missed target is a result too: send the file as it is.

Use Chrome or Edge. Brave also runs the benchmark, but it hides the name of the graphics chip and
gives a made-up screen size.

The full measurement is manual and is not part of the automated tests. Do not lower the
physics rate or hide mirrors to reach the target.

### Results so far

Measured on 26 and 27 December 2026 at 60 Hz, with the four basement cases and the street that
versions 3 and 4 had. Version 3 drew without edge smoothing. No computer lost simulation time.

| Computer | Version | Drawn at | Mean FPS | p95, basement | p95, street | Longest frame |
| --- | --- | --- | --- | --- | --- | --- |
| Reference, on its Radeon RX 7700 XT | 4 | 2560x1440 | 59.9 | 17.2 ms | 17.5 ms | 50.2 ms |
| The same | 3 | 2560x1440 | 59.9 | 17.2 ms | 17.5 ms | 50.6 ms |
| The same computer, on the processor's built-in Radeon graphics | 3 | 2559x1440 | 59.9 | 17.2 ms | 17.5 ms | 38.0 ms |
| Laptop: Core i5-13420H, built-in Intel UHD Graphics, 16 GB, Linux, Brave | 3 | 1920x1200 | 60.0 | 19.3 to 19.6 ms | 21.2 ms | 34.1 ms |

- **The reference computer meets the target** in all five cases, with edge smoothing and without. The
  street is exactly on the p95 limit.
- **The laptop has no verdict**, because the target is for 2560x1440. At its own size it keeps the mean
  and loses no time, but is over the p95 limit. It still drew about 3,600 frames in each 60 seconds,
  one for every refresh: what varies is when in each refresh a frame is finished.
- The screens hold every computer at 60 FPS, so these numbers do not say how much room is left.

## Deployment and recovery

The app is published at [park-core.nguyenviettung.id.vn](https://park-core.nguyenviettung.id.vn/)
through GitHub Pages. A passing Pages run on `main` deploys it; the workflow can also be
started by hand on `main`. The repository owner manages the Pages settings, domain, DNS and
HTTPS certificate.

- **Deploy:** merge to `main`, check that the Pages run passed, then open the live app.
- **Recover:** restore a known good change through `main`, so it passes the same checks.

### Making a release

A release names a version that is already live: a tag, and a page on GitHub with notes. It does not
change the site. The version comes from `package.json`, which the app's About page and the README
badge also show.

1. Set the version:

   ```powershell
   npm version 0.3.0 --no-git-tag-version
   ```

2. Write the notes in `docs/releases/v0.3.0.md`. Use full addresses for links, and keep each
   paragraph and bullet on one line: a release page breaks relative links and shows every line break.
   A reminder left in a `<!-- comment -->` stops the release.
3. Merge both to `main` in one pull request, and wait for the Pages run to pass.
4. Start [Full tests](https://github.com/nguyenviettung7691/park-core/actions/workflows/full-tests.yml)
   on `main` by hand, and wait for it to pass.
5. Start [Release](https://github.com/nguyenviettung7691/park-core/actions/workflows/release.yml) on
   `main` by hand.

Release refuses a commit that is not the newest on `main`, live and fully tested, or a version
without notes or already released. It then says why and creates nothing. So if anything else is
merged after step 3, wait for Pages and run Full tests again.

### Offline copies

Learners move to a new build when they press *Cập nhật ngay* or close every Park-Core tab
and window. A rollback reaches them the same way.

To withdraw offline support, set `selfDestroying: true` in the `VitePWA` options in
`vite.config.ts` and deploy. The worker then removes itself and its saved files.

> [!WARNING]
> This reloads open tabs once, even during a drive, so use it only in an emergency. Keep that
> worker deployed: deleting `sw.js` would leave existing learners on the old version.

## Wiki

The [wiki](https://github.com/nguyenviettung7691/park-core/wiki) is a copy of `README.md` and
`docs/`. `.github/workflows/wiki.yml` replaces it whenever they change on `main`, and can also be
started by hand. Edit documents here, never in the wiki, where edits are overwritten.

- Write links as `[text](path)`. The unit tests fail on a link that would not work in the wiki.
- Prefer a file name of its own for each document: the wiki shows a page at its name, without its
  folder. Documents that share a name get their folder's name added, such as `01-welcome-en`.
- User guide chapters appear with their tokens filled in, as in the PDFs.

## Still to be validated

- Performance with edge smoothing on, and a minimum computer
- Real steering wheels and controllers
- Mirrors and car behaviour against a real car
- Lesson wording and looking reminders, by a Vietnamese driving instructor
- Learning results with real learners
- Installing from desktop Chrome and Edge

Passing tests do not establish any of these.
