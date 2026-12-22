# Rain Drops and Wipers on the Cars Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the flat 2D rain and wiper layer with 3D beads and physical wiper arms on every car.

**Architecture:** A per-vehicle `WindshieldSpec` is the one source of glass and blade geometry for the generator, the drop simulation and the arm animation. A pure simulation (`windshield-drops.ts`) owns the windshield drops; a sampled bead layout covers the rest of the car. `CarRain` renders one car and `RainScene` drives every car in the drive.

**Tech Stack:** TypeScript, three.js 0.187, Vitest, Playwright, the Node GLB generator.

**Spec:** `docs/superpowers/specs/2026-12-22-car-rain-drops-wipers-design.md`

## Global Constraints

- Read `AGENTS.md` and `docs/asset-pipeline.md` first. No new dependencies.
- Windshield rules: 12 drops/s x rain strength, at most 150 drops, 1 s cycle, blades remove only what they pass, switching off finishes the stroke then parks, no new drops under cover, existing drops stay. Not scaled by preset. The learner's blades ignore the ignition.
- Swept share of each windshield: at least 70%.
- Body and window bead limits, learner / each other car: High 1,500 / 500; Balanced and Custom 800 / 250; Performance 300 / 100.
- Bead radius 2 to 6 mm. Other cars' beads are not drawn beyond 25 m. No beads in the overhead view, in dry weather, or on a wholly covered map.
- At most two bead draw calls per car, one when the car is static.
- Budgets: 10,000 triangles per vehicle, 4,000 per parked car, 100 main-pass calls in free drive, 140 in lessons. Never raise them.
- `Task 8` is a hard stop: only the developer approves the candidate models.
- Checks: run every listed check. Where a step lists independent commands, start them together in one tool call. Run at most two Playwright processes at once, each with its own `--output` directory, and never two that write the same review folder.
- Commit messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Wipers switched on in dry weather or the garage: the arms still sweep, with no beads and no error (Task 5).
2. A model without arm or glass nodes, such as an old GLB in the offline cache: the drive starts and drops still clear (Task 5).
3. A slow frame that spans the turn of the stroke: every drop the blade passed is removed (Task 2).
4. An NPC car that enters cover mid-stroke or is hidden at the end of its route: wipers finish and park; a hidden car's rain pauses (Task 6).
5. Ending a drive and starting another: no beads left behind and the arms back at rest (Task 5).

## Files

| File | Responsibility |
|---|---|
| `src/vehicle/asset-contract.ts` | Adds `WindshieldSpec`, `windshields` |
| `src/render/windshield-drops.ts` (new) | Pure drop and wiper simulation; replaces `windscreen.ts`, which Task 7 deletes |
| `src/render/bead-layout.ts` (new) | Samples bead positions on a vehicle model |
| `src/render/bead-mesh.ts` (new) | Instanced bead mesh |
| `src/render/car-rain.ts` (new) | Beads and arms of one car |
| `src/render/rain-scene.ts` (new) | Every car in a drive: rain, cover, distance, preset |
| `tools/asset-designs/vehicles.mjs`, `tools/generate-assets.mjs`, `.d.mts` | Wiper arm geometry and its option |
| `src/render/{preview,actors-scene,props-scene,lesson-scene}.ts` | Wiring |
| `tests/browser/fixtures/phase-8.ts`, `tests/browser/rain-review.spec.ts` (new) | Rain captures and draw-call gates |

---

### Task 1: Windshield contract

**Files:** Modify `src/vehicle/asset-contract.ts`. Test `src/vehicle/asset-contract.test.ts`, `src/world/generate-assets.test.mjs`.

**Produces:**

```ts
export interface WiperBladeSpec { readonly pivotXM: number; readonly lengthM: number }
/** Plane coordinates: origin at the glass foot centre, +x the car's right, +y up the slope, metres. */
export interface WindshieldSpec {
  readonly footM: Vec3Data;      // origin, ground-relative [0, y, z] in the Body frame
  readonly slopeRad: number;     // slope above horizontal; up-slope = [0, sin, cos], outward normal = [0, cos, -sin]
  readonly heightM: number; readonly halfWidthBottomM: number; readonly halfWidthTopM: number;
  readonly pivotYM: number; readonly restRad: number; readonly sweepRad: number;
  readonly blades: readonly [left: WiperBladeSpec, right: WiperBladeSpec];
}
export const windshields: Readonly<Record<VehicleId, WindshieldSpec>>;
export function windshieldHalfWidthM(spec: WindshieldSpec, yM: number): number;
```

| | Sedan | CUV |
|---|---|---|
| foot y, z | 0.83, -1.68 | 0.99, -1.62 |
| slope | `atan2(0.62, 0.465)` | `atan2(0.555, 0.5238)` |
| height | 0.7125 | 0.6944 |
| half width bottom, top | 0.74, 0.6573 | 0.75, 0.6772 |
| pivotY, rest, sweep | -0.03, 0.07, 1.63 | -0.03, 0.07, 1.78 |
| left pivot x, length | -0.56, 0.72 | -0.48, 0.70 |
| right pivot x, length | 0.02, 0.70 | 0.04, 0.70 |

- [ ] **Step 1: Write failing tests.** In `asset-contract.test.ts`, on a 200 x 100 grid of glass points per vehicle: `expect(sweptShare).toBeGreaterThanOrEqual(0.7)`; at 30 angles from rest to rest + sweep each tip has `y <= heightM` and, when `y >= 0`, `Math.abs(x) <= windshieldHalfWidthM(spec, y)`; at rest the blades are parallel and at least 0.03 m apart. In `generate-assets.test.mjs`: the four contract glass corners, placed with `footM` and the slope basis, each have a `StaticWindowFaces` vertex within 0.002 m.
- [ ] **Step 2: Run both files; expect FAIL** (`windshields` undefined). `npx vitest run src/vehicle/asset-contract.test.ts src/world/generate-assets.test.mjs`
- [ ] **Step 3: Add the types, table and `windshieldHalfWidthM`** (linear from bottom to top).
- [ ] **Step 4: Run again; expect PASS.**
- [ ] **Step 5: Commit** `feat: add windshield and wiper geometry contract (#118)`.

### Task 2: Drop simulation on the glass

**Files:** Create `src/render/windshield-drops.ts`, `src/render/windshield-drops.test.ts`. Leave `windscreen.ts` untouched so the app keeps working until Task 7.

**Consumes:** `WindshieldSpec`, `windshieldHalfWidthM`.

**Produces** (with `WiperState`, `DropsState` and `WIPER_CYCLE_S` as in `windscreen.ts`):

```ts
export interface Drop { readonly xM: number; readonly yM: number; readonly radiusM: number }
export function emptyDrops(phase?: number): DropsState;
export function fullDrops(glass: WindshieldSpec, random: () => number, phase?: number): DropsState; // 150 drops
/** 0 at rest, `sweepRad` at mid-cycle; the arm's rotation from its rest pose. */
export function wiperAngleRad(phase: number, sweepRad: number): number;
export function stepDrops(state: DropsState, dtS: number, rain: number, wipers: boolean,
  random: () => number, glass: WindshieldSpec): DropsState;
```

A drop is `yM = random() * heightM`, `xM = (2 * random() - 1) * windshieldHalfWidthM(glass, yM)`, `radiusM = 0.002 + random() * 0.004`. A blade covers angles `restRad + wiperAngleRad(...)`; the state keeps its `wiper` and `carry` fields.

- [ ] **Step 1: Port the simulation tests** from `windscreen.test.ts` to the sedan glass, keeping these assertions: 24 drops after 2 s at rain 1; 150 after 20 s; a wipe in progress continues from its phase; switching off finishes then parks; `dt = 0` changes nothing; wipers off leaves 400 grid drops. Replace the 90% test with `cleared / total >= 0.7` for both vehicles after one dry cycle. Add: all drops lie inside the glass; one step of 0.6 s from phase 0.2 removes the same drops as 36 steps of 1/60 s; drops outside both arcs survive ten cycles.
- [ ] **Step 2: Run; expect FAIL.** `npx vitest run src/render/windshield-drops.test.ts`
- [ ] **Step 3: Implement**, reusing the crossing logic of `windscreen.ts` and swapping `MAX_SWEEP_RAD` and `WIPER_BLADES` for the glass values.
- [ ] **Step 4: Run; expect PASS. Then `npm run typecheck`; expect no errors.**
- [ ] **Step 5: Commit** `feat: simulate rain drops in windshield metres (#118)`.

### Task 3: Bead layout and mesh

**Files:** Create `src/render/bead-layout.ts`, `src/render/bead-mesh.ts` and a `.test.ts` for each.

**Produces:**

```ts
export interface Bead { readonly position: Vec3Data; readonly normal: Vec3Data; readonly radiusM: number }
/** Area-even, shuffled, repeatable; positions in the `Exterior` frame. [] when there is no surface. */
export function sampleBeads(vehicle: Object3D, glass: WindshieldSpec, count: number, seed: number): readonly Bead[];
/** Windshield drop to `Exterior` frame; `comHeightM` converts from the ground-relative foot. */
export function windshieldBead(drop: Drop, glass: WindshieldSpec, comHeightM: number): Bead;
export interface BeadMesh {
  readonly mesh: InstancedMesh;
  set(beads: readonly Bead[]): void;       // rewrites matrices, count = beads.length (capped at capacity)
  setCount(count: number): void;           // shows the first n without rewriting
  dispose(): void;
}
export function createBeadMesh(name: string, capacity: number): BeadMesh;
```

Sampling rules: use meshes `Body`, `Hood`, `Cabin`, `Windshield`, `RearWindow`, `StaticWindowFaces`. Skip triangles lying in the windshield plane (within 0.01 m), triangles whose vertex colours are all below 0.15 (wheel wells; not applied to `StaticWindowFaces`), and normals with `y < -0.3`. Faces are double-sided, so turn each normal away from the nearest point of the car's lengthwise centre axis.

Mesh rules: one flattened half-dome of at most 20 triangles, height 0.4 x radius, lifted 0.5 mm along the normal; `MeshLambertMaterial`, transparent, opacity about 0.5, `depthWrite: false`, pale blue-white; layer `OVERHEAD_EXCLUDED_LAYER`; never raycast.

- [ ] **Step 1: Write failing tests** using both public GLBs parsed as `head-clearance.test.ts` does. Layout: same seed gives equal output; 1,500 returned; every bead within 1 mm of a source triangle; none on the windshield plane; no normal below -0.3; none in a wheel well (`|x| < 0.55` and `y` below the arch top near an axle); both sides, roof, hood and rear glass each hold some; the first 300 beads already include all of those regions; `[]` for an empty `Group`. Mesh: `set` places an instance's local up along the bead normal; count is capped; `setCount(0)` shows none; layer mask excludes default layer 0; `dispose` frees geometry, material and instance buffer.
- [ ] **Step 2: Run; expect FAIL.** `npx vitest run src/render/bead-layout.test.ts src/render/bead-mesh.test.ts`
- [ ] **Step 3: Implement both files.** Choose triangles by cumulative area with a small seeded generator.
- [ ] **Step 4: Run; expect PASS.**
- [ ] **Step 5: Commit** `feat: sample and draw rain beads on car surfaces (#118)`.

### Task 4: Wiper arm geometry (candidate only)

**Files:** Modify `tools/asset-designs/vehicles.mjs`, `tools/generate-assets.mjs`, `tools/generate-assets.d.mts`, `tools/asset-workflow.mjs`. Test `src/world/generate-assets.test.mjs`.

**Consumes:** `windshields`.

**Produces:** nodes `WiperArmLeft` and `WiperArmRight` under `Body`; export `WIPER_ARMS_DEFAULT = false`; option `wiperArms` on `buildGlb` and `writeAssets`; CLI flag `--wiper-arms` for `assets:generate`, and for `assets:check` and `assets:review` with `--candidate`, whose parity check then compares against generation with that option. Node origin is the blade pivot. Node local +X runs along the rest direction, +Y is 90 degrees from it up the glass, and +Z is the inward normal (right-handed). A positive Z rotation therefore lifts the blade from the car's right towards the roof: the runtime sweeps with `restQuaternion * rotationZ(wiperAngleRad)`.

- [ ] **Step 1: Write failing tests** per vehicle: default output equals the public GLB and has no arm nodes; with `{ wiperArms: true }` exactly two nodes exist under `Body`, their pivots match the contract within 1 mm, each blade reaches `lengthM` within 1 cm, all vertices sit 2 mm to 6 cm outside the glass plane at rest and at full sweep, at most 120 triangles per arm, vehicle at most 10,000 and parked parts at most 4,000. `Body`, `Exterior` and wheel bounds together are unchanged by the arms. `--wiper-arms --vehicle sedan --out <tmp>` writes a GLB with both nodes.
- [ ] **Step 2: Run; expect FAIL.** `npx vitest run src/world/generate-assets.test.mjs`
- [ ] **Step 3: Author the arms:** pivot cap, tapered arm and a thin blade, near-black, using `mergeGeometry` and `boxGeometry`; add the option and flag following the pattern of `secondary`.
- [ ] **Step 4: Run together; expect PASS:** the generator tests, `npm run assets:check`, `npx vitest run src/world/head-clearance.test.ts src/render/parked-vehicle.test.ts src/render/npc-car.test.ts`.
- [ ] **Step 5: Commit** `feat: author wiper arms behind an opt-in generator option (#118)`.

### Task 5: Rain and wipers of one car

**Files:** Create `src/render/car-rain.ts`, `src/render/car-rain.test.ts`.

**Consumes:** Tasks 1 to 3.

**Produces:**

```ts
export interface CarRainOptions {
  readonly exterior: Object3D;            // the car's `Exterior` node; beads are added to it
  readonly model: VehicleId;
  readonly layout: readonly Bead[];       // [] = no beads at all
  readonly mode: 'learner' | 'npc' | 'parked';
  readonly startWet: boolean;
  readonly random: () => number;
  readonly startPhase?: number;           // npc wipers
}
export interface CarRain {
  step(dtS: number, rain: number, wipers: boolean): void;
  setBeadsVisible(visible: boolean): void;
  readonly state: { readonly windshieldDrops: number; readonly bodyBeads: number; readonly wiperPhase: number };
  dispose(): void;
}
export function createCarRain(options: CarRainOptions): CarRain;
```

Body beads grow by `layout.length * rain * dtS / 12.5` up to `layout.length`. A `parked` car merges windshield and body beads into one mesh and ignores `step`. A car with an empty layout still runs its wiper phase and arms.

- [ ] **Step 1: Write failing tests:** learner at rain 1 for 12.5 s shows 150 windshield drops and the full layout, and half the body beads at 6.25 s; rain 0 holds both counts; `startWet` begins full; arm rotation from rest equals `wiperAngleRad(state.wiperPhase, sweepRad)` at five phases; an empty layout with wipers on moves the arms and adds no mesh; an `Exterior` with no arm nodes steps without throwing and still clears drops; a parked car adds one mesh and `step` changes nothing; two bead meshes otherwise; `dispose` removes the meshes and restores the arms' rest quaternions.
- [ ] **Step 2: Run; expect FAIL.** `npx vitest run src/render/car-rain.test.ts`
- [ ] **Step 3: Implement.** Rewrite windshield matrices only when the drops array changes.
- [ ] **Step 4: Run; expect PASS.**
- [ ] **Step 5: Commit** `feat: add rain beads and wiper motion for one car (#118)`.

### Task 6: Rain for every car in a drive

**Files:** Create `src/render/rain-scene.ts`, `src/render/rain-scene.test.ts`. Modify `actors-scene.ts`, `props-scene.ts`, `lesson-scene.ts` and their tests.

**Produces:**

```ts
// ActorsScene:   readonly cars: readonly { readonly model: VehicleId; readonly root: Object3D }[]
// PropsScene and LessonScene:   readonly parkedCars: readonly Object3D[]
export function beadLimits(preset: GraphicsPreset): { readonly learner: number; readonly other: number };
export interface RainSceneOptions {
  readonly vehicle: Object3D; readonly vehicleId: VehicleId;
  readonly npcCars: ActorsScene['cars']; readonly parkedCars: readonly Object3D[]; // parked cars use vehicleId
  readonly environmentId: EnvironmentId; readonly conditions: Conditions;
  readonly preset: GraphicsPreset; readonly random?: () => number;
}
export interface RainScene {
  update(dtS: number, learner: { readonly wipers: boolean; readonly covered: boolean }, camera: Camera): void;
  readonly learner: CarRain['state'];
  dispose(): void;
}
export function createRainScene(options: RainSceneOptions): RainScene;
```

Layouts are sampled once per model. Cover is `isCovered` at the car's world position plus 0.8 m in y for NPC roots, whose origin is on the ground.

- [ ] **Step 1: Write failing tests:** `beadLimits` returns the six numbers in Global Constraints, Custom equal to Balanced; clear weather and the garage in a storm create no bead meshes; on the roadside in a storm the learner starts dry while NPC and parked cars start wet; a parked car on a covered `carpark` deck starts dry; NPC wipers run in rain, and moving the car under cover mid-stroke finishes at phase 0; two NPCs start at different phases; an NPC whose wrapper is invisible keeps its state; other cars' beads hide at 26 m and show at 24 m, the learner's never hide; learner rain is 0 while covered; the three scenes expose the right cars; `dispose` leaves no bead mesh.
- [ ] **Step 2: Run; expect FAIL.** `npx vitest run src/render/rain-scene.test.ts src/render/actors-scene.test.ts src/render/props-scene.test.ts src/render/lesson-scene.test.ts`
- [ ] **Step 3: Implement the scene and the three new properties.**
- [ ] **Step 4: Run; expect PASS.**
- [ ] **Step 5: Commit** `feat: rain on learner, NPC and parked cars (#118)`.

### Task 7: Wire it in, remove the overlay, measure

**Files:** Modify `src/render/preview.ts`, `preview.test.ts`, `tests/browser/fixtures/phase-8.ts`, `tests/browser/affected-map.json`, `tools/asset-workflow.mjs`. Create `tests/browser/rain-review.spec.ts`. Delete `src/render/windscreen.ts` and `windscreen.test.ts`.

**Produces:** fixture parameter `rain=light-rain|heavy-rain|storm`; `phase8Capture.stepRain(seconds: number, wipers: boolean): { windshieldDrops: number; bodyBeads: number; armRad: number | null }`; shots `parked-closeup` and `npc-closeup`.

- [ ] **Step 1: Write failing preview tests:** in a roadside storm no `canvas.windscreen-overlay` exists, bead meshes sit under the learner's `Exterior`, and drop count grows across frames; the wiper toggle advances the phase in driver and chase view; no rain advances while paused; `dispose` removes the meshes; bead meshes exist when `renderer.compile` first runs. Delete the two overlay tests.
- [ ] **Step 2: Run; expect FAIL.** `npx vitest run src/render/preview.test.ts`
- [ ] **Step 3: Wire it.** Create `RainScene` after the lesson, actors and props scenes and before `prewarmLightVariants`. Call `update(renderDtS, { wipers: current.telemetry.wipers, covered: carCovered }, views.mainCamera())` where `stepDrops` and `windscreen.draw` were. Delete the overlay files.
- [ ] **Step 4: Run the unit tests and `npm run typecheck` together; expect PASS.**
- [ ] **Step 5: Add the fixture support and `rain-review.spec.ts`,** honouring the `PARK_CORE_REVIEW_*` variables as `asset-review.spec.ts` does. Per vehicle, on the roadside after `stepRain(12.5, false)`: capture driver ahead, driver left and right, chase, front, three mirrors, `parked-closeup` and `npc-closeup` (from `two-way`, which has both); then mid-stroke (`stepRain(0.5, true)`) driver and front. Assert 150 windshield drops before wiping, fewer after, and no page errors. On `carpark` and `two-way` with ambient actors, and in lessons 4, 8 and 9, assert main-pass calls at most 100 and 140, and write the counts to `rain.json`. Register the spec under `src/render/**` and the assets entry in `affected-map.json`, and run it from `reviewAssets`.
- [ ] **Step 6: Generate and measure.** Create candidates for both vehicles outside the repository with `--wiper-arms`, then run the spec against each candidate, two processes side by side. Expect PASS with counts recorded. If a call gate fails, first merge each parked car's arms into one mesh, then lower other cars' limits or distance. If it still fails, stop and report the numbers.
- [ ] **Step 7: Compare frame time** on the user's GPU in a two-way storm at High, base commit against this branch, one after the other so they do not compete: about 20 s each through `__parkCoreRenderStats`. Record both. Report a drop of more than 10% to the developer.
- [ ] **Step 8: Commit** `feat: replace the rain overlay with rain on the cars (#118)`.

### Task 8: Look and developer approval (hard stop)

- [ ] **Step 1: Inspect every capture** from Task 7. Beads must read as drops, sit on the surface, not glow in the lesson 8 night view, and stay out of the cabin. Arms must lie on the glass, clear of the hood, and hidden or low from the driver's seat at rest. Fix, regenerate and recapture until they do.
- [ ] **Step 2: Run the full candidate review** for sedan and CUV side by side, with separate empty output folders: `npm run assets:review -- --vehicle <id> --candidate <dir> --out <dir> --wiper-arms`. Expect `automated: passed`.
- [ ] **Step 3: Send the developer** the before and after captures, both SHA-256 hashes, draw-call counts and frame times. **Stop until they approve both models.**

### Task 9: Promote, document, open the PR

**Files:** `tools/generate-assets.mjs`, `public/assets/vehicles/*.glb`, `src/world/generate-assets.test.mjs`, `docs/asset-pipeline.md`, `docs/phase-8-asset-catalog.md`.

- [ ] **Step 1: Update tests first:** `WIPER_ARMS_DEFAULT` is true, default output has both arms, `{ wiperArms: false }` omits them, and `--wiper-arms` is rejected. Run; expect FAIL.
- [ ] **Step 2: Promote:** set the default, retire the flag, run `node tools/generate-assets.mjs`. Both public GLB hashes must equal the approved ones, and `git status` must show no environment GLB changed.
- [ ] **Step 3: Record** hashes, triangle counts, draw calls and the approval date in both documents, in the style of issue #96.
- [ ] **Step 4: Verify.** Run together: `npm test`, `npm run build`, `npm run assets:check`. Then run `npm run test:affected`. Expect all to pass.
- [ ] **Step 5: Commit** `feat: promote wiper arms on both cars (#118)`. Ask the developer before pushing and opening the PR; the PR closes #118 and carries the `full-tests` label.
