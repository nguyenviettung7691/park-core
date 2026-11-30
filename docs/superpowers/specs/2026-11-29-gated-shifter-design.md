# Gated Shifter Design (issue #32)

Issue: https://github.com/nguyenviettung7691/park-core/issues/32 (child of #5,
learner immersion).

## Intent

Today the learner holds the brake and presses `1`-`4` to jump straight to a gear.
Real cars don't shift like that, so the trainer teaches the wrong motor habit. The
learner should hold the brake and move a gear stick through a gated path, one move
at a time, like the common Toyota-style gated automatic shifter. The cockpit should
then show the truth: a gate and stick in the stick's real position, a P/R/N/D
readout on the dashboard, and handbrake parts that show whether the brake is applied.

## Decisions made in the conversation

1. **Keyboard:** WASD drives (W throttle, S brake, A/D steer). The arrow keys stop
   driving and only move the stick, or tilt the selected mirror after `M` (mirror
   mode keeps priority over the arrows, as today). Number keys `1`-`4` no longer shift.
2. **Gamepad:** with the calibrated brake held, the D-pad (standard-mapping
   buttons 12 up, 13 down, 14 left, 15 right) moves the stick exactly like the
   arrows. The calibrated R / D buttons remain as a fallback for wheels without a
   D-pad. A press asks the stick to travel the gate to that gear by itself (see
   "Travel requests").
3. **Gate:** four notches on the left (P, R, N, D from top to bottom) and one
   vertical channel on the right (the issue's `P---|` diagram). The real diagonal
   Toyota gate is simplified to straight moves. P to D is → ↓ ↓ ↓ ←.
4. **Transit semantics (option B):** while the stick is in the channel nothing is
   engaged. The car behaves as in N: no propulsion and no park pawl. A gear
   engages only when the stick slots into a notch (← from the channel).
5. **Brake rule per move:** every stick move needs the car stopped
   (`< GEAR_SPEED_MPS`) and at least 20% brake (`GEAR_BRAKE`), the rule that
   governs gear changes today. Otherwise the stick does not move and the existing
   `gearRejected` notice shows.
6. **State lives in the vehicle rig.** Input sends only stick moves. The rig owns the
   shifter state machine, validates each step and publishes the stick position in
   telemetry. All displays read that.
7. **Cockpit:** a console gate plate with the notch layout and a stick on a movable
   pivot; four P R N D glyph lamps in the instrument cluster (the engaged one lit, and
   the stick's row blinking while in transit); a console hand lever on the sedan too,
   Vios-like, while the CUV keeps its lever. Both levers lift when applied. The existing
   parking-brake "P" lamp stays.
8. **Asset gate:** the new cockpit parts go through the asset pipeline: an
   opt-in candidate, before/after captures and developer approval before promotion.
9. The issue description is updated to record these decisions.

## Goals

- Shifting by keyboard and gamepad follows the gate, one move per press.
- The stick, the gate and the dashboard readout always match the rig's state, in
  both vehicles.
- Both vehicles have a visible handbrake lever that reflects its state.
- Lessons, tests, help text, onboarding and README reflect the new controls.

## Non-goals

- Shift-lock buttons, the manual/sport (S/B/M) gate, or tiptronic +/-.
- A real-world-accurate diagonal gate.
- Retuning handling, creep or brake forces.
- Mouse dragging of the stick in the 3D cockpit.
- New gamepad calibration steps (the D-pad uses fixed standard indices).

## Anti-goals

- **A hidden mode:** the arrows must never steer or throttle.
- **Stick and readout disagree with the engaged gear.** For example, the stick
  shows D while the car is still in P.
- **False lesson events:** going P→D must never pass through R, so there is no
  reverse lamp flash, reverse-start observation trigger or actor reaction to reverse.
- **A second gear path** that bypasses the per-step rule. Every way of shifting
  (keys, D-pad, R/D buttons, HUD buttons, test driver) uses the same state machine.
- Bypassing the asset candidate review or raising budgets to fit the new parts.

## Current state this builds on

- `src/contracts.ts`: `Gear = 'P'|'R'|'N'|'D'`; the `InputAction` type includes
  `request-gear`; `VehicleTelemetry.gear`.
- `src/input/controller.ts`: `movementKeys` maps the arrows to
  throttle/brake/steer, alongside WASD. `gearKeys` maps Digit1-4. Mirror mode
  claims the arrows after `M`. The gamepad sends `request-gear` R/D on rising
  edges of the calibrated buttons, and button 0 toggles the parking brake.
- `src/vehicle/rig.ts`: `request-gear` is accepted when stopped and the brake is
  at least 0.2, otherwise it raises `gearRejected`. `gear` drives propulsion and the
  P park brake. `settle()` resets to P with the parking brake applied.
- Gear consumers: `lessons/checkpoints.ts`, `lessons/parking.ts`,
  `lessons/observation.ts`, `world/actors.ts` (an R rising edge),
  `audio/engine-model.ts`, `views/trajectory.ts`, `render/asset-scene.ts`
  (reverse lamps), `render/preview.ts` and `ui/hud.ts` (gear text and clickable
  P/R/N/D buttons).
- Cockpit (`tools/asset-designs/vehicles.mjs`): a static shifter (boot, stalk and
  knob) baked into the cabin mesh at z ≈ -1.12. The cluster has `ParkingBrakeLamp`
  (a "P" glyph; this is the parking-brake lamp, not a gear readout). The CUV has a
  `ParkingBrakeLever` and base; the sedan has no handbrake part.
  `render/asset-scene.ts` drives the optional named nodes.
- Tests: `tests/browser/lesson-driver.ts`, `driving.spec.ts` and `phase-6.spec.ts`
  press `Digit1`/`2`/`4`; unit tests use `request-gear`.

## Approaches considered

- **Rig-owned shifter state machine (chosen).** The rig holds the stick position;
  input sends direction moves; telemetry exposes it. It is the single authority,
  deterministic, and testable at the rig level, and it is the only option that
  supports decision 4, since the car itself must know it's in transit.
- **Input-owned stick sending `request-gear` on slot-in (rejected).** The rig would
  not know about transit, so the car would stay in the old gear while the stick is
  mid-gate (the anti-goal), or need a second hidden channel.
- **Treat a row as engaged while passing (option C, rejected by the developer).**
  P→D would pass through R and raise false reverse events.
- **Keep the old gear until slot-in (option A, rejected).** The stick and the engaged
  gear would disagree.

## Design

### Shifter model (`src/vehicle/shifter.ts`, new, pure)

```ts
export type ShifterRow = 0 | 1 | 2 | 3;            // P, R, N, D (top to bottom)
export interface ShifterState { readonly row: ShifterRow; readonly seated: boolean; }
export type ShiftMove = 'left' | 'right' | 'up' | 'down';
export function stepShifter(state, move): ShifterState | null; // null = illegal move
export function engagedGear(state): Gear;  // seated ? GEARS[row] : 'N'
export function pathTo(state, gear): ShiftMove[]; // shortest legal sequence
```

Legal moves: from a seated notch only `right` (into the channel at the same row);
in the channel `up`/`down` change the row within 0-3, and `left` seats at the
current row. Everything else is illegal. An illegal move is a no-op with no notice.
It is not a brake violation; the stick just meets the gate wall.

### Contracts

- Add `{ type: 'shift'; move: ShiftMove }` to `InputAction`.
- Keep `request-gear` but change its meaning to a travel request (below).
- Add `readonly shifter: ShifterState` to `VehicleTelemetry`. `gear` stays and keeps
  meaning *engaged* gear, which is `'N'` while in transit. Every existing consumer
  stays correct without change.

### Rig (`src/vehicle/rig.ts`)

- State: `shifter` replaces `gear`; `gear` is derived through `engagedGear`.
  `settle()` resets to `{ row: 0, seated: true }`.
- `shift`: if illegal, do nothing. If not stopped or brake < `GEAR_BRAKE`, push
  `gearRejected` and leave the stick where it is. Otherwise apply the move.
- **Travel requests** (`request-gear`): if the stick is already seated at that gear,
  do nothing. Otherwise check the rule once. If it fails, push `gearRejected`. If it
  passes, queue `pathTo(...)` and apply one move per
  `SHIFT_STEP_S` (≈ 0.12 s) of simulation time, re-checking the rule before each
  step. If the rule fails mid-path, the remaining queue is dropped, `gearRejected`
  is pushed and the stick stays where it reached. A manual `shift` cancels any queue.
  The stick is visibly animated. Passing a row only moves the stick through the
  channel, so nothing engages until the final `left`. For example, P→D crosses
  the R and N rows without engaging either.

### Input (`src/input/controller.ts`)

- `movementKeys`: remove `ArrowUp`, `ArrowDown`, `ArrowLeft` and `ArrowRight`.
- When no mirror is selected, an arrow keydown (not a repeat) enqueues
  `{ type: 'shift', move }`. This happens in both keyboard and gamepad source,
  like the other shared keys. Mirror mode keeps priority; the existing suppression
  logic now protects the arrows from triggering a shift right after leaving mirror
  mode, rather than from steering.
- Remove `gearKeys` (Digit1-4).
- Gamepad: rising edges of buttons 12-15 enqueue `shift` up, down, left and right
  when `pad.mapping === 'standard'` and the index is not already claimed by the
  calibration (look buttons). The brake check happens in the rig, so "hold brake
  and press the D-pad" falls out of decision 5. The R/D button edges keep sending
  `request-gear`, which is now a travel request.

### HUD (`src/ui/hud.ts`)

- Gear text shows the engaged gear, or `<row letter>…` (for example `D…`) in transit.
- The clickable P/R/N/D buttons send `request-gear` (a travel request). Their
  `aria-pressed` follows the engaged gear.

### Cockpit assets (`tools/asset-designs/vehicles.mjs`, behind an opt-in generator option)

- **Gate plate:** a flat console plate at the current shifter location with dark
  slot strips forming the four notches and the right channel, plus small P R N D
  letter glyphs beside the notches. It is static and merged into the cabin.
- **`ShifterPivot` node** with the stalk and knob as its mesh, origin at the gate
  surface. The static stalk and knob are removed from the cabin.
  `render/asset-scene.ts` sets its local X/Z from the shifter state: notch X on the
  left, channel X on the right, and row Z from top (P) to bottom (D), spaced about
  0.035 m. The value is interpolated between frames like the pedals.
- **`GearLampP/R/N/D`:** dim letter glyphs baked into the dashboard, plus four lit
  glyph meshes in the cluster near the existing lamps. Asset-scene shows the lit
  glyph for the engaged gear when seated. In transit it blinks the row's glyph at
  `INDICATOR_FLASH_HZ` and lights no engaged glyph.
- **`ParkingBrakeLever` on the sedan:** a console hand lever and base beside the
  shifter, matching the CUV's hinge contract (+X rotation lifts the grip by
  `PARKING_LEVER_RAD`). The CUV keeps its current lever.
- All nodes are optional, as today, so the old GLBs still load.
- Budgets stay within the existing gates (vehicle triangles <= 10,000, draw calls
  <= 100 sandbox / <= 140 lesson).
- The parts are authored behind a `--shifter` candidate option, off by default.
  Promotion follows the pipeline after the developer approves the hash and the
  captures.
- As built: the developer approved the candidates on 2026-11-30 (PR #33) and they
  are promoted (`SHIFTER_DEFAULT` on, `--shifter` retired). The readout became one
  co-located letter (no dim glyph row), the parking-brake lamp the circled (P) symbol,
  and the CUV lever is shortened like the sedan's. See `docs/asset-pipeline.md`.

### Lessons and test driver

- `tests/browser/lesson-driver.ts` and the specs perform arrow sequences, or
  `request-gear` through the HUD where a test only needs the end state. At least one
  spec drives the full P→D and D→P→R paths with arrows.
- Scenario checkpoints need no change. Because `gear` keeps its meaning, P, R and D
  checkpoints are satisfied only once the stick is seated.

### Copy (`src/messages.ts`, README, onboarding)

Update `keyboardSteer` (A/D), `keyboardPedals` (W/S), `keyboardGear` ("Giữ phanh,
dùng phím mũi tên để gạt cần số theo rãnh"), `controlsHelp` and `gamepadControls`
(D-pad), and the README controls section.

## Validation

- Unit (`shifter.test.ts`): legal/illegal moves, `engagedGear`, `pathTo` for all 16
  pairs, and that no path to D visits R seated or as a target.
- Rig: the per-step rule, rejection notices, transit = no propulsion and no park
  pawl, travel queue timing, mid-path cancel, a manual shift cancelling the queue,
  and the reset in `settle()`.
- Input: arrows never change throttle, brake or steering; arrows go to mirrors in
  mirror mode; no shift fires after leaving mirror mode while an arrow is held;
  Digit keys are inert; D-pad edges; calibration-claimed D-pad indices are ignored.
- Asset-scene: pivot pose per state, glyph visibility and blink, and the sedan lever.
- Browser: an arrow P→D drive, the full lesson journeys, and `assets:review`
  captures (neutral cockpit, look-down at the console, cluster) for both vehicles.
  Visual approval stays pending until the developer approves.
- Typecheck, build, `assets:check` and the full suites.

## Calls made during the write-up (author's calls, not discussed)

- Engaged gear in transit is reported as `'N'`. A separate `shifter` field carries
  the stick position.
- An illegal gate move is silent, with no notice.
- The travel animation step is ≈ 0.12 s.
- The D-pad uses fixed standard indices, with no calibration step.
- The gate plate letters are geometry glyphs (no textures), consistent with the
  generator.
- The sedan lever is original artwork derived from the CUV lever. No external
  reference is used, so the pipeline brief records it as inferred, original geometry.
- The D-pad shifts even while a mirror is selected. It never tilts mirrors, and
  mirror mode already requires the car to be held.
- A new travel request replaces a queue in progress. `settle()` clears the queue.
- D-pad indices already claimed by the R/D or look calibration are skipped.
- Row axis: P lies toward the dashboard (-Z), D toward the driver.

## Delivery (developer's decision)

One PR (#33) carries both the controls and the cockpit candidate. The order is:

1. Behaviour and tests, with the cockpit parts behind the candidate option.
2. Candidate captures sent to the developer.
3. On approval, the option becomes the default, the public GLBs are regenerated, and
   the new SHA-256s are recorded in `docs/asset-pipeline.md` in the same PR.

Nothing reaches `main` with the controls and the cockpit out of step. "Done" means the
candidate is promoted and the full suites are green.

## Left to the builder

- Exact gate, plate and glyph dimensions and placement within the eye's look-down
  view. Verify them with review captures.
- Whether the lit gear glyphs share one mesh per letter or merge with existing lamps,
  within the draw-call budget.
- The name of the candidate generator option.
