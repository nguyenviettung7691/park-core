# Driving soundscape: engine, indicator, tyres and impacts (issue #26)

Part of #5 (learner immersion). Today the only audio is the parking-sensor beep in
`src/sensors/audio.ts`.

## Intent

Real drivers use their ears: engine load while creeping, the indicator relay tick, a tyre
scrubbing a curb, the thump of a wheel stop. Adding these makes the car feel like a car and
gives learners the same cues they will rely on in a real vehicle, without ever competing
with the parking-sensor beep, the one sound that is safety guidance.

## Goals

- **Engine:** idle and rev that follow throttle, speed and gear (including reverse). Quiet
  (silent) when stopped with the parking brake on or in P.
- **Indicator relay tick** exactly in phase with the dash/exterior lamps (`indicatorLit` in
  `src/render/asset-scene.ts`, 1.5 Hz).
- **Tyre/edge sounds:** continuous scrub while any tyre is `touching` a curb; a thump when a
  wheel meets or rolls over a curb or wheel stop (edge states from #11).
- **Impacts:** collision sound scaled by impact strength, audible even though the contact
  stops the drive.
- **Mixing:** the existing volume and mute remain the master; a new **driving sounds**
  control sits under it. The sensor beep always stays clearly audible over everything else.

## Non-goals

- Spatial/3D audio for other actors (could follow the reactive-world work later).
- Music or voice coaching.
- A physically accurate engine/RPM model; the rev curve exists for sound only.

## Anti-goals

- Fatiguing loops (engine drone) that make learners mute everything, sensors included.
  This is why driving sounds get their own control (developer decision) and the engine is
  quiet and low at idle.
- Masking the sensor beep.
- Audio glitches or frame-time cost that threatens the 1440p/60 Hz target.
- Audio affecting the simulation in any way.

## Constraints

- Sounds synthesised in code with Web Audio (oscillators, generated noise buffers, filters,
  gains). No recorded sample files and no new runtime dependencies.
- Driven only by telemetry and fixed-step state that already exists (`PhysicsSnapshot`,
  sensor snapshots, contact events). Audio is a pure consumer.
- Starts only through the existing unlock flow (`unlockAudio()` on a user gesture); nothing
  is created before unlock, as today.
- Existing beep behaviour (bands, intervals, most-severe selection, `TONE_GAIN`) is
  unchanged.
- No asset/GLB changes, so the asset pipeline review gates do not apply.

## Approaches considered

- **A. Grow `createAudio` into one object.** Fewest files and minimal `preview.ts` change,
  but sensor and car sounds would share one file and state, beep tests would have to reason
  about engine state, and it would be easy to disturb beep behaviour.
- **B. A small mixer plus separate sound voices (chosen).** One shared `AudioContext` with
  a master bus (existing volume/mute) feeding a sensor bus and a driving bus. Each car sound
  is a pure "state to targets" function plus a thin Web Audio layer. Clearest guarantee that
  the beep is never masked, testable without Web Audio, no dependencies. Costs more files
  and moving the beep code (behaviour identical).
- **C. AudioWorklet DSP engine.** Richest engine tone, but needs a separately loaded
  processor module, is hard to test, and is a frame-budget risk; overkill for a sound that
  mostly sits at idle/creep.

The developer picked **B**.

## Design

### Module layout (new `src/audio/` folder)

- `src/audio/soundscape.ts`: `createSoundscape(onError)` owns the single `AudioContext`,
  the unlock/suspend/dispose lifecycle (moved from `createAudio`) and the bus graph. It
  exposes the `AudioOutput`-style interface used by `preview.ts` (see Integration).
- `src/audio/sensor-voice.ts` (or keep in `src/sensors/audio.ts`): the current beep logic,
  moved without behaviour change and connected to the sensor bus instead of the
  destination. `src/sensors/audio.ts` may remain as a thin re-export so its existing tests
  keep their meaning; builder's call.
- `src/audio/engine.ts`, `indicator.ts`, `tyres.ts`, `impact.ts`: each exports
  - a **pure model**: `(state, dtS) -> targets` (frequencies, gains, filter cutoffs,
    one-shot triggers), unit-tested with plain numbers; and
  - a **voice**: builds its nodes on a given `AudioContext` and bus, and applies targets
    with `setTargetAtTime`/`linearRampToValueAtTime` (no per-frame node creation for the
    continuous voices).

### Bus graph and mixing

```
sensor voice  ->  sensorBus (1.0) ----------------\
engine/tyres/indicator/impact -> drivingBus ------> masterGain -> destination
                    (drivingVolume x duck)
masterGain = muted ? 0 : volume
```

- *Implementation note:* the master is applied per bus rather than as a shared node. The
  beep gain stays `volume x TONE_GAIN` exactly as before, and the driving bus gain is
  `(muted ? 0 : volume x drivingVolume) x duck`. The output is equivalent to the diagram,
  and the beep path and its tests are untouched.
- `masterGain` replaces today's direct `volume * TONE_GAIN` multiplication; the beep voice
  keeps its own `TONE_GAIN` envelope, so the beep's absolute level is unchanged.
- `drivingBus` gain = `drivingVolume x duck`. **Ducking:** while the sensor voice is
  requesting tone or a warning band is active (green and above), `duck` ramps to about 0.35
  within ~5 ms (a short linear ramp, so a one-shot starting in the same frame is already
  lowered) and recovers over ~300 ms after it clears. Level targets are the
  builder's to tune, but the margin rule is fixed and unit-tested: **with ducking applied
  and `drivingVolume = 1`, every driving sound, one-shots (impact, thump, tick) included,
  peaks at least 6 dB below the beep's peak.** Because the beep only sounds while the duck
  is active, this is the condition that matters for masking; without a warning, impacts
  may be up to about the beep's level. *(Builder-check call: measured ducked, one-shots
  included.)*
- Master mute silences everything (as the setting already implies). `drivingVolume = 0`
  silences only driving sounds.

### New setting: driving sounds volume

- `SettingsSaveV1.drivingVolume?: number` in `src/runtime-types.ts`, range 0 to 1, step
  0.05, default **0.6**. Optional field: `validateSettings` in
  `src/storage/persistence.ts` accepts saves without it (treated as the default) and
  rejects out-of-range values in the same way as `volume`. No version bump.
- UI in `src/ui/view-settings.ts` audio tab: a new range `driving-volume` below the existing
  `volume`/`mute-audio` controls, label `vi.drivingSoundsVolume` = "Âm thanh lái xe" in
  `src/messages.ts`.
- The existing labels "Âm lượng cảnh báo" / "Tắt âm thanh cảnh báo" now govern all
  sound. Renaming them (for example to "Âm lượng" / "Tắt âm thanh") is the builder's call;
  if renamed, update the UI tests.
- `preview.updateSettings` forwards `drivingVolume` alongside `volume`/`muted`.

### Engine

Pure model input: `throttle`, `|signedSpeedMps|`, `gear`, `parkingBrake`, `totalSpeedMps`,
vehicle profile (`maxDriveForceN`, creep speeds) and `dtS`. Output: `rpm`-like value,
`load` (0-1), `gain`.

- Rev curve (sound only): idle about 800 rpm-equivalent; target rises with throttle (load)
  and with speed through an assumed single gear (D) or reverse (R, slightly whinier/higher
  per speed). N/P: throttle revs freely with faster rise and fall. A first-order smoothing
  (rise ~0.25 s, fall ~0.5 s) avoids jumps. It is never read by physics.
- **Silent** when `totalSpeedMps < ~0.05` and (`gear === 'P'` or `parkingBrake`) and
  throttle is near zero: gain ramps to 0 over ~0.4 s. Otherwise idle is present but quiet.
- Timbre: two detuned oscillators (sawtooth/triangle) at the firing frequency through a
  low-pass filter whose cutoff opens with load, plus a little low-passed noise for
  texture. Idle level low and cutoff low to avoid a fatiguing drone; level and brightness
  rise with load. Exact waveforms and constants are the builder's call within these rules.

### Indicator relay tick

- Fires a short (~15 ms) filtered-noise/click transient on each **edge** of
  `indicatorLit(telemetry, side)` for the active side: a "tick" on the lamp turning on and
  a softer "tock" on turning off, like a real relay.
- Uses the same function as the lamps, evaluated on each fixed-step snapshot, so it is in
  phase by construction. Edges are detected between consecutive fixed steps, so a
  catch-up frame with several steps still yields each edge once. The voice reuses one
  pre-generated noise buffer.

### Tyres and edges

Input: `previous.wheelEdges` and `current.wheelEdges` per fixed step, plus
`|signedSpeedMps|`.

- **Scrub:** continuous band-passed noise while any wheel is `touching` a curb and the car
  is moving (> ~0.05 m/s); gain scales with speed (clamped) and with the number of touching
  wheels (capped). Ramps in and out over ~50 ms. Wheel stops do not scrub.
- **Thump:** one-shot low sine/noise burst (~120 ms, pitch around 60-90 Hz) on **any** change
  of a wheel's edge state (mounting, climbing, dropping over, reversing back down, backing
  off, or skipping a state in one step), while the car moves faster than ~0.05 m/s.
  Rising transitions (towards `over`) and drops (`over` to a lower state) are full
  strength; `touching -> none` is softer. Strength also scales with speed at that step.
  Debounce per wheel (~80 ms) so a contact chattering between states does not
  machine-gun. *(Builder-check call: "any change" instead of an explicit transition list,
  so a reverse roll-off or a fast mount is never silent; the debounce and speed gate keep
  it from fatiguing.)*
- Both curbs and wheel stops thump; only curbs scrub.

### Impacts

- Sources: `rig.onContact` (static obstacles, sandbox and lesson) and actor contacts
  (`actorStep.contactId`, lessons only, as today).
- Strength: the learner's `totalSpeedMps` from the step before the contact (the pre-impact
  closing speed; actor velocity ignored, the builder's call), mapped to 0-1 over roughly
  0.1-3 m/s. Strength controls both level and brightness (low-pass cutoff) of a noise burst
  plus a low thud; duration ~0.3-0.5 s.
- One impact per contact event; additional contacts within ~200 ms are ignored.
- **Audible after the stop:** a contact pauses the sandbox (`pause('contact')`) or ends the
  lesson attempt (`completeAttempt`), and both call `audio.suspend()`. A lesson can also end
  on the same fixed step a wheel climbs a curb or mounts a wheel stop (`firstFailure` in
  `src/lessons/failure.ts`), and that thump is the cue the learner most needs. Suspension
  therefore becomes two-phase for **any** pending one-shot (impact or thump), not only
  impacts: the continuous voices (engine, scrub) and the beep go silent immediately, the
  one-shots from the final step are triggered, and the context is suspended only after the
  longest of those tails has finished (plus a small margin, at most ~0.6 s). With no pending
  one-shot, suspend still waits ~40 ms (plus margin) so the engine/scrub fade finishes
  without a click. A later `unlock()`/resume or `dispose()` during
  that window cancels the delayed suspend cleanly; `dispose()` still closes immediately.
  *(Builder-check call.)*

### Integration in `src/render/preview.ts`

- Replace `createAudio` with `createSoundscape`; keep the current settings wiring
  (`setVolume`, `setMuted`) and add `setDrivingVolume`.
- Inside the fixed-step callback, collect per-step driving events cheaply (edge
  transitions, indicator edges, impact) into a small reused buffer, plus the latest
  snapshot. After `clock.advance`, call one `soundscape.update(...)` with the latest
  sensors (as today), the latest telemetry and those step events. Continuous voices use only
  the latest state; one-shots replay each queued event once.
- On every path that ends the drive (contact pause, `completeAttempt` for failure or
  success, user/focus pause), first flush that step's queued events and latest state to the
  soundscape, then call `suspend()`, so the final step's impact or thump is triggered and
  the delayed suspend can let it ring out. The impact is reported with the pre-contact
  speed.
- No allocation per frame in the hot path beyond what exists (reuse arrays); node graphs
  are built once at unlock.

### Performance

- Continuous voices: a handful of oscillators, filters and looped noise sources built once.
  One-shots create one buffer source and one gain each (short-lived) and are rate-limited
  by the debounce rules above. Parameter changes use AudioParam automation, never per-sample
  JavaScript.
- Audio work on the main thread is limited to the per-frame update (a few scalar
  calculations and AudioParam calls). No AudioWorklet.

## Testing

- Pure models: engine (idle, rev with throttle, reverse, silence with P/parking brake,
  smoothing), indicator edges in phase with `indicatorLit` (including multi-step catch-up),
  tyre scrub and thump rules (debounce, state transitions, wheel stop has no scrub), impact
  strength mapping and debounce, ducking and level-margin rule.
- Soundscape with a fake `AudioContext` (extend the existing fakes with
  `createBiquadFilter`, `createBuffer`, `createBufferSource` and AudioParam ramp methods):
  nothing created before unlock; master mute silences all buses; `drivingVolume = 0`
  silences driving but not the beep; delayed suspend after an impact and its cancellation;
  dispose.
- Existing beep tests in `src/sensors/audio.test.ts` and the audio cases in
  `src/render/preview.test.ts` keep passing (fakes updated as needed, assertions unchanged).
- Persistence: `drivingVolume` round-trip, missing field defaults to 0.6, out-of-range
  rejected. UI: the new slider renders and emits `drivingVolume`.
- `npm run typecheck`, `npm test`, `npm run build`; the Playwright browser suite where the
  container supports it.
- How it sounds cannot be verified by automated tests. Listening review by the developer is
  required; report automated success separately from that.

## Left to the builder

- Exact waveforms, filter constants, level targets and envelope times within the rules above.
- Whether the beep code physically moves to `src/audio/` or stays in `src/sensors/audio.ts`
  connected to the sensor bus.
- Whether to rename the existing volume/mute labels.
- Internal shape of the per-step event buffer.
