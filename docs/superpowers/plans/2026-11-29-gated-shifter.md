# Gated Shifter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the `1`–`4` gear keys with a gated P/R/N/D shifter. The arrow
keys or the D-pad move the stick one step at a time, with the brake held. The
cockpit stick, the gear lamps and the handbrake lever show the real state.

**Architecture:** `src/vehicle/shifter.ts` holds a pure state machine, and the
vehicle rig owns that state. Input only sends `shift` moves, and the gamepad R/D
buttons, the HUD buttons and the lesson driver send `request-gear` travel
requests. Telemetry gains an optional `shifter` field, and `gear` keeps meaning
the engaged gear (`'N'` while the stick is in the channel). Cockpit parts are
authored behind an opt-in `shifter` generator option, reviewed by the
developer, then promoted in the same PR (#33).

**Tech Stack:** TypeScript 7, Three.js 0.187, cannon-es, Vitest 5, Playwright 1.64, and the Node GLB generator in `tools/`.

**Spec:** `docs/superpowers/specs/2026-11-29-gated-shifter-design.md`

## Global Constraints

- The gate is four notches (P, R, N, D; rows 0–3, top to bottom) plus a channel
  on the right. P→D is right, down, down, down, left.
- Each move needs `totalSpeed < GEAR_SPEED_MPS` (0.1) and `brake >= GEAR_BRAKE`
  (0.2). Otherwise the stick does not move and `gearRejected` is pushed. An
  illegal gate move is silent.
- Nothing is engaged in the channel: `gear` is `'N'`, so there is no propulsion
  and no P pawl.
- The arrow keys never throttle, brake or steer. Mirror mode (after `M`) keeps
  priority over the arrows. The D-pad always shifts.
- The gamepad D-pad uses standard-mapping buttons 12 up, 13 down, 14 left and
  15 right. It works only when `pad.mapping === 'standard'`, and indices claimed
  by the calibration (reverse, drive, look and recenter buttons, button 0) are
  skipped.
- The travel step is `SHIFT_STEP_S = 0.12`. A new `request-gear` replaces any
  queue, a manual `shift` cancels it, and `settle()` clears it.
- Asset budgets: at most 10,000 vehicle triangles; at most 100 sandbox and 140
  lesson main-pass draw calls; at most 5,000,000 bytes per selected pair. No
  textures and no new runtime dependencies.
- All new cockpit nodes are optional. Old GLBs must still load.
- Do not auto-update visual baselines, and do not promote before the developer
  approves the hash and the captures.
- Commit messages end with the session's Co-Authored-By and Claude-Session lines.

## Review Focus

1. **An arrow held while leaving mirror mode.** Expected: no shift fires until the
   arrow is released and pressed again. Covered in Task 3.
2. **Brake released mid-travel (HUD or R/D button).** Expected: the stick stops
   where it reached, `gear` is `'N'` if it is in the channel, and `gearRejected` is
   pushed once. Covered in Task 2.
3. **Key repeat while an arrow is held.** Expected: exactly one move per physical
   press. Covered in Task 3.
4. **Lesson reset or restart while the stick is mid-gate.** Expected: `settle()`
   returns the stick to P seated with the queue cleared. Covered in Task 2.
5. **D-pad index collides with a calibrated look button.** Expected: that button
   does the look and never shifts. Covered in Task 3.

---

### Task 1: Shifter state machine

**Files:**
- Create: `src/vehicle/shifter.ts`
- Test: `src/vehicle/shifter.test.ts`

**Interfaces:**
- Produces:
  - `type ShifterRow = 0 | 1 | 2 | 3`
  - `interface ShifterState { readonly row: ShifterRow; readonly seated: boolean }`
  - `type ShiftMove = 'left' | 'right' | 'up' | 'down'`
  - `const GATE_GEARS: readonly ['P','R','N','D']`
  - `const PARKED_SHIFTER: ShifterState` (`{ row: 0, seated: true }`)
  - `stepShifter(state: ShifterState, move: ShiftMove): ShifterState | null`
  - `engagedGear(state: ShifterState): Gear`
  - `seatedAt(gear: Gear): ShifterState`
  - `pathTo(state: ShifterState, gear: Gear): ShiftMove[]`
  - `shifterOf(t: { gear: Gear; shifter?: ShifterState }): ShifterState`, which falls back to `seatedAt(t.gear)`.

- [ ] **Step 1: Write the failing tests** in `shifter.test.ts`:
  - `it('moves only along the gate')`:
    - `stepShifter(PARKED_SHIFTER,'right')` is `{row:0,seated:false}`.
    - From seated, `up`, `down` and `left` return `null`.
    - In the channel, `up` at row 0 and `down` at row 3 return `null`, and `right` returns `null`.
    - `left` at row 2 is `{row:2,seated:true}`.
  - `it('engages only when seated')`: `engagedGear({row:3,seated:true})` is `'D'`, and `engagedGear({row:3,seated:false})` is `'N'`.
  - `it('plans the shortest gate path')`:
    - `pathTo(PARKED_SHIFTER,'D')` is `['right','down','down','down','left']`.
    - `pathTo(seatedAt('D'),'R')` is `['right','up','up','left']`.
    - `pathTo(seatedAt('N'),'N')` is `[]`.
    - `pathTo({row:1,seated:false},'P')` is `['up','left']`.
    - For all 16 seated pairs, replaying the path with `stepShifter` never returns `null` and ends at `seatedAt(target)`.
  - `it('never seats R on the way to D or N')`: replay `pathTo` from P to D and from P to N. No intermediate state has `engagedGear === 'R'`.
- [ ] **Step 2:** Run `npx vitest run src/vehicle/shifter.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `shifter.ts`. `pathTo` is `[]` when the stick is already seated at the target. Otherwise the path is `right` when seated, then `up` or `down` to the target row, then `left`.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(vehicle): gated shifter state machine (#32)`.

### Task 2: Contracts and rig ownership

**Files:**
- Modify: `src/contracts.ts` (the `InputAction` type and `VehicleTelemetry`)
- Modify: `src/vehicle/rig.ts` (state near line 527, `settle()` near 609, actions near 646, snapshot near 713)
- Test: `src/vehicle/vehicle.test.ts`, `src/render/preview.test.ts` (fixtures that expect an instant gear change)

**Interfaces:**
- Consumes: everything from Task 1.
- Produces:
  - `InputAction` gains `{ readonly type: 'shift'; readonly move: ShiftMove }`. `request-gear` now means "travel the gate to this gear".
  - `VehicleTelemetry` gains `readonly shifter?: ShifterState`; the rig always sets it.
  - `export const SHIFT_STEP_S = 0.12` in `rig.ts`.
  - Re-export `ShiftMove` and `ShifterState` types from `contracts.ts`.

- [ ] **Step 1: Write the failing tests** in `vehicle.test.ts`, inside the per-vehicle `describe`:
  - `it('moves the stick one gate step per shift action')`. With brake 0.2:
    - `right` gives `shifter {row:0,seated:false}` and `gear 'N'`.
    - Three `down` actions give row 3 with `gear` still `'N'`.
    - `left` gives `gear 'D'` and `seated:true`.
  - `it('rejects a shift without brake or while moving and leaves the stick')`:
    - With brake 0.1, `right` gives notices `[{messageKey:'gearRejected'}]` and the stick stays `PARKED_SHIFTER`.
    - With the body velocity set to -0.5 m/s, the same holds.
  - `it('ignores illegal gate moves silently')`: `up` from P gives notices `[]` and the stick is unchanged.
  - `it('does not propel or hold with the pawl while in the channel')`:
    - Release the parking brake, then shift `right` + `down` to row 3 unseated.
    - `run(f, frame({throttle:1}), 2)` keeps speed below 0.01.
    - Pushing the body at 0.3 m/s and running idle for 0.1 s keeps speed above 0.2, so the P pawl is not holding.
  - `it('travels a gear request one step per SHIFT_STEP_S')`:
    - Send `request-gear D` with brake 0.2.
    - After the first step the stick is `{row:0,seated:false}`.
    - After `run(...)` of `4 * SHIFT_STEP_S + H`, `gear` is `'D'` and the stick is seated.
    - At no intermediate snapshot is `gear === 'R'`.
  - `it('stops travel when the brake drops mid-path')`:
    - Request D, run 0.15 s with brake 0.2, then run 0.3 s with brake 0.
    - `gearRejected` appears exactly once across the steps, and the stick holds where it reached, with `gear 'N'`.
  - `it('lets a manual shift cancel travel and a new request replace it')`:
    - Request D, then on the next step a `left` seats at the current row and no further moves happen.
    - Request D, then request P one step later: the stick ends seated at P.
  - `it('settles back to P seated with no travel pending')`: request D, step once, call `f.rig.settle(spawn)`; telemetry shows `PARKED_SHIFTER` and stays there after 1 s.
  - Update the `shift()` helper (line 56) to step `frame({brake:0.2})` for `pathTo(...).length * SHIFT_STEP_S + H` before asserting. Keep its existing assertions.
  - `enforces gear and parking-brake interlocks` and `rejects a gear request at 0.5 m/s` keep their expectations. A rejected request is rejected on its first step.
- [ ] **Step 2:** Run `npx vitest run src/vehicle/vehicle.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement in `rig.ts`:
  - Replace `let gear` with `let shifter = PARKED_SHIFTER`, `let travel: ShiftMove[] = []` and `let travelClockS = 0`. Derive `gear` with `engagedGear(shifter)` wherever it is read.
  - `settle()` resets all three.
  - Add a local `allowed()` that returns `totalSpeed < GEAR_SPEED_MPS && brake >= GEAR_BRAKE`.
  - For a `shift` action:
    - Clear `travel`.
    - Compute `next = stepShifter`. If `next` is null, skip it.
    - Else if `!allowed()`, push `gearRejected`.
    - Else set `shifter = next`.
  - For a `request-gear` action:
    - Compute the path. If it is empty, do nothing.
    - Else if `!allowed()`, push the rejection and clear `travel`.
    - Else set `travel = path` and `travelClockS = SHIFT_STEP_S`, so the first move is applied this step.
  - After the actions, if `travel` is not empty, add `h` to `travelClockS`. When `travelClockS >= SHIFT_STEP_S`, subtract `SHIFT_STEP_S`. If `allowed()`, apply `travel.shift()`. Otherwise push `gearRejected` and clear `travel`.
  - The snapshot adds `shifter`.
- [ ] **Step 4:** Run `npx vitest run src/vehicle src/render/preview.test.ts`. Expected: PASS. Where `preview.test.ts:957` asserts D right after enqueueing, advance by `5 * SHIFT_STEP_S` first.
- [ ] **Step 5:** Run `npm run typecheck`. Expected: no errors.
- [ ] **Step 6:** Commit `feat(vehicle): rig-owned gated shifter with travel requests (#32)`.

### Task 3: Keyboard arrows and gamepad D-pad

**Files:**
- Modify: `src/input/controller.ts`:
  - `movementKeys` (line 51)
  - `gearKeys` (56), which is removed
  - `onKeyDown` (155–198)
  - `readGamepad` / `poll` (240–330)
- Test: `src/input/input.test.ts`

**Interfaces:**
- Consumes: `ShiftMove` and the `shift` action from Task 2.
- Produces: keyboard ArrowUp, ArrowDown, ArrowLeft and ArrowRight, and standard D-pad buttons 12–15, emit `{type:'shift', move}` on press edges.

- [ ] **Step 1: Write the failing tests** in `input.test.ts`, then rewrite the existing tests that use `Digit*` or arrow steering (lines 251, 297, 436–457, 675–717) to the new bindings:
  - `it('maps arrows to shift moves and never to driving')`: `keydown ArrowRight` → `poll().actions` is `[{type:'shift',move:'right'}]`; `poll().frame` throttle, brake and steering are 0 with ArrowUp held. The same applies to ArrowDown, ArrowUp and ArrowLeft.
  - `it('drives only with WASD')`: `KeyW` gives throttle 1, `KeyS` brake 1, and `KeyA` steering 1.
  - `it('emits one shift per physical press')`: a keydown followed by a `{repeat:true}` keydown gives one action.
  - `it('leaves Digit1-4 inert')`: no actions, and the default is not prevented.
  - `it('gives arrows to the selected mirror, and a held arrow does not shift after leaving mirror mode')`:
    - `M` then `ArrowLeft` gives no shift action (mirror tilt as before).
    - Cycle `M` until no mirror is selected while ArrowLeft is held: no shift.
    - `keyup` then `keydown ArrowLeft` gives one shift.
  - `it('shifts from arrows in calibrated gamepad mode too')`: arrows still emit `shift` when the source is the gamepad.
  - `it('maps standard D-pad edges to shift moves')`:
    - Give the `testGamepad()` fixture 16 buttons.
    - Pressing button 15 emits one `{type:'shift',move:'right'}`; holding it emits nothing more; release and press again emits another.
    - Buttons 12, 13 and 14 map to up, down and left.
  - `it('ignores the D-pad on non-standard mappings and on indices claimed by calibration')`:
    - With `mapping: ''`, button 15 emits nothing.
    - With `lookLeftButton: 14`, button 14 emits no shift (look only).
  - `it('keeps R/D buttons as travel requests')`: existing lines 599–617 stay green.
- [ ] **Step 2:** Run `npx vitest run src/input`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement:
  - Remove the arrow entries from `movementKeys` and remove `gearKeys` entirely.
  - Add `const shiftArrows: Record<string, ShiftMove>` for the four arrows.
  - In `onKeyDown`, after the mirror branch: if the key is a `shiftArrows` key, call `preventDefault`. Then, unless it is a repeat or the code is in `suppressed`, enqueue `shift`.
  - In `onKeyUp`, delete the code from `suppressed`.
  - `selectNextMirror` and `deselectMirror` keep using `suppressed` for arrows.
  - Gamepad: add `dpad: readonly boolean[]` (indices 12–15) to the read result. It is computed only when the mapping is standard and the index is not in the claimed set. Shift on rising edges, tracked in `gamepadEdges`.
- [ ] **Step 4:** Run `npx vitest run src/input`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(input): arrows and D-pad drive the gated shifter (#32)`.

### Task 4: HUD, copy, onboarding and README

**Files:**
- Modify: `src/ui/hud.ts` (lines 106–107 and 170–176)
- Modify: `src/messages.ts`: `keyboardSteer` (40), `keyboardPedals` (41), `keyboardGear` (42), `keyboardExtra` (43), `gamepadControls` (44), `gearRejected` (211) and `controlsHelp` (358)
- Modify: `README.md` (117–125)
- Test: `src/ui/ui.test.ts`, `src/ui/onboarding.test.ts`

**Interfaces:**
- Consumes: `shifterOf` and `GATE_GEARS` from Task 1.
- Produces: `export function gearLabel(t: VehicleTelemetry): string` in `hud.ts`. It returns the engaged gear when the stick is seated, otherwise `${GATE_GEARS[row]}…`.

- [ ] **Step 1: Write the failing tests** in `ui.test.ts`:
  - `it('labels the gear by stick position')`: seated at D gives `'D'`; `{row:1,seated:false}` gives `'R…'`; no `shifter` field gives `gear`.
  - `it('shows the transit label and pressed state from engaged gear')`: with telemetry `gear:'N', shifter:{row:3,seated:false}`, the gear field text is `'D…'` and no gear button has `aria-pressed="true"` except N.
  - Adjust any copy assertions that quote the old strings.
- [ ] **Step 2:** Run `npx vitest run src/ui`. Expected: FAIL.
- [ ] **Step 3:** Implement `gearLabel` and use it at line 170. Change the copy to:
  - `keyboardSteer`: `'A / D: đánh lái'`
  - `keyboardPedals`: `'W: ga · S: phanh, không phải lùi'`
  - `keyboardGear`: `'Giữ phanh (S), dùng phím mũi tên gạt cần số theo rãnh: P→D là → ↓ ↓ ↓ ←. Chọn R để lùi.'`
  - `keyboardExtra`: keep the content, and say the arrows tilt the mirror only after `M`.
  - `gamepadControls`: mention holding the brake and using the D-pad to move the stick, with the R / D buttons moving the stick automatically to that gear.
  - `controlsHelp`: rewrite with the same facts.
  - `gearRejected`: `'Chỉ gạt cần số khi xe dừng và đạp phanh ít nhất 20%.'`

  The README controls section states the same bindings in English.
- [ ] **Step 4:** Run `npx vitest run src/ui`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ui): gear transit label and gated-shifter copy (#32)`.

### Task 5: Cockpit candidate parts (opt-in `shifter`)

**Files:**
- Modify: `tools/generate-assets.mjs`:
  - add `SHIFTER_DEFAULT = false`
  - add `shifter` to `authoringProfile`, `buildGlb` and `writeAssets`
  - add a `--shifter` boolean CLI flag
- Modify: `tools/generate-assets.d.mts` (the option type)
- Modify: `tools/asset-workflow.mjs`: `check` and `review` accept `--shifter`, like the historical `--driver-seat` (commit a4e4679), and `'shifter'` is added to the review index list at line 129.
- Modify: `tools/asset-designs/vehicles.mjs`:
  - the dashboard cluster near lines 98–151
  - the CUV lever at 173–180
  - the cabin shifter parts at 197–200 and 211
- Modify: `src/world/assets.ts` (add optional-node validation next to the `DriverSeat` checks, lines 192 and 281)
- Modify: `src/render/asset-scene.ts` (`cockpitControls` and `apply`)
- Test: `src/render/asset-scene.test.ts`, the assets loader test that covers `DriverSeat`, and the generator sync/budget tests that `npm run assets:check` runs

**Interfaces:**
- Consumes: `shifterOf` and `GATE_GEARS` from Task 1; `INDICATOR_FLASH_HZ` and `PARKING_LEVER_RAD`.
- Produces:
  - Optional nodes `ShifterPivot`, `GearLampP`, `GearLampR`, `GearLampN` and `GearLampD`, plus a sedan `ParkingBrakeLever`.
  - In `asset-scene.ts`:
    - `export const GATE_NOTCH_X = 0`, `GATE_CHANNEL_X = 0.03` and `GATE_ROW_PITCH_M = 0.035` (row 0 is most forward, toward -Z).
    - `export function shifterOffset(s: ShifterState): [x: number, z: number]`.
    - `export function gearLampLit(t: VehicleTelemetry, gear: Gear): boolean`.

- [ ] **Step 1: Write the failing tests** in `asset-scene.test.ts`:
  - `it('places ShifterPivot from the shifter state and tolerates its absence')`:
    - Seated P is at the authored position.
    - `{row:3,seated:false}` is at the authored position plus `[GATE_CHANNEL_X, 0, 3*GATE_ROW_PITCH_M]`.
    - With previous seated P and current `{row:0,seated:false}` at alpha 0.5, the pivot is halfway.
    - A vehicle without the node does not throw.
  - `it('lights the engaged gear lamp and blinks the stick row in transit')`:
    - Seated D: only `GearLampD` is visible.
    - `{row:1,seated:false}`: `GearLampR` follows `Math.floor(simTime * INDICATOR_FLASH_HZ * 2) % 2 === 0`, and the others are hidden.
  - `it('lifts any ParkingBrakeLever')`: the existing lever assertion also passes for a sedan template that has the node.
  - In the loader test, `it('rejects more than one ShifterPivot or a scaled one')`.
  - In the generator tests:
    - `buildGlb('sedan', {shifter:true})` and `buildGlb('cuv', {shifter:true})` contain all five new nodes plus `ParkingBrakeLever`.
    - Default `buildGlb` still equals the public GLBs (the existing sync test).
    - The candidate is within 10,000 triangles.
- [ ] **Step 2:** Run `npx vitest run src/render src/world tools`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the generator, behind `data.shifter`:
  - **Static cabin:** remove the shifter stalk and knob (`[0, 0.49, -1.12]` and `[0, 0.565, -1.12]`). Add a gate plate around x=0, z≈-1.12 at the console top (y≈0.428):
    - dark notch strips at P, R, N and D, with the row pitch from `GATE_ROW_PITCH_M`, P at the most forward row;
    - a dark channel strip at `GATE_CHANNEL_X`;
    - box-built letter glyphs left of the notches.
  - **`ShifterPivot`:** a node at the P notch on the plate surface, whose mesh is the stalk and knob.
  - **`GearLampP/R/N/D`:** dim glyphs in the dashboard mesh, and lit glyph meshes at `litZ` in a row near the existing cluster lamps. Each letter is built from boxes, like `parkLamp`.
  - **Sedan `ParkingBrakeLever`:** same parts and hinge as the CUV, beside the gate (x≈0.08, z≈-0.64), with a base in the static cabin.

  Without `data.shifter`, the output is byte-identical to today's. In `asset-scene.ts`, find the nodes, hide the lamps at load, record the authored pivot position, and update them in `apply` with the interpolated `shifterOffset`. The loader validates at most one `ShifterPivot`, unrotated and unscaled.
- [ ] **Step 4:** Run `npx vitest run` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Generate and check the candidate:
  - `npm run assets:generate -- --vehicle sedan --shifter --out <session>/candidate`
  - `npm run assets:check -- --vehicle sedan --candidate <session>/candidate --shifter`

  Do the same for the CUV. Expected: the parity and budget checks pass.
- [ ] **Step 6:** Commit `feat(assets): opt-in gated shifter, gear lamps and sedan lever (#32)`.

### Task 6: Browser specs and lesson driver

**Files:**
- Modify: `tests/browser/lesson-driver.ts` (lines 425 and 569, plus the gear-press logic)
- Modify: `tests/browser/driving.spec.ts` (lines 126, 148, 479 and 598)
- Modify: `tests/browser/phase-6.spec.ts` (lines 32, 43 and 52)

**Interfaces:**
- Consumes: `pathTo` and `shifterOf` from Task 1, and `SHIFT_STEP_S`.

- [ ] **Step 1:** In `lesson-driver.ts`, replace each `press(gearKey)` and `press('Digit1')` with a helper. The helper presses the arrow for `pathTo(shifterOf(tel), target)[0]`, at most one per `SHIFT_STEP_S` of wall time, with the brake input held at ≥0.5. Map moves to keys: `{up:'ArrowUp', down:'ArrowDown', left:'ArrowLeft', right:'ArrowRight'}`.
- [ ] **Step 2:** In `driving.spec.ts`, replace the `Digit4` steps with an arrow sequence while holding `KeyS`. Assert that the gear text is `'D'` and that it read `'N…'`/`'R…'`/`'N…'`-style transit labels at least once during the sequence. Steering specs that used ArrowLeft and ArrowRight switch to KeyA and KeyD. Add `test('arrow keys shift P→D and D→P→R through the gate')`, which asserts telemetry `gear` after each press.
- [ ] **Step 3:** In `phase-6.spec.ts`, replace the digit presses with the same arrow sequences.
- [ ] **Step 4:** Run `npx playwright test tests/browser/driving.spec.ts tests/browser/phase-6.spec.ts tests/browser/lesson-completion.spec.ts --trace off`. Expected: PASS.
- [ ] **Step 5:** Commit `test(browser): drive lessons through the gated shifter (#32)`.

### Task 7: Candidate review captures and the developer approval gate

**Files:**
- Modify: `tests/browser/fixtures/phase-8.ts` (add `setShifter(state, parkingBrake)` and a `'console'` shot, a look-down at the gate and the cluster, following the `setLamps`/`setShot` pattern)
- Modify: `tests/browser/asset-review.spec.ts` (add a shifter review test beside the lamp review at lines 280–320)

- [ ] **Step 1:** Add a review test that captures the `console` and `neutral` shots for these states:
  - P seated with the parking brake on
  - in transit at row 2
  - R seated with the parking brake off
  - D seated with the parking brake off

  It writes `shifter.json` (GLB sha256, `visualApproval: 'pending'`) and `review.html` under `${vehicle}-shifter`. It is skipped when the served GLB has no `ShifterPivot`.
- [ ] **Step 2:** For each vehicle, run `npm run assets:review -- --vehicle <id> --candidate <session>/candidate --shifter --out <session>/review-<id>`. Expected: the automated part passes and the report says visual approval is pending. Record the main-pass draw calls against the 100/140 limits.
- [ ] **Step 3:** Commit Task 7's test code, then push.
- [ ] **Step 4:** **Stop.** Send the developer the before/after captures (neutral cockpit, console look-down, cluster, all mirrors), both candidate SHA-256s, the draw-call numbers and the inferred-geometry notes (the sedan lever is original, derived from the CUV). Wait for explicit approval by hash and appearance.

### Task 8: Promotion (only after approval)

**Files:**
- Modify: `tools/generate-assets.mjs` (`SHIFTER_DEFAULT = true` with an approval docblock; retire `--shifter`)
- Modify: `tools/asset-workflow.mjs` (retire `--shifter`)
- Modify: `public/assets/vehicles/sedan.glb`, `public/assets/vehicles/cuv.glb` (regenerated)
- Modify: `docs/asset-pipeline.md` (add an issue #32 promotion paragraph with the new SHA-256s, after the #25 paragraph)
- Modify: `tests/browser/asset-review.spec.ts` (the shifter review asserts that the nodes are present instead of skipping)

- [ ] **Step 1:** Make the change and run `node tools/generate-assets.mjs`. Confirm that `sha256sum public/assets/vehicles/*.glb` equals the approved candidate hashes.
- [ ] **Step 2:** Run `npm run assets:check`, `npm run build`, `npx vitest run` and `npx playwright test --trace off`. Expected: all PASS.
- [ ] **Step 3:** Commit `feat(assets): promote approved gated shifter GLBs (#32)`, then push and update the PR body.
