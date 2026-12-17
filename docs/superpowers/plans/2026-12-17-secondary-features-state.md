# Secondary Features State (Seatbelt, Hazard, Ignition) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Seatbelt, hazard light and ignition become real vehicle state, shown on the 3D cluster and the Telemetry panel, with ignition deciding whether the car is alive. Closes #96 · Part of #90 (task 1).

**Architecture:** The rig owns three booleans and reports them in `VehicleTelemetry`, exactly as it does for `headlights` and `wipers`. Every display (asset scene, HUD, audio) reads telemetry. Three new input actions are fed by provisional keyboard keys. Two new cluster lamp nodes ship in the sedan/CUV GLBs behind an opt-in generator option until the developer approves them.

**Tech Stack:** TypeScript, Three.js, cannon-es, Vitest, Playwright; GLBs authored by `tools/asset-designs/vehicles.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-17-secondary-features-state-design.md`

## Global Constraints

- Every session and lesson still starts with ignition **on**; seatbelt starts **unbuckled**; hazard **off**.
- Ignition off: no drive force (pedal drive **and** creep), brakes/steering/shifter/parking brake still work.
- `indicatorLit(t, side)` is the single flash rule: hazard flashes both sides; otherwise indicator needs ignition on.
- Keys: `B` seatbelt, `H` hazard, `I` ignition (provisional; no gamepad/wheel/calibration/Controls Guide changes).
- No new sound effects; engine audio level goes to zero with ignition off using the existing smoothing.
- New GLB lamp nodes: `SeatbeltLamp`, `HazardLamp`; opt-in generator option `secondary` (default off until approved). Promotion only after the user approves hashes and appearance (`docs/asset-pipeline.md`).
- UI text is Vietnamese in `src/messages.ts`. Browser specs added go in `tests/browser/affected-map.json` and wait on the app, not the clock (`tests/browser/frames.ts`).
- Before the PR run `npm run typecheck`, `npm test`, and `npm run test:affected`. Commit messages end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Ignition toggled off while rolling: car coasts (no lurch, no stop), brakes still stop it. (Task 1)
2. Car at rest in D, parking brake off, ignition off: no creep. Back on: creep resumes. (Task 1)
3. `settle()` (lesson restart/reset) restores ignition on, seatbelt off, hazard off. (Task 1)
4. Hazard and an indicator both set: both sides flash; hazard off returns to the indicator alone; ignition off kills the indicator but not hazard. (Task 2)
5. Held key (`event.repeat`) does not flap a toggle; keys typed in a text field do nothing. (Task 1)
6. Ignition-off hint must not collide with the weather hint; weather hint returns when ignition is back on. (Task 3)

---

### Task 1: State, actions, rig and provisional keys

**Files:**
- Modify: `src/contracts.ts`, `src/vehicle/rig.ts`, `src/input/controller.ts`
- Modify (fixtures, mechanical): every test file that builds a `VehicleTelemetry` with `wipers:` (found by `npm run typecheck`)
- Test: `src/vehicle/vehicle.test.ts`, `src/input/input.test.ts`

**Interfaces:**
- Produces: `InputAction` gains `{ type: 'toggle-seatbelt' } | { type: 'toggle-hazard' } | { type: 'toggle-ignition' }`; `VehicleTelemetry` gains required `ignition: boolean`, `seatbelt: boolean` (true = buckled), `hazard: boolean`. Later tasks read these.

- [ ] **Step 1: Write failing rig tests** in `src/vehicle/vehicle.test.ts`, following the existing headlights/wipers toggle tests there:
  - `settle` then telemetry: `ignition === true`, `seatbelt === false`, `hazard === false`.
  - each toggle action flips its field; a second toggle flips it back; `settle` resets all three after they were changed.
  - at rest in D with parking brake off and brake 0: after N steps default speed rises (creep); with `toggle-ignition` applied first it stays 0; toggling back on creeps again.
  - moving (give the body speed as the existing tests do) with ignition off and throttle 1: speed never increases and decays only by rolling resistance; with brake 1 it stops. Reported `throttle` still equals the pedal.
- [ ] **Step 2: Write failing controller tests** in `src/input/input.test.ts`, mirroring the existing `KeyL` headlight test: `KeyB`/`KeyH`/`KeyI` keydown enqueue `toggle-seatbelt`/`toggle-hazard`/`toggle-ignition`; `repeat: true` enqueues nothing; keydown while a text field is the target enqueues nothing.
- [ ] **Step 3: Run** `npx vitest run src/vehicle/vehicle.test.ts src/input/input.test.ts` — expect FAIL.
- [ ] **Step 4: Implement.** Types in `contracts.ts`. In `rig.ts` add `let ignition = true, seatbelt = false, hazard = false;` beside `headlights`/`wipers`, reset them in `settle`, flip them in the action loop, and publish them in telemetry. In the propulsion block set `propulsion` to 0 when `!ignition` (skips pedal and creep; resistance stays). In `controller.ts` add the three codes to the key-handling condition and branches next to `KeyL`/`KeyK`.
- [ ] **Step 5: Fix fixtures.** Run `npm run typecheck`; add `ignition: true, seatbelt: false, hazard: false` after `wipers: false` (or `true`) in each failing fixture (a `sed` over the listed test files is fine). Expected: typecheck clean.
- [ ] **Step 6: Run** `npm run typecheck` and `npx vitest run` — expect PASS.
- [ ] **Step 7: Commit** `feat(#96): seatbelt, hazard and ignition state, actions and provisional keys`.

### Task 2: Hazard flash rule and cluster node wiring

**Files:**
- Modify: `src/render/asset-scene.ts`
- Test: `src/render/asset-scene.test.ts`, `src/audio/driving-events.test.ts`

**Interfaces:**
- Consumes: Task 1 telemetry fields.
- Produces: `indicatorLit(telemetry, side)` (same signature) now implements the hazard/ignition rule. `cockpitControls` finds optional `SeatbeltLamp` and `HazardLamp` nodes (hidden at load).

- [ ] **Step 1: Write failing tests** in `asset-scene.test.ts` (follow the existing headlight-lamp and indicator tests; use the file's fake-vehicle helper to add `SeatbeltLamp`/`HazardLamp` nodes):
  - `indicatorLit` at a flash-on time: hazard on, indicator off → both `left` and `right` true; indicator `left` + ignition on → left only; indicator `left` + ignition off → false; hazard on + ignition off → both true; at flash-off time all false.
  - `exteriorLampState` left/right follow the same rule.
  - Applied frame, ignition on, unbuckled: `SeatbeltLamp.visible` true; buckled: false. Hazard on at flash-on time: `HazardLamp.visible` true, at flash-off time false.
  - Applied frame, ignition off, with parking brake on, headlights on, wipers on, gear D engaged and indicator set: `ParkingBrakeLamp`, `HeadlightLamp`, `WiperLamp`, every `GearLamp*`, `SeatbeltLamp` and the indicator arrows are invisible; needle rotation equals `speedometerAngleRad(0)` even when speed is non-zero. With hazard also on at flash-on time: arrows and `HazardLamp` are visible.
  - Vehicle without the new nodes: `apply` does not throw.
- [ ] **Step 2: Write failing tick test** in `driving-events.test.ts`: indicator set + ignition off produces no indicator tick event; hazard on produces ticks.
- [ ] **Step 3: Run** `npx vitest run src/render/asset-scene.test.ts src/audio/driving-events.test.ts` — expect FAIL.
- [ ] **Step 4: Implement** in `asset-scene.ts`: add the two nodes to `cockpitControls` (and to the hide-at-load list); change `indicatorLit` to `flashOn && (hazard || (indicator === side && ignition))`; in `apply`, when `!now.ignition` hide parking/headlight/wiper/seatbelt/gear lamps and use `speedometerAngleRad(0)`; otherwise existing behaviour plus `seatbelt` visible when `!now.seatbelt`; `hazard` visible when `now.hazard` at flash-on. Reuse one flash-phase helper rather than repeating the `Math.floor(...)` expression.
- [ ] **Step 5: Run** the same command — expect PASS.
- [ ] **Step 6: Commit** `feat(#96): hazard flash rule and ignition-aware cluster`.

### Task 3: Telemetry panel lamps, dimming and engine-off hint

**Files:**
- Modify: `src/ui/hud.ts`, `src/style.css`, `src/messages.ts`
- Test: `src/ui/ui.test.ts`

**Interfaces:**
- Consumes: Task 1 telemetry fields. Existing `symbolLamp`, `indicatorLamp`, `updateWeatherHint`.
- Produces: message keys `seatbelt` ("Dây an toàn"), `hazard` ("Đèn khẩn cấp"), `engineOffHint` ("Động cơ tắt: nhấn I để khởi động").

- [ ] **Step 1: Write failing tests** in `ui.test.ts` (use the existing HUD telemetry fixtures):
  - Ignition on, unbuckled: seatbelt lamp `[data-lamp="seatbelt"]` has `data-on="true"`; buckled → `"false"`. Hazard on → `[data-lamp="hazard"]` and both arrow lamps `data-on="true"`; hazard off + indicator `left` → only left arrow on.
  - Ignition off: panel has `data-ignition="off"`; speed text, gear text and gear cells are empty; headlight/wiper/seatbelt/parking lamps `data-on="false"`; indicator `left` alone leaves arrows off; hazard on still lights both arrows and the hazard lamp. Ignition on again restores `data-ignition="on"` and values.
  - Hint: ignition off → weather-hint node visible with `vi.engineOffHint`; ignition back on → hidden if no weather hint, or the weather hint text returns when `updateWeatherHint('headlightsHint')` was set.
  - Lamps have accessible names (title/aria-label).
- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** in `hud.ts`: two `symbolLamp` calls (seatbelt: simple seated-person-with-diagonal-belt path; hazard: triangle outline path, 16x16 viewBox) appended to `lamps`; extend `symbolLamp`'s name type; set `telemetryNode.dataset.ignition`; branch the `update` body on `telemetry.ignition`; make `renderWeatherHint` show `engineOffHint` while ignition is off and the weather hint otherwise, calling it when ignition changes. In `style.css` give the two new lamps a red on-state (animation blinking for hazard only, seatbelt steady) and a dim rule for `[data-ignition='off']` that does not change panel size. Add the three message keys to `messages.ts`.
- [ ] **Step 4: Run** the same command — expect PASS; then `npm run typecheck`.
- [ ] **Step 5: Commit** `feat(#96): telemetry panel seatbelt, hazard and ignition display`.

### Task 4: Engine audio follows ignition

**Files:**
- Modify: `src/audio/engine-model.ts`, `src/audio/driving.ts`
- Test: `src/audio/models.test.ts`, `src/audio/driving.test.ts`

**Interfaces:**
- Consumes: `telemetry.ignition`. Produces: `EngineInput` gains `ignition: boolean`.

- [ ] **Step 1: Write failing tests:** in `models.test.ts`, stepping the engine with `ignition: false` for enough time drives `level` to ~0 (below 0.01) and with `ignition: true` brings it back up (same smoothing, no new constants unless needed); in `driving.test.ts`, feeding telemetry with `ignition: false` then true moves the engine gain target to ~0 and back, while tyre scrub gain is unaffected.
- [ ] **Step 2: Run** `npx vitest run src/audio` — expect FAIL.
- [ ] **Step 3: Implement:** add `ignition` to `EngineInput`, make `stepEngine` aim `level` at 0 when false, and set `engineInput.ignition = telemetry.ignition` in `driving.ts`. Update the initial `engineInput` literal.
- [ ] **Step 4: Run** `npx vitest run src/audio && npm run typecheck` — expect PASS.
- [ ] **Step 5: Commit** `feat(#96): engine sound follows ignition`.

### Task 5: Cluster lamps in the GLBs (candidate gate)

**Files:**
- Modify: `tools/asset-designs/vehicles.mjs`, `tools/generate-assets.mjs`, `tools/asset-workflow.mjs` (option plumbing and `--secondary` flag, as `--telltales` was), `docs/asset-pipeline.md`
- Test: the generator/loader tests that cover `telltales` (find with `grep -rn telltales src tools tests`)

**Interfaces:**
- Produces: `buildGlb(id, { secondary })` (default `SECONDARY_DEFAULT = false`); with it on, both vehicles have lit nodes `SeatbeltLamp` (red) and `HazardLamp` (red) with dim prints merged into `Dashboard`.

- [ ] **Step 1: Write failing tests** next to the telltale tests: with `{ secondary: true }` the parsed vehicle GLB contains `SeatbeltLamp` and `HazardLamp` with a mesh each; with default options it contains neither and the public GLBs still match default generation (existing sync test). Triangle count stays within the vehicle budget.
- [ ] **Step 2: Run** the asset tests — expect FAIL.
- [ ] **Step 3: Implement** the option plumbing like `telltales`, and in `vehicles.mjs` add `seatbeltGlyph(color, z)` and `hazardGlyph(color, z)` built from the file's `part`/`arcParts` helpers (about 2 x 1.5 cm, 2.5 mm strokes, red lit and dim print variants), placed on the cluster clear of the arrows, park lamp, headlight/wiper lamps and gear readout, for the neutral eye over the wheel rim (sedan: free cluster space beside the dial; CUV: next to the telltale pair below the left arrow; pick exact spots from a candidate review capture).
- [ ] **Step 4: Run** the asset tests and `npm run assets:check` — expect PASS.
- [ ] **Step 5: Generate and review candidates** outside the repo, per `docs/asset-pipeline.md`: `npm run assets:generate -- --vehicle sedan --secondary --out <scratch>\candidate`, same for `cuv`, then `npm run assets:check` and `npm run assets:review` with `--candidate`. Capture neutral cockpit shots with the lamps lit and dim (drive the real app with the candidate bytes). Send the captures and SHA-256 hashes to the user.
- [ ] **Step 6: STOP for approval.** Do not promote until the user approves hashes and appearance. On approval: set `SECONDARY_DEFAULT = true`, retire the flag, regenerate with `node tools\generate-assets.mjs`, confirm hashes match the approved ones, update the promotion paragraph in `docs/asset-pipeline.md` (like the #64 one), run `npm run assets:check` and the full unit suite.
- [ ] **Step 7: Commit** `feat(#96): seatbelt and hazard cluster lamps (candidate)`, then `feat(#96): promote seatbelt and hazard lamps` after approval.

### Task 6: Browser coverage, docs and PR

**Files:**
- Create: `tests/browser/secondary-features.spec.ts`
- Modify: `tests/browser/affected-map.json`, `README.md` only if it lists keys, `docs/images/` screenshot for the PR

**Interfaces:**
- Consumes: Tasks 1-5; `tests/browser/frames.ts` helpers and the fixtures other specs use for driving.

- [ ] **Step 1: Write the spec** `@smoke`-tagged only if it is cheap: start a free drive, press `B`, `H`, `I` and assert on the HUD: seatbelt lamp turns off, hazard lamp and both arrows turn on, `I` sets `data-ignition="off"` and the engine-off hint shows, throttle held for a moment leaves speed at 0 in D, `I` again restores it. Use frame helpers, no clock waits.
- [ ] **Step 2: Register** the spec in `tests/browser/affected-map.json` under the entries for `src/vehicle/**`, `src/input/**`, `src/ui/**`, `src/render/**` and `src/audio/**`.
- [ ] **Step 3: Run** `npx playwright test secondary-features --trace off` — expect PASS; then `npm run test:affected` — expect PASS (or note any fall back to full suite).
- [ ] **Step 4: Screenshot** the cockpit and panel (ignition on with seatbelt lamp, hazard flashing, ignition off) into `docs/images/secondary-features/`.
- [ ] **Step 5: Open the PR** (title "Secondary features: seatbelt, hazard and ignition state (#96)", body "Closes #96 · Part of #90", mirror the PR template headings, screenshots with absolute commit-pinned URLs), then bind it with the ccd_pr tools.
- [ ] **Step 6: Commit** `test(#96): browser coverage for seatbelt, hazard and ignition`.
