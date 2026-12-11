# Weather Elements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-drive time of day and weather that change lighting, visibility and tyre grip, with headlights and wipers (sub-issue #56, part of #44).

**Architecture:** Pure condition tables (`src/world/weather/`) decide grip, fog, rain strength and covered areas. A render module swaps GLB unlit materials to Lambert at scene creation and owns the lights, fog, sky, rain and lightning; the view system calls it before each pass so covered cameras get indoor light. Headlights/wipers are new input actions carried in telemetry; the preview step feeds a grip multiplier to the rig.

**Tech Stack:** TypeScript, three 0.187, cannon-es 0.20, Vitest (`npm test`), Playwright (`npm run test:browser`).

**Spec:** `docs/superpowers/specs/2026-12-11-weather-elements-design.md`

## Global Constraints

- No GLB, `tools/asset-designs/*` or asset-pipeline change. No candidate review is involved.
- No shadows. At most 4 lights at once: 1 hemisphere, 1 directional, 2 headlight spots.
- Mirror glass `MirrorSurface*` stays `MeshBasicMaterial` (loader + `src/views/cameras.ts` require it).
- Lesson overlays (`src/render/lesson-scene.ts`) stay unlit.
- Lessons always use `{ timeOfDay: 'noon', weather: 'clear' }`; every existing lesson test must still pass unchanged.
- Grip multiplier outdoors: clear/cloudy/fog 1, light rain 0.75, heavy rain 0.6, storm 0.55; covered: 1.
- Fog far distance: fog 25 m, storm 40 m, heavy rain 60 m, light rain 120 m, clear/cloudy none.
- Indoors ignores time of day and weather: steady indoor light, no fog, no rain, dry grip, no hints.
- Keys: `KeyL` headlights, `KeyK` wipers. Gamepad button 10 (L3) headlights. Wipers on gamepad via pause panel.
- All user-facing strings are Vietnamese, in `src/messages.ts` (`vi`).
- Driving runs under pointer lock: no clickable HUD controls; toggles go on keys and in the pause panel.
- Each commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Old saves without `lastTimeOfDay`/`lastWeather` (or with junk values) load as noon/clear, never throw. → Task 1 test.
2. Garage (default map, wholly covered) at night/storm stays lit and dry: no fog, no rain, grip 1, no hints. → Tasks 2, 4, 6 tests.
3. Mirrors still render after the material swap (glass untouched, other meshes lit in mirror passes). → Task 3 test.
4. Toggling headlights/wipers from the pause panel while paused applies on resume, and state resets each new drive. → Task 5 test.
5. A lesson started after choosing night/storm in free drive runs at noon/clear. → Task 7 test.

---

### Task 1: Conditions model and persistence

**Files:**
- Create: `src/world/weather/conditions.ts`, `src/world/weather/conditions.test.ts`
- Modify: `src/contracts.ts` (ProgressSaveV1), `src/storage/persistence.ts` (defaults + parse), `src/storage/persistence.test.ts`

**Interfaces:**
- Produces:
  - `type TimeOfDay = 'daybreak' | 'daytime' | 'noon' | 'afternoon' | 'sunset' | 'night'`
  - `type Weather = 'clear' | 'cloudy' | 'fog' | 'light-rain' | 'heavy-rain' | 'storm'`
  - `interface Conditions { readonly timeOfDay: TimeOfDay; readonly weather: Weather }`
  - `TIMES_OF_DAY: readonly TimeOfDay[]`, `WEATHERS: readonly Weather[]` (menu order as above)
  - `LESSON_CONDITIONS: Conditions` = noon/clear
  - `isTimeOfDay(v: unknown): v is TimeOfDay`, `isWeather(v: unknown): v is Weather`
  - `gripMultiplier(weather: Weather, covered: boolean): number`
  - `fogFarM(weather: Weather): number | null`
  - `rainStrength(weather: Weather): number` — 0 clear/cloudy/fog, 0.35 light, 0.7 heavy, 1 storm
  - `ProgressSaveV1.lastTimeOfDay: TimeOfDay`, `ProgressSaveV1.lastWeather: Weather`

- [ ] **Step 1: Write failing tests** in `conditions.test.ts`:
  `gripMultiplier('light-rain', false) === 0.75`, `('heavy-rain', false) === 0.6`, `('storm', false) === 0.55`, `('storm', true) === 1`, `('fog', false) === 1`; `fogFarM('fog') === 25`, `('storm') === 40`, `('heavy-rain') === 60`, `('light-rain') === 120`, `('clear') === null`; `rainStrength` values above; `isWeather('snow') === false`; `TIMES_OF_DAY.length === 6`.
  In `persistence.test.ts`: a saved progress without the two fields, and one with `lastWeather: 'snow'`, both load with `lastTimeOfDay: 'noon'`, `lastWeather: 'clear'`; a valid pair round-trips.
- [ ] **Step 2:** `npx vitest run src/world/weather src/storage/persistence.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement the module; add the two fields to `ProgressSaveV1`, `DEFAULT_PROGRESS` and the progress parser (fallback per field, like `lastFreeDriveMap`). Fix any fixture that builds a `ProgressSaveV1` literally (`npm run typecheck` finds them).
- [ ] **Step 4:** Same command → PASS; `npm run typecheck` clean.
- [ ] **Step 5:** Commit `feat(weather): conditions model and saved choice (#56)`.

### Task 2: Covered areas per map

**Files:**
- Create: `src/world/weather/covered.ts`, `src/world/weather/covered.test.ts`

**Interfaces:**
- Consumes: `CARPARK_FLOORS_Y` from `src/world/maps/carpark.ts`, `environmentDimensions`.
- Produces: `isCovered(environmentId: EnvironmentId, point: Vec3Data): boolean`

Covered areas are axis-aligned boxes in map space. `garage`: the whole map (`environmentDimensions.garage`, any y below the ceiling). `carpark`: the deck footprint (read the deck plan in `carpark.ts`: L1/L2 slabs) for y below `CARPARK_FLOORS_Y[2]` (L0 and L1 under the L2 slab); the open roof (y ≥ L2) and any street strip outside the deck footprint are outdoor. Every other map: none.

- [ ] **Step 1: Failing tests:** garage `[0, 1.2, 0]` covered; roadside `[0, 1.2, 0]` not; carpark a point on L1 (`y = 2.8 + 1.2`) inside the deck footprint covered; same x/z at `y = 5.6 + 1.2` not covered; carpark L0 point inside footprint covered; a point outside the garage bounds not covered.
- [ ] **Step 2:** run `npx vitest run src/world/weather/covered.test.ts` → FAIL.
- [ ] **Step 3:** Implement `isCovered` with a `Record<EnvironmentId, readonly Box[]>` (compile error if a map is missing).
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat(weather): covered areas for garage and car park decks (#56)`.

### Task 3: Lit materials at scene creation

**Files:**
- Create: `src/render/lit-materials.ts`, `src/render/lit-materials.test.ts`
- Modify: `src/render/asset-scene.ts` (`createAssetScene` calls it on `assets.environment` and `assets.vehicle` before anything clones them), `src/render/actors-scene.ts` (placeholder pedestrian → `MeshLambertMaterial`)

**Interfaces:**
- Produces:
  - `makeLit(root: Object3D): LitMaterials`
  - `interface LitMaterials { setEmissiveFloor(fraction: number): void }` — sets `emissive = color × fraction` on the `Dashboard` mesh materials only (0 = none).
  - `KEEP_UNLIT(name: string): boolean` exported for tests.

Swap every `MeshBasicMaterial` to `MeshLambertMaterial` copying `color`, `map`, `vertexColors`, `transparent`, `opacity`, `side`, `alphaTest`, `depthWrite`, `name`; dispose the old one; share one new material per old material (materials are shared across meshes). Keep unlit when the mesh or any ancestor name matches: `MirrorSurface*`, `*Lit` (e.g. `BrakeLampsLit`), `IndicatorLeftLamp`, `IndicatorRightLamp`, `ParkingBrakeLamp`, `GearLamp*`, `SpeedometerNeedle`.

- [ ] **Step 1: Failing tests:** a tree with `Wall` (basic), `MirrorSurfaceRear` (basic), `BrakeLampsLit/child` (basic), `GearLampD` (basic), two meshes sharing one basic material → after `makeLit`: `Wall` is `MeshLambertMaterial` with the same colour; mirror, lamp child and gear lamp still `MeshBasicMaterial`; the two sharing meshes share one Lambert instance; the old material's `dispose` was called once. `setEmissiveFloor(0.15)` on a `Dashboard` mesh with colour `#808080` gives emissive ≈ `0.0754` per channel (linear) — compare with `color.clone().multiplyScalar(0.15)`.
  In `asset-scene.test.ts`: `createAssetScene` leaves `MirrorSurface*` as `MeshBasicMaterial` (existing fixture `src/test/vehicle-template.ts`).
- [ ] **Step 2:** `npx vitest run src/render/lit-materials.test.ts src/render/asset-scene.test.ts` → FAIL.
- [ ] **Step 3:** Implement; `createAssetScene` keeps the `LitMaterials` handle and exposes it as `AssetScene.lit: LitMaterials`.
- [ ] **Step 4:** Run the two files plus `src/views/views.test.ts src/render/preview.test.ts` → PASS (mirror contract still holds).
- [ ] **Step 5:** Commit `feat(render): lit materials swapped in at scene creation (#56)`.

### Task 4: Lighting presets

**Files:**
- Create: `src/render/lighting-presets.ts`, `src/render/lighting-presets.test.ts`

**Interfaces:**
- Consumes: `Conditions`, `fogFarM` (Task 1).
- Produces:
  ```ts
  interface LightingState {
    readonly sunDirection: Vec3Data;      // unit, pointing from the sun to the ground
    readonly sunColor: number; readonly sunIntensity: number;
    readonly skyColor: number; readonly groundColor: number; readonly hemiIntensity: number;
    readonly background: number; readonly fogColor: number; readonly fogFarM: number | null;
    readonly dashboardEmissive: number;   // fraction for LitMaterials.setEmissiveFloor
  }
  lightingFor(conditions: Conditions, covered: boolean): LightingState
  INDOOR_LIGHTING: LightingState         // fogFarM null, sunIntensity 0
  ```
Time of day sets sun angle/colour/intensity and sky; weather scales: cloudy moves ~60% of sun into hemisphere and greys the sky; rain/storm darker; fog colour = background. Night: moon (cool blue, low intensity), dark sky, `dashboardEmissive` 0.15 (sunset/daybreak 0.08, otherwise 0). `covered` returns `INDOOR_LIGHTING` whatever the conditions. Exact numbers are tuned in Task 8; noon/clear must keep maps close to today's look (sun + hemi summed ≈ 1 on a horizontal face).

- [ ] **Step 1: Failing tests:** sun intensity: noon > afternoon > sunset > night; `lightingFor({night,clear}, false).sunIntensity < 0.2`; storm `hemiIntensity + sunIntensity` < clear's at the same time; `fogFarM` equals `fogFarM(weather)` outdoors and null when covered; `lightingFor(any, true)` deep-equals `INDOOR_LIGHTING` for all 36 combinations; noon/clear `sunDirection[1] < -0.8`; sunset `sunDirection[1] > -0.3`; night `dashboardEmissive === 0.15`, noon `0`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement as a table per `TimeOfDay` plus a per-`Weather` modifier. **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat(render): lighting presets per time of day and weather (#56)`.

### Task 5: Headlight and wiper controls

**Files:**
- Modify: `src/contracts.ts` (InputAction, VehicleTelemetry), `src/vehicle/rig.ts`, `src/input/controller.ts`, `src/input/profiles.ts` (default L3 = 10 for headlights), `src/vehicle/vehicle.test.ts`, `src/input/input.test.ts`, `src/ui/controls-guide.ts` (list the two keys)

**Interfaces:**
- Produces:
  - `InputAction` adds `{ type: 'toggle-headlights' }` and `{ type: 'toggle-wipers' }`
  - `VehicleTelemetry.headlights: boolean`, `VehicleTelemetry.wipers: boolean` (rig always sets them; false at `settle`)
  - `VehicleRig.setGrip(multiplier: number): void` — every wheel `frictionSlip = profile.frictionSlip × multiplier`; throws `RangeError` unless `0 < multiplier ≤ 1`.

Toggles live in the rig next to `indicator` (state, not physics); `settle` resets both to false. Gamepad button 10 is an edge-triggered press like the indicator buttons, read only when the calibrated profile has it free (not mapped to another action).

- [ ] **Step 1: Failing tests:** rig: after `settle`, telemetry `headlights === false`; `applyInput` with `toggle-headlights` twice → true then false; `toggle-wipers` → `wipers === true`; `settle` again → both false; `setGrip(0.55)` sets each `vehicle.wheelInfos[i].frictionSlip` to `profile.frictionSlip * 0.55`; `setGrip(0)` and `setGrip(1.2)` throw. Controller: `KeyL` keydown enqueues `toggle-headlights`, `KeyK` → `toggle-wipers`, repeat keydown enqueues nothing; gamepad button 10 rising edge enqueues `toggle-headlights` once.
- [ ] **Step 2:** `npx vitest run src/vehicle/vehicle.test.ts src/input/input.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Fix telemetry literals in fixtures (`npm run typecheck`).
- [ ] **Step 4:** run → PASS; `npm test` green.
- [ ] **Step 5:** Commit `feat(vehicle): headlight and wiper toggles, grip multiplier (#56)`.

### Task 6: Weather scene (lights, sky, fog, rain, headlights) and per-view hook

**Files:**
- Create: `src/render/weather-scene.ts`, `src/render/weather-scene.test.ts`
- Modify: `src/views/cameras.ts` (`createViews` options gain `beforeView?: (camera: Camera) => void`, called before the mirror passes, main render and overhead pass with that pass's camera), `src/views/views.test.ts`

**Interfaces:**
- Consumes: `lightingFor`, `INDOOR_LIGHTING` (Task 4), `isCovered` (Task 2), `rainStrength` (Task 1), `LitMaterials` (Task 3), telemetry `headlights` (Task 5).
- Produces:
  ```ts
  createWeatherScene(options: {
    scene: Scene; vehicle: Object3D; lit: LitMaterials;
    environmentId: EnvironmentId; conditions: Conditions;
    rainCount: number;                 // from graphics preset, see below
    random?: () => number;
  }): WeatherScene
  interface WeatherScene {
    beforeView(camera: Camera): void;  // applies lighting for covered/outdoor at camera position
    update(dtS: number, telemetry: VehicleTelemetry, camera: Camera): void; // rain follows camera, headlights, lightning
    dispose(): void;
  }
  rainCountFor(preset: GraphicsPreset): number   // high 6000, balanced 3000, performance 1200, custom 3000
  ```
Adds one `HemisphereLight`, one `DirectionalLight` (target follows the car), two `SpotLight`s parented to `vehicle` at the front corners (from the profile body size and front overhang, ~0.65 m high, aimed 3° down, distance 40 m, angle ~0.45 rad, penumbra 0.4, visible only when `telemetry.headlights`), `scene.fog = Fog | null`, `scene.background = Color`, and a `Points`/`LineSegments` rain streak system in a box around the camera (hidden when `rainStrength === 0` or the camera is covered; storm tilts streaks ~15°). Storm lightning: random flash every 8–20 s raising hemisphere intensity ×4 for 0.12 s (deterministic with `random`). `beforeView` sets light colours/intensities, fog, background and `lit.setEmissiveFloor` from `lightingFor(conditions, isCovered(env, cameraWorldPos))`. Wire it into `src/render/preview.ts`: build after `createAssetScene`, pass `beforeView` to `createViews`, call `update` each rendered frame, push `dispose` to cleanups.

- [ ] **Step 1: Failing tests:** scene has exactly 4 lights after creation (count `isLight` in traverse); garage + `{night, storm}` and a camera at `[0,1.2,0]`: after `beforeView`, `scene.fog === null`, directional intensity 0, rain object not visible after `update`; roadside + `{noon, fog}`: `scene.fog.far === 25`; headlights `visible` follows `telemetry.headlights`; `rainCountFor('performance') === 1200`; storm with a stubbed `random` produces a flash (hemisphere intensity > base) within 20 s of `update` steps; `dispose` removes all added objects and sets `scene.fog = null`. In `views.test.ts`: `beforeView` is called once per pass with the pass camera (mirror passes, main, overhead when enabled).
- [ ] **Step 2:** `npx vitest run src/render/weather-scene.test.ts src/views/views.test.ts` → FAIL.
- [ ] **Step 3:** Implement and wire into preview (conditions come from `PrototypeOptions.conditions`, added in Task 7; until then use `LESSON_CONDITIONS` default so this task stands alone).
- [ ] **Step 4:** run → PASS; `npm test` green.
- [ ] **Step 5:** Commit `feat(render): weather scene with sky, fog, rain and headlights (#56)`.

### Task 7: Session conditions, grip, windscreen drops, HUD and hints

**Files:**
- Create: `src/render/windscreen.ts`, `src/render/windscreen.test.ts`, `src/world/weather/hints.ts`, `src/world/weather/hints.test.ts`
- Modify: `src/render/preview.ts` (`PrototypeOptions.conditions: Conditions`; each physics step `rig.setGrip(gripMultiplier(weather, isCovered(env, carPos)))`; drops overlay; hint event), `src/app.ts` (lesson → `LESSON_CONDITIONS`, free drive → context selection), `src/ui/hud.ts` (headlight + wiper indicators, hint line), `src/messages.ts`, `src/render/preview.test.ts`, `src/app.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 2, 5, 6.
- Produces:
  - `PreviewEvents.onWeatherHint?(key: MessageKey | null): void` — emitted on change only
  - `weatherHint(conditions: Conditions, covered: boolean, t: Pick<VehicleTelemetry,'headlights'|'wipers'>): MessageKey | null` — `'headlightsHint'` when outdoors, lights off and (`night` or `fog`); else `'wipersHint'` when outdoors, `rainStrength > 0`, wipers off; else null
  - `stepDrops(state: DropsState, dtS: number, rain: number, wipers: boolean, random: () => number): DropsState`; `DropsState = { readonly drops: readonly Drop[]; readonly sinceWipeS: number }`; build-up `rain × 12` drops/s capped at 150; with wipers on, every 1.0 s all drops clear; covered or `rain === 0` adds none.
  - `createWindscreenOverlay(parent: HTMLElement): { draw(state: DropsState, visible: boolean): void; dispose(): void }` — 2D canvas over the game canvas, `pointer-events: none`, `aria-hidden`; visible only in driver camera mode.
  - Messages (vi): `headlightsHint: 'Trời tối hoặc sương mù: bật đèn pha (L)'`, `wipersHint: 'Trời mưa: bật gạt mưa (K)'`, `headlights: 'Đèn pha'`, `wipers: 'Gạt mưa'`, plus option names in Task 8.

- [ ] **Step 1: Failing tests:** hints: night outdoors lights off → `headlightsHint`; same covered → null; light rain wipers off lights on → `wipersHint`; noon clear → null. Drops: 2 s of `rain 1` → 24 drops; 20 s → 150 (cap); with wipers on, after 1.0 s → 0 drops; `rain 0` → none. Preview: a sandbox with `{noon, storm}` on `roadside` calls `rig.setGrip(0.55)` (spy) and on `garage` `setGrip(1)`; app: choosing storm then starting a lesson passes `LESSON_CONDITIONS` to the preview (Review Focus 5); `preview.enqueue({ type: 'toggle-headlights' })` while paused (what the Task 8 pause button does) shows `headlights: true` in the first telemetry after resume (Review Focus 4).
- [ ] **Step 2:** run the five test files → FAIL.
- [ ] **Step 3:** Implement. HUD: two lamps next to the indicator lamps using existing `indicator-lamp`-style markup (`data-on`), hint shown in the existing notice/hint area style.
- [ ] **Step 4:** run → PASS; `npm test`, `npm run typecheck` green.
- [ ] **Step 5:** Commit `feat(weather): wet grip, windscreen drops, HUD lamps and hints (#56)`.

### Task 8: Menu selects, pause toggles, tuning and screenshots

**Files:**
- Modify: `src/ui/main-menu.ts` (two selects after the map select, id `free-drive-time` / `free-drive-weather`, garage note), `src/runtime-types.ts` (`ScreenContext.selectedConditions: Conditions`; `ScreenAction` adds `{ type: 'select-conditions'; conditions: Conditions }` and `{ type: 'toggle-headlights' | 'toggle-wipers' }`), `src/app.ts`, `src/ui/session-popups.ts` (pause panel buttons "Đèn pha: Bật/Tắt", "Gạt mưa: Bật/Tắt" that enqueue the actions), `src/messages.ts`, `src/ui/main-menu.test.ts`, `src/ui/session-popups.test.ts`, `tests/browser/*` (one journey), `src/render/lighting-presets.ts` (tuned numbers), `docs/images/weather/*.png`, `README.md`
- Messages (vi): `timeOfDayLabel: 'Thời điểm'`, `weatherLabel: 'Thời tiết'`, times `Bình minh, Buổi sáng, Giữa trưa, Buổi chiều, Hoàng hôn, Ban đêm`; weathers `Trời quang, Nhiều mây, Sương mù, Mưa nhỏ, Mưa to, Giông bão`; `indoorWeatherNote: 'Bản đồ trong nhà: thời tiết không ảnh hưởng'`.

- [ ] **Step 1: Failing tests:** main menu renders both selects with 6 options each in the order of `TIMES_OF_DAY`/`WEATHERS`, preselected from context; change emits `select-conditions`; garage selected shows `indoorWeatherNote`, roadside does not. App: `select-conditions` saves `lastTimeOfDay`/`lastWeather` and a reload restores them. Pause panel: both buttons present in free drive and lessons, label reflects telemetry state, click enqueues the action.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS; `npm test`, `npm run typecheck`, `npm run build` green.
- [ ] **Step 5: Tune and capture.** `npm run dev`, drive each of the six maps at noon/clear, sunset/cloudy, night/clear (headlights on), noon/fog and afternoon/storm; adjust only `lighting-presets.ts` numbers. Check noon/clear against the approved review captures (close, with face shading). Measure frame time on `balanced` at night/storm in the car park against noon/clear; if it drops by more than 15%, lower `rainCountFor` values. Save one capture per condition on roadside plus carpark L1 night and garage night to `docs/images/weather/`; add a short README section with them.
- [ ] **Step 6:** Browser journey: choose night + heavy rain, start free drive on roadside, press `L` and `K`, assert HUD headlight and wiper lamps `data-on="true"`. `npm run test:browser` → PASS.
- [ ] **Step 7:** Commit `feat(weather): menu choice, pause toggles, tuned presets and captures (#56)`.
