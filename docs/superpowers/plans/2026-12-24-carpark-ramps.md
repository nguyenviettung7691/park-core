# Car Park Ramps and Traffic Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the car park ramps down in the east, a one-way circuit, two cars, richer detail and its own sounds, keeping lesson 7 equally hard.

**Architecture:** Traffic code first learns paths that carry their own heights, because decks lie above each other, and cars that circle without end. `src/world/maps/carpark.ts` then grows an east ramp strip, a way out and a street, with a few solids that differ between lesson and free drive. Traffic, sounds and art build on that plan.

**Tech Stack:** TypeScript 7, Three.js 0.187, cannon-es 0.20, Vitest, Playwright, the Node GLB generator in `tools/`.

**Spec:** `docs/superpowers/specs/2026-12-24-four-maps-design.md` (its second pull request; starts once `2026-12-24-outdoor-maps.md` is done)

## Global Constraints

- Environment id `carpark` and its name stay. Decks y = 0, 2.8 and 5.6, the pillars, the aisles, the west strip and every bay stay, except three L0 bays named in Task 2.
- Lesson 7's definition does not change. In it, everything the learner can touch and every sensor reading stays as today (pinned in the first plan's Task 2).
- At most 30,000 environment triangles, 5,000,000 bytes per vehicle and map pair, 100 main-pass draw calls in free drive, 140 in lessons. Never raise a gate.
- Traffic runs one way: west ramps up, east ramps down, aisle A south, aisle B north.
- The other five maps keep their traffic, colliders, look, sounds and GLB bytes.
- Nothing hangs below 2.2 m on a driving line or walkway. No new light sources. No sound resembles the 880 Hz sensor beep.
- No GLB is written to `public/assets` before the user approves its hash and captures (Task 5).
- Each new traffic test file finishes in 20 s or less on this machine.
- Yaw 0 faces -Z, right is +X, positive pitch raises the -Z end.
- Do not push without asking. Never rebase or force-push. Do not run bare `npm run test:browser`; use installed Chrome through a config kept outside the repository.

## Review Focus

1. **The learner is directly above or below a car on another deck.** Nothing brakes, touches or shows on the sensors. (Tasks 1, 3)
2. **The learner drives down the west ramp, against the traffic.** Cars wait; the learner can back up and traffic resumes. (Task 3)
3. **The learner sits at the start, or in L1's aisle, for minutes.** At the start traffic flows; in the aisle cars queue and go on afterwards. (Task 3)
4. **The learner looks over the roof's south edge.** No car is seen to appear or vanish on the street. (Task 3)
5. **The learner switches between lesson 7 and free drive.** Barrier, east opening and start are right each time. (Task 2)

## File Structure

| File | Responsibility |
|---|---|
| `src/contracts.ts`, `src/world/actors.ts`, `src/render/actors-scene.ts`, `src/sensors/actor-rays.ts`, `src/audio/actors.ts` | Paths with heights; endless circuits |
| `src/world/maps/layout.ts`, `src/world/colliders.ts`, `src/world/assets.ts` | Solids for lessons only or free drive only |
| `src/world/maps/carpark.ts` | The plan |
| `src/world/maps/carpark-traffic.test.ts` (new) | Traffic checks |
| `src/world/weather/covered.ts`, `src/audio/ambience-model.ts` | Shelter of the east strip; sound near the edges |
| `tools/asset-designs/carpark.mjs`, `carpark-street.mjs` (new) | Art |

---

### Task 1: Paths with heights, and endless circuits

**Files:**
- Modify: `src/contracts.ts`, `src/world/actors.ts`, `src/world/actor-schedules.ts` (`car` options), `src/render/actors-scene.ts`, `src/sensors/actor-rays.ts`, `src/audio/actors.ts`
- Test: `src/world/actors.test.ts`, `src/render/actors-scene.test.ts`, `src/sensors/proximity.test.ts`, `src/audio/actors.test.ts`

**Interfaces (produces):**

```ts
// ActorDefinition gains (pathY exclusive with floorY and floor):
/** Floor height at each path point, even between them. Same length as path. */
readonly pathY?: readonly number[];
/** The path is closed (last point = first): the car is there from the start and never finishes. */
readonly circuit?: true;
// actor-schedules.ts: car(..., options) accepts pathY and circuit
```

**Rules:**
- A car with `pathY` takes its height and pitch from its path, by the heights under its two axles as `floorPoseAt` does.
- With `pathY` on either side, two boxes meet only where the floor heights at the places compared differ by less than 1.4 m, half a storey. This holds for corridors, projections, give-way stretches, starts, contacts, and for the learner by the learner's own height. Actors without `pathY` compare as today.
- A `circuit` car's distances wrap. Its lookahead, projections and give-way stretches carry on past the end of the path. `giveWayM` on it applies on every lap. Its `startS` is 0 and `periodS` is ignored.
- Engine volume and pan of a `pathY` car use the distance in three dimensions, so a car on the next deck is quieter. Others stay in plan.
- Actors with neither field behave exactly as before, with no new allocations: this code runs 120 times a second.

- [ ] **Step 1: Write failing tests.** Path: a square 20 x 20 m on y = 0, a 1:8 ramp to 2.8, and the same square on y = 2.8.

```ts
it('follows its path heights up the ramp, pitched atan(1/8), level again on the deck');
it('ignores a learner, a car and a walker straight above or below it, and stops for them on its own deck');
it('stops for a learner standing on the ramp ahead');
it('gives way at a stretch on its own deck only');
it('laps a circuit 5 times without a jump in position, yaw or height, and keeps giving way each lap');
it('is on the road at time 0 and counts towards MAX_AMBIENT_ACTIVE');
it('leaves actors without pathY or circuit as before');                     // recorded literal, as in the first plan
// proximity: a car on the deck below is not sensed; actors audio: 2.8 m of height counts
```

- [ ] **Step 2: Run** `npx vitest run src/world/actors.test.ts src/render/actors-scene.test.ts src/sensors src/audio/actors.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src && npm run typecheck`. Expected: PASS with no existing expectation changed.
- [ ] **Step 5: Commit** `feat: moving cars on stacked decks and endless circuits (#117)`.

### Task 2: The plan

**Files:**
- Modify: `src/world/maps/carpark.ts`, `src/world/maps/layout.ts`, `src/world/environments.ts`, `src/world/colliders.ts`, `src/world/assets.ts`, `src/render/preview.ts`, `src/world/weather/covered.ts`, `src/ui/attempt-summary.ts`, `src/messages.ts`, `tools/asset-designs/carpark.mjs` (new solids drawn plainly), `tools/generate-assets.mjs`
- Test: `src/world/maps/carpark.test.ts`, `src/world/colliders.test.ts`, `src/world/assets.test.mjs`, `src/world/weather/covered.test.ts`, `src/lessons/scenarios.test.ts`

**Interfaces (produces):**

```ts
// LayoutSolid gains
readonly only?: 'lesson' | 'free-drive';
// drawn under nodes `LessonOnly` and `FreeDriveOnly`, shown and collided in that mode alone
// carpark.ts
export const carparkDownRamps = { footZ: 11.2, headZ: -11.2, laneX: [18.25, 22.35], grade: 1 / 8 } as const;
export const carparkStreet = { gateZ: 21.75, frontZ: [22, 24], roadZ: [24, 30], tunnelX: 0 } as const;
```

**Plan values:**
- `environmentDimensions.carpark = [46, 9, 68]`.
  *As built:* `[56, 9, 68]`. The extra width is scenery only, so that the overhead inset shows no sky on the east strip.
- **East strip:** lane x = 18.25 to 22.35, outer parapet to 22.6. It is 4.1 m wide, not the spec's 3.6 m: a check with both cars at full lock gave 0.10 m of clearance at 3.6 m and 0.30 m at 4.1 m. Inner wall x = 18 to 18.25, z = -11.2 to 11.2, from L0 to roof parapet height. Ramps `carpark-ramp-down-2` (L2 to L1) and `carpark-ramp-down-1` (L1 to L0), built by the same code and with the same slope as the west ones: high at z = -11.2, low at z = 11.2, driven south. Under the head of `down-1` an end wall closes the wedge, as `carpark-ramp-end-wall` does in the west.
- **Landings:** slabs over the strip at z = -22 to -11.2 on L1 and L2, and z = 11.2 to 22 on L1. The roof's opening over the foot has a parapet at its south side.
- **Openings in the east parapet:** z = -21.75 to -17.45 on L1 and L2; z = 17.45 to 21.75 on L0 and L1. On L0 the opening is filled in lessons by `carpark-parapet-l0-east-lesson` (`only: 'lesson'`), the same box as today's parapet there.
- **Way in:** `carpark-barrier-arm` becomes `only: 'lesson'`. In free drive the arm is raised (art, above 2.2 m), and boundary `carpark-end-in` stands where the lowered arm did. **Way out:** x = 18.25 to 22.35 at z = 21.75, boundary `carpark-end-out`.
- **Street:** fronts `carpark-front-west` (x = -23 to 7.5) and `-middle` (x = 11.9 to 18.25) and `-east`, z = 22 to 24, 2.6 m tall. West of x = 0 a building spans the street from z = 24 to 30, with a 3 m high passage under it. Shops at z = 30 to 34.
  *As built:* the building reaches to x = 7.5 (`tunnelX: 7.5`) and cars come and go at x = -10 (`hiddenX: -10`): nearer, L0 sees them.
- **Start:** a square bay on L0, x = -13.1 to -8.1, centred on z = 4.4, 2.7 m wide, with free neighbours of the same size at z = 1.7 and 7.1. They replace slots 5, 6 and 7 of the west row on L0; any slot whose paint would then overlap goes too. The spawn faces +X with the rear bumper 0.35 m from the bay's back. The same check gave both cars 1.0 m or more turning right out of it. `carpark-parked-car-1` moves to a free slot of the west row clear of the three. `bayLines` and `carparkBayRows` take the bays per deck.
- **Route:** in this order: start, aisle A, west ramps to the roof, aisle A, south aisle, aisle B, north aisle east, east ramps to L1, south aisle west, aisle B, north aisle east, east ramps to L0, south aisle west to aisle B.
- **Shelter:** in the east strip a car on the lower ramp is covered by the upper ramp, and one on the upper ramp is not, as in the west.
- **Labels:** the new ids use the present deck, ramp, parapet and barrier labels; the street front and houses use `obstacleBuilding`.

- [ ] **Step 1: Write failing tests:**

```ts
it('is 46 x 9 x 68 m, with every solid and prop inside it');
it('slopes 1:8 in the east as in the west, its joins level with each deck');
it('drives every turn of the new circuit at full lock, 0.25 m or more from solids, both cars');
it('leaves the start bay in one right turn, 0.5 m or more from solids, both cars');
it('climbs, descends, stops, holds and moves off on all four ramps: %s');      // the present ramp harness
it('closes every edge on every deck: no car body gets out except into a boundary');
it('leaves 2.2 m of headroom or more on the whole circuit');
it('gives lesson 7 the same solids within 6 m of its bounds as before');       // pinned literal of ids and boxes
it('raises the barrier and opens the east side in free drive only');
it('keeps rain off the lower east ramp and not off the upper one');
```

- [ ] **Step 2: Run** `npx vitest run src/world/maps/carpark.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Change old expectations only where the plan above changes them: size, spawn, route, the ends of ramps driven down, L0's west row.
- [ ] **Step 4: Run** `npx vitest run src && npm run typecheck`. Expected: PASS except the "checked-in GLBs in sync" case for `carpark` (until Task 5).
- [ ] **Step 5: Commit** `feat: car park ramps down and a one-way circuit (#117)`.

### Task 3: Traffic and walkers

**Files:**
- Modify: `src/world/actor-schedules.ts`
- Create: `src/world/maps/carpark-traffic.test.ts`

**Routes,** all at `GARAGE_CAR_MPS` with `waitDetour` and `pathY`:
- `car-carpark-tour` (sedan): from (-6, 28.5) under the building, east on the street's far lane, left into aisle B, north aisle west, aisle A, west ramp, L1's north aisle to aisle A, west ramp, roof: aisle A, south aisle east, aisle B, north aisle east, east ramp, L1: south aisle west, aisle B, north aisle east, east ramp, straight out, right onto the street's near lane (z = 25.5), and west to (-6, 25.5). Start 4 s. Period: its measured run time plus at least 30 s, so there is never a second one and it cannot meet itself. `startClearOf` the way in, x = 7.5 to 11.9, z = 14 to 21.75.
  *As built:* the hidden ends are at x = -10 (`carparkStreet.hiddenX`), not -6, under the building, which reaches to x = 7.5.
- On L0 the tour car has `giveWayToLearner` over the foot of aisle B. On L1 its stretches at the heads of aisles A and B are `currentOnly`.
- `car-carpark-l1` (cuv): `circuit` on L1: aisle A, south aisle east, aisle B, north aisle west. It gives way in full where arrivals from the west ramp join aisle A and where arrivals from the east ramp join aisle B.
- Walkers, one per deck, start and end at the core's doors 0.6 m apart, by a loop to parked cars and back, crossing aisles only at marked crossings `carparkCrossings` (exported from `carpark.ts`, drawn in Task 5). None steps onto a ramp or landing. Periods 60 to 90 s.

- [ ] **Step 1: Write failing tests:**

```ts
it('keeps every car on its deck or ramp: height and pitch match the solids under its axles at every step');
it('sweeps every actor along its path without touching a solid or prop');
it('hides both ends of the tour car from every place, deck and camera');       // firstSightOfEnds, roof included
it('never moves against the one-way direction, overlaps or jams, over 900 s'); // learner: away, start, each deck's aisles, each ramp both ways, both gateways
it('takes no notice of a learner on the deck above or below, at any point of either route');
it('flows with the learner at the start: the tour finishes in each of its periods');
it('never leaves the two cars waiting for each other: tour offsets over one whole lap of the L1 car in 1 s steps');
it('gives way on L0 to a learner coming off the east ramp towards aisle B');
it('waits behind and in front of a learner stopped on each ramp, then goes on');
```

- [ ] **Step 2: Run** `npx vitest run src/world/maps/carpark-traffic.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src && npm run typecheck`. Expected: PASS except the GLB sync case.
- [ ] **Step 5: Commit** `feat: car park traffic up the west and down the east (#117)`.

### Task 4: Sounds

**Files:**
- Modify: `src/world/weather/covered.ts` (`nearOutside`), `src/audio/ambience-model.ts`
- Test: `src/audio/ambience-model.test.ts`, `src/world/weather/covered.test.ts`

**Values:** `nearOutside('carpark', point)` is 1 wherever `isCovered` is false. Under cover it falls evenly from 1 at the nearest open edge (x = ±17.75, z = ±21.75) to 0 at 8 m inside. `garage` stays as it is; other maps stay 0.

| `carpark` only | Value |
|---|---|
| `traffic` level | 0.8 x `trafficByTime` x `shelterScale` |
| `echoBikes`, `squeaks`, `doors`, `chimes` | the basement's gaps by day and night |
| Their loudness | `indoorScale`, as in the basement |
| `fans`, `drips` | none |

- [ ] **Step 1: Write failing tests:** the table; traffic rises steadily from the middle of L0 to an edge and is loudest on the roof; no step greater than 0.2 per metre driven; the basement and the other four maps unchanged.
- [ ] **Step 2: Run** `npx vitest run src/audio src/world/weather`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/audio src/world/weather src/render && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: car park sounds that open up near the edges (#117)`.

### Task 5: Art, approval and promotion

**Files:**
- Create: `tools/asset-designs/carpark-street.mjs`
- Modify: `tools/asset-designs/carpark.mjs`, `palette.mjs`, `wall-art.mjs`, `tools/asset-workflow.mjs` (review notes), `src/world/maps/carpark.ts` (`reviewPoses`, parked vehicles, furniture), `tests/browser/environment-review.spec.ts`, `phase-8-assets.spec.ts`, `rain-review.spec.ts` (busiest moment), `src/world/generate-assets.test.mjs`, `public/assets/environments/carpark.glb`, `docs/asset-pipeline.md`, `docs/phase-8-asset-catalog.md`, `README.md`, `docs/images/`

- [ ] **Step 1: Write failing tests:** at most 30,000 triangles; every part inside its solid plus `DECOR_MAX_M`, or above 2.2 m, or flat paint; nothing new drawn inside lesson 7's bounds; the other maps' GLB hashes unchanged; arrows on the floor match the circuit.
- [ ] **Step 2: Run** `npx vitest run src/world/generate-assets.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Draw** the spec's car park details, reusing the basement's cabinets, pipes and mirrors. Signs: `LỐI LÊN` at the west feet, `LỐI XUỐNG` at the east heads, `LỐI RA` at the way out, no-entry signs facing a driver at the wrong end of each ramp. More parked cars and motorbikes, `freeDriveOnly` on L0 east of x = 0; at least two free bays per deck stay, and the start bay and its neighbours. The island bays across from the start stay free.
- [ ] **Step 4: Add `reviewPoses`** for the start, each ramp's middle, each deck, the way in and the way out. Generate, check, review and measure in the session scratchpad exactly as in the first plan's Task 7 Step 4, for `carpark` and lesson 7. If draw calls go over, merge more art, then place fewer parked cars.
- [ ] **Step 5: Commit** `feat: draw the car park's ramps, street and fittings (#117)`.
- [ ] **Step 6: Send the user** the captures, SHA-256, triangles, bytes and worst draw calls. **Stop and wait for their approval.** Changes go back to Step 3.
- [ ] **Step 7: Promote** with `node tools\generate-assets.mjs`; the public hash must equal the approved one and no other GLB may change. Run `npm run assets:check` and `npx vitest run`. Expected: PASS with no exceptions left.
- [ ] **Step 8: Update the documents** and commit `feat: promote the car park GLB (#117)`.

### Task 6: Check in the browser and open the pull request

**Files:**
- Modify: `tests/browser/maps.spec.ts` and any spec that starts from the old car park spawn

- [ ] **Step 1: Add browser tests:** within 100 main-pass calls at the start, on L1 and on the roof at the busiest moment with every lamp on; both gateways end the drive with `Hết khu vực lái`; lesson 7 after a free drive has its lowered arm, and a free drive after lesson 7 has it raised. Anything that must react to the car's position does so inside the page.
- [ ] **Step 2: Run the affected specs** with installed Chrome: `maps`, `driving`, `phase-8-assets`, `weather`, `npc-headlights`, `secondary-features`, `shell`, and lesson 7 of `lesson-completion` for both vehicles. Expected: PASS, except the side-mirror test, which fails locally on `main` too.
- [ ] **Step 3: Drive it in the app:** two whole circuits, a stop on each ramp, the wrong way down a west ramp, both gateways, the chase camera on ramps and roof, obstacles off, rain on the roof, day and night, and lesson 7. Fix anything odd.
- [ ] **Step 4: Run** `npm run test:affected -- --dry-run`, `npm run typecheck`, `npm run build` and the production checks. Expected: PASS.
- [ ] **Step 5: Ask the user** to drive and listen on every deck, by day and by night. Adjust peaks if they ask.
- [ ] **Step 6: Commit, then ask the user** before pushing and opening the pull request, once the outdoor maps' pull request has merged and `main` is merged in: "Closes #117", label `full-tests`, images linked by commit-pinned absolute URLs.
