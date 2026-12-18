# Sound effects for pedestrians and NPC cars — design

Task 2 of #91 (sub-issue #106). Builds on Task 1 (#105, PR #108): the voice kit in
`src/audio/voices/` and the driving bus. Branch `sfx-actors`, stacked on #108's branch.

## Intent
The world should sound alive around a quiet, well-insulated car: NPC cars with a noticeable
engine and a subtle wheel-roll sound, pedestrians with very subtle footsteps. Sounds should tell
the learner where something is and that it is passing, without ever masking the
parking-sensor beep.

## Goals
- Each of the nearest 3 visible NPC cars has a live engine voice (pitch from its speed, gain from
  distance, stereo pan from where it is relative to the learner's heading) plus a subtle
  wheel-roll noise that follows its speed.
- Pedestrians within range make a very quiet footstep on each step they take.
- Everything is heard through the learner's cabin: a gentle muffling low-pass on all actor sounds,
  consistent with "upper-mid-tier sound-proof car".
- All of it goes through the existing driving bus (volume, mute, duck under the beep) and is
  silenced on pause like the engine and scrub.

## Non-goals / anti-goals
- Synthesis only; no samples. No new settings. No Doppler, reflections, horns, voices or
  indicator ticks for NPCs. No per-surface footsteps. No change to actor simulation, rumble or
  physics.
- Not realism at any cost: cars never become louder than the learner's own engine at the same
  distance, and the beep stays audible over any number of actors.
- Values are starting points; they cannot be verified by ear in tests.

## Approaches
1. **One voice per nearby actor (chosen):** a small pool of car voices for the nearest 3, footsteps
   as one-shots, all fed by `ActorPose` each frame. Gives direction and pass-bys; costs a pool
   and a pan node per active car.
2. **One summed bed per kind:** cheapest, but no direction or sense of passing.
3. **Full 3D `PannerNode` with an HRTF listener:** most realistic, but per-frame listener updates,
   a heavier test double and more cost on weak devices.

## Design
**Data flow.** `DrivingFrame` (`src/audio/driving.ts`) gains `readonly actors: readonly ActorPose[]`
(`ActorPose` from `src/world/actors.ts`); `preview.ts` sets `drivingFrame.actors = currentPoses`
in `flushDrivingFeedback`. The listener is the learner's `snapshot.telemetry.pose` and
`headingRad`. `driving.ts` stays the dispatcher and forwards to `createActorSounds`.

**Pure model** (`src/audio/actor-model.ts`, unit-tested without nodes, allocation-free where it
runs per frame):
- `actorGain(distanceM, kind)`: 1 at 1.5 m or closer, smooth fall-off, 0 beyond range (cars 25 m,
  pedestrians 8 m).
- `actorPan(listener, actorPositionM)`: -1 (left) to 1 (right), 0 straight ahead or behind.
- `selectNearestCars(poses, listener, max)`: visible cars in range, nearest first, at most `max`.
- `actorSpeedMps(previous, current, dtS)`: from consecutive poses; 0 for `dtS <= 0`, non-finite
  input, or a jump above 5 m in one step (reset or teleport).
- `stepsDue(previousStrideM, strideM, stepLengthM = 0.7)`: how many step boundaries were crossed,
  0 when the stride goes backwards or jumps more than 2 m (reset), at most 2 per frame.
- `npcEngineTargets(speedMps, braking, out)`: frequency from speed, cutoff and gain from speed
  (idle level when stopped), slightly lower when braking.

**Voices** (`src/audio/actors.ts`, built on the kit):
- Car voice (pooled, created once): sawtooth plus triangle oscillators through a low-pass and
  the cabin low-pass into a gain and a `StereoPannerNode` (skipped if the browser lacks it) to
  the bus, plus a looping noise through a band-pass for wheel roll. Voices are assigned by actor
  id; a voice whose actor drops out is faded out before it is reassigned, so there is no click.
- Footstep: `kit.burst` low-passed (about 400 Hz) with a short sine body, peak scaled by
  `actorGain`; unpanned (mono) as my call, because they are very subtle.
- Peaks in `mix.ts`: `NPC_ENGINE_PEAK_GAIN`, `NPC_WHEEL_PEAK_GAIN`, `FOOTSTEP_PEAK_GAIN`, all in
  `VOICE_PEAKS`. The worst case of 3 engines plus 3 wheel voices at full gain, times
  `DUCK_FACTOR`, is asserted at or under `TONE_GAIN * 0.5`. The sum with the learner's own worst
  case is deliberately not asserted (actors are distance-gated); to revisit in the listening pass.

**Lifecycle.** `silenceContinuous()` silences car voices and resets the previous-pose memory;
`dispose()` stops and disconnects every node; `update()` allocates nothing per frame (poses are
read in place, the pool and scratch objects are created once).

**Builder's calls** (to tune): ranges, fall-off curve, pitch mapping, the 0.7 m step length,
cabin cutoff.

## Testing
- Pure model tests for each function above, including non-finite input.
- Node-graph tests with an extended `src/test/fake-audio.ts` (stereo panner): the pool has the
  expected nodes, a 4th car is silent, a hidden actor is silent, an id swap fades before
  reassigning, steps play on stride crossings only, reset (stride goes backwards) plays nothing,
  `silenceContinuous` and `dispose` leave nothing running.
- `npm run test:affected` before the PR; the listening pass is the user's.
