# Weather, time of day and map ambience Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Synthesised weather, time-of-day and per-map ambience (rain, wind, thunder, air bed, rooster, birds, market, dog barks, room tone) heard through the cabin on the driving bus.

**Architecture:** A pure model turns `{environmentId, conditions, covered}` into levels and one-shot schedules. `createAmbienceSounds(kit, random, oneShots)` owns lazily built noise beds plus scheduled one-shots behind a small `AmbienceOneShot` seam. `driving.ts` forwards an optional `DrivingFrame.ambience`; `preview.ts` supplies it.

**Tech Stack:** TypeScript, Web Audio, Vitest with `src/test/fake-audio.ts` (`RecordingContext`).

**Spec:** `docs/superpowers/specs/2026-12-20-sfx-ambience-design.md` (issue #107, part of #91)

## Global Constraints

- Synthesis only: no sample files, no sample loader, no new settings. No change to weather, simulation, physics, rumble or the sensor beep.
- Everything feeds the existing driving bus (`kit.bus`): mute, volume and duck apply. `silenceContinuous()` silences ambience; `dispose()` releases every node.
- Ambience is heard through one shared cabin low-pass. New peaks live in `src/audio/mix.ts` and `VOICE_PEAKS`. Worst simultaneous case per set (rain + wind + thunder; air + market + birds + rooster + bark + room) times `DUCK_FACTOR` must stay at or under `TONE_GAIN * 0.5` (0.075), asserted in `models.test.ts`.
- Shelter: when `covered`, outdoor sounds (rain, wind, thunder, air, rooster, birds, market, bark) scale to 0.1 with a time constant, never a jump.
- `update()` allocates nothing per frame once voices exist. `DrivingFrame.ambience` is optional so existing frame literals stay valid.
- Voices are built lazily on the first frame that needs them, once per session; frames without `ambience` build no nodes.
- One-shots go through `kit.burst` or envelope oscillators under the shared `MAX_ONE_SHOTS` cap; at most one one-shot per kind per frame.

## Review Focus

- Non-finite or unknown input (NaN, unknown weather/time/environment from stored data): no throw, no NaN to any gain or frequency, treated as clear/quiet.
- Pause then resume, or a huge `dtS`: no burst of catch-up thunder, barks or birds; timers start fresh after `silence()`.
- `dtS = 0` frames (render frames without a physics step): no timer advance, no duplicate one-shot.
- `covered` toggling every frame: levels glide, nothing clicks, nothing is rebuilt.
- `ambience` absent after being present, `silence()` then `update()` again, and `dispose()`: nothing left playing, next update starts clean.

---

### Task 1: Pure ambience model and mix constants

**Files:**
- Create: `src/audio/ambience-model.ts`, `src/audio/ambience-model.test.ts`
- Modify: `src/audio/mix.ts`, `src/audio/models.test.ts`

**Interfaces:**
- Produces:
  - `interface AmbienceFrame { readonly environmentId: EnvironmentId; readonly conditions: Conditions; readonly covered: boolean }`
  - `interface AmbienceLevels { rain: number; wind: number; air: number; market: number; room: number }` (each 0..1, finite)
  - `type GapRange = readonly [minS: number, maxS: number] | null`
  - `interface OneShotPlan { thunder: GapRange; thunderLevel: number; rooster: GapRange; birds: GapRange; barks: GapRange }`
  - `ambienceLevels(frame: AmbienceFrame, out: AmbienceLevels): AmbienceLevels`, `oneShotPlan(frame: AmbienceFrame, out: OneShotPlan): OneShotPlan` (both write into `out`, allocate nothing)
  - `nextGapS(range: GapRange, random: () => number): number` (`Infinity` for `null`), `barkCount(random: () => number): number` (2 to 4)
  - `mix.ts`: `RAIN_PEAK_GAIN`, `WIND_PEAK_GAIN`, `AIR_PEAK_GAIN`, `MARKET_PEAK_GAIN`, `ROOM_PEAK_GAIN`, `THUNDER_PEAK_GAIN`, `ROOSTER_PEAK_GAIN`, `BIRD_PEAK_GAIN`, `BARK_PEAK_GAIN`, `AMBIENCE_CABIN_CUTOFF_HZ`, `SHELTER_OUTDOOR_SCALE = 0.1`, all peaks added to `VOICE_PEAKS`.

- [ ] **Step 1: Write failing tests** in `ambience-model.test.ts`: rain level equals 0.35 / 0.7 / 1 for light-rain / heavy-rain / storm and 0 for clear; `covered: true` scales every outdoor level by `SHELTER_OUTDOOR_SCALE` but leaves `room` for garage; air is highest in daytime/noon/afternoon, medium at daybreak/sunset, lowest at night; market is 0 at night and 0 outside `two-way`; room is 0 outside `garage`/`carpark`; storm gives a thunder range `[10, 30]` and heavy-rain `[45, 90]` with a lower `thunderLevel`, others `null`; rooster only at daybreak (`[40, 90]`); birds only in `park` from daybreak to sunset and `null` in storm; barks only in `alley` (`[20, 60]`, `[12, 30]` at night, `null` in storm); `nextGapS` maps `random() = 0`/`1` to min/max and `null` to `Infinity`; `barkCount` stays in 2..4; unknown weather/time/environment strings and NaN-bearing frames return all-zero levels and all-`null` plans; neither function allocates (same `out` returned, no new objects).
- [ ] **Step 2: Run** `npx vitest run src/audio/ambience-model.test.ts` and confirm it fails (module missing).
- [ ] **Step 3: Implement** `ambience-model.ts` using `rainStrength` from `src/world/weather/conditions.ts`; wind by weather (clear 0.1, cloudy 0.2, fog 0.05, light-rain 0.25, heavy-rain 0.45, storm 1) scaled by map openness (park/roadside/two-way 1, alley 0.5, garage/carpark 0.3) then shelter; add the `mix.ts` constants with starting values (rain 0.05, wind 0.035, air 0.03, market 0.03, room 0.02, thunder 0.10, rooster 0.04, bird 0.025, bark 0.05, cabin cutoff 1200 Hz).
- [ ] **Step 4: Add to `models.test.ts`:** all new peaks appear in `VOICE_PEAKS`; `(RAIN + WIND + THUNDER) * DUCK_FACTOR <= TONE_GAIN * 0.5` and `(AIR + MARKET + BIRD + ROOSTER + BARK + ROOM) * DUCK_FACTOR <= TONE_GAIN * 0.5`.
- [ ] **Step 5: Run** `npx vitest run src/audio/ambience-model.test.ts src/audio/models.test.ts`, expect PASS. Commit `add ambience model and mix constants (#107)`.

### Task 2: Noise beds and the ambience owner

**Files:**
- Create: `src/audio/voices/beds.ts`, `src/audio/ambience.ts`, `src/audio/ambience.test.ts`

**Interfaces:**
- Consumes: Task 1 exports; `VoiceKit` from `src/audio/voices/core.ts`.
- Produces:
  - `interface AmbienceSounds { update(frame: AmbienceFrame | undefined, dtS: number): void; silence(): void; dispose(): void }`
  - `createAmbienceSounds(kit: VoiceKit, random?: () => number, oneShots?: AmbienceOneShots): AmbienceSounds` (`random` defaults to `Math.random`; `oneShots` defaults to the synthesised set from Task 3, stubbed here as an empty set until then)
  - `interface AmbienceOneShot { play(kit: VoiceKit, peak: number, delayS: number): void }`; `interface AmbienceOneShots { thunder: AmbienceOneShot; rooster: AmbienceOneShot; bird: AmbienceOneShot; bark: AmbienceOneShot }`
  - `voices/beds.ts`: `createBed(kit, spec): { setLevel(gain: number, timeConstantS: number): void; silence(): void; dispose(): void }` where `spec` names the filter chain for rain (broadband hiss plus a brighter patter band), wind (band-pass with slow gust LFO), air (soft broadband), market (formant-ish murmur) and room (low hum).

- [ ] **Step 1: Write failing tests** in `ambience.test.ts` with `RecordingContext` + `createVoiceKit`: a clear daytime `park` frame builds air (and no rain or market) beds, a `two-way` storm frame builds rain, wind, air and market; nothing is built for `undefined` frames; rain bed gain target scales with strength (light < heavy < storm times `RAIN_PEAK_GAIN`); `covered: true` lowers every outdoor target to `SHELTER_OUTDOOR_SCALE` of the open value via `setTargetAtTime` (a time constant, no `setValueAtTime` jump) and the room bed stays at full in a covered garage; frames with `dtS = 0` and repeated identical frames create no new nodes or arrays (spy-free check: counts of `gains/filters/sources` stay equal after 200 updates); NaN levels never reach any param (`Number.isFinite` on every recorded target); `silence()` zeroes bed gains and `update()` after it restores them; `dispose()` stops and disconnects each source once, is idempotent, and later `update` is a no-op; every bed connects through one shared cabin low-pass at `AMBIENCE_CABIN_CUTOFF_HZ` into `kit.bus`.
- [ ] **Step 2: Run** `npx vitest run src/audio/ambience.test.ts`, expect FAIL.
- [ ] **Step 3: Implement** `beds.ts` (looping `BufferSource` of `kit.noise`, filters, gain; wind LFO via a slow oscillator into the band-pass frequency, rain swell via a slow gain wobble using `random`) and `ambience.ts` (shared cabin filter and master gain created on first use, `ambienceLevels` into a reused struct, `setLevel` once per bed per update, beds created lazily only where the target level is above 0).
- [ ] **Step 4: Run** `npx vitest run src/audio/ambience.test.ts src/audio/ambience-model.test.ts`, expect PASS. Commit `add ambience noise beds (#107)`.

### Task 3: Scheduled one-shots and the sample seam

**Files:**
- Create: `src/audio/voices/thunder.ts`, `rooster.ts`, `birds.ts`, `dog.ts`, `src/audio/voices/ambience-oneshots.test.ts`
- Modify: `src/audio/ambience.ts`, `src/audio/ambience.test.ts`

**Interfaces:**
- Consumes: Task 1 (`oneShotPlan`, `nextGapS`, `barkCount`, peaks), Task 2 (`AmbienceOneShot`, `AmbienceOneShots`, `createAmbienceSounds`).
- Produces: `synthThunder`, `synthRooster`, `synthBird`, `synthBark: AmbienceOneShot` (each exported from its voice file) and `synthOneShots: AmbienceOneShots` exported from `ambience.ts` as the default registry.

- [ ] **Step 1: Write failing tests:** with a fixed `random` and stub `oneShots` that record calls, a storm frame calls `thunder.play` once per scheduled gap (counting down by `dtS`), not at all at `dtS = 0`, and never twice in one frame even for a huge `dtS` (a 600 s `dtS` after resume plays at most one); the first frame schedules the first gap with `nextGapS` and plays nothing immediately; `silence()` resets timers so the next `update` starts a fresh gap; peaks passed to `play` are the constants times the covered scale and always finite; a `bark` event plays `barkCount` barks `delayS` apart (0.25 to 0.4 s steps); with synthesised voices on `RecordingContext`, each `play` schedules sources that all `stop` (nothing runs forever) and respect `MAX_ONE_SHOTS`; a custom `AmbienceOneShot` passed to `createAmbienceSounds` is the one invoked (the seam).
- [ ] **Step 2: Run** `npx vitest run src/audio/ambience.test.ts src/audio/voices/ambience-oneshots.test.ts`, expect FAIL.
- [ ] **Step 3: Implement** the four voices with `kit.burst` and short oscillator envelopes (thunder: optional bright crack then a long low-passed rumble `delayS` later, 2 to 5 s; rooster: three rising/falling saw glides; bird: two-to-four short rising or falling sine chirps; bark: a short low-passed noise plus a 300 to 500 Hz body) and extend `ambience.ts`: per-kind countdown timers advanced by `dtS` only when `dtS > 0` (clamped to 0.1 s per frame so a long pause cannot fire a backlog), `oneShotPlan` per frame, `synthOneShots` as default.
- [ ] **Step 4: Run** the same tests, expect PASS. Commit `add ambience one-shots and sample seam (#107)`.

### Task 4: Wiring and verification

**Files:**
- Modify: `src/audio/driving.ts`, `src/audio/driving.test.ts`, `src/render/preview.ts`, `src/sensors/audio.ts` (doc line only)

**Interfaces:**
- Consumes: `createAmbienceSounds`, `AmbienceFrame`.
- Produces: `DrivingFrame.ambience?: AmbienceFrame`.

- [ ] **Step 1: Write failing tests** in `driving.test.ts`: a frame with `ambience` (storm, `two-way`) builds rain/wind beds on the driving bus and a frame without builds none (existing node-count assertions stay unchanged); levels follow `covered` between two updates; `silenceContinuous()` zeroes the ambience beds and the next update restores them; `dispose()` releases them; ambience update uses the same finite-checked `dtS` as the engine and runs after the driver one-shots and `actorSounds.update`.
- [ ] **Step 2: Run** `npx vitest run src/audio/driving.test.ts`, expect FAIL.
- [ ] **Step 3: Implement** in `driving.ts` (create `ambienceSounds` next to `actorSounds`, forward `frame.ambience`, call `silence()`/`dispose()` alongside the actor calls) and in `preview.ts` (one reused mutable `{ environmentId, conditions, covered }` object filled in `flushDrivingFeedback()` from `prototype.environmentId`, `prototype.conditions` and `isCovered(prototype.environmentId, current.telemetry.pose.positionM)`; extend the `drivingFrame` type with `ambience`). Update the `AudioOutput.drive` doc in `src/sensors/audio.ts`.
- [ ] **Step 4: Verify:** `npx vitest run src/audio src/sensors/audio.test.ts src/haptics`, `npm run typecheck`, then `npm run test:affected` (wait for it to finish). Commit `wire ambience into the driving sounds (#107)`.

### Task 5: Open the pull request

- [ ] **Step 1:** After the final review and fixes, push `sfx-ambience` and open a draft PR against `main` titled `Sound effects: weather, time of day and map ambience (#107)`, body starting `Closes #107 · Part of #91`, listing rulings, deferred items and that sound values are unauditioned starting points needing a listening pass, ending with the Claude Code attribution line. Leave merging to the user.
