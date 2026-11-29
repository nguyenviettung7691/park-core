# Driving Soundscape Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add synthesised engine, indicator tick, tyre scrub/thump and impact sounds under a
separate driving-sounds volume, without ever masking the parking-sensor beep.

**Architecture:** Pure models (`src/audio/*-model.ts`, `src/audio/driving-events.ts`) turn
fixed-step snapshots into targets and one-shot events. A Web Audio layer
(`src/audio/driving.ts`) is injected into the existing `createAudio` so the beep keeps its
code, its node and its tests. `preview.ts` collects events per fixed step and flushes them
once per frame and before every suspend.

**Tech Stack:** TypeScript, Web Audio API, Vitest (jsdom), no new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-29-driving-soundscape-design.md`

## Global Constraints

- Sounds synthesised in code with Web Audio; no sample files; no new runtime dependencies.
- Audio is a pure consumer of telemetry/fixed-step state; nothing it does reaches physics.
- No audio nodes before `unlock()`; unlock flow unchanged.
- Beep behaviour unchanged: bands, intervals, `TONE_GAIN = 0.15`, most-severe selection.
- Driving volume: 0 to 1, step 0.05, default **0.6**, optional saved field, no version bump.
- Margin: with ducking applied and `drivingVolume = 1`, each driving voice peak and the
  sum of continuous voices are at least 6 dB (factor 0.5) below `TONE_GAIN`.
- Duck factor 0.35, attack ~30 ms, release ~300 ms; active while any warning band is set.
- Delayed suspend at most 0.6 s and only when a one-shot tail is pending.
- Implementation note (equivalent to the spec's master bus): master volume/mute is applied
  per bus. Beep gain stays `volume x TONE_GAIN` as today; driving bus gain is
  `(muted ? 0 : volume x drivingVolume) x duck`. Record this in the spec.

## Review Focus

1. Catch-up frames with several fixed steps: each indicator edge and thump fires once, not
   per frame and not lost (Task 2 test `collects one tick per lamp edge across steps`).
2. Sandbox contact fires `pause('contact')` from inside `world.step`: the impact must be
   queued and flushed before `suspend()` (Task 5 test `plays an impact before a contact pause`).
3. Resume or dispose during the delayed-suspend window must not suspend a running drive or
   throw after close (Task 4 test `cancels the delayed suspend on unlock and dispose`).
4. Old saves without `drivingVolume` keep loading; out-of-range values reset settings like
   `volume` does (Task 3 tests).
5. Master mute must silence driving sounds too, and `drivingVolume = 0` must never silence
   the beep (Task 4 test `mute and driving volume act on the right buses`).

---

### Task 1: Pure sound models (engine, scrub, mix)

**Files:**
- Create: `src/audio/engine-model.ts`, `src/audio/mix.ts`
- Test: `src/audio/models.test.ts`

**Interfaces:**
- Produces:
  - `interface EngineInput { throttle: number; speedMps: number; gear: Gear; parkingBrake: boolean }`
    (`speedMps` is `|signedSpeedMps|`; `throttle` from `telemetry.throttle ?? 0`)
  - `interface EngineState { rpm: number; level: number; load: number }`
  - `const ENGINE_IDLE_RPM = 800`, `ENGINE_MAX_RPM = 4000`
  - `initialEngineState(): EngineState` (`rpm: ENGINE_IDLE_RPM, level: 0, load: 0`)
  - `stepEngine(state: EngineState, input: EngineInput, dtS: number): EngineState`
  - `engineHeld(input: EngineInput): boolean` (speed < 0.05 and (P or parking brake) and throttle < 0.02)
  - `engineTargets(state): { frequencyHz: number; cutoffHz: number; gain: number }`
    frequency = rpm / 60 x 2 (four-cylinder firing), cutoff 300 Hz at load 0 to 1800 Hz at load 1,
    gain = `state.level x (ENGINE_IDLE_GAIN + (ENGINE_PEAK_GAIN - ENGINE_IDLE_GAIN) x load)`
  - `scrubLevel(edges: readonly WheelEdgeContact[], speedMps: number): number` 0-1
  - in `mix.ts`: `TONE_GAIN` re-exported from `src/sensors/audio.ts` (export it there),
    `DEFAULT_DRIVING_VOLUME = 0.6`, `DUCK_FACTOR = 0.35`, `DUCK_ATTACK_S = 0.03`,
    `DUCK_RELEASE_S = 0.3`, voice peaks `ENGINE_IDLE_GAIN = 0.03`, `ENGINE_PEAK_GAIN = 0.09`,
    `SCRUB_PEAK_GAIN = 0.06`, `THUMP_PEAK_GAIN = 0.18`, `TICK_PEAK_GAIN = 0.06`,
    `IMPACT_PEAK_GAIN = 0.2`, `drivingBusGain(volume, muted, drivingVolume, ducked): number`

- [ ] **Step 1: Write failing tests** in `src/audio/models.test.ts`:
  - `idles quietly and revs with throttle`: step 2 s at throttle 0 in D at 0 m/s, rpm within
    5% of 800 and level ~1; step 2 s at throttle 1, rpm > 2500 and load > 0.8.
  - `revs with speed in D and higher per speed in R`: throttle 0.2, speed 2 m/s, settled rpm
    in R > rpm in D.
  - `falls silent when held`: P or parking brake at 0 m/s, throttle 0: after 1 s
    `engineTargets(state).gain < 0.001`; D with brake only (not held): gain >= 0.9 x ENGINE_IDLE_GAIN x level.
  - `smooths rpm`: after one 1/120 s step from idle at throttle 1, rpm < 1000.
  - `scrubs only on moving curb touches`: `touching` curb at 1 m/s > 0; wheel-stop `touching` = 0;
    speed 0.01 = 0; two touching wheels > one; four <= 1.
  - `driving voices stay 6 dB under the beep while ducked`: for each peak constant and for
    `ENGINE_PEAK_GAIN + SCRUB_PEAK_GAIN`, `peak x drivingBusGain(1, false, 1, true) <= TONE_GAIN x 0.5`.
  - `drivingBusGain`: muted gives 0; drivingVolume 0 gives 0; `(0.5,false,0.6,false)` = 0.3; ducked = 0.3 x 0.35.
- [ ] **Step 2:** Run `npx vitest run src/audio/models.test.ts`; expect FAIL (modules missing).
- [ ] **Step 3: Implement.** `stepEngine`: target rpm = N/P: `800 + 3200 x throttle`;
  D: `800 + 400 x speed + 1600 x throttle`; R: `800 + 650 x speed + 1400 x throttle`,
  clamped to `ENGINE_MAX_RPM`. First-order approach with time constant 0.25 s rising and
  0.5 s falling (`x += (target - x) x (1 - exp(-dt / tau))`); load tracks throttle with
  0.15 s; level tracks `engineHeld ? 0 : 1` with 0.4 s down, 0.15 s up. Validate finite inputs
  (`RangeError`). `scrubLevel`: count moving curb `touching` wheels, `min(1, speed / 2) x min(1, 0.6 + 0.2 x (count - 1))`, 0 below 0.05 m/s or no wheels.
- [ ] **Step 4:** Run the test; expect PASS.
- [ ] **Step 5:** Commit `Audio: pure engine, scrub and mix models`.

### Task 2: Step events (indicator, thumps, impacts)

**Files:**
- Create: `src/audio/driving-events.ts`
- Test: `src/audio/driving-events.test.ts`

**Interfaces:**
- Consumes: `indicatorLit` from `src/render/asset-scene.ts`; `PhysicsSnapshot`,
  `WheelEdgeContact` from `src/runtime-types.ts`.
- Produces:
  - `type DrivingEvent = { kind: 'tick'; on: boolean } | { kind: 'thump'; strength: number } | { kind: 'impact'; strength: number }`
  - `interface DrivingEventState { lastThumpS: [number, number, number, number]; lastImpactS: number }`
  - `createDrivingEventState(): DrivingEventState` (all `-Infinity`)
  - `collectStepEvents(state, previous: PhysicsSnapshot, current: PhysicsSnapshot, out: DrivingEvent[]): void`
    (mutates `state` and appends to `out`; no allocation other than pushed events)
  - `impactStrength(speedMps: number): number` = clamp((speed - 0.1) / 2.9, 0, 1)
  - `queueImpact(state, speedMps: number, simulationTimeS: number, out: DrivingEvent[]): void`
    (drops impacts within 0.2 s of the last; drops strength 0)
  - constants `THUMP_DEBOUNCE_S = 0.08`, `IMPACT_DEBOUNCE_S = 0.2`

- [ ] **Step 1: Write failing tests:**
  - `collects one tick per lamp edge across steps`: indicator `left`, step 120 snapshots at
    1/120 s from t=0; tick events = number of `indicatorLit` changes (on=true on rising),
    and none when indicator `off`.
  - `thumps on any edge state change while moving`: `none->touching`, `touching->climbing`,
    `climbing->over`, `over->none`, `over->climbing`, `none->climbing` each give one thump at
    1 m/s; `touching->none` strength < `none->touching` strength; speed 0.01 gives none.
  - `debounces each wheel`: two changes on wheel 0 within 0.05 s give one thump; a change on
    wheel 1 at the same time gives its own.
  - `scales impacts and debounces them`: `impactStrength(0.1) = 0`, `(3) = 1`, `(1.55) ~ 0.5`;
    two `queueImpact` calls 0.1 s apart give one event.
- [ ] **Step 2:** Run `npx vitest run src/audio/driving-events.test.ts`; expect FAIL.
- [ ] **Step 3: Implement.** Use `current.telemetry.simulationTimeS` for debounce and
  `|current.telemetry.signedSpeedMps|` for speed. Thump strength = `min(1, 0.35 + speed / 1.5)`,
  times 0.5 for `touching -> none`. Ticks compare `indicatorLit` for the active side(s) on
  previous vs current (a side switch counts as edges).
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `Audio: per-step driving events`.

### Task 3: Driving volume setting (persistence, UI, copy)

**Files:**
- Modify: `src/runtime-types.ts` (`SettingsSaveV1`), `src/storage/persistence.ts`,
  `src/ui/view-settings.ts:282-283`, `src/messages.ts:318-319`
- Test: `src/storage/persistence.test.ts`, `src/ui/ui.test.ts`

**Interfaces:**
- Produces: `SettingsSaveV1.drivingVolume?: number`; `validateSettings` always returns it
  (default `DEFAULT_DRIVING_VOLUME` from `src/audio/mix.ts`); `vi.drivingSoundsVolume = 'Âm thanh lái xe'`;
  `#driving-volume` range emitting `{ drivingVolume }` through `change`.

- [ ] **Step 1: Write failing tests:**
  - persistence `defaults a missing driving volume`: save without field loads with `drivingVolume 0.6`, other fields kept.
  - persistence `round-trips driving volume`: 0.25 saved and loaded.
  - persistence `rejects an out-of-range driving volume`: `drivingVolume: 2` resets settings exactly like `volume: 2` does (mirror the existing case at line ~138).
  - ui `edits the driving sounds volume`: next to the existing `#volume` case (~line 581),
    `#driving-volume` shows 0.6 by default, its label is `vi.drivingSoundsVolume`, and a
    change to 0.3 emits settings with `drivingVolume: 0.3`.
- [ ] **Step 2:** Run `npx vitest run src/storage/persistence.test.ts src/ui/ui.test.ts`; expect FAIL.
- [ ] **Step 3: Implement.** Add field to `DEFAULT_SETTINGS` and `validateSettings`
  (`undefined` -> default, otherwise `isFiniteInRange(0, 1)` or return null). Range under
  `mute-audio`. Rename copy: `warningVolume: 'Âm lượng chung'`, `muteWarnings: 'Tắt toàn bộ âm thanh'` (keys unchanged).
- [ ] **Step 4:** Run; expect PASS. Also run `npx vitest run` for anything comparing default settings objects and fix expectations that now include `drivingVolume`.
- [ ] **Step 5:** Commit `Settings: driving sounds volume`.

### Task 4: Web Audio driving layer and two-phase suspend

**Files:**
- Create: `src/audio/driving.ts`
- Modify: `src/sensors/audio.ts`
- Test: `src/audio/driving.test.ts`, `src/sensors/audio.test.ts` (new cases only; existing assertions unchanged)

**Interfaces:**
- Consumes: Task 1 models/constants, Task 2 `DrivingEvent`.
- Produces:
  - `interface DrivingFrame { readonly telemetry: VehicleTelemetry; readonly events: readonly DrivingEvent[] }`
  - `interface DrivingSounds { setLevel(gain: number): void; setDucked(ducked: boolean): void; update(frame: DrivingFrame): void; silenceContinuous(): void; tailS(): number; dispose(): void }`
  - `createDrivingSounds(context: AudioContext, destination: AudioNode): DrivingSounds`
  - `type DrivingSoundsFactory = (context: AudioContext, destination: AudioNode) => DrivingSounds`
  - `createAudio(onError?, createDriving?: DrivingSoundsFactory)`; `AudioOutput` gains
    `setDrivingVolume(value: number): void` (RangeError outside 0-1) and
    `drive(frame: DrivingFrame): void` (ignored unless active; validates finite telemetry).
  - `export const TONE_GAIN` from `src/sensors/audio.ts`.

- [ ] **Step 1: Write failing tests.** In `src/audio/driving.test.ts`, a fake context
  recording every node (`createGain`, `createOscillator`, `createBiquadFilter`,
  `createBuffer`, `createBufferSource`, AudioParams with `value`, `setValueAtTime`,
  `setTargetAtTime`, `linearRampToValueAtTime`, `exponentialRampToValueAtTime`, `cancelScheduledValues`):
  - `builds continuous voices once`: two `update` calls create no further oscillators/filters.
  - `plays one buffer source per one-shot event and reports its tail`: an impact event
    creates one source; `tailS()` > 0 and <= 0.6; after `currentTime` passes, 0.
  - `ducks while a warning is active`: bus gain target becomes `level x 0.35`, then `level`.
  - `silences continuous voices`: engine and scrub gains target 0 after `silenceContinuous`.
  In `src/sensors/audio.test.ts` (with the factory injected as a spy implementing `DrivingSounds`):
  - `mute and driving volume act on the right buses`: `setLevel` receives `0.5 x 0.6`;
    after `setMuted(true)` 0; after `setDrivingVolume(0)` 0 while the beep gain is still > 0 for a red warning.
  - `ducks driving sounds during a warning`: `setDucked(true)` on a red reading, `false` when clear.
  - `delays suspend for a pending tail`: tail 0.4 -> `context.suspend` not called
    immediately, called after 0.45 s with fake timers; `silenceContinuous` called at once; tail 0 -> immediate.
  - `cancels the delayed suspend on unlock and dispose`: unlock within the window leaves
    the context running after timers flush; dispose within the window calls `close` and never `suspend`.
  - existing tests still pass with no factory (no driving nodes created).
- [ ] **Step 2:** Run `npx vitest run src/audio src/sensors`; expect FAIL.
- [ ] **Step 3: Implement.** Driving bus gain -> destination. Engine: two oscillators
  (`sawtooth` at f, `triangle` at f x 1.005) -> low-pass -> engine gain; one looping 1 s
  white-noise buffer through a band-pass (~1200 Hz, Q 0.8) -> scrub gain. Apply
  `engineTargets`/`scrubLevel x SCRUB_PEAK_GAIN` with `setTargetAtTime(..., 0.05)`; step the
  engine model with dt from consecutive `telemetry.simulationTimeS` (clamp 0-0.1). One-shots
  reuse the noise buffer: tick ~15 ms high-passed (on: 2500 Hz, off: 1500 Hz and 0.6 x level),
  thump ~120 ms low-pass 200 Hz plus a 70 Hz sine with exponential decay, impact
  `0.3 + 0.2 x strength` s low-pass `400 + 3600 x strength` Hz plus a 55 Hz sine; gains
  `peak x strength`; track `oneShotEndS` for `tailS()`. In `createAudio`: build the driving
  layer at `initialize` when a factory is given; `setLevel(muted ? 0 : volume x drivingVolume)`
  from `setVolume`/`setMuted`/`setDrivingVolume`; `setDucked(warning !== null)` in `update`;
  `suspend()` sets inactive, silences beep, calls `silenceContinuous`, and if `tailS() > 0`
  schedules `context.suspend()` after `min(0.6, tail) + 0.05` s with `setTimeout`, else
  suspends immediately; `unlock` and `dispose` clear the timer.
- [ ] **Step 4:** Run `npx vitest run src/audio src/sensors`; expect PASS.
- [ ] **Step 5:** Commit `Audio: synthesised driving layer with ducking and tail-aware suspend`.

### Task 5: Preview integration

**Files:**
- Modify: `src/render/preview.ts` (audio creation ~643, fixed step ~440-576, contact handler ~673, `pause`/`completeAttempt`/`fault`, `updateSettings` ~768)
- Test: `src/render/preview.test.ts` (extend both fake `AudioContext` classes at ~205 and ~305 with the node factories from Task 4; existing assertions unchanged)

**Interfaces:**
- Consumes: `createAudio(onError, createDrivingSounds)`, `collectStepEvents`, `queueImpact`,
  `createDrivingEventState`, `DrivingEvent`, `AudioOutput.drive/setDrivingVolume`.

- [ ] **Step 1: Write failing tests** in `preview.test.ts`. The factory is not injectable
  through the public preview API, so assert through the fake context:
  - `plays driving sounds once audio is unlocked`: after unlock and frames with throttle,
    the fake records oscillators beyond the beep's one and a non-zero driving bus gain.
  - `plays an impact before a contact pause`: drive the sandbox car into the static
    obstacle used by the catch-up test; on `onPaused('contact')` the fake has created a
    buffer source and `suspend` is not yet called; after advancing timers 0.7 s it is.
  - `applies the driving volume setting`: `updateSettings({ ...settings, drivingVolume: 0 })`
    sets the driving bus gain target to 0 while the beep path is untouched.
- [ ] **Step 2:** Run `npx vitest run src/render/preview.test.ts`; expect FAIL.
- [ ] **Step 3: Implement.** Pass `createDrivingSounds` to `createAudio`; set
  `setDrivingVolume(settings.drivingVolume ?? DEFAULT_DRIVING_VOLUME)` at start and in
  `updateSettings`. Keep one `drivingEventState` and one reused `drivingEvents` array. In the
  fixed step after `current = rig.snapshot(...)`: `collectStepEvents(...)`. In the contact
  handler (before `pause('contact')` or recording `pendingContactId`):
  `queueImpact(state, current.telemetry.totalSpeedMps, simulationTime, drivingEvents)`; for an
  actor contact (`actorStep.contactId`, lesson) use `previous.telemetry.totalSpeedMps`.
  `flushDrivingAudio()` calls `audio.drive({ telemetry: current.telemetry, events: drivingEvents })`
  then clears the array; call it after `clock.advance` (beside the beep update) and at the
  top of `pause`, `completeAttempt` and before `suspend` in `fault`.
- [ ] **Step 4:** Run `npx vitest run src/render/preview.test.ts`; expect PASS.
- [ ] **Step 5:** Commit `Preview: drive the soundscape from fixed-step state`.

### Task 6: Full verification and spec note

**Files:**
- Modify: `docs/superpowers/specs/2026-11-29-driving-soundscape-design.md` (per-bus master note)

- [ ] **Step 1:** `npm run typecheck`, `npm test`, `npm run build`: all pass.
- [ ] **Step 2:** `npx playwright test --trace off` (browser suite; record anything the
  container blocks as blocked, not passed).
- [ ] **Step 3:** Add the per-bus master note to the spec; commit `Spec: record per-bus master gain`.
- [ ] **Step 4:** Report automated results separately from the developer listening review,
  which remains required.
