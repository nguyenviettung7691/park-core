# Alley, Two-Way Street and Park Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the alley, the two-way street and the park traffic that comes from and goes to hidden places, closed edges, richer detail and layered sounds, keeping lessons 3, 5 and 8 equally hard.

**Architecture:** Shared traffic code first learns three small rules: cars that wait but reverse out when nose to nose with the learner, stretches where a car yields to the learner only, and a sight-line test helper. Each map's `MapLayout` then grows hidden stretches beyond unseen boundaries, and its schedule moves onto them. Art and sounds follow on those plans.

**Tech Stack:** TypeScript 7, Three.js 0.187, cannon-es 0.20, Vitest, Playwright, the Node GLB generator in `tools/`.

**Spec:** `docs/superpowers/specs/2026-12-24-four-maps-design.md` (this plan is its first pull request; the car park is `2026-12-24-carpark-ramps.md`)

## Global Constraints

- Environment ids `alley`, `two-way`, `park`, and their names, stay. New ids inside a map start `alley-`, `two-way-`, `park-`.
- Definitions of lessons 3, 5 and 8 do not change. Nothing new stands inside their `drivingBounds` or on their actors' paths, and their sensor readings do not change.
- At most 30,000 environment triangles, 5,000,000 bytes per vehicle and map pair, 100 main-pass draw calls in free drive, 140 in lessons. Never raise a gate.
- Street, basement and car park keep their traffic, colliders, look, sounds and GLB bytes. Lesson actors keep `turnBackDetour` as it behaves today.
- Nothing hangs below 2.2 m on a driving line or walkway. No new light sources. Sounds are synthesised, have no words, and none resembles the 880 Hz sensor beep.
- At most five moving actors visible at once.
- No GLB is written to `public/assets` before the user approves its hash and captures (Task 7).
- Each new or changed traffic test file finishes in 20 s or less on this machine; long runs are shared by several checks.
- Yaw 0 faces -Z, right is +X.
- Work on `claude/four-maps-design`. Merge `main` in once #130 lands; never rebase or force-push. Do not push without asking.
- Do not run bare `npm run test:browser`. Playwright's Chromium is not installed here: use `channel: 'chrome'` through a config kept outside the repository.

## Review Focus

1. **The learner meets a car nose to nose in the alley and stays put.** The car reverses out the way it came, facing the same way, and is not seen to vanish. (Tasks 1, 3)
2. **The learner parks in a gap of the two-way street's parked row for minutes.** Cars pass; the car heading -X does not wait for a learner who is out of its way. (Task 4)
3. **The learner sits at the start of the park or the two-way street.** The car behind stays out of sight, the other direction flows, and no car appears when the learner sets off. (Tasks 4, 5)
4. **The learner drives over the grass or the school yard to an edge.** The drive ends with `Hết khu vực lái`, or a solid stops the car; there is no way round. (Tasks 4, 5)
5. **An old history entry names `alley-end-a` or `alley-gate-c`.** It still shows a label. (Task 3)

## File Structure

| File | Responsibility |
|---|---|
| `src/world/actors.ts`, `src/contracts.ts`, `src/world/actor-schedules.ts` | The two new traffic rules; the three maps' schedules |
| `src/world/maps/sight-lines.ts` (new, test helper) | Can a car's box be seen from where a learner can be |
| `src/world/maps/{alley,twoWay,park}.ts` | Plans, hidden stretches, boundaries |
| `src/world/maps/{alley,twoWay,park}-traffic.test.ts` (new) | Traffic checks per map |
| `tools/asset-designs/{alley,twoWay,park}.mjs` | Art |
| `src/audio/voices/neighbourhood.ts` (new) | Kitchen, television, school bell, children |
| `src/audio/voices/insects.ts` (new) | Cicadas, crickets, frogs |

---

### Task 1: Waiting cars that reverse out, and yielding to the learner alone

**Files:**
- Modify: `src/contracts.ts`, `src/world/actors.ts`, `src/world/actor-schedules.ts` (`waitDetour`, `car` options)
- Test: `src/world/actors.test.ts`

**Interfaces (produces):**

```ts
// ActorDetour's 'wait' becomes
| { readonly kind: 'wait'; readonly headOn?: 'reverse' }
// ActorDefinition.furtherGiveWays entries gain
readonly learnerOnly?: true;   // other cars are ignored; the learner counts as with giveWayToLearner
// ActorPose gains
readonly reversing: boolean;
// actor-schedules.ts
export const waitOrReverseDetour: ActorDetour; // { kind: 'wait', headOn: 'reverse' }
```

**Rules:**
- *Nose to nose:* the learner holds the car (`learnerAhead`), and the learner's heading is within 45° of opposite to the car's. After `BLOCKED_WAIT_S` of that with the learner below `MOVING_SPEED_MPS`, or `HELD_BY_LEARNER_MAX_S` whatever the learner does, the car reverses.
- *Reversing:* it follows its route back to its start, tail first, at half its cruise speed. Its yaw stays that of the route, so it never flips; steering follows the route. `reversing` is true, indicators are off. Behind it, it yields to other actors' and the learner's current boxes, for as long as they stay. It finishes at the route's start.
- Today's `turn-back` flips the car's yaw. It stays as it is, for lessons.
- `learnerOnly` works without `giveWayToLearner`. Its stretch is left at once when the learner is out of the car's swept boxes.
- Without the new fields nothing changes, allocations included.

- [ ] **Step 1: Write failing tests:**

```ts
it('reverses out from a learner facing it: same yaw throughout, half speed, back to the route start');
it('only waits, for 120 s, behind a learner facing its own way or across its lane');
it('reverses after HELD_BY_LEARNER_MAX_S from a learner who keeps creeping at it');
it('stops while reversing for a walker or the learner behind it, then goes on');
it('holds short of a learnerOnly stretch for a learner in it or driving into it, and not for another car');
it('passes a learnerOnly stretch when the learner stands beside it, clear of the swept boxes');
it('leaves turn-back, wait and pass actors without the new fields exactly as before'); // poses over 60 s equal a recorded literal
```

- [ ] **Step 2: Run** `npx vitest run src/world/actors.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the rules above.
- [ ] **Step 4: Run** `npx vitest run src/world src/render src/audio && npm run typecheck`. Expected: PASS, with no expectation changed except pose literals that must add `reversing: false`.
- [ ] **Step 5: Commit** `feat: waiting cars reverse out when nose to nose with the learner (#117)`.

### Task 2: Pins and the sight-line helper

**Files:**
- Create: `src/world/maps/sight-lines.ts`
- Modify: `src/world/maps/basement-traffic.test.ts` (use the helper), `src/lessons/scenarios.test.ts`
- Test: both

**Interfaces (produces):**

```ts
/** Every place on a gridM grid a car body reaches from the spawn without passing a solid or boundary, on the ground under it: ramps and stacked decks included. */
export function reachablePlaces(layout: MapLayout, gridM: number): readonly { readonly x: number; readonly y: number; readonly z: number }[];
/** First eye that sees any corner of a car standing at path distance 0 or at its end; null when hidden. */
export function firstSightOfEnds(layout: MapLayout, actor: ActorDefinition, places: ReturnType<typeof reachablePlaces>,
  options?: { readonly chase?: boolean }): { readonly eye: Vec3Data; readonly end: 'start' | 'finish' } | null;
```

Eyes stand at 1.1 and 1.7 m over each place, and where the chase camera would be for a car there facing each of eight ways: `CHASE_OFFSET_LOCAL` in `src/views/cameras.ts` (2.5 m up, 5 m behind; export it), drawn in by solids as `chaseArmHitM` does. Boundaries never block sight.

- [ ] **Step 1: Pin lessons 3, 5, 7 and 8** in `scenarios.test.ts` as lessons 1, 2 and 6 already are: definitions as literals, plus the readings of all sensors with each vehicle at the lesson's spawn and at its target. These pass from the start.
- [ ] **Step 2: Write the helper** by moving the basement test's grid and line-of-sight code into it. Add a test that a car standing in the open on the park's road is seen.
- [ ] **Step 3: Run** `npx vitest run src/world/maps/basement-traffic.test.ts src/lessons/scenarios.test.ts`. Expected: PASS. If the chase camera sees a basement car's end, call the helper with `chase: false` there and say so in the report; the basement does not change here.
- [ ] **Step 4: Commit** `test: pin the four maps' lessons and share the sight-line check (#117)`.

### Task 3: The alley

**Files:**
- Modify: `src/world/maps/alley.ts`, `src/world/environments.ts`, `src/world/actor-schedules.ts`, `src/ui/attempt-summary.ts`, `tools/asset-designs/alley.mjs` (new solids drawn plainly)
- Create: `src/world/maps/alley-traffic.test.ts`
- Test: `src/world/maps/alley.test.ts`

**Plan values:**
- `environmentDimensions.alley = [40, 8, 56]`. Everything in place today keeps its coordinates. Behind the shut gate at z = 19..19.5 the ground carries plain house blocks.
- Houses `s1` and `s2` stand back from z = -4.8 to z = -5.2. A check with both cars' real sizes at full lock found 0.13 m (sedan) and 0.12 m (CUV) of clearance: rear axle on x = -12.3, turning about z = -6.9, leaving on z = -2.45. No other house moves.
- `alley-end-a` and `alley-gate-c` go. The side lane behind lane A: x = -13.6..-10.4 from z = -9.2 to -13, then a bend to a lane 4 m wide, z = -18..-14, running east to x = 2. Carve it from `alley-block-s`.
- Lane C runs on from z = -19 to z = -22, then bends east into a lane 4 m wide, z = -26..-22, to x = 19.5, between new house blocks.
- Boundaries: `alley-end-south-a` with its face at z = -9.0 and `alley-end-south-c` at z = -18.8, each across its lane, 3 m high.
- Parking spots: remove the lane A dead end. The other two stay.
- The car, `car-alley-ambient`: from (0, -16) west, left into lane A's end heading +Z, left into the cross lane, along z = -2.53, right-hand drift to z = -1.65 only past x = 7, left into lane C on x = 12.35, and out to (17, -24). `GARAGE_CAR_MPS`, `waitOrReverseDetour`, `giveWayToLearner`, `giveWayM` over corner 1 from its line at the gateway until it is straight in the cross lane. Start 6 s, period 60 s.
- Walkers (three, periods 60 to 90 s), each from a drawn door to another: from the front of `n3` west along z = -1.17 to a door of `w4` in lane A; from a door in `w2`'s yard to one of `w6`; from a door of `e2` across the cross lane to one in `s1`'s yard. None enters lane C or the gateway. Where they cross the car's lane they use `crossing`.

- [ ] **Step 1: Write failing tests.** In `alley.test.ts` change only the expectations about the dimensions, the dead end and the old car. In `alley-traffic.test.ts`:

```ts
it('makes the turn out of the gateway with both cars at full lock, 0.1 m or more from every solid');
it('closes every edge: no car body gets past a wall or boundary from the spawn');
it('hides both ends of the car from every place and camera');                   // firstSightOfEnds is null
it('sweeps every actor along its path without touching a solid or prop');
it('waits at the gateway for a learner about to turn the corner, and flows with one parked at the start');
it('reverses out from a learner coming the wrong way up lane C and along the cross lane');
it('never overlaps two actors, nor jams, over 600 s: learner away, at the start, in each lane both ways, in the bay');
it('labels every solid and prop, and the old ids alley-end-a and alley-gate-c');
```

- [ ] **Step 2: Run** `npx vitest run src/world/maps/alley`. Expected: FAIL.
- [ ] **Step 3: Implement.** Start with the first test: if either car cannot make the turn, stop and report BLOCKED with the numbers; the spec sends that back to the user.
- [ ] **Step 4: Run** `npx vitest run src/world src/lessons src/ui && npm run typecheck`. Expected: PASS except the "checked-in GLBs in sync" case for `alley` (until Task 7).
- [ ] **Step 5: Commit** `feat: alley traffic through a side lane, the way the learner drives (#117)`.

### Task 4: The two-way street

**Files:**
- Modify: `src/world/maps/twoWay.ts`, `src/world/environments.ts`, `src/world/actor-schedules.ts`, `src/ui/attempt-summary.ts`, `tools/asset-designs/twoWay.mjs` (new solids drawn plainly)
- Create: `src/world/maps/twoWay-traffic.test.ts`
- Test: `src/world/maps/twoWay.test.ts`

**Plan values:**
- `environmentDimensions['two-way'] = [88, 6, 52]`. Between x = ±29.5 nothing moves.
- Each road end is a junction with a cross street, x = ±34 to ±40, running z = -26 to 26. Road, kerbs, pavements and shop-houses run on to |x| = 34; houses close the far side, |x| = 40 to 44.
- Boundaries `two-way-end-west` and `-east` with faces at x = ±29, from z = -14.5 to 6.5, 3 m high, so that the school yard is closed too.
- Every turn is to the right. `car-two-way-east` comes from (-38.5, 24) heading -Z to the junction, turns right onto z = 1.5, drives today's line, and turns right at the east end to finish at (35.5, 24). `car-two-way-west` comes from (38.5, -24), turns right onto z = -1.79, and turns right at the west end to finish at (-35.5, -24). Between x = ±29.5 both lines stay as they are.
- Both cars: `ROADSIDE_CAR_MPS`, `waitOrReverseDetour`. Their give-ways at the parked row stay, found by x as now. `car-two-way-west` gains `furtherGiveWays: [{ stretchM: <x = 23.5 to -18.3>, currentOnly: false, learnerOnly: true }]`.
- `car-two-way-east` starts only when the learner is out of x = -29 to -18, z = 0 to 3 (`startClearOf`), so nobody comes up behind a learner still at the start.
- Walkers keep their lines, lengthened to begin and end at shop doors or the school gate.

- [ ] **Step 1: Write failing tests:**

```ts
it('closes every edge, the school yard included');
it('hides both ends of both cars from every place and camera');
it('sweeps every actor along its path without touching a solid, a parked car or a prop');
it('holds the car heading -X at x = 23.5 or beyond for a learner beside the row or pulling out along it');
it('lets the car heading -X pass a learner parked in either gap, and one standing at the start');
it('reverses the car heading -X out when both are already beside the row');
it('starts no car behind a learner at the start, and none appears when that learner sets off at any moment'); // 1 s steps over one period
it('never overlaps two actors, nor jams, over 600 s: learner away, at the start, each gap, each crossing, both ways');
```

- [ ] **Step 2: Run** `npx vitest run src/world/maps/twoWay`. Expected: FAIL.
- [ ] **Step 3: Implement.** Expectations in `twoWay.test.ts` about dimensions and where cars enter change; those about the row, the kerbs and lesson 8 do not.
- [ ] **Step 4: Run** `npx vitest run src/world src/lessons src/ui && npm run typecheck`. Expected: PASS except the GLB sync case.
- [ ] **Step 5: Commit** `feat: two-way street traffic from cross streets (#117)`.

### Task 5: The park, and no actor through another

**Files:**
- Modify: `src/world/maps/park.ts`, `src/world/environments.ts`, `src/world/actor-schedules.ts`, `src/ui/attempt-summary.ts`, `src/world/actor-schedules.sweep-wander.test.ts`, `src/world/actors.ts` (only if a cause lies there), `tools/asset-designs/park.mjs` (new solids drawn plainly)
- Create: `src/world/maps/park-traffic.test.ts`
- Test: `src/world/maps/park.test.ts`

**Plan values:**
- `environmentDimensions.park = [92, 8, 52]`. Between x = ±29.5 nothing moves.
- At each end the road runs on to |x| = 31, curves towards +Z on an 8 m radius (centre line), and runs straight to z = 24. Bamboo belts, 4 m tall solids `park-bamboo-*` with art `hedge`, line both sides of each curve and stand along x = ±30 behind the fences.
- Boundaries `park-end-west` and `-east` with faces at x = ±29, z = -4 to 4, 3 m high.
- `car-park-ambient` keeps z = -1.25 heading -X, from one curve to the other. New `car-park-east` (cuv) keeps z = 1.25 heading +X. Both `GARAGE_CAR_MPS` and `waitOrReverseDetour`; starts 6 s and 26 s, periods 50 s. `car-park-east` has `startClearOf` x = -29 to -18, z = 0 to 2.5.
- Walkers stay on the footpath; they start and end behind bushes beside the hedge gaps, out of sight.

- [ ] **Step 1: Write failing tests:** the same edge, hiding, sweep, start and no-overlap tests as Task 4, for the park, with the learner also standing on the footpath, in each lay-by and on the grass by each edge.
- [ ] **Step 2: Move the wander sweep.** Run it over `alley`, `two-way` and `park`, 50 runs of 150 s each, wandering only over places from `reachablePlaces`; drop the garage, where no actor detours. Keep the file within 20 s by checking overlaps every 5th step. Expected: FAIL. Before this work it found overlaps in 2 of 150 runs on the alley and 18 of 150 on the park.
- [ ] **Step 3: Implement the map, then find each remaining overlap's cause.** Replay the failing run, name the rule that let the two actors meet, and add that case to `actors.test.ts` before fixing it. Do not narrow the sweep or leave out runs.
- [ ] **Step 4: Run** `npx vitest run src/world src/lessons src/ui && npm run typecheck`. Expected: PASS except the GLB sync case.
- [ ] **Step 5: Commit** `feat: park traffic both ways, and actors that never pass through each other (#117)`.

### Task 6: Sounds

**Files:**
- Create: `src/audio/voices/neighbourhood.ts`, `src/audio/voices/insects.ts`
- Modify: `src/audio/ambience-model.ts`, `src/audio/ambience.ts`, `src/audio/mix.ts`, `src/audio/voices/beds.ts`
- Test: `src/audio/ambience-model.test.ts`, `src/audio/ambience.test.ts`, `src/audio/voices/ambience-oneshots.test.ts`, `src/audio/models.test.ts`

**Interfaces (produces):**

```ts
// AmbienceLevels and BedKind gain 'cicadas' | 'crickets' | 'leaves'
// OneShotPlan and AmbienceOneShots gain kitchen(s), television(s), schoolBell(s), children, frogs
// mix.ts, all added to VOICE_PEAKS
CICADAS_PEAK_GAIN = 0.02; CRICKETS_PEAK_GAIN = 0.015; LEAVES_PEAK_GAIN = 0.02; KITCHEN_PEAK_GAIN = 0.015;
TELEVISION_PEAK_GAIN = 0.012; SCHOOL_BELL_PEAK_GAIN = 0.015; CHILDREN_PEAK_GAIN = 0.015; FROG_PEAK_GAIN = 0.015;
```

| | Alley | Two-way street | Park |
|---|---|---|---|
| `traffic` level, times `trafficByTime` | 0.3 | 0.8 | 0.2 |
| `leaves` level | 0 | 0 | the wind level x 2, at most 1 |
| `cicadas` level | 0 | 0 | 1 at noon and in the afternoon, else 0 |
| `crickets` level | 0.6 at night | 0 | 1 at night |
| `motorbikes` gap, s | 40-90, night 90-180 | as the street | none |
| `horns` gap, s | none | as the street | none |
| `vendor`, dry days only, s | 60-140 | 45-110 | none |
| `kitchens` gap, s | 25-70 by day | none | none |
| `televisions` gap, s | 40-100, at sunset and night 20-60 | none | none |
| `schoolBells` gap, s | none | 120-240 in daytime, noon, afternoon | none |
| `children` gap, s | none | 20-60 in daytime, noon, afternoon; none in rain | none |
| `frogs` gap, s | none | none | 6-20 at night or in light or heavy rain |

Insects, birds, children and frogs are silent in a storm, and cicadas in any rain. "After rain" has no state in the app, so frogs sound during rain instead; tell the user this in Task 7.

- [ ] **Step 1: Write failing tests:** the table as an `it.each` over maps and times; the other three maps' levels and plans unchanged; each voice at or under its peak and ending by itself; `silence()` stops them; the school bell's partials at or below 620 Hz and no steady tone repeating faster than once a second.
- [ ] **Step 2: Run** `npx vitest run src/audio`. Expected: FAIL.
- [ ] **Step 3: Implement.** Cicadas: noise band at 4 to 5 kHz with a slow 6 to 9 s swell. Crickets: 4.2 kHz band in soft triple pulses, uneven gaps. Leaves: noise band at 1.2 kHz. Kitchen: two to four short metallic clinks with a low thud. Television: band-limited murmur at 300 to 900 Hz for 3 to 6 s. Bell: 520 Hz struck tone with inharmonic partials below it, three strokes 1.2 s apart. Children: three to six gliding murmurs at 350 to 600 Hz, no vowels. Frogs: 180 Hz pulsed croak. The cabin low-pass at 1,200 Hz already dulls the insects; set their peaks after that filter.
- [ ] **Step 4: Run** `npx vitest run src/audio && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: neighbourhood, school and insect sounds for the outdoor maps (#117)`.

### Task 7: Art, approval and promotion

**Files:**
- Modify: `tools/asset-designs/{alley,twoWay,park}.mjs`, `palette.mjs`, `shop-houses.mjs`, `wall-art.mjs`, `tools/asset-workflow.mjs` (review notes), the three layouts (`reviewPoses`, furniture solids), `tests/browser/environment-review.spec.ts` and `phase-8-assets.spec.ts` (busiest moments), `src/world/generate-assets.test.mjs`, `public/assets/environments/{alley,two-way,park}.glb`, `docs/asset-pipeline.md`, `docs/phase-8-asset-catalog.md`, `README.md`, `docs/images/`

- [ ] **Step 1: Write failing tests:** each map at most 30,000 triangles; every part inside its solid plus `DECOR_MAX_M`, or above 2.2 m, or flat paint; nothing new inside lesson bounds; the street's, basement's and car park's GLB hashes unchanged; every solid a car can reach drawn.
- [ ] **Step 2: Run** `npx vitest run src/world/generate-assets.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Draw** everything under "Details" in the spec for each map, and the hidden stretches as far as they can be seen. Reuse `shop-houses.mjs`, `wall-art.mjs` and `layout-art.mjs`. Furniture a car can reach is a solid in the layout, with a label, at least 0.4 m off every driving line. Aim for 24,000 to 28,000 triangles; over that, cut the smallest parts first.
- [ ] **Step 4: Generate and review in the session scratchpad,** never the repository, once per map:

```powershell
npm run assets:generate -- --environment alley --out <scratchpad>\outdoor
npm run assets:check -- --environment alley --candidate <scratchpad>\outdoor
npm run assets:review -- --environment alley --candidate <scratchpad>\outdoor --out <scratchpad>\outdoor-review
```

If `assets:review` cannot run without Playwright's Chromium, take the same captures through installed Chrome. Look at each by day and night and fix what looks wrong. Measure main-pass calls over a grid of places, four headings and the whole traffic cycle with every lamp, the wipers and a selected mirror on: at most 100, and at most 140 in lessons 3, 5 and 8. If over, merge more art, then remove props.

- [ ] **Step 5: Commit** `feat: draw the alley, two-way street and park in more detail (#117)`.
- [ ] **Step 6: Send the user** each map's captures, SHA-256, triangles, bytes and worst draw calls. **Stop and wait for their approval of each.** Changes go back to Step 3.
- [ ] **Step 7: Promote** with `node tools\generate-assets.mjs`. Confirm the three hashes equal the approved ones and that `git status` shows no other GLB changed. Run `npm run assets:check` and `npx vitest run`. Expected: PASS with no exceptions left.
- [ ] **Step 8: Update the documents** (hashes, metrics, map descriptions, pictures) and commit `feat: promote the outdoor maps' GLBs (#117)`.

### Task 8: Check in the browser and open the pull request

**Files:**
- Modify: `tests/browser/maps.spec.ts`, any spec that depends on the old edges or traffic (`npc-headlights.spec.ts`, `phase-8-assets.spec.ts`)

- [ ] **Step 1: Add browser tests:** each map loads within 100 main-pass calls at its busiest moment with every lamp on; driving out of each kind of edge shows `Hết khu vực lái`. A test that must react to the car's position does so inside the page, in the frame that shows it (see `creepToPillar` in `driving.spec.ts`), never by looks from the test or by the clock.
- [ ] **Step 2: Run the affected specs** with installed Chrome: `maps`, `driving`, `phase-8-assets`, `weather`, `npc-headlights`, `secondary-features`, `shell`, and lessons 3, 5 and 8 of `lesson-completion` for both vehicles. Expected: PASS. The side-mirror test in `driving.spec.ts` fails locally on `main` too.
- [ ] **Step 3: Drive each map in the app:** the whole route, the wrong way up the alley, both parking gaps, over the grass to each edge, day and night, rain, and lessons 3, 5 and 8. Fix anything odd.
- [ ] **Step 4: Run** `npm run test:affected -- --dry-run`, `npm run typecheck`, `npm run build` and the production checks. Expected: PASS.
- [ ] **Step 5: Ask the user** to drive and listen on each map, by day and by night. Adjust peaks in `mix.ts` if they ask.
- [ ] **Step 6: Commit, then ask the user** before pushing and opening the pull request, once #130 has merged and `main` is merged in: "Part of #117", label `full-tests`, images linked by commit-pinned absolute URLs.
