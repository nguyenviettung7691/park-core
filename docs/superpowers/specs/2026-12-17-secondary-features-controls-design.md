# Button mappings and Controls Guide for the secondary features (issue #100, task 3a of #90)

## Intent
Keyboard keys B, H and I exist (#96) and lessons ask for them (#98). A learner on a gamepad or
wheel cannot reach them yet. This task gives each controller a way to buckle up, switch the hazard
light and start/stop the engine, and teaches it in the Controls Guide.

## Goals
- A standard-mapping gamepad (Xbox layout) works with no setup.
- Wheels and non-standard pads can bind the three switches in calibration.
- The Controls Guide and the engine-off hint teach the right control for the input in use.

## Non-goals
- Haptics for the switches: task 3b (#101).
- Lesson checklist labels keep their keyboard keys, like "Nhấn F xác nhận" today (follow-up).
- No change to existing buttons, and no calibration version bump.

## Constraints found
- Every Xbox button is taken (A parking brake; X/Y/B glances; LB/RB indicators; L3 headlights tap /
  wipers hold; R3 recenter; View pause; Menu mirror; D-pad gear gate and mirror tilt); Guide is the
  OS's. So the default map is a chord, not a spare button.
- L3 cannot be the modifier: holding it for 0.5 s toggles the wipers.
- R3 + face buttons is awkward (the right thumb is on both), so the chord uses the other hand.

## Approaches
1. **Hold R3, then a D-pad direction** (chosen by the developer's steer): thumbs on different
   sides; all existing buttons keep their job.
2. LB + RB for the hazard only (rejected: no default for seatbelt/ignition).
3. Move the glance buttons to stick flicks and reuse them (rejected: changes a learned layout and
   needs a calibration migration).

## Design
**Gamepad chord** (standard mapping, no wheel R/D buttons, D-pad not claimed by calibration, and
the R3 button (index 11) unclaimed or claimed only by `recenterButton`): while R3 is held, a fresh
press of D-pad Left toggles the seatbelt, Up the hazard, Right the ignition (Down does nothing).
While R3 is held the D-pad neither shifts gears nor tilts mirrors. R3 alone still recenters: the
recenter now fires when R3 is released, and only if no chord D-pad press happened during that hold.
A D-pad direction already held when R3 goes down stays inert until released.

**Calibrated buttons:** `OPTIONAL_BUTTON_KEYS` gains `seatbelt`/`hazard`/`ignition` buttons
(`seatbeltButton`, `hazardButton`, `ignitionButton`), appended after `wipersButton`. Each is a
skippable calibration step with a prompt and a callout in both artworks (new `CalibrationPart`
values). A bound button toggles on a fresh press and replaces the chord for that switch. They join
`claimedButtons`. Records without them stay valid (the buttons are simply unset).

**Controller output:** the same actions the keyboard emits (`toggle-seatbelt`, `toggle-hazard`,
`toggle-ignition`); latching and inert-until-released behave like the other buttons across a reset.

**Copy:** keyboard guide gains "B: dây an toàn; H: đèn khẩn cấp; I: khởi động/tắt động cơ" and
keycaps B, H, I; the gamepad guide text and both captions name "giữ R3 + D-pad Trái/Lên/Phải" and
the three calibrated buttons; the engine-off hint says which control to use when the last input was
a pad (chord when it is the active map, otherwise the calibration button or the keyboard I).

## Tests
Controller (chord, release recenter, dpad suppression, held-at-reset, claimed buttons, calibrated
buttons), calibration (steps present, optional, saved/loaded, old records), guide (keycaps, text,
captions), HUD hint by source, and a browser spec driving the chord through the mocked pad.

## Left to the builder
Exact Vietnamese wording; artwork placement of the three new callouts; the hint's chord/button
decision using the same pattern as `gamepadHint` for the lamps.
