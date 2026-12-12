# Test-Drive World Elements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Free-drive (Lái tự do) menu switches for people, moving cars and obstacles, saved between visits and applied when the drive starts.

**Architecture:** A small pure module `src/world/world-elements.ts` owns the type, defaults, validation and the two filters (ambient schedule entries, prop placements). The app keeps the choice in context and progress like `selectedConditions`; `preview.ts` receives it next to `conditions` and builds actors, prop meshes and colliders from the filtered lists. The main-menu setup panel gets a "Thế giới" checkbox group.

**Tech Stack:** TypeScript, Vite, Vitest (`npm test`), Playwright (`npm run test:browser`), three.js.

**Spec:** `docs/superpowers/specs/2026-12-12-test-drive-world-elements-design.md` (issue #59, part of #44)

## Global Constraints

- Defaults all on: `{ pedestrians: true, cars: true, obstacles: true }` — the world looks as today.
- Lessons never read the choice (they keep `scenario.actors` / `scenario.obstacles`).
- Prop meshes and prop colliders always come from the same filtered placement list.
- `ProgressSaveV1.version` stays `1`; a missing or malformed `lastWorldElements` loads as the defaults.
- UI copy is Vietnamese, in `src/messages.ts`: group "Thế giới", "Người đi bộ", "Xe đang chạy", "Vật cản", note "Bản đồ này không có vật cản".
- Garage and roadside have no layout props: the obstacle checkbox is disabled there with the note.
- No GLB, prop or actor-path changes.

## Review Focus

1. Obstacles off on a layout map: no `obstacle` collider from a prop remains (driving through a hidden parked car must not stop the car) — Task 1 test.
2. Old saves without `lastWorldElements`, or with a non-boolean field, load as defaults without dropping the rest of progress — Task 2 test.
3. The collider cache must not return the obstacles-on list after obstacles are switched off (cache keyed by map only would) — Task 1 test.
4. All switches off on a map still starts a drive with zero actors (no crash on an empty ambient schedule) — Task 1 test.
5. Switching map to garage after turning obstacles off keeps the saved `obstacles: false` (disabled ≠ reset) — Task 3 test.

---

### Task 1: World-elements module and filters

**Files:**
- Create: `src/world/world-elements.ts`, `src/world/world-elements.test.ts`
- Modify: `src/world/actor-schedules.ts` (`scheduleForMode`), `src/world/colliders.ts` (`collidersForEnvironment`, `layoutColliders`)
- Test: `src/world/world-elements.test.ts`, existing `src/world/colliders.test.ts`, `src/world/actors.test.ts`

**Interfaces:**
- Produces:
  - `interface WorldElements { readonly pedestrians: boolean; readonly cars: boolean; readonly obstacles: boolean }`
  - `const DEFAULT_WORLD_ELEMENTS: WorldElements` (frozen, all true)
  - `function isWorldElements(value: unknown): value is WorldElements` — object with exactly-boolean `pedestrians`, `cars`, `obstacles`
  - `function filterAmbient(entries: readonly AmbientActorEntry[], elements: WorldElements): readonly AmbientActorEntry[]` — drops `actor.kind === 'pedestrian'` when `!pedestrians`, `'car'` when `!cars`
  - `function filterProps(placements: readonly PropPlacement[], elements: WorldElements): readonly PropPlacement[]` — `[]` when `!obstacles`, else `placements` unchanged
  - `function hasObstacles(environmentId: EnvironmentId): boolean` — `(mapLayouts[id]?.props.length ?? 0) > 0`
  - `scheduleForMode` sandbox mode becomes `{ kind: 'sandbox'; environmentId; worldElements?: WorldElements }` (absent = defaults) and filters `ambientSchedules[id]` with `filterAmbient`.
  - `collidersForEnvironment(id: EnvironmentId, elements: WorldElements = DEFAULT_WORLD_ELEMENTS)`; `layoutColliders` uses `propColliders(filterProps(layout.props, elements))`; cache key `` `${id}:${elements.obstacles}` ``.

- [ ] **Step 1: Write the failing tests** in `src/world/world-elements.test.ts`:
  - `isWorldElements` accepts `DEFAULT_WORLD_ELEMENTS` and `{pedestrians:false,cars:true,obstacles:false}`; rejects `null`, `{}`, `{pedestrians:'no',cars:true,obstacles:true}`.
  - `filterAmbient(ambientSchedules['two-way'], {...DEFAULT_WORLD_ELEMENTS, pedestrians:false})` has no `pedestrian` kinds and keeps every car; all-off returns `[]`.
  - `scheduleForMode({kind:'sandbox', environmentId:'alley', worldElements:{pedestrians:true,cars:false,obstacles:true}}).schedule.entries` contains only pedestrians; `createActorWorld` on an all-off schedule then `stepActors` for 5 s yields `actorPoses(...).length === 0`.
  - `filterProps(mapLayouts.alley.props, {...DEFAULT_WORLD_ELEMENTS, obstacles:false})` is `[]`.
  - `collidersForEnvironment('alley', {...DEFAULT_WORLD_ELEMENTS, obstacles:false})` contains no id from `mapLayouts.alley.props`, and calling `collidersForEnvironment('alley')` afterwards still contains every solid prop id (cache isolation).
  - `hasObstacles('garage') === false`, `hasObstacles('roadside') === false`, `hasObstacles('park') === true`.
- [ ] **Step 2: Run** `npx vitest run src/world/world-elements.test.ts` — expected FAIL (module not found).
- [ ] **Step 3: Implement** the module and the two signature changes above. `world-elements.ts` must not import `actor-schedules.ts` (avoid a cycle: the schedule imports the filter).
- [ ] **Step 4: Run** `npx vitest run src/world` — expected PASS, existing collider/actor tests unchanged.
- [ ] **Step 5: Commit** `feat(test-drive): world-element filters for actors, props and colliders (#59)`

### Task 2: Persistence, app context and drive wiring

**Files:**
- Modify: `src/contracts.ts` (`ProgressSaveV1.lastWorldElements: WorldElements`), `src/storage/persistence.ts` (default + `validateProgress`), `src/runtime-types.ts` (context `selectedWorldElements: WorldElements`; action `{ type: 'select-world-elements'; elements: WorldElements }`), `src/app.ts` (init from progress at both load sites, action case, pass to preview), `src/render/preview.ts` (option `worldElements: WorldElements` beside `conditions`; feed `scheduleForMode`, `collidersForEnvironment`, `createPropsScene(filterProps(...))` in sandbox only)
- Test: `src/storage/persistence.test.ts`, `src/app.test.ts`

**Interfaces:**
- Consumes: Task 1 exports.
- Produces: `context.selectedWorldElements`, action `select-world-elements` (Task 3 dispatches it).

- [ ] **Step 1: Write the failing tests:**
  - persistence: a v1 save without `lastWorldElements` loads with `lastWorldElements` equal to `DEFAULT_WORLD_ELEMENTS` and keeps its `completedStages`; a save with `lastWorldElements: {pedestrians:1}` loads defaults; `{pedestrians:false,cars:true,obstacles:false}` round-trips.
  - app: dispatching `{type:'select-world-elements', elements:{pedestrians:false,cars:true,obstacles:true}}` updates `selectedWorldElements` and saves progress with that `lastWorldElements` (follow the existing `select-conditions` test's harness); starting free drive passes `worldElements` to the preview factory, and starting a lesson passes it too but preview ignores it for lessons (assert on the lesson path only if the existing test double exposes the options).
- [ ] **Step 2: Run** `npx vitest run src/storage src/app.test.ts` — expected FAIL.
- [ ] **Step 3: Implement**, mirroring `select-conditions` (save, `refreshPersistence`, `drawScreen`). In `preview.ts` use the elements only when `mode.kind !== 'lesson'`; lessons call `collidersForScenario` and the unfiltered props as now.
- [ ] **Step 4: Run** `npm run typecheck` and `npm test` — expected PASS.
- [ ] **Step 5: Commit** `feat(test-drive): save world elements and apply them at drive start (#59)`

### Task 3: Menu switches, copy and capture

**Files:**
- Modify: `src/ui/main-menu.ts` (group after the weather select), `src/messages.ts`, `src/style.css` or `src/ui/theme.css` only if the group needs spacing
- Test: `src/ui/main-menu.test.ts`, `tests/browser/` (extend the existing free-drive menu smoke)

**Interfaces:**
- Consumes: `context.selectedWorldElements`, action `select-world-elements`, `hasObstacles`.

- [ ] **Step 1: Write the failing tests** in `main-menu.test.ts`:
  - a `fieldset` with legend "Thế giới" holds checkboxes `#world-pedestrians`, `#world-cars`, `#world-obstacles`, checked from `selectedWorldElements`.
  - unchecking `#world-cars` dispatches `select-world-elements` with `{pedestrians:true,cars:false,obstacles:true}`.
  - with `selectedFreeDriveMap: 'garage'` and `obstacles:false`: `#world-obstacles` is disabled, still unchecked, described by a note "Bản đồ này không có vật cản"; on `'alley'` it is enabled with no note.
  - the free-drive start button stays disabled while input is blocked (unchanged behaviour still passes).
- [ ] **Step 2: Run** `npx vitest run src/ui/main-menu.test.ts` — expected FAIL.
- [ ] **Step 3: Implement** with the switch-style checkbox pattern from `src/ui/view-settings.ts` (native checkbox, whole row is its label); add the copy keys to `messages.ts`.
- [ ] **Step 4: Run** `npm test` then `npm run test:browser` — expected PASS. Extend the browser smoke: on alley, uncheck all three, start free drive, assert the drive opens without console errors.
- [ ] **Step 5: Capture** the setup panel (alley, cars off) to `docs/images/test-drive-world/menu-world-elements.png` and an alley drive with obstacles off; commit with
  `feat(test-drive): world element switches in the free-drive menu (#59)`.

### Task 4: Finish

- [ ] `npm run build`, `npm test`, `npm run test:browser` all pass.
- [ ] PR "Test-Drive world elements" with "Closes #59 · Part of #44", screenshots linked by commit-pinned `?raw=true` URLs.
