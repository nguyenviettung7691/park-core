# Device-aware controls guide and hotkey text (#102)

## Intent

Every on-screen reference to a control must match the device the player is using: keyboard,
gamepad or wheel. Today the guide pages follow the device, but about 30 strings in
`src/messages.ts` hard-code keyboard letters ("Thắt dây an toàn (B)", "tắt động cơ (I)", "Nhấn F
xác nhận"). A gamepad player sees "press B" for something their pad does with a chord or an
assigned button. The same facts are also written out separately in the controls guide, the
onboarding cards and the HUD hints, so they drift apart. The issue asks for one dynamic,
reusable mechanism applied to every screen.

## Goals

- One binding table says, per action, what the player presses on each device.
- One resolver and one keycap component turn that into text and keycaps everywhere:
  lesson steps, checklist, HUD hints, stage captions, mirror and acknowledge messages, and the
  guide screens (help, main menu, settings, screens panel, onboarding).
- Adding or rebinding a control is one table edit, not a copy edit in many strings.

## Non-goals

- No live switching to the last-used device. "Current device" is the saved **Input source**
  setting (keyboard or gamepad). Gamepad versus wheel comes from the matched controller profile,
  else the calibration (existing `guideKindFor`). Decided with the owner: live switching makes
  text flicker mid-lesson.
- No change to what the controls do, to calibration, or to persistence.
- Gear letters are not keys and stay as they are: "Tiến (D)", "Lùi (R)", "P→D" in stage
  captions and lessons name gears.
- No new wheel button names beyond what profiles and calibration already know.
- No translation work: copy stays Vietnamese (`vi`).

## Anti-goals

- Per-device duplicate strings (a gamepad copy and a wheel copy of every message).
- A fixed button name shown for a wheel button the player assigned themselves.
- The guide pages and the in-lesson text disagreeing about the same control.

## Constraints

- Existing stack: TypeScript, DOM built with `el`/`textContent`, no framework.
- `messages.ts` is typed by `MessageKey`; consumers read `vi[key]` as plain strings, including SVG
  text (onboarding illustrations) and status/aria text. Plain-text output is therefore required
  as well as keycap DOM.
- Wheel buttons are user-assigned at calibration (`OptionalButtonKey`: indicators, look, pause,
  mirror, headlights, wipers, seatbelt, hazard, ignition). Gamepad uses the Xbox names in
  `XBOX_BUTTON_NAMES` plus the R3 + D-pad chord (`switchBinding`) and L3 lamp fallback
  (`lampBinding`) when nothing is assigned.
- Gamepad has no acknowledge button: `acknowledge-step` is keyboard `F` only today
  (`controller.ts`). The resolver must say so rather than invent a button (see Open calls).
- Tests: `npm run test:affected`; a new browser spec needs an entry in
  `tests/browser/affected-map.json`.

## Approaches considered

- **A. Action tokens in the copy, resolved by a shared formatter (chosen).** Strings say
  `{seatbelt}`; one table and one resolver produce the per-device label. Costs a pass over
  about 30 strings and their renderers; payoff is a single source of truth.
- **B. Per-device message variants.** Smallest edit per string but multiplies copy by three and
  leaves the guide pages hand-written. Repeats the duplication the issue wants gone.
- **C. Table for the guide screens only.** Leaves lesson, checklist and hint text wrong; misses
  "all instances in all screens".

## Design

**Device context.** `DeviceContext = { source: 'keyboard' | 'gamepad'; kind: 'gamepad' | 'wheel';
bindings }`, built from the same inputs `inputSetup()` already assembles in `app.ts` (source,
guide kind, matched profile, calibration). `bindings` carries the lamp and switch bindings and
the wheel's assigned button indices.

**Binding table** (new `src/input/bindings.ts` or `src/ui/controls/`, pure and unit-tested).
Action ids: `throttle, brake, steer, gearShift, handbrake, indicatorLeft, indicatorRight,
lookLeft, lookRight, lookBack, recenter, pause, mirror, headlights, wipers, seatbelt, hazard,
ignition, acknowledge`. Plus view toggles that exist on keyboard only (`cameraView, camera360,
trajectory, sound, sensors, fullscreen`). `labelFor(action, context)` returns:
- keyboard: the key (`B`, `Space`, `Escape`, …), taken from one constant shared with the key map
  in `controller.ts` where practical;
- gamepad: Xbox name (`A`, `LB`, `R3 + D-pad Trái`, `L3`), honouring a calibrated button over the
  chord/fallback exactly as `switchBinding`/`lampBinding` do;
- wheel: the assigned button's number ("nút 7"), or "nút đã gán" when unassigned;
- keyboard-only action on a pad/wheel: the keyboard key with a "bàn phím" note, since keyboard
  keeps working (matches existing guide copy).
Returns `{ text, caps: string[] }` so callers get plain text or keycaps.

**Formatter.** `formatControls(template, context)` replaces `{action}` tokens. Two outputs:
plain string (status, aria, SVG) and DOM fragment with `kbd.keycap` (reusing `renderTokenList`
styling). The existing `KEY_PATTERN` / `GAMEPAD_TOKENS` regex scraping in the guide goes away:
guide lines become templates too, so the three guide variants share the table.

**Copy.** Convert the key-bearing strings in `messages.ts` (lessons, checklist items,
acknowledge hint, mirror messages, tutorial caption, the guide/onboarding strings, HUD hint
variants) to tokens. Delete the `…Gamepad`/`…Key`/`…Chord`/`…Pad` hint variants; the HUD keeps
its selection logic but each hint is one templated string. Gear-letter text is untouched.

**Rendering.** Every place that reads these strings passes the current `DeviceContext`:
`hud.ts` (steps, checklist, hints), `screens.ts`, `help-popup.ts`, `main-menu.ts`,
`settings-popup.ts`, `onboarding.ts`, `render/preview.ts` mirror messages. The context is
re-supplied when the Input source or the controller changes (the same moments `hud.updateSettings`
and `inputSetup()` already run), so text redraws without a reload.

**Guide screens.** `renderControlsFor(source, kind)` keeps its signature but builds from the
table; the figure and gamepad/wheel switch (`renderKindSwitch`) are unchanged.

## Build order

1. Binding table, resolver and keycap formatter, unit-tested for all three devices (calibrated
   button, chord fallback, L3 fallback, unassigned wheel button, keyboard-only action).
2. Convert the guide screens and onboarding to the shared formatter.
3. Convert lesson, checklist, hint, mirror and acknowledge strings and their renderers; remove
   the per-device hint variants.
4. Browser spec: switch Input source in settings and see a lesson step, checklist and HUD hint
   change; register it in `affected-map.json`.

## Open calls (builder may settle, owner can overturn)

- **Acknowledge on gamepad/wheel:** no pad binding exists, so the text shows "F (bàn phím)".
  Adding a pad button is a separate feature, not part of this issue.
- **Wheel labels:** "nút N" using the button index as calibration stores it, since users assign
  these themselves.
- **Keyboard-only view toggles** (C, O, T, N, R, V) keep their keys on every device with the
  "bàn phím" note; no pad equivalents are invented.
- Where `controller.ts` key codes and the table can share one constant, share it; otherwise a
  unit test asserts they agree.
