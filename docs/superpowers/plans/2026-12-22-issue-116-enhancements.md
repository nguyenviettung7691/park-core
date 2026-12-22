# Issue #116 Enhancements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Less HUD and pause-menu clutter, a pause button that also resumes, NPC collisions that stop free drive, and rain that stays outside the car.

**Architecture:** UI items edit the existing HUD, screen and briefing modules. The pause button is watched by a small module that the app runs only while its pause menu is open. Rain drops and wipers move from a 2D canvas to meshes on the windscreen pane read from the vehicle model; the same panes bound the cabin that rain streaks skip.

**Tech Stack:** TypeScript, three.js 0.187, cannon-es, vitest (jsdom), Playwright.

**Spec:** docs/superpowers/specs/2026-12-22-issue-116-enhancements-design.md

## Global Constraints

- No GLB changes. No new dependencies.
- Free drive gains no curb, bounds or tipping failure.
- Drop build-up (12/s x rain, cap 150), wiper cycle (1 s) and blade sweep stay as they are.
- Vietnamese UI copy lives in `src/messages.ts`.
- Before the PR: `npm run typecheck`, `npm test`, `npm run test:affected`.

## Review Focus

- Pause button still held from the press that paused: must not resume at once (Task 3).
- Pause button pressed with a pedal held: stays paused; a later fresh press works (Task 3).
- Pause button pressed while the window has no focus: ignored (Task 3).
- NPC contact in the same step as a wall contact: one stop, one wall notice (Task 4).
- Vehicle model without glazing (stand-in assets): no drops, no crash (Task 5).

---

### Task 1: HUD signal text, tip width, briefing icons

**Files:** Modify `src/ui/hud.ts`, `src/ui/session-prepare.ts`, `src/style.css`, `src/messages.ts`; tests `src/ui/ui.test.ts`, `src/ui/session-prepare.test.ts`, `tests/browser/driving.spec.ts`, `tests/browser/weather.spec.ts`.

**Interfaces:** `prepareIcon(name)` also accepts every `TimeOfDay` and `Weather` id.

- [ ] Failing tests: with `indicator: 'right'`, `[data-telemetry="indicator"]` is null, the right lamp has `data-on="true"` and `#telemetry` text lacks "Xi-nhan"; every one of the 12 ids gives `prepareIcon` markup that is non-empty and unique; each briefing `.meta-chip` contains `svg.action-icon`. Browser: `#weather-hint` width equals `#telemetry` width.
- [ ] Run them: fail.
- [ ] Remove the `indicator` field, its CSS and the unused `indicatorLeft`/`indicatorRight` messages. Add the 12 icons to `ICONS`, prepend to both meta chips, share the chip icon size rule. Make `.hud-corner--bl` fit its content and `#weather-hint` `width: 0; min-width: 100%`.
- [ ] Run `npx vitest run src/ui`: pass. Commit.

### Task 2: Short device panel in the pause menu

**Files:** Modify `src/ui/screens.ts`; test `src/ui/ui.test.ts`.

**Interfaces:** `inputControls(parent, compact = false)` inside `mountScreen`; the pause panel passes `true`.

- [ ] Failing test: paused with a gamepad that is not ready and has a saved calibration: `#input-source`, `#input-device`, `#calibrate-device`, `#verify-saved-calibration` and the needs-setup callout exist; `.helper-note`, `#profile-match-status`, `[data-controller-profile]`, `#discover-devices`, `#look-buttons-notice` do not. When ready, neither callout nor verify button. Settings and the main menu keep everything (existing tests).
- [ ] Run: fail. Implement. Run `npx vitest run src/ui src/app.test.ts`: pass. Commit.

### Task 3: Pause button resumes

**Files:** Create `src/input/pause-button.ts`, `src/input/pause-button.test.ts`; modify `src/app.ts`; tests `src/app.test.ts`, `tests/browser/driving.spec.ts`.

**Interfaces:** `createPauseButtonWatch(pressed: () => boolean | null, onPress: () => void): { setActive(active: boolean): void }`. `pressed` returns null when it cannot be read. Polls once per animation frame while active; each activation needs a release before a press counts; `setActive(true)` twice does not restart it.

- [ ] Failing unit tests: held at activation does nothing until released then pressed; one press fires once; null disarms; inactive never fires and cancels its frame.
- [ ] Failing app tests: a paused free drive and a paused lesson resume on a fresh press of the calibrated `pauseButton`; no resume after `onPaused('contact')`, with Settings open, on a recap, with keyboard input, or while `document.hasFocus()` is false; when `resume()` returns false the menu stays and the next fresh press retries.
- [ ] Run: fail. Implement; `drawScreen` sets the watch active. Its press dispatches `{ type: 'resume' }`. Stop it on app dispose.
- [ ] Browser: in the Xbox journey, press 8 pauses, press 8 again resumes (`#telemetry` visible, pointer locked).
- [ ] Run `npx vitest run src/input src/app.test.ts`: pass. Commit.

### Task 4: NPC contact stops free drive

**Files:** Modify `src/render/preview.ts`, `src/app.ts`, `src/runtime-types.ts`, `src/ui/screens.ts`, `src/ui/session-popups.ts`, `src/messages.ts`, `docs/tech-design.md`; tests `src/render/preview.test.ts`, `src/app.test.ts`, `src/ui/session-popups.test.ts`.

**Interfaces:** `PreviewEvents.onPaused(reason, contactWith?: ActorKind)`; `ShellView.contactWith?: ActorKind | null`; `PauseVariant` drive gains `contactWith?: ActorKind | null`; `contactStopKey(contactWith)` returns `contactStop | contactStopCar | contactStopPedestrian`.

Copy: `contactStopCar` "Xe đã va chạm với xe khác. Đặt lại xe hoặc quay lại menu."; `contactStopPedestrian` "Xe đã va chạm với người đi bộ. Đặt lại xe hoặc quay lại menu."

- [ ] Failing tests: a free drive whose car overlaps an NPC car, and one with a walker, call `onPaused('contact', kind)` once, give the matching notice, request no more frames, and `resume()` returns false; a wall contact in the same step gives only `contactStop`; the panel shows the matching text with Reset and no Resume; the status pill is danger-toned.
- [ ] Run: fail. Implement. Queue the impact sound in both modes.
- [ ] Run `npx vitest run src/render src/app.test.ts src/ui src/world`: pass. Commit.

### Task 5: Rain outside the cabin

**Files:** Create `src/render/cabin-glass.ts`, `src/render/windscreen-scene.ts` with tests; modify `src/render/windscreen.ts` (drop the canvas overlay), `src/render/weather-scene.ts`, `src/render/preview.ts`; tests `windscreen.test.ts`, `weather-scene.test.ts`, `preview.test.ts`.

**Interfaces:**
- `readGlassPanes(vehicle: Object3D): GlassPane[]`: the quads of `StaticWindowFaces`, corners in vehicle-local metres; `[]` when absent.
- `windscreenPane(panes): GlassPane | null`: the pane with the most forward (lowest) mean z, ordered `bottomLeft, bottomRight, topRight, topLeft` (left is -x).
- `createCabinVolume(profile, panes): { crossedBy(a: Vector3, b: Vector3): boolean }`: body box cut by every pane's plane.
- `createWindscreenScene(vehicle, pane | null): { update(state: DropsState): void; beforeView(camera: Camera): void; dispose(): void }`: instanced discs and blade quads; visible only for `driver-camera`.
- `clipBlade(blade, angleRad): [Point, Point] | null`: blade clipped to the unit glass square.

- [ ] Failing tests: both shipped GLBs give a windscreen whose corners are x ±0.6..0.8 and lean back toward the top; every drop matrix lies within the pane and 4 mm inside it; mid-cycle blade vertices stay on the pane; parked blades draw nothing; hidden for the mirror, overhead and chase cameras; no pane means nothing added; a streak through the cabin is collapsed while one over the bonnet, one beside the car and all streaks far away keep their length, also with the car turned.
- [ ] Run: fail. Implement. Remove `createWindscreenOverlay`.
- [ ] Run `npx vitest run src/render`: pass. Commit.

### Task 6: Verify

- [ ] Screenshots in a storm, driver view ahead and sideways, wipers on, both cars; pause menu with a pad; briefing.
- [ ] `npm run typecheck && npm test && npm run build`, then `npm run test:affected` (installed Chrome through a git-ignored config if the bundled browser is missing).
- [ ] Review the whole diff, push, open the PR.
