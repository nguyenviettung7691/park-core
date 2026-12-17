# Secondary-feature controller mappings and Controls Guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gamepad and wheel learners can toggle seatbelt, hazard and ignition (R3 + D-pad chord on a standard pad; three new optional calibration buttons for wheels and other pads), and the Controls Guide and engine-off hint teach it (issue #100, task 3a of #90).

**Architecture:** A new pure resolver `switchBinding(cal, standardGamepad, claimed)` (next to `lampBinding`) decides, per switch, a calibrated button, the chord, or nothing. The input controller turns presses into the `toggle-seatbelt|hazard|ignition` actions the keyboard already emits, gives the chord priority over D-pad shifting/mirror tilt, and defers R3's recenter to release. Calibration gains three optional button steps; messages, illustrations, guide text and the HUD hint follow.

**Tech Stack:** TypeScript, Vitest (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-secondary-features-controls-design.md`

## Global Constraints
- No calibration version bump: `version: 3` records without the new keys stay valid and unchanged.
- Existing buttons keep their jobs; R3 alone still recenters (now on release, only when no chord D-pad press happened during the hold).
- Chord active iff: `pad.mapping === 'standard'`, no `reverseButton`/`driveButton`, D-pad (12-15) not claimed, and button 11 unclaimed or claimed only by `recenterButton`. D-pad Left (14) = seatbelt, Up (12) = hazard, Right (15) = ignition, Down (13) = nothing. A calibrated button replaces the chord for that switch only.
- UI copy is Vietnamese in `src/messages.ts`. CRLF files: edit with CRLF-aware tools. Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Browser specs wait on app state via `tests/browser/frames.ts`; run `npm run test:affected` before the PR.

## Review Focus
1. R3 tapped alone recenters once, on release; R3 + a chord direction never recenters, shifts a gear or tilts a mirror; recenter bound to another button is unaffected. (Task 2)
2. A D-pad direction already held when R3 goes down is inert until released; releasing R3 with a direction still held does not shift. (Task 2)
3. No chord when calibration claims the D-pad or R3 for another control, on wheels (R/D bound) or non-standard mappings. (Task 2)
4. A calibrated switch button toggles once per press and stays inert if held at a reset, like the lamp buttons. (Task 2)
5. Old saved calibrations, and a duplicate button index across the new keys, still validate. (Task 1)
6. The engine-off hint names the keyboard key, the chord or the calibrated button according to the last input source; the keyboard guide keycaps B, H, I without keycapping letters inside words. (Task 4)

---

### Task 1: Calibration keys and claimed buttons

**Files:**
- Modify: `src/contracts.ts` (`ControllerCalibration`), `src/input/calibration.ts` (`OPTIONAL_BUTTON_KEYS`), `src/input/lamp-buttons.ts` (`claimedButtons`)
- Test: `src/input/input.test.ts`, `src/input/lamp-buttons.test.ts`

**Interfaces:**
- Produces: `ControllerCalibration.seatbeltButton?/hazardButton?/ignitionButton?: number`; `OPTIONAL_BUTTON_KEYS` ends `…'wipersButton', 'seatbeltButton', 'hazardButton', 'ignitionButton'`; `claimedButtons` includes them.

- [ ] **Step 1: Write failing tests:** `validateCalibration` keeps the three buttons when valid and unique (alongside the others), drops one that duplicates an already-taken index, ignores non-indices, and returns an old record without them unchanged; `claimedButtons` contains each new button when set.
- [ ] **Step 2: Run** `npx vitest run src/input` — Expected: FAIL.
- [ ] **Step 3: Implement** the three optional fields, extend `OPTIONAL_BUTTON_KEYS`, and add the keys to `claimedButtons`. Run `npx tsc --noEmit`; the calibration UI's `BUTTON_STEPS … satisfies` will report the missing steps (Task 3 adds them): in this task add the three entries to `BUTTON_STEPS` with `part` values and message keys defined in Task 3's interface so it compiles, leaving the artwork and copy for Task 3.
- [ ] **Step 4: Run** `npx vitest run src/input src/ui && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(#100): seatbelt, hazard and ignition calibration buttons`.

### Task 2: Switch binding and controller chord

**Files:**
- Create: `src/input/switch-buttons.ts`, `src/input/switch-buttons.test.ts`
- Modify: `src/input/controller.ts`
- Test: `src/input/input.test.ts`

**Interfaces:**
- Consumes: Task 1 keys; `claimedButtons`; the keyboard's `toggle-seatbelt|hazard|ignition` actions.
- Produces: `CHORD_MODIFIER_BUTTON = 11`; `interface SwitchBinding { seatbelt: number | null; hazard: number | null; ignition: number | null; chord: boolean }`; `switchBinding(cal: ControllerCalibration, standardGamepad: boolean, claimed: ReadonlySet<number>): SwitchBinding` (a calibrated button is its own index; otherwise `null`; `chord` is the Global Constraints condition and says the chord serves every switch without a calibrated button); `CHORD_DIRECTIONS`: `{ 14: 'seatbelt', 12: 'hazard', 15: 'ignition' }`.

- [ ] **Step 1: Write failing tests** — `switch-buttons.test.ts`: the resolver for an Xbox profile (`chord` true, all `null`), a wheel (R/D bound → `chord` false), D-pad claimed → false, R3 claimed by another control → false but claimed by `recenterButton` only → true, non-standard mapping → false, calibrated buttons returned as indices. `input.test.ts` (Xbox calibration with `testGamepad`, following the lamp/recenter tests there): a calibrated seatbelt/hazard/ignition button enqueues its action once per press and not when held at a reset; with R3 down a fresh Left/Up/Right press emits seatbelt/hazard/ignition, Down emits nothing; while R3 is held a D-pad press neither shifts a gear nor tilts a selected mirror; a direction held before R3 went down is inert until released; releasing R3 with a direction held does not shift; R3 alone → `lookInput().recenter` true exactly once, on the release poll; R3 + a chord press → no recenter; recenter bound to another button still fires on press; with `ignitionButton` calibrated the Right chord does nothing but Left/Up still work.
- [ ] **Step 2: Run** `npx vitest run src/input` — Expected: FAIL.
- [ ] **Step 3: Implement** `switch-buttons.ts` per the interface. In `controller.ts`: extend `GamepadRead` with `switches: { seatbelt, hazard, ignition: boolean }` (calibrated buttons pressed), `chordHeld: boolean` (R3 pressed and `binding.chord`) and `switchBinding`; track edges for the three calibrated buttons in `gamepadEdges` (so a button held at a reset stays inert); in the D-pad loop, while `chordHeld` treat every pressed direction as inert (add to `dpadSuppressed` so it stays inert after R3 goes up) and, on a fresh press not held when R3 went down, emit the chord action for its direction when that switch has no calibrated button; defer recenter when `binding.chord && cal.recenterButton === CHORD_MODIFIER_BUTTON`: fire `look.recenter` on the poll R3 is released (only if it was pressed fresh, not at reset, and no chord action fired during the hold).
- [ ] **Step 4: Run** `npx vitest run src/input && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(#100): gamepad R3 chord and calibrated buttons for the secondary switches`.

### Task 3: Calibration steps, artwork and copy

**Files:**
- Modify: `src/ui/calibration.ts` (`BUTTON_STEPS`, `CHECK_LABELS`), `src/ui/controller-illustrations.ts` (`CalibrationPart`, `PART_LABELS`, both artworks), `src/messages.ts`
- Test: the existing calibration UI tests (find with `grep -ln "headlightsStep\|wipersStep" src/ui/*.test.ts`)

**Interfaces:**
- Consumes: Task 1 keys.
- Produces: steps `{ id: 'seatbelt'|'hazard'|'ignition', key: 'seatbeltButton'|…, message: 'seatbeltStep'|'hazardStep'|'ignitionStep', part: 'seatbelt'|'hazard'|'ignition' }` appended after `wipers`; messages `seatbeltStep`, `hazardStep`, `ignitionStep` (like `headlightsStep`: "Không bắt buộc: nhấn nút … , hoặc chọn Bỏ qua."), `checkSeatbelt` "Dây an toàn", `checkHazard` "Đèn khẩn cấp", `checkIgnition` "Khởi động động cơ", `calibrationPartSeatbelt` "nút dây an toàn", `calibrationPartHazard` "nút đèn khẩn cấp", `calibrationPartIgnition` "nút khởi động".

- [ ] **Step 1: Write failing tests** in the calibration UI tests: the optional steps include the three new ones after wipers; a step can be skipped and a pressed button is recorded under its key; the saved calibration contains the chosen buttons; the artwork has a `data-part` group for each new part in both the gamepad and wheel illustrations.
- [ ] **Step 2: Run** `npx vitest run src/ui` — Expected: FAIL.
- [ ] **Step 3: Implement** the step entries, `CHECK_LABELS` entries, the `CalibrationPart` values with labels, a `data-part` group per new part in both artworks (reuse free button positions; the wheel art reuses the pause/mirror row like headlights/wipers do), and the messages above.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(#100): calibration steps for the secondary switches`.

### Task 4: Controls Guide, captions and engine-off hint

**Files:**
- Modify: `src/messages.ts` (`controlsHelp`, `gamepadControls`, `wheelGuideCaption`, `gamepadGuideCaption`, hint keys), `src/ui/controls-guide.ts` (`KEY_PATTERN`), `src/ui/gamepad-guide.ts` (`GAMEPAD_TOKENS`), `src/ui/hud.ts`, `src/app.ts`
- Test: `src/ui/controls-guide.test.ts`, `src/ui/ui.test.ts`

**Interfaces:**
- Consumes: `switchBinding`.
- Produces: `controlsHelp` gains "B: dây an toàn; H: đèn khẩn cấp; I: khởi động/tắt động cơ;"; `gamepadControls` gains "Giữ R3 rồi bấm D-pad Trái: dây an toàn, Lên: đèn khẩn cấp, Phải: khởi động/tắt động cơ (hoặc nút đã gán khi hiệu chuẩn);"; both captions mention the new calibrated buttons / the chord; `HudApi.setSwitchButtons(binding: SwitchBinding | null): void`; messages `engineOffHintChord` ("Động cơ tắt: giữ R3 rồi bấm D-pad Phải để khởi động") and `engineOffHintPad` ("Động cơ tắt: nhấn nút khởi động đã gán để khởi động"); the hint chooses by `hintSource` and the binding (gamepad + calibrated ignition → pad hint; gamepad + chord → chord hint; otherwise the keyboard `engineOffHint`).

- [ ] **Step 1: Write failing tests:** keyboard guide keycaps B, H and I (and still only the intended keycaps; no keycap inside Vietnamese words); gamepad guide text names R3 and the three directions; the HUD shows `engineOffHintChord` with a chord binding and gamepad source, `engineOffHintPad` with a calibrated ignition button, `engineOffHint` for keyboard or no binding, and returns to the weather hint when the engine starts.
- [ ] **Step 2: Run** `npx vitest run src/ui` — Expected: FAIL.
- [ ] **Step 3: Implement** the copy, regex additions (`B`, `H`, `I` in `KEY_PATTERN`; `R3` is already a gamepad token; add `D-pad Trái/Lên/Phải` tokens only if needed to keep them plain), `setSwitchButtons` in the HUD (called from `onWeatherHint` in `src/app.ts` beside `setLampButtons`, with `switchBinding(active, pad.mapping === 'standard', claimedButtons(active))`) and the hint selection in `renderWeatherHint`.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(#100): Controls Guide and engine-off hint for the secondary switches`.

### Task 5: Browser spec and PR

**Files:**
- Create: `tests/browser/controller-switches.spec.ts`
- Modify: `tests/browser/affected-map.json` (register the spec under the entries for `src/input/**`, `src/ui/**`)

**Interfaces:**
- Consumes: Tasks 1-4; the `window.testPad` pattern in `tests/browser/driving.spec.ts`.

- [ ] **Step 1: Write the spec** following the gamepad journey in `driving.spec.ts`: with a calibrated Xbox mock pad in a drive, hold R3 and press D-pad Left, Up, Right and assert the seatbelt lamp, hazard lamp and `data-ignition` on the HUD change as for B/H/I, that the gear did not change during the chord, and that the engine-off hint names the chord; assert R3 alone still recenters the view.
- [ ] **Step 2: Run** `npx playwright test controller-switches --trace off` — Expected: PASS. Then `npm run test:affected` — Expected: exit 0.
- [ ] **Step 3: Commit, push, open a draft PR** "Secondary features: gamepad/wheel mappings and Controls Guide (#100)" with body "Closes #100 · Part of #90", bind it with the ccd_pr tools. Note that lesson checklist labels still name keyboard keys and that haptics are #101.
