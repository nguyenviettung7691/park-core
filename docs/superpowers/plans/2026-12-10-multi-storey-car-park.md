# Multi-Storey Car Park Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a sixth free-drive map, `carpark`: a small three-level car park with straight 1:8 ramps, tight one-way aisles and angled bays. Make colliders, sensors, cameras, actors, props, routes and parking regions work on tilted ground and on more than one floor.

**Architecture:** `ColliderBox`/`LayoutSolid` gain an optional `pitchRad`. One pure module (`src/world/oriented-box.ts`) owns box rotation, ray-versus-oriented-box and "ground surface at (x, z)" queries. Every box consumer uses it. Data that was 2-D (props, actor paths, routes) gains an optional height. Absent means 0, so the five existing maps stay value- and byte-identical. The `carpark` layout follows the #52 pattern: one TypeScript layout feeds the generator's art and the runtime colliders.

**Tech Stack:** TypeScript 7, Three.js 0.187, cannon-es 0.20, Vitest 5, Playwright 1.64, Node generator scripts (`tools/*.mjs`, importing `src/**/*.ts` by explicit `.ts` path).

**Spec:** `docs/superpowers/specs/2026-12-10-multi-storey-car-park-design.md` (sub-issue #53 of #44). Read it first. The #52 plan (`docs/superpowers/plans/2026-12-09-new-maps-alley-two-way-park.md`) shows the layout-map, candidate and promotion mechanics this plan reuses.

## Global Constraints

- Existing GLBs stay byte-identical: garage `dde9f7489ae433dd00cc1644d0fe011a0cafa2aaae638c50b063d5f630eb93cc`, roadside `9811f1e7c5d9a36a543d2597b984e6e87bd2186033fb00d3b90815f8950a6eed`, alley `65705eb60c584402fa420fc43265c065a8ea84d50f41dba96f00a0c92905ea51`, two-way `70a0afabbafb7ea2315bd54fc5954c955c7affab0dfdfed79ec8fe296aadd845`, park `d1f19a819542f25ad83d09f86bd5955e1fc4f2b054d3a01fcfec1bfe58c9bb7b`. Their colliders, layouts, scenarios and ambient schedules are value-identical: no existing data spells out `pitchRad`, `y` or `floorY`.
- `pitchRad` convention: `q = yaw(yawRad) * pitch(pitchRad)`. The box is pitched about its local X, then yawed about world Y. Positive pitch raises the box's local −Z end. Yaw 0 faces −Z.
- `pitchRad` is allowed only on `ground` and `obstacle`. A non-zero pitch on `curb`/`wheel-stop` throws `Error('Pitched edge collider: <id>')`.
- No `curb` or `wheel-stop` colliders above L0 or on ramps (tyre-edge code is flat-only: `lowestEdgeBottomY` in `src/vehicle/rig.ts`).
- `carpark`: dimensions `[36, 8, 40]` (starting value, Task 4 may refine within 40 x 10 x 44; refined to `[36, 8, 44]`). Floors: L0 top y = 0, L1 top y = 2.8, L2 (open roof) top y = 5.6. Slabs 0.25 m thick. Ramp grade 1:8 or gentler, ramp lane about 3.6 m between parapets, aisles 4.0–4.5 m, angled bays 60° or 45° and about 2.5 x 5.0 m, parapets 1.0–1.1 m.
- No change to vehicle profiles, creep (`CREEP_MAX_ACCEL_MPS2 = 0.5`), drive force or brakes. No hill-hold.
- Body contact with any static body, ground included, stays a contact (`contactStop` / `collision`).
- Same-floor rules: a parking region counts only when `|vehicle ground-contact y − region.centerM[1]| ≤ 0.5`, where ground-contact y = `pose.positionM[1] − profile.centerOfMassHeightM`. An actor reacts to the learner only when `floorY − 0.5 ≤ learnerY ≤ floorY + 1.5`, where `learnerY` is the mean y of `LearnerState.footprint` (body-centre height, about floor + 0.5–0.6).
- Gates: ≤30,000 triangles per environment GLB, ≤5,000,000 bytes per vehicle+environment pair, ≤100 sandbox main-pass draw calls.
- Root `carpark asset`. `Ground` at y = −0.12 spanning the map (the L0 slab). `ParkingMarkings`, `WallsAndCurbs`, hidden `PedestrianTemplate`, `WallsAndCurbs/PropTemplates` as the placements need. No garage-only nodes.
- Art original, CC-BY-NC-4.0, flat-shaded vertex colours from `palette.mjs`, deterministic.
- `carpark` is a **candidate** until the developer approves it. It is in `CANDIDATE_ENVIRONMENT_IDS`, not `PROMOTED_ENVIRONMENT_IDS`, and not written to `public/` before Task 7.
- UI copy: map label `mapCarpark: 'Bãi đỗ xe nhiều tầng'`, menu position after `park`.
- Commits reference `#53` and end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. PR "Closes #53 · Part of #44"; PR-body images use absolute commit-pinned `?raw=true` URLs.

## Review Focus

1. **Car on L0 under an L1 bay**: with the footprint inside the L1 region in plan, parking reports not contained. Test in Task 3.
2. **Pedestrian on the roof above the learner on L0**: the actor must not brake for or "hit" a learner two floors down. Test in Task 3.
3. **Sensors at a ramp foot and on a ramp crest**: every sensor stays `clear` while a parapet beside the ramp still reports. Test in Task 2.
4. **Chase camera reversing under a slab or on a ramp**: the camera stays below the ceiling slab and isn't pulled in by the ramp it stands on. Test in Task 2.
5. **Driving onto/off every ramp join in both directions** (down as well as up), both vehicles: all wheels keep contact and there's no body contact with ground. Test in Task 4 (ramp sweep on the real layout) on top of Task 1b's synthetic proof.

---

### Task 1: Tilted boxes: shared math, physics bodies and consumers

**Files:**
- Create: `src/world/oriented-box.ts`, `src/world/oriented-box.test.ts`
- Modify: `src/runtime-types.ts` (`ColliderBox.pitchRad?: number`), `src/world/maps/layout.ts` (`LayoutSolid.pitchRad?: number`; `kind` += `'ground'`; `art` += `'slab' | 'ramp' | 'pillar' | 'parapet'`), `src/world/colliders.ts` (`addColliderBoxes` quaternion via `boxQuaternion`; pitched-edge validation in `addColliderBoxes` and `layoutColliders`), `src/views/cameras.ts` (`rayBoxDistance` delegates to the shared function), `src/sensors/actor-rays.ts` (same), `tools/asset-designs/layout-art.mjs` (`toWorld`, `localBox` honour `pitchRad`)
- Test: `src/world/colliders.test.ts` (or the existing colliders test file), `src/sensors/actor-rays.test.ts`

**Interfaces:**
- Produces (`src/world/oriented-box.ts`, no `three`/`cannon` imports so tools can import it):
  - `export interface OrientedBox { readonly centerM: Vec3Data; readonly halfExtentsM: Vec3Data; readonly yawRad: number; readonly pitchRad?: number }`
  - `export function boxQuaternion(yawRad: number, pitchRad = 0): readonly [x: number, y: number, z: number, w: number]`
  - `export function toBoxLocal(box: OrientedBox, point: Vec3Data): Vec3Data` and `toBoxWorld(box, local): Vec3Data`
  - `export function rayOrientedBoxDistance(from: Vec3Data, direction: Vec3Data, maxM: number, box: OrientedBox): number | null`: 3-D slab test in the box frame. `direction` is any non-zero vector. Distance is along the normalised direction. A ray starting inside returns 0.
  - `export function topSurfaceY(box: OrientedBox, x: number, z: number): number | null` and `bottomSurfaceY(box, x, z): number | null`: height of the box's local +Y / −Y face at plan point (x, z), or null when (x, z) is outside that face's plan projection.
  - `export function groundBelow(boxes: readonly ColliderBox[], x: number, y: number, z: number): number | null`: highest `topSurfaceY` of `ground` boxes that is ≤ y + 0.05.
  - `export function ceilingAbove(boxes: readonly ColliderBox[], x: number, y: number, z: number): number | null`: lowest `bottomSurfaceY` of `ground` boxes that is > y.

- [ ] **Step 1: Write failing tests** in `oriented-box.test.ts`:
  - `boxQuaternion(0, 0)` equals `[0, 0, 0, 1]`. For `boxQuaternion(0.7, 0)`, the components equal `[0, sin(0.35), 0, cos(0.35)]` to 1e-12.
  - Pitch sign: with box `{ centerM: [0, 0, 0], halfExtentsM: [2, 0.1, 10], yawRad: 0, pitchRad: Math.atan(1/8) }`, `topSurfaceY(box, 0, -8) > topSurfaceY(box, 0, 8)`. Each is within 1e-9 of `±8/8 + 0.1/cos(atan(1/8))`, sign per end.
  - Yaw then pitch: the same box with `yawRad: -Math.PI/2`: the raised end is at +X (`topSurfaceY(box, 8, 0) > topSurfaceY(box, -8, 0)`).
  - `rayOrientedBoxDistance` on a pitched box: a downward ray from `[0, 5, 0]` hits at `5 − topSurfaceY(box, 0, 0)` within 1e-9. A ray missing beside the box returns null. A ray from inside returns 0. A ray shorter than the gap returns null.
  - **Zero-pitch equivalence:** for 200 deterministic pseudo-random rays/boxes (seeded LCG in the test), `rayOrientedBoxDistance` equals the old camera `rayBoxDistance` (copy the old implementation into the test as the oracle) within 1e-9.
  - `groundBelow`/`ceilingAbove` on `[L0 slab top 0, L1 slab top 2.8 thickness 0.25]` at `(0, 0.5, 0)` give `0` and `2.55`. At `(0, 3.3, 0)` they give `2.8` and `null`.
- [ ] **Step 2: Write failing wiring tests:**
  - `addColliderBoxes` on a box with `yawRad: 0.3, pitchRad: 0.12`: the body quaternion equals `boxQuaternion(0.3, 0.12)` within 1e-9.
  - A `curb` with `pitchRad: 0.1` throws `Pitched edge collider: <id>`.
  - For each existing environment id, `collidersForEnvironment(id)` contains no `pitchRad` key (`'pitchRad' in box === false`). This pins value-identity.
  - The existing `actor-rays` and camera tests still pass unchanged.
- [ ] **Step 3: Run** `npx vitest run src/world/oriented-box.test.ts src/world src/sensors src/views`. Expect FAIL.
- [ ] **Step 4: Implement** the module and switch the consumers. `actor-rays.ts` keeps its exported signature (`ActorBox` has no pitch). `layoutColliders` copies `pitchRad` only when the solid defines it. `layout-art.mjs` `toWorld` applies yaw then pitch exactly as `toBoxWorld`.
- [ ] **Step 5: Run** `npm run typecheck && npx vitest run && npm run assets:check`. Expect PASS, with all five hashes unchanged.
- [ ] **Step 6: Commit** `feat(world): tilted collider boxes with shared oriented-box math (#53)`.

---

### Task 1b: Ramp physics proof on a synthetic ramp (test-only gate)

**Files:**
- Create: `src/vehicle/ramp.test.ts`, `src/vehicle/ramp-test-world.ts` (test helper)

**Interfaces:**
- Produces: `export function rampTestBoxes(options: { gradeRise: number; rampLengthM: number; riseM: number }): readonly ColliderBox[]`. Returns an L0 slab, one straight ramp along −Z pitched by `atan(gradeRise)` whose top surface meets L0 at its +Z end and the upper slab top at its −Z end, the upper slab at `riseM` (0.25 thick), and parapet obstacles along both ramp sides 3.6 m apart. Task 4 copies the join convention: each ramp box overlaps the slab inside its thickness, and the top surfaces meet on the floor line.
- Consumes: Task 1, and the existing `createWorld`, `addColliderBoxes` and rig factory in `src/vehicle/rig.ts` (follow `src/vehicle/vehicle.test.ts` for how a headless rig is created, stepped and given an `InputFrame`).

- [ ] **Step 1: Write the tests.** Grade `1/8`, rise 2.8, both `profiles.sedan` and `profiles.cuv`:
  - `climbs from standstill`: spawn on L0 3 m before the ramp foot facing −Z, D, full throttle. Within 30 s simulated, chassis ground-contact y reaches ≥ 2.75 on the upper slab.
  - `holds in P` and `holds on parking brake`: placed mid-ramp, facing up and facing down. Displacement over 5 s is < 0.02 m.
  - `rolls back without throttle`: mid-ramp facing up, D, no brake or throttle. After 3 s, signed speed < 0 (creep can't hold 1:8).
  - `crosses joins smoothly` up and down at full throttle and at creep-with-brake descent: all four wheels report contact at every step. Peak |chassis pitch rate| ≤ 1.5x the flat-ground peak measured in the same test for the same input. No `onContact` event with any ground body.
  - `sensors ignore ground` is in Task 2, not here.
- [ ] **Step 2: Run** `npx vitest run src/vehicle/ramp.test.ts`. If `climbs` fails for the sedan at 1/8, retry at 1/9, then 1/10. **Record the passing grade as `RAMP_GRADE` in `ramp-test-world.ts`** for Task 4. If a join test fails, fix the join geometry in `rampTestBoxes`, not the rig. Escalate to the developer only if no grade ≥ 1/10 passes.
- [ ] **Step 3: Commit** `test(vehicle): ramp climb, hold and join proof on tilted ground (#53)`.

---

### Task 2: Ground-aware sensors, camera, overhead inset and overlays

**Files:**
- Modify: `src/world/colliders.ts` (`ColliderCleanup.groundBodies: ReadonlySet<CANNON.Body>`), `src/render/preview.ts` (sensors' `ignored` = wheel-stop ∪ ground bodies; pass collider boxes to the views for overhead and overlays), `src/views/cameras.ts` (`closestChaseHit` includes ground boxes above the car; overhead near plane), `src/views/trajectory.ts` / the trajectory drawing in `cameras.ts:178,192` (points at `groundBelow + 0.03`), `src/render/lesson-scene.ts` (region meshes at `centerM[1] + current offset`)
- Test: `src/sensors/proximity.test.ts`, `src/views/cameras.test.ts`, `src/views/trajectory.test.ts`, `src/render/lesson-scene.test.ts`

**Interfaces:**
- Consumes: `groundBelow`, `ceilingAbove`, `rayOrientedBoxDistance` (Task 1); `rampTestBoxes` (Task 1b).
- Produces (`cameras.ts`, exported for tests):
  - `export function chaseOccluders(boxes: readonly ColliderBox[], car: Vec3Data): readonly ColliderBox[]`: every non-ground box, plus ground boxes whose `bottomSurfaceY` at the car's (x, z) is > `car[1]`. A ground box that doesn't cover the car's (x, z) is included only when its lowest point (min over its 8 corners) is > `car[1]`.
  - `export function overheadNearM(boxes: readonly ColliderBox[], car: Vec3Data, footprint: readonly Vec3Data[] = [], heightAboveM = 20): number`: takes the lowest `ceilingAbove` over the car's centre and its `footprint` corners (a pitched ramp overhead dips lowest over one end) and cuts 0.4 m below it, under the art-only ceiling beams: `heightAboveM − (lowestCeiling − y) + 0.4`; 0.1 when nothing is above. Never below 0.1. (Ruling R11; the first draft cut 0.05 m above the ceiling over the centre only.)
- Garage keeps its `OVERHEAD_EXCLUDED_LAYER` ceiling. Its colliders have no ground above the car, so `overheadNearM` returns 0.1 there (unchanged).

- [ ] **Step 1: Write failing tests:**
  - proximity: car on L0 of `rampTestBoxes`, facing the ramp foot 1.0 m away. All ten readings are `clear`. Moved sideways so a parapet is 0.4 m from a front corner sensor, that sensor reads non-`clear`. Same on the ramp crest, pitched.
  - cameras: `chaseOccluders` with the car on L0 under the L1 slab includes the slab. With the car on the ramp it excludes the ramp. On a flat map it returns exactly the non-ground boxes.
  - cameras: `overheadNearM` on L0 under an L1 slab (bottom 2.55, car y 0.6) equals `20 − 1.95 + 0.4`. On the roof it equals 0.1.
  - trajectory: points sampled over L1 are drawn at y = 2.83. On flat maps they're at 0.03 exactly as before.
  - lesson-scene: a region with `centerM[1] = 2.8` produces a mesh at `y = 2.8 + 0.015`. Existing regions stay at 0.015.
- [ ] **Step 2: Run** the four test files. Expect FAIL.
- [ ] **Step 3: Implement.** In `preview.ts`, update the overhead camera's `near` and `updateProjectionMatrix()` each overhead render from `overheadNearM`.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run`. Expect PASS.
- [ ] **Step 5: Commit** `feat(views): sensors skip ground; camera, overhead and overlays follow floors (#53)`.

---

### Task 3: Floor heights for props, actors, routes and parking regions

**Files:**
- Modify: `src/world/props.ts` (`PropPlacement.y?: number`; `propColliders` centre y = `(y ?? 0) + halfExtents[1]`), `src/render/props-scene.ts` (instances and parked cars at `y ?? 0`), `src/contracts.ts` (`ActorDefinition.floorY?: number`), `src/world/actor-schedules.ts` (`pedestrian(id, path, detour, floorY?)`, `car(…, floorY?)`; pass through only when given), `src/world/actors.ts` (`actorPoses`/`actorBoxes` y = `(floorY ?? 0) + halfExtents[1]`; learner ignored per the same-floor rule, applied where `stepActors` reads `learner`), `src/lessons/parking.ts` (`containedInTarget` same-floor rule), `src/world/maps/layout.ts` (`export type RoutePoint = readonly [x: number, z: number, y?: number]`; `route: readonly RoutePoint[]`; `parkingSpots` unchanged type), `src/world/maps/layout-test-utils.ts` (floor-aware sweep, roof clearance)
- Test: `src/world/props.test.ts`, `src/world/actors.test.ts`, `src/lessons/parking.test.ts`, `src/world/maps/layout-wiring.test.ts`

**Interfaces:**
- Produces (`layout-test-utils.ts`):
  - `routeSamples(route: readonly RoutePoint[], stepM)` yields `{ x, z, y, yawRad }`, with y interpolated linearly (absent = 0).
  - `routeIsClear(layout, profile, stepM = 0.25)`: as today, but tests only non-ground, non-curb colliders whose vertical extent overlaps `[y + 0.15, y + profile.bodySizeM[1]]`. Pitched obstacles use their 8-corner vertical extent.
  - `export function roofClearanceM(layout: MapLayout, profile: VehicleProfile, stepM = 0.25): number`: the minimum over samples and footprint corners of `ceilingAbove(colliders, cx, y, cz) − (y + profile.bodySizeM[1])` (ignoring null).
  - `export function sameFloor(groundY: number, floorY: number): boolean` lives in `src/world/oriented-box.ts` (used by actors and parking): `floorY − 0.5 ≤ groundY ≤ floorY + 1.5`. Parking uses the stricter `|groundY − region.centerM[1]| ≤ 0.5` inline.
- Consumes: `ceilingAbove` (Task 1).

- [ ] **Step 1: Write failing tests:**
  - props: `propColliders([{ id: 'c1', kind: 'parked-car', x: 1, z: 2, y: 2.8, yawRad: 0 }])[0].centerM` equals `[1, 3.6, 2]`. Without `y`, the existing expectations are unchanged.
  - actors: an ambient pedestrian with `floorY: 5.6` walking across the learner's plan footprint while the learner is on L0 (footprint y 0.52): no braking and no contact reported. The same pedestrian with `floorY` absent brakes (existing behaviour). `actorBoxes` centre y = `5.6 + halfExtents[1]`.
  - parking: an L1 target `centerM: [0, 2.8, 0]`; a sedan at plan-inside pose with `positionM[1] = 0.52` is not contained. At `2.8 + 0.52` it is contained. All existing parking tests pass.
  - layout wiring: for the three existing layout maps, `routeIsClear` and `narrowest width` results equal the pre-change values (assert the numbers the current tests already pin).
- [ ] **Step 2: Run** the listed tests. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run && npm run assets:check`. Expect PASS, hashes unchanged.
- [ ] **Step 5: Commit** `feat(world): floor heights for props, actors, routes and parking regions (#53)`.

---

### Task 4: The `carpark` layout, colliders, actors and candidate art

**Files:**
- Create: `src/world/maps/carpark.ts`, `src/world/maps/carpark.test.ts`, `tools/asset-designs/carpark.mjs` (`authorCarpark(writer, layout, { pedestrians })`)
- Modify: `src/contracts.ts` (`EnvironmentId` += `'carpark'`), `src/world/environments.ts` (`MENU_ORDER.carpark = 5`, `environmentDimensions.carpark`; **not** in `PROMOTED_ENVIRONMENT_IDS`), `src/world/maps/index.ts`, `src/world/actor-schedules.ts` (`ambientSchedules.carpark`), `tools/generate-assets.mjs` (`CANDIDATE_ENVIRONMENT_IDS = ['carpark']`, dispatch), `tools/asset-designs/layout-art.mjs` (`slab`, `ramp`, `pillar`, `parapet` art), `src/world/generate-assets.test.mjs`, `src/world/assets.test.mjs`, `src/messages.ts` (`mapCarpark`, needed by the `Record` the menu uses)

**Interfaces:**
- Produces: `export const carparkLayout: MapLayout`. Its `solids` include the L1 and L2 slabs and the ramps as `kind: 'ground'` (ramps pitched), plus pillars, parapets, the stair/lift core and the entrance barrier housing as `obstacle`. Optional `export const CARPARK_FLOORS_Y = [0, 2.8, 5.6] as const`.
- Produces: `MapLayout.reviewPoses?: readonly { readonly id: string; readonly x: number; readonly y: number; readonly z: number; readonly yawRad: number }[]`. For carpark: `l0`, `ramp-1` (mid-ramp), `l1`, `ramp-2`, `l2`. Used by Task 6. `y` is floor/ramp surface height.
- Consumes: `RAMP_GRADE` and the join convention (Task 1b); `RoutePoint`, `roofClearanceM`, `routeIsClear` (Task 3); `pedestrian(…, floorY)` (Task 3).
- Layout intent (spec "The map"): the entrance and spawn are on L0, facing into a one-way loop. Ramps are stacked along one long side (or a switchback if it fits better), each with flat landings. Each floor has a loop with at least two 90° turns around pillars and angled bays on at least one side of each aisle. There are at most 3 `parked-car` props in total (draw-call budget), at floor `y`. `parkingSpots` holds at least 2 empty bays per floor with `centerM[1]` = that floor. The `route` runs entrance → L1 → L2 → back down to L0, as `RoutePoint`s with y. Ambient: one pedestrian on L0 (`floorY` absent), one on L2 (`floorY: 5.6`), period ≥ 30 s, no actor on a ramp.

- [ ] **Step 1: Write failing tests** in `carpark.test.ts`. Reuse the #52 checks (solids, props and spots inside the map, spawn clear, `routeIsClear` true for sedan and CUV, every spot clear and ≥ 2.4 x 5.0 m, actor paths inside and clear), plus:
  - for each floor y in `[0, 2.8, 5.6]`, `parkingSpots.filter(s => s.centerM[1] === y).length >= 2`, and at least half of all spots have `headingRad` not a multiple of π/2 (angled);
  - every ramp solid has `Math.tan(|pitchRad|) <= RAMP_GRADE + 1e-9`, and its top surface meets the lower and upper floor tops within 0.01 m at its ends;
  - `roofClearanceM(carparkLayout, profiles.cuv) >= 0.15`, and the same for the sedan;
  - no `curb`/`wheel-stop` collider has centre y > 0.2, and no pitched solid has kind other than `ground`/`obstacle`;
  - the narrowest clear width along the route is between 3.4 and 4.6 m;
  - **ramp sweep on the real layout** (Review Focus 5): for each ramp, the Task 1b `crosses joins smoothly` check, up and down, with the sedan and the CUV, against `collidersForEnvironment('carpark')`;
  - `generate-assets.test.mjs`: `buildGlb('carpark')` is deterministic, has the contract nodes, ≤30,000 triangles, and bytes + largest vehicle ≤5,000,000. The existing ids' hashes are unchanged. `assets.test.mjs`: it loads from candidate bytes, `PropTemplates` hidden.
- [ ] **Step 2: Run** `npx vitest run src/world src/vehicle`. Expect FAIL.
- [ ] **Step 3: Implement** the layout and the art. Slab, ramp and parapet art is drawn exactly at each solid's oriented box. Bay lines, floor numbers ("L1", "L2") and arrows go in `ParkingMarkings` at floor height + 0.005. Ceiling beams are visual only and stay ≥ CUV height + 0.15 above the floor.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run && npm run assets:check`. Expect PASS, with the five promoted hashes unchanged.
- [ ] **Step 5: Commit** `feat(maps): carpark layout, colliders, actors and candidate art (#53)`.

---

### Task 5: Map picker entry

**Files:**
- Modify: `src/ui/main-menu.ts` (if it lists labels explicitly), `src/messages.ts` (label from Task 4)
- Test: `src/ui/main-menu.test.ts`, `src/app.test.ts`, `src/storage/persistence.test.ts`

- [ ] **Step 1: Write failing tests:** `#free-drive-map` has 6 options ending with `carpark` / "Bãi đỗ xe nhiều tầng". Selecting it emits `select-free-drive-map` `carpark`. Free drive calls `loadSceneAssets('carpark', …)`. Stored `lastFreeDriveMap: 'carpark'` round-trips.
- [ ] **Step 2: Run** them. Expect FAIL (if Task 4 already made some pass, keep them as regression tests).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run`. Expect PASS.
- [ ] **Step 5: Commit** `feat(ui): multi-storey car park in the free-drive map picker (#53)`.

---

### Task 6: Candidate review, then STOP for approval

**Files:**
- Modify: `tests/browser/fixtures/phase-8.ts` (optional `pose=<reviewPose id>` query: spawn at `[x, y + comH, z]`, yaw. The settle runs on flat L0/L1/L2 poses. Mid-ramp poses are placed with brake + P, so the settle must not require zero velocity there. If it fails, capture ramps from a landing pose looking down the ramp instead), `tests/browser/environment-review.spec.ts` (for maps with `reviewPoses`, add `chase`, `driver` and `overhead` (inset) shots per pose; per-map sky colour for carpark `#b7c4cf` as the other new maps), `tools/asset-workflow.mjs` if the review needs it, `docs/asset-pipeline.md` (note per-floor captures)

- [ ] **Step 1:** Generate the candidate: `node tools/generate-assets.mjs --environment carpark --out <scratch>/cand`.
- [ ] **Step 2:** Run `npm run assets:review -- --environment carpark --candidate <scratch>/cand --out <scratch>/review-carpark`. Expect `report.json` `automated: "passed"`, main-pass draw calls ≤100 at every pose, zero page errors.
- [ ] **Step 3:** Drive the candidate in the built-in browser (free drive, CUV): up to L2 and back to L0. Note anything rough at the joins, and fix it in Task 4's files before review.
- [ ] **Step 4: Commit** `test(assets): carpark candidate review with per-floor captures (#53)`.
- [ ] **Step 5: Open the PR** ("Closes #53 · Part of #44") with the review page published and the candidate SHA-256, triangles, bytes and draw calls in the body. **STOP.** Don't write `carpark.glb` to `public/` until the developer approves the captures and the hash. If they ask for changes, fix in Task 4's files, regenerate and re-review.

---

### Task 7: Promotion (only after approval)

**Files:**
- Modify: `src/world/environments.ts` (`PROMOTED_ENVIRONMENT_IDS` += `'carpark'`), `tools/generate-assets.mjs` (`CANDIDATE_ENVIRONMENT_IDS = []`), `public/assets/environments/carpark.glb` (generated), `docs/asset-pipeline.md` (approval record: date, PR, SHA-256; the other five unchanged), `README.md` (maps list + `docs/images/maps/carpark.png`), `tests/browser/maps.spec.ts` (add `carpark`), CI/production checks that enumerate maps (as #52 did in `beff305`)

- [ ] **Step 1: Write failing e2e:** `maps.spec.ts` gains `carpark`: choose it, start free drive, check the canvas renders, there are no page errors, main-pass draw calls are ≤100, and a reload keeps it selected.
- [ ] **Step 2: Run** `npx playwright test maps.spec.ts`. Expect FAIL (404).
- [ ] **Step 3: Promote:** run `node tools/generate-assets.mjs` and confirm the public `carpark.glb` SHA-256 equals the approved hash.
- [ ] **Step 4: Run** `npm run build && npm run assets:check && npx vitest run && npx playwright test`. Expect all PASS, with the five earlier hashes unchanged.
- [ ] **Step 5: Commit** `feat(maps): promote approved multi-storey car park (#53)`, push, and update the PR. The developer says when to merge (merge commit).
