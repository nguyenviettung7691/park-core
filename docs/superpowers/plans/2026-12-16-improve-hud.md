# Improve HUD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Slim the driving HUD (issue #89): one sensors silhouette, sensors/full-screen hotkeys, icon telemetry, a non-shifting hint slot, and a leaner Pause Menu.

**Architecture:** A new optional saved setting `sensors` rides the existing quick-setting pipeline (`toggleQuickSetting` → persistence → `preview.updateSettings` / `hud.updateSettings`). The two `.proximity-warning` panels collapse into one `#proximity` node holding a car SVG. Full screen is a non-saved key action handled beside the quick-setting key binder.

**Tech Stack:** TypeScript, Vite, Vitest (jsdom), Playwright, plain DOM/SVG, `src/style.css`.

**Spec:** `docs/superpowers/specs/2026-12-16-improve-hud-design.md`

## Global Constraints

- Sensor bands unchanged: green <=2.5 m, yellow <=1.2 m, red <=0.6 m, stop <=0.3 m (`src/sensors/proximity.ts`). The silhouette draws stop as red. The readout is "2.5m+" when nothing is detected, otherwise the nearest distance across both ends, formatted like "0.6m".
- `sensors` is `SettingsSaveV1.sensors?: boolean`, absent = on. Old saves must still load.
- Hotkeys: **R** sensors, **V** full screen. Both are added to `controlsHelp` and `KEY_PATTERN` in `src/ui/controls-guide.ts`.
- Sensors off = silhouette hidden AND proximity tones silent. Driving sounds and mute are unaffected.
- Full screen is not persisted. Failures of the Fullscreen API are swallowed.
- Vietnamese UI strings live in `src/messages.ts` (`vi`).
- The weather hint appears above everything in the bottom-left stack and must not move the panels below it.
- Pause Menu: remove the headlight/wiper buttons and the quick-settings chips. Add a show/hide toggle for the controls guide (default shown, not saved). Keep the `toggle-headlights`/`toggle-wipers` actions.
- Browser specs added or renamed must be listed in `tests/browser/affected-map.json`. Before the PR run `npm run test:affected`.

## Review Focus

- Saved settings without `sensors` (existing players) load with sensors on. (Task 1)
- Hotkey R held down toggles once per press. R/V typed in an input field does nothing. (Task 1)
- Sensors turned off mid-warning: silhouette hides and tones stop. Turned back on, both resume from the next sample. (Tasks 2, 3)
- `requestFullscreen` missing or rejecting must not throw or leave the chip stuck. (Task 4)
- The hint showing/hiding leaves the telemetry panel's top edge and size unchanged. (Task 6)
- Icon-only pedal and parking-brake indicators keep accessible names and the parking-brake on/off state. (Task 5)
- Gamepad users lose the pause-menu chips. Confirm the Settings popup still reaches camera/overhead/trajectory/mute, and note that sensors/full screen are keyboard-only. (Task 7)

---

### Task 1: `sensors` setting, quick chip and R hotkey

**Files:**
- Modify: `src/runtime-types.ts`, `src/storage/persistence.ts`, `src/ui/quick-settings.ts`, `src/ui/controls-guide.ts`, `src/messages.ts`
- Test: `src/ui/quick-settings.test.ts`, `src/storage/persistence.test.ts`, `src/ui/controls-guide.test.ts`

**Interfaces:**
- Produces: `QuickSetting = 'camera'|'overhead'|'trajectory'|'sensors'|'mute'`; `sensorsOn(settings: SettingsSaveV1): boolean` exported from `src/ui/quick-settings.ts` (`settings.sensors !== false`); messages `quickSensors`, `quickFullscreen`.

- [ ] **Step 1: Failing tests.** quick-settings: `toggleQuickSetting(base,'sensors')` gives `sensors:false`, toggling again gives `true`. The strip's chip order is camera, overhead, trajectory, sensors, mute. The `sensors` chip's `data-active` follows `sensorsOn`. A `KeyR` keydown on the focused target calls `onToggle('sensors')` once and ignores `event.repeat`. persistence: stored settings JSON without `sensors` loads with `sensors` undefined (so `sensorsOn` is true), `sensors:false` round-trips, and `sensors:'x'` makes the record invalid. controls-guide: the `controlsHelp` text renders `R` and `V` as keycaps.
- [ ] **Step 2: Run** `npx vitest run src/ui/quick-settings.test.ts src/storage/persistence.test.ts src/ui/controls-guide.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Add `readonly sensors?: boolean` to `SettingsSaveV1`. Validate it and pass it through in `validateSettings` like `rumbleEnabled`. Extend `toggleQuickSetting`, `QUICK_SETTING_KEYS` (`KeyR`), `CHIPS`, `chipLabel` (`vi.quickSensors`) and `chipOn`. Strings: `quickSensors: 'Cảm biến'`, `quickFullscreen: 'Toàn màn hình'`. Append "R: bật/tắt cảm biến; V: bật/tắt toàn màn hình;" to `controlsHelp` and add `R`,`V` to `KEY_PATTERN`. Update the `changed` table in the quick-settings test and any gamepad-guide test that enumerates quick keys.
- [ ] **Step 4: Run** the three files plus `npx tsc --noEmit`. Expect PASS.
- [ ] **Step 5: Commit** `feat(hud): saved sensors setting, chip and R hotkey (#89)`.

### Task 2: Silence proximity tones when sensors are off

**Files:** Modify `src/render/preview.ts`; Test `src/render/preview.test.ts`.

**Interfaces:** Consumes `SettingsSaveV1.sensors`. Produces no new API.

- [ ] **Step 1: Failing test** (follow the rumble/volume tests near `preview.test.ts:2407`). With a fake audio and a run where a sensor warning exists: `audio.update` is called while `sensors` is absent, not called after `updateSettings({...settings, sensors:false})`, and called again after `sensors:true`. `audio.drive` is still called while off.
- [ ] **Step 2: Run** `npx vitest run src/render/preview.test.ts -t sensors`. Expect FAIL.
- [ ] **Step 3: Implement** in the frame loop (`if (audioUpdate && running)` near line 790): also require `currentSettings.sensors !== false`. No other audio paths change.
- [ ] **Step 4: Run** the preview test file. Expect PASS.
- [ ] **Step 5: Commit** `feat(audio): sensors off silences proximity tones (#89)`.

### Task 3: One sensors silhouette, drop the permanent disclaimer

**Files:** Modify `src/ui/hud-illustrations.ts`, `src/ui/hud.ts`, `src/style.css`, `src/messages.ts` (delete `sensorReminder` once unused). `sensorGuidance` in the Help popup already says sensors may miss obstacles, so Help needs no change. Tests: `src/ui/hud-illustrations.test.ts`, `src/ui/ui.test.ts`, `tests/browser/driving.spec.ts`, `tests/browser/lesson-completion.spec.ts`, `tests/browser/phase-7.spec.ts`.

**Interfaces:**
- Produces in `hud-illustrations.ts`: `createSensorCar(): SVGSVGElement` (car body, a front five-zone arc and a rear five-zone arc); `setSensorCar(svg, front: Warning|null, rear: Warning|null): void` (writes the band to each lit zone's `data-band`, stop maps to `red`); `formatNearest(front, rear): string` (pure; `'2.5m+'` or e.g. `'0.6m'`, one decimal, `.` separator). `Warning` is `{ id: SensorId; band: SensorBand; distanceM: number | null }` as returned by `selectMostSevereWarning`.
- Produces in the HUD: node `#proximity` (class `proximity-warning sensor-<worst band>`) holding the SVG and a `.sensor-reading` readout. `#proximity-front`/`#proximity-rear` are removed. `hud.updateSettings` hides `#proximity` when `sensorsOn` is false.

- [ ] **Step 1: Failing tests.** Illustration: `formatNearest(null,null)==='2.5m+'`. Front 0.62 and rear 1.4 give `'0.6m'`. `setSensorCar` colours only the lit zone, and band `stop` renders as `red`. In `ui.test.ts`, replace the front/rear panel tests (~439–541, ~700–720, ~905–917): `#proximity` is hidden until a sample. Readout text and class follow the nearest warning. `#sensor-announcement` still announces front and rear separately with the existing strings. No `.sensor-guidance` exists anywhere. `updateSettings({sensors:false})` hides `#proximity` even with a sample, and `true` shows it.
- [ ] **Step 2: Run** `npx vitest run src/ui/hud-illustrations.test.ts src/ui/ui.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Replace the two panels in `mountHud` (node list, `sensorPanels`, `updateSensors`) with the single node. Keep `selectMostSevereWarning` per end for the announcements. CSS: replace the `.proximity-warning` grid rules (~328–380 and the 768/390 media blocks) with a compact fixed-width card (car about 7rem wide, readout beside or under it). Update the mobile grid areas (`'front' 'rear'` becomes `'proximity'`) and the section comment near line 51. Delete `createSensorArc`/`setSensorArc` if nothing else uses them.
- [ ] **Step 4:** Update the browser specs: selectors `#proximity-front`/`#proximity-rear`/`.sensor-guidance` become `#proximity`, the `.proximity-warning` count 2 becomes 1, and assert the readout matches `/\d\.\dm|2\.5m\+/`. Run `npx vitest run src/ui`, then `npx playwright test tests/browser/driving.spec.ts -g proximity --trace off`. Expect PASS.
- [ ] **Step 5: Commit** `feat(hud): single sensors silhouette; drop permanent disclaimer (#89)`.

### Task 4: Full-screen hotkey and chip

**Files:** Create `src/ui/fullscreen.ts`. Modify `src/ui/quick-settings.ts`, `src/ui/hud.ts`, `src/app.ts`, `src/style.css`. Test: `src/ui/fullscreen.test.ts`, `src/ui/quick-settings.test.ts`, `src/ui/ui.test.ts`.

**Interfaces:**
- Produces: `toggleFullscreen(doc: Document): Promise<void>` (enters on `doc.documentElement` when `doc.fullscreenElement` is null, otherwise exits; always resolves, even if the API is missing or rejects). `bindQuickSettingKeys(target, onToggle, signal, onFullscreen?: () => void)`: `KeyV` calls `onFullscreen`, with the same guards as the other keys (no repeat, no modifiers, target focused). `QuickSettingsStrip.setFullscreen(active: boolean): void`, driving a chip `data-quick-setting="fullscreen"` labelled `vi.quickFullscreen` with key `V`, whose `data-active` equals the full-screen state.

- [ ] **Step 1: Failing tests.** fullscreen: with a stub document, it enters when none is active, exits when one is, and resolves without throwing when `requestFullscreen` is undefined or rejects. quick-settings: `KeyV` calls `onFullscreen` once. A HUD strip's `setFullscreen(true)` sets the chip's `data-active='true'`. ui.test: dispatching `fullscreenchange` on the document updates the HUD chip.
- [ ] **Step 2: Run** the three files. Expect FAIL.
- [ ] **Step 3: Implement.** `mountHud` adds a `fullscreenchange` listener (with `listeners.signal`) calling `quickSettings.setFullscreen(!!document.fullscreenElement)`, and initialises from the current state. `app.ts` passes `() => void toggleFullscreen(document)` as the fourth argument where `bindQuickSettingKeys` is called (~line 439).
- [ ] **Step 4: Run** the three files and `npx tsc --noEmit`. Expect PASS.
- [ ] **Step 5: Commit** `feat(hud): full-screen hotkey and chip (#89)`.

### Task 5: Quick-settings whitespace and telemetry icons

**Files:** Modify `src/ui/hud.ts`, `src/ui/hud-illustrations.ts` (icon builder), `src/style.css`. Test: `src/ui/ui.test.ts`, `src/ui/hud-illustrations.test.ts`, `tests/browser/driving.spec.ts` (~469).

**Interfaces:**
- Produces: `createHudIcon(name: 'parking-brake'|'throttle'|'brake'): SVGSVGElement` (24-unit viewBox, `aria-hidden`, `currentColor`).

- [ ] **Step 1: Failing tests.** Each pedal row `[data-pedal=…]` contains an `svg` icon and no `data-label` text. The meter keeps `aria-label` `vi.throttle` / `vi.brake`. `[data-telemetry="parking-brake"]` keeps `data-on` true/false, contains the parking-brake icon, has `aria-label` `Phanh tay: Bật|Tắt` (and a `title`), and no visible text label. Existing `'Phanh tay: Bật'` text expectations in unit and browser tests become `aria-label` checks.
- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts src/ui/hud-illustrations.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Icons: parking brake = circled "P", throttle = gas pedal, brake = brake pedal. Remove the `.pedal-label::before { content: attr(data-label) }` text and style the icons (about 16px, tinted ok/danger). Quick-settings strip CSS: find the source of the unused whitespace (`.quick-settings__tag`, the `max-width: min(45%, 32rem)` on `#session-controls`, padding/gaps) and tighten it so the panel hugs its chips. Verify by screenshot at 1280×720.
- [ ] **Step 4: Run** the unit tests and `npx playwright test tests/browser/driving.spec.ts -g parking --trace off`. Expect PASS.
- [ ] **Step 5: Commit** `feat(hud): icon telemetry and tighter quick-settings strip (#89)`.

### Task 6: Weather hint above the stack

**Files:** Modify `src/ui/hud.ts`, `src/style.css`. Test: `src/ui/ui.test.ts` (~593–630 and the corner-order test ~700), `tests/browser/weather.spec.ts` if it reads `.weather-hint`.

**Interfaces:** Produces element `#weather-hint` (class `hud-panel hud-hint weather-hint`, `role=status`), the first child of the bottom-left corner, hidden when empty and no longer inside `#telemetry`. The text and gamepad-variant logic is unchanged.

- [ ] **Step 1: Failing tests.** `#weather-hint` is a direct child of the bl corner, before `#proximity` and `#telemetry`, and not a descendant of `#telemetry`. It is hidden until `updateWeatherHint(key)` sets a key. The existing gamepad/pause wording tests pass against the new node. Browser (added to an existing weather spec): the `#telemetry` bounding box has the same top and height before and after the hint appears.
- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Create the node ahead of `proximity` in the corner list and remove the in-panel `weatherHintNode`. The mobile grid gets an extra `'hint'` area before `'proximity'`.
- [ ] **Step 4: Run** the unit tests and `npx playwright test tests/browser/weather.spec.ts --trace off`. Expect PASS.
- [ ] **Step 5: Commit** `feat(hud): weather hint sits above the HUD stack (#89)`.

### Task 7: Pause Menu cleanup

**Files:** Modify `src/ui/session-popups.ts`, `src/messages.ts`, `src/style.css`. Test: `src/ui/session-popups.test.ts` (~87, 138, 199–217), `tests/browser/driving.spec.ts` (~626–650 pause chip test), and any spec using `[data-car-lamp]`.

**Interfaces:** Produces in `controls()` a button `.pause-dock__controls-toggle` (`aria-expanded="true"` by default, `aria-controls` pointing at the guide wrapper, label `vi.controlsToggleHide` / `vi.controlsToggleShow`) that sets the guide wrapper `hidden`. `PauseDeps.carLamps` and the `lamps()`/`chips()` helpers are removed. Update `ShellView` and call sites in `screens.ts`/`app.ts` if they only fed the pause panel.

- [ ] **Step 1: Failing tests.** In the lesson, drive and contact-stop pause panels: no `[data-car-lamp]` and no `.quick-settings`/`[data-quick-setting]`. The guide toggle flips `aria-expanded` and hides/shows the guide. The input-source selector stays visible when the guide is hidden. Replace the pause-chip browser test with one where key **O** still toggles overhead and persists (the key half of the existing test).
- [ ] **Step 2: Run** `npx vitest run src/ui/session-popups.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** per Interfaces. Strings: `controlsToggleHide: 'Ẩn hướng dẫn điều khiển'`, `controlsToggleShow: 'Hiện hướng dẫn điều khiển'`. Remove the now-unused CSS (`.pause-dock__lamps`) and the `carLamps` plumbing; `tsc` finds leftovers.
- [ ] **Step 4: Run** `npx vitest run` (whole unit suite) and `npx tsc --noEmit`. Expect PASS.
- [ ] **Step 5: Commit** `feat(pause): collapsible controls guide; drop lamp and quick-setting buttons (#89)`.

### Task 8: Verify and prepare the PR

**Files:** Modify `tests/browser/affected-map.json` only if a spec was added.

- [ ] **Step 1:** Run `npm run test:affected`. Expect all green. Add the `full-tests` label to the PR if the script fell back to the full suite and you did not run it.
- [ ] **Step 2:** Run the app (`run` skill) and screenshot at 1280×720 and 390×800: silhouette in green/amber/red, sensors toggled off with R, V full screen, the hint on a night or rain map, and the Pause Menu with the guide hidden. Fix any visual defects found.
- [ ] **Step 3:** Open a draft PR "Improve HUD (#89)" that mirrors the repo PR template and closes #89.
