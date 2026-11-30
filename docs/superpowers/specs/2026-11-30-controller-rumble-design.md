# Controller rumble for curbs, stops, collisions and operations (issue #27)

Part of #5 (learner immersion). Gamepad and sim-wheel input exists (#7), but nothing is
sent back to the device. The driving soundscape (#26) already derives per-step driving
events from the edge-contact states and collision signals of #11.

## Intent

Learners should feel contact through their hands, the way they do in a real car: a light
buzz while a tyre rubs a curb, a short bump when a wheel meets or rolls over a wheel stop or
curb, a harder hit when climbing a curb, a collision scaled by impact. Small taps confirm
operations (gear shift, handbrake, turn-signal stalk). This is a cue, not a simulation: it
must never change what the simulation does.

## Goals

- Rumble through the Gamepad API `vibrationActuator.playEffect('dual-rumble', ...)` on the
  **selected, calibrated** controller only, for:
  - **Scrub:** light, continuous while any tyre is `touching` a **curb** and the car moves.
  - **Bump:** short, when a wheel's edge state changes on a curb or wheel stop (meeting,
    rolling over, dropping off, backing off).
  - **Climb:** stronger, when a wheel enters `climbing` on a curb.
  - **Impact:** scaled by impact strength (static obstacles and actor contacts).
  - **Operations (lighter):** gear change (including gated-shifter moves that change the
    gear), parking brake toggled on or off, and turn-signal **stalk** on/off/side change.
    The turn signal is felt **only when the stalk is flicked**, never on each relay blink
    (developer decision).
- Settings: an off switch and an intensity slider, persisted with the other settings.
- Graceful no-op on devices without an actuator (or browsers without the method); never
  throws, never faults the drive.

## Non-goals

- True steering-wheel force feedback (self-centring torque, resistance), native drivers or
  WebHID for specific wheel brands.
- Haptics for keyboard/mouse or mobile.
- Rumble for parking-sensor bands, engine vibration or road texture.
- `trigger-rumble` (impulse triggers).

## Anti-goals

- Rumble that never stops: a stuck effect after pause, blur, tab hide, contact stop, lesson
  end, source change or dispose.
- Effects re-sent every frame, saturating the device or the browser's effect queue.
- Any change to simulation results: rumble is a pure consumer, like the audio.
- Rumble errors surfacing as runtime faults or interrupting a drive.

## Constraints

- Chromium-only project: target Chromium's `vibrationActuator` behaviour. A new
  `playEffect` call **preempts** the running one (its promise resolves `'preempted'`), and
  every effect has a fixed duration (Chromium caps it at 5 s). `reset()` stops the current
  effect. `playEffect` returns a promise that may reject; calls must be fire-and-forget with
  the rejection swallowed.
- Many sim wheels expose no `vibrationActuator` in Chromium; those get nothing. The UI says
  so honestly.
- No new runtime dependencies. No asset/GLB changes, so the asset pipeline review gates do
  not apply.
- Reuse the soundscape's per-step event stream and flush points in `src/render/preview.ts`.
- Rumble does not depend on the audio unlock, master volume or mute.

## Approaches considered

- **A. A separate rumble module listening to the same per-step stream as the audio
  (chosen).** Pure model plus thin actuator layer; `collectStepEvents` gains the extra
  details rumble needs (audio ignores them). Clean separation, testable with plain numbers
  and the fake gamepad. Costs one new module and a few event fields.
- **B. Fold rumble into the soundscape as one "feedback" output.** Fewer wiring changes, but
  rumble would inherit the audio unlock gesture and risk being tied to mute. Rejected.
- **C. Put rumble inside the input controller**, which already holds the gamepad. Gets pad
  lookup for free, but pushes driving events into an input module and mixes input with
  output in an already busy file. A can reuse the same pad lookup. Rejected.

The developer picked **A**.

## Design

### Event stream changes (`src/audio/driving-events.ts`)

`DrivingEvent` gains rumble-relevant detail without changing audio behaviour:

- `thump` gets `edge: 'curb' | 'wheel-stop'` and `to: TyreEdgeState` (the state the wheel
  moved into). Edge kind is taken from the current contact, falling back to the previous
  one when the wheel left the edge (`kind` is null at `none`). Audio keeps using `strength`
  only; its values are unchanged.
- New operation events, emitted by `collectStepEvents` by comparing consecutive snapshots:
  - `{ kind: 'gear' }` when `telemetry.gear` changes. *Builder-check call:* one tap per
    gear change, so a gated P to D sweep through R and N gives three light taps,
  - `{ kind: 'parking-brake'; on: boolean }` when `telemetry.parkingBrake` changes,
  - `{ kind: 'stalk' }` when `telemetry.indicator` changes (stalk flick; distinct from the
    relay `tick`).
  The soundscape ignores these kinds (its switch/if on `kind` must keep compiling and must
  not play anything for them). These are not gated on speed.
- Debounce for thumps stays shared (one per wheel per 80 ms) so rumble and audio agree.

Builder may instead add a separate small collector for operations; the requirement is one
pass per fixed step and no per-frame allocation.

### Module layout (new `src/haptics/`)

- `src/haptics/rumble-model.ts` (pure, no DOM):
  - `createRumbleState()`, and
  - `rumbleFrame(state, frame, nowMs, intensity) -> RumbleCommand | null` where `frame` is
    the same `{ snapshot, events }` the soundscape receives and the command is
    `{ strong, weak, durationMs }` (magnitudes 0-1, already multiplied by intensity) or
    `null` for "send nothing this frame".
- `src/haptics/rumble.ts` (thin actuator layer):
  - `createRumble(getPad: () => Gamepad | null)` exposing `drive(frame)`, `stop()`,
    `setSettings({ enabled, intensity })`, `dispose()`.
  - `getPad` is supplied by `preview.ts` and returns the selected gamepad only when the input
    source is `gamepad`, the pad is connected and its `id` matches the calibration
    `deviceId` (same rules as `readGamepad` in `src/input/controller.ts`); otherwise `null`.
    The builder may expose a small helper from the input controller for this instead of
    duplicating the checks.
  - Every actuator call is wrapped: missing actuator, missing method, synchronous throw or
    rejected promise all become a silent no-op.

### Effect rules (model)

Levels are starting points the builder may tune; the structure is fixed.

| Effect  | strong | weak | duration | Notes |
|---------|--------|------|----------|-------|
| Scrub   | 0      | 0.15-0.35 by speed, + per extra touching wheel (capped) | 120 ms pieces | only curbs, only while moving > 0.05 m/s |
| Bump    | 0.35-0.6 by thump strength | 0.3 | 90 ms | curb or wheel stop; `touching -> none` at half |
| Climb   | 0.8    | 0.5  | 160 ms | wheel enters `climbing` on a curb |
| Impact  | 0.4-1 by impact strength | 0.3-0.8 | 200-400 ms by strength | |
| Gear    | 0      | 0.25 | 50 ms  | |
| Parking brake | 0.2 | 0.2 | 70 ms | on and off |
| Stalk   | 0      | 0.15 | 35 ms  | on, off, side change |

- **Priority and blending:** per frame, take the strongest pending one-shot (by
  `max(strong, weak)`; impact > climb > bump > operations on ties). While a one-shot is
  running (until its end time), scrub pieces are not sent; one-shots never get cut by scrub.
  A new one-shot preempts a running one only if it is at least as strong; otherwise it is
  dropped. When a one-shot ends and scrub is still active, scrub resumes. The builder may
  blend scrub into the one-shot's `weak` (max) rather than suppress it.
- **Rate limit:** at most one `playEffect` per ~80 ms for continuous scrub. Each scrub
  piece lasts 120 ms, so it overlaps the next refresh and feels continuous, and stops by
  itself within 120 ms if refreshes stop. A scrub refresh is skipped when the magnitude has
  not changed by more than ~0.05 and the previous piece still has > 40 ms to run. One-shots
  are sent immediately but are already rate-limited by event debounce (thump 80 ms per
  wheel, impact 200 ms).
- **Ending scrub:** when scrub stops being active and no one-shot runs, send `reset()` once
  (not every frame).
- **Intensity:** final magnitudes are `clamp01(level x intensity)`. `enabled = false` or
  `intensity = 0` means: no `playEffect`, and `reset()` once on the transition.
- No effect may have a duration above 500 ms, so a missed stop can never leave the device
  rumbling for long.

### Stop paths (no stuck rumble)

`preview.ts` calls `rumble.stop()` wherever the drive ends or the device may change:
`pause()` (user, focus, blur, visibility, controller issue, contact), `completeAttempt()`
(success and failure), `fault()`, `selectSource()`, calibration change, and dispose.

- `stop()` cancels scrub and pending state and calls `reset()`. Exception: if the final
  flushed frame queued a one-shot (impact, climb or bump on the step that ended the drive),
  `stop()` lets that one effect play out (it has a bounded duration, at most 500 ms) and
  does not reset immediately; any later `drive()`, `stop()` or `dispose()` handles the rest.
  This mirrors the soundscape's "final thump still audible" rule, so the learner feels the
  curb climb that failed the lesson.
- On resume, the model state is cleared so no stale scrub restarts.
- *Builder-check call:* the actuator layer remembers the last pad it sent an effect to and
  `stop()` resets **that** pad, so a source or calibration change (after which `getPad()`
  returns null) still stops the old device. `preview.ts` calls `stop()` before applying
  the change.
- *Builder-check call:* the model's timing (refresh interval, one-shot end times) runs on
  wall-clock milliseconds, because the device plays effects in real time; event detection
  stays on fixed simulation steps.

### Integration in `src/render/preview.ts`

- Build `rumble` next to `audio` and pass the same `drivingFrame` in `flushDrivingAudio()`
  (rename to something like `flushDrivingFeedback()`), after the soundscape call. The frame
  object and event buffer stay reused; no new per-frame allocation.
- Rumble does not wait for `unlockAudio()`.
- `updateSettings` forwards `rumbleEnabled` and `rumbleIntensity`.

### Settings

- `SettingsSaveV1.rumbleEnabled?: boolean` (default `true`) and
  `SettingsSaveV1.rumbleIntensity?: number` (0-1, step 0.05, default **0.7**) in
  `src/runtime-types.ts`. Optional fields: `validateSettings` in
  `src/storage/persistence.ts` accepts saves without them (defaults) and rejects
  out-of-range or wrong-type values the same way as `drivingVolume`. No version bump.
- UI in the existing settings audio tab (`src/ui/view-settings.ts`), below the driving
  sounds slider: checkbox `rumble-enabled` and range `rumble-intensity`, with Vietnamese
  labels in `src/messages.ts` (builder's call on wording, e.g. "Rung tay cầm" /
  "Cường độ rung"). The intensity slider is disabled while rumble is off.
- An honest note under the controls, e.g. "Chỉ rung, không phải phản hồi lực vô lăng. Một
  số vô lăng không hỗ trợ rung." (rumble only, not wheel force feedback; some wheels do not
  support rumble). Builder's call on exact wording and on whether the tab title changes.

### Documentation

- README controller section (and the sim-wheel doc that currently lists "no vibration" as a
  non-goal) updated: rumble supported where the browser exposes `vibrationActuator`; no
  steering force feedback; wheels without rumble get nothing.

## Testing

- Event stream: new `thump` fields (`edge`, `to`) for each transition, including the leave
  case where `kind` falls back to the previous contact; `gear`, `parking-brake` and `stalk`
  events on change only; relay ticks unchanged; existing soundscape tests unchanged.
- Rumble model (plain numbers): scrub only on curbs while moving, refresh at most every
  ~80 ms, no refresh when unchanged, `reset` once when it ends; bump vs climb vs impact
  strengths; impact scaling; operations taps; priority/preemption rules; intensity scaling
  and off; no duration over 500 ms; no command every frame during a long rub (count calls
  over, say, 2 s of simulated frames).
- Actuator layer with `src/test/gamepad.ts` (spy on `playEffect`/`reset`): sends to the
  selected calibrated pad only; no pad, no actuator, missing `playEffect`, synchronous
  throw and rejected promise are all silent no-ops; replaced device (id mismatch) gets
  nothing.
- Preview: `stop()` called on every stop path listed above; final-step one-shot plays then
  no further effects; no rumble with keyboard source; simulation snapshots identical with
  rumble enabled vs disabled for the same input sequence.
- Persistence round-trip, defaults when absent, invalid values rejected. UI: controls render,
  emit settings, slider disabled while off.
- `npm run typecheck`, `npm test`, `npm run build`; the Playwright browser suite where the
  container supports it.
- How it feels cannot be verified by automated tests. A hands-on review with a real
  rumble-capable controller is required; report automated success separately.

## Left to the builder

- Exact magnitudes, durations and refresh thresholds within the rules above.
- Whether operation events live in `collectStepEvents` or a separate collector.
- Whether the pad lookup is a helper on the input controller or a function in `preview.ts`.
- Exact UI wording and placement within the audio tab.
- Whether scrub is suppressed or blended under a running one-shot.
