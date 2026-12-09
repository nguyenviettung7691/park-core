# New Maps (Alley, Two-Way Road, Park) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add three flat, drivable maps — `alley`, `two-way`, `park` — with fixed obstacles, ambient actors and a free-drive map picker, delivered as candidates for one developer approval round.

**Architecture:** A per-map *layout* module (pure TypeScript data) is the single source for a map's solid boxes, prop placements, ambient actors and free-drive spawn. The asset generator draws the layout's solids (plus decoration) into the GLB, and the runtime turns the same layout into colliders, so art and colliders cannot drift. Movable obstacles are hidden single-mesh templates in the GLB (`WallsAndCurbs/PropTemplates/*Template`), instanced at runtime from the layout's placement list.

**Tech Stack:** TypeScript 7, Three.js 0.187, cannon-es 0.20, Vitest 5, Playwright 1.64, Node generator scripts (`tools/*.mjs`, importing `src/**/*.ts` via Node type stripping, as `tools/generate-assets.mjs` already does).

**Spec:** `docs/superpowers/specs/2026-12-09-new-maps-alley-two-way-park-design.md` (sub-issue #52 of #44). Read it first.

## Global Constraints

- `garage` and `roadside` GLBs stay byte-identical (SHA-256 garage `dde9f7489ae433dd00cc1644d0fe011a0cafa2aaae638c50b063d5f630eb93cc`, roadside `9811f1e7c5d9a36a543d2597b984e6e87bd2186033fb00d3b90815f8950a6eed`); their colliders, ambient schedules, scenarios and free-drive spawn (`[0, comH, 4]`, yaw 0) are unchanged.
- Environment ids: `'alley' | 'two-way' | 'park'`. Root node `<id> asset`; `Ground` at y = -0.12 spanning the map; `ParkingMarkings` and `WallsAndCurbs` groups; hidden `PedestrianTemplate`.
- Dimensions (x, y, z, metres): garage [30, 6, 30], roadside [50, 3, 32], alley [40, 8, 40], two-way [60, 6, 30], park [60, 8, 40].
- Gates: <=30,000 triangles per environment GLB; <=5,000,000 bytes per vehicle+environment pair; <=100 sandbox main-pass draw calls on every map.
- Curbs are 0.11 m tall, collider kind `curb`.
- Colliders rotate about Y only (`yawRad`); ground is flat at y = 0.
- Obstacle positions are fixed and deterministic. No randomness anywhere.
- Prop collider rule: `motorbike`, `rock` solid (`obstacle`); `stone`, `branch`, `litter` visual only; `parked-car` uses `createParkedVehicle` with an `obstacle` collider. At most 3 parked cars per map (each is a full vehicle clone).
- All art original, CC-BY-NC-4.0, flat-shaded vertex colours from `palette.mjs`. No external references.
- New maps are **candidates** until the developer approves them: they are not written to `public/assets/environments` and not in the default `writeAssets` / `assets:check` set until Task 8.
- UI copy is Vietnamese, in `src/messages.ts`. Map labels: `garage` "Hầm gửi xe B1", `roadside` "Đỗ xe ven đường", `alley` "Ngõ hẹp", `two-way` "Đường hai chiều", `park` "Công viên – đường quê"; picker label "Bản đồ lái tự do".
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; reference `#52`.

## Review Focus

1. **Saved progress without the new field** (every existing user): loading `park-core.progress.v1` with no `lastFreeDriveMap` must keep progress and default the map to `garage`, never reset the record. Test in Task 6.
2. **Invalid stored map id** (hand-edited or from a future build): falls back to `garage`, progress kept. Test in Task 6.
3. **Map drivable by the larger vehicle:** the CUV footprint swept along each map's route never overlaps a solid (walls, motorbikes, rocks, parked cars). Test in Tasks 3–5 (`routeIsClear`).
4. **Spawn inside a prop or wall** after someone moves a placement: spawn footprint clear of every collider for sedan and CUV. Test in Tasks 3–5.
5. **Lessons ignore the picker:** choosing `park` then starting stage 3 still loads `roadside`. Test in Task 6.

---

### Task 1: Environment catalogue (refactor, no new maps)

**Files:**
- Create: `src/world/environments.ts`, `src/world/environments.test.ts`
- Modify: `src/world/assets.ts` (drop local `environmentDimensions`, replace the two `id !== 'garage' && id !== 'roadside'` checks with `isEnvironmentId`), `src/render/preview.ts:262` (use `sandboxSpawn`), `src/world/colliders.ts` (keep `prototypeSpawn` exported, now delegating to nothing new), `tools/generate-assets.mjs` (environment dims from the catalogue), `tools/asset-workflow.mjs` (environment ids from the catalogue)

**Interfaces:**
- Produces:
  - `export const PROMOTED_ENVIRONMENT_IDS: readonly EnvironmentId[]` — `['roadside', 'garage']` until Task 8.
  - `export const ENVIRONMENT_IDS: readonly EnvironmentId[]` — every id in `EnvironmentId`, menu order `['garage', 'roadside', 'alley', 'two-way', 'park']` once Tasks 3–5 add them.
  - `export function isEnvironmentId(value: unknown): value is EnvironmentId`
  - `export const environmentDimensions: Readonly<Record<EnvironmentId, Vec3Data>>`
  - `export function sandboxSpawn(id: EnvironmentId, profile: VehicleProfile): SpawnPose` — garage/roadside return `{ positionM: [0, profile.centerOfMassHeightM, 4], yawRad: 0 }`; other ids read `mapLayouts[id].spawn` (Task 2).
- This module imports only `contracts`/type modules and (from Task 2) `src/world/maps/*`; no `three`, so `tools/*.mjs` can import it.

- [ ] **Step 1: Write failing tests** in `environments.test.ts`: `isEnvironmentId('garage') === true`, `isEnvironmentId('mall') === false`, `isEnvironmentId(3) === false`; `environmentDimensions.garage` equals `[30, 6, 30]`, `.roadside` equals `[50, 3, 32]`; `sandboxSpawn('garage', profiles.cuv)` equals `{ positionM: [0, profiles.cuv.centerOfMassHeightM, 4], yawRad: 0 }`; `PROMOTED_ENVIRONMENT_IDS` equals `['roadside', 'garage']`.
- [ ] **Step 2: Run** `npx vitest run src/world/environments.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** the module and switch the listed call sites to it. `buildGlb` dims for environments come from `environmentDimensions`; `allAssetIds` becomes `['sedan', 'cuv', ...PROMOTED_ENVIRONMENT_IDS]` (same order as today: `'roadside', 'garage'`); `asset-workflow.mjs` `ids` likewise and its pair-size loop iterates `PROMOTED_ENVIRONMENT_IDS`.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run && npm run assets:check` — all PASS; `assets:check` prints the unchanged garage/roadside SHA-256 above.
- [ ] **Step 5: Commit** `refactor(world): environment catalogue for map ids, dimensions and free-drive spawn (#52)`.

---

### Task 2: Map layouts, prop placements and the props scene

**Files:**
- Create: `src/world/maps/layout.ts`, `src/world/props.ts`, `src/world/props.test.ts`, `src/render/props-scene.ts`, `src/render/props-scene.test.ts`, `src/world/maps/index.ts`
- Create: `tools/asset-designs/props.mjs`
- Modify: `src/world/colliders.ts` (`collidersForEnvironment` appends layout solids and prop colliders for layout maps), `src/world/actor-schedules.ts` (`ambientSchedules` reads layout `ambient` for layout maps), `src/world/assets.ts` (hide `PropTemplates`; require templates used by the map), `src/render/preview.ts` (add props scene in both modes, dispose in cleanups), `tests/browser/fixtures/phase-8.ts` (add props scene)

**Interfaces:**
- Produces (`src/world/maps/layout.ts`):
  ```ts
  export interface LayoutSolid {          // drawn by the generator, collided by the runtime
    readonly id: string;
    readonly kind: 'obstacle' | 'curb';
    readonly centerM: Vec3Data;
    readonly halfExtentsM: Vec3Data;
    readonly yawRad: number;
    readonly art: 'building' | 'wall' | 'curb' | 'fence' | 'tree-trunk' | 'hedge' | 'bollard';
  }
  export interface MapLayout {
    readonly id: EnvironmentId;
    readonly solids: readonly LayoutSolid[];
    readonly props: readonly PropPlacement[];
    readonly ambient: readonly AmbientActorEntry[];
    readonly spawn: { readonly x: number; readonly z: number; readonly yawRad: number };
    /** Polyline a car can drive end to end; used by the route-clearance test and the review captures. */
    readonly route: readonly GroundPoint[];
    /** At least two places to park (spec goal); not lesson targets yet. */
    readonly parkingSpots: readonly OrientedRegion[];
  }
  ```
- Produces (`src/world/maps/index.ts`): `export const mapLayouts: Readonly<Partial<Record<EnvironmentId, MapLayout>>>` (garage/roadside absent; Tasks 3–5 add entries).
- Produces (`src/world/props.ts`):
  - `export type PropKind = 'motorbike' | 'rock' | 'stone' | 'branch' | 'litter' | 'parked-car'`
  - `export interface PropPlacement { readonly id: string; readonly kind: PropKind; readonly x: number; readonly z: number; readonly yawRad: number }`
  - `export const PROP_SPECS: Readonly<Record<PropKind, { readonly template: string | null; readonly solid: boolean; readonly halfExtentsM: Vec3Data }>>` — `motorbike` `MotorbikeTemplate` solid [0.35, 0.55, 0.95]; `rock` `RockTemplate` solid [0.35, 0.25, 0.3]; `stone` `StoneTemplate` visual [0.08, 0.05, 0.07]; `branch` `BranchTemplate` visual [0.6, 0.05, 0.08]; `litter` `LitterTemplate` visual [0.12, 0.03, 0.1]; `parked-car` template `null` solid [0.9, 0.8, 2.3].
  - `export function propColliders(placements: readonly PropPlacement[]): readonly ColliderBox[]` — solid kinds only, `kind: 'obstacle'`, centre y = halfExtents y, id = placement id.
  - `export function templatesFor(placements: readonly PropPlacement[]): readonly string[]` — distinct non-null template names, sorted.
- Produces (`src/render/props-scene.ts`): `export function createPropsScene(placements: readonly PropPlacement[], environment: Object3D, vehicleTemplate: Object3D): { readonly group: Group; dispose(): void }` — one `InstancedMesh` per template kind (template must be one `Mesh`; clone its geometry/material), parked cars via `createParkedVehicle(vehicleTemplate, collider)`; owns and disposes every clone.
- Produces (`tools/asset-designs/props.mjs`): `export function authorPropTemplates(writer, parent, templateNames)` — one mesh per template, origin at ground centre, facing -Z, sizes matching `PROP_SPECS` within 0.02 m; motorbike <=600 triangles, others <=120.
- Consumes: `environments.ts` (Task 1); `createParkedVehicle` (existing).

- [ ] **Step 1: Write failing tests.**
  - `props.test.ts`: `propColliders([{ id: 'm1', kind: 'motorbike', x: 2, z: 3, yawRad: 0.5 }])` equals `[{ id: 'm1', kind: 'obstacle', centerM: [2, 0.55, 3], halfExtentsM: [0.35, 0.55, 0.95], yawRad: 0.5 }]`; stone/branch/litter produce `[]`; `templatesFor` of motorbike+rock+motorbike+parked-car equals `['MotorbikeTemplate', 'RockTemplate']`.
  - `props-scene.test.ts` (jsdom, a hand-built environment `Group` holding single-mesh templates): three motorbikes → one `InstancedMesh` with `count === 3` and instance matrices at the placements; a parked-car placement → a child named after the placement id; `dispose()` disposes every cloned geometry/material and leaves the templates' own resources untouched; missing template throws `Missing environment node: MotorbikeTemplate`.
- [ ] **Step 2: Run** `npx vitest run src/world/props.test.ts src/render/props-scene.test.ts` — FAIL.
- [ ] **Step 3: Implement** the four modules; wire `collidersForEnvironment` (layout maps: ground box from `environmentDimensions` with id `<id>-ground`, then solids, then `propColliders`), `ambientSchedules` and the loader (`PropTemplates` group and every `*Template` under it hidden; `templatesFor(mapLayouts[id]?.props ?? [])` each required). In `preview.ts`, add `createPropsScene(mapLayouts[environmentId]?.props ?? [], …)` to the scene for both modes; same in the phase-8 fixture. With no layouts yet nothing changes for garage/roadside.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run && npm run assets:check` — PASS, hashes unchanged.
- [ ] **Step 5: Commit** `feat(world): map layouts, prop placements and instanced props scene (#52)`.

---

### Tasks 3–5: one map each

Each map task follows the same five steps; the per-map content is below.

**Files (per map `<id>`, module name `<name>`):**
- Create: `src/world/maps/<name>.ts`, `src/world/maps/<name>.test.ts`
- Create: `tools/asset-designs/<name>.mjs` exporting `author<Name>(writer, layout, { pedestrians })`
- Modify: `src/contracts.ts` (`EnvironmentId` += `'<id>'`), `src/world/environments.ts` (`ENVIRONMENT_IDS`, `environmentDimensions`), `src/world/maps/index.ts`, `tools/generate-assets.mjs` (`CANDIDATE_ENVIRONMENT_IDS` += `'<id>'`; `buildGlb` dispatches to the map's author function; `--environment <id>` CLI option writes a candidate to `--out`), `src/world/generate-assets.test.mjs`, `src/world/assets.test.mjs`

**Interfaces:**
- Produces: `export const <name>Layout: MapLayout`; `CANDIDATE_ENVIRONMENT_IDS` (exported from `generate-assets.mjs`) — ids `buildGlb` accepts but `writeAssets()` defaults and `assets:check` skip.
- Generator contract per map: root `<id> asset`; `Ground`; `ParkingMarkings` (bay lines or surface patches for each `parkingSpots` entry); `WallsAndCurbs` containing one merged mesh per `art` class drawn exactly at each `LayoutSolid` box (decoration may sit on faces but must stay inside the solid's box + 0.05 m); `WallsAndCurbs/PropTemplates` via `authorPropTemplates(…, templatesFor(layout.props))`; `PedestrianTemplate`.
- Shared test helpers (add to `src/world/maps/layout-test-utils.ts` in Task 3, reuse in 4–5):
  - `routeIsClear(layout: MapLayout, profile: VehicleProfile, stepM = 0.25): { clear: boolean; firstHit: string | null }` — sweeps `vehicleFootprint` along `layout.route`, yaw following each segment, against every collider from `collidersForEnvironment(layout.id)` except the ground and curbs.
  - `spawnIsClear(layout, profile): boolean`.

- [ ] **Step 1: Write failing tests** in `src/world/maps/<name>.test.ts`:
  - every solid and placement lies inside the ground (`|x| <= dims.x/2 - 0.5`, same for z);
  - `routeIsClear(layout, profiles.cuv).clear === true` and same for sedan;
  - `spawnIsClear` true for sedan and CUV;
  - every parking spot is clear of all solid colliders and at least `2.4 x 5.0 m`; `parkingSpots.length >= 2`;
  - every ambient actor path point lies inside the ground and no pedestrian path point lies inside a solid;
  - map-specific assertions below;
  - and in `generate-assets.test.mjs`: `buildGlb('<id>')` is deterministic, has the contract nodes, each `PropTemplates` child named in `templatesFor`, triangles <= 30,000, bytes + largest vehicle GLB <= 5,000,000; in `assets.test.mjs`: `loadSceneAssets('<id>', 'sedan', …)` (served from `buildGlb`) hides `PropTemplates`, and rejects a GLB lacking a required template with `invalid-contract`.
- [ ] **Step 2: Run** `npx vitest run src/world/maps src/world/generate-assets.test.mjs src/world/assets.test.mjs` — FAIL.
- [ ] **Step 3: Implement** the layout and the generator design.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run && npm run assets:check` — PASS; garage/roadside hashes unchanged.
- [ ] **Step 5: Commit** `feat(maps): <id> map layout, colliders, actors and candidate art (#52)`.

**Task 3 — `alley` (module `alley`, 40 x 8 x 40).** Starting geometry: a Z route — straight lane along z from (−12, 18) to (−12, −2), 90° turn, cross lane along x to (12, −2), 90° turn, lane along z to (12, −18). Lane clear width 3.2 m between `building` solids (heights 5–7.5 m, centre y = half height); inside corners square, no chamfer. Rows of 4–6 `motorbike` placements against one wall on two stretches, narrowing the lane to ~2.6 m; one `parked-car` in a recess. Two recesses (≥ 2.6 x 5.4 m) as `parkingSpots`. Spawn at the top of the first straight facing −Z. Ambient: one pedestrian along the route (`turnBack`), one car at `GARAGE_CAR_MPS` on the cross lane, periodS ≥ 30. Map-specific test: the narrowest gap along the route (min distance between opposing solids sampled every 0.5 m) is ≥ 2.4 m and ≤ 3.3 m.

**Task 4 — `two-way` (module `twoWay`, 60 x 6 x 30).** Road along x, two 3.0 m lanes centred on z = 0 (dashed centre line in `ParkingMarkings`), `curb` solids 0.3 x 0.11 m at z = ±3.15 along the full length, sidewalks to z = ±6.5, `building`/`fence` solids behind. Zebra crossing at x = 10 (markings), mid-block crossing at x = −14 (no markings). Parked cars (≤3) against the z = +3 kerb with two parallel-parking gaps ≥ 6.5 m long (`parkingSpots`); 4–8 motorbikes on the sidewalk edges. Spawn in the z = −1.5 lane at x = −24 facing +X (`yawRad = -Math.PI / 2`: yaw 0 faces −Z, forward is `(−sin yaw, 0, −cos yaw)`). Ambient: cars both directions at `ROADSIDE_CAR_MPS` in each lane, pedestrians crossing at x = 10 and x = −14 on staggered periods (start offsets differ by ≥ 7 s), two sidewalk walkers. Map-specific tests: at least two pedestrian paths cross both lanes (their z range covers −3…3); car paths stay within their lane (|z − laneCentre| ≤ 0.3).

**Task 5 — `park` (module `park`, 60 x 8 x 40).** Country road along x, 5 m wide, no curbs (surface strip in `Ground` decoration), grass elsewhere. Two gravel lay-bys ≥ 6 x 12 m on alternating sides (`parkingSpots`, surface patches in `ParkingMarkings`). `tree-trunk` solids (0.4 x 0.4 m) spaced ≥ 6 m along both verges outside the lay-bys, canopies as decoration on the trunk; `hedge`/`fence` solids along the map edges. Props: 3–6 `rock` placements on verge edges (never on the road surface), 8–15 each of `stone`, `branch`, `litter` scattered on verges and road edges. Spawn on the road at x = −25 facing +X (`yawRad = -Math.PI / 2`). Ambient: one pedestrian on a footpath crossing the road, one car at `GARAGE_CAR_MPS`. Map-specific tests: no `rock` lies within the road strip (|z − roadCentre| < 2.5); visual-only props produce no colliders (count of park colliders with id prefix `park-prop-stone|branch|litter` is 0).

---

### Task 6: Free-drive map picker and persistence

**Files:**
- Modify: `src/contracts.ts` (`ProgressSaveV1.lastFreeDriveMap: EnvironmentId`), `src/storage/persistence.ts` (default `'garage'`; `validateProgress` keeps progress and uses `'garage'` when the field is missing or not `isEnvironmentId`), `src/runtime-types.ts` (`ScreenContext.selectedFreeDriveMap: EnvironmentId`; `ScreenAction` += `{ type: 'select-free-drive-map'; environmentId: EnvironmentId }`), `src/app.ts` (initialise from `progress.lastFreeDriveMap`; handle the action like `select-vehicle`; `openPreview('sandbox')` uses `context.selectedFreeDriveMap`; lessons unchanged), `src/ui/main-menu.ts` (a `<select id="free-drive-map">` after the vehicle select, options in `ENVIRONMENT_IDS` order), `src/messages.ts` (keys `freeDriveMapLabel`, `mapGarage`, `mapRoadside`, `mapAlley`, `mapTwoWay`, `mapPark` with the Global Constraints copy)
- Test: `src/storage/persistence.test.ts`, `src/ui/main-menu.test.ts`, `src/app.test.ts`

**Interfaces:**
- Consumes: `ENVIRONMENT_IDS`, `isEnvironmentId` (Task 1).
- Produces: `ScreenAction` `select-free-drive-map`; `ScreenContext.selectedFreeDriveMap`.

- [ ] **Step 1: Write failing tests.**
  - persistence: stored `{ version: 1, completedStages: [1, 2], lastVehicle: 'cuv' }` loads as `{ …, lastFreeDriveMap: 'garage' }` with `recordStatus.progress === 'persistent'` (not reset); stored `lastFreeDriveMap: 'mall'` loads `'garage'` with stages kept; round-trip of `'park'`.
  - main menu: select `#free-drive-map` has 5 options with values in `ENVIRONMENT_IDS` order and the Vietnamese labels; its value reflects `context.selectedFreeDriveMap`; changing it emits `{ type: 'select-free-drive-map', environmentId: 'alley' }`; label `for` targets it.
  - app: after `select-free-drive-map` `'park'`, `free-drive` calls `loadSceneAssets('park', …)` and `saveProgress` receives `lastFreeDriveMap: 'park'`; then `start` stage 3 calls `loadSceneAssets('roadside', …)`.
- [ ] **Step 2: Run** `npx vitest run src/storage/persistence.test.ts src/ui/main-menu.test.ts src/app.test.ts` — FAIL.
- [ ] **Step 3: Implement** the listed changes.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run` — PASS.
- [ ] **Step 5: Commit** `feat(ui): free-drive map picker remembered with progress (#52)`.

---

### Task 7: Environment candidate review, then STOP for approval

**Files:**
- Modify: `tools/asset-workflow.mjs` (`review --environment <id> --candidate <root> --out <dir>`; `check --environment <id> --candidate <root>`; candidate ids accepted only with `--candidate`), `tests/browser/fixtures/phase-8.ts` (accept every `isEnvironmentId`; per-map `environment` viewpoint and background from a table keyed by id, new maps sky `#b7c4cf`; spawn from `sandboxSpawn`), new `tests/browser/environment-review.spec.ts`
- Docs: `docs/asset-pipeline.md` (how to review an environment candidate)

**Interfaces:**
- Env vars for the spec: `PARK_CORE_REVIEW_ENVIRONMENT`, `PARK_CORE_REVIEW_CANDIDATE`, `PARK_CORE_REVIEW_OUTPUT` (same pattern as `asset-review.spec.ts`).
- Review output per map `<out>/<id>/`: `review.html`, PNGs for shots `environment`, `overhead` (25 m high, whole map), `chase`, `driver`, `driver-left`, `driver-right`, `mirror-rear`, `props`, each with sedan and CUV; `metrics.json` with triangles, bytes, main-pass draw calls (must be <= 100), and SHA-256. `<out>/index.html` links all maps and lists hashes.

- [ ] **Step 1: Write the review spec** that routes `**/assets/environments/<id>.glb` to the candidate bytes, opens `phase-8.html?vehicle=<v>&environment=<id>`, captures the shots, asserts `ready`, zero page errors and main-pass calls <= 100.
- [ ] **Step 2: Run** for one map: `node tools/generate-assets.mjs --environment alley --out <scratch>/cand` then `npm run assets:review -- --environment alley --candidate <scratch>/cand --out <scratch>/review-alley` — expect `report.json` `automated: "passed"`.
- [ ] **Step 3: Generate all three candidates** into one candidate root and run the review for each into one fresh output directory.
- [ ] **Step 4: Commit** `test(assets): environment candidate review for new maps (#52)`.
- [ ] **Step 5: STOP.** Publish the review page (screenshots of all three maps with hashes and metrics) to the developer and wait. Do not write the new GLBs to `public/` before the developer approves the captures and the three hashes. If they request changes, fix in the owning map task's files, regenerate and re-review.

---

### Task 8: Promotion (only after approval)

**Files:**
- Modify: `src/world/environments.ts` (`PROMOTED_ENVIRONMENT_IDS` = all five), `tools/generate-assets.mjs` (`CANDIDATE_ENVIRONMENT_IDS` empty), `public/assets/environments/{alley,two-way,park}.glb` (generated), `docs/asset-pipeline.md` (approval record with date, PR and the three SHA-256), `README.md` (maps list + one screenshot per new map under `docs/images/maps/`), `tests/browser/driving.spec.ts` or a new `tests/browser/maps.spec.ts`

- [ ] **Step 1: Write failing e2e** `maps.spec.ts`: for each of `alley`, `two-way`, `park`: main menu → choose map → free drive → canvas renders, no page errors, main-pass draw calls <= 100; reload keeps the chosen map.
- [ ] **Step 2: Run** `npx playwright test maps.spec.ts` — FAIL (GLBs 404).
- [ ] **Step 3: Promote:** `node tools/generate-assets.mjs`; confirm the three public GLBs' SHA-256 equal the approved hashes; record them.
- [ ] **Step 4: Run** `npm run build && npm run assets:check && npx vitest run && npx playwright test` — all PASS; garage/roadside hashes unchanged.
- [ ] **Step 5: Commit** `feat(maps): promote approved alley, two-way and park maps (#52)`.
