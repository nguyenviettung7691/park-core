# UI Batch 02 — Main Menu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the main menu as a game-style lesson hub with previewable locked lessons and accurate per-lesson drawings, on the Batch 01 design system.

**Architecture:** The app context gains an optional `previewStageId` and a `preview-stage` action; the spotlight shows `previewStageId ?? selectedStageId`. The menu body moves from `src/ui/screens.ts` into `src/ui/main-menu.ts` (`renderMainMenu`), which receives the existing screen helpers (`text`, `button`, `inputControls`, `persistenceNotices`) from `mountScreen`. Five drawings live in `src/ui/lesson-illustrations.ts`.

**Tech Stack:** TypeScript, Vite, plain DOM + CSS, Vitest (jsdom per file), Playwright (Chromium).

**Spec:** `docs/superpowers/specs/2026-12-02-ui-batch-02-main-menu-design.md` — layout, copy table, state rules and drawing corrections are defined there and not repeated here.

**Prototype reference:** `git show origin/ui-prototypes:ui-prototypes/02-main-menu.html` (read-only). Drawings port from its `getLessonSVG` / `renderTopDownCar`; the menu shell from its `<main class="hud-shell">` markup.

## Global Constraints

- No new dependencies; plain CSS on the Batch 01 tokens/atoms in `src/ui/theme.css`.
- All learner-facing copy from `vi` in `src/messages.ts`; new keys exactly as the spec's copy table. No English labels, no emoji glyphs (lock is inline SVG).
- Button `textContent` equals its `vi` label exactly; icons are SVG with `aria-hidden="true"` and no text nodes.
- Keep hooks: `[data-screen="menu"]`, `#start-stage`, `#vehicle`, `[data-stage-id]` + `aria-pressed`, `.brand-mark`, `#input-source`, `#input-device`, `#calibrate-device`, `#verify-saved-calibration`, `[data-controller-profile]`, `#profile-match-status`, `#look-buttons-notice`.
- Locked cards: enabled, `data-locked="true"`. `#start-stage` disabled when the spotlight stage is locked or `input && !input.ready`. The app's `start` guard is unchanged.
- No changes to unlock rules, lesson steps, saved data shapes, briefing or recap drawings.
- Commits end with the session's Co-Authored-By / Claude-Session lines and reference `(#37)`.

## Review Focus

1. **Locked preview survives a save** — previewing stage 3, then changing the vehicle (which runs `refreshPersistence`), still shows stage 3. Pinned in Task 1 test `preview survives vehicle change and save`.
2. **Start and free drive with a locked preview** — Start is disabled; free drive opens the sandbox and clears the preview. Pinned in Task 1 test `free drive clears a locked preview` and Task 3 test `start is disabled for a locked spotlight`.
3. **Continue after success with a stale preview** — the preview clears and the spotlight shows the newly recommended stage. Pinned in Task 1 test `continue clears the preview`.
4. **Long controller names at 360px** — the gamepad device select and profile chips wrap; no horizontal scroll. Pinned in Task 4 browser check.
5. **Keyboard user changing the vehicle** — focus stays on `#vehicle` after the redraw. Pinned in Task 1 test `vehicle change redraws and keeps focus on the select`.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/messages.ts` (modify) | New `menu*` keys |
| `src/runtime-types.ts` (modify) | `ScreenContext.previewStageId?`, `preview-stage` action |
| `src/app.ts` (modify) | `preview-stage`, preview lifecycle, `select-vehicle` redraw, focus restore |
| `src/ui/lesson-illustrations.ts` (create) + test | Five per-stage SVGs, sedan/CUV sizes |
| `src/ui/main-menu.ts` (create) + test | Menu DOM and events |
| `src/ui/screens.ts` (modify) | Menu branch delegates to `renderMainMenu` |
| `src/style.css` (modify) | Menu styles; remove superseded `.lesson-hub`/`.lesson-hero`/`.brand-lockup`/`.stage-list` rules |
| `src/ui/ui.test.ts`, `src/app.test.ts`, `tests/browser/phase-5.spec.ts`, `tests/browser/lesson-completion.spec.ts` (modify) | Locked-card rule update |
| `README.md`, `docs/images/ui-batch-02/menu.png` | New menu screenshot |

---

### Task 1: Copy, preview state and app wiring

**Files:**
- Modify: `src/messages.ts`, `src/runtime-types.ts:155-165,167-200`, `src/app.ts` (`onAction` cases `select-stage`, `select-vehicle`, `start`, `free-drive`, `continue`, `retry`; `drawScreen`)
- Test: `src/app.test.ts`

**Interfaces:**
- Produces:
  - `vi.menuChip … vi.menuStageCaption5, vi.menuArtLabel1..5` (spec table; `menuProgress` is `(done: number) => string` returning `Tiến độ: ${done} / 5 hoàn thành`; `menuArtLabelN` sentences written here)
  - `ScreenContext.previewStageId?: StageId | null`
  - `ScreenAction` member `{ readonly type: 'preview-stage'; readonly stageId: StageId }`
  - Spotlight rule used by Task 3: `context.previewStageId ?? context.selectedStageId`

- [ ] **Step 1: Write the failing tests** in `src/app.test.ts` (fresh-store fixture as in the existing progression tests, with progress `completedStages: [1]` so stages 1–2 are unlocked):
  - `preview-stage on a locked stage shows it without changing the selection` — click `[data-stage-id="4"]`; it has `aria-pressed="true"`, `data-locked="true"`; `#start-stage` is disabled; clicking `[data-stage-id="2"]` makes stage 2 pressed and `#start-stage` enabled.
  - `preview survives vehicle change and save` — preview stage 4, change `#vehicle` to `cuv`; stage 4 is still pressed.
  - `vehicle change redraws and keeps focus on the select` — focus `#vehicle`, change to `cuv`; `document.activeElement?.id === 'vehicle'` and the header text contains `vi.cuv`.
  - `free drive clears a locked preview` — preview stage 4, click `vi.freeDrive`, return with `vi.closePreview` ("Quay lại menu"); stage 4 is not pressed and the selected stage is pressed.
  - `continue clears the preview` — preview a locked stage, then run the existing success → continue path; the pressed card is the recommended next stage.
- [ ] **Step 2: Run** `npx vitest run src/app.test.ts` — expect these to FAIL.
- [ ] **Step 3: Add copy keys and types.**
- [ ] **Step 4: Implement in `app.ts`:**
  - `preview-stage`: if `stageId` unlocked → set `selectedStageId` and `previewStageId: null`; else set `previewStageId: stageId`. `drawScreen()`. Ignored unless `view.state.kind === 'menu'`.
  - `select-vehicle`: append `drawScreen()`.
  - Clear `previewStageId` in `start`, `free-drive`, `continue`, `retry`.
  - `start`: unchanged guard; the menu sends the spotlight stage.
  - Focus restore in `drawScreen`: before unmounting, if the current screen is the menu with no overlay and `document.activeElement` is inside `layer` with a non-empty `id`, remember the id; after mounting, `document.getElementById(id)` inside `layer` → focus it. Skip when the focused element was a stage card (`data-stage-id`), so card clicks still land on the spotlight card.
- [ ] **Step 5: Run** `npx vitest run src/app.test.ts && npm run typecheck` — PASS (the old menu still renders; tests that need `data-locked` pass after Task 3 — if a test depends on Task 3 DOM, mark it `it.todo` here and convert in Task 3, ledgering the ruling).
- [ ] **Step 6: Commit** — `feat(menu): preview state, copy and app wiring (#37)`.

### Task 2: Lesson illustrations

**Files:**
- Create: `src/ui/lesson-illustrations.ts`, `src/ui/lesson-illustrations.test.ts`

**Interfaces:**
- Produces: `createLessonIllustration(stageId: StageId, vehicleId: VehicleId): SVGSVGElement` — `viewBox="0 0 480 320"`, `role="img"`, `aria-label` = `vi.menuArtLabelN`, class `lesson-illustration`, ids prefixed `ls-`; player car group `[data-part="player"]` with `data-width`/`data-length` attributes (sedan 46×100, CUV 52×106); trajectory paths `[data-part="path-reverse"]` / `[data-part="path-forward"]`; stage 4 `[data-part="wheel-stop"]`, `[data-part="pillar"]` (≥1), exactly one `[data-part="neighbour"]`; stage 3/5 `[data-part="curb"]` with `data-side="right"`; stage 5 `[data-part="offset-start"]`.

- [ ] **Step 1: Write the failing tests** (`// @vitest-environment jsdom`):
  - `each stage has its accessible description` — for 1..5, `aria-label === vi[`menuArtLabel${id}`]`.
  - `player size follows the vehicle` — stage 1 sedan `data-width="46" data-length="100"`; CUV `52`/`106`.
  - `stage 1 drives forward, stages 2 and 4 reverse straight` — stage 1 has `path-forward`, no `path-reverse`; stages 2 and 4 have `path-reverse` whose `d` contains no `A`/`C`/`Q` commands (straight line), and no `path-forward`.
  - `stage 4 shows one neighbour, pillars and a wheel stop` — counts as above.
  - `parallel stages park against the right curb` — stages 3 and 5 have `curb[data-side="right"]`; stage 5 has `offset-start` and a `path-forward` nudge.
  - `ids do not collide` — all five stages plus `createParkingIllustration(1)` in one document have unique ids.
- [ ] **Step 2: Run** `npx vitest run src/ui/lesson-illustrations.test.ts` — FAIL (module missing).
- [ ] **Step 3: Port** the prototype drawings with the spec's corrections table (stage 2: player in aisle facing away, straight reverse; stage 4: single left neighbour, pillars, wheel stop, straight reverse, amber clearance; stage 5: cars slightly further apart than stage 3 but a shorter target zone). Animated paths use `.anim-dash` / `.anim-bay`; no `filter` on animated groups. Build via `innerHTML` with an `esc()` helper for any `vi` text.
- [ ] **Step 4: Run** the test — PASS.
- [ ] **Step 5: Commit** — `feat(menu): per-lesson drawings matching the real scenarios (#37)`.

### Task 3: Main menu module

**Files:**
- Create: `src/ui/main-menu.ts`, `src/ui/main-menu.test.ts`
- Modify: `src/ui/screens.ts` (menu branch → `renderMainMenu`), `src/style.css`, `src/ui/ui.test.ts:82-96,248-258`, `src/app.test.ts` (convert any Task 1 todo)

**Interfaces:**
- Consumes: Task 1 copy/state/action; Task 2 `createLessonIllustration`.
- Produces: `renderMainMenu(screen: HTMLElement, context: ScreenContext, deps: MainMenuDeps): void` with
  `interface MainMenuDeps { onAction(action: ScreenAction): void; input?: InputSetup; signal: AbortSignal; button(label: string, handler: () => void, parent?: HTMLElement): HTMLButtonElement; inputControls(parent: HTMLElement): void; persistenceNotices(parent: HTMLElement): void }`.
  `persistenceNotices` in `screens.ts` gains a `parent` parameter (default `screen`).

- [ ] **Step 1: Write the failing tests** in `src/ui/main-menu.test.ts` (mount via `mountScreen(root, { kind: 'menu' }, ctx, action, undefined, input)` so the real helpers are used):
  - `header shows the emblem, title, chip and current vehicle and input` — `.brand-mark` src `/park-core-mark.svg`; `h1` text `vi.appTitle`; text contains `vi.menuChip`, `vi.sedan`, `vi.keyboard`.
  - `spotlight follows the preview` — ctx `previewStageId: 3`, `unlockedStageIds: [1]`: spotlight `h2` is `vi.stage3`, status pill `vi.menuStatusLocked`, hint `vi.menuLockedHint`, drawing `aria-label` `vi.menuArtLabel3`.
  - `start is disabled for a locked spotlight` — as above, `#start-stage` disabled; with `previewStageId: null` and stage 1 → enabled; click emits `{ type: 'start', stageId: 1, vehicleId: 'sedan' }`.
  - `start and free drive wait for a ready controller` — `input.ready === false` → both disabled.
  - `cards preview every stage and mark locked ones` — 5 cards, all enabled; cards 2–5 `data-locked="true"` and contain `vi.lockedStage`; clicking card 4 emits `{ type: 'preview-stage', stageId: 4 }`; card for the spotlight has `aria-pressed="true"` and contains `vi.menuSelectedTag`.
  - `progress counts completed stages` — `completedStages: [1, 2]` → text contains `vi.menuProgress(2)`.
  - `navigation buttons keep their exact labels` — buttons with `textContent` exactly `vi.freeDrive`, `vi.openHistory`, `vi.help`, `vi.settingsTitle` emit `free-drive`, `open-history`, `open-help`, `{ type: 'open-settings', tab: 'view' }`.
  - `setup keeps the existing controls` — `#vehicle`, `#input-source`, `details > summary` text `vi.fullControls`; gamepad input with a device → `#input-device`, `[data-controller-profile]`, `#calibrate-device` present.
  - `footer notes stay` — contains `vi.sandboxLabel` and `vi.menuNotice`.
- [ ] **Step 2: Run** `npx vitest run src/ui/main-menu.test.ts` — FAIL.
- [ ] **Step 3: Implement** `renderMainMenu` per the spec's Layout section (shell class `menu-shell game-popup` on `screen`, hairline + corner ticks reused from Batch 01; spotlight reuses `.illustration-stage`; nav as `nav.menu-nav` with `button.menu-nav-btn`). In `screens.ts`, replace the menu branch body with the call; keep the end-of-function focus logic but target `[data-stage-id="${spotlight}"]`.
- [ ] **Step 4: Update** `src/ui/ui.test.ts`: the "keeps locked stages disabled" test asserts the new rule (enabled + `data-locked`, `#start-stage` disabled when a locked card is the spotlight); the stage-2 test expects `preview-stage`. Rename the first test to `renders five stages, marks locked stages and starts Stage 1 with the selected vehicle`.
- [ ] **Step 5: Style** in `src/style.css`: header row, two-column spotlight ≥1024px, card grid (4/2/1 columns at ≥1024/≥640/<640), setup rows (label/control grid ≥768px, chips wrap, selects `max-width: 100%`), nav grid (2 columns ≥640px), footer notes. Remove superseded `.lesson-hub`, `.lesson-hero`, `.brand-lockup`, `.stage-list button` rules (keep `.brand-mark` sizing).
- [ ] **Step 6: Run** `npx vitest run src/ui src/app.test.ts && npm run typecheck` — PASS.
- [ ] **Step 7: Commit** — `feat(menu): game-style main menu (#37)`.

### Task 4: Browser tests, visual check and README

**Files:**
- Modify: `tests/browser/phase-5.spec.ts:50-53,63`, `tests/browser/lesson-completion.spec.ts:25-26,69`, `README.md:13`
- Create: `docs/images/ui-batch-02/menu.png`

- [ ] **Step 1: Update browser assertions** to the locked-card rule: locked cards `toBeEnabled()` + `toHaveAttribute('data-locked', 'true')`; after clicking a locked card, `#start-stage` `toBeDisabled()`.
- [ ] **Step 2: Layout check** (scratch Playwright script against `vite preview`, executablePath `/opt/pw-browsers/chromium`): at 1440×900, 1024×768, 390×844 and 360×740, with (a) stage 1 spotlight, (b) a locked stage previewed, (c) gamepad input with a fake device named `Logitech G923 Racing Wheel for PlayStation and PC (Vendor: 046d Product: c266)` — assert `documentElement.scrollWidth <= innerWidth`, `#start-stage` reachable, no card title overflow. Expected: all pass. Screenshot each for inspection.
- [ ] **Step 3: Run the gate:** `npm test && npm run typecheck && npm run build && npm run assets:check`, then Playwright `phase-5`, `phase-6`, `phase-7`, `shell`, `lesson-completion` with `--trace off`. Expected: all pass.
- [ ] **Step 4: README** — replace `docs/images/phase-8/app-menu.png` reference at line 13 with `docs/images/ui-batch-02/menu.png` (1440×900, DPR 1) and caption it as the new lesson hub. Keep the phase-8 image file.
- [ ] **Step 5: Commit** — `test(menu): locked-card preview rule in browser specs; README screenshot (#37)`; push; update PR #38 body.
