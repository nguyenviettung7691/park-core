# NPC Cars and Pedestrians Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** NPC cars look and move like the learner's car, and ambient pedestrians follow a yield-or-go rule: they step aside for a fast or close car and walk on confidently past a slow or distant one. Sub-issue #62, part of #44 item 4.

**Architecture:** Extend the existing deterministic actor world (`src/world/actors.ts`):
- per-definition car model and pedestrian yield data;
- a pure gap-decision module;
- ambient-only corner and weather speed caps;
- steer angle and indicator state in the actor poses.

The render side gets a dedicated NPC car factory: uniform scale, wheels, lamps and runtime headlamp panels. The second vehicle GLB is loaded alongside the learner's car. Lessons keep their pedestrian behaviour and car timing.

**Tech Stack:** TypeScript, three.js, Vitest (`npm test`), Playwright (`npm run test:browser`, CI `--grep @smoke`).

**Spec:** `docs/superpowers/specs/2026-12-12-npc-cars-pedestrians-design.md`

## Global Constraints

**Assets and lights**
- No GLB changes. The asset pipeline's candidate review is not involved.
- No new `SpotLight`/`PointLight`. NPC lamps are meshes only.

**Lessons**
- Lesson pedestrians are untouched. The new pedestrian rules run only when `schedule.kind === 'ambient'` and the definition has `yields`.
- Lesson cars keep their timing: no corner or weather caps. Every existing lesson scenario test must still pass. If the new car boxes shift one, retune that scenario's car path or entry, never the assertion.

**Car models and boxes**
- NPC car model is fixed per definition (`model`), never derived from the learner's car. Within each schedule, car actors alternate sedan, CUV, sedan… in entry order.
- NPC car actor half extents, `[mirrorWidthM/2, bodyHeight/2, bodyLength/2]`:
  - sedan `[1.02, 0.725, 2.3]`
  - CUV `[1.03, 0.81, 2.175]`

**Constants** (in `actors.ts` unless noted)

| Constant | Value |
|---|---|
| `YIELD_GAP_S` | 3 |
| `YIELD_CLOSE_M` | 2 |
| `GAP_LOOKAHEAD_M` | 2 |
| `LEARNER_SLOW_MPS` | 0.5 |
| `COMMITTED_PACE` | 1.3 |
| `STEP_ASIDE_HOLD_M` | 4 |
| `CORNER_LATERAL_MPS2` | 2 |
| `CORNER_MIN_MPS` | 1.5 |
| `COMFORT_DECEL_MPS2` | 2 |
| `STEER_MAX_RAD` | 35° (`35 * Math.PI / 180`) |
| `STEER_WINDOW_M` | 2 |
| `INDICATE_AHEAD_M` | 12 |
| `INDICATE_YAW_RAD` | 15° |
| `MAX_AMBIENT_ACTIVE` | 5 |
| `BLINK_HZ` (render) | 1.5 |

**Weather and lamps**
- Weather speed scale outside covered areas:
  - `light-rain`, `heavy-rain`, `fog` → 0.7
  - `storm` → 0.5
  - otherwise → 1
  - covered → 1
- Headlights on when either holds; and always when covered:
  - `timeOfDay ∈ {night, sunset, daybreak}`
  - `weather ∈ {fog, light-rain, heavy-rain, storm}`

**Behaviour and process**
- The actor world stays deterministic (same inputs give the same poses) and deadlock-free (every hold has a timeout).
- Before the PR: `npm test`, the full `npm run test:browser` (not just smoke), and `npm run build`.

## Review Focus

1. **Learner reversing towards a walker.** The sweep runs backwards, so the walker yields. *Task 3 test.*
2. **Learner stopped right beside a stepped-aside walker.** The walker walks on along the edge; no deadlock. *Task 4 test.*
3. **Learner parked on a crossing.** The walker waits, then walks around within `HELD_BY_LEARNER_MAX_S` + 3 s. It never turns back or vanishes before reaching the end. *Task 4 test.*
4. **Two NPC cars meeting at the two-way pinch.** One yields; both reach their path end; their boxes never overlap. *Task 5 test.*
5. **Learner on another floor of the car park.** It never makes a walker yield. *Task 3 test.*

---

### Task 1: Car models, true boxes, pedestrian yield data

**Files:**
- Modify: `src/contracts.ts` (`ActorDefinition`)
- Modify: `src/world/actor-schedules.ts` (`car()`, `pedestrian()`, lesson and ambient definitions keep working)
- Modify: `src/lessons/scenarios.ts` (lesson cars get models)
- Test: `src/world/actor-schedules.test.ts`

**Interfaces:**
- Produces, in `contracts.ts`:
  ```ts
  export type PedestrianYield =
    | { readonly kind: 'along'; readonly side: 'left' | 'right'; readonly lateralM: number }
    | { readonly kind: 'crossing' };
  // ActorDefinition gains:
  readonly model?: VehicleId;                        // cars only
  readonly yields?: readonly PedestrianYield[];      // ambient pedestrians: one per path segment
  ```
- Produces, in `actor-schedules.ts`:
  ```ts
  export const NPC_CAR_HALF_EXTENTS_M: Readonly<Record<VehicleId, Vec3Data>>; // derived from profiles
  export function car(id, path, cruiseMps, detour, options?: { floorY?: number; model?: VehicleId }): ActorDefinition; // model default 'sedan'
  export function pedestrian(id, path, detour, options?: { floorY?: number; yields?: readonly PedestrianYield[] }): ActorDefinition;
  ```
  Update every call site to the options form.

- [ ] **Step 1: Write the failing tests** in `actor-schedules.test.ts`:
  - `npc car boxes are the model's true size with mirrors`:
    - `NPC_CAR_HALF_EXTENTS_M.sedan` toEqual `[1.02, 0.725, 2.3]`
    - `.cuv` toEqual `[1.03, 0.81, 2.175]`
    - `car('car-x', path, 5, turnBackDetour, { model: 'cuv' }).halfExtentsM` equals the CUV value
  - `car models alternate sedan, cuv in entry order within every schedule`: for each ambient schedule and each lesson scenario, the car actors' `model` list equals `['sedan', 'cuv', 'sedan', …]` sliced to its length.
  - `pedestrian yields have one entry per path segment`: every definition with `yields` has `yields.length === path.length - 1`, and every `lateralM` is in `[0.4, 1.5]`.
- [ ] **Step 2: Run** `npx vitest run src/world/actor-schedules.test.ts`. Expect FAIL: `NPC_CAR_HALF_EXTENTS_M` is not exported.
- [ ] **Step 3: Implement.** Derive the extents from `profiles[id].mirrorWidthM / 2`, `bodySizeM[1] / 2`, `bodySizeM[2] / 2`. Assign models in schedule order. Remove `CAR_HALF_EXTENTS_M`.
- [ ] **Step 4: Run** `npm test`. Expect all unit tests to PASS.
  - The wider box may make a static-collider clearance or a lesson scenario test fail. Retune that actor's path, for example the two-way lane `z` values within the carriageway, and keep the assertion. Do not change map colliders or the parked row.
- [ ] **Step 5: Commit** `feat(npc): fixed car models with true-size boxes; pedestrian yield data (#62)`

### Task 2: Car motion: corner and weather speed, steer, indicators, brake lamps

**Files:**
- Modify: `src/world/actors.ts`
- Create: `src/world/npc-speed.ts` (pure helpers)
- Test: `src/world/npc-speed.test.ts`, `src/world/actors.test.ts`

**Interfaces:**
- Produces, in `npc-speed.ts`:
  ```ts
  export function weatherSpeedScale(weather: Weather, covered: boolean): number;
  /** Highest speed allowed at distanceM so the car can ease through every corner ahead. */
  export function cornerSpeedLimit(points: readonly GroundPoint[], cumulativeM: readonly number[],
    distanceM: number, cruiseMps: number): number;
  ```
- Produces, in `actors.ts`:
  - `createActorWorld(schedule, rules, options?: { forceTriggersAtS?: number; speedScaleAt?: (x: number, z: number, floorY: number) => number })`. The default for `speedScaleAt` is `() => 1`, and it is used for ambient cars only.
  - `ActorPose` gains `steerRad: number` (+ = left) and `indicator: Indicator`.

- [ ] **Step 1: Write the failing tests.**

  In `npc-speed.test.ts`:
  - `weatherSpeedScale`:
    - clear → 1
    - fog → 0.7
    - light-rain → 0.7
    - heavy-rain → 0.7
    - storm → 0.5
    - storm covered → 1
  - `cornerSpeedLimit`:
    - On a straight `[[0,0],[0,-40]]`, it returns cruise everywhere.
    - On `[[0,0],[0,-20],[20,-20]]` (a 90° corner at 20 m), at 19.9 m it returns ≤ `max(CORNER_MIN_MPS, …)` and < cruise 5.56.
    - At 0 m it returns cruise.
    - The value is non-increasing from 10 m to 20 m. That is the comfort-decel ramp: `v(d) = sqrt(vCorner² + 2·COMFORT_DECEL_MPS2·(cornerAt − d))`.
    - Corner radius approximation for a vertex of turn θ: `R = (min(adjacent segment lengths)/2) / tan(θ/2)`, `vCorner = max(CORNER_MIN_MPS, sqrt(CORNER_LATERAL_MPS2·R))`. Vertices with θ < 1° are ignored.

  In `actors.test.ts`:
  - `ambient car slows before a corner and lights brake lamps while easing`:
    - On the corner path, `braking` is true at some step before the vertex while the learner is far away.
    - The peak speed in the last 2 m before the vertex is < 5.56.
  - `ambient car speed scales by speedScaleAt`: with `speedScaleAt: () => 0.5` on a straight, the cruise reached is ≈ 2.78.
  - `lesson car ignores corner and weather caps`: the same corner path in a lesson schedule keeps the old speed profile. It reaches the vertex at cruise.
  - `pose steers into a corner and back`:
    - On the corner path, `steerRad > 0.1` within 1 m of a left-turn vertex.
    - It is 0 on straights more than `STEER_WINDOW_M` away.
    - `|steerRad| ≤ STEER_MAX_RAD` always.
    - The window is centred: yaw at `d+1` minus yaw at `d−1`, over 2 m. Then `atan(wheelbase·curvature)`, with wheelbase from `profiles[model]`.
  - `pose indicates before a turn`: `indicator === 'left'` from 12 m before a left vertex, and `'off'` on a straight with no turn within 12 m. Pedestrians are always `'off'`.
- [ ] **Step 2: Run** `npx vitest run src/world/npc-speed.test.ts src/world/actors.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.**
  - Ambient car target speed: `min(cruise · speedScaleAt(...), cornerSpeedLimit(...))`. Approach it at `ACCEL_MPS2.car` going up and `COMFORT_DECEL_MPS2` going down. Rule 1/1b braking still overrides with `CAR_DECEL_MPS2`.
  - `braking` in the cursor and pose = slowing (Rule 1/1b), or the speed fell this step.
  - Indicator: if the signed yaw change summed over the next `INDICATE_AHEAD_M` exceeds `INDICATE_YAW_RAD`, indicate to that side; also during an offset detour's transition.
  - Steer and indicator are pure functions of path and distance, computed in `actorPoses`.
- [ ] **Step 4: Run** `npm test`. Expect PASS.
- [ ] **Step 5: Commit** `feat(npc): cars ease for corners and weather, steer and indicate (#62)`

### Task 3: Pedestrian gap decision (pure)

**Files:**
- Create: `src/world/pedestrian-gap.ts`
- Test: `src/world/pedestrian-gap.test.ts`

**Interfaces:**
- Consumes: `LearnerState` from `actors.ts` (type import only), `polygonsOverlap` from `footprint.ts`, and `sameFloor` from `oriented-box.ts`.
- Produces:
  ```ts
  export type GapDecision = 'go' | 'yield' | 'committed' | 'blocked';
  export function gapDecision(
    ownBox: readonly Vec3Data[],   // pedestrian's current box, 4 corners (y ignored)
    stretch: readonly Vec3Data[],  // swept box of the next GAP_LOOKAHEAD_M (convex, any count)
    floorY: number,
    learner: LearnerState,
  ): GapDecision;
  ```
  Rules, in order:
  1. The learner is on another floor (mean footprint `y` vs `floorY`, via `sameFloor`): return `'go'`.
  2. Build the learner's sweep: the convex hull of its footprint and the footprint translated by `(−sin h, −cos h)·signedSpeed·YIELD_GAP_S`. Negative speed sweeps backwards.
  3. If `ownBox` overlaps the sweep and `|speed| ≥ LEARNER_SLOW_MPS`, return `'committed'`.
  4. If `|speed| ≥ LEARNER_SLOW_MPS`, and either the stretch overlaps the sweep or the stretch inflated by `YIELD_CLOSE_M` overlaps the footprint, return `'yield'`.
  5. If `|speed| < LEARNER_SLOW_MPS` and the stretch overlaps the footprint, return `'blocked'`.
  6. Otherwise return `'go'`.

  Export the constants `YIELD_GAP_S`, `YIELD_CLOSE_M`, `GAP_LOOKAHEAD_M`, `LEARNER_SLOW_MPS` from here, not from `actors.ts`.

- [ ] **Step 1: Write the failing tests.** Learner footprint is a 1.8 × 4.6 box, heading 0 (nose −z). Pedestrian stretch is a 0.5 × 2 m box crossing x = 0 at z = −10.
  - `fast car 15 m away → yield`: learner at z = 5, speed 6 (reaches z = −13 in 3 s).
  - `slow far car → go`: learner at z = 5, speed 1 (sweep reaches z = 2).
  - `stopped car near but not on the stretch → go`: learner nose 1 m from the stretch, speed 0.
  - `moving car within 2 m → yield`: learner nose 1.5 m away, speed 0.6, sweep not reaching.
  - `car stopped on the stretch → blocked`.
  - `walker already in the sweep of a moving car → committed`.
  - `reversing car → yield`: learner heading 0, speed −2, with the stretch behind it at z = +8 from the footprint centre.
  - `learner on another floor → go`: footprint `y` = 2.8, `floorY` 0, speed 6, overlapping in plan.
- [ ] **Step 2: Run** `npx vitest run src/world/pedestrian-gap.test.ts`. Expect FAIL (module missing).
- [ ] **Step 3: Implement** `gapDecision`. The convex hull is a monotone chain over 2·n points. Inflate the stretch by offsetting each edge outwards; a Minkowski box is fine because the stretch is a box.
- [ ] **Step 4: Run** the same test. Expect PASS.
- [ ] **Step 5: Commit** `feat(npc): pedestrian yield-or-go gap decision (#62)`

### Task 4: Pedestrian yield behaviour in the actor world

**Files:**
- Modify: `src/world/actors.ts`
- Test: `src/world/actors.test.ts`

**Interfaces:**
- Consumes: `gapDecision` and its constants (Task 3), and `PedestrianYield` (Task 1).
- Produces: no new exports. `ActorCursor` gains `stepAside: boolean`; a step-aside path is stored in `detour`.

**Behaviour.** This applies only to ambient pedestrians with `yields`. For them, Rule 1's learner check is replaced by `gapDecision`. Other actors (Rule 1b), Rule 3 near miss (when the decision is `'yield'` or `'blocked'`) and Rule 4 contact are unchanged.

| Decision | Behaviour |
|---|---|
| `'go'` | Accelerate to cruise. |
| `'committed'` | Accelerate to `cruise · COMMITTED_PACE`; never brake for the learner. |
| `'yield'`, current segment `crossing` | Brake to a stop (pedestrian decel) where it is. |
| `'yield'`, segment `along`, not yet stepped aside | Switch to `stepAsidePath(path, distanceM, ±lateralM, STEP_ASIDE_HOLD_M)` (below) and brake to a stop on it. |
| `'yield'`, already stepped aside | Stop and wait. |
| `'blocked'` | Stop, with Rule 5 timing. When `blockedS ≥ HELD_BY_LEARNER_MAX_S`, take the step-aside path with that segment's side (crossing segments use `left`, 1.0 m) and walk on. Never turn back. |

- `stepAsidePath(path, distanceM, lateralM, holdM): PathGeometry` (module-private) does four things in order:
  1. shift out over a transition (reuse `offsetPath`'s transition rule);
  2. stay offset for `holdM`;
  3. shift back over the same transition length;
  4. continue on the original path to its end.

  Left of travel is +lateral, matching `offsetPath`.
- A detourer that is stopped `BLOCKED_WAIT_S` by *another actor* still finishes, as today. A pedestrian that has stepped aside is not finished by learner holds.

- [ ] **Step 1: Write the failing tests** in `actors.test.ts`. Use an ambient schedule: a walker on `[[0,-15],[0,15]]` with `yields: [{ kind: 'along', side: 'right', lateralM: 1 }]`, `startS: 0`, `periodS: 999`.
  - `walker steps aside for a fast car and walks on after it passes`:
    - The learner drives towards the walker at 6 m/s along x = 0.
    - The walker's pose x reaches ≈ −1 (right of travel when walking +z means −x; assert `|x| ≥ 0.9`) before the learner footprint reaches it.
    - There is no contact.
    - After the learner has passed, the walker continues and finishes.
  - `walker goes confidently past a slow distant car`: the learner is 15 m away at 1 m/s. The walker never leaves x = 0 and never brakes.
  - `walker stopped beside a stopped car walks on` (Review Focus 2): the learner stops level with the stepped-aside walker. Within 2 s the walker's distance increases.
  - `walker blocked by a car parked on its path walks round` (Review Focus 3):
    - The learner is stationary across x = 0 at z = 5.
    - The walker stops; once `HELD_BY_LEARNER_MAX_S` has passed it leaves x = 0, then passes z = 5.
    - It finishes at the path end within `HELD_BY_LEARNER_MAX_S + 3 s` plus walking time.
    - Its yaw never flips by more than 90° (no turn-back).
  - `committed walker speeds up and keeps going`:
    - The walker is mid-lane inside a fast learner's sweep.
    - Its speed rises above 1.4 towards 1.82.
    - It never stops while committed.
  - `lesson walkers keep the old rule`: an existing lesson test still passes unchanged. Add an explicit case where a lesson walker with `yields` still brakes and turns back as before.
  - `determinism`: running the same ambient scenario twice gives deep-equal poses.
- [ ] **Step 2: Run** `npx vitest run src/world/actors.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement** as specified above.
- [ ] **Step 4: Run** `npm test`. Expect PASS.
- [ ] **Step 5: Commit** `feat(npc): pedestrians step aside or wait at the kerb, walk on past slow cars (#62)`

### Task 5: Ambient routes per map

**Files:**
- Modify: `src/world/actor-schedules.ts` (`ambientSchedules`)
- Modify: `src/world/actors.ts` (`MAX_AMBIENT_ACTIVE = 5`)
- Test: `src/world/actor-schedules.test.ts`

**Interfaces:**
- Consumes: `pedestrian(..., { yields, floorY })` and `car(..., { model })` (Task 1).

**Route rules per map:**

| Map | Walkers |
|---|---|
| two-way | On the sidewalks (`|z| ≈ 5.9`); crossing segments only at x = 20 and x = −14 |
| alley | Beside a wall, never on the centre line |
| carpark | Aisle edges and bay fronts, one deck each |
| park | On the footpath; road crossing only at the hedge gap |
| garage, roadside | Along the walls and sidewalks |

- Every map gets 3–5 walkers, with staggered `startS` and `periodS` and some reversed directions.
- Car entries keep their roles and alternate models.

- [ ] **Step 1: Write the failing tests:**
  - `every ambient walker has yields and 3–5 walkers per map`.
  - `step-aside spots and edge lines are clear`: for every walker and every `along` segment, sample the segment every 0.25 m. The pedestrian box shifted by `±lateralM` must overlap no `blockingColliders(layout)` and no parked prop. Use `colliderPolygon` from `layout-test-utils.ts`, with the actor's `floorY` vertical filter as the existing actor collider test does.
  - `crossing segments on two-way are only at the zebra and mid-block`: every `crossing` segment has x within ±1 of 20 or −14.
  - `two-way NPC cars meeting at the pinch never overlap and both finish` (Review Focus 4):
    - Simulate the ambient world with the learner far away for an LCM of the periods.
    - At every step the two car boxes do not overlap.
    - Each car reaches its path end at least once.
  - Existing ambient tests keep passing: clearance, spawn, detours, and the "both cars pass" test, which may be replaced by the pinch test above if one now waits.
- [ ] **Step 2: Run** `npx vitest run src/world/actor-schedules.test.ts`. Expect FAIL.
- [ ] **Step 3: Author the routes.**
- [ ] **Step 4: Run** `npm test`. Expect PASS.
- [ ] **Step 5: Commit** `feat(npc): environment-fitting walker routes on every map (#62)`

### Task 6: NPC car visuals

**Files:**
- Create: `src/render/npc-car.ts`
- Modify: `src/render/actors-scene.ts`
- Modify: `src/world/weather/conditions.ts` (add `npcHeadlightsOn`)
- Test: `src/render/npc-car.test.ts`, `src/render/actors-scene.test.ts`, `src/world/weather/conditions.test.ts`

**Interfaces:**
- Consumes: `ActorPose.steerRad`, `.indicator`, `.braking`, `.strideM`, and `ActorDefinition.model`.
- Produces:
  ```ts
  // conditions.ts
  export function npcHeadlightsOn(conditions: Conditions, covered: boolean): boolean;
  // npc-car.ts
  export interface NpcCar {
    readonly root: Group;   // base at y = 0, centred on the actor box, nose −z
    update(pose: { strideM: number; steerRad: number; braking: boolean; indicator: Indicator },
      headlights: boolean, timeS: number): void;
  }
  export function createNpcCar(template: Object3D, model: VehicleId): NpcCar;
  // actors-scene.ts
  export function createActorsScene(
    definitions: readonly ActorDefinition[],
    vehicleTemplates: Readonly<Record<VehicleId, Object3D>>,
    pedestrianTemplate: Object3D | null,
    lighting?: { conditions: Conditions; isCovered(point: Vec3Data): boolean },
  ): ActorsScene;
  // ActorsScene.update gains timeS: update(previous, current, alpha, timeS)
  ```
  - `createNpcCar` clones the `Exterior` and the four wheel nodes, owning their geometries and materials as `createParkedVehicle` does. It hides the driven-car-only lamps and glazing the same way.
  - It scales **uniformly** by `profiles[model].bodySizeM[2] / templateLength`, measuring the length without lamps.
  - It adds two `HeadlampsLit` panels: emissive `MeshBasicMaterial` `#fff4d6`, 0.3 × 0.12 m. Each sits at `x = ±(bodyWidth/2 − 0.3)`, `y = 0.65`, `z = −bodyLength/2 − 0.01`.
- `update` drives:
  - wheel spin: `rotation.x = −strideM / tireRadiusM` on all four wheels;
  - front wheel yaw: `rotation.y = steerRad` on WheelFL and WheelFR. Spin and steer must compose (the steer goes on a parent pivot group);
  - `BrakeLampsLit.visible = braking`;
  - turn lamp visible = `indicator === side && Math.floor(timeS · BLINK_HZ · 2) % 2 === 0`;
  - headlamps visible = `headlights`.
- `createParkedVehicle` stays unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `npcHeadlightsOn`:
    - noon clear outside → false
    - night clear → true
    - sunset → true
    - daybreak → true
    - noon fog → true
    - noon light-rain → true
    - noon clear covered → true
    - afternoon cloudy → false
  - `createNpcCar`:
    - The bounds without lamps have x:z equal to the template's x:z (uniform scale).
    - The length equals 4.6 for sedan and 4.35 for CUV, ±1e-6 (use `vehicleTemplate()`).
    - The base is at y ≈ 0.
  - `wheels roll with stride and front wheels steer`: after `update({strideM: 0.31·π, steerRad: 0.3, …})` on a sedan (tyre radius 0.31):
    - the rear wheel spin angle is ≈ −π;
    - the front wheel world yaw ≈ 0.3;
    - the rear world yaw ≈ 0.
  - `turn lamp blinks at 1.5 Hz only on its side`: at timeS 0 the left lamp is visible, at 1/3 s it is hidden, and the right lamp is hidden throughout.
  - `headlamps follow the flag and add no lights`: the root contains no `Light` instances.
  - `actors-scene`:
    - A CUV definition gets a CUV-length car.
    - Headlamps are on when `lighting` says night, and off at noon clear.
    - Without `lighting`, they are off.
- [ ] **Step 2: Run** `npx vitest run src/render src/world/weather`. Expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expect PASS (update callers' type errors in Task 7).
- [ ] **Step 5: Commit** `feat(npc): true-proportion NPC cars with rolling, steering wheels and lamps (#62)`

### Task 7: Load the second car model and wire the session

**Files:**
- Modify: `src/world/assets.ts` (`SceneAssets`, `loadSceneAssets`)
- Modify: `src/render/preview.ts`
- Modify: test fixtures that build `SceneAssets` (`src/app.test.ts` `makeSceneAssets`, and any others `tsc` reports)
- Test: `src/world/assets.test.mjs` or `src/app.test.ts` (whichever already covers `loadSceneAssets`), `src/render/preview.test.ts`

**Interfaces:**
- Produces:
  - `SceneAssets.npcVehicles: Readonly<Record<VehicleId, Group>>`. The learner's model is the already-loaded `vehicle` root. The other model is loaded with the same `loadAsset('vehicle', other, …)` and validation after the environment, and disposed in `dispose()`.
  - `preview.ts` passes `npcVehicles` to `createActorsScene` with `lighting: { conditions: prototype.conditions, isCovered: (p) => isCovered(prototype.environmentId, p) }`.
  - Free drive passes `speedScaleAt: (x, z, y) => weatherSpeedScale(conditions.weather, isCovered(environmentId, [x, y, z]))` to `createActorWorld`. Lessons pass neither.
  - Each frame: `actorsScene.update(previousPoses, currentPoses, alpha, simulationTime)`.

- [ ] **Step 1: Write the failing tests:**
  - `loadSceneAssets loads the other vehicle as an NPC template and disposes it`: for a sedan learner it fetches `/assets/vehicles/cuv.glb`; `npcVehicles.sedan === vehicle`; `dispose()` disposes both.
  - `preview builds NPC cars from both models`: with an ambient two-way session, the actors group contains a car whose length is 4.35 (CUV).
- [ ] **Step 2: Run** `npx vitest run src/world src/render/preview.test.ts src/app.test.ts`. Expect FAIL.
- [ ] **Step 3: Implement.** Loading progress may count three resources. Keep the existing progress-callback contract tests green.
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expect PASS with no type errors.
- [ ] **Step 5: Commit** `feat(npc): load both car models and pass conditions to NPCs (#62)`

### Task 8: Browser verification, README, screenshots

**Files:**
- Modify: `README.md` (NPC section under the #44 immersion notes)
- Create: `docs/images/npc/night-traffic.png`, `docs/images/npc/step-aside.png`
- Modify: `tests/browser/**` only if an existing spec breaks for a legitimate reason

- [ ] **Step 1: Run** `npm run test:browser` (full, not only smoke). Expect everything green. If a spec fails, debug the root cause; SwiftShader cost is the first suspect for smoke timeouts.
- [ ] **Step 2: Run** `npm run build`. Expect a successful build.
- [ ] **Step 3: Capture screenshots** with the dev server:
  - two-way at night with an NPC car (headlamps on, wheels visible, true proportions);
  - alley with a walker stepped aside as the car passes.
- [ ] **Step 4: Update README** with a short NPC bullet list and the two images, using relative paths in the README. The PR body uses absolute commit-pinned URLs: `https://github.com/nguyenviettung7691/park-core/blob/<sha>/docs/images/npc/<file>.png?raw=true`.
- [ ] **Step 5: Commit** `docs(npc): README and screenshots (#62)`
