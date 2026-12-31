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
| Every pull request without the `full-tests` label | The browser tests and wide sweeps that its change can affect |
| Every pull request and `main` | Unit tests, model check, type check, build, `@smoke` browser tests, production checks, user guide check. Model review runs on `main`, and on pull requests that change 3D files or their code |
| Every night, on request, or with the `full-tests` label | The whole browser suite, and all unit tests, the wide sweeps with all their cases |

`tests/browser/affected-map.json` says which browser tests a changed file starts. A file that the map does
not know starts all of them. A unit test compares the map with what each browser test opens: the
modules of its pages, the modules it uses, and the files that make what it looks for on the screen. Two
changes are read more closely (`tools/change-kinds.mjs`): one to types or comments starts no browser
test, and one to a text starts the tests that check whether texts fit, those of the screens with the text, and
those that look for it.

On GitHub the browser tests run in seven jobs side by side, 12 to 17 minutes each on an ordinary runner.
A pull request starts only the jobs that have a test for its change. The result of all of them together
is the check `affected-tests`.

A pull request can be merged when its checks are green, `affected-tests` among them. It does not have to
run every test. A fault that shows only in a test outside the choice is found by the nightly run, and a
release waits until all tests pass on `main`. With the `full-tests` label every test runs before the merge.
`affected-tests` is then green without running any, so wait for the full tests as well.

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

The target is 2560x1440 at 60 Hz or more: p95 frame interval <=18 ms, mean >=57 FPS and no lost
simulation time. It is the same for every screen: that is what the app promises, whatever the screen can
do. The reference computer keeps all three limits on every map at 60 Hz. The minimum computer is a laptop
with a Core i5-13420H, built-in Intel UHD Graphics and 16 GB of memory.
[Results](#results-so-far) has the numbers for both.

`/benchmark.html` runs six fixed cases with the traffic running: one for every map, time of day and
weather. One click runs them all, one after the other. Each warms up for 5 seconds and is measured for
10, so a full run takes about two minutes with the loading in between.

| Case | Map | Time and weather | Car and view | Place |
| --- | --- | --- | --- | --- |
| 1 | Basement (`garage`) | Noon, clear | Sedan, inside | On the ramp down |
| 2 | Two-way street (`two-way`) | Morning, cloudy | CUV, chase | At the zebra crossing |
| 3 | Alley (`alley`) | Afternoon, heavy rain | CUV, inside | The narrow lane with parked motorbikes |
| 4 | Park (`park`) | Daybreak, fog | Sedan, chase | The lane at the east end |
| 5 | Multi-storey car park (`carpark`) | Sunset, light rain | CUV, inside | The open roof |
| 6 | One-way street (`oneWay`, saved as `roadside`) | Night, storm | Sedan, chase | Across both lanes near the south end |

The car stands still in R, with the headlights, wipers and hazard lights a driver would use there. Each
place is one of the two with the most draw calls among the places tried on its map, mirrors and
overhead view included. In timed whole frames at 2560x1440, case 6 was the slowest. The traffic is
the same on every run, and the rain uses the same random numbers.

The 10 seconds are the busiest ones of the first two minutes of each case. The page gets there by letting
the traffic drive on before the first frame, which takes a fraction of a second:

| Case | Seconds of traffic measured | Why these |
| --- | --- | --- |
| 1 Basement | 100 to 110 | Three cars wait on the ramp with their headlights on |
| 2 Two-way street | 50 to 60 | The most draw calls |
| 3 Alley | 26 to 36 | Much the same all the time; the laptop was slowest here |
| 4 Park | 60 to 70 | The most draw calls |
| 5 Car park | 24 to 34 | Much the same all the time; the laptop was slowest here |
| 6 One-way street | 14 to 24 | A third car comes after a second, which once stopped the laptop for 43 ms |

Where it rains, the car is wet from the start, as after a long drive in that rain; otherwise the drops on the
windows would still be gathering while it measures. Only the benchmark does this: drives and lessons
start with a dry car.

Every case is drawn with the graphics a new learner gets: the highest preset, edge smoothing
included. The overhead view, the reversing camera and the path lines are on as well, though a new
learner has them off. In the cases seen from inside, the camera screen shows the reversing camera, as the car is
in R; the chase cases show both pictures.

The report is workload version 7, and says how long each case warmed up and was measured. The cases and
places are those of version 6, but version 6 measured a whole minute, from the tenth second of each case,
with the car dry at the start. So a version 7 report cannot be compared with an older one.

### From one case to the next

A browser gives the pointer lock only for a click, and after **Esc** only for a new one. A page that already
holds the lock may move it to another element without a click
([specification](https://w3c.github.io/pointerlock/)). So the click that starts the run takes the lock, and the
page moves it to the canvas of each case and back, without ever letting go. Where a browser refuses, the page
stops before the next case with one button to go on, and keeps what it has measured and loaded.

What a case measures has not changed, so the workload is still version 7:

- A case is cleared away first: its models, its canvas and its WebGL context. After a second of rest the
  next one is loaded, then drawn once, and only then its 5 seconds of warm-up begin.
- The bar at the top changes only as a case begins to load, to warm up and to be measured. A clock that ticks
  would give the browser something else to draw in the seconds measured.

### Screens above 60 Hz

A screen of 75, 120, 144 Hz or more is measured as it is. Below 60 Hz the page does not measure, and says
why: such a screen cannot show 57 frames a second. The rate counts in whole hertz, so 59.94 Hz is 60. More
frames a second is more work for the computer, so **never compare a report made above 60 Hz with one made at
60 Hz**. These tell the two kinds apart:

- The name of the file has the refresh rate in it: `park-core-benchmark-v7-144hz-<time>.json`.
- `refresh` in the report gives the rate, and `kind`: `at-60-hz` or `above-60-hz`.
- Above 60 Hz, `screenFrames` in each case says how many frames came in time for the screen's next refresh,
  without a limit. A frame counts as late when it took more than one and a half refreshes.

At 60 Hz a report has the same numbers as before, so the version 7 reports made at 60 Hz can still be compared.

### Measuring on two computers

Measure the reference computer and an ordinary laptop with built-in graphics. The reference computer
has a Ryzen 7 7800X3D, a Radeon RX 7700 XT (12 GB) and 32 GB of DDR5-5600, with Windows 11 and a
2560x1440 screen; every report lists these parts. Set each screen to 60 Hz: the results below are for that.

The target is for 2560x1440. Any other screen, such as a 1920x1200 laptop, is measured full screen at
its own size: the report gives that size, says of each limit whether it was kept there, and gives no
verdict on the target. Do this on each:

1. On a laptop, plug in the charger. Close other programs and browser tabs.
2. In Windows **Settings > System > Display**, choose the screen's own (recommended) resolution and,
   under **Advanced display**, set it to 60 Hz, or to its own rate for a report above 60 Hz. Leave the
   scale (125%, 150%) as it is. Under
   **Accessibility > Text size**, set 100%: Chrome enlarges the page with it.
3. Update Chrome, and leave **Use graphics acceleration when available** on in its settings. On a
   computer with two graphics chips, add Chrome under **System > Display > Graphics** and choose
   **High performance**, or Windows may use the weaker chip. Then close and reopen Chrome.
4. Go to <https://park-core.nguyenviettung.id.vn/benchmark.html> and press **Ctrl+Shift+R**, which skips a
   saved copy of an older version. Use a normal window: a private one forgets what you enter in step 5.
   Check that the page says that each case is measured for 10 seconds (`đo 10 giây`). Set the zoom to
   100% (**Ctrl+0**) and go full screen (**F11**).
5. Press **Tự điền**, then fill in what is still empty: see
   [Details of the computer](#details-of-the-computer). Tick the box that confirms the zoom.
6. Press **Đo cả 6 tình huống** and take your hands off the mouse and keyboard. The bar at the top shows
   which case is running, such as 2/6, and about how long is left. After about two minutes the form comes back.
7. If it comes back earlier, a case was stopped: any input, resize or loss of focus does that, and so does
   **Esc**. Press the same button again. It repeats that case and goes on with the rest; finished cases stay.
8. Press **Xuất báo cáo JSON**. The file, `park-core-benchmark-v7-<time>.json`, lands in Downloads.
   `renderer` in the file names the chip that did the drawing: check that it is the one you meant.
9. Send both files, saying which computer each is from. Attach them to
   [issue #144](https://github.com/nguyenviettung7691/park-core/issues/144).

If a case is stopped because the page does not fill the screen, press **F11** and go on. If the page says
that the browser did not lock the pointer, press the button it shows: Chrome refuses for about a second
after **Esc**.
A missed target is a result too: send the file as it is.

Use Chrome or Edge. Brave also runs the benchmark, but it hides the name of the graphics chip and
gives a made-up screen size.

The full measurement is manual and is not part of the automated tests. Do not lower the
physics rate or hide mirrors to reach the target.

### Details of the computer

The report names the computer in seven boxes. **Tự điền** fills them in, and each box then says where its
text comes from:

| Box | From the browser | Add or check |
| --- | --- | --- |
| Processor | Nothing but the number of threads, shown below the box | The name |
| Graphics chip | The name | The amount of its memory |
| Memory | The amount, rounded; browsers stop counting at 8 or 32 GB, shown as `≥8 GB` or `≥32 GB` | The exact amount and the type |
| System | The name, such as Windows 11 | The build (**Win+R**, `winver`) |
| Graphics driver | Nothing | The version, again after every update of the driver |
| Browser | The name and version | |
| Refresh rate | Measured on the spot | If it is not the one you set, or below 60, change it in Windows and press again |

- When a run starts, the page saves the boxes in this browser (`park-core.computer.v1`). The next time,
  **Tự điền** puts them back, so on a computer measured before one press fills all seven.
- The browser version and the refresh rate are always read again. The graphics chip, memory and system are put
  back as you completed them, unless the browser now says something else than it did then.
- It never replaces what you typed. A name that the browser hides or makes up, as Brave does with the graphics
  chip, is left empty.
- Nothing is sent anywhere. The details leave the computer only in the report that you save and send.

### Results so far

Results at 60 Hz and above 60 Hz go into separate tables, because they are not compared.

#### At 60 Hz

Measured on 31 December 2026 with workload version 7, one run on each computer, at 60 Hz. Neither
computer lost simulation time.

- **Reference:** the computer described above, on its Radeon RX 7700 XT, Windows 11, Chrome 159, drawn at
  2560x1440.
- **Laptop:** Core i5-13420H, built-in Intel UHD Graphics, 16 GB, Linux, Brave (Chromium 159), drawn at
  1920x1200.

| Case | Reference: mean FPS | p95 | Longest frame | Laptop: mean FPS | p95 | Longest frame |
| --- | --- | --- | --- | --- | --- | --- |
| 1 Basement | 60.0 | 17.6 ms | 36.0 ms | 60.0 | 18.6 ms | 21.1 ms |
| 2 Two-way street | 59.9 | 17.0 ms | 17.4 ms | 59.9 | 18.0 ms | 22.7 ms |
| 3 Alley | 59.9 | 17.2 ms | 17.6 ms | 59.9 | 18.3 ms | 24.4 ms |
| 4 Park | 59.9 | 17.0 ms | 17.4 ms | 60.0 | 18.8 ms | 23.9 ms |
| 5 Car park | 59.9 | 17.2 ms | 17.7 ms | 60.0 | 18.5 ms | 27.4 ms |
| 6 One-way street | 59.9 | 17.0 ms | 17.8 ms | 59.9 | 19.3 ms | 24.1 ms |

- **The reference computer meets the target** in all six cases, with the p95 limit of 18 ms. The limit was
  17.5 ms when this was measured, so the report itself, made before the change, says that the basement
  failed, by 0.1 ms. The repository owner accepted that and raised the limit.
- **The basement's late frames** all came in the first four seconds measured, up to one frame of 36 ms, the
  only refresh of the screen that this computer missed. Then it ran as evenly as the other cases. Five runs
  of that case in a browser without a window showed no such change, and the same work in every frame. So the
  game is probably not the cause, but that is not proven.
- **The laptop is the minimum computer:** the weakest one measured, and it holds 60 FPS on every map with
  the graphics a new learner gets. A weaker one may do as well, but none has been measured.
- The laptop has no verdict on the target, which is for 2560x1440. At its own size its p95 is over 18 ms in
  every case but the two-way street. By the browser's own clock it missed no refresh.
- **Frames are more even than with version 6**, which gave a p95 of 18.0 to 18.7 ms on the reference computer
  and 20.9 to 23.7 ms on the laptop. The versions do not measure the same seconds, but over the traffic that
  both cover, in five of the six cases, the new p95 is lower on both computers. In between, one timetable
  spread the small pictures over the frames ([Views and mirrors](architecture.md#views-and-mirrors)), the
  cameras became cheaper to draw and Three.js was updated. How much each of them did was not measured.
- The laptop no longer stops on the one-way street when the third car drives in. It did so with versions 3, 5
  and 6, for up to 43 ms. The frames at that moment now take 14 to 19 ms.
- The screens hold both computers at 60 FPS, so these numbers do not say how much room is left.

On 26 December, version 3 also ran on the graphics built into the reference computer's processor: 59.9
FPS and p95 17.2 to 17.5 ms at 2559x1440, in the basement and on the one-way street, without edge
smoothing.

#### Above 60 Hz

Not measured yet. A table here needs the refresh rate of the screen in its heading, and the share of frames
that came in time next to the FPS and the p95.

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
   npm version 0.5.0 --no-git-tag-version
   ```

2. Write the notes in `docs/releases/v0.5.0.md`. Use full addresses for links, and keep each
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

None of this has a planned date. [#142](https://github.com/nguyenviettung7691/park-core/issues/142)
covers the instructor and the learners, and
[#143](https://github.com/nguyenviettung7691/park-core/issues/143) the real devices and installs.

- Performance on a computer weaker than the minimum one, or on Windows with built-in Intel graphics
- Real steering wheels and controllers
- Mirrors and car behaviour against a real car
- Lesson wording and looking reminders, by a Vietnamese driving instructor
- Learning results with real learners
- Installing from desktop Chrome and Edge

Passing tests do not establish any of these.
