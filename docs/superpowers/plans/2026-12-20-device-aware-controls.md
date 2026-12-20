# Device-aware controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every on-screen control reference (guide pages, lesson steps, checklist, HUD hints, mirror and acknowledge messages) names the control for the player's current device: keyboard, gamepad or wheel.

**Architecture:** A pure binding table resolves `(action, DeviceContext)` to a label. A formatter expands `{action}` tokens in message templates to plain text or keycap DOM. A small context store, fed from `app.ts`, tells renderers the current device; the HUD and screens re-render when it changes. Device is the saved Input source setting, with wheel versus gamepad from the matched profile, else calibration (existing `guideKindFor`).

**Tech Stack:** TypeScript, DOM without a framework, Vitest (unit), Playwright (browser).

**Spec:** `docs/superpowers/specs/2026-12-20-device-aware-controls-design.md`

## Global Constraints

- "Current device" is the saved Input source setting (`settings.inputSource`: keyboard | gamepad); gamepad vs wheel from `guideKindFor(matchedProfile?.kind, calibration)`. No live last-used-device switching.
- Gear letters (`(D)`, `(R)`, `P→D`) in lessons and stage captions are gear names, not keys: leave untouched.
- Copy stays Vietnamese (`vi` in `src/messages.ts`); no new locale.
- Keyboard-only actions (acknowledge `F`, and view toggles `C`, `O`, `T`, `N`, `R`, `V`) keep their key on every device, shown as the key plus "(bàn phím)".
- Wheel buttons are labelled `nút N` (N = the calibrated button index); a wheel action with no assigned button shows its keyboard key with "(bàn phím)". (Refines the spec's "nút đã gán" wording: an unassigned button is not "assigned".)
- No change to controls behaviour, calibration, or persistence.
- Before a PR run `npm run test:affected`; a new browser spec must be added to `tests/browser/affected-map.json` (a unit test fails until it is). Browser specs wait on the app via `tests/browser/frames.ts` helpers, not the clock.
- Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A wheel with a calibration that assigns few or no optional buttons: every action still renders a sensible label (keyboard fallback), never `undefined` or `nút undefined`.
2. A gamepad where L3 or R3 is claimed by another binding (`lampBinding`/`switchBinding` return nulls): hints must not name L3 or the chord.
3. Switching Input source (or controller) while a lesson step is on screen: the open step, checklist and hint text update without reload.
4. A template with an unknown `{token}`: fails a unit test over all of `vi`, not at runtime for the player; literal text with no tokens passes through unchanged.
5. Plain-text output (aria, status, SVG `<text>`) contains no markup and no keycap-only glyphs; SVG and aria text still read naturally.

---

## File Structure

- Create `src/input/bindings.ts`: `ControlAction`, `DeviceContext`, `ControlLabel`, `KEYBOARD_BINDINGS`, `controlLabel`.
- Create `src/ui/control-text.ts`: token formatter (`formatControls`, `renderControls`) and the device-context store (`setDeviceContext`, `getDeviceContext`, `onDeviceContextChange`).
- Create `src/ui/controls-lines.ts`: the guide's template lines per device kind.
- Modify `src/messages.ts`: key-bearing strings become templates; per-device hint variants removed.
- Modify `src/input/controller.ts`: key codes for single-key actions come from `KEYBOARD_BINDINGS`.
- Modify `src/ui/controls-guide.ts`, `gamepad-guide.ts`, `token-list.ts`, `onboarding.ts`, `help-popup.ts`, `main-menu.ts`, `settings-popup.ts`, `screens.ts`, `hud.ts`, `render/preview.ts`, `app.ts`: use the formatter and the context store.
- Tests: `src/input/bindings.test.ts`, `src/ui/control-text.test.ts`, `src/ui/controls-lines.test.ts`, update existing `controls-guide.test.ts`, `gamepad-guide.test.ts`, `onboarding.test.ts`, `ui.test.ts`; browser spec `tests/browser/device-controls.spec.ts`.

---

### Task 1: Binding table and labels

**Files:**
- Create: `src/input/bindings.ts`
- Test: `src/input/bindings.test.ts`
- Modify: `src/input/controller.ts`

**Interfaces:**
- Consumes: `LampBinding`, `L3_BUTTON` (`./lamp-buttons`); `SwitchBinding`, `CHORD_DIRECTIONS` (`./switch-buttons`); `XBOX_BUTTON_NAMES` (`./profiles`); `ControllerCalibration`, `InputSource` (`../contracts`); `GuideKind` (`../ui/gamepad-guide`).
- Produces:
  - `type ControlAction = 'throttle' | 'brake' | 'steer' | 'gearShift' | 'handbrake' | 'indicatorLeft' | 'indicatorRight' | 'lookLeft' | 'lookRight' | 'lookBack' | 'recenter' | 'pause' | 'mirror' | 'headlights' | 'wipers' | 'seatbelt' | 'hazard' | 'ignition' | 'acknowledge' | 'cameraView' | 'camera360' | 'trajectory' | 'sound' | 'sensors' | 'fullscreen'`
  - `interface DeviceContext { source: InputSource; kind: GuideKind; calibration: ControllerCalibration | null; lamps: LampBinding | null; switches: SwitchBinding | null }`
  - `interface ControlLabel { text: string; caps: readonly string[]; keyboardOnly: boolean }` (`text` is plain text including any "(bàn phím)" note; `caps` are the keycap strings, a chord is two caps)
  - `const KEYBOARD_BINDINGS: Readonly<Record<ControlAction, { code: string; label: string }>>` (e.g. seatbelt `{ code: 'KeyB', label: 'B' }`, handbrake `{ code: 'Space', label: 'Space' }`, pause `{ code: 'Escape', label: 'Escape' }`)
  - `function controlLabel(action: ControlAction, ctx: DeviceContext): ControlLabel`
  - `const KEYBOARD_NOTE = '(bàn phím)'`

- [ ] **Step 1: Write the failing tests** in `src/input/bindings.test.ts`, one `describe` per device. Assertions (use `calibrationForProfile` from `./profiles` and `lampBinding`/`switchBinding` to build contexts):
  - keyboard: `controlLabel('seatbelt', kb).caps` equals `['B']`, `keyboardOnly` false; `handbrake` → `['Space']`; `acknowledge` → `['F']`.
  - gamepad (xbox profile calibration, `lamps` from `lampBinding(cal, true, claimedButtons(cal))`, `switches` from `switchBinding`): `handbrake` → `['A']`; `indicatorLeft` → `['LB']`; `headlights` → `['L3']`; `wipers` → text contains `giữ L3`; `seatbelt` → caps `['R3', 'D-pad Trái']`, `hazard` → `['R3', 'D-pad Lên']`, `ignition` → `['R3', 'D-pad Phải']`; `acknowledge` → `keyboardOnly` true, text `F (bàn phím)`.
  - gamepad with `ignitionButton: 9` calibrated: `ignition` → caps `['nút 9']`; with L3 claimed (headlights null): `headlights` → keyboard `L` with note.
  - wheel (g29 profile): `indicatorLeft` with `indicatorLeftButton: 3` → `['nút 3']`; an action whose button is unassigned (`seatbelt`, no `seatbeltButton`) → keyboard `B` with note; `gearShift` text mentions `R / D`.
  - every `ControlAction` yields a non-empty `text` for all three contexts (loop).
  - a test per keyboard code in `KEYBOARD_BINDINGS` that has a controller event (seatbelt, hazard, ignition, headlights, wipers, acknowledge, handbrake, mirror): dispatch `KeyboardEvent` through the existing helper in `src/input/input.test.ts` and assert the matching event type, so table and controller cannot drift.
- [ ] **Step 2: Run** `npx vitest run src/input/bindings.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `bindings.ts` per the signatures above. Gamepad rules, in order: Xbox name from `XBOX_BUTTON_NAMES`/fixed (`handbrake` `A`, `throttle` `RT`, `brake` `LT`) when the calibrated index equals the profile default or none is set; `lamps`/`switches` bindings override (index equal to `L3_BUTTON` → `L3`, other index → `nút N`, `null` with chord → R3 + D-pad direction from `CHORD_DIRECTIONS`, otherwise keyboard fallback). Wheel: `nút N` from the calibration's matching `OptionalButtonKey`, else keyboard fallback. Keyboard-only actions and fallbacks append `KEYBOARD_NOTE` to `text`.
- [ ] **Step 4: Replace** the literal key codes for single-key actions in `controller.ts` `onKeyDown` (`KeyM, KeyF, KeyL, KeyK, KeyB, KeyH, KeyI, Space`) with lookups of `KEYBOARD_BINDINGS[...].code`; behaviour identical.
- [ ] **Step 5: Run** `npx vitest run src/input` — expect PASS.
- [ ] **Step 6: Commit** `git add src/input/bindings.ts src/input/bindings.test.ts src/input/controller.ts && git commit -m "Add device-aware control bindings (#102)"`.

---

### Task 2: Token formatter and device-context store

**Files:**
- Create: `src/ui/control-text.ts`
- Test: `src/ui/control-text.test.ts`

**Interfaces:**
- Consumes: `controlLabel`, `ControlAction`, `DeviceContext` (Task 1).
- Produces:
  - `function formatControls(template: string, ctx?: DeviceContext): string` — replaces each `{action}` with `controlLabel(action, ctx).text`; `ctx` defaults to the store's current context.
  - `function renderControls(template: string, ctx?: DeviceContext): DocumentFragment` — same, but each cap becomes `<kbd class="keycap">`, a chord's caps joined by a `" + "` text node, a keyboard note appended as plain text.
  - `function setDeviceContext(ctx: DeviceContext): void`, `function getDeviceContext(): DeviceContext`, `function onDeviceContextChange(listener: () => void, signal?: AbortSignal): void` (listeners fire only when the context's source, kind, or resolved labels change).
  - `const DEFAULT_DEVICE_CONTEXT: DeviceContext` (keyboard).
  - `function controlTokens(template: string): string[]` (the action names a template uses; throws `RangeError` on an unknown action).

- [ ] **Step 1: Write failing tests**: `formatControls('Thắt dây an toàn ({seatbelt})', kb)` is `'Thắt dây an toàn (B)'`; gamepad context gives `'Thắt dây an toàn (R3 + D-pad Trái)'`; text without tokens returns unchanged; `renderControls` for a gamepad chord yields two `kbd.keycap` elements and `textContent` equals the plain `formatControls` output; unknown `{nope}` throws `RangeError`; `onDeviceContextChange` listener fires once when `setDeviceContext` changes source and not when called with an equal context; aborted signal removes the listener. `formatControls` output for every action in all three contexts contains no `<` or `>` and no empty parentheses. Also a scan test: every string value in `vi` passes `controlTokens` without throwing.
- [ ] **Step 2: Run** `npx vitest run src/ui/control-text.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** with a single `/\{([A-Za-z0-9]+)\}/g` token pattern; the store is module state compared by a derived key string.
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** `git add src/ui/control-text.ts src/ui/control-text.test.ts && git commit -m "Add control text formatter and device context (#102)"`.

---

### Task 3: Feed the device context from the app

**Files:**
- Modify: `src/app.ts` (inputSetup area ~line 235, and the calls to `hud.updateSettings` at ~141, 964, 1007, 1039, 1054)
- Modify: `src/ui/hud.ts`
- Test: `src/app.test.ts`, `src/ui/ui.test.ts`

**Interfaces:**
- Consumes: `setDeviceContext`, `onDeviceContextChange` (Task 2); `lampBinding`, `switchBinding`, `claimedButtons`.
- Produces: `app.ts` calls `setDeviceContext` whenever `inputSetup()` inputs change (source, gamepad index, device list, calibration, profile) and on startup; HUD re-renders lesson card and weather/engine hint on `onDeviceContextChange`. `Hud.setLampButtons` and `Hud.setSwitchButtons` stay for now (removed in Task 6).

- [ ] **Step 1: Write failing tests**: in `src/app.test.ts`, with the existing harness, selecting the Gamepad input source with a calibrated pad makes `getDeviceContext().source === 'gamepad'` and `kind` match the profile; switching back gives keyboard. In `src/ui/ui.test.ts`, a mounted HUD showing a lesson step re-renders its text after `setDeviceContext` changes (assert on the DOM text, using a string that already contains a token only after Task 5; for now assert the re-render count via the `Hud` interface by checking the step card element is replaced).
- [ ] **Step 2: Run** `npx vitest run src/app.test.ts src/ui/ui.test.ts` — expect the new tests FAIL.
- [ ] **Step 3: Implement**: a `refreshDeviceContext()` in `app.ts` that builds `DeviceContext` from `context.settings.inputSource`, `guideKindFor(...)`, the active calibration and `lampBinding`/`switchBinding` (standard-mapping check as the controller does), called wherever `inputSetup()` state changes. HUD subscribes once in its constructor with its dispose `AbortSignal` and calls `renderLesson()` and `renderWeatherHint()`.
- [ ] **Step 4: Run** the same command plus `npm run typecheck` — expect PASS.
- [ ] **Step 5: Commit** `git add src/app.ts src/ui/hud.ts src/app.test.ts src/ui/ui.test.ts && git commit -m "Feed device context to the HUD (#102)"`.

---

### Task 4: Guide screens and onboarding use the table

**Files:**
- Create: `src/ui/controls-lines.ts`
- Modify: `src/ui/controls-guide.ts`, `gamepad-guide.ts`, `token-list.ts`, `onboarding.ts`, `help-popup.ts`, `main-menu.ts`, `settings-popup.ts`, `screens.ts`, `src/messages.ts`
- Test: `src/ui/controls-lines.test.ts`; update `controls-guide.test.ts`, `gamepad-guide.test.ts`, `onboarding.test.ts`, `ui.test.ts`, `main-menu.test.ts`, `settings-popup.test.ts`, `help-popup.test.ts`

**Interfaces:**
- Consumes: `renderControls`, `formatControls` (Task 2).
- Produces: `function controlsLines(kind: 'keyboard' | GuideKind): readonly string[]` — template lines (e.g. `'{handbrake}: phanh tay'`, `'{indicatorLeft} / {indicatorRight}: xi-nhan'`); `renderControlsFor(source, kind)` keeps its signature and builds the list with `renderControls`; `renderGamepadControls` and `renderControlsGuide` keep their exports but delegate; onboarding's short summary (`tutorialGamepadControls`, `keyboardExtra`, `keyboardGear`) uses the same templates.

- [ ] **Step 1: Write failing tests** in `controls-lines.test.ts`: for each of keyboard / gamepad / wheel, every line's tokens resolve (`controlTokens`), each device's rendered guide contains the label of `seatbelt`, `hazard`, `ignition`, `mirror`, `pause`, `handbrake` for that device (gamepad shows `R3`, keyboard shows `B`, wheel shows `nút N` or the keyboard note), and the keyboard list still contains the movement keys `W`, `S`, `A`, `D` and the arrow/gear line `P→D`. Update the existing guide tests' expectations to the new output; the gamepad/wheel switch (`renderKindSwitch`) tests stay unchanged.
- [ ] **Step 2: Run** `npx vitest run src/ui/controls-lines.test.ts src/ui/controls-guide.test.ts src/ui/gamepad-guide.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `controls-lines.ts` from the content of `controlsHelp`, `gamepadControls`, `wheelGuideCaption`, `keyboardExtra`, `keyboardGear`, `tutorialGamepadControls` in `messages.ts`, replacing each hard-coded key with its `{action}` token and leaving non-key tokens (`P→D`, arrows, `LT`/`RT`, `W A S D` movement) as device-structural text. Remove the `KEY_PATTERN` and `GAMEPAD_TOKENS` regex scraping; `renderTokenList` becomes a plain list builder. Remove the now-unused strings from `messages.ts`.
- [ ] **Step 4: Run** `npx vitest run src/ui` and `npm run typecheck` — expect PASS.
- [ ] **Step 5: Commit** `git add -A src/ui src/messages.ts && git commit -m "Build guide screens from the binding table (#102)"`.

---

### Task 5: Lesson, checklist, hint, mirror and acknowledge text

**Files:**
- Modify: `src/messages.ts`, `src/ui/hud.ts`, `src/ui/screens.ts`, `src/render/preview.ts`, `src/ui/onboarding.ts`, and any other consumer found by the grep in Step 1
- Test: `src/ui/ui.test.ts`, `src/lessons/*.test.ts` that assert the old strings, `src/render/preview.test.ts`

**Interfaces:**
- Consumes: `formatControls`, `renderControls` (Task 2).
- Produces: templated strings. Conversions (key → token): `lessonSurveySpace`, `lessonSignalRight`, `lessonAssessPillars`, `lessonRecallApproach` `(B)` → `({seatbelt})`; `lessonSetParallelHazard`, `lessonAdaptPosition`, `lessonAlignAtKerb`, `lessonAlignInBay`, `lessonReverseAndAlign` `(H)` → `({hazard})`; `(I)` in `lessonPullIntoLayBy`, `lessonAlignAtKerb`, `lessonEnterAngledBay`, `lessonSecureVehicle`, `lessonReverseIntoBay`, `lessonAlignInBay`, `lessonCorrectAlignment`, `lessonPauseAndCheck`, `lessonReverseAndAlign` → `({ignition})`; `checkItemSeatbeltOn/Off` `{seatbelt}`, `checkItemHazardOn/Off` `{hazard}`, `checkItemIgnitionOn/Off` `{ignition}`, `checkItemAcknowledge` `Nhấn {acknowledge} xác nhận`; `acknowledgeHint` `nhấn {acknowledge}`; `mirrorAdjustLeft/Right/Rear` `nhấn {mirror}` (drop the hard-coded "M hoặc Menu"); `tutorialReadyCaption` and `tutorialReadyCopy` `{pause}`; `headlightsHint` `({headlights})`, `wipersHint` `({wipers})`, `engineOffHint` `nhấn {ignition} để khởi động`. Gear letters in `menuStageCaption*` and lessons are untouched.

- [ ] **Step 1: Find every consumer.** Run Grep for `vi\[` and for each key above under `src`; list the render sites (HUD step instruction, checklist item labels, acknowledge hint in `hud.ts:327` and `screens.ts:291`, mirror messages via `preview.ts`, onboarding tutorial caption, SVG text in `onboarding-illustrations.ts`, attempt summary/session popups). Every site that displays one of these keys must go through `formatControls` (plain text) or `renderControls` (DOM).
- [ ] **Step 2: Write failing tests**: with a keyboard context the HUD current step shows `(B)` for a seatbelt step and checklist label `Thắt dây an toàn (B)`; after `setDeviceContext` to a gamepad context it shows `(R3 + D-pad Trái)`; acknowledge hint shows `F (bàn phím)` on gamepad; headlights hint on gamepad with L3 free names `L3`, with L3 claimed names the keyboard `L (bàn phím)`; `mirrorAdjustLeft` on gamepad names the calibrated mirror button; `scan` test: no string in `vi` outside `menuStageCaption*` and guide lines contains a bare standalone single capital key letter in parentheses other than gear letters `(D)`/`(R)` (guards against reintroducing hard-coded keys).
- [ ] **Step 3: Run** `npx vitest run src/ui src/lessons src/render/preview.test.ts` — expect new tests FAIL.
- [ ] **Step 4: Implement** the string conversions and route each consumer found in Step 1 through the formatter. In `hud.ts` delete `gamepadHint`, `engineOffKey`, `hintSource`, and the stored `lampButtons`/`switchButtons` state; `renderWeatherHint` becomes `formatControls(vi[key])`. Delete `headlightsHintGamepad`, `wipersHintGamepad`, `headlightsHintKey`, `wipersHintKey`, `engineOffHintChord`, `engineOffHintPad` from `messages.ts`; remove `Hud.setLampButtons`/`setSwitchButtons` and their `app.ts` call sites (the context store now carries the bindings). Update old-string assertions in existing tests.
- [ ] **Step 5: Run** `npx vitest run` over the touched areas and `npm run typecheck` — expect PASS.
- [ ] **Step 6: Commit** `git add -A src && git commit -m "Name controls per device in lessons, checklist and hints (#102)"`.

---

### Task 6: Browser spec and final verification

**Files:**
- Create: `tests/browser/device-controls.spec.ts`
- Modify: `tests/browser/affected-map.json`, `AGENTS.md` only if a rule changed (it should not)

**Interfaces:**
- Consumes: helpers in `tests/browser/frames.ts`; the existing fake-gamepad helper used by other specs (see `src/test/gamepad.ts` and browser specs that calibrate a pad).

- [ ] **Step 1: Write the spec**: start a lesson with the keyboard source and assert a step card shows `(B)`; open settings, switch Input source to gamepad with the fake calibrated pad, assert the same step shows the gamepad label (`R3`); open Help and assert the guide shows the gamepad figure and gamepad labels; switch back and assert `B` returns. Wait on the app (helpers), not the clock.
- [ ] **Step 2: Register** the spec in `tests/browser/affected-map.json` mapped to `src/ui/**`, `src/input/**`, `src/messages.ts`.
- [ ] **Step 3: Run** `npx playwright test tests/browser/device-controls.spec.ts --trace off` — expect PASS.
- [ ] **Step 4: Run** `npm run typecheck` and `npm run test:affected` — expect PASS. If the script falls back to the full suite, note it in the PR and add the `full-tests` label.
- [ ] **Step 5: Commit** `git add tests/browser && git commit -m "Browser spec: device-aware controls (#102)"`.
