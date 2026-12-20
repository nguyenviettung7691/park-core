# Sound effects for weather, time of day and map ambience — design

Task 3 of #91 (sub-issue #107). Builds on #105 (voice kit, driving bus) and #106 (actor voices).
Branch `sfx-ambience`, from `main` after both merged.

## Intent
The world should sound like the conditions the learner can see: rain that follows how hard it is
raining, thunder in a storm, wind, a different feel at daybreak, midday and night, and a signature
sound for each map. Always heard through a well-insulated cabin, so it stays a backdrop: it must
never mask the parking-sensor beep or the car's own sounds.

## Goals
- Weather (from `Conditions.weather`): rain hiss and patter with volume following `rainStrength`
  (light 0.35, heavy 0.7, storm 1) plus slow gust-like swells; wind that follows weather and map
  openness; thunder (distant rumble, sometimes a crack ahead of it) in a storm and, rarely and
  further away, in heavy rain.
- Time of day (from `Conditions.timeOfDay`): an air bed ("white-noise ambience") that is loudest
  in daytime, noon and afternoon, medium at daybreak and sunset, and quietest at night; a rooster
  at daybreak.
- Map ambience (from the session's `EnvironmentId`): park gets birdsong, two-way gets market
  bustle, alley gets dog barking, roadside gets rustling air only, garage and carpark get a low
  room tone.
- Sheltered: when the car is `isCovered`, rain, wind, thunder and outdoor map sounds fall to a
  small fraction so the garage and the carpark decks sound dry and enclosed.
- All of it uses the driving bus (volume, mute, duck under the beep) and is silenced on pause
  and fully released on dispose, like the engine and scrub.

## Non-goals / anti-goals
- Synthesis only, no sample files and no loader, but a seam (below) where a sample could replace
  a synthesised one-shot later. No new settings; ambience follows the existing driving volume.
- No weather or time changes within a session (conditions are fixed per session). No speed-
  dependent wind or spray, no night crickets, no spatial or Doppler effects, no haptics.
- Not realism at any cost: nothing here may be louder than the learner's own engine or hide the
  beep. Values are starting points that need a listening pass.

## Approaches
1. **Synthesis for everything (chosen by the user):** looped filtered noise for rain, wind, air
   and market murmur; scheduled synthesised one-shots for thunder, chirps, rooster and barks.
   Costs realism for rooster and dog; keeps the bundle empty and follows conditions smoothly.
2. **Hybrid, samples for rooster and dog:** more realistic one-shots but needs vetted licences,
   the asset-review gate and files in the bundle.
3. **All samples:** most realistic, most files and licensing, no smooth dynamic volume.

## Design
**Data flow.** `DrivingFrame` gains optional `ambience?: AmbienceFrame` (`environmentId`,
`conditions`, `covered: boolean`); `preview.ts` supplies it each flush from the prototype and
`isCovered(environmentId, telemetry.pose.positionM)`; `driving.ts` forwards it after the driver
one-shots and clears or releases it in `silenceContinuous()` and `dispose()`. Absent means no
ambience, so existing frame literals stay valid.

**Pure model, `src/audio/ambience-model.ts`.** No Web Audio. `ambienceTargets(frame, out)` fills a
reused struct of finite levels (rain, wind, air, market murmur, room tone, each already scaled by
shelter) and the per-kind one-shot rates. `nextThunderGapS`, `nextBirdGapS`, `nextBarkGapS` and
`nextRoosterGapS` take a `random: () => number` so schedules are deterministic in tests. Indicative
values: rain gain `RAIN_PEAK_GAIN` x `rainStrength`; wind by weather (clear 0.1, cloudy 0.2, fog
0.05, light rain 0.25, heavy 0.45, storm 1, scaled up in open maps, down in the alley, 0 covered);
air bed (night 0.25, sunset 0.5, daybreak 0.6, daytime/noon/afternoon 1); thunder gaps 10 to 30 s
in a storm, 45 to 90 s and quieter in heavy rain; rooster at daybreak every 40 to 90 s; barks in a
burst of 2 to 4 every 20 to 60 s (every 12 to 30 s at night, none in a storm); birds at daybreak
to sunset in the park only, thinned in rain and none in a storm; market bustle on two-way except
at night.

**Voices, `src/audio/voices/`.** New files for `rain`, `wind`, `air`, `thunder`, `birds`,
`market`, `dog` and `rooster`, built on `VoiceKit` like the existing voices. Looped noise voices
(rain, wind, air, market) are created lazily, once, when the first frame needs them; map and
conditions are fixed per session, so a session builds only what it uses. One-shot voices
schedule through the kit's burst or oscillator envelopes under the shared `MAX_ONE_SHOTS` cap.
`src/audio/ambience.ts` owns them: `createAmbienceSounds(kit): AmbienceSounds {update(frame, dtS),
silence(), dispose()}`, with a seeded `random` injectable for tests.

**Cabin.** Everything routes through one cabin low-pass (same idea as `NPC_CABIN_CUTOFF_HZ`) before
the driving bus; rain also gets a brighter patter band so heavy rain is readable. Shelter fades
levels with a time constant, not a jump, so entering the garage dips smoothly.

**Mix.** New peak constants in `mix.ts` (and `VOICE_PEAKS`) sized so the worst case (storm with
thunder at its peak plus wind and rain) times `DUCK_FACTOR` stays at or under `TONE_GAIN * 0.5`
for every simultaneous ambience voice, asserted in `models.test.ts` as before. Ambience stays well
under the engine at idle.

**Seam for samples.** One-shot voices (rooster, bark, bird, thunder) are produced through a small
`AmbienceOneShot` interface (`play(kit, peak, atS)`) selected in a registry in `ambience.ts`; the
synthesised implementations are the defaults. A sample player would implement the same interface
and replace the entry. No loader is written now.

**Safety.** Non-finite inputs never reach a gain or frequency (levels fall to 0). The first frame
only sets levels; one-shot timers start at a random offset, not an instant burst. Frames with
`dtS = 0` advance no timers. Session reset, pause (`silence`) and resume start clean.

## Testing
Pure model: values per weather, time and map, shelter scaling, non-finite and `dtS = 0` inputs,
schedule gaps with a fixed `random`. Voices on `RecordingContext`: rain level follows strength, a
covered frame lowers levels, lazy creation builds only needed voices, thunder fires on schedule,
dispose and `silence` leave nothing playing, nothing allocates per frame once built. Headroom
assertion in `models.test.ts`. Driving: `drive` forwards `ambience`, absent is harmless. Run
`npm run typecheck` and `npm run test:affected`.

## Open for the builder
Filter frequencies, chirp shapes, bark formants and exact gains are the builder's calls inside the
limits above; the user does a listening and tuning pass afterwards.
