# Sound effects for driver controls (voice library) — design

Task 1 of #91 (Improve Sound Effect Immersion; sub-issue to be linked under #91).

## Intent
Today's sound is a placeholder: one two-oscillator engine, a curb scrub, and noise-burst ticks,
thumps and impacts. #91 asks for the sound of an upper-mid-tier, well-insulated car: each sound
gets a character that fits its job (clear click, noticeable swish, subtle whirr, continuous
warning). Task 1 covers every control the driver touches. Tasks 2 (pedestrians, NPC cars) and
3 (weather, time of day, map ambience) are separate sub-issues and reuse what Task 1 builds.

## Goals
- Every driver action in the table below has its own recognisable voice, at the stated
  prominence.
- Ignition resembles a real start: starter crank, engine catch with a short rev flare, settle to
  idle. Ignition off gives a short shutdown shudder.
- The gas pedal sounds like a real engine under light load: firing-pulse texture and an intake
  bed that follows load, but stays very light.
- A small reusable voice library that Task 2 can reuse for NPC engines and footsteps.
- Everything stays on the existing driving bus: master/driving volume, mute and the 0.35 duck
  under the parking-sensor beep apply unchanged.

## Non-goals / anti-goals
- No recorded samples and no new files in `public/`; everything is synthesized (decided).
- No new settings; no per-effect toggles. No change to rumble, physics, or event detection.
- Not realism at any cost: nothing may mask the sensor beep (each voice stays at least 6 dB
  under `TONE_GAIN` once ducked, as today) or become tiring over a 10-minute session.
- Values are a starting point; they cannot be verified by ear in tests (as with the haptics).

## Approaches
1. **Grow `driving.ts` in place:** cheapest, but 277 lines become about 700 mixing engine, loops
   and one-shots, and Task 2 cannot reuse it.
2. **Voice library in `src/audio/voices/`, `driving.ts` as dispatcher (chosen):** each voice is a
   builder taking `(context, destination, params)`; parameters live as data in `mix.ts`. Follows
   the existing split (`engine-model.ts` is pure, `driving.ts` owns nodes) and Task 2 reuses it.
3. **Pre-render one-shots to `AudioBuffer` with `OfflineAudioContext`:** cheapest at runtime but
   async startup, cannot do live loops, and leaves two ways of making sound.

## Design
**Dispatcher.** `driving.ts` keeps `createDrivingSounds`, the bus, ducking and the engine/scrub
voices. It stops synthesizing one-shots itself: its `update()` maps each `DrivingEvent` to a
voice call. `burst()` and the shared noise buffer move to `voices/core.ts` (envelope helper,
noise buffer, one-shot end tracking for `tailS()`). The `VoicedEvent` filter is removed; events
that were rumble-only now also sound.

**Voices** (all prominences relative to the engine at idle; peaks in `mix.ts`):

| Action | Kind | Character |
|---|---|---|
| Handbrake (`parking-brake`) | one-shot, clear | ratchet: 4–6 fast descending clicks on pull, one dull release clunk |
| Wipers | loop while on, noticeable | rubber swish per sweep (band-passed noise, sweep ~1.4 s) with a soft turnaround thud; fades on off |
| Headlights | one-shot, noticeable | solid stalk click; pitch slightly lower on off |
| Gear lever (`gear`) | one-shot, noticeable | short low clunk plus a mechanical tick; P and R heavier than D |
| Indicator stalk (`stalk`) | one-shot, subtle | light detent click |
| Seatbelt | one-shot, clear | latch: metallic snap on buckle, softer release on unbuckle |
| Hazard | loop while on, continuous warning | relay tick-tock per blink, sharper than the indicator tick; follows the lamps |
| Steering | loop, subtle | power-steering whirr, gain follows wheel angular rate; silent when still or ignition off |
| Brake pedal | one-shot pair, very light | soft felt thud on press and a lighter one on release, scaled by pedal change rate |
| Gas pedal / engine | continuous, very light | existing engine gains a firing-pulse amplitude modulation, a sub partial and a filtered-noise intake bed that follows load |
| Ignition on | sequenced, important | starter crank (pulsed low sawtooth with a motor whine, ~0.8 s), catch flare to ~1,500 rpm, settle to idle |
| Ignition off | one-shot, clear | short shutdown shudder and a dull thunk, then the existing fade |

**Hazard reuse.** Hazard already produces one `tick` event per blink (both sides in the same
step count once). The hazard voice replaces that tick while the hazard is on (sharper tick-tock
pair), so it stays in step with the lamps without its own timer. It keeps working with ignition
off.

**Ignition and the engine model.** `engine-model.ts` gains a startup phase: when ignition goes
on, the engine level stays 0 for the crank, then the rpm flares and settles. Ignition off
behaves as today. The crank and flare are driven by that pure model, so they can be unit-tested
with no nodes; the crank voice is scheduled on the event.

**Budget.** Continuous voices (wipers, steering, intake) are created once with the bus and
only have their gains moved per frame (no allocation, as with the engine). One-shots are
capped (about 12 concurrent); extras of the same kind in one frame play once, strongest, as
thump and impact do today. `dispose()` and `silenceContinuous()` cover the new voices;
`tailS()` includes sequenced voices.

**Parts decided by the builder** (my calls, to adjust while tuning): the exact filter
frequencies, durations and peak gains; the number of ratchet clicks; the 1,500 rpm flare.

## Testing
- Pure parameter functions (`voices/*-model` style) are unit-tested like `engine-model`.
- Node graphs are checked with `src/test/fake-audio.ts`: each event creates the expected
  voice, gains stay under the duck headroom, loops start and stop with state, dispose leaves
  nothing connected.
- `npm run test:affected` before the PR. The result is an audition by ear, which only the user
  can do; the PR says so.
