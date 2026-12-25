# Park-Core

[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Three.js](https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Cannon-es](https://img.shields.io/badge/Cannon--es-9B59B6)](https://pmndrs.github.io/cannon-es/)
[![License: MIT](https://img.shields.io/badge/License-MIT-9B59B6)](LICENSE)

Park-Core is a browser-based 3D parking simulator prototype for practicing
low-speed maneuvers and spatial awareness. Its learner-facing interface is in
Vietnamese.

**User guide (PDF):** [Hướng dẫn sử dụng](docs/guide/park-core-huong-dan-su-dung.pdf) ·
[English guide](docs/guide/park-core-user-guide-en.pdf). In the game, open either one from the main menu or
from Help.

![Park-Core lesson hub: a spotlighted lesson with its manoeuvre diagram, the nine-lesson roadmap and progress](docs/images/ui-batch-02/menu.png)

![Ivory CUV at the start of lesson 1 in the basement, chase view with the overhead inset on](docs/images/phase-8/app-driving.png)

[Original asset pictures, measurements and licensing](docs/phase-8-asset-catalog.md).

## Features & Modules

- **Guided lessons:** Nine authored parking lessons with checkpoint guidance,
  parking evaluation, attempt recaps, and success-only stage progression.
  A lesson checklist on the driving screen lists every step (done, current, upcoming) and ticks
  each requirement of the current step live, such as the gear and the parking brake.

  ![Lesson checklist: step 2 of 3 with "Cài số D" still open and "Nhả phanh tay" ticked](docs/images/lesson-checklist/stage1-card.png)
- **Tutorial-first interface:** Illustrated lesson goals, a stable driving
  coach, paused settings, and constructive recaps with expandable metrics.
- **Vehicles and scenery:** Distinct original Sedan/CUV artwork, cockpits,
  six original environments (*Hầm gửi xe B1*, *Đường 1 chiều*, narrow alley, two-way street, a road
  through a Vietnamese park and a multi-storey car park with 1:8 ramps), and visible parked lesson
  vehicles.
  *Hầm gửi xe B1* is a Vietnamese basement car park of about 42 x 53 m, driven one way
  (clockwise). A 1:8 ramp climbs 3 m to street level and another comes back down, joined at the
  top by a covered lane; driving out through a gateway ends the drive with *Hết khu vực lái*.
  Fans, echoes and dripping water sound below, and the street grows louder up the ramps.
  *Đường 1 chiều* is a Vietnamese shopping street about 100 m long, with two lanes one way
  and a drivable one-way loop round a block.
  The narrow alley (*ngõ*) has house fronts, washing lines, cable bundles, a tea stall and a small
  shrine; dogs, kitchens, televisions, passing motorbikes and a street vendor are heard, and
  crickets at night. The two-way street has striped awnings, food carts, pavement stalls, a bus
  stop and a school with its gate and banners; market chatter, traffic, horns and passing
  motorbikes are heard, with a school bell in the daytime, and a street vendor and children by day
  when it is dry. The park has a lotus pond, a pavilion, exercise frames,
  a drinks cart, many kinds of trees, bamboo and a temple gate in the distance; birds and leaves in
  the wind are heard, cicadas at noon and in the afternoon, crickets at night, and frogs at night
  and in rain. All sounds are synthesised and have no words.
  Free drive offers all six maps chosen from a picker on the main menu and remembered
  with your progress; lessons keep their own environments.

  ![One-way shopping street free-drive map seen from above, with the loop round its block](docs/images/maps/roadside.png)

  ![Đường 1 chiều from the driver's seat at the spawn: shop signs, parked cars and two lanes running one way](docs/images/maps/roadside-driver.png)

  ![Alley free-drive map seen from above](docs/images/maps/alley.png)

  ![Two-way street free-drive map seen from above](docs/images/maps/two-way.png)

  ![Free-drive map of a road through a Vietnamese park, seen from above](docs/images/maps/park.png)

  ![Multi-storey car park free-drive map seen from above](docs/images/maps/carpark.png)
- **Time of day and weather:** Free drive adds two main-menu choices, *Thời điểm*
  (daybreak, morning, noon, afternoon, sunset, night) and *Thời tiết* (clear, cloudy,
  fog, light rain, heavy rain, storm), remembered with your progress; lessons always
  run at clear noon. Scenes are lit by a sky light and a sun or moon, fog and rain
  shorten the view, wet roads cut tyre grip (x0.75 / x0.6 / x0.55), and rain leaves
  drops on the windows and body of every car, cleared from the windscreen by its
  wipers. `L` (gamepad L3) toggles the headlights
  and `K` the wipers, also from the pause panel; the HUD shows both and hints when
  they are needed. The basement and the car park's covered decks stay dry under steady
  lamp light.

  ![Đường 1 chiều at clear noon, chase view between the open shop fronts](docs/images/weather/roadside-noon-clear.png)

  ![Đường 1 chiều at a cloudy sunset, chase view](docs/images/weather/roadside-sunset-cloudy.png)

  ![Đường 1 chiều at night: lit shop fronts and the headlights lighting the road ahead](docs/images/weather/roadside-night-headlights.png)

  ![Đường 1 chiều in fog at noon, the far end of the street fading out](docs/images/weather/roadside-noon-fog.png)

  ![Đường 1 chiều in an afternoon storm from the driver's seat, with rain streaks and the wipers running](docs/images/weather/roadside-afternoon-storm.png)

  ![Đường 1 chiều in fog at noon with the 360-degree inset on: the car stays clear from above while the street ahead fades](docs/images/weather/roadside-fog-overhead.png)

  ![Car park level 1 at night under indoor light, outside dark beyond the parapets](docs/images/weather/carpark-l1-night.png)

  ![Car park upper ramp from level 1 to the roof in heavy rain: open sky, rain falling on the ramp](docs/images/weather/carpark-ramp-heavy-rain.png)

  ![Hầm gửi xe B1 at night from the starting bay: lamp light, unchanged by the weather, and the headlights on the pillar ahead](docs/images/weather/garage-night.png)
- **World elements:** Free drive also has a *Thế giới* group of switches on the main
  menu, *Người đi bộ* (pedestrians), *Xe đang chạy* (moving cars) and *Vật cản*
  (obstacles such as parked cars, bikes and rocks; fixed furniture stays). They are
  remembered with your progress and applied when the drive starts; lessons are unaffected
  and always keep their authored actors and obstacles.

  ![Free-drive menu with the Thế giới switches, cars switched off on the alley map](docs/images/test-drive-world/menu-world-elements.png)
- **Other road users:** In free drive the moving cars and walkers behave like real ones.
  - NPC cars are a fixed sedan or CUV at true size; their wheels roll and steer.
  - Their brake and indicator lamps work, and their headlamps glow at night, at sunset,
    at daybreak, in rain or fog, and under cover (the basement and covered decks).
  - They slow for corners and for rain, fog and storms.
  - On the two-way street, cars come from and go to side streets at both ends. One gives way
    to the other at the narrow stretch beside the parked row, and the car heading the other way
    waits for a learner who is beside the row.
  - In the alley, a car comes out of a hidden side lane through a gateway at the far end of the
    first lane, drives the lesson's way round and leaves by another gateway. It gives way at the
    corner to a learner about to turn.
  - In the park, one car drives each way, coming from and going round bends hidden by bamboo.
  - In the alley, the two-way street and the park, cars wait for a stopped learner. A car that
    meets the learner nose to nose backs out the way it came. The car that would start behind a
    learner still at the start of the two-way street or the park stays out of sight. Driving out
    past a road end or a gateway ends the drive with *Hết khu vực lái*.
  - On the one-way street, cars wait behind a stopped learner. The car at the front of the
    queue overtakes, when the other lane is clear, only a learner stopped on the middle of
    the main street (from just behind the free-drive start to about 26 m ahead of it);
    elsewhere cars wait until the learner moves. A car that has rejoined from the loop does
    not overtake.
  - In the basement, cars come in from the street down one ramp and leave up the other. They
    wait behind a stopped learner for as long as it takes. Where the cross aisle meets the east
    aisle, and the east aisle the south aisle, cars about to join also give way to the learner.
  - Walkers keep to the sidewalks, wall sides, footpaths and marked crossings of each map.
  - Walkers follow a yield-or-go rule. For a fast or close car they step aside to the
    wall or kerb, or wait at the edge of a crossing. Past a slow or distant car they
    walk on, and they walk round a car stopped in their way, or turn back if there is
    no room.
  - Lesson pedestrians and lesson car timing are unchanged.

  ![Two-way street at night: an oncoming NPC CUV with its headlamps on, true to size with its wheels showing](docs/images/npc/night-traffic.png)

  ![Alley: a walker stepped aside against the house wall as the learner's car comes up the lane](docs/images/npc/step-aside.png)
- **Vehicle physics:** Tyres meet 0.11 m roadside curbs and 0.11 m garage wheel
  stops through tyre-edge contact; touching a curb is a lesson warning and
  climbing one fails. Telemetry-driven exterior brake, reverse and indicator lamps
  are in the vehicle GLBs (developer-approved, PR #22).
- **Driving views:** Driver and chase cameras, mirrors, an overhead view, and
  trajectory guidance.
- **Graphics settings:** High, Balanced and Performance presets, plus render
  scale, frame-rate cap, anti-aliasing, mirror and overhead quality controls.
- **Input:** Keyboard controls and calibrated Gamepad API / simulation-wheel
  input, with controller rumble for curbs, wheel stops, collisions and
  operations where the device supports it.
- **Parking sensors:** Front and rear proximity readings presented in the HUD.
- **Local progress:** Settings, stage progress, and completed-attempt history
  persist in the browser.
- **Offline use:** After one complete online visit, the whole app works without
  internet: every lesson, map and vehicle, Settings, Help, History, calibration and
  the benchmark. The download (about 17.2 MB) runs in the background after the app has
  loaded. The main menu shows *Sẵn sàng dùng ngoại tuyến* once it is complete. When a
  new release has downloaded, the menu shows *Đã có phiên bản mới.* with *Cập nhật
  ngay*; it never interrupts a lesson or drive, and saved progress is untouched.
- **Installation:** Where the browser offers it (Chrome and Edge on desktop), the
  main menu shows *Cài đặt ứng dụng*. The installed app opens in its own window with
  the Park-Core icon and has the same features, offline included. Each browser keeps
  its own progress, so an app installed from Chrome and one from Edge do not share
  settings or history. The icons in
  `public/icons/` are rendered from `public/park-core-mark.svg`; after changing the
  mark, run `npm run icons:generate` (add `-- --channel chrome` to use an installed
  Chrome) and commit the PNGs.
- **Source areas:** `src/app.ts` and `src/contracts.ts` coordinate typed runtime
  state; `src/vehicle` implements vehicle physics; `src/world` defines
  environments; `src/render` and `src/views` handle rendering and cameras;
  `src/input`, `src/lessons`, `src/sensors`, `src/storage`, and `src/ui`
  implement controls, lesson logic, proximity data, persistence, and interface.
- **Performance measurement:** Pause settings include the `Đo hiệu năng` panel
  for the selected graphics configuration. `/benchmark.html` is a standalone
  page with four fixed vehicle/view cases and JSON report export. The approved
  target is 1440p at 60 Hz (p95 frame interval <=17.5 ms, mean >=57 FPS, and zero
  lost simulation time from catch-up or clamping); this is a target, not a
  measured performance guarantee.

## Learning Experience

![Game-style Vietnamese onboarding popup showing the parking goal and its three completion conditions](docs/images/ui-batch-01/onboarding.png)

*A skippable, replayable three-step popup teaches the goal, the real controls
for keyboard or wheel/gamepad, and how pacing works before the first drive.
The driving capture above shows the original CUV and basement artwork with
chase and overhead views enabled. Quick settings (view, 360° view, path guide
and sound) change from the driving HUD with C/O/T/N; the full settings stay in
the popup.*

![Game-style Vietnamese settings popup on the view tab: camera and seat controls with switches, sliders and live readouts](docs/images/ui-batch-03/settings.png)

*Settings, Help and History share the same popup frame. Settings splits into
view, audio and input tabs; the same view controls open over the paused drive.*

![Game-style Vietnamese calibration popup on the profile verification path: progress bar, highlighted gamepad stick and the green release banner](docs/images/ui-batch-04/profile-release.png)

*Wheel/gamepad calibration uses the same popup frame, with a step progress bar, a highlighted controller illustration and a saved-positions checklist.*

![Game-style Vietnamese lesson briefing popup for stage 4, parallel parking on the one-way street: top-down diagram, vehicle, time and weather chips, first objective and the start-driving button](docs/images/ui-batch-05/briefing.png)

*Lesson briefing, loading and error screens share the popup frame: a top-down diagram, the chosen vehicle, the lesson's time and weather, the first objective and one clear start action.*

![Vietnamese lesson HUD: step card with the observation checklist top left, the sensor card above the speed and gear card with separate gas and brake bars, and the quick-settings strip top right, in the basement](docs/images/ui-batch-06/hud.png)

*The driving HUD keeps the lesson step and observation checklist top left, sensors and the speed/gear card at the bottom, and the quick-settings strip top right.*

![Completed Stage 1 recap with a clear next action and optional detailed metrics](docs/images/phase-7/lesson-recap.png)

*A real completed attempt: the outcome leads, detailed metrics remain available,
and returning to the journey recommends the next unlocked lesson.*

## Tech Stack

- **TypeScript** for application logic and typed contracts.
- **Vite** for development and production builds.
- **Three.js** for 3D rendering and **Cannon-es** for vehicle physics.
- **Vanilla HTML/CSS DOM** for the learner-facing interface.
- **Vitest** for unit tests and **Playwright** for Chromium browser and
  production checks.

## Developer Setup

**Prerequisite:** Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`.

Install dependencies and start the local development server:

```powershell
npm ci
npm run dev
```

Run the unit tests, type check, and production build:

```powershell
npm test
npm run typecheck
npm run build
```

Browser automation uses Chromium. Install it once, then run browser checks:

```powershell
npx playwright install chromium
npm run test:browser
```

CI runs the six `@smoke` browser checks (onboarding, lesson startup,
pause/settings safety, keyboard driving, gamepad calibration/disconnection,
and missing WebGL2), with a four-minute suite timeout. Use
`npm run test:browser -- --grep @smoke` to run the same subset locally;
`npm run test:browser` still runs the full browser suite.
CI also runs the dedicated asset-render/review suites and generated-asset parity.
Use `npm run assets:check` to detect stale GLBs. For reference-driven car edits,
follow the [candidate generation and visual-review workflow](docs/asset-pipeline.md);
`assets:generate` supports selected output and `assets:review` produces comparison
captures without approving or replacing public artwork.

After building, run `npm run test:production` to serve and check the production
bundle. Use `npm run preview` to preview a build locally.

## Controls

Keyboard is selected by default:

- `W`: throttle; `S`: brake; `A` / `D`: steer; mouse: look around.
- Hold the brake and use the arrow keys to move the gear stick through the
  gate (`P`, `R`, `N`, `D` top to bottom, with a channel on the right):
  `P` to `D` is right, down, down, down, left. The stick moves only when the
  car is stopped and the brake is at least 20%. After `M` selects a mirror,
  the arrows tilt that mirror instead.
- `Space`: parking brake; `Q` / `E`: indicators; `F`: acknowledge the current
  lesson step (only accepted while stopped); `Escape`: pause.
- Gamepad: hold the brake and use the D-pad to move the stick, only on
  standard-layout controllers (`mapping === 'standard'`); button 0 toggles the
  parking brake. Wheels shift with the calibrated `R` / `D` buttons, which move
  the stick to that gear. On a non-standard device without `R` / `D` buttons,
  hold the brake and use the keyboard arrows (they reach every gear, including
  `P`). On standard-layout pads the optional calibration steps (indicators,
  look, recentre, pause, mirror) reject D-pad buttons (12-15), which stay
  reserved for the gear stick and mirror tilt.
- Gamepad buttons (Xbox layout, the defaults for the Xbox and 8BitDo profiles;
  unmatched devices can bind or skip each one during calibration, and every
  bound button is unique):

  | Control | Action |
  | --- | --- |
  | `LT` / `RT` | Brake / throttle (calibrated) |
  | Left stick | Steering |
  | `A` (button 0) | Parking brake |
  | `LB` / `RB` | Left / right indicator |
  | `X` / `Y` / `B` | Look left / look back / look right |
  | `R3` | Recentre the view |
  | `View` (Back) | Pause; press again in the pause menu to resume |
  | `Menu` (Start) | Select a mirror, cycling left, right, rear, done; only while the car is held (gear `P` or parking brake) |
  | D-pad | Move the gear stick while braking; tilts the selected mirror instead while one is selected |

  Wheels keep the calibrated `R` / `D` buttons for the gear and assign
  indicator, pause and mirror buttons during calibration.
- `Space`, `Q` / `E`, `F`, `M` with the arrows (mirrors), the quick settings
  `C` / `O` / `T` / `N` and `Escape` (pause) keep working in Gamepad input
  mode while the simulation canvas is focused, alongside the gamepad buttons
  above (on the pad, `View` pauses and `Menu` then the D-pad adjusts mirrors;
  `M` with the arrows is the keyboard equivalent). In the pause menu the
  calibrated pause button resumes, once the pedals are released; if the browser
  refuses to capture the pointer without a click, click Resume. Throttle, brake,
  and steering stay source-specific.

For a gamepad or simulation wheel, select the Gamepad input source, then choose
a suggested or other controller profile and complete its movement checks.
Illustrated manual calibration remains available for unmatched devices and
custom mappings. Profile names are suggestions only; compatibility with these
hardware candidates has not been validated. Saved calibration is tied to the
browser-reported device ID and must be verified again after reconnecting.

The selected, calibrated controller rumbles when a tyre rubs or climbs a curb,
meets or rolls over a wheel stop, on collisions (scaled by impact), and lightly
for gear changes, the parking brake and the turn-signal stalk. Turn rumble off
or change its intensity in Settings → Audio. This is rumble only: browsers
cannot send steering-wheel force feedback (self-centring or resistance)
through the Gamepad API, and devices for which Chromium exposes no
`vibrationActuator`, including many sim wheels, get no rumble. Rumble never
changes the simulation.

## Deployment

The app is published at [park-core.nguyenviettung.id.vn](https://park-core.nguyenviettung.id.vn/)
through GitHub Pages. The Pages workflow validates pull requests and pushes to
`main`; a passing run on `main` deploys the production build. It can also be
started manually from GitHub Actions on `main`.

The repository owner configures GitHub Pages to use GitHub Actions and manages
the custom-domain verification, DNS record, and HTTPS certificate. For a
release, merge to `main` or run the workflow manually, then verify the Actions
run and load the deployed app. To recover a deployment, restore a known-good
change through `main` so it passes the same checks and redeploys.

Offline copies follow releases on their own schedule. A learner moves to a new
release when they press *Cập nhật ngay* or close every Park-Core tab and window, and a
rollback through `main` reaches them the same way. The service worker is generated
from `vite.config.ts` (`VitePWA`) and registered only by the production build.

To withdraw offline support, set `selfDestroying: true` in the `VitePWA` options and
deploy. The worker then removes itself and its saved files. It reloads open tabs
once, even during a drive, so use it only in an emergency. Keep that worker
deployed: deleting `sw.js` would leave existing learners on the old one.

## Prototype Limits

The simulator, scenarios, and generated 3D assets are prototypes. Software
checks do not establish instructor approval, supported-hardware compatibility,
learner competence, or training readiness. The simulator is not a substitute
for qualified instruction or supervised real-world practice.

## Design and Asset References

- [Technical design](docs/tech-design.md)
- [Detailed design](docs/detail-design.md)
- [Asset pipeline and provenance](docs/asset-pipeline.md)
- [Original asset catalog](docs/phase-8-asset-catalog.md)

## License

Application code, functional tooling and documentation are
[MIT-licensed](LICENSE). New Phase 8 3D artwork, its
[creative source definitions](tools/asset-designs/LICENSE) and
[artwork images](docs/images/phase-8/LICENSE) use
[CC BY-NC 4.0](public/assets/LICENSE): free noncommercial sharing/adaptation
with attribution, not commercial use. The artwork is source-available, not
OSI-open-source. The [map images](docs/images/maps/LICENSE) use the same licence.
Earlier MIT grants remain valid; third-party dependencies
and tools retain their own licenses.
