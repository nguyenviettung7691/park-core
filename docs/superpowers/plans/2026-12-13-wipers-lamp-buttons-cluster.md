# Wipers, Lamp Buttons and Cluster Lamps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the wipers visibly sweep the driver-view rain layer, give headlights/wipers controller buttons (L3 tap/hold on gamepads, calibration steps everywhere), and add headlight/wiper telltales to the sedan and CUV clusters.

**Architecture:** The wiper sweep is pure state in `DropsState` (`src/render/windscreen.ts`), drawn by the existing 2D overlay. Lamp buttons become two optional calibration keys; a small pure tap/hold tracker (`src/input/lamp-buttons.ts`) turns one button into headlights (tap) and wipers (hold) when no wiper button is bound. Cluster telltales are two new optional cockpit nodes authored in the vehicle generator and toggled in `asset-scene.ts`; the regenerated GLBs pass the asset candidate gate before promotion.

**Tech Stack:** TypeScript, Vite, Three.js, Vitest (jsdom), Playwright; Node generator scripts in `tools/`.

**Spec:** `docs/superpowers/specs/2026-12-13-wipers-lamp-buttons-cluster-design.md` (issue #64, part of #44)

## Global Constraints

- Hold threshold: **0.5 s**. Wiper cycle: **about one round trip per second**.
- No change to rain rate (12 drops/s × strength), drop cap (150), drop look, headlight lighting or wet grip.
- No calibration version bump; absent keys mean unbound. Existing records must stay valid.
- Wheels get no default lamp buttons; the button-10 headlight fallback no longer applies to wheels.
- No 3D wiper arms. New GLBs are promoted to `public/assets/vehicles` only after the user approves the candidate SHA-256s and appearance (`docs/asset-pipeline.md`, "Candidate loop and approval").
- Vehicle gates: ≤10,000 vehicle triangles, ≤100 sandbox / ≤140 lesson main-pass draw calls.
- UI copy is Vietnamese, in `src/messages.ts` (`vi`).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; reference `(#64)` in the subject.
- Before the PR: `npm run typecheck`, `npm test`, full `npm run test:browser` (CI runs only `@smoke`).

## Review Focus

1. **Wipers switched off mid-stroke, then on again quickly:** the blade must not jump; it continues from where it is. → Task 1 test `turning on again mid-return continues from the current phase`.
2. **L3 held across a pause/resume or reset:** must not fire wipers on resume, nor headlights on release. → Task 3 test `a lamp button already held at clear() stays inert until released`.
3. **A user who calibrated the same button for something else (e.g. recenter on L3):** the gamepad L3 fallback must not fire lamps. → Task 3 test `fallback L3 is ignored when another binding claims it`.
4. **Old gamepad record with R/D bound (pre-v3 layout migrated):** must still get the L3 fallback only if it is a standard-mapping pad without wheel R/D. → Task 3 test `records with reverse/drive buttons get no lamp fallback`.
5. **Paused with drops on screen:** the overlay stays hidden while paused and blades don't advance (render loop not ticking). Covered by the existing `hide()` path; Task 1 test `no time passing means no blade motion` pins the state side.

---

### Task 1: Wiper sweep state and clearing

**Files:**
- Modify: `src/render/windscreen.ts`
- Test: `src/render/windscreen.test.ts`

**Interfaces:**
- Produces (in `windscreen.ts`):
  - `export interface WiperState { readonly phase: number; readonly on: boolean }` — `phase` in `[0, 1)`, `0` = parked; one cycle (up stroke then return) per `WIPER_CYCLE_S`.
  - `DropsState` gains `readonly wiper: WiperState`; `sinceWipeS` and `WIPE_INTERVAL_S` are removed.
  - `export const WIPER_CYCLE_S = 1;`
  - `export interface WiperBlade { readonly pivotX: number; readonly pivotY: number; readonly length: number }` — screen fractions, pivots below the bottom edge (`pivotY > 1`).
  - `export const WIPER_BLADES: readonly WiperBlade[]` (two blades, tandem: both rotate the same way).
  - `export function wiperAngleRad(phase: number): number` — 0 at phase 0 and 1 (blade flat, pointing +x, off-screen), max sweep angle at phase 0.5; smooth (e.g. `(1 - cos(2πphase)) / 2 × sweep`).
  - `export function bladeTip(blade: WiperBlade, angleRad: number): [x: number, y: number]` — `[pivotX + length·cos a, pivotY − length·sin a]`.
  - `stepDrops(state, dtS, rain, wipers, random)` keeps its signature.

Clearing rule (all in screen fractions, so the drawn blade, an affine image of the same segment, matches exactly): for each blade, a drop is removed when its angle about the pivot, `atan2(pivotY − y, x − pivotX)`, lies between this step's start and end blade angles (inclusive) and its distance to the pivot is ≤ `length`. Wiper phase advances by `dtS / WIPER_CYCLE_S` while `on` or while mid-cycle (`phase > 0`); on reaching 1 it parks at 0 and, if `on` is false, stays parked. Turning on from parked starts a cycle; turning on mid-return continues from the current phase. Builder chooses pivots/length/sweep so the Task 1 coverage test passes.

- [ ] **Step 1: Replace the old once-a-second test and write the failing tests** in `windscreen.test.ts` (keep the existing build-up, cap and no-rain tests; update `run` to read the new state):

```ts
function grid(): DropsState {
  const drops = [];
  for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) drops.push({ x: (i + 0.5) / 20, y: (j + 0.5) / 20, radiusPx: 2 });
  return { ...emptyDrops(), drops };
}
it('one wiper cycle clears at least 90% of a dry-weather glass', () => {
  expect(run(WIPER_CYCLE_S, 0, true, grid()).drops.length).toBeLessThanOrEqual(40);
});
it('clears only drops a blade has passed: a quarter cycle leaves drops the blades have not reached', () => {
  const after = run(WIPER_CYCLE_S / 4, 0, true, grid()).drops.length;
  expect(after).toBeGreaterThan(40);
  expect(after).toBeLessThan(400);
});
it('keeps the glass mostly clear in a storm with wipers on', () => {
  const s = run(10, 1, true);
  expect(s.drops.length).toBeLessThan(run(10, 1, false).drops.length / 3);
});
it('wipers off leaves the blades parked and drops untouched', () => {
  const s = run(2, 0, false, grid());
  expect(s.wiper.phase).toBe(0);
  expect(s.drops).toHaveLength(400);
});
it('switching off mid-stroke finishes the cycle, then parks', () => {
  const mid = run(0.3, 0, true);
  expect(mid.wiper.phase).toBeGreaterThan(0);
  const parked = run(0.75, 0, false, mid);
  expect(parked.wiper.phase).toBe(0);
  expect(run(1, 0, false, parked).wiper.phase).toBe(0);
});
it('turning on again mid-return continues from the current phase', () => {
  const returning = run(0.3, 0, false, run(0.4, 0, true));
  const resumed = stepDrops(returning, 1 / 60, 0, true, random);
  expect(resumed.wiper.phase).toBeCloseTo(returning.wiper.phase + 1 / 60 / WIPER_CYCLE_S, 6);
});
it('no time passing means no blade motion', () => {
  const s = run(0.2, 0, true, grid());
  expect(stepDrops(s, 0, 0, true, random)).toEqual(s);
});
it('wiperAngleRad is 0 parked and largest mid-cycle', () => {
  expect(wiperAngleRad(0)).toBe(0);
  expect(wiperAngleRad(0.5)).toBeGreaterThan(wiperAngleRad(0.25));
  expect(wiperAngleRad(1)).toBeCloseTo(0, 9);
});
```

- [ ] **Step 2: Run** `npx vitest run src/render/windscreen.test.ts` — Expected: FAIL (`WIPER_CYCLE_S` / `wiperAngleRad` not exported, `wiper` undefined).
- [ ] **Step 3: Implement** the interfaces above in `windscreen.ts`; `emptyDrops()` returns `wiper: { phase: 0, on: false }`. When a step's phase would cross 1, clear with the angle range up to the end of the cycle (angle 0) and park.
- [ ] **Step 4: Run** `npx vitest run src/render/windscreen.test.ts` and `npm run typecheck` — Expected: PASS, no type errors (`preview.ts` call is unchanged).
- [ ] **Step 5: Commit** `feat(weather): wiper blades sweep drops off the glass (#64)`.

### Task 2: Wiper blades on the overlay

**Files:**
- Modify: `src/render/windscreen.ts` (`createWindscreenOverlay().draw`)
- Test: `src/render/windscreen.test.ts`

**Interfaces:**
- Consumes: `WIPER_BLADES`, `wiperAngleRad`, `bladeTip`, `DropsState.wiper` from Task 1.
- Produces: `draw(state, visible)` unchanged signature; also paints each blade as a dark stroke from pivot to tip (`moveTo`/`lineTo`, scaled by CSS width/height) whenever `state.wiper.phase > 0`.

Repaint rule: repaint when there are drops, a blade is off-park, or the previous frame painted something; skip when the glass was and stays dry with blades parked (existing optimisation).

- [ ] **Step 1: Write failing tests** (extend `fakeContext` with `moveTo`, `lineTo`, `lineCap`):
  - `draws two blade strokes while the wipers are mid-cycle`: draw `run(0.25, 0, true)` visible → `lineTo` called 2 times, and `stroke` called at least 2 times.
  - `draws no blades while parked`: draw `run(2, 1, false)` → `lineTo` not called.
  - `clears once when the blades park on a dry glass, then stops repainting`: draw mid-cycle state, then a parked dry state twice → `clearRect` called exactly 2 times in total.
- [ ] **Step 2: Run** `npx vitest run src/render/windscreen.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the blade painting in `draw` (stroke style e.g. `rgba(20, 22, 26, 0.85)`, width ~6 CSS px, round caps — builder's call).
- [ ] **Step 4: Run** the same tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(weather): draw the wiper blades in the driver view (#64)`.

### Task 3: Lamp button calibration keys and L3 tap/hold

**Files:**
- Create: `src/input/lamp-buttons.ts`, `src/input/lamp-buttons.test.ts`
- Modify: `src/contracts.ts` (`ControllerCalibration`), `src/input/calibration.ts` (`OPTIONAL_BUTTON_KEYS`), `src/input/profiles.ts` (`XBOX_BUTTONS`, `XBOX_BUTTON_NAMES`, remove `DEFAULT_HEADLIGHTS_BUTTON` export or keep it as the fallback constant), `src/input/controller.ts`
- Test: `src/input/input.test.ts`

**Interfaces:**
- Produces:
  - `ControllerCalibration` gains `readonly headlightsButton?: number; readonly wipersButton?: number;`
  - `OPTIONAL_BUTTON_KEYS` appends `'headlightsButton', 'wipersButton'` (in that order, last).
  - `XBOX_BUTTONS.headlightsButton = 10`; `XBOX_BUTTON_NAMES.headlightsButton = 'L3'`; `XBOX_BUTTON_NAMES` becomes `Partial<Record<OptionalButtonKey, string>>` (wipers has no default).
  - In `lamp-buttons.ts`:
    - `export const LAMP_HOLD_S = 0.5;`
    - `export interface LampBinding { readonly headlights: number | null; readonly wipers: number | null; readonly holdForWipers: boolean }`
    - `export function lampBinding(cal: ControllerCalibration, standardGamepad: boolean, claimed: ReadonlySet<number>): LampBinding` — `headlights = cal.headlightsButton ?? fallback`, where the fallback is `10` only if `standardGamepad && cal.reverseButton === undefined && cal.driveButton === undefined && !claimed.has(10)`; `wipers = cal.wipersButton ?? null`; `holdForWipers = wipers === null && headlights !== null`.
    - `export interface LampPressState { readonly downS: number | null; readonly fired: boolean; readonly blocked: boolean }`
    - `export const LAMP_PRESS_IDLE: LampPressState`
    - `export function stepLampPress(state: LampPressState, pressed: boolean, nowS: number, holdForWipers: boolean): { state: LampPressState; action: 'toggle-headlights' | 'toggle-wipers' | null }` — without `holdForWipers`: press edge → `toggle-headlights`. With it: press edge records `downS`; held ≥ `LAMP_HOLD_S` and not yet fired → `toggle-wipers` once; release before the threshold → `toggle-headlights`; release after firing → nothing. `blocked` (a press held at reset) ignores everything until release.
  - `createInputController(target, getGamepads, now: () => number = () => performance.now())` — milliseconds; the third parameter is new and optional.
  - Controller: `claimed` (already built in `readGamepad`) also includes `cal.headlightsButton`/`cal.wipersButton` when set; read lamp buttons through `lampBinding`; a bound `wipersButton` toggles on its press edge; `clear()`/reset marks a currently-held headlight button `blocked`.

- [ ] **Step 1: Write failing tests** in `lamp-buttons.test.ts`:

```ts
it('tap under 0.5 s toggles the headlights on release', () => {
  let s = LAMP_PRESS_IDLE;
  expect(stepLampPress(s, true, 0, true).action).toBeNull();
  s = stepLampPress(s, true, 0, true).state;
  expect(stepLampPress(s, false, 0.3, true).action).toBe('toggle-headlights');
});
it('holding 0.5 s toggles the wipers once, at the threshold', () => {
  let s = stepLampPress(LAMP_PRESS_IDLE, true, 0, true).state;
  const r1 = stepLampPress(s, true, 0.49, true); expect(r1.action).toBeNull(); s = r1.state;
  const r2 = stepLampPress(s, true, 0.5, true); expect(r2.action).toBe('toggle-wipers'); s = r2.state;
  const r3 = stepLampPress(s, true, 2, true); expect(r3.action).toBeNull(); s = r3.state;
  expect(stepLampPress(s, false, 2.1, true).action).toBeNull();
});
it('without hold-for-wipers a press toggles the headlights immediately', () => {
  expect(stepLampPress(LAMP_PRESS_IDLE, true, 0, false).action).toBe('toggle-headlights');
});
it('gamepad without lamp keys falls back to L3 with hold-for-wipers', () => {
  expect(lampBinding(calibrationForProfile('xbox-series-x', 'x'), true, new Set()))
    .toEqual({ headlights: 10, wipers: null, holdForWipers: true });
});
it('fallback L3 is ignored when another binding claims it', () => {
  const { headlightsButton: _, ...cal } = calibrationForProfile('xbox-series-x', 'x');
  expect(lampBinding(cal, true, new Set([10])).headlights).toBeNull();
});
it('records with reverse/drive buttons get no lamp fallback', () => {
  expect(lampBinding(calibrationForProfile('logitech-g29', 'g'), true, new Set()).headlights).toBeNull();
});
it('a bound wiper button turns off hold-for-wipers', () => {
  const cal = { ...calibrationForProfile('xbox-series-x', 'x'), wipersButton: 3 };
  expect(lampBinding(cal, true, new Set())).toEqual({ headlights: 10, wipers: 3, holdForWipers: false });
});
```

  and in `input.test.ts` (using the existing fake-gamepad helpers, injecting `now`):
  - `L3 tap then hold produces headlights then wipers actions` — tap 100 ms → one `toggle-headlights`; hold 600 ms → one `toggle-wipers`, no headlights on release.
  - `a lamp button already held at clear() stays inert until released` — hold L3, `clear()`, keep holding past 0.5 s, release → no lamp actions; next tap → `toggle-headlights`.
  - `wheel calibration without lamp keys ignores button 10` — G29 calibration, press 10 → no lamp action.
  - `calibrated wipersButton toggles wipers on press` — G29 calibration plus `headlightsButton: 7, wipersButton: 6`: press 6 → `toggle-wipers` on that poll; press 7 → `toggle-headlights` on that poll (no hold delay).
  - Calibration validation: `validateCalibration` keeps `headlightsButton`/`wipersButton` and drops a duplicate of another binding (extend the existing optional-button validation test).
- [ ] **Step 2: Run** `npx vitest run src/input` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the interfaces above. Remove the old `headlights` field logic in `readGamepad`/`gamepadEdges` in favour of the tracker; pass `now() / 1000` as `nowS`.
- [ ] **Step 4: Run** `npx vitest run src/input` and `npm run typecheck` — Expected: PASS (fix any `XBOX_BUTTON_NAMES[...]` use in `src/ui/calibration.ts` for the `Partial` type).
- [ ] **Step 5: Commit** `feat(input): headlight/wiper calibration buttons and L3 tap/hold (#64)`.

### Task 4: Calibration steps, guides and hints

**Files:**
- Modify: `src/ui/calibration.ts` (`BUTTON_STEPS`, `CHECK_LABELS`), `src/ui/controller-illustrations.ts` (`CalibrationPart`, `PART_LABELS`, gamepad L3 callout, wheel extras), `src/ui/onboarding-illustrations.ts` (gamepad card label), `src/ui/hud.ts` (`GAMEPAD_HINTS`, comment), `src/messages.ts`
- Test: `src/ui/ui.test.ts`, `src/ui/controller-illustrations.test.ts`, `src/ui/onboarding-illustrations.test.ts`, calibration tests wherever `BUTTON_STEPS` count is asserted (grep `signalLeftStep`)

**Interfaces:**
- Consumes: `OPTIONAL_BUTTON_KEYS` order and `XBOX_BUTTON_NAMES` from Task 3.
- Produces:
  - `CalibrationPart` adds `'headlights' | 'wipers'`. Gamepad: both highlight the left stick (L3). Wheel: both map to the hub extra buttons part already used for signals/pause/mirror (builder picks the existing wheel element).
  - `BUTTON_STEPS` appends `{ id: 'headlights', key: 'headlightsButton', message: 'headlightsStep', part: 'headlights' }` and `{ id: 'wipers', key: 'wipersButton', message: 'wipersStep', part: 'wipers' }`.
  - New `vi` keys (exact copy):
    - `headlightsStep: 'Không bắt buộc: nhấn nút bật/tắt đèn pha, hoặc chọn Bỏ qua.'`
    - `wipersStep: 'Không bắt buộc: nhấn nút bật/tắt gạt mưa, hoặc chọn Bỏ qua. Nếu bỏ qua, giữ nút đèn pha để bật gạt mưa.'`
    - `checkHeadlights: 'Đèn pha'`, `checkWipers: 'Gạt mưa'`
    - `calibrationPartHeadlights: 'nút đèn pha'`, `calibrationPartWipers: 'nút gạt mưa'`
    - `guideLamps: 'L3: đèn pha · giữ L3: gạt mưa'`
  - Changed `vi` copy:
    - `wipersHintGamepad: 'Trời mưa: giữ L3 để bật gạt mưa'`
    - `guideWheelExtras: 'Nút xi-nhan, tạm dừng, gương, đèn pha, gạt mưa: gán khi hiệu chuẩn'`
  - Onboarding gamepad card `LABELS` gains `l3Lamps: 'L3: Đèn pha · giữ: Gạt mưa'`.
  - HUD: gamepad hints stay fixed copy (the L3 default); update the comment in `hud.ts` to say wipers are "hold L3". (Naming a custom-bound button in hints is out of scope.)

- [ ] **Step 1: Write failing tests:**
  - calibration: `gamepad profile offers headlight and wiper steps with L3 as the headlight default` (profile path: the headlight step shows `L3` as the bound default name; wiper step has no default and Skip leaves `wipersButton` unset).
  - calibration: `wheel calibration offers headlight and wiper steps with no default` (G29: both steps prompt with `vi.headlightsStep` / `vi.wipersStep`).
  - illustrations: `guide mode shows the L3 lamps callout` (gamepad guide contains `vi.guideLamps`); `highlighting headlights or wipers sets data-active` on both kinds.
  - onboarding: gamepad card contains `'L3: Đèn pha · giữ: Gạt mưa'`.
  - HUD (`ui.test.ts`): `gamepad wiper hint says hold L3` → text `vi.wipersHintGamepad === 'Trời mưa: giữ L3 để bật gạt mưa'`.
  - Update existing tests that assert step counts (gamepad manual 7 → 9, wheel 9 → 11; profile counts likewise) and the `guideWheelExtras` text.
- [ ] **Step 2: Run** `npx vitest run src/ui` — Expected: FAIL on the new tests.
- [ ] **Step 3: Implement.** Draw the L3 callout on the gamepad art next to the left stick, mirroring the R3 `guideRecenter` callout; add the onboarding pill like `recenterR3`.
- [ ] **Step 4: Run** `npx vitest run src/ui` and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): lamp button calibration steps, L3 guide and hints (#64)`.

### Task 5: Cluster lamp nodes in the asset scene

**Files:**
- Modify: `src/render/asset-scene.ts` (`cockpitControls`, `apply`)
- Test: `src/render/asset-scene.test.ts`

**Interfaces:**
- Produces: optional nodes `HeadlightLamp` and `WiperLamp` — hidden at load, `visible = telemetry.headlights` / `telemetry.wipers` in `apply` (current frame, like `ParkingBrakeLamp`).

- [ ] **Step 1: Write failing tests** following the existing cockpit-lamp tests in `asset-scene.test.ts`: `HeadlightLamp and WiperLamp start hidden and follow the switches` (add both named `Object3D`s to the fake vehicle; apply a frame with `headlights: true, wipers: false` → visible true/false; then the reverse); `vehicles without lamp nodes are untouched` (no throw).
- [ ] **Step 2: Run** `npx vitest run src/render/asset-scene.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `feat(cockpit): headlight and wiper telltales follow the switches (#64)`.

### Task 6: Author the telltales and run the candidate gate

**Files:**
- Modify: `tools/asset-designs/vehicles.mjs` (`authorCabin`), `tools/generate-assets.mjs` (header doc comment listing named controls)
- Test: `src/world/generate-assets.test.mjs` (named-node expectations, if it lists cockpit nodes)
- Later (after approval only): `public/assets/vehicles/sedan.glb`, `public/assets/vehicles/cuv.glb`, plus whatever provenance/catalog evidence the pipeline names

**Interfaces:**
- Produces: in both cockpits, `addMesh('HeadlightLamp', cockpit, …, green)` and `addMesh('WiperLamp', cockpit, …, green-or-white)` at `litZ`, and dim prints of both glyphs at `dimZ` merged into `Dashboard`, placed on the cluster face clear of the arrows, park lamp, gear readout and (CUV) second dial, visible from the neutral eye over the rim. Low-beam glyph: a "D" lamp with three horizontal rays; wiper glyph: an arc with a blade line. Colours: headlight `[0.3, 1, 0.42]` (same green as the arrows); wiper `[0.85, 0.9, 1]`.

- [ ] **Step 1: Write the failing test:** the generator test asserts both vehicles contain `HeadlightLamp` and `WiperLamp` nodes (extend the existing named-controls assertion).
- [ ] **Step 2: Run** `npx vitest run src/world/generate-assets.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** in `vehicles.mjs`.
- [ ] **Step 4: Generate candidates outside `public`** (session scratchpad as `<work>`):
  - `npm run assets:generate -- --vehicle sedan --out <work>/candidate` and the same for `cuv`.
  - `npm run assets:check -- --vehicle sedan --candidate <work>/candidate` (and `cuv`) — Expected: pass, ≤10,000 triangles.
  - `npm run assets:review -- --vehicle <id> --candidate <work>/candidate --out <work>/review-<id>` — Expected: automated part passes, visual approval pending; record main-pass draw calls vs 100/140.
- [ ] **Step 5: Run** `npx vitest run src/world/generate-assets.test.mjs` against the generator — Expected: PASS for the node test (public-parity tests may fail until promotion; note which).
- [ ] **Step 6: Commit** the generator change `feat(assets): headlight and wiper cluster telltales in the generator (#64)` (no GLBs).
- [ ] **Step 7: STOP.** Send the user before/after neutral-cockpit and cluster close-up captures for both vehicles (lamps off and on), both candidate SHA-256s, triangle and draw-call numbers. Wait for explicit approval by hash and appearance.
- [ ] **Step 8 (after approval):** run `node tools/generate-assets.mjs`; confirm `sha256sum public/assets/vehicles/*.glb` equals the approved hashes; `npm run assets:check` passes; update provenance/catalog evidence named in `docs/asset-pipeline.md`; commit `feat(assets): promote approved sedan and CUV GLBs with cluster telltales (#64)`.

### Task 7: Final verification and PR

- [ ] **Step 1:** `npm run typecheck`, `npm test`, `npm run build` — Expected: all pass.
- [ ] **Step 2:** `npm run test:browser` (full suite) — Expected: all pass, including `tests/browser/weather.spec.ts`.
- [ ] **Step 3:** Capture a driver-view screenshot in heavy rain with wipers on (blades mid-sweep) and the cluster with both telltales lit; commit them under `docs/` with the other #44 evidence.
- [ ] **Step 4:** Push, open a draft PR "Closes #64 · Part of #44", screenshots linked with absolute commit-pinned `?raw=true` URLs.
