# Gamepad / Wheel Button Mappings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give gamepads the Xbox default layout for signals, the look buttons, recenter, pause and mirror mode. Put those buttons in calibration on gamepads and wheels, migrate old gamepad setups automatically, and show gamepad and wheel art wherever controls are explained.

**Architecture:** `ControllerCalibration` moves to version 3. It gains four optional buttons, and R/D become an optional pair. The validator upgrades v1/v2 records and migrates old Xbox/8BitDo defaults. The input controller turns the new buttons into the actions the keyboard already uses (`set-indicator`, `pause`, mirror cycle, D-pad as mirror tilt). The calibration screen, illustrations, onboarding and guides follow.

**Tech Stack:** TypeScript, Vite, Vitest (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-gamepad-button-mappings-design.md`

## Global Constraints

- Xbox defaults (standard mapping): A 0 = parking brake (fixed), B 1 = look right, X 2 = look left, Y 3 = look back, LB 4 = left signal, RB 5 = right signal, LT 6 / RT 7 = brake / throttle, View 8 = pause, Menu 9 = mirror mode, R3 11 = recenter, D-pad 12–15 = gear stick / mirror tilt in mirror mode. Right stick axes 2/3 = look stick (unchanged).
- Every bound button is unique. Button 0 is always reserved.
- R/D are required for wheels and absent for gamepads (new setups). Older records with R/D stay valid.
- Gamepad signals use the same `set-indicator` toggle as Q / E. Gamepad pause enqueues the existing `{ type: 'pause' }` action.
- The gamepad pause button never resumes; resume stays a click.
- UI copy is Vietnamese, in `src/messages.ts` (`vi`). Button names in copy: `LB`, `RB`, `A`, `B`, `X`, `Y`, `View (Back)`, `Menu (Start)`, `R3`.
- Run `npm run typecheck` and `npm test` green at the end of every task. Commit per task, each message ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and referencing `(#43)`.

## Review Focus

- A saved Xbox setup whose player captured custom look buttons (for example look left = 3): migration must keep 3 and must not put the default Y (3) on look back as well. → Task 1 test `migration keeps captured look buttons and skips taken defaults`.
- Pressing Menu while the car is moving: a blocked notice, with no mirror selected and no D-pad hijack, so the D-pad still shifts. → Task 2 test `mirror button while not allowed raises blocked and D-pad still shifts`.
- A D-pad button still held when mirror mode ends must not fire a `shift` on the next poll. → Task 2 test `D-pad held across mirror deselect stays inert until released`.
- During profile verification, pressing View to bind pause must not pause anything and must advance the step. → Task 4 test `pause step binds the pressed button`.
- A wheel record (axis pedals, R=4/D=5) whose id contains "xbox" must never migrate. → Task 1 test `never migrates axis-pedal records`.

---

### Task 1: Calibration v3, profile defaults and migration

**Files:**
- Modify: `src/contracts.ts` (`ControllerCalibration`)
- Modify: `src/input/calibration.ts` (`validateCalibration`)
- Modify: `src/input/profiles.ts` (`gamepadCalibration`, new `XBOX_BUTTONS` export)
- Modify: `src/storage/persistence.ts` (nothing needed if `copyCalibration` spreads; verify it does)
- Test: `src/input/input.test.ts` (`describe('calibration')`, `describe('controller profiles')`)

**Interfaces:**
- Produces:
  - `ControllerCalibration`: `version: 3`; `reverseButton?: number`; `driveButton?: number`; new optional `indicatorLeftButton`, `indicatorRightButton`, `pauseButton`, `mirrorButton` (all `number`). Existing look/recenter/lookStick fields are unchanged.
  - `export const XBOX_BUTTONS` in `profiles.ts`: `{ lookRightButton: 1, lookLeftButton: 2, lookBackButton: 3, indicatorLeftButton: 4, indicatorRightButton: 5, pauseButton: 8, mirrorButton: 9, recenterButton: 11 } as const`.
  - `export const OPTIONAL_BUTTON_KEYS` in `calibration.ts`, in this priority order: `['indicatorLeftButton', 'indicatorRightButton', 'lookLeftButton', 'lookRightButton', 'lookBackButton', 'recenterButton', 'pauseButton', 'mirrorButton'] as const`, and `export type OptionalButtonKey`.
  - `validateCalibration(value: unknown): ControllerCalibration | null` always returns version 3.

- [ ] **Step 1: Write failing tests** in `describe('calibration')`:
  - `upgrades v2 to v3 keeping R/D` (a wheel record → `version: 3`, R/D kept, no new fields).
  - `accepts v3 without R/D and rejects only one of the pair` (`{...v3, reverseButton: 4}` without drive → `null`).
  - `keeps the optional buttons and drops later clashes in priority order` (`indicatorLeftButton: 2, lookLeftButton: 2` → keeps indicator, drops look; `pauseButton: 0` dropped).
  - `migrates old Xbox defaults` (deviceId `'Xbox Wireless Controller (Series X) (STANDARD GAMEPAD Vendor: 045e)'`, v2, button pedals 7/6, R 4, D 5, no look fields → `version: 3`, no `reverseButton`/`driveButton`, and every `XBOX_BUTTONS` entry present).
  - `migrates 8BitDo Ultimate 2C defaults the same way`.
  - `migration keeps captured look buttons and skips taken defaults` (`lookLeftButton: 3` → kept 3; `lookBackButton` absent, because default 3 is taken; the others filled).
  - `does not migrate unknown pads or non-default R/D` (id `'Generic USB pad'` → R/D kept; Xbox id with R 2 / D 3 → R/D kept, no defaults added).
  - `never migrates axis-pedal records` (Xbox id, axis pedals, R 4 / D 5 → R/D kept).
  - In `describe('controller profiles')`: `gamepad profiles bind the Xbox layout without R/D` (`calibrationForProfile('xbox-series-x', id)` has every `XBOX_BUTTONS` field and no R/D; wheel profiles still have R 4 / D 5 and no new fields).

- [ ] **Step 2: Run** `npx vitest run src/input/input.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**
  - In `contracts.ts`, update the type as in Interfaces.
  - In `validateCalibration`, accept versions 1–3. R/D must be both valid indices and distinct, or both absent. Reserve 0, R/D and button pedals, then take `OPTIONAL_BUTTON_KEYS` in order, skipping clashes (generalise today's `LOOK_BUTTON_KEYS` loop).
  - Migration runs before reservation, only for input version 1/2, when all of these hold: `findControllerProfile({ id: deviceId, mapping: 'standard' })?.kind === 'gamepad'`, throttle `{kind:'button', index:7}`, brake `{kind:'button', index:6}`, R 4, D 5. It then drops R/D, and for each `XBOX_BUTTONS` key that is unset and whose index is not already used, sets the default.
  - In `gamepadCalibration()`, drop R/D and spread `XBOX_BUTTONS`. `calibrationForProfile` already spreads.
  - Fix existing `version: 2` expectations across tests (`grep -rn "version: 2" src tests`) to 3.

- [ ] **Step 4: Run** `npm run typecheck`, then `npm test`. Expected: PASS. Type errors where `reverseButton` / `driveButton` are read as required (controller.ts, calibration UI) are fixed minimally here (`?? undefined` guards); the real behaviour comes in Tasks 2 and 4.

- [ ] **Step 5: Commit** `feat(input): calibration v3 with Xbox defaults and legacy migration (#43)`.

### Task 2: Input controller — signals, pause, mirror button, D-pad mirror tilt

**Files:**
- Modify: `src/input/controller.ts`
- Test: `src/input/input.test.ts` (`describe('gamepad source')`)

**Interfaces:**
- Consumes: Task 1 fields.
- Produces: no new exports. `poll()` now emits `set-indicator` and `pause` from gamepad edges. `mirrorInput()` reflects the gamepad mirror button and D-pad tilt.

- [ ] **Step 1: Write failing tests** (use a v3 gamepad calibration from `calibrationForProfile('xbox-series-x', id)` and 16-button pads):
  - `LB and RB toggle signals like Q / E` (LB edge → `{set-indicator, left}`; second LB edge → `off`; RB while left → `right`).
  - `View emits one pause per press` (held over two polls → one `{type:'pause'}`).
  - `Menu cycles mirrors when allowed` (`setMirrorAdjustAllowed(true)`; three edges → selected `left`, `right`, `rear`; fourth → `null`).
  - `mirror button while not allowed raises blocked and D-pad still shifts` (`mirrorInput().blocked === true` once; D-pad up edge → `{shift, up}`).
  - `D-pad tilts the selected mirror instead of shifting` (left selected, hold 12 → `intent` `{yaw:0, pitch:1}`, no `shift` action; hold 14 → `yaw:-1`).
  - `D-pad held across mirror deselect stays inert until released` (hold 13 while selected, deselect with Menu, next poll → no `shift`; release then press → `shift down`).
  - `R/D fire only when bound` (v3 gamepad, buttons 4/5 → only `set-indicator`, never `request-gear`; a wheel calibration keeps `request-gear`).
  - `the claimed set includes new buttons` (a calibration binding `mirrorButton: 12` disables D-pad shifting).

- [ ] **Step 2: Run** `npx vitest run src/input/input.test.ts`. Expected: the new tests FAIL.

- [ ] **Step 3: Implement.**
  - Extend `GamepadRead` with `indicatorLeft`, `indicatorRight`, `pause` and `mirror` booleans, and `gamepadEdges` likewise.
  - Rising edges: signals call the same toggle as `indicatorKeys` (`indicatorIntent === x ? 'off' : x`); pause pushes `{ type: 'pause' }`; mirror runs the M logic (`mirrorAllowed ? selectNextMirror() : mirrorBlocked = true`).
  - While `mirrorSelected !== null`, D-pad buttons do not produce `shift`. Track them in a `mirrorDpad` held set that `mirrorInput()` adds to the yaw/pitch sum, with the same up/down/left/right meaning as `mirrorArrows`.
  - On `deselectMirror()`, mark held D-pad buttons as suppressed, so their edge is ignored until a released poll is seen.
  - R/D read `undefined` when unbound (not a `controllerControlsMissing` issue).
  - Add the new indices to `claimed`.

- [ ] **Step 4: Run** `npm run typecheck`, then `npm test`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(input): gamepad signals, pause and mirror mode (#43)`.

### Task 3: Controller illustrations — Xbox-lettered gamepad, wheel extra buttons

**Files:**
- Modify: `src/ui/controller-illustrations.ts`, `src/messages.ts`, `src/style.css` (only if new classes are needed)
- Test: `src/ui/controller-illustrations.test.ts`

**Interfaces:**
- Produces: `CalibrationPart` adds `'signal-left' | 'signal-right' | 'recenter' | 'pause' | 'mirror'`. Each gets a `PART_LABELS` entry. The gamepad no longer has `reverse` / `drive` parts. A request for them on a gamepad falls back to idle highlighting `none`.
- New `vi` keys: `calibrationPartSignalLeft: 'nút xi-nhan trái'`, `calibrationPartSignalRight: 'nút xi-nhan phải'`, `calibrationPartRecenter: 'nút đưa góc nhìn về giữa'`, `calibrationPartPause: 'nút tạm dừng'`, `calibrationPartMirror: 'nút chỉnh gương'`, `guideSignals: 'LB / RB: xi-nhan'`, `guidePauseMirror: 'View: tạm dừng · Menu: gương'`, `guideRecenter: 'R3: về giữa'`, `guideLookFace: 'X / Y / B: liếc'`, `guideWheelExtras: 'Nút xi-nhan, tạm dừng, gương: gán khi hiệu chuẩn'`. Change `guideHandbrake` to `'A: phanh tay'`.

- [ ] **Step 1: Write failing tests:**
  - `gamepad draws Xbox parts`: for each of `signal-left` / `signal-right` / `look` / `recenter` / `pause` / `mirror`, `[data-part]` exists. Face texts include `A`, `B`, `X`, `Y`. The `look` part holds exactly 3 face circles (X, Y, B), and A is `data-part="handbrake"` decor.
  - `gamepad has no R/D parts`.
  - `wheel keeps R/D and adds signal/pause/mirror parts`.
  - `highlighting a new part sets data-active` (each new part, both kinds; `recenter` on the wheel highlights `look`).
  - `guide mode shows the new callouts` (texts `vi.guideSignals`, `vi.guidePauseMirror`, `vi.guideRecenter` for the gamepad; `vi.guideWheelExtras` for the wheel).

- [ ] **Step 2: Run** `npx vitest run src/ui/controller-illustrations.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** in the existing 380×215 viewBox and `ci-*` classes. On the gamepad: LB/RB as bumper rects with ←/→ glyphs; View/Menu as two small rounded rects between the sticks; R3 as a ring around the look stick (`data-part="recenter"`); face buttons lettered. On the wheel: three small hub buttons. The `R / D` callout is removed from the gamepad.

- [ ] **Step 4: Run** `npm run typecheck`, then `npm test`. Expected: PASS (update any older snapshot-like expectations naming R/D on the gamepad).

- [ ] **Step 5: Commit** `feat(ui): Xbox-layout gamepad and wheel button illustrations (#43)`.

### Task 4: Calibration screen — R/D for wheels only, eight optional button steps

**Files:**
- Modify: `src/ui/calibration.ts`, `src/messages.ts`
- Test: `src/ui/ui.test.ts` (the calibration describe; find it with `grep -n "mountCalibration" src/ui/*.test.ts`)

**Interfaces:**
- Consumes: `OPTIONAL_BUTTON_KEYS` / `OptionalButtonKey` (Task 1), the new `CalibrationPart`s (Task 3), `XBOX_BUTTONS` (Task 1).
- Produces: `LOOK_BUTTON_STEPS` becomes `BUTTON_STEPS`, with one step per `OPTIONAL_BUTTON_KEYS` entry: ids `signal-left`, `signal-right`, `look-left`, `look-right`, `look-back`, `recenter`, `pause`, `mirror`, each with a part and a message.
- New `vi` keys:
  - Step prompts, used when there is no default: `signalLeftStep: 'Không bắt buộc: nhấn nút bật xi-nhan trái, hoặc chọn Bỏ qua.'`, `signalRightStep: 'Không bắt buộc: nhấn nút bật xi-nhan phải, hoặc chọn Bỏ qua.'`, `pauseStep: 'Không bắt buộc: nhấn nút tạm dừng, hoặc chọn Bỏ qua.'`, `mirrorStep: 'Không bắt buộc: nhấn nút vào chế độ chỉnh gương, hoặc chọn Bỏ qua.'`.
  - Defaults prompt template: `defaultButtonStep: 'Nhấn {button} để xác nhận, hoặc nhấn nút khác để đổi. Bỏ qua: giữ {button}.'`. Button names come from `XBOX_BUTTON_NAMES: Record<OptionalButtonKey, string>` = `{ indicatorLeftButton: 'LB', indicatorRightButton: 'RB', lookLeftButton: 'X', lookRightButton: 'B', lookBackButton: 'Y', recenterButton: 'R3', pauseButton: 'View (Back)', mirrorButton: 'Menu (Start)' }`, exported from `profiles.ts`.
  - Checklist labels: `checkSignalLeft: 'Nút xi-nhan trái'`, `checkSignalRight: 'Nút xi-nhan phải'`, `checkPause: 'Nút tạm dừng'`, `checkMirror: 'Nút chỉnh gương'`.
  - Rejection: `buttonDpadReserved: 'Các nút D-pad dành cho cần số và chỉnh gương. Hãy chọn nút khác.'`.
  - Remove "Nên tránh dùng các nút D-pad…" from the look prompts and `profileReverse` / `profileDrive`.
  - `lookSetupComplete` becomes `'Đã xong phần nút tuỳ chọn. Có thể lưu hiệu chuẩn.'`.

- [ ] **Step 1: Write failing tests:**
  - `gamepad profile verifies steering and pedals only` (Xbox profile: the checklist has no `reverse` / `drive`, and the progress shows `/ 4`).
  - `wheel profile still requires R/D` (G29: `/ 6`).
  - `manual gamepad kind skips R/D; wheel kind requires them` (`[data-illustration-kind]` = gamepad → 7 manual steps; wheel → 9).
  - `profile optional steps name the default and Skip keeps it` (Xbox: the first optional instruction contains `LB`; Skip ×8; Save → `onComplete` value equals the profile defaults).
  - `pressing another free button rebinds` (at `signal-left`, press 10 → `indicatorLeftButton: 10`).
  - `pause step binds the pressed button` (at `pause`, press 8 → advances; `onComplete` has `pauseButton: 8`; no other side effect).
  - `rejects D-pad buttons on a standard pad` (press 12 → `vi.buttonDpadReserved`, no advance); `allows them on a non-standard pad`.
  - `manual Skip leaves the button unbound` (manual gamepad: skip all → no new fields).
  - The checklist lists all eight optional rows (+ `look-stick` on the manual path).

- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `PROFILE_STEPS` / `MANUAL_STEPS` filter out R/D unless the kind is `'wheel'` (the profile kind, or `manualKind` on the manual path; changing the kind select calls `clearManual()`).
  - Optional-step state is `Partial<Record<OptionalButtonKey, number>>`. On the profile path it is seeded from the profile calibration's optional fields, and Skip leaves the seed. On the manual path it starts empty.
  - The conflict check adds D-pad 12–15 when `pad.mapping === 'standard'`. `baseCalibration()` emits R/D only for wheels.

- [ ] **Step 4: Run** `npm run typecheck`, then `npm test`. Expected: PASS. Then update `tests/browser/driving.spec.ts` › `explicit calibration…`. Its manual setup now runs as gamepad kind, so: drop the two R/D captures, skip the 8 optional steps and the look stick, and shift to D with the D-pad (`setButton(page, 15/13…)` along the P→D path while braking) instead of button 5. Run `npx playwright test tests/browser/driving.spec.ts -g "explicit calibration"`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(calibration): optional signal, look, pause and mirror steps; R/D for wheels only (#43)`.

### Task 5: Onboarding gamepad art and gamepad / wheel switch in guides

**Files:**
- Modify: `src/ui/onboarding-illustrations.ts`, `src/ui/onboarding.ts`, `src/ui/gamepad-guide.ts`, `src/messages.ts`, `src/style.css`
- Test: `src/ui/onboarding-illustrations.test.ts`, `src/ui/onboarding.test.ts`, `src/ui/gamepad-guide.test.ts`

**Interfaces:**
- Consumes: `guideKindFor` (exists), `createControllerIllustration` (Task 3).
- Produces:
  - `createGamepadIllustration()` now draws an Xbox-style pad (onboarding visual language, viewBox `0 0 480 335`), with `aria-label` `vi.tutorialGamepadArt`. `createWheelIllustration()` is the old function, renamed and updated: `aria-label` `vi.tutorialWheelArt`, `zeroBrake` label → `'Nút 0: Phanh tay'` stays, and the card title stays.
  - `renderKindSwitch(current: GuideKind, onChange: (kind: GuideKind) => void, signal?: AbortSignal): HTMLDivElement`, in `gamepad-guide.ts`: two `button`s with `data-guide-kind="gamepad|wheel"` and `aria-pressed`, class `device-switch device-switch--small`, labelled `vi.gamepadIllustration` / `vi.wheelIllustration`, group `aria-label` `vi.illustrationKindLabel`.
  - `renderGamepadGuide(kind)` keeps its signature and adds the switch under the figure, which swaps the figure in place.
  - Onboarding step 2 (`step === 1`, non-keyboard): the art shows `input?.guideKind ?? 'gamepad'` with the same switch. The switch lives in local closure state and is not persisted.
- New `vi` keys: `tutorialGamepadArt: 'Sơ đồ tay cầm kiểu Xbox'`, `tutorialWheelArt: 'Sơ đồ vô lăng và bàn đạp'`, `illustrationKindLabel: 'Xem sơ đồ'`. The gamepad card labels in `LABELS`: `padCard: 'TAY CẦM · BỐ CỤC XBOX'`, `signalsLbRb: 'LB / RB: Xi-nhan'`, `lookXyb: 'X / Y / B: Liếc trái / sau / phải'`, `recenterR3: 'R3: Về giữa'`, `viewPause: 'View: Tạm dừng'`, `menuMirror: 'Menu: Gương (D-pad chỉnh)'`, `aBrake: 'A: Phanh tay'`, `triggers: 'LT: Phanh · RT: Ga'`.

- [ ] **Step 1: Write failing tests:**
  - `createGamepadIllustration draws the Xbox pad`: its text contains every new `LABELS` value above and no `'VÔ LĂNG'`.
  - `createWheelIllustration keeps the wheel card`.
  - `onboarding step 2 shows gamepad art by default with a switch to wheel` (render step 2 with `inputSource: 'gamepad'` and no guideKind; the art's aria-label is `vi.tutorialGamepadArt`; click `[data-guide-kind="wheel"]` → `vi.tutorialWheelArt`, and `aria-pressed` flips).
  - `onboarding starts on the wheel when guideKind is wheel`.
  - `guide switch swaps the controller figure` (`renderGamepadGuide('wheel')` → `[data-controller-kind="wheel"]`; click gamepad → `"gamepad"`).

- [ ] **Step 2: Run** `npx vitest run src/ui/onboarding-illustrations.test.ts src/ui/onboarding.test.ts src/ui/gamepad-guide.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement** with the existing `svgRoot` / `text` / `mono` / `sans` helpers and the purple palette. Style `.device-switch--small` from the existing `.device-switch`.

- [ ] **Step 4: Run** `npm run typecheck`, then `npm test`. Expected: PASS.

- [ ] **Step 5: Commit** `feat(onboarding): gamepad art and gamepad/wheel switch in guides (#43)`.

### Task 6: Copy, README and end-to-end gamepad test

**Files:**
- Modify: `src/messages.ts`, `src/ui/gamepad-guide.ts` (`GAMEPAD_TOKENS`), `README.md`
- Create test in: `tests/browser/driving.spec.ts`
- Test: `src/ui/gamepad-guide.test.ts`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write failing tests:**
  - `gamepad guide keycaps the Xbox tokens`: `renderGamepadControls()` has `kbd` for `LB / RB`, `X`, `Y`, `B`, `A`, `R3`, `View`, `Menu` and `D-pad`.
  - Browser test `Xbox pad signals, pauses and adjusts a mirror without the keyboard`:
    1. Inject a 17-button standard pad with id `'Xbox Wireless Controller (Series X) (STANDARD GAMEPAD)'` and axes `[0,0,0,0]`.
    2. Verify the profile (follow the existing profile-verification browser test for the select and steering flow), then Skip all optional steps and Save.
    3. Start free driving. LB press → the telemetry/HUD indicator shows left.
    4. Hold A for the parking brake, then Menu → mirror notice `vi.mirrorAdjustLeft`. Hold D-pad up for 300 ms → no gear change in telemetry. Menu ×3 → `vi.mirrorAdjustDone`.
    5. View → the pause panel is visible (`Tiếp tục lái thử`).

- [ ] **Step 2: Run** `npx vitest run src/ui/gamepad-guide.test.ts`, then `npx playwright test tests/browser/driving.spec.ts -g "Xbox pad"`. Expected: FAIL.

- [ ] **Step 3: Implement the copy.**
  - `gamepadControls`: `'Dùng trục lái và bàn đạp đã hiệu chuẩn (LT: phanh, RT: ga). Giữ phanh và dùng D-pad để gạt cần số theo rãnh; A: phanh tay; LB / RB: xi-nhan; X / Y / B: liếc trái / nhìn ra sau / liếc phải; R3: đưa góc nhìn về giữa; View: tạm dừng (bấm chuột để tiếp tục); Menu: chọn gương, sau đó D-pad chỉnh gương (khi xe đã dừng, ở số P hoặc kéo phanh tay). Vô lăng: nút R / D gạt số; các nút xi-nhan, tạm dừng, gương gán khi hiệu chuẩn. Nếu D-pad không gạt số, giữ phanh và dùng phím mũi tên. Phím bàn phím vẫn dùng được: F: xác nhận khi đã dừng hẳn; C: đổi góc nhìn; O: camera 360°; T: quỹ đạo; N: âm thanh; Escape: tạm dừng.'`
  - `tutorialGamepadControls`: `'Giữ phanh và dùng D-pad để gạt cần số; A: phanh tay; LB / RB: xi-nhan; X / Y / B: liếc; View: tạm dừng; Menu: gương. Vô lăng dùng nút R / D. Xem đầy đủ trong Trợ giúp.'`
  - `gamepadGuideCaption`: `'Bố cục Xbox chuẩn. Các nút có thể khác nếu đã hiệu chuẩn thủ công.'`
  - `tutorialGamepadCaption`: `'Tay cầm Xbox: dùng ngay. Vô lăng: hiệu chuẩn để gán nút.'`
  - Extend `GAMEPAD_TOKENS` with `LB \/ RB|X \/ Y \/ B|R3|View|Menu` and standalone `[ABXY]` (same lookarounds).
  - README controls section: add a gamepad table matching the Global Constraints.

- [ ] **Step 4: Run** `npm run typecheck`, `npm test` and `npm run test:browser`. Expected: all PASS.

- [ ] **Step 5: Commit** `docs(controls): Xbox gamepad copy, README and end-to-end test (#43)`.
