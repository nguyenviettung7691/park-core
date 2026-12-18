# SFX for driver controls (voice library) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every driver control its own synthesized sound (handbrake, wipers, headlights, gear lever, steering, brake pedal, gas pedal, seatbelt, hazard, ignition) through a small reusable voice library.

**Architecture:** `src/audio/driving.ts` stays the dispatcher that owns the bus, ducking, engine and scrub. One-shot synthesis moves into `src/audio/voices/` as functions that take a `VoiceKit` (context + bus + shared noise buffer + one-shot cap). Pure level and timing maths live in `voices/loop-model.ts` and `engine-model.ts` and are unit-tested without nodes. Peak gains live in `mix.ts`.

**Tech Stack:** TypeScript, Web Audio, Vitest with `src/test/fake-audio.ts`.

**Spec:** `docs/superpowers/specs/2026-12-18-sfx-driver-controls-design.md` (issue Task 1 of #91; "Task N" below means plan tasks, not issue tasks).

## Global Constraints

- Synthesis only: no sample files, nothing added to `public/`.
- Everything connects to the existing driving bus; no new settings; no change to rumble, physics or `driving-events.ts` detection.
- Every new peak gain, times `DUCK_FACTOR`, stays at or under `TONE_GAIN * 0.5` (the invariant `models.test.ts` already checks for the existing peaks).
- At most `MAX_ONE_SHOTS = 12` one-shot bursts scheduled at once; same-kind one-shots in one frame play once.
- Per-frame `update()` allocates no nodes for continuous voices; `dispose()` and `silenceContinuous()` cover every new voice; `tailS()` includes sequenced voices.
- Hazard sound works with ignition off; steering whirr is silent with ignition off.
- Run `npm run typecheck` and `npm run test:affected` before the PR. Do not run the full browser suite.

## Review Focus

- Ignition on, off, on within the 0.8 s crank: one crank at a time, the engine never stuck silent or doubled.
- `dispose()` or `silenceContinuous()` during a crank: no throw, nothing left connected or playing.
- A frame with many events at once (session `settle` flips wipers, lights, belt and ignition together): at most 12 bursts, no throw.
- Non-finite `steeringWheelRad` or `brake` in telemetry: no throw, no NaN written into a gain.
- Muted or level 0, and ducked: new voices go through the bus so stay silent or ducked; hazard ticks still play with ignition off.

---

### Task 0: Sub-issues and branch

- [ ] **Step 1:** Create three issues titled "Sound effects: driver controls (task 1 of #91)", "Sound effects: pedestrians and NPC cars (task 2 of #91)" and "Sound effects: weather, time of day and map ambience (task 3 of #91)" with `gh issue create`. Task 1's body links the design doc and lists the voices table; Task 3's body notes "synthesis vs samples to be decided again".
- [ ] **Step 2:** Link each as a sub-issue of #91 with the GitHub sub-issues API (`gh api repos/{owner}/{repo}/issues/91/sub_issues -f sub_issue_id=<id>`, where `<id>` is the issue's numeric `id`, not its number).
- [ ] **Step 3:** Branch `sfx-driver-controls` from this branch's tip. The design doc is already committed. The PR will say "Closes #<task 1>" and "Part of #91".

---

### Task 1: Voice kit extracted from `driving.ts` (no behaviour change)

**Files:**
- Create: `src/audio/voices/core.ts`, `src/audio/voices/core.test.ts`
- Modify: `src/audio/driving.ts`, `src/audio/mix.ts`

**Interfaces:**
- Produces, in `core.ts`:
  - `interface BurstOptions { durationS: number; peak: number; filter: BiquadFilterType; cutoffHz: number; bodyHz?: number; delayS?: number; attackS?: number }`
  - `interface VoiceKit { readonly context: AudioContext; readonly bus: AudioNode; readonly noise: AudioBuffer; burst(o: BurstOptions): void; track(endS: number): void; endS(): number }`
  - `createVoiceKit(context: AudioContext, bus: AudioNode): VoiceKit` and `noiseBuffer(context: AudioContext): AudioBuffer`
- Produces, in `mix.ts`: `MAX_ONE_SHOTS = 12`.

- [ ] **Step 1: Write failing tests** in `core.test.ts` (using `RecordingContext`):
  `burst creates one buffer source on the bus and ends at delayS + durationS`; `burst with attackS ramps up with linearRampToValueAtTime before the exponential decay`; `the 13th burst scheduled in the same instant is dropped (sources stay 12)`; `a burst whose end time has passed no longer counts toward the cap` (advance `context.currentTime`); `track(endS) raises endS()`; `noiseBuffer is identical on every call` (same first 8 samples).
- [ ] **Step 2:** Run `npx vitest run src/audio/voices/core.test.ts`. Expect FAIL (module missing).
- [ ] **Step 3:** Move `noiseBuffer` and `burst` (with its `onended` cleanup and `BURST_BRANCH_GAIN`) out of `driving.ts` into `core.ts` unchanged, adding `delayS` (start = now + delayS), `attackS` (linear ramp from `SILENT` to `peak` over `attackS` before the exponential decay) and the cap (count scheduled end times greater than `context.currentTime`, drop the burst at `MAX_ONE_SHOTS`). `endS()` returns the latest end time seen, replacing `oneShotEndS`.
- [ ] **Step 4:** In `driving.ts` build `const kit = createVoiceKit(context, bus)`, route the existing tick, thump and impact through `kit.burst`, and make `tailS()` use `kit.endS()`.
- [ ] **Step 5:** Run `npx vitest run src/audio`. Expect all existing audio tests plus the new ones PASS.
- [ ] **Step 6: Commit** `refactor audio: extract voice kit from driving sounds (#<task 1>)`.

---

### Task 2: Switch and pedal one-shots

**Files:**
- Create: `src/audio/voices/switches.ts`, `src/audio/voices/switches.test.ts`, `src/audio/voices/pedal.ts`, `src/audio/voices/pedal.test.ts`
- Modify: `src/audio/mix.ts`, `src/audio/driving.ts`, `src/audio/driving.test.ts`, `src/audio/models.test.ts`

**Interfaces:**
- Consumes: `VoiceKit` (Task 1), `DrivingEvent` (`driving-events.ts`), `Gear` (`contracts.ts`).
- Produces:
  - `type SwitchEvent = Extract<DrivingEvent, { kind: 'gear' | 'parking-brake' | 'stalk' | 'headlights' | 'seatbelt' | 'hazard' }>`
  - `playSwitch(kit: VoiceKit, event: SwitchEvent, gear: Gear): void`
  - `pedalEdge(prev: number, next: number, dtS: number): { kind: 'press' | 'release'; strength: number } | null` (press when crossing 0.05 upward, release when crossing downward, strength = clamp(|next - prev| / dtS / 4, 0.2, 1), `null` for non-finite input or `dtS <= 0`)
  - `playPedal(kit: VoiceKit, edge: { kind: 'press' | 'release'; strength: number }): void`
  - In `mix.ts`, one peak constant per voice, all ≤ 0.2: `HANDBRAKE_PEAK_GAIN`, `HEADLIGHT_PEAK_GAIN`, `GEAR_PEAK_GAIN`, `STALK_PEAK_GAIN`, `SEATBELT_PEAK_GAIN`, `HAZARD_BUTTON_PEAK_GAIN`, `PEDAL_PEAK_GAIN`, plus `VOICE_PEAKS: readonly number[]` listing every peak in this plan.

- [ ] **Step 1: Write failing tests.**
  - `switches.test.ts`: handbrake on creates 4 to 6 sources (ratchet) and off creates 1; headlights on and off both create 1 burst, with `off` using the lower cutoff; seatbelt buckle creates 2 bursts (snap) and unbuckle 1; gear `P` and `R` use a larger peak than `D`; every peak passed to a burst is ≤ its constant.
  - `pedal.test.ts`: `pedalEdge(0, 0.2, 0.01)` is a press, `pedalEdge(0.2, 0, 0.01)` a release, `pedalEdge(0.2, 0.3, 0.01)` is `null`, `pedalEdge(NaN, 0.2, 0.01)` is `null`, strength is 1 at a fast press and 0.2 at a slow one; `playPedal` creates one burst with a lower peak on release.
  - `models.test.ts`: the existing headroom check also loops `VOICE_PEAKS` (`peak * DUCK_FACTOR <= TONE_GAIN * 0.5`).
  - `driving.test.ts`: a `parking-brake` event adds buffer sources; a `gear` event uses `snapshot.telemetry.gear`; two `gear` events in one frame play once; a brake rising across 0.05 between two `update()` calls plays one pedal burst; `brake: NaN` does not throw.
- [ ] **Step 2:** Run `npx vitest run src/audio`. Expect the new tests FAIL.
- [ ] **Step 3:** Implement `playSwitch` and `playPedal` with `kit.burst`. Shapes are named constants at the top of each file (starting values; the exact numbers are the builder's call): ratchet = 5 highpass clicks of 0.012 s at 2800 to 1800 Hz, 0.025 s apart, descending; release clunk = lowpass 220 Hz, 0.09 s, body 80 Hz; headlight = bandpass click 1600 Hz (on) or 1100 Hz (off), 0.02 s plus 0.05 s lowpass body; gear = lowpass 260 Hz clunk 0.08 s plus 0.01 s highpass tick, peak ×1.5 for P and R; stalk = 0.01 s highpass 2200 Hz; seatbelt snap = bandpass 3200 Hz 0.015 s then 0.012 s at 4200 Hz 0.04 s later, release = one 0.02 s at 2400 Hz; hazard button = 0.015 s at 1800 Hz; pedal = lowpass 180 Hz 0.06 s with body 90 Hz, release peak ×0.6.
- [ ] **Step 4:** In `driving.ts` `update()`: collect events as today; for `gear`, `parking-brake`, `stalk`, `headlights`, `seatbelt`, `hazard` keep the last event of each kind this frame and call `playSwitch(kit, event, telemetry.gear)` once per kind. Track `lastBrake` and call `pedalEdge` then `playPedal`; reset `lastBrake` to `null` in `silenceContinuous()`; skip when `brake` is not finite.
- [ ] **Step 5:** Run `npx vitest run src/audio`. Expect PASS.
- [ ] **Step 6: Commit** `add switch and pedal sound effects (#<task 1>)`.

---

### Task 3: Wipers, hazard tick and steering whirr

**Files:**
- Create: `src/audio/voices/loop-model.ts`, `src/audio/voices/loop-model.test.ts`, `src/audio/voices/wipers.ts`, `src/audio/voices/hazard.ts`, `src/audio/voices/steering.ts`, `src/audio/voices/loops.test.ts`
- Modify: `src/audio/mix.ts`, `src/audio/driving.ts`, `src/audio/driving.test.ts`

**Interfaces:**
- Consumes: `VoiceKit`.
- Produces:
  - `loop-model.ts`: `WIPER_HALF_PERIOD_S = 0.7`; `interface WiperClock { nextS: number }`; `createWiperClock(): WiperClock`; `wiperSweepDue(clock: WiperClock, timeS: number, on: boolean): boolean` (off: false and the clock resets so the next `on` is due at once; on: due when `timeS >= clock.nextS`, then `nextS = timeS + 0.7` with no catch-up); `steeringWhirrLevel(rateRadps: number, ignition: boolean): number` (0 for ignition off, non-finite input or `|rate| < 0.02`; else `min(1, |rate| / 2)`)
  - `playWiperSweep(kit: VoiceKit): void` (bandpass 3000 Hz swish, `attackS` 0.2, 0.55 s, plus a 0.06 s lowpass 150 Hz turnaround thud delayed 0.55 s)
  - `playHazardTick(kit: VoiceKit, on: boolean): void` (highpass 3200 Hz tick plus a bandpass 900 Hz relay click 0.035 s later; `off` lower and shorter)
  - `createSteeringWhirr(kit: VoiceKit): { setLevel(level: number): void; silence(): void; dispose(): void }` (one looping noise source through a bandpass at 600 Hz into a gain, created once)
  - Peak constants `WIPER_PEAK_GAIN`, `HAZARD_TICK_PEAK_GAIN`, `STEERING_PEAK_GAIN` added to `mix.ts` and to `VOICE_PEAKS`.

- [ ] **Step 1: Write failing tests.** `loop-model.test.ts`: the `wiperSweepDue` sequence (off false; first on true; within 0.7 s false; at 0.7 s true; off then on true again); `steeringWhirrLevel` cases (ignition off 0, `NaN` 0, 0.01 rad/s 0, 1 rad/s 0.5, 5 rad/s 1). `loops.test.ts`: `playWiperSweep` makes a swish and a thud burst; `playHazardTick` makes two bursts; the steering voice adds exactly one source and one filter at creation and none after many `setLevel` calls; `silence()` and `dispose()` stop and disconnect it. `driving.test.ts`: with `wipers: true` snapshots advancing 0.7 s apart a sweep plays each time and none while `wipers: false`; a `tick` event with `telemetry.hazard: true` plays the hazard tick, and with `hazard: false` the old tick; a hazard tick plays with `ignition: false`; steering rate from two snapshots drives the whirr gain, 0 with `ignition: false`; `steeringWheelRad: NaN` writes no NaN gain.
- [ ] **Step 2:** Run `npx vitest run src/audio`. Expect FAIL.
- [ ] **Step 3:** Implement the three voice files and `loop-model.ts` as specified. The steering rate is `(steer - lastSteer) / dt` from consecutive snapshot times (skipped, keeping the last level, for non-finite values or `dt <= 0`); the gain moves with `setTargetAtTime` like the engine.
- [ ] **Step 4:** Wire into `driving.ts`: a `WiperClock` checked each `update()` using `telemetry.wipers`; the `tick` branch chooses hazard tick or normal tick from `snapshot.telemetry.hazard`; create the whirr once; `silenceContinuous()` calls `whirr.silence()` and resets the wiper clock; `dispose()` calls `whirr.dispose()`.
- [ ] **Step 5:** Run `npx vitest run src/audio`. Expect PASS.
- [ ] **Step 6: Commit** `add wiper, hazard and steering sound effects (#<task 1>)`.

---

### Task 4: Engine texture for the gas pedal

**Files:**
- Modify: `src/audio/engine-model.ts`, `src/audio/mix.ts`, `src/audio/driving.ts`, `src/audio/models.test.ts`, `src/audio/driving.test.ts`

**Interfaces:**
- Produces: `EngineTargets` gains `pulseHz: number`, `pulseDepth: number`, `subHz: number`, `intakeGain: number`, `intakeCutoffHz: number`; `INTAKE_PEAK_GAIN = 0.03` and `ENGINE_SUB_GAIN = 0.35` in `mix.ts` (and `VOICE_PEAKS`).

- [ ] **Step 1: Write failing tests** in `models.test.ts`: `engineTargets` gives `pulseHz = rpm / 30`, `subHz = frequencyHz / 2`, `pulseDepth` 0.15 at idle rising to 0.35 at full load, `intakeGain` 0 at zero load and `INTAKE_PEAK_GAIN * level` at full load, `intakeCutoffHz` rising with rpm; `intakeGain <= ENGINE_PEAK_GAIN` always. `driving.test.ts`: construction adds one sub oscillator, one pulse oscillator and one intake source, and a frame adds none.
- [ ] **Step 2:** Run `npx vitest run src/audio`. Expect FAIL.
- [ ] **Step 3:** Extend `engineTargets` with the formulas above. In `driving.ts` add, created once: a sine sub oscillator into `engineFilter`, a sine pulse oscillator through a depth gain into a tremolo gain placed between `engineFilter` and `engineGain`, and a looping noise source through a bandpass into an intake gain on the bus. Move all of them with `setTargetAtTime` in the existing engine block; stop and disconnect them in `dispose()`; the intake gain goes to 0 in `silenceContinuous()`.
- [ ] **Step 4:** Run `npx vitest run src/audio`. Expect PASS.
- [ ] **Step 5: Commit** `give the engine firing pulse, sub and intake texture (#<task 1>)`.

---

### Task 5: Ignition start and stop

**Files:**
- Create: `src/audio/voices/ignition.ts`, `src/audio/voices/ignition.test.ts`
- Modify: `src/audio/engine-model.ts`, `src/audio/mix.ts`, `src/audio/driving.ts`, `src/audio/models.test.ts`, `src/audio/driving.test.ts`

**Interfaces:**
- Consumes: `VoiceKit` with `track`.
- Produces:
  - `engine-model.ts`: `ENGINE_CRANK_S = 0.8`, `ENGINE_FLARE_RPM = 1500`; `EngineState` gains `phase: 'off' | 'crank' | 'run'` and `phaseS: number`. `initialEngineState()` starts in `'run'` (a session starts with ignition on, so it never cranks). `stepEngine` goes `run → off` when ignition goes false, `off → crank` when it goes true; during `crank` the level target is 0; at `ENGINE_CRANK_S` it becomes `run` with `rpm = ENGINE_FLARE_RPM` (the existing rpm approach then settles it to idle).
  - `ignition.ts`: `playIgnitionStart(kit: VoiceKit): { stop(): void }` (sawtooth motor whine 90 to 180 Hz through a lowpass 500 Hz, pulsed at about 8 Hz into 6 compression pulses over 0.8 s, then a 0.15 s catch burst; calls `kit.track` with its end; `stop()` ramps its gain to 0 in 10 ms, stops and disconnects) and `playIgnitionStop(kit: VoiceKit): void` (lowpass 120 Hz body 45 Hz shudder 0.35 s plus a 0.08 s dull thunk). Peaks `IGNITION_CRANK_PEAK_GAIN` and `IGNITION_STOP_PEAK_GAIN` in `mix.ts` and `VOICE_PEAKS`.

- [ ] **Step 1: Write failing tests.** `models.test.ts`: ignition false then true leaves `level` near 0 for 0.7 s, `phase` is `crank`, at 0.9 s `phase` is `run`, `rpm` has flared above 1,300 then decays within 5% of idle by 3 s; ignition off during the crank returns to `off` with level falling; a fresh `initialEngineState()` never cranks. `ignition.test.ts`: start creates the whine oscillator and calls `kit.track` with an end at about `currentTime + 0.95`; `stop()` twice is safe and disconnects; stop sound creates a body and a thunk. `driving.test.ts`: an `ignition` on event starts one crank; a second `on` within 0.8 s stops the first and starts one new one (exactly one live whine oscillator); `ignition off` event plays the stop sound; `dispose()` and `silenceContinuous()` during a crank stop it without throwing; `tailS()` covers the crank.
- [ ] **Step 2:** Run `npx vitest run src/audio`. Expect FAIL.
- [ ] **Step 3:** Implement as specified. In `driving.ts` keep `let crank: { stop(): void } | null`; on `ignition` on: `crank?.stop()` then `crank = playIgnitionStart(kit)`; on off: `crank?.stop(); crank = null; playIgnitionStop(kit)`; clear it in `silenceContinuous()` and `dispose()`.
- [ ] **Step 4:** Run `npx vitest run src/audio`, then `npm run typecheck` and `npm run test:affected`. Expect PASS.
- [ ] **Step 5: Commit** `add ignition start and stop sound effects (#<task 1>)`.

---

### Task 6: Verify and open the PR

- [ ] **Step 1:** `npm run test:affected` and `npm run typecheck`. Expect PASS. Check by hand that the dev server (`npm run dev`) starts and a drive plays without console errors.
- [ ] **Step 2:** Open the PR "Sound effects: driver controls" with "Closes #<task 1> · Part of #91", mirroring any PR template, and say plainly that the values were not auditioned by ear and need a listening and tuning pass.
