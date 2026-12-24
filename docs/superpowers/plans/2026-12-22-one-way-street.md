# "Đường 1 chiều" One-Way Street Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the `roadside` map as a 100 m, two-lane, one-way Vietnamese shopping street with a drivable loop round a block, sensible traffic and its own sounds, keeping lessons 4 and 9 equally hard.

**Architecture:** `roadside` moves from hand-written colliders onto the shared `MapLayout` system, so one plan (`src/world/maps/oneWay.ts`) drives collisions, props and the generated GLB. Shared code gains four small things first: map-end boundaries, free-drive-only props, instanced parked cars, and `wait`/`pass` behaviour for blocked cars. The map, its traffic, its art and its sounds are then built on top.

**Tech Stack:** TypeScript 7, Three.js 0.187, cannon-es 0.20, Vitest, Playwright, the Node GLB generator in `tools/`.

**Spec:** `docs/superpowers/specs/2026-12-22-one-way-street-design.md`

## Global Constraints

- Environment id stays `roadside`. New files are named `oneWay`; ids inside the map start `roadside-`.
- Map name is exactly `Đường 1 chiều`. End-of-road message starts exactly `Hết khu vực lái`.
- `roadside-curb-right` (face x = 4.05) and `roadside-curb-left` (face x = -4.05) keep their ids, and the right one is unbroken for z = -15.5 to 15.5.
- At most 30,000 environment triangles, 5,000,000 bytes per vehicle and map pair, 100 main-pass draw calls in free drive, 140 in lessons. Never raise a gate.
- Lesson targets, tolerances, obstacles and strictness do not change. Only lesson 9's start moves.
- Other maps keep their traffic, colliders, look and GLB bytes.
- No new light sources. Sounds are synthesised only.
- No GLB is written to `public/assets` before the user approves its hash and captures (Task 9).
- Yaw 0 faces -Z, the direction of travel. Right is +X. Left of travel is a positive `lateralM`.
- Do not run bare `npm run test:browser`. Playwright's Chromium is not installed here: use `channel: 'chrome'` through a config override kept outside the repository.

## Review Focus

1. **The learner stops across both lanes.** Cars must wait behind without touching, and carry on once a lane clears. (Task 4)
2. **The learner drives the wrong way or stops in the single-lane loop.** Cars wait; none turns round, reverses or disappears in view. (Task 6)
3. **The learner parks at the free-drive spawn for minutes.** Traffic must keep flowing past and never jam for good. (Task 6)
4. **"Obstacles" is switched off in the menu.** Parked cars and motorbikes go, from view and from collisions, and the drive still loads. (Task 5)
5. **An old save has `lastFreeDriveMap: 'roadside'` or old lesson 9 history.** Both still load and show the new name. (Task 1)

## File Structure

| File | Responsibility |
|---|---|
| `src/world/maps/oneWay.ts` (new) | The street's plan: solids, props, boundaries, spawn, route, bays, shared dimensions |
| `src/world/maps/oneWay.test.ts` (new) | Plan checks: clearances, loop drivability, lesson area, traffic |
| `tools/asset-designs/oneWay.mjs` (new) | Art drawn from the plan |
| `src/audio/voices/street.ts` (new) | Horn, passing motorbike and vendor one-shots |
| `src/world/maps/layout.ts`, `src/world/colliders.ts`, `src/world/props.ts`, `src/world/world-elements.ts` | Boundaries and free-drive-only props |
| `src/render/props-scene.ts` | Instanced parked cars |
| `src/world/actors.ts`, `src/contracts.ts` | `wait` and `pass` |
| `src/world/actor-schedules.ts`, `src/lessons/scenarios.ts` | Street traffic, lesson 9 start |
| `src/audio/ambience-model.ts`, `ambience.ts`, `mix.ts`, `voices/beds.ts` | Street ambience |

---

### Task 1: Rename the map

**Files:**
- Modify: `src/messages.ts` (`mapRoadside`, `stage4`, `stage9`)
- Test: `src/ui/main-menu.test.ts:142`, `src/app.test.ts`

- [ ] **Step 1: Change the menu test** to expect `['roadside', 'Đường 1 chiều']`, and add:

```ts
it('names lessons 4 and 9 after the one-way street', () => {
  expect(vi.stage4).toBe('Giai đoạn 4 — Đường 1 chiều: đỗ song song');
  expect(vi.stage9).toBe('Giai đoạn 9 — Đường 1 chiều: đỗ song song thích ứng');
});
```

The existing `src/app.test.ts` cases near lines 2051-2085 already load saves with `lastFreeDriveMap: 'roadside'`. Extend the first to assert the map select's chosen option reads `Đường 1 chiều`.

- [ ] **Step 2: Run** `npx vitest run src/ui/main-menu.test.ts src/app.test.ts`. Expected: FAIL on the old names.
- [ ] **Step 3: Change the three messages.** Leave `obstacleRoadsideCurb` ("Lề đường"): it names the kerb.
- [ ] **Step 4: Run** `npx vitest run src/ui src/app.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: rename the roadside map to Đường 1 chiều (#117)`.

### Task 2: Map-end boundaries and free-drive-only props

**Files:**
- Modify: `src/world/maps/layout.ts`, `src/world/props.ts`, `src/world/world-elements.ts`, `src/world/colliders.ts`, `src/runtime-types.ts`, `src/sensors/proximity.ts`, `src/contact-stop.ts`, `src/messages.ts`, `src/app.ts`, `src/render/preview.ts`, `src/world/maps/index.ts`, `tests/browser/fixtures/phase-8.ts`
- Test: `src/world/maps/layout-wiring.test.ts`, `src/sensors/proximity.test.ts`, `src/render/preview.test.ts`

**Interfaces (produces):**

```ts
// layout.ts, on MapLayout
readonly boundaries?: readonly { readonly id: string; readonly centerM: Vec3Data; readonly halfExtentsM: Vec3Data }[];
readonly ownLessonBays?: true;          // hide ParkingMarkings in lessons
// props.ts, on PropPlacement
readonly freeDriveOnly?: true;
// runtime-types.ts, on ColliderBox
readonly boundary?: true;               // kind is 'obstacle'
// world-elements.ts
export function lessonProps(placements: readonly PropPlacement[]): readonly PropPlacement[];
// colliders.ts
export type DriveKind = 'free-drive' | 'lesson';
export function collidersForEnvironment(id: EnvironmentId, elements?: WorldElements, drive?: DriveKind): readonly ColliderBox[]; // default 'free-drive'
// ColliderCleanup gains: readonly boundaryBodies: ReadonlySet<CANNON.Body>;
// maps/index.ts
export function showsBaysInLessons(id: EnvironmentId): boolean; // has a layout and not ownLessonBays
// contact-stop.ts
export type ContactWith = ActorKind | 'map-end';
export function contactStopKey(contactWith?: ContactWith | null): MessageKey; // 'map-end' -> 'contactStopMapEnd'
```

Message: `contactStopMapEnd: 'Hết khu vực lái. Đặt lại xe hoặc quay lại menu.'`

- [ ] **Step 1: Write failing tests.**
  - `layout-wiring.test.ts`: give the mocked layout a boundary and a `freeDriveOnly` parked car. Assert the free-drive colliders include both (`boundary: true` on the first); `collidersForEnvironment('garage', DEFAULT_WORLD_ELEMENTS, 'lesson')` includes the boundary but not the car; with `obstacles: false` the boundary stays and the car goes.
  - `proximity.test.ts`: a boundary box 0.5 m ahead leaves every front sensor `clear`; the same box without `boundary` does not.
  - `preview.test.ts`: in free drive, contact with a boundary body calls `onPaused('contact', 'map-end')` and `onNotice('contactStopMapEnd')`; contact with any other wall still gives `onNotice('contactStop')`.
- [ ] **Step 2: Run** `npx vitest run src/world/maps/layout-wiring.test.ts src/sensors src/render/preview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `layoutColliders` appends boundaries after the solids. Add `drive` to its cache key. `collidersForScenario` passes `'lesson'`.
  - `sensorIgnoredBodies` also returns `boundaryBodies`.
  - `rig.onContact` in `preview.ts` looks the id up in a set of boundary ids and passes `'map-end'` to `stopOnContact`. Widen `ActorKind` to `ContactWith` at `preview.ts:116,569,584`, `runtime-types.ts:251` and the `app.ts` handler.
  - Lessons draw `lessonProps(layout.props)`. The preview and the phase-8 fixture both use `showsBaysInLessons` for `ParkingMarkings`, and the fixture uses `lessonProps` when it has a scenario.
- [ ] **Step 4: Run** `npx vitest run src && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: map-end boundaries and free-drive-only props (#117)`.

### Task 3: Instanced parked cars

**Files:**
- Modify: `src/render/props-scene.ts`
- Test: `src/render/props-scene.test.ts`

**Interfaces:** `createPropsScene` keeps its signature. `createParkedVehicle` is unchanged (lessons use it).

- [ ] **Step 1: Write failing tests.**

```ts
it('draws any number of parked cars with the same meshes as one', () => {
  const meshCount = (n: number) => countMeshes(createPropsScene(parkedCars(n), environment, vehicle).group);
  expect(meshCount(8)).toBe(meshCount(1));
});
it('puts each instanced part where a single parked clone has it', () => {
  // For 2 cars at different x, z and yaw: every InstancedMesh matrix i equals the matching mesh's
  // matrixWorld in createParkedVehicle(vehicle, propCollider(placements[i])), within 1e-6.
});
```

Keep the disposal test. Rewrite the "named after its placement" test to assert the group is named `props-parked-cars` and its bounds match each collider. Hidden lamp meshes stay hidden.

- [ ] **Step 2: Run** `npx vitest run src/render/props-scene.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Build one `createParkedVehicle` per placement for its matrices, keep the first one's geometry and materials for the `InstancedMesh` parts, and dispose the rest. Skip invisible meshes. Call `computeBoundingSphere` on each part.
- [ ] **Step 4: Run** `npx vitest run src/render && npm run typecheck`. Expected: PASS. Fix any test that finds a parked car by its object name.
- [ ] **Step 5: Commit** `perf: draw parked cars as instances (#117)`.

### Task 4: Blocked cars wait or pass

**Files:**
- Modify: `src/contracts.ts` (`ActorDetour`), `src/world/actors.ts`, `src/world/actor-schedules.ts` (exports only)
- Test: `src/world/actors.test.ts`

**Interfaces (produces):**

```ts
export type ActorDetour = { readonly kind: 'turn-back' }
  | { readonly kind: 'offset'; readonly lateralM: number }
  | { readonly kind: 'wait' }
  /** Move to the other lane and back round a stopped learner, only within this stretch of the route. */
  | { readonly kind: 'pass'; readonly lateralM: number; readonly betweenM: readonly [fromM: number, toM: number] };
// actors.ts
export const PASS_STANDOFF_M = 7;
// actor-schedules.ts
export const waitDetour: ActorDetour;
export const passDetour: (lateralM: number, betweenM: readonly [number, number]) => ActorDetour;
```

**Rules:**
- `wait`: never takes a detour, never sets `finished` before the path end, and carries on when clear. This holds for a learner, another actor and a give-way, whatever the time held.
- `pass`: as `wait`, and in addition, once held by a stopped learner for `BLOCKED_WAIT_S` inside `betweenM`, it takes a passing path if that path is clear.
- A `pass` car inside `betweenM` stops `PASS_STANDOFF_M` further back than others, because an 8 m lane change cannot clear a car 1 m ahead.
- The passing path is `stepAsidePath` with a new `StepAside` kind `'pass'` and a hold that ends once the car's tail is 1 m past the learner's far end. It must end before `betweenM[1]`.
- **Clear** means that the car's box, swept along the whole passing path to where it is back in lane, meets neither the learner, nor any other visible actor's box from now until (passing time + 2 s) at that actor's cruise speed along its own path.
- A passing car held part-way waits where it is. It may pass again later, using `routeOffsetOf`.

- [ ] **Step 1: Write failing tests** on a straight 120 m two-lane path (right lane x = 0.3, left lane x = -2.6, travel -Z), with a stationary learner from `poseLearner`:

```ts
it('wait: holds behind a stopped learner for 60 s, never turning back or vanishing');
it('wait: carries on within 3 s once the learner leaves');
it('pass: goes round a learner stopped in its lane and returns to x = 0.3 +/- 0.05');
it('pass: never touches the learner, for sedan and cuv learners at x = 0.3, 0 and -0.3');
it('pass: waits while a learner stands across both lanes (x = -1.15)');
it('pass: waits for a car coming up from behind in the other lane, then goes');
it('pass: waits when the learner is outside betweenM, or too near its end to get back in lane');
it('pass: a creeping learner (0.5 m/s) is never passed and never causes a turn-back');
```

Each asserts the z of the car never increases, using `actorPoses` at every 1/120 s step.

- [ ] **Step 2: Run** `npx vitest run src/world/actors.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** in Rule 5 of `advanceActor`, before the `cursor.detour !== null` early finish. Leave the code paths for `turn-back` and `offset` untouched.
- [ ] **Step 4: Run** `npx vitest run src/world && npm run typecheck`. Expected: PASS, with no change to any existing expectation.
- [ ] **Step 5: Commit** `feat: blocked cars can wait or pass (#117)`.

### Task 5: The street's plan and lesson 9's start

**Files:**
- Create: `src/world/maps/oneWay.ts`, `src/world/maps/oneWay.test.ts`
- Modify: `src/world/maps/index.ts`, `src/world/maps/layout.ts` (art union), `src/world/environments.ts`, `src/world/colliders.ts` (drop the `roadside` entry), `src/lessons/scenarios.ts` (lesson 9), `src/ui/attempt-summary.ts`, `src/messages.ts`
- Test: also `src/world/environments.test.ts`, `src/world/world-elements.test.ts`, `src/world/maps/layout-wiring.test.ts`, `src/render/preview.test.ts`, `src/lessons/scenarios.test.ts`, `src/ui/attempt-summary.test.ts`

**Interfaces (produces):**

```ts
export const oneWayStreet = {
  kerbX: 4.05, laneLineX: -1.15, leftLaneX: -2.6, rightLaneX: 0.3, bayX: [1.75, 4.05],
  playZ: [-50, 50], lessonZ: [-15.5, 15.5], zebraZ: -26, zebraHalfWidthM: 1.5,
  exitStreetZ: [-40, -35], returnStreetZ: [36, 41], backLaneX: [24, 29],
} as const;
export const oneWayLayout: MapLayout; // id 'roadside', ownLessonBays: true
```

`LayoutSolid['art']` gains `'pole' | 'stall' | 'cafe' | 'bin' | 'sign'`.

**Plan values:**
- `environmentDimensions.roadside = [76, 8, 120]`. Spawn: x = 0.3, z = 30, yaw 0.
- Buildings: `roadside-house-l*` x -14..-8 over z -59.5..59.5; `roadside-block-*` x 8..22, z -33..34, fronts on both streets; `roadside-house-n*` and `-s*` close x 8..31 beyond the side streets; `roadside-house-e*` x 31..37 with `roadside-wall-school`. Main-street shop widths 3.6-5 m, heights 4.5-7.5 m.
- Boundaries: `roadside-end-north` and `roadside-end-south`, x -8..8, centred at z = -50.25 and 50.25, 0.25 m half depth, 2 m tall.
- Kerbs: 0.3 x 0.11 m, broken only at the side-street mouths; extra pieces are `roadside-curb-right-north`, `roadside-curb-right-south`, `roadside-curb-loop-*`.
- Kerbside furniture (poles, trees, bins, signs) x = +/-(4.4..4.95). Shopside furniture (stalls, café tables) |x| = 7.2..8. On the right between z = -15.5 and 15.5, only shopside furniture, so lesson sensors read as before.
- Walking lines to keep clear: x = 5.6 and x = -5.6, 0.31 m either side plus 0.5 m for stepping aside.
- Parking bays 6.4 x 2.3 m, centred at x = 2.9, and the three in the lesson area at z = -9, 0, 9. No bay within 6 m of a side-street mouth or 5 m of the zebra.
- Props: 6-8 parked cars (`roadside-parked-car-N`), at least two bays free, those in the lesson area `freeDriveOnly`; 8-14 motorbikes (`roadside-bike-N`) shopside.
- Lesson 9: `spawns(-0.3, -7.32, 0)` and `setup: region(-0.3, -7.3, 2, 2)`. If the witness or passing check needs it, x may move within -0.5..-0.1.

- [ ] **Step 1: Write `oneWay.test.ts`,** mirroring the structure of `twoWay.test.ts`:

```ts
it('keeps one unbroken right kerb through the lesson area with its face at x = 4.05');
it('drives the whole loop at full-lock turning circles', /* sedan and cuv: kinematicPathIsClear over manoeuvre() legs, four right turns */);
it('closes every edge: from a 0.5 m flood fill of points where a car body fits, starting at the spawn, no point lies outside the ground');
it('leaves at least two bays free and every parked car inside a bay');
it('has no free-drive prop in the lesson area during lessons');
it('keeps the right pavement clear nearer than x = 7.2 through the lesson area');
it('gives every solid and prop a history label other than the generic one');
it('drops parked cars and motorbikes, and keeps furniture, with obstacles off');
```

Add to `scenarios.test.ts`: lesson 9's spawn stands wholly right of x = -1.35, and lesson 4's definition is unchanged (snapshot its spawn, target, bounds and obstacles as literals).

- [ ] **Step 2: Run** `npx vitest run src/world/maps/oneWay.test.ts src/lessons`. Expected: FAIL.
- [ ] **Step 3: Implement** the plan, register it in `mapLayouts`, and add labels: `-(tree|pole|stall|cafe|bin|sign)-` patterns, `roadside-wall-school` to `obstacleSchoolFence`, `roadside-curb-` to `obstacleRoadsideCurb`. New messages: `obstaclePole: 'Cột điện'`, `obstacleStall: 'Sạp hàng'`, `obstacleCafe: 'Bàn ghế quán cà phê'`, `obstacleBin: 'Thùng rác'`, `obstacleSign: 'Biển báo'`.
- [ ] **Step 4: Update tests that pinned the old map:** dimensions, `hasObstacles('roadside')` now true, `layout-wiring.test.ts` (use `prototypeSpawn` through the real garage instead), and `preview.test.ts:752` (drive into `roadside-block-*` at x = 8 instead of the fence).
- [ ] **Step 5: Run** `npx vitest run src && npm run typecheck`. Expected: PASS except the roadside cases in `assets.test.mjs` and `generate-assets.test.mjs`, which wait for Task 7, and the roadside traffic cases, which wait for Task 6. List any other failure and fix it.
- [ ] **Step 6: Commit** `feat: plan the one-way street and move lesson 9's start (#117)`.

### Task 6: Street traffic

**Files:**
- Modify: `src/world/actor-schedules.ts`, `src/lessons/scenarios.ts` (lesson 9 car detour)
- Test: `src/world/maps/oneWay.test.ts`, the `actor-schedules*.test.ts` files

**Interfaces:** consumes `waitDetour`, `passDetour` and `oneWayStreet`.

| Actor id | Route | Behaviour |
|---|---|---|
| `car-roadside-left` (sedan) | x = -2.6, z 59.5 to -59.5 | pass, `lateralM` -2.9 |
| `car-roadside-right` (cuv) | x = 0.3, z 59.5 to -59.5 | pass, `lateralM` 2.9 |
| `car-roadside-loop` (sedan) | x = 0.3 from z = 59.5, round the loop, then out at z = -59.5 | wait; `giveWayM` from its line in the return street to z = 25 |
| `ped-roadside-left` | x = -5.6, z 45 to -45 | along, steps away from the kerb |
| `ped-roadside-right` | x = 5.6, z 33 to -33 | along, steps away from the kerb |
| `ped-roadside-zebra` | z = -26, x = -5.6 to 7.5, ending at a shop door | crossing |
| `ped-roadside-block` | round the block on its pavements | along; crosses nothing |

- `betweenM` for both pass cars covers z = 34 to -33, so no pass overlaps a side-street mouth. It also ends before the zebra: use z = 34 to -20.
- All cars cruise at `ROADSIDE_CAR_MPS`. The loop car's period is at least 90 s. Choose starts so that no more than five actors are ever due together.
- Compute each walker's `roomM` from the plan, as the comment above `ambientSchedules` describes.
- Lesson 9's `car-stage5-behind` changes from `turnBackDetour` to `waitDetour`. Its path and trigger stay.

- [ ] **Step 1: Write failing tests** in `oneWay.test.ts`, reusing the `simulate` pattern from `twoWay.test.ts`:

```ts
it('sweeps every actor along its path without touching a solid, a parked car or a kerb it should not cross', /* leave out `boundary` boxes: traffic drives through them */);
it('never moves a car against the one-way direction', /* 600 s; learner at: away, spawn, x = -1.15 z = 0, mid exit street, back lane, spawn facing +Z */);
it('has no overlap or contact in those same runs');
it('keeps flowing with the learner parked at the spawn: every car finishes a run in each 240 s');
it('never jams with the learner away: each actor completes at least 3 runs in 600 s');
it('gives way at the rejoin: at every meeting offset from -8 to 8 s in 0.5 s steps, no overlap and all cars finish');
it('lets both lesson cars pass a learner at the lesson 4 and lesson 9 spawns, sedan and cuv');
```

"Against the direction" means that a step's displacement has a negative dot product with the one-way direction of the street the car is on.

- [ ] **Step 2: Run** `npx vitest run src/world/maps/oneWay.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the table. In the shared `actor-schedules*.test.ts` files, replace old roadside ids and coordinates. Cases that pin `turn-back` with `car-roadside-a` move to the garage car, which still turns back.
- [ ] **Step 4: Run** `npx vitest run src && npm run typecheck`. Expected: PASS except the two asset test files from Task 5.
- [ ] **Step 5: Commit** `feat: one-way traffic and walkers for the street (#117)`.

### Task 7: The street's art

**Files:**
- Create: `tools/asset-designs/oneWay.mjs`
- Modify: `tools/generate-assets.mjs` (`layoutAuthors.roadside`), `tools/asset-designs/environments.mjs` (remove the roadside branch; it now draws only the garage), `tools/asset-designs/palette.mjs`
- Test: `src/world/generate-assets.test.mjs`, `src/world/assets.test.mjs`

**Interfaces:** `authorOneWay(writer, layout: MapLayout, options?: { pedestrians?: boolean }): void`. Move `shopFront`, `shopSign` and `balcony` from `twoWay.mjs` into `tools/asset-designs/shop-houses.mjs` with an added `face` argument, so both streets share them.

**What it draws:**
- `Ground`, `StreetSurface`, `ParkingMarkings` (only the three bays in the lesson area), `RoadMarkings` under root (everything else painted), and `WallsAndCurbs` with one merged mesh per art class, plus the motorbike template.
- Markings: dashed white line at x = -1.15 broken at the zebra, arrows every 25 m in each lane and on the loop, zebra at z = -26, bay outlines, drain covers by the kerbs.
- Signs: a blue one-way sign at z = 33 and z = -31 on the right; red no-entry signs that a driver going the wrong way sees head-on, at the north end of the main street, at the exit street's far end and where the return street meets the main street.
- Main street and the block's west fronts: full shop-houses. Everything else: walls, coping, one door and two windows. Poles carry drooping three-segment cables. Lamp faces use the existing unlit lamp colour.
- Low plain roofs fill the ground from x = -38 to -14.

- [ ] **Step 1: Write failing tests:** triangles at most 30,000; draw meshes at most 16; every part stays inside its solid plus `DECOR_MAX_M`; `two-way` GLB bytes are unchanged after the move (compare SHA-256 with the value in `docs/asset-pipeline.md`); the garage GLB hash is unchanged.
- [ ] **Step 2: Run** `npx vitest run src/world/generate-assets.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** If triangles exceed 28,000, cut in this order: balcony bars, goods crates, pavement joints.
- [ ] **Step 4: Run** `npx vitest run src/world`. Expected: PASS, except the "checked-in GLBs in sync" case for `roadside`, which must fail until Task 9. That one failure is expected; no other is.
- [ ] **Step 5: Generate and review the candidate** in the session scratchpad, never the repository. Update `actorsAtS.roadside` in `environment-review.spec.ts` to the busiest moment found in Task 6, and add `reviewPoses` to the layout at the spawn, the zebra, each loop street and the lesson area.

```powershell
npm run assets:generate -- --environment roadside --out <scratchpad>\street
npm run assets:check -- --environment roadside --candidate <scratchpad>\street
npm run assets:review -- --environment roadside --candidate <scratchpad>\street --out <scratchpad>\street-review
```

Expected: checks pass, and the worst main pass is at most 100 calls. Look at every capture and fix what looks wrong before going on.

- [ ] **Step 6: Commit** `feat: draw the one-way street (#117)`.

### Task 8: Street sounds

**Files:**
- Create: `src/audio/voices/street.ts`
- Modify: `src/audio/ambience-model.ts`, `src/audio/ambience.ts`, `src/audio/mix.ts`, `src/audio/voices/beds.ts`
- Test: `src/audio/ambience-model.test.ts`, `src/audio/ambience.test.ts`, `src/audio/voices/ambience-oneshots.test.ts`, `src/audio/models.test.ts`

**Interfaces (produces):**

```ts
// AmbienceLevels gains traffic; BedKind gains 'traffic'
// OneShotPlan gains horns, motorbikes, vendor: GapRange; AmbienceOneShots gains horn, motorbike, vendor
export const synthHorn: AmbienceOneShot; export const synthMotorbike: AmbienceOneShot; export const synthVendor: AmbienceOneShot;
// mix.ts, all added to VOICE_PEAKS
TRAFFIC_PEAK_GAIN = 0.03; HORN_PEAK_GAIN = 0.02; MOTORBIKE_PEAK_GAIN = 0.03; VENDOR_PEAK_GAIN = 0.02;
```

| `roadside` only | Daybreak and sunset | Daytime, noon, afternoon | Night |
|---|---|---|---|
| `traffic` level | 0.7 | 1 | 0.35 |
| `market` level | 1; 0.3 in heavy rain or storm | the same | 0 |
| `horns` gap, s | 25-70 | 25-70 | 90-180 |
| `motorbikes` gap, s | 12-35; 40-90 in heavy rain or storm | the same | 40-90 |
| `vendor` gap, s | 45-110, only when `rainStrength` is 0 | the same | none |

- [ ] **Step 1: Write failing tests:** the table above as an `it.each`; all new values are 0 or null on the other five maps; `two-way` market levels are unchanged; each new voice stays at or under its peak and ends by itself; `silence()` stops scheduling them.
- [ ] **Step 2: Run** `npx vitest run src/audio`. Expected: FAIL.
- [ ] **Step 3: Implement.** Traffic is low-passed noise near 250 Hz with a slow gain swell. The horn is two short square-ish tones through `kit.burst`. The motorbike is a 1.8 s rise and fall in level and pitch. The vendor is one fixed three-note gliding phrase, with no words.
- [ ] **Step 4: Run** `npx vitest run src/audio && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: street ambience for Đường 1 chiều (#117)`.

### Task 9: Approval, promotion and documents

**Files:**
- Modify: `public/assets/environments/roadside.glb`, `docs/asset-pipeline.md`, `docs/phase-8-asset-catalog.md`, `README.md`, `docs/images/maps/`

- [ ] **Step 1: Send the user** the review captures, the SHA-256, triangle count, bytes and worst draw calls. **Stop and wait for their approval.** If they ask for changes, go back to Task 7 step 3.
- [ ] **Step 2: Promote.** Run `node tools\generate-assets.mjs` and confirm that the public `roadside.glb` hash equals the approved one and `git status` shows no other GLB changed.
- [ ] **Step 3: Run** `npm run assets:check` and `npx vitest run`. Expected: PASS with no exceptions left.
- [ ] **Step 4: Update the documents:** the promoted hash and metrics, the map's name and description, and an overview and a driver capture in `docs/images/maps/`.
- [ ] **Step 5: Commit** `feat: promote the one-way street GLB (#117)`.

### Task 10: Check in the browser and open the pull request

**Files:**
- Modify: `tests/browser/maps.spec.ts`, `tests/browser/phase-8-assets.spec.ts`

- [ ] **Step 1: Add browser tests:** the street loads from the menu under its new name within 100 main-pass calls, looking down the full street as well as at the spawn; driving over the north end shows `Hết khu vực lái`. Drive there from a scripted pose, waiting with the helpers in `tests/browser/frames.ts`.
- [ ] **Step 2: Run the affected specs** with installed Chrome: `maps`, `phase-5`, `phase-8-assets`, `weather`, `npc-headlights`, and lessons 4 and 9 of `lesson-completion` for both vehicles. Expected: PASS. Compare any failure with `main` before chasing it; the side-mirror test in `driving.spec.ts` fails locally on `main` too.
- [ ] **Step 3: Drive it in the app:** one lap of the loop, a stop across both lanes, a stop in the back street, obstacles off, and night with heavy rain. Note anything odd and fix it.
- [ ] **Step 4: Run** `npm run test:affected -- --dry-run`, `npm run typecheck` and `npm run build`. Expected: PASS. If `test:affected` cannot run inside a worktree, say so in the pull request.
- [ ] **Step 5: Ask the user** to listen to the street by day and by night, and adjust the new peaks in `mix.ts` if they ask.
- [ ] **Step 6: Commit, then ask the user** before pushing and opening the pull request: "Part of #117", label `full-tests`, images linked by commit-pinned absolute URLs, and a note about the overlap with pull request #125.
