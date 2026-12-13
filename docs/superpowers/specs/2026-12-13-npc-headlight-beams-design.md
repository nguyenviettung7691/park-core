# NPC Car Headlight Beams and Glare — Design

Closes #67 · Part of #44 (item 5, found after the #62 NPC work merged). Approved 2026-12-13.

## Intent

NPC car headlights today are two small glowing panels (`src/render/npc-car.ts`, `HeadlampsLit`):
nothing they shine on is lit. On night, dusk and bad-weather drives an oncoming car should look
real: it lights the road in front of it, its lamps glare when it faces you, and its light falls on
kerbs, walls, people and the learner's own car — the same behaviour as the learner's car
(`src/render/weather-scene.ts`, two `SpotLight`s, ~40 m reach).

## Goals

1. Every NPC car whose headlights are on carries a real beam that lights the world like the
   learner's car does: same colour, downward aim and reach, follows the car (corners, carpark
   ramps and floors), fades in fog.
2. Lamp glare: a soft halo on each lamp, brightest when the car faces the camera, fading towards
   side-on and gone from behind; hidden by walls/objects in front of it.
3. On/off rule unchanged: `npcHeadlightsOn` (night, sunset, daybreak, fog, any rain, storm, and
   always under cover).

## Non-goals / anti-goals

- No shadows from NPC beams (the learner's beams cast none either).
- No change to the learner's headlights, the NPC lamp panels, brake/indicator lamps, NPC
  behaviour or the on/off rule.
- No new GLBs.
- Anti-goal: a visible stutter when an NPC car appears, leaves or switches lights during a drive.
- Anti-goal: quietly degrading the effect to make CI pass. If software-GL CI or the benchmark
  can't keep up, stop and report numbers to the user.

## Approaches considered

- **A. Painted light pool** on the road (additive soft oval) — cheap, but lights only flat road,
  not kerbs, walls, people or the learner's car. Rejected: the user wants everything the
  learner's car does.
- **B. Real lights (picked).** Real `SpotLight` beams on NPC cars plus glare halos. Matches the
  learner's car; costs per-pixel lighting, managed by the calls below.
- **C. Projected decal pool** conforming to geometry — heavy, still lights nothing upright.
  Rejected.

## Decided calls

- **One combined beam per NPC car** (the learner's car has two). Centred between the lamps at
  lamp height, aimed like the learner's lamps (3° down, ~10 m aim point), same colour and reach;
  intensity and cone tuned so the pool matches two learner lamps from a few metres on. At most 2
  NPC cars per map → at most 2 extra lights.
- **No mid-drive shader rebuild.** Changing the number of visible lights recompiles shaders in
  three.js. Either keep the visible light count fixed for the drive or pre-compile every count
  that can occur at drive start, so no hitch appears when an NPC car enters, leaves or switches
  lights.
- **Hide, don't zero.** An unused beam is hidden (three skips invisible lights), never left
  visible at zero intensity (that still costs per pixel; see the #56 SwiftShader lesson).
- **Glare halos**: additive camera-facing sprites (one per lamp) on the NPC car, depth-tested,
  fog-aware, opacity/size scaled by how directly the lamp faces the camera; shown only with the
  headlights.
- **Performance gate before the PR:** measure frame time on the benchmark page (a night drive
  with NPC cars and a garage lesson, before vs after) and run the full `npm run test:browser`
  locally (CI only runs `@smoke`, on SwiftShader). Report the numbers in the PR. Stop and ask if
  the cost is large or CI smoke fails.

## Constraints

- NPC lights are always on under cover, so garage/carpark scenes carry them even at noon.
- Lit materials are swapped in at load (`src/render/lit-materials.ts`); NPC car materials must
  receive the beams like the environment does.
- Separate branch/PR from PR #66 (under review).

## Left to the builder

Exact intensity/angle/penumbra tuning, halo texture and size curve, where the beam objects live
(NPC car root vs actors scene), the fixed-count vs pre-compile mechanism, and benchmark wiring.
