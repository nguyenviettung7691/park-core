# UI/UX Batch 04 — Device calibration popup and gamepad controls guide

Date: 2026-12-03
Parent issue: #8 · Batch issue: #41
Builds on: Batch 01 design system (#35/#36), Batch 02 main menu (#37/#38), Batch 03 shared popup
frame, Settings, Help and History (#39/#40).
Prototype: `ui-prototypes/04-device-calibration.html` on branch `ui-prototypes` (reference only;
never merged).

## Intent

The controller calibration popup is the last menu-side popup still on the pre-redesign plain
panel, and its two controller drawings are flat outlines. Learners who choose "Tay lái / gamepad"
also still see the keyboard guide everywhere ("Xem đầy đủ điều khiển", Help). Bring calibration
into the shared game-style popup frame with a clear sense of progress and a drawing that shows
exactly which control to move, and give gamepad / wheel users a guide that shows their controls.
The prototype shows the look; the app's calibration flow, steps, validation and copy stay
authoritative.

## Goals

- Calibration popup in the shared frame (`createPopupFrame` + `trapFocus`): device pill, progress
  bar, redrawn controller illustration with the current part highlighted, the step as a prompt
  banner, step controls in a styled fieldset, a collapsed "Vị trí đã lưu" checklist and the styled
  "Giá trị thiết bị" disclosure.
- Redrawn gamepad and wheel illustrations (`controller-illustrations.ts`) — glow on the active part,
  motion cues (wheel turns, stick arrow), a right stick on the gamepad, and highlight states for
  the optional look steps — shared by calibration and the new guide.
- A gamepad controls guide (`gamepad-guide.ts`): labelled controller diagram + the existing
  `vi.gamepadControls` text as a list with chip-styled control names. Help, Settings › Điều khiển
  and the main menu's "Xem đầy đủ điều khiển" show it instead of the keyboard guide when the input
  source is `gamepad`.
- Device setup rows (shared `inputControls`, used by the menu setup panel and Settings › Điều
  khiển): status lines as callouts, profile buttons as chips, calibrate as the primary action.
- Keep every existing step, guard, validation, saved data, hook, id and accessible name.

## Non-goals

- No change to the calibration state machine (sampling, profile / manual / look steps, thresholds,
  conflict rules, validation, saving, focus hand-offs), to `src/input/*`, or to stored data.
- No split of `calibration.ts` into logic and view modules (approach B, rejected below).
- No new devices, profiles or bindings; no change to the gamepad driving controls themselves.
- The pause screen's plain `controlsHelp` paragraph and the onboarding popup's gamepad card stay
  as they are (Batch 06 and Batch 01 own them).
- Benchmark, briefing, loading (Batch 05); HUD and in-session shortcuts (Batch 06).

## Anti-goals

- Prototype logic in the learner UI: "Mô phỏng nhận thao tác…" / "Mô phỏng nhả về trung tính"
  buttons, toasts ("Đã lưu hiệu chuẩn thiết bị thành công!", "Đã chọn hồ sơ mẫu…"), its 9 manual
  steps (the app's 9 are left / centre / right steering, released / pressed for each pedal, R, D),
  its axis 0–7 / button 0–16 limits (the app allows 0–63), its "Bắt đầu lại"/"Hiệu chuẩn lại từ
  đầu" for the profile path (the app has none), and its 0–6 "required" save rule.
- Drawing a look direction on a fixed face button (prototype: look-left = X, look-back = Y …).
  The learner presses any free button; the drawing highlights the face-button group as a whole.
- Calling profile verification "Hiệu chuẩn tự động" — it verifies a known profile's bindings, it
  does not auto-detect them.
- English labels in the learner UI ("LIVE TELEMETRY"); uppercase mono tags are fine only in
  Vietnamese.
- Claiming exact button positions for a manually calibrated device in the guide.
- `backdrop-filter` over the live or paused WebGL canvas.

## Constraints

- TypeScript + plain DOM; copy in `src/messages.ts` (`vi`); tokens and atoms in `src/ui/theme.css`;
  popup CSS in `src/style.css`. Reuse `.game-popup`, `.popup-*`, `.primary-action`,
  `.quiet-action`, `.accent-action`, `.callout` styles, `.keycap`, `.eyebrow`.
- Hooks tests rely on stay exactly (`tests/browser/lesson-driver.ts`, `phase-7.spec.ts`,
  `driving.spec.ts`, `ui.test.ts`, `app.test.ts`):
  - the calibration screen is a `main` with class `calibration` (plus `screen`), `role="dialog"`,
    `aria-modal="true"`, `aria-label` `vi.calibrationTitle`;
  - `[data-calibration-device]`, `[data-capture-progress]` (role status, text
    `${vi.capturedProgress}: n / total`), `[data-controller-illustration]` (a `figure`),
    `[data-calibration-step]` (tabIndex −1, `aria-live="polite"`, its text and `data-calibration-step`
    values unchanged), `[data-manual-controls]`, `[data-illustration-kind]`,
    `[data-calibration-capture]`, `[data-look-skip]`, `[data-manual-fallback]`, error `p[role=alert]`;
  - the manual step shows exactly one `fieldset` with the same `legend` text, the same labelled
    `select` / `input[type=number]` fields (min 0, max 63);
  - `details` for raw values stays closed by default with summary `vi.rawValues`; the new
    checklist must not be a second `details` matched by `.calibration details` — it is a
    `div` with a disclosure `button[aria-expanded]` (see below) so the existing
    `.calibration details` assertion still finds one element;
  - buttons keep accessible names `vi.captureCalibrationStep` / `vi.restartCalibration`,
    `vi.skipLookStep`, `vi.useManualCalibration`, `vi.saveCalibration`, `vi.cancel`;
  - the header close button uses `vi.popupClose` ("Đóng") and does what Cancel does (`onCancel`);
  - SVG keeps `role="img"`, `aria-label` (`vi.controllerIllustration — kind — part`),
    `data-controller-kind`, `data-highlighted-part`, and `[data-part]` groups with
    `data-active="true"` on the highlighted part.
  - Device setup: all ids and names listed in the Batch 03 design (`#input-source`,
    `#input-device`, `#discover-devices`, `#calibrate-device`, `#verify-saved-calibration`,
    `#profile-match-status`, `#look-buttons-notice`, `[data-controller-profile]`,
    `[data-suggested]`, `[data-profile-match-status]`, group `aria-label` `vi.controllerProfiles`).
- `trapFocus`'s focusable selector must skip `[hidden]` elements (calibration hides capture, skip
  and fallback). Today's popups have no hidden buttons, so this is safe for them.
- No test is skipped or deleted; assertions are updated, not removed.

## Approaches

Decided with the owner:

- **A — keep the logic in `calibration.ts`, rebuild its markup (chosen).** The state machine stays
  line-for-line; only element creation, placement, classes and the new progress / checklist /
  banner-state updates in `refresh()` change. Medium diff in a sensitive file, but every behaviour
  and the browser calibration helpers stay valid.
- **B — split into `calibration-state.ts` + `calibration-popup.ts`** like Batch 03's popups.
  Cleaner, but rewrites ~660 lines of timing-sensitive polling code the browser specs depend on
  for a visual change. Rejected.
- **C — CSS-only restyle.** Cannot add progress bar, checklist, banner states or new drawings.
  Rejected.
- **Gamepad guide — diagram + list (chosen)** over list-only: the issue asks for graphics that
  show the exact target.

## Calibration popup — behaviour and state rules

- **Frame.** `createPopupFrame(screen, { context, onClose: onCancel })`; `trapFocus(screen,
  onCancel)` replaces the inline keydown handler (Escape cancels, Tab wraps). The popup is
  centred in the screen layer like Settings (shell `min(100%, 780px)`, body scrolls, header fixed).
  Calibration can be opened over the paused preview (Settings › Điều khiển opened from pause →
  `#calibrate-device`; only a running preview or a contact pause blocks it), so `app.ts` passes
  the preview state to `mountCalibration` (new optional `paused` flag) and the screen gets
  `.preview-paused`, which applies the existing opaque, no-blur `.app-popup.preview-paused`
  override.
- **Context badge:** `vi.calibrationModeProfile` ("Xác minh hồ sơ") on the profile path,
  `vi.calibrationModeManual` ("Hiệu chuẩn thủ công") on the manual path; updates when switching to
  manual.
- **Heading block:** `h1` `vi.calibrationTitle`; subtitle `p` = the existing help text
  (`vi.profileVerificationHelp` / `vi.calibrationHelp`); device pill = `[data-calibration-device]`
  with a status dot (green when a pad is read without issue, amber otherwise) and the device id
  (or `vi.controllerDisconnected`) in mono, ellipsised with full text in `title`.
- **Error** `p[role=alert]` becomes a rose callout; it is visually hidden (`hidden`) while empty so
  no empty box shows, but stays in the DOM.
- **Progress card:** `[data-capture-progress]` text unchanged, plus a decorative bar
  (`aria-hidden`) whose fill = completed / total of the **required** steps (profile 6, manual 9).
  During and after the look steps the bar stays full; a second mono line shows
  `vi.lookStepsProgress` ("Nút nhìn: n / m", m = 4 profile, 5 manual incl. stick) only while look
  steps are active or done (builder's call on exact placement).
- **Illustration kind select** (manual path without profile): a labelled row "Kiểu minh họa thiết
  bị" with the styled select, as today hidden on the profile path.
- **Illustration** `figure[data-controller-illustration]` always visible (today it hides during look
  steps). Highlighted part: the step's part for required steps; `look` (face-button group, or the
  wheel's button cluster) during look-button steps; `look-stick` (gamepad right stick; on the wheel
  drawing it falls back to `look`) during the stick step; `steering` after completion with no
  highlight glow (`data-highlighted-part="none"`, builder's call on the attribute value as long as
  tests that read it are updated).
- **Instruction banner** `[data-calibration-step]`: purple banner normally; emerald "waiting"
  style while the profile path awaits release (`vi.profileRelease`); accent "complete" style
  when the instruction is `vi.manualCalibrationComplete`, `vi.profileVerificationComplete` or
  `vi.lookSetupComplete`. Style driven by a `data-tone` attribute set in `refresh()`.
- **Manual controls** `[data-manual-controls]`: the current step's fieldset as a bordered card with
  accent legend; label + control rows (label left, control right ≥ 640px, stacked below).
- **Actions** (order): capture (primary, full width, manual only) and skip (quiet, look steps only)
  in one row; then `vi.useManualCalibration` (outline-accent, profile only); then save (primary,
  disabled until valid); then cancel (quiet).
- **Checklist "Vị trí đã lưu"** (new, `vi.calibrationChecklist`): a disclosure
  `button[aria-expanded=false][aria-controls]` + list, collapsed by default, after the actions. One
  row per step of the current path — required steps (`PROFILE_STEPS` or `MANUAL_STEPS`, labelled
  with short labels) then look steps (`LOOK_BUTTON_STEPS`, + stick on manual). Row tag: "Đã ghi"
  (green) for completed, "Đang chờ" for the current, "Chờ" for later, "Đã bỏ qua" for skipped look
  steps; the current row is highlighted. For recorded look buttons the tag shows the bound index
  (`vi.button n`, or `vi.axis x / y` for the stick); required rows show no raw values. Built from
  the same counters `refresh()` already uses (`profileIndex`, `manualIndex`, `lookIndex`,
  `lookButtons`, `lookStick`) plus a new `skippedLook` set updated in `skipLookStep` and cleared in
  `resetLook`. Rebuilt only when its content key changes (as `renderIllustration` does).
- **Raw values** `details` (closed by default) restyled as an inset accordion; monitor `pre` in mono,
  wraps; no change to what it prints.
- **Focus.** Unchanged rules; initial focus as today. The frame close button is never the initial
  focus.

## Controller illustrations

`createControllerIllustration(kind, part)` keeps its signature, the `CalibrationPart` union gains
`'look' | 'look-stick'`, viewBox `0 0 380 215`. Ported from the prototype's SVGs with these
corrections:

- **Gamepad:** LT (`brake`) and RT (`throttle`) triggers with labels "LT · PHANH" / "RT · GA"
  (from `vi` keys), LB "R" (`reverse`) and RB "D" (`drive`) bumpers, left stick (`steering`), D-pad
  (decorative, labelled shifter in the guide), right stick (`look-stick`, new), four face buttons
  as one `look` group. Steering left/right: the stick shows an arrow to the side being asked
  (`direction` option: `'left' | 'right'` passed for the two steering steps; omitted otherwise).
- **Wheel:** three-spoke wheel (`steering`) that rotates −36° / +36° for left / right steps, brake
  and gas pedals (brake left, gas right, labels "PHANH" / "GA"), R and D buttons, a small button
  cluster on the hub as the `look` group.
- Active part: brighter stroke + glow filter + pulse animation (disabled under
  `prefers-reduced-motion`). Colours from theme tokens via CSS classes, not hard-coded hex where
  CSS can reach (SVG `fill`/`stroke` via classes on `[data-part]`).
- Filter ids are unique per instance (two drawings can be on screen: guide + nothing else today,
  but keep it safe).
- Signature becomes `createControllerIllustration(kind, part, options?)` where `options` may carry
  `direction` and `labels: boolean` (guide mode shows the callout labels; calibration does not).

## Gamepad controls guide

- `renderControlsFor(source, kind)` in `src/ui/controls-guide.ts` returns the keyboard guide for
  `keyboard` and the gamepad guide for `gamepad`. Call sites: `help-popup.ts`,
  `settings-popup.ts` (Điều khiển tab disclosure), `main-menu.ts` (disclosure). `kind` comes from
  a new `InputSetup.guideKind`, computed in `app.ts` `inputSetup()` (builder's call, from review —
  `matchedProfileId` alone shows a gamepad for an unmatched wheel): the matched profile's kind when
  there is one; else the selected device's saved calibration — `throttle.kind === 'axis'` →
  `'wheel'`, otherwise `'gamepad'` (profile templates follow this rule: wheels bind pedals as
  axes, gamepads as buttons); else `'gamepad'`. No stored data changes. Help and Settings get
  `input` passed from `screens.ts` (it already has `inputSetup()`); when `input` is missing the
  source falls back to `context.settings.inputSource` and the kind to `'gamepad'`.
- Gamepad guide (`src/ui/gamepad-guide.ts`, `renderGamepadGuide(kind)`): a `figure` with the
  illustration in guide mode (no active part) and labelled callouts. Gamepad drawing: Lái (left
  stick), Ga (RT), Phanh (LT), R / D (bumpers), D-pad: gạt số, Nút 0: phanh tay (on A, button 0 in
  the standard mapping), Nhìn quanh (right stick). Wheel drawing (builder's call, from review — a
  wheel's D-pad and button 0 have no known position): Lái, Ga, Phanh, R / D and Nhìn quanh (hub
  cluster) only; shifting and handbrake are left to the text list. A `figcaption`
  `vi.gamepadGuideCaption`
  ("Bố cục chuẩn. Nút R / D và nút nhìn có thể khác nếu đã hiệu chuẩn thủ công."). Below, a list
  of `vi.gamepadControls` split into lines the same way the keyboard guide splits text; tokens
  `D-pad`, `P / R / N / D`, `R / D`, `nút 0`, `Space`, `Q / E`, `F` become `kbd.keycap` chips (the
  `textContent` of the list equals `vi.gamepadControls`). Unknown tokens stay text.
- Help heading changes with the source: `vi.helpControlsHeading` ("Phím điều khiển") for
  keyboard, `vi.helpGamepadHeading` ("Điều khiển tay lái / gamepad") for gamepad.
- Learners who switch source see the other guide on the next redraw (screens already redraw on
  `select-input`).

## Device setup rows (`inputControls` in `screens.ts`)

Content, order, ids and actions unchanged. Visual only:

- `vi.deviceHelp`, `vi.savedCalibrationHelp` → muted helper notes.
- `#profile-match-status` → info callout when no match, accent callout when suggested.
- Profile buttons → chips; the suggested one shows a small "Gợi ý" tag (`vi.profileSuggestedTag`,
  `aria-hidden`; the match status already describes it via `aria-describedby`).
- `vi.controllerNeedsSetup` → info callout; `#look-buttons-notice` → warn callout (keeps role
  status).
- `#calibrate-device` → `.primary-action` full width; `#discover-devices` and
  `#verify-saved-calibration` → `.quiet-action` full width.

## Vietnamese copy

Reused unchanged: all calibration, profile, manual, look-step, error and device keys listed in
`messages.ts` today; `gamepadControls`, `controlsHelp`, `fullControls`, `popupClose`.

New keys:

| Key | Text |
|---|---|
| `calibrationModeProfile` | Xác minh hồ sơ |
| `calibrationModeManual` | Hiệu chuẩn thủ công |
| `calibrationChecklist` | Vị trí đã lưu |
| `checklistRecorded` | Đã ghi |
| `checklistCurrent` | Đang chờ |
| `checklistPending` | Chờ |
| `checklistSkipped` | Đã bỏ qua |
| `lookStepsProgress` | Nút nhìn |
| `checkSteeringLeft` | Vô lăng hết trái |
| `checkSteeringCenter` | Vô lăng chính giữa |
| `checkSteeringRight` | Vô lăng hết phải |
| `checkThrottleReleased` | Nhả ga |
| `checkThrottlePressed` | Nhấn hết ga |
| `checkBrakeReleased` | Nhả phanh |
| `checkBrakePressed` | Nhấn hết phanh |
| `checkReverse` | Nút số lùi R |
| `checkDrive` | Nút số tiến D |
| `checkLookLeft` | Nút liếc sang trái |
| `checkLookRight` | Nút liếc sang phải |
| `checkLookBack` | Nút nhìn ra sau |
| `checkRecenter` | Nút đưa góc nhìn về giữa |
| `checkLookStick` | Cần điều hướng bên phải |

(The profile path's throttle / brake rows reuse `checkThrottlePressed` / `checkBrakePressed`.)
| `illusBrakeTrigger` | LT · PHANH |
| `illusThrottleTrigger` | RT · GA |
| `illusBrakePedal` | PHANH |
| `illusThrottlePedal` | GA |
| `calibrationPartLook` | nút quan sát |
| `calibrationPartLookStick` | cần điều hướng bên phải |
| `guideSteer` | Lái |
| `guideShifter` | D-pad: gạt số |
| `guideHandbrake` | Nút 0: phanh tay |
| `guideLook` | Nhìn quanh |
| `gamepadGuideCaption` | Bố cục chuẩn. Nút R / D và nút nhìn có thể khác nếu đã hiệu chuẩn thủ công. |
| `helpGamepadHeading` | Điều khiển tay lái / gamepad |
| `profileSuggestedTag` | Gợi ý |

## Verification

- Unit tests: `controller-illustrations` (parts, active part, `look` / `look-stick`, wheel
  rotation per direction, unique filter ids, guide labels), `gamepad-guide` (chips, textContent
  equals `vi.gamepadControls`, kind follows matched profile), `controls-guide` (source switch),
  calibration (frame header, close = cancel, Escape = cancel, Tab wrap skips hidden buttons,
  progress bar fill, banner tones, checklist rows and tags incl. skipped, error callout hidden when
  empty, illustration visible during look steps), Help / Settings / main menu show the gamepad
  guide for `gamepad`.
- Existing `ui.test.ts` / `app.test.ts` calibration cases keep passing. Known update:
  `ui.test.ts` ~1031–1032 expects Tab from the last element to wrap to
  `[data-illustration-kind]`; with the frame it wraps to the header close button, as in Settings
  and Help (builder's call, from review — shared `trapFocus` behaviour is not changed). Any other
  change is an assertion update, never a removal.
- `npm test`, typecheck, build, assets:check; browser specs `phase-7`, `driving`,
  `lesson-completion`, `shell`, `phase-6`.
- Screenshots at 1440×900, 1024×768, 390×844, 360×740: profile verification (step 1, release
  state), manual (steering fieldset, pedal fieldset, look step), complete state, checklist open,
  error callout, gamepad guide in Help (gamepad and wheel), device setup panel. The full set is
  kept locally; only the README screenshot is committed to `docs/images/ui-batch-04/`.

## Left to the builder

Exact SVG coordinates and label positions; spacing; where the look progress line sits; the
`data-highlighted-part` value after completion; how the gamepad token pattern is written, as long
as the `textContent` rule holds; whether to show the checklist's look rows before the required
steps are done (default: yes, as "Chờ").
