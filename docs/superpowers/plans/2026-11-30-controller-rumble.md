# Controller Rumble Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Send Gamepad API `dual-rumble` effects to the selected, calibrated controller for curb rub, curb/wheel-stop bumps, curb climbs, impacts and light operation taps, with an on/off switch and intensity setting. The simulation is never affected.

**Architecture:** `collectStepEvents` (`src/audio/driving-events.ts`) gains rumble detail and operation events. A pure model (`src/haptics/rumble-model.ts`) turns each flushed `DrivingFrame` into at most one actuator action, and a thin layer (`src/haptics/rumble.ts`) applies it to the pad that `InputController.activePad()` returns. `src/render/preview.ts` hands the same frame to audio and rumble, and stops rumble on every stop path.

**Tech Stack:** TypeScript, Vitest (jsdom), Chromium Gamepad API (`GamepadHapticActuator.playEffect` / `reset`).

**Spec:** `docs/superpowers/specs/2026-11-30-controller-rumble-design.md`

## Global Constraints

- Chromium only. Use `vibrationActuator.playEffect('dual-rumble', { startDelay: 0, duration, strongMagnitude, weakMagnitude })` and `vibrationActuator.reset()`. Every call is fire-and-forget: a missing actuator or method, a synchronous throw and a rejected promise are all silent no-ops.
- No effect may last longer than **500 ms**. Scrub pieces last **120 ms** and are sent at most once every **80 ms**.
- Magnitudes are `clamp01(level × intensity)`. Defaults: `rumbleEnabled` **true**, `rumbleIntensity` **0.7** (range 0-1, step 0.05).
- The turn signal is felt only when the stalk changes (`telemetry.indicator`), never on relay `tick` events.
- Rumble never changes simulation state, never depends on the audio unlock or mute, and never faults the preview.
- No new dependencies. No asset/GLB changes.
- Settings fields are optional (`rumbleEnabled?: boolean`, `rumbleIntensity?: number`). No version bump.

## Review Focus

1. **Audio misreads the new event kinds:** `src/audio/driving.ts:241` treats every event that is not `tick` or `thump` as an impact. Gear, parking-brake and stalk events must make no sound (Task 1 test).
2. **Pad unplugged or swapped mid-drive:** `activePad()` returns null, so rumble must reset the actuator it last used and send nothing more, with no throw (Task 3 test).
3. **Rumble switched off while rubbing a curb:** `setSettings({ enabled: false })` must reset at once, not when the next scrub piece ends (Task 3 test).
4. **Catch-up frame with many queued events** (for example a long frame after a stall): only one `playEffect` call per flush, for the strongest event (Task 2 test).
5. **Calibration or source change while paused:** the reset has to reach the old device before `activePad()` stops returning it (Task 5 test).

---

### Task 1: Rumble detail and operation events in the driving-event stream

**Files:**
- Modify: `src/audio/driving-events.ts`
- Modify: `src/audio/driving.ts:236-245` (handle `impact` explicitly)
- Test: `src/audio/driving-events.test.ts`, `src/audio/driving.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type DrivingEvent =
    | { readonly kind: 'tick'; readonly on: boolean }
    | { readonly kind: 'thump'; readonly strength: number;
        readonly edge: 'curb' | 'wheel-stop'; readonly to: TyreEdgeState }
    | { readonly kind: 'impact'; readonly strength: number }
    | { readonly kind: 'gear' }
    | { readonly kind: 'parking-brake'; readonly on: boolean }
    | { readonly kind: 'stalk' };
  ```
  `collectStepEvents` has the same signature. `edge` is `current.wheelEdges[w].kind ?? previous.wheelEdges[w].kind`. A transition where both are null is skipped (it cannot happen, but it guards the type).
- Operation events are emitted before the speed gate, whenever `telemetry.gear`, `telemetry.parkingBrake` or `telemetry.indicator` differ between `previous` and `current`.

- [ ] **Step 1: Write failing tests** in `src/audio/driving-events.test.ts`:
  - `it('tags thumps with edge kind and target state')`: wheel 0 curb `none→touching` gives `{ edge: 'curb', to: 'touching' }`. Wheel 1 wheel-stop `touching→none` gives `{ edge: 'wheel-stop', to: 'none' }`, using the kind from `previous`. `strength` values are unchanged from today.
  - `it('emits gear, parking-brake and stalk events on change only')`: changing `gear` P→R gives exactly one `{ kind: 'gear' }`. `parkingBrake` true→false gives `{ kind: 'parking-brake', on: false }`. `indicator` off→left gives `{ kind: 'stalk' }`. The same snapshot pair repeated gives no operation events. These are emitted at speed 0.
  - `it('keeps relay ticks separate from the stalk')`: an indicator held `left` across a lamp edge gives a `tick` and no `stalk`.

  In `src/audio/driving.test.ts`:
  - `it('plays nothing for operation events')`: `update({ snapshot, events: [{kind:'gear'},{kind:'parking-brake',on:true},{kind:'stalk'}] })` creates no buffer sources on the fake context.
- [ ] **Step 2: Run** `npx vitest run src/audio/driving-events.test.ts src/audio/driving.test.ts`. Expected: the new tests fail (missing fields; the operation events are played as impacts).
- [ ] **Step 3: Implement** the type and collector changes. In `driving.ts`, change the trailing `else impact = …` to `else if (event.kind === 'impact')`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then run `npx vitest run src/audio src/render/preview.test.ts`. Expected: PASS, with the existing audio behaviour unchanged.
- [ ] **Step 5: Commit**: `feat(haptics): rumble detail and operation events in driving events (#27)`

---

### Task 2: Pure rumble model

**Files:**
- Create: `src/haptics/rumble-model.ts`
- Test: `src/haptics/rumble-model.test.ts`

**Interfaces:**
- Consumes: `DrivingEvent` (Task 1), `DrivingFrame` from `src/audio/driving.ts`.
- Produces:
  ```ts
  export const DEFAULT_RUMBLE_INTENSITY = 0.7;
  export const SCRUB_PIECE_MS = 120;
  export const SCRUB_REFRESH_MS = 80;
  export const MAX_EFFECT_MS = 500;
  export interface RumbleSettings { readonly enabled: boolean; readonly intensity: number }
  export interface RumbleEffect { readonly strong: number; readonly weak: number; readonly durationMs: number }
  export type RumbleAction = { readonly type: 'play'; readonly effect: RumbleEffect } | { readonly type: 'reset' } | null;
  export interface RumbleState { /* opaque: one-shot end + rank, scrub last-sent, active flag */ }
  export function createRumbleState(): RumbleState;
  export function rumbleFrame(state: RumbleState, frame: DrivingFrame, nowMs: number, settings: RumbleSettings): RumbleAction;
  /** Call on any stop path after the final flush. Returns 'reset' unless a one-shot is still running. Clears scrub state either way. */
  export function rumbleStop(state: RumbleState, nowMs: number): 'reset' | 'none';
  ```
- Levels (before intensity):

  | Source | strong | weak | ms |
  |---|---|---|---|
  | scrub (any wheel `kind:'curb'`, `state:'touching'`, `|signedSpeedMps| > 0.05`) | 0 | `min(0.35, 0.15 + 0.1·min(speed,1.5) + 0.03·(touching−1))` | 120 |
  | thump, `edge:'curb'` and `to:'climbing'` (climb) | 0.8 | 0.5 | 160 |
  | other thump (bump) | 0.35+0.25·strength | 0.3 | 90 |
  | impact | 0.4+0.6·s | 0.3+0.5·s | 200+200·s |
  | gear | 0 | 0.25 | 50 |
  | parking-brake | 0.2 | 0.2 | 70 |
  | stalk | 0 | 0.15 | 35 |

- Rules: rank = `max(strong, weak)`, with ties broken impact > climb > bump > parking-brake > gear > stalk. Per frame, pick the top-ranked one-shot. It plays if no one-shot is running (`nowMs < endMs`) or its rank is ≥ the running one's. Otherwise it is dropped. While a one-shot runs, no scrub is sent. Scrub sends when no piece is running or `nowMs − lastScrubMs ≥ 80`. When scrub stops (or the settings turn off) and something was active with no one-shot running, return `reset` once. With `enabled:false` or `intensity:0`, return no `play`. `tick` events are ignored.

- [ ] **Step 1: Write failing tests** (`src/haptics/rumble-model.test.ts`), using snapshots built with the helpers already used in `src/audio/driving-events.test.ts`:
  - `scrubs only on curbs while moving`: a curb touching at 1 m/s gives `play` with `strong 0` and weak within [0.15, 0.35]×0.7. A wheel stop touching gives null. A curb at 0.02 m/s gives null.
  - `refreshes scrub at most every 80 ms`: feeding frames every 16 ms for 2000 ms of steady rub gives a play count between 20 and 26, and every `durationMs` is 120.
  - `resets once when scrub ends`: after rubbing, a frame with no touching gives `reset`, and the next frame gives null.
  - `climb is stronger than bump, impact scales`: a climb gives strong 0.56 (0.8×0.7). A bump with strength 1 gives strong 0.42, weak 0.21; strength 0.2 still gives strong 0.28. An impact with s=1 gives strong 0.7, `durationMs` 400. An impact with s=0 gives strong 0.28, 200 ms.
  - `operation taps`: gear gives `{strong:0, weak:0.175, durationMs:50}`. Parking brake gives 0.14/0.14/70. Stalk gives 0/0.105/35. A `tick` gives null.
  - `picks the strongest of many queued events`: [stalk, bump, impact s=0.5, gear] in one frame gives a single impact play.
  - `weaker one-shot does not preempt; scrub waits for a one-shot`: an impact with s=0.5 at t=0, then a bump at t=50 gives null, and a rubbing frame at t=100 gives null. At t=330 (after the 300 ms impact) scrub resumes.
  - `never exceeds 500 ms`: over a randomized sweep of events and strengths, every `durationMs ≤ 500` and all magnitudes are in [0,1].
  - `intensity and off`: intensity 0.5 halves magnitudes. `enabled:false` while rubbing gives `reset` once, then null.
  - `rumbleStop lets a final one-shot ring`: a climb at t=0 followed by `rumbleStop(state, 0)` gives `'none'`. Pure scrub followed by `rumbleStop` gives `'reset'`. After stop, the next rubbing frame starts a fresh piece.
- [ ] **Step 2: Run** `npx vitest run src/haptics/rumble-model.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `src/haptics/rumble-model.ts` with the signatures and levels above. The model must not allocate per frame beyond the returned action object.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit**: `feat(haptics): pure rumble model (#27)`

---

### Task 3: Actuator layer and active-pad lookup

**Files:**
- Create: `src/haptics/rumble.ts`
- Modify: `src/input/controller.ts` (add `activePad` to `InputController`)
- Modify: `src/test/gamepad.ts` (make `vibrationActuator` spy-friendly; keep the return shape)
- Test: `src/haptics/rumble.test.ts`, `src/input/input.test.ts`

**Interfaces:**
- Consumes: Task 2's `createRumbleState`, `rumbleFrame`, `rumbleStop`, `RumbleSettings`, `DEFAULT_RUMBLE_INTENSITY`.
- Produces:
  ```ts
  // controller.ts
  /** The selected pad when source is gamepad, calibration valid, index valid, pad connected and id === calibration.deviceId; else null. Never throws. */
  activePad(): Gamepad | null;
  // rumble.ts
  export interface Rumble {
    drive(frame: DrivingFrame): void;
    stop(): void;
    setSettings(settings: RumbleSettings): void;
    dispose(): void;
  }
  export function createRumble(getPad: () => Gamepad | null, now: () => number): Rumble;
  ```
- `rumble.ts` remembers the last actuator it called. `stop()`, `dispose()`, a null pad after activity, and switching off all call `reset()` on **that** actuator. After `dispose()`, every method is a no-op. Every actuator call goes through one `safely(fn)` helper that swallows synchronous throws and attaches `.catch(() => {})` to returned promises. Initial settings: `{ enabled: true, intensity: DEFAULT_RUMBLE_INTENSITY }`.

- [ ] **Step 1: Write failing tests**:
  - `input.test.ts` → `it('exposes the active pad only when selected, calibrated and matching')`: keyboard source gives null. Gamepad with no calibration gives null. Calibrated with a matching id gives the pad. `connected=false` gives null. An id mismatch gives null. A throwing `getGamepads` gives null.
  - `rumble.test.ts`, using `testGamepad()` with `vi.spyOn(pad.vibrationActuator, 'playEffect')`:
    - `sends dual-rumble to the active pad`: a climb frame calls `playEffect('dual-rumble', { startDelay: 0, duration: 160, strongMagnitude: 0.56, weakMagnitude: 0.35 })`.
    - `is a silent no-op without an actuator`: pad with `vibrationActuator: null`, pad with no `playEffect`, `playEffect` that throws, and `playEffect` that returns a rejected promise. `drive` and `stop` don't throw and no unhandled rejection occurs (await a microtask flush).
    - `resets the last pad when it disappears` (Review Focus 2): rub, then `getPad` returns null, then `drive` calls `reset` once on the old actuator.
    - `switching off resets at once` (Review Focus 3): rub, then `setSettings({enabled:false, intensity:0.7})` calls `reset` immediately, and later `drive` calls nothing.
    - `stop resets unless a final one-shot is ringing`: a scrub `drive` then `stop` calls `reset`. A climb `drive` then `stop` doesn't call `reset`.
    - `dispose resets and goes quiet`.
- [ ] **Step 2: Run** `npx vitest run src/haptics/rumble.test.ts src/input/input.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement** `activePad()` using the same checks as `readGamepad` (factor the shared lookup into one private function so the two can't drift), and implement `createRumble`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit**: `feat(haptics): rumble actuator layer and active pad lookup (#27)`

---

### Task 4: Settings — types, persistence and UI

**Files:**
- Modify: `src/runtime-types.ts:91-106` (`SettingsSaveV1`)
- Modify: `src/storage/persistence.ts:80-97` (validate and copy, same pattern as `drivingVolume`)
- Modify: `src/ui/view-settings.ts:211-286` (`range` returns its input; add rumble controls on the audio tab)
- Modify: `src/messages.ts` (new keys)
- Test: `src/storage/persistence.test.ts`, `src/ui/ui.test.ts`

**Interfaces:**
- Produces: `SettingsSaveV1.rumbleEnabled?: boolean` (absent means true) and `SettingsSaveV1.rumbleIntensity?: number` (absent means `DEFAULT_RUMBLE_INTENSITY`).
- Message keys: `controllerRumble: 'Rung tay cầm'`, `rumbleIntensity: 'Cường độ rung'`, `rumbleNote: 'Chỉ rung, không phải phản hồi lực vô lăng. Một số vô lăng không hỗ trợ rung.'`
- DOM ids: checkbox `rumble-enabled`, range `rumble-intensity` (0-1, step 0.05), note paragraph `rumble-note`. These go below `driving-volume`. The range is `disabled` while the checkbox is unchecked, both on mount and on change.

- [ ] **Step 1: Write failing tests**:
  - Persistence: a save without the fields loads with both `undefined`. A round-trip of `{ rumbleEnabled: false, rumbleIntensity: 0.25 }` survives. `rumbleIntensity: 1.5`, `-0.1`, `NaN` and `rumbleEnabled: 'yes'` are rejected the same way `drivingVolume: 2` is (stored record → defaults/`reset-required` as in the existing test at `persistence.test.ts:140`; `saveSettings` throws `RangeError`).
  - UI: extend the audio-tab test at `ui.test.ts:620-643`. `#rumble-enabled` is checked, `#rumble-intensity` has `valueAsNumber` 0.7, and both labels and the `#rumble-note` text match `messages`. Unchecking emits `update-settings` with `rumbleEnabled: false` and disables the slider. Changing the slider to 0.4 emits `rumbleIntensity: 0.4`. Mounting with `rumbleEnabled: false` renders the slider disabled.
- [ ] **Step 2: Run** `npx vitest run src/storage/persistence.test.ts src/ui/ui.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement** the type fields, validation (`rumbleEnabled` must be a boolean if present; `rumbleIntensity` uses `isFiniteInRange(…, 0, 1)`), messages and controls.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit**: `feat(settings): controller rumble switch and intensity (#27)`

---

### Task 5: Preview integration, stop paths and docs

**Files:**
- Modify: `src/render/preview.ts` (around 384-440, 724-728, 808-856)
- Modify: `README.md` (Input bullet near line 36 and the controller section near line 141)
- Modify: `docs/superpowers/specs/2026-11-06-sim-wheel-gamepad-support-design.md:35` (add a dated note that #27 added rumble; leave the original non-goal text in place)
- Test: `src/render/preview.test.ts`

**Interfaces:**
- Consumes: `createRumble`, `Rumble` (Task 3); `input.activePad()` (Task 3); settings fields and `DEFAULT_RUMBLE_INTENSITY` (Tasks 2 and 4).
- Wiring:
  - Create it right after the input controller: `const rumble = createRumble(() => input.activePad(), deps.now)`, then `rumble.setSettings(rumbleSettingsOf(currentSettings))`, then `cleanups.push(() => rumble.dispose())`. Register this cleanup so it runs **before** `input.dispose()`, or keep the actuator reference so order doesn't matter.
  - Rename `flushDrivingAudio` to `flushDrivingFeedback`. It calls `audio?.drive(frame)` then `rumble.drive(frame)` and then clears the buffer.
  - Call `rumble.stop()` right after the flush in `pause()` and `completeAttempt()`, and also in `fault()`. In `selectSource()` and `setCalibration()`, call it **before** the input change (Review Focus 5).
  - In `updateSettings`, call `rumble.setSettings(rumbleSettingsOf(value))`. `rumbleSettingsOf(s) = { enabled: s.rumbleEnabled ?? true, intensity: s.rumbleIntensity ?? DEFAULT_RUMBLE_INTENSITY }` is a local helper.

- [ ] **Step 1: Write failing tests** in a new `describe('controller rumble')`, using `gamepadOptions()` and spies on `pad.vibrationActuator.playEffect` / `reset`:
  - `rumbles on a wheel-stop bump without unlocking audio`: drive the gamepad sedan back onto the garage wheel stop (reuse the `wheelStopPose` helper from `src/test/wheel-stop-pose.ts`). `playEffect` is called with `'dual-rumble'`, and `unlockAudio` is never called.
  - `resets on user pause, focus blur, visibility hide and dispose`: one test per path. After rubbing a curb (or after any effect), each path calls `reset`.
  - `lets the final impact ring on a contact pause`: reuse the setup of `plays an impact before a contact pause` (line 248) with the gamepad options. The impact `playEffect` happens in the same frame as `onPaused('contact')`, and no `reset` follows synchronously.
  - `resets the old pad before a source or calibration change` (Review Focus 5): after an effect and a pause, `selectSource('keyboard')` calls `reset` on the pad's actuator, and so does `setCalibration(...)`.
  - `does not rumble with the keyboard source`: same drive with `options()` gives zero `playEffect` calls on a pad that is present in `getGamepads`.
  - `rumble does not change the simulation`: run the same scripted gamepad sequence (throttle, steer onto the wheel stop, 120 frames) twice, once with `rumbleEnabled: true` and once with `vibrationActuator: null`. The final `telemetry.pose`, `signedSpeedMps` and `wheelEdges` are deep-equal.
  - `updateSettings turns rumble off`: `updateSettings({ ...settings, rumbleEnabled: false })` while rubbing calls `reset`, and later frames make no `playEffect` calls.
- [ ] **Step 2: Run** `npx vitest run src/render/preview.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement** the wiring above.
- [ ] **Step 4: Update docs:** add a README sentence that says rumble is supported where Chromium exposes `vibrationActuator`, that there is no steering force feedback, that wheels without rumble get nothing, and that it can be set in Settings → Audio. Add the dated note to the sim-wheel spec.
- [ ] **Step 5: Run the full checks:** `npm run typecheck`, `npm test` and `npm run build`. Expected: all pass. Then run `npm run test:browser -- --trace off` where the container supports it, and report its result separately.
- [ ] **Step 6: Commit**: `feat(haptics): wire controller rumble into the preview (#27)`

Hands-on review with a real rumble-capable controller remains the developer's. Report it as not done by automated tests.
