# Main Menu Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the main menu (#133) so each choice appears once, sits with the mode it affects, and is made with visible tiles.

**Architecture:** `renderMainMenu` keeps composing the page and hands two panels to new files. Tiles are native radio
buttons from one shared helper. The turning car is a renderer owned by the app, not by the menu, because the menu is
rebuilt after every choice. Pictures are files made from the real models by one command.

**Tech Stack:** TypeScript, three.js 0.187, Vite, Vitest (jsdom), Playwright. No new dependencies.

**Spec:** [2026-12-25-main-menu-redesign-design.md](../specs/2026-12-25-main-menu-redesign-design.md)

## Global Constraints

- All interface text is Vietnamese and lives in `src/messages.ts`.
- Supported windows are 1024 px wide or more. Existing design tokens and fonts only.
- Each picture is at most 60 KB. Pictures are saved for offline use; the English PDF is not.
- Model files and `public/assets/{vehicles,environments}` do not change.
- Titles in the briefing, history, results and guide keep "Giai đoạn N — ".
- Settings and the pause menu keep their current input controls.
- Commit after each task. Push and open the PR only in the last task.

## Review Focus

1. Choosing Sedan, CUV, Sedan before a model has loaded: the last choice is the one shown (Task 3).
2. 3D unavailable, a failed download or a lost graphics context: the still picture shows and no error appears (Task 3).
3. Starting a drive while the car is loading: the load stops and no graphics context stays behind (Task 3).
4. Moving through tiles with the arrow keys: focus stays on the new choice after each redraw (Task 2).
5. A controller connecting while the menu is open: the redraw does not restart the car (Task 3).

---

### Task 1: Menu pictures

**Files:**
- Create: `tools/menu-pictures.mjs`, `src/ui/menu-pictures.ts`, `public/assets/menu/{map-<id>,car-<id>}.webp`, `public/assets/menu/pictures.json`, `src/test/menu-pictures.test.mjs`
- Create: `src/render/car-stage.ts` (scene, lights, bay and camera shared with Task 3), `tests/browser/fixtures/car-picture.{html,ts}`
- Modify: `package.json` (`menu:pictures`), `vite.config.ts` (add `webp` to `globPatterns`), `public/assets/LICENSE`, `tests/browser/affected-map.json`

**Interfaces:**
- Produces: `mapPictureUrl(id: EnvironmentId): string` → `/assets/menu/map-<id>.webp`; `carPictureUrl(id: VehicleId): string` → `/assets/menu/car-<id>.webp`
- Produces: `createCarStage(): { scene: Scene; camera: PerspectiveCamera; setCar(root: Group | null): void; turn(angleRad: number): void; resize(w: number, h: number): void; dispose(): void }` and `START_ANGLE_RAD = 0.75`

- [ ] **Step 1: Write the failing test** in `src/test/menu-pictures.test.mjs`:
  - `pictures.json` has exactly one entry per id in `ENVIRONMENT_IDS` and for `sedan` and `cuv`.
  - Each entry's `model` hash equals the SHA-256 of `public/assets/environments/<id>.glb` or `vehicles/<id>.glb`. The failure message says to run `npm run menu:pictures`.
  - Each picture exists and is at most 60 × 1024 bytes.
- [ ] **Step 2:** Run `npx vitest run src/test/menu-pictures.test.mjs`. Expected: FAIL, no `pictures.json`.
- [ ] **Step 3:** Write `car-stage.ts` and the car fixture: transparent background, `START_ANGLE_RAD`, 800 × 450.
- [ ] **Step 4:** Write `tools/menu-pictures.mjs`. It starts Vite on a free port and opens each map in the phase-8 fixture with the views the guide uses (`tools/guide/shots.mjs`), at 800 × 500. It then opens the car fixture, saves WebP through `canvas.toBlob`, and writes the hashes. `--channel chrome` uses installed Chrome.
- [ ] **Step 5:** Run `npm run menu:pictures -- --channel chrome`, look at all eight pictures, and rerun the test. Expected: PASS.
- [ ] **Step 6: Commit** `feat: take the menu's map and car pictures from the models (#133)`

### Task 2: The new menu

**Files:**
- Create: `src/ui/menu-icons.ts` (`ICONS`, `icon`, `el`, moved from `main-menu.ts`, plus keyboard, gamepad, pedestrian, car and cone icons), `src/ui/choice-tiles.ts`, `src/ui/vehicle-panel.ts`, `src/ui/free-drive-panel.ts`, with a test beside each new panel and `choice-tiles`
- Modify: `src/ui/main-menu.ts`, `src/ui/screens.ts`, `src/ui/offline-status.ts`, `src/ui/help-popup.ts`, `src/ui/guide-links.ts`, `src/ui/session-prepare.ts`, `src/messages.ts`, `src/app.ts` (focus list), `src/style.css`
- Test: `src/ui/main-menu.test.ts`, `src/ui/ui.test.ts`, `src/app.test.ts`, `src/ui/offline-status.test.ts`, `src/ui/help-popup.test.ts`

**Interfaces:**
- Consumes: `mapPictureUrl`, `carPictureUrl`
- Produces:
```ts
export interface Choice<T extends string> { readonly value: T; readonly label: string; decorate?(face: HTMLElement): void }
/** <fieldset id=name> with radios `${name}-${value}`. */
export function renderChoices<T extends string>(parent: HTMLElement, options: {
  readonly name: string; readonly legend: string; readonly choices: readonly Choice<T>[]; readonly value: T;
  readonly className?: string; readonly describedBy?: string; readonly signal: AbortSignal; onChange(value: T): void;
}): HTMLFieldSetElement;
export function renderVehiclePanel(parent: HTMLElement, context: ScreenContext, deps: MainMenuDeps): void;
export function renderFreeDrivePanel(parent: HTMLElement, context: ScreenContext, deps: MainMenuDeps): void;
export function shortStageTitle(stageId: StageId): string; // main-menu.ts: "Garage: khu thử xe"
```
- Produces: group ids `vehicle`, `input-source`, `free-drive-map`, `free-drive-time`, `free-drive-weather`; button `#start-free-drive`; `[data-car-preview]` around the still car picture; `vi.startFreeDrive = 'Bắt đầu'` followed by the hidden text `vi.startFreeDriveSuffix = ' lái tự do'`

- [ ] **Step 1: Write failing tests**
  - `renderChoices`: one checked radio; `change` calls `onChange` with the value; the legend names the group; `describedBy` is set on the fieldset.
  - Header: no "XE" or "ĐIỀU KHIỂN" tag; `#offline-ready` is inside `.menu-header`, before `#install-app`; `#update-available` is outside it.
  - Bar: button texts are exactly `[openHistory, help, settingsTitle]`, then one link, `/guide/park-core-huong-dan-su-dung.pdf`; it comes before the spotlight.
  - Spotlight tags: exactly the car name and the input name; no `//`; `h2` is still `vi.stage4` for lesson 4.
  - Cards: title is `Đường 1 chiều: đỗ song song` for lesson 4; no card contains "ĐANG CHỌN"; `aria-pressed` marks the selection; each has one `aria-hidden` drawing.
  - Vehicle panel holds `#vehicle` and `#input-source` and no free-drive group; the free-drive panel holds the map, time, weather, switches, `vi.sandboxLabel` and `#start-free-drive`, with text `Bắt đầu lái tự do`.
  - Choosing a tile sends the same action as the old dropdown did: `select-vehicle`, `select-input`, `select-free-drive-map`, `select-conditions`.
  - Start buttons are disabled while a controller is not ready; notes for indoor maps and maps without obstacles stay.
  - `app.test.ts`: after changing the map from a focused radio, `document.activeElement.id` is `free-drive-map-park`; the same for `input-source-gamepad`.
  - Help popup has one guide link.
- [ ] **Step 2:** Run `npx vitest run src/ui src/app.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the helper and the panels, then recompose `renderMainMenu`. `inputControls(parent, compact)` becomes `inputControls(parent, style: 'full' | 'compact' | 'tiles')`; only the menu passes `'tiles'`. Remove messages that nothing uses any more.
- [ ] **Step 4:** Split `mountOfflineStatus` into `mountOfflineReady(parent, status)` (header) and `mountOfflineUpdate(parent, status, onUpdate)` (body); `refreshOfflineStatus(layer, status)` updates both in place.
- [ ] **Step 5:** Move the approved mockup's styles into `src/style.css` with the design tokens, visible focus on every tile, and no layout below 1024 px. Delete the old menu rules that nothing uses.
- [ ] **Step 6:** Run the same tests and `npm run typecheck`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: redesign the main menu with visible choices (#133)`

### Task 3: The turning car

**Files:**
- Create: `src/render/car-preview.ts`, `src/render/car-preview.test.ts`
- Modify: `src/world/assets.ts` (export `loadVehicle(id: VehicleId, signal: AbortSignal): Promise<Group>` and `disposeTree`), `src/app.ts`, `src/app.test.ts`

**Interfaces:**
- Consumes: `createCarStage`, `[data-car-preview]`
- Produces:
```ts
export interface CarPreview {
  show(host: HTMLElement, vehicleId: VehicleId): void; // moves the one canvas into host
  hide(): void;     // stops drawing, keeps the loaded car
  release(): void;  // aborts loads, frees the graphics context; show() starts again
}
export function createCarPreview(overrides?: Partial<CarPreviewDeps>): CarPreview;
```
- `AppDeps.carPreview: CarPreview`

- [ ] **Step 1: Write failing tests** with fake renderer, loader and frames:
  - Sedan, CUV, Sedan before any load ends: only the sedan is on the stage, and `data-live` is set on the host.
  - No context, a rejected load, or `webglcontextlost`: no `data-live`, nothing thrown, nothing logged as an error.
  - `release()` during a load aborts its signal; a late result is disposed; `forceContextLoss` was called.
  - A second `show()` with a new host and the same car loads nothing and keeps the turning angle.
  - Reduced motion draws one frame and requests no more. A host out of view requests no frames.
  - App: `show` after a menu draw, `hide` when a popup covers it, `release` before `loadSceneAssets` is called and on `dispose`; never `show` when `offline.status().outdated`.
- [ ] **Step 2:** Run `npx vitest run src/render/car-preview.test.ts src/app.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Loading starts one frame after `show`. The canvas is `aria-hidden` and covers the still picture only once a frame is drawn.
- [ ] **Step 4:** Run the tests and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: show the chosen car turning in the menu (#133)`

### Task 4: Browser checks

**Files:**
- Modify: `tests/ui-journey.ts`, every spec and guide state that uses the old menu controls
- Create: `tests/browser/main-menu.spec.ts`, and its entry in `tests/browser/affected-map.json`

**Interfaces:**
- Produces: `choose(page: Page, group: 'vehicle' | 'input-source' | 'free-drive-map' | 'free-drive-time' | 'free-drive-weather', value: string): Promise<void>` and `startFreeDrive(page: Page): Promise<void>`

- [ ] **Step 1:** Add the helpers and replace the old menu steps. Settings and pause specs keep `selectOption`.
- [ ] **Step 2:** Write `main-menu.spec.ts`: the car goes live (`data-live`) and changes with the switch; with WebGL disabled the still picture shows and "Bắt đầu" stays usable; arrow keys move through the maps with focus kept; no sideways scrolling and no clipped text at 1024 × 576 and 1440 × 900.
- [ ] **Step 3:** Run the specs changed above in installed Chrome. Expected: PASS.
- [ ] **Step 4:** Look at screenshots of the real menu at both sizes, with a keyboard and with a controller chosen, and compare them with the mockup. Fix what differs.
- [ ] **Step 5: Commit** `test: check the redesigned menu in the browser (#133)`

### Task 5: Offline files and the user guide

**Files:**
- Modify: `vite.config.ts` (`globIgnores: ['**/park-core-user-guide-en.pdf']`), `tests/production/offline.spec.ts`, `docs/guide/{vi,en}/*.md`, `docs/guide/changelog.json`, `docs/guide/labels-en.json`, `tools/guide/shots.mjs`, `README.md`
- Rebuilt: `docs/guide/images/*`, both PDFs, `guide.lock.json`

- [ ] **Step 1:** Change the offline spec: the Vietnamese guide opens offline from the menu link; the English PDF is not in the saved files and is still served online; the eight menu pictures are saved.
- [ ] **Step 2:** Run `npm run build`, then the offline spec. Expected: PASS after the config change.
- [ ] **Step 3:** Update every passage that places a control or link in the old menu, in both languages. The English guide says it is opened from the README.
- [ ] **Step 4:** Run `npm run guide:build -- --channel chrome`, look at the changed pages, then `npm run guide:check`. Expected: no problems.
- [ ] **Step 5: Commit** `docs: describe the redesigned menu in the user guide (#133)`

### Task 6: Verify and open the PR

- [ ] **Step 1:** Run all unit tests, `npm run build`, the mapped and `@smoke` browser specs, and the production specs. Record the results.
- [ ] **Step 2:** Get one independent review of the whole branch against the spec, and fix what it confirms.
- [ ] **Step 3:** Save menu screenshots in `docs/images/main-menu/`. Fetch, and bring in new commits from #129, #132 and `main`.
- [ ] **Step 4:** Push, open a draft PR that closes #133 with the `full-tests` label. It says to merge #129 and #132 first, and that #130 and the four-maps branch must run `npm run menu:pictures` and use `startFreeDrive` in their specs.
