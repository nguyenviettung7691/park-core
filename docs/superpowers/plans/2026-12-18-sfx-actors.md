# SFX for pedestrians and NPC cars Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The nearest 3 NPC cars each get a live engine plus wheel-roll voice, pedestrians get very quiet footsteps, all heard through the learner's cabin.

**Architecture:** A pure model (`src/audio/actor-model.ts`) does distance, pan, speed, step and engine-target maths. `src/audio/actors.ts` owns a pool of 3 car voices and the footstep one-shots, built on the `VoiceKit` from #105 (`src/audio/voices/core.ts`). `driving.ts` forwards `DrivingFrame.actors` to it; `preview.ts` supplies the poses.

**Tech Stack:** TypeScript, Web Audio (`StereoPannerNode`), Vitest with `src/test/fake-audio.ts`.

**Spec:** `docs/superpowers/specs/2026-12-18-sfx-actors-design.md` (issue #106, task 2 of #91). Branch `sfx-actors`, stacked on #108's branch; the PR targets `claude/interesting-margulis-5de2c7` until #108 merges.

## Global Constraints

- Synthesis only: no sample files, nothing added to `public/`. No new settings. No change to actor simulation (`src/world/actors.ts`), rumble or physics.
- Everything connects to the existing driving bus (mute, level, duck apply). Actor sounds are silenced by `silenceContinuous()` and fully released by `dispose()`.
- Ranges: cars 25 m, pedestrians 8 m. At most `MAX_CAR_VOICES = 3` car voices; the 4th and later cars are silent.
- Every new peak gain, times `DUCK_FACTOR`, stays at or under `TONE_GAIN * 0.5`; the worst case of 3 engines plus 3 wheel voices at full gain is asserted the same way. The sum with the learner's own engine is deliberately not asserted.
- `update()` allocates nothing per frame once the pool exists (pose memory may grow only when a schedule has more actors than ever seen).
- Footsteps are mono (no pan). Pan uses the learner's right vector: `rightX = cos(heading)`, `rightZ = -sin(heading)` (as `sensorBoxes` does in `src/world/actors.ts`).
- Run `npm run typecheck` and `npm run test:affected` before the PR. Do not run the full browser suite.

## Review Focus

- Non-finite actor position, stride or listener pose: no throw, no NaN written to any gain, the actor is silent.
- A car leaves range, hides, or the nearest set changes (id swap): its voice fades out before it is reassigned (no click); 4+ cars give exactly 3 voices.
- Session reset or teleport (position jumps more than 5 m, stride goes backwards or jumps more than 2 m): no speed spike and no burst of footsteps.
- Repeated frames with `dtS = 0` (render frames with no physics step): no duplicate footsteps, speed and gains unchanged.
- `silenceContinuous()` then `update()` again, and `dispose()` with live voices: nothing left playing or connected, and the next update starts clean.

---

### Task 1: Pure actor model and mix constants

**Files:**
- Create: `src/audio/actor-model.ts`, `src/audio/actor-model.test.ts`
- Modify: `src/audio/mix.ts`, `src/audio/models.test.ts`

**Interfaces:**
- Consumes: `ActorPose` (`src/world/actors.ts`), `Vec3Data` (`src/contracts.ts`).
- Produces, in `actor-model.ts`:
  - `interface Listener { readonly positionM: Vec3Data; readonly headingRad: number }`
  - constants `CAR_RANGE_M = 25`, `PEDESTRIAN_RANGE_M = 8`, `REF_DISTANCE_M = 1.5`, `MAX_CAR_VOICES = 3`, `STEP_LENGTH_M = 0.7`, `MAX_STEPS_PER_FRAME = 2`, `MAX_STRIDE_JUMP_M = 2`, `MAX_POSE_JUMP_M = 5`
  - `actorDistanceM(listener: Listener, positionM: Vec3Data): number` (horizontal x/z; `Infinity` when non-finite)
  - `actorGain(distanceM: number, kind: ActorPose['kind']): number` (1 at or under 1.5 m, `((range - d) / (range - 1.5)) ** 2` between, 0 at or beyond range or non-finite)
  - `actorPan(listener: Listener, positionM: Vec3Data): number` (dot of the offset with the right vector divided by the distance; 0 when distance is under 0.01 or non-finite; clamped to -1..1)
  - `selectNearestCars(poses: readonly ActorPose[], listener: Listener, max: number, out: ActorPose[]): ActorPose[]` (visible `car` poses in range, nearest first, at most `max`, written into `out` whose length is reset; no allocation)
  - `actorSpeedMps(previousM: Vec3Data, currentM: Vec3Data, dtS: number): number` (0 for `dtS <= 0`, non-finite input or a jump above 5 m)
  - `stepsDue(previousStrideM: number, strideM: number, stepLengthM?: number): number` (boundaries crossed, 0 when the stride goes backwards, jumps more than 2 m or is non-finite, at most 2)
  - `interface NpcEngineTargets { frequencyHz: number; cutoffHz: number; gain: number; wheelGain: number }` and `npcEngineTargets(speedMps: number, braking: boolean, out: NpcEngineTargets): NpcEngineTargets` (rpm = 800 + 300 * min(speed, 12), frequencyHz = rpm / 30; cutoffHz = min(900, 250 + 60 * speed); gain = (0.4 + 0.6 * min(1, speed / 8)) times 0.8 when braking; wheelGain = min(1, speed / 10) squared; all 0-1 except the frequency and cutoff)
- Produces, in `mix.ts`: `NPC_ENGINE_PEAK_GAIN = 0.04`, `NPC_WHEEL_PEAK_GAIN = 0.012`, `FOOTSTEP_PEAK_GAIN = 0.03`, `NPC_CABIN_CUTOFF_HZ = 700`; all three peaks appended to `VOICE_PEAKS`.

- [ ] **Step 1: Write failing tests** in `actor-model.test.ts`: `actorGain` is 1 at 1 m, 0 at 25 m for a car and 8 m for a pedestrian, strictly decreasing between, 0 for `NaN`; `actorPan` is positive for an actor to the right of a listener heading 0 (right vector (1, 0)), negative on the left, 0 straight ahead, 0 for `NaN`; `selectNearestCars` skips pedestrians, hidden cars and cars out of range, orders by distance, caps at `max`, and the returned array is `out`; `actorSpeedMps` of 1 m in 0.5 s is 2, is 0 for `dtS = 0`, `NaN` and a 6 m jump; `stepsDue(0, 0.8)` is 1, `(0, 1.5)` is 2, `(0, 5)` is 0 (jump), `(2, 1)` is 0, `(0.6, 0.65)` is 0; `npcEngineTargets` frequency rises with speed, cutoff never exceeds 900, braking lowers gain, speed 0 gives `wheelGain` 0 and a positive idle gain. In `models.test.ts`: the three peaks pass the ducked-peak loop and `MAX_CAR_VOICES * (NPC_ENGINE_PEAK_GAIN + NPC_WHEEL_PEAK_GAIN) * DUCK_FACTOR <= TONE_GAIN * 0.5`.
- [ ] **Step 2:** Run `npx vitest run src/audio`. Expect FAIL.
- [ ] **Step 3:** Implement the model and constants as specified. Export nothing else.
- [ ] **Step 4:** Run `npx vitest run src/audio`. Expect PASS.
- [ ] **Step 5: Commit** `add actor sound model and mix constants (#106)`.

---

### Task 2: Car voice pool

**Files:**
- Create: `src/audio/actors.ts`, `src/audio/actors.test.ts`
- Modify: `src/test/fake-audio.ts`

**Interfaces:**
- Consumes: Task 1 model; `VoiceKit` (`createVoiceKit` in `src/audio/voices/core.ts`).
- Produces:
  - `interface ActorSounds { update(listener: Listener, poses: readonly ActorPose[], dtS: number): void; silence(): void; dispose(): void }`
  - `createActorSounds(kit: VoiceKit): ActorSounds`
  - In `fake-audio.ts`: `RecordingContext.createStereoPanner()` returning a node with a `pan: FakeParam` and recorded in `panners: FakePanner[]`; `drivingNodes()` gains a matching `createStereoPanner`.

- [ ] **Step 1: Write failing tests** in `actors.test.ts` using `RecordingContext` and `createVoiceKit`: construction creates exactly `MAX_CAR_VOICES` panners and none are created by later `update()` calls; with one visible car 5 m ahead moving 2 m/s (two updates 0.5 s apart) its voice gain target is greater than 0 and equals `NPC_ENGINE_PEAK_GAIN * actorGain(...) * targets.gain` within 1e-6 (the engine gain node) and the pan target is 0; a car to the right gives a positive pan; 4 visible cars in range leave exactly 3 voices with gain above 0 (the farthest is silent); a hidden car, a pedestrian and a car 30 m away produce no gain above 0; when the nearest car changes id the old voice gain target goes to 0 and the new id is assigned a different free voice (it is not retargeted in the same frame); a 6 m position jump leaves speed 0 and the wheel gain 0; `dtS = 0` leaves every gain target unchanged; `NaN` position or listener writes no `NaN` to any recorded `setTargetAtTime` argument; `silence()` sets every gain target to 0 and a following `update()` treats the first pose as new (speed 0); `dispose()` stops each oscillator and noise source once and disconnects every node.
- [ ] **Step 2:** Run `npx vitest run src/audio/actors.test.ts`. Expect FAIL.
- [ ] **Step 3:** Implement `createActorSounds(kit)` in `actors.ts`. Per voice, created once: sawtooth and triangle oscillators (each into a 0.5 branch gain) into a low-pass (the engine filter) into an engine gain; a looping `kit.noise` source through a band-pass at 900 Hz into a wheel gain; both gains into a `StereoPannerNode` (when `kit.context.createStereoPanner` is missing, skip the panner and connect straight on) into one shared low-pass at `NPC_CABIN_CUTOFF_HZ` into `kit.bus`. Each frame: `selectNearestCars` into a preallocated array, keep voices whose id is still selected, fade out voices whose id left (`setTargetAtTime(0, ..., 0.05)` and mark free only on the next frame), give free voices to new ids, then per assigned voice compute speed from the stored previous position (`Float64Array` keyed by pose index, grown on demand; skip the speed update when `dtS <= 0`), `npcEngineTargets`, the gain `NPC_ENGINE_PEAK_GAIN * actorGain * targets.gain` and `NPC_WHEEL_PEAK_GAIN * actorGain * targets.wheelGain`, and move the frequency, cutoff, gains and pan with `setTargetAtTime(..., 0.05)`. Non-finite values leave the voice silent.
- [ ] **Step 4:** Run `npx vitest run src/audio`. Expect PASS.
- [ ] **Step 5: Commit** `add NPC car voice pool (#106)`.

---

### Task 3: Footsteps, dispatcher and preview wiring

**Files:**
- Modify: `src/audio/actors.ts`, `src/audio/actors.test.ts`, `src/audio/driving.ts`, `src/audio/driving.test.ts`, `src/render/preview.ts`, `src/sensors/audio.ts` (doc only)

**Interfaces:**
- Consumes: `ActorSounds`, `createActorSounds` (Task 2), `stepsDue`, `actorGain`, `PEDESTRIAN_RANGE_M`, `FOOTSTEP_PEAK_GAIN`.
- Produces: `DrivingFrame.actors?: readonly ActorPose[]` (optional so existing frame literals in rumble and audio tests stay valid); `ActorSounds.update` also plays footsteps.

- [ ] **Step 1: Write failing tests.** In `actors.test.ts`: a visible pedestrian 3 m away whose `strideM` goes 0 to 0.8 plays one `kit.burst` (one new buffer source) with peak `FOOTSTEP_PEAK_GAIN * actorGain(3, 'pedestrian')`; 0 to 1.5 plays two; a pedestrian 9 m away, a hidden one, a stride that goes backwards or jumps 5 m, and a repeated frame (`dtS = 0` with the same stride) play none; a car never plays a footstep; the first update of a pedestrian only records its stride (no step). In `driving.test.ts`: a `frame.actors` with a nearby car creates voice gain activity through `update`; a frame without `actors` behaves as before (existing tests unchanged); `silenceContinuous()` silences the car voices; `dispose()` disposes them. A new `driving` test checks the listener comes from `snapshot.telemetry.pose.positionM` and `headingRad`.
- [ ] **Step 2:** Run `npx vitest run src/audio`. Expect FAIL.
- [ ] **Step 3:** Add footsteps to `createActorSounds`: keep each pedestrian's last `strideM` by pose index (same growable array style), play `stepsDue(...)` bursts (lowpass 400 Hz, 0.05 s, body 120 Hz, peak `FOOTSTEP_PEAK_GAIN * actorGain(distance, 'pedestrian')`, the second of two steps delayed by 0.1 s) only for visible pedestrians in range and only when `dtS > 0`.
- [ ] **Step 4:** In `driving.ts`: add the optional `actors` field to `DrivingFrame`; create `createActorSounds(kit)` once; in `update()` call `actorSounds.update({ positionM: telemetry.pose.positionM, headingRad: telemetry.headingRad }, frame.actors ?? [], dtS)` using the same finite-checked `dtS` the engine uses (0 when not finite); call `actorSounds.silence()` in `silenceContinuous()` and `actorSounds.dispose()` in `dispose()`.
- [ ] **Step 5:** In `preview.ts`: type `drivingFrame` with `actors: readonly ActorPose[]` and set `drivingFrame.actors = currentPoses` in `flushDrivingFeedback()`; update the doc in `src/sensors/audio.ts` to mention actors.
- [ ] **Step 6:** Run `npx vitest run src/audio src/sensors/audio.test.ts src/haptics`, `npm run typecheck`, then `npm run test:affected`. Expect PASS.
- [ ] **Step 7: Commit** `voice pedestrians and NPC cars from actor poses (#106)`.

---

### Task 4: Open the PR

- [ ] **Step 1:** Push `sfx-actors` and open a draft PR "Sound effects: pedestrians and NPC cars" against `claude/interesting-margulis-5de2c7` with "Closes #106 · Part of #91", mirroring any PR template, stating plainly that the sounds were not auditioned by ear and listing the deferred items.
