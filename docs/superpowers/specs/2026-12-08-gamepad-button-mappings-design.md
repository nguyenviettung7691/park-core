# Gamepad / Wheel Button Mappings Design (issue #43)

Issue: https://github.com/nguyenviettung7691/park-core/issues/43

## Intent

A learner on a gamepad can drive and shift with the controller, but signals, the
look buttons, pause and mirror adjustment still need the keyboard. The gamepad
should cover every common driving action with the standard Xbox layout as the
default. Calibration should cover the same buttons, and gamepad art should sit
beside the wheel art wherever controls are explained. That way gamepad players
never have to reach for the keyboard mid-lesson.

## Decisions made in the conversation

1. **Xbox default layout** (W3C standard mapping indices):

   | Button | Index | Action |
   |---|---|---|
   | A | 0 | Parking brake (fixed, unchanged) |
   | B | 1 | Look right |
   | X | 2 | Look left |
   | Y | 3 | Look back |
   | LB | 4 | Left signal (was R) |
   | RB | 5 | Right signal (was D) |
   | LT / RT | 6 / 7 | Brake / throttle (unchanged) |
   | View ("Select/Back") | 8 | Pause (like Escape) |
   | Menu ("Start") | 9 | Mirror adjust mode (like M) |
   | R3 (right stick press) | 11 | Recenter camera |
   | D-pad | 12–15 | Gear stick; tilts the selected mirror while in mirror mode |

2. **Approach A: every new button is part of the saved controller setup.**
   `ControllerCalibration` gains optional `indicatorLeftButton`,
   `indicatorRightButton`, `pauseButton` and `mirrorButton`, beside the existing
   optional `lookLeftButton`, `lookRightButton`, `lookBackButton` and
   `recenterButton`. The Xbox and 8BitDo profiles fill in the table above.
   Approaches B (hard-code standard indices, like the D-pad) and C (a mix) were
   rejected. B misses the issue's "missing in the calibration step" request and
   does nothing on non-standard pads or wheels. C wires buttons two ways and
   leaves wheels without pause or mirror buttons.
3. **R / D buttons:** required for wheels as today, optional for gamepads. The
   gamepad profiles no longer bind them.
4. **Saved setups migrate automatically.** A saved calibration that still has the
   old gamepad defaults is upgraded to the new layout when it loads. The player is
   not asked to verify again.
5. **Pause from the gamepad only pauses.** Browsers allow only a mouse click or a
   key press to re-capture the pointer, so resume stays a click on the pause panel.

## Goals

- With a verified Xbox or 8BitDo pad, every action in the table works with no
  keyboard.
- Calibration (verifying a known profile, and manual setup) offers optional steps
  for both signals, the three look buttons, recenter, pause and mirror mode, on
  wheels and gamepads.
- Existing Xbox and 8BitDo players get the new layout on their next load, with no
  clash between LB/RB signals and old R/D bindings.
- Onboarding step 2, the controls guide (Help, Settings › Điều khiển, main menu,
  pause screen) and calibration all show gamepad art and wheel art, and both
  match the new layout.
- Copy (onboarding summary, full gamepad guide, calibration prompts, README)
  describes the new buttons.

## Non-goals

- Menu or popup navigation with the gamepad (focus moving, A to confirm).
- Resuming from pause with a gamepad button (the browser rule above).
- A rebinding UI outside calibration.
- New controller profiles, or default extra buttons for wheels (wheel layouts
  differ too much, so wheels capture them in calibration).
- Using L3 (button 10) for anything.

## Anti-goals

- **Two actions on one button.** The validator must keep every bound button
  unique, and button 0 stays reserved for the parking brake.
- **A D-pad press both shifts and tilts a mirror.** While a mirror is selected the
  D-pad belongs to the mirror only, just like the arrows on the keyboard.
- **Silent loss of a player's own bindings.** Migration fills only unset
  bindings and never overwrites one the player captured.
- **A second signal path.** Gamepad signals go through the same `set-indicator`
  toggle as Q / E, so lesson checks and the observation triggers behave the same.

## Current state this builds on

- `src/contracts.ts`: `ControllerCalibration` (version 2). `reverseButton` and
  `driveButton` are required. The look and recenter buttons are optional.
- `src/input/calibration.ts`: `validateCalibration` accepts v1/v2, reserves
  button 0, R, D and pedal buttons, and silently drops a look button that clashes.
- `src/input/profiles.ts`: `gamepadCalibration()` binds R=4, D=5, triggers 6/7
  and the right stick (axes 2/3) as `lookStick`.
- `src/input/controller.ts`: Q/E toggle `set-indicator`, M cycles mirrors
  (left → right → rear → off) and is blocked unless the car is held, and the
  arrows tilt the mirror while one is selected. The gamepad emits `request-gear`
  on R/D edges and `shift` on D-pad edges. D-pad shifting is disabled if
  calibration claims any D-pad index.
- `src/render/preview.ts`: Escape calls `pause('user')`. `syncMirror` reads
  `input.mirrorInput()`.
- `src/ui/calibration.ts`: required steps, then optional look-button steps
  that capture any free button with Skip, then a look-stick step on the manual
  path.
- `src/ui/controller-illustrations.ts`: gamepad and wheel SVGs. The gamepad draws
  R/D on the bumpers and four anonymous face buttons as "look".
- `src/ui/onboarding-illustrations.ts`: `createGamepadIllustration()` actually
  draws a wheel card ("VÔ LĂNG · D-PAD & NÚT SỐ"), pedals and arrow-key fallback.
- `src/ui/gamepad-guide.ts`: `renderGamepadGuide(kind)` is used by Help,
  Settings, the main menu and the pause screen, with kind from `guideKindFor`.

## Design

### Calibration data (version 3)

- `version: 3`. `reverseButton` and `driveButton` become optional, as a pair:
  both or neither.
- New optional fields: `indicatorLeftButton`, `indicatorRightButton`,
  `pauseButton`, `mirrorButton`.
- Validator: accepts v1, v2 and v3 and always returns v3. Button 0, R, D and
  pedal buttons are reserved first. The optional buttons are then taken in a
  fixed order (signals, look, recenter, pause, mirror), and a clash drops the
  later one, as look buttons are dropped today.
- **Migration rule** (applied when a v1/v2 record loads): if its `deviceId`
  matches the Xbox or 8BitDo profile tokens (the same token match `profiles.ts`
  uses; the validator never sees `mapping`, so the token match stands in for
  "this is a standard pad"), and throttle is button 7, brake is button 6, R is 4
  and D is 5 (the old gamepad defaults), then drop R/D and fill every unset new
  or look binding from the Xbox table, skipping any index already taken. A setup
  made by hand on one of these pads that equals the old defaults is migrated too.
  It is the same binding, so nothing the player chose is lost. Every other v1/v2
  record keeps its R/D and gains nothing. Wheels bind pedals as axes, so they
  never match. *(My call: the profile-token gate, so an unknown non-standard pad
  where 4/5 aren't bumpers is never rewritten.)* Persistence rewrites the record
  the next time calibrations are saved. *(Builder's call: whether persistence
  also saves right after a migrating load.)*

### Input controller

- Signals: a rising edge on `indicatorLeftButton` / `indicatorRightButton`
  enqueues `set-indicator` with the same toggle as Q / E.
- Pause: a rising edge on `pauseButton` is surfaced to the preview (a poll flag
  or an action; builder's call), which calls `pause('user')`. It only acts in the
  running preview loop, the only place the input controller is polled for
  driving. Menus, onboarding, result popups and the paused state ignore it, and
  the calibration screen reads the pad itself, so pressing View there only
  captures it.
- Mirror: a rising edge on `mirrorButton` behaves exactly like M: it cycles the
  mirror, or raises `blocked` when adjustment is not allowed. "Held" is
  unchanged: gear P or the parking brake applied. A (the parking brake) counts,
  so a gamepad-only player can always enter mirror mode. While a mirror is
  selected, D-pad 12–15 feed the mirror intent (up/down = pitch, left/right =
  yaw) instead of `shift`. A D-pad button still held when the mirror is
  deselected stays inert until released, like the arrows today.
- R / D edges fire only when those buttons are bound.
- Claimed-button set: it includes every new binding. The rule that claiming
  any D-pad index disables D-pad shifting stays.

### Calibration screen

- Required steps: steering, throttle and brake for every kind. R and D are
  required for wheels only, on both the profile and the manual path. On the
  manual path the "illustration type" selector (gamepad / wheel) decides this.
  *(My call:)* gamepads get no R/D step and no R/D number fields at all, because
  the D-pad covers every gear. "Optional for gamepads" in the data only means
  that older records which still carry R/D stay valid.
- Optional steps, in order: left signal, right signal, look left, look right,
  look back, recenter, pause, mirror mode. The look-stick step stays last on the
  manual path.
- Profile path with defaults (Xbox, 8BitDo): each optional step names the default
  button ("Nhấn LB…"). Pressing any free button binds it. Skip keeps the
  default. Profiles without defaults (wheels): Skip leaves it unbound, as today.
- Rejections: button 0 and buttons already in use are rejected with the existing
  messages. *(My call:)* on a standard-mapping pad, D-pad buttons 12–15 are also
  rejected for the optional steps, with a new message, so a capture can't
  silently turn off D-pad shifting. Wheels and non-standard pads may still claim
  those indices. On such a device the D-pad (if any) neither shifts nor tilts
  mirrors, and mirror tilt falls back to the keyboard arrows. This edge case is
  accepted.
- The checklist and progress count include the new steps.

### Illustrations

- `controller-illustrations.ts`, gamepad: LB/RB carry signal arrows (parts
  `signal-left`, `signal-right`). The face buttons are lettered A/B/X/Y, with X, B
  and Y as the look parts and A marked as the handbrake. R3 is a highlightable
  `recenter` part on the right stick. Two small centre buttons are `pause` (View)
  and `mirror` (Menu). The guide callouts name each one. The R/D parts are
  removed from the gamepad drawing.
- Wheel: keeps R/D paddles. It adds small generic face buttons on the wheel hub
  for signals, pause and mirror so the calibration step can highlight something.
  The callouts say they are set in calibration.
- `CalibrationPart` gains `signal-left`, `signal-right`, `recenter`, `pause` and
  `mirror`, with `PART_LABELS` for each.
- Onboarding (`onboarding-illustrations.ts`): add a real gamepad onboarding
  illustration (Xbox-style pad with the table's labels, using the existing
  onboarding visual language). Keep the wheel one, updated to the new copy.
  Step 2 shows the art for the detected kind (`guideKindFor`, gamepad when
  unknown), with a small gamepad / wheel switch to view the other.
- Controls guide (`renderGamepadGuide`): the same gamepad / wheel switch under the
  figure, starting on the detected kind. Help, Settings, the main menu and the
  pause screen all get it through the shared guide.

### Copy

- Update `gamepadControls`, `tutorialGamepadControls`, `gamepadGuideCaption`,
  `tutorialGamepadCaption` and the calibration step and check labels (new
  `profile…` / `check…` keys for the new steps). Add the new tokens (LB / RB,
  A, B, X, Y, View, Menu, R3) to `GAMEPAD_TOKENS`.
- Button names: "View (Back)" and "Menu (Start)", so players with
  Select/Back/Start labels recognise them.
- README controls section.

### Tests

- Unit: validator v3, the migration rule (match, near-miss, no overwrite of
  captured bindings), and controller edges for signals, pause and mirror (D-pad
  goes to the mirror, not `shift`, while a mirror is selected). Also calibration
  steps and Skip-keeps-default, D-pad rejection, illustration parts, the
  onboarding and guide switch.
- Browser (via `src/test/gamepad.ts`): a gamepad drive that signals with LB,
  pauses with View, and adjusts a mirror with Menu + D-pad.

## Left to the builder

- How pause reaches the preview (poll flag versus action).
- Exact SVG geometry and styling, within the existing illustration styles.
- Whether to save calibrations immediately after a migrating load.
- Splitting the work into tasks and commits.
