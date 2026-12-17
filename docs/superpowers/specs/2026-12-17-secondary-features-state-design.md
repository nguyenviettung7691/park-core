# Secondary Features: Seatbelt, Hazard Light, Ignition (state and displays) — Design

Task 1 of #90 (sub-issue to be linked under #90). Approved 2026-12-17.

## Intent

Parking is not only steering and pedals. A real driver buckles up, starts the car and, in bad
conditions, puts the hazards on. #90 adds three small secondary features to the learning
experience. Task 1 of #90 makes them real vehicle state and shows that state where a driver
would look for it: the car's cluster and the Telemetry panel. Ignition also decides whether the
car is alive.

Tasks 2 (lesson steps) and 3 (gamepad/wheel mappings, Controls Guide) build on this and are
separate sub-issues.

## Goals

1. Seatbelt, hazard light and ignition are vehicle state, next to headlights and wipers: toggled
   by actions, reset on `settle`, reported in telemetry.
2. Ignition off: the car makes no drive force (it coasts, brakes still work), the engine sound
   dies away, and the cluster and Telemetry panel go dark. Ignition on brings them back and the
   engine runs again.
3. Seatbelt shows a warning lamp on the cluster and the panel while unbuckled (and ignition on).
4. Hazard blinks both arrows together on the cluster, the panel and the exterior lamps, and
   overrides the indicators.
5. Provisional keyboard keys make all three testable now.

## Non-goals / anti-goals

- No gamepad or wheel buttons, no calibration steps, no Controls Guide change (Task 3).
- No lesson steps or lesson requirements (Task 2). Every session and lesson still starts with
  ignition **on**, as today; nothing existing becomes undriveable or fails.
- No engine start sequence (cranking, stall, brake-to-start rules) and no new sound effects
  (#91). Starting is instant; the existing engine audio ramps from silence.
- Seatbelt has no effect on driving, scoring or lessons.
- No change to handling, grip, headlight lighting or existing lamp behaviour.

## Approaches considered

- **A (picked): real state in the vehicle.** `ignition`, `seatbelt`, `hazard` in the rig and
  `VehicleTelemetry`; every display reads telemetry, as headlights and wipers do.
- B: display only (ignition just dims screens, car always drivable). Cheap, but the car does not
  "actually start up". Rejected.
- C: full start sequence (cranking, stalling, brake-to-start). More realistic but overlaps #91
  and Task 2. Deferred.

## Design

### 1. State and actions (`src/contracts.ts`, `src/vehicle/rig.ts`)

- New actions: `toggle-seatbelt`, `toggle-hazard`, `toggle-ignition` (same handling path as
  `toggle-headlights`).
- `VehicleTelemetry` gains `ignition: boolean`, `seatbelt: boolean` (true = buckled) and
  `hazard: boolean`. `settle` resets to ignition on, seatbelt unbuckled, hazard off. Existing
  fixtures and test helpers that build telemetry get the new fields.
- Ignition off: the rig drives with zero throttle force (the pedal position is still reported
  for the pedal animation). Brakes, steering, shifter and parking brake keep working.
  Turning ignition on restores drive force immediately.

### 2. Hazard and indicators (`src/render/asset-scene.ts`)

- `indicatorLit(telemetry, side)` is the single rule: with hazard on, both sides flash at the
  indicator rate; otherwise a side flashes only if the indicator is set **and** ignition is on
  (a real car does not flash its signals with the key off). Hazard works with ignition off.
- Cluster arrows, exterior turn lamps, the panel's arrow lamps and the existing tick sound all
  already read `indicatorLit`, so they follow hazard with no extra wiring.

### 3. Cluster (`tools/asset-designs/vehicles.mjs`, `src/render/asset-scene.ts`)

- Both cockpits get a `SeatbeltLamp` (red seated-person-with-belt glyph) and a `HazardLamp`
  (red triangle glyph) with a dim unlit print in the `Dashboard` mesh, placed on the cluster
  clear of the existing arrows, park lamp, headlight/wiper lamps and gear readout.
- `asset-scene.ts` finds the optional nodes, hides them at load, and each frame shows:
  - `SeatbeltLamp` when ignition on and not buckled;
  - `HazardLamp` when hazard on, blinking with the arrows (synchronised, shown even with
    ignition off);
  - with ignition off, hides every other cluster lamp (parking, headlight, wiper, gear lamps) and
    the arrows unless hazard is flashing them, and rests the speedometer needle at zero.
- Vehicles without the nodes are untouched. Sedan and CUV GLBs are regenerated behind a
  candidate option (as `--telltales` was for #64) and go through the candidate review in
  `docs/asset-pipeline.md`; they are promoted only after the user approves the hashes and the
  appearance.

### 4. Telemetry panel (`src/ui/hud.ts`, `src/style.css`, `src/messages.ts`)

- Two new symbol lamps beside the headlight and wiper lamps: seatbelt (red while unbuckled) and
  hazard (red, blinking in step with the arrows). Each carries an accessible label.
- Ignition off: the panel shows `data-ignition="off"` and dims: speed, gear rack, gear and lamps
  go blank/dark, except the hazard lamp and arrows while hazard flashes. Layout size is
  unchanged so the panel does not jump.
- A hint "engine off, press I to start" uses the existing hint slot above the panel (no layout
  shift in the panel). It shows only while ignition is off. Vietnamese text in `messages.ts`.
- The panel is hidden entirely when there is no telemetry, as today.

### 5. Engine audio (`src/audio/driving.ts`, `src/audio/engine-model.ts`)

- With ignition off the engine target level is zero (existing level smoothing gives the
  wind-down and wind-up); other sounds (tyres, indicators tick, wind) are unchanged.

### 6. Provisional keyboard keys (`src/input/controller.ts`)

- `B` seatbelt, `H` hazard, `I` ignition, handled like `L`/`K` (no key repeat, not when typing in
  a field). These are provisional; Task 3 remaps and documents them. Chosen because W S A D Q E
  F K L M V and Space are taken.
- No change to gamepad or wheel handling.

## Constraints

- Telemetry type change fans out to test fixtures; keep helpers central.
- CI smoke runs on SwiftShader; changes are 2D HUD plus node visibility, no new lights.
- Browser specs added are registered in `tests/browser/affected-map.json` and wait on the app,
  not the clock (see AGENTS.md). Run `npm run test:affected` before the PR.
- PR screenshots use absolute commit-pinned URLs. The GLB promotion is gated on user approval.

## Left to the builder

Exact glyph shapes and cluster positions (within the review gate); exact panel icon paths and
colours; names of new constants; hint wording; how the engine level is zeroed in the audio model
(as long as the existing smoothing is reused); test layout.

## Calls made without asking (check these)

- Seatbelt starts unbuckled, so the warning lamp is lit at spawn (real-car behaviour).
- Indicators do not flash with ignition off; hazard does.
- Brake lamps, reverse lamps and headlight beams are unchanged by ignition.
- Keys B, H, I as provisional bindings.
