# UI Batch 05 — Session Prepare Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the lesson briefing, asset loading and start-up error screens onto the shared game-style popup frame, restyle the graphics benchmark (in Settings › Đồ họa and `benchmark.html`) on the theme tokens, and stop the benchmark stylesheet from overriding the app's colours and font.

**Architecture:** A new `src/ui/session-prepare.ts` renders the three screens; `screens.ts` delegates to it as it does for Help and Settings. The benchmark keeps its logic in `src/benchmark/page.ts`; only classes, one `data-state` attribute and its CSS change. `src/benchmark/style.css` is split into app-safe component styles and standalone page base styles.

**Tech Stack:** TypeScript, plain DOM + inline SVG, CSS (`src/ui/theme.css` tokens, `src/style.css`), Vitest + jsdom, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-ui-batch-05-session-prepare-design.md` (issue #45). Executors read the spec; this plan does not repeat its layout notes, hook list or anti-goals.

## Global Constraints

- Learner copy in `src/messages.ts` `vi`; new keys exactly: `briefingContext: 'Chuẩn bị bài học'`, `briefingEyebrow: 'Bài'`, `loadingContextLesson: 'Bài học'`, `loadingContextSandbox: 'Lái thử'`, `loadingLesson: 'Đang chuẩn bị môi trường bài học...'`, `errorContext: 'Không thể bắt đầu'`. Benchmark strings stay in `page.ts`.
- Every hook in the spec's Constraints stays: `data-screen` values, `svg[role="img"]` on the briefing, one heading named exactly `vi.stage{n}` and no other heading containing "Giai đoạn", full `vi.sedan` / `vi.cuv` text, one `progress` (no `value` when total unknown), loading status is the first `[role="status"]`, error text in `p[role="alert"]`, button names `vi.startDriving` / `vi.closePreview` / `vi.retry` / `vi.reload`, every benchmark id and `refreshControls()` rule.
- Close button and Escape on all three screens call `onAction({ type: 'menu' })`.
- Benchmark measurement, timing, cases, validation and the `starting` → `running` path in `begin()` are not changed. No animation and no `backdrop-filter` over the benchmark canvas while `data-state="measuring"`.
- Animations off under `prefers-reduced-motion`. No emoji; small inline SVG icons with `aria-hidden`.
- No test skipped or deleted. Planned assertion updates only: `ui.test.ts` ~131 (briefing label = `vi.menuArtLabel3`), ~395 (click `vi.closePreview` by name), ~1790–1800 (button lists exclude `.popup-close`).
- Commits end with `(#45)` and the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` trailer.

## Review Focus

1. **Escape on loading / briefing must not also reach the app's own key handler** (e.g. pause or pointer-lock logic) — `trapFocus` stops propagation; a document-level keydown spy sees nothing. Pinned in Task 2 test `Escape on loading goes to menu and does not propagate`.
2. **Progress switches from unknown to known size mid-load** (vehicle → environment) — the redraw shows a determinate bar with `value ≤ max`, never an indeterminate runner on top. Pinned in Task 2 test `determinate progress has no runner state`.
3. **Cancelling a benchmark run while measuring** — `data-state` returns to `setup`, the bar hides in embedded mode, the panel returns. Pinned in Task 4 test `cancel while measuring returns bar to setup`.
4. **Settings' benchmark import-failure fallback (`.bm-alert`)** keeps a visible rose border after `--color-error` is gone. Pinned in Task 3 test `benchmark CSS uses theme tokens only`.
5. **Inter's wider metrics on old screens at 360px** (HUD, pause, recap) — no horizontal scroll, no clipped buttons. Checked in Task 5 Step 3 (`scrollWidth <= 360`).

---

## File Structure

| File | Responsibility |
|---|---|
| `src/messages.ts` (modify) | Six new keys |
| `src/ui/session-prepare.ts` (create) + `session-prepare.test.ts` (create) | `renderBriefingPopup`, `renderLoadingPopup`, `renderErrorPopup` |
| `src/ui/screens.ts` (modify, ~286–330) | Delegate `loading` / `briefing` / `error`; drop `createParkingIllustration` import only if unused (recap still uses it — keep) |
| `src/style.css` (modify) | `.prepare-popup`, `.briefing-*`, `.loading-*`, `.error-popup` styles |
| `src/ui/ui.test.ts` (modify) | Three assertion updates listed above |
| `src/benchmark/style.css` (rewrite) | `.bm-*` component styles on theme tokens only |
| `src/benchmark/page-base.css` (create) | Standalone page base (body, `[hidden]`, centred shell) |
| `src/benchmark/main.ts` (modify) | Import `../ui/theme.css`, `./style.css`, `./page-base.css` |
| `src/benchmark/page.ts` (modify) | Classes on buttons / bar dot, `bar.dataset.state` in `refreshControls()` |
| `src/benchmark/style.test.ts` (create) | CSS token guard |
| `docs/images/ui-batch-05/`, `README.md` | Screenshot |

---

### Task 1: Copy keys and lesson briefing popup

**Files:**
- Modify: `src/messages.ts`
- Create: `src/ui/session-prepare.ts`, `src/ui/session-prepare.test.ts`
- Modify: `src/ui/screens.ts` (briefing branch), `src/style.css`, `src/ui/ui.test.ts` (~131)

**Interfaces:**
- Produces (in `session-prepare.ts`):
  - `interface PrepareDeps { readonly onAction: (action: ScreenAction) => void; readonly signal: AbortSignal }`
  - `renderBriefingPopup(screen: HTMLElement, stageId: StageId, context: ScreenContext, deps: PrepareDeps): void` — calls `createPopupFrame(screen, { context: vi.briefingContext, onClose: menu, signal })` and `trapFocus(screen, menu, signal)`, adds `.prepare-popup` and `.briefing` to `screen`, fills `body`.
  - Private helper `prepareIcon(name: 'car' | 'target' | 'warning'): SVGSVGElement` (24×24, `aria-hidden`, class `action-icon`), reused by Task 2.

- [ ] **Step 1: Add the six keys** to `vi` (Global Constraints values).

- [ ] **Step 2: Write failing tests** in `session-prepare.test.ts` (`// @vitest-environment jsdom`; mount through `mountScreen(element, { kind: 'briefing', stageId }, context, action)` with the `context` object copied from `help-popup.test.ts`):
  - `briefing uses the shared frame` — `screen.classList` has `app-popup`, `briefing`; `.popup-context` text contains `vi.briefingContext`; `screen.dataset.screen === 'briefing'`.
  - `briefing title, eyebrow and headings` — stage 1: exactly one heading (`h1,h2,h3`) whose text matches `/giai đoạn/i`, and it is the `h1` with text `vi.stage1`; eyebrow `p` text `` `${vi.briefingEyebrow} 1 / 5` ``; `h2` text === `vi.briefingStep`.
  - `briefing drawing follows lesson and vehicle` — stage 4 sedan: `svg[role="img"]` has `data-lesson-stage="4"` and `aria-label === vi.menuArtLabel4`; with `selectedVehicleId: 'cuv'` its `innerHTML` differs from the sedan drawing's.
  - `briefing copy` — text contains `vi.goal3`, `vi.cuv` (full string, cuv context), `vi.briefingNotice` in a `[role="status"]`; objective card text === `vi[scenarios[3].steps[0].instructionKey]`.
  - `briefing actions` — non-close buttons' text === `[vi.startDriving, vi.closePreview]`; first gets focus after mount; clicking start → `{ type: 'start-driving' }`.
  - `briefing close and Escape go to menu` — `.popup-close` click → `{ type: 'menu' }`; `keydown` `code: 'Escape'` on screen → `{ type: 'menu' }`.

- [ ] **Step 3: Run** `npx vitest run src/ui/session-prepare.test.ts` — Expected: FAIL (module missing).

- [ ] **Step 4: Implement `renderBriefingPopup`** per the spec's "Lesson briefing" section; eyebrow is a `p.eyebrow`; drawing is `createLessonIllustration(stageId, context.selectedVehicleId)` inside `div.briefing-diagram`; vehicle chip `span.vehicle-chip` = car icon + `vi.sedan|vi.cuv`; objective card `section.objective-card`. In `screens.ts` replace the `briefing` branch with `renderBriefingPopup(screen, state.stageId, context, { onAction, signal: listeners.signal })` and set `role="dialog"`, `aria-modal="true"`, `aria-label` = `vi[scenario.titleKey]` on `screen` (as the overlay branch does).

- [ ] **Step 5: CSS** in `src/style.css` next to the other popup rules: `.prepare-popup` shell widths (`.briefing` `min(100%, 680px)`), `.briefing-diagram` (inset, radial accent glow, `--line` border, svg max-width 420px), `.vehicle-chip`, `.objective-card` (accent border, gradient), readiness note muted. Remove the old `.briefing .parking-illustration` rule.

- [ ] **Step 6: Update `ui.test.ts` ~131** — assert `aria-label === messages.menuArtLabel3` instead of containing "minh họa"; keep the `song song` and no-action assertions.

- [ ] **Step 7: Run** `npx vitest run src/ui` — Expected: PASS.

- [ ] **Step 8: Commit** — `feat(ui): lesson briefing on the shared popup frame (#45)`

---

### Task 2: Loading and error popups

**Files:**
- Modify: `src/ui/session-prepare.ts`, `src/ui/session-prepare.test.ts`, `src/ui/screens.ts` (loading + error branches), `src/style.css`, `src/ui/ui.test.ts` (~395, ~1790–1800)

**Interfaces:**
- Consumes: `PrepareDeps`, `prepareIcon` (Task 1).
- Produces:
  - `renderLoadingPopup(screen: HTMLElement, mode: 'lesson' | 'sandbox', progress: AssetLoadProgress | null, deps: PrepareDeps): void`
  - `renderErrorPopup(screen: HTMLElement, messageKey: MessageKey, retryable: boolean, deps: PrepareDeps): void`
  - Both add `.prepare-popup` (+ `.loading-popup` / `.error-popup`) and use `createPopupFrame` + `trapFocus` with `menu`.

- [ ] **Step 1: Write failing tests** (append to `session-prepare.test.ts`, mounting via `mountScreen` with a `ShellView`):
  - `loading context by mode` — `.popup-context` contains `vi.loadingContextLesson` for `mode: 'lesson'`, `vi.loadingContextSandbox` for `sandbox`.
  - `loading status text by mode before progress` — lesson, no progress: first `[role="status"]` text === `vi.loadingLesson`; sandbox: `vi.loadingAssets`; with `{ resource: 'vehicle', … }`: `vi.loadingVehicle`.
  - `indeterminate progress without total` — `progress` has no `value` attribute; `aria-label` === status text.
  - `determinate progress has no runner state` — `{ loadedBytes: 300, totalBytes: 240 }` → `progress.value === 240`, `max === 240`, `progress.matches(':indeterminate') === false`.
  - `Escape on loading goes to menu and does not propagate` — a `document` keydown listener spy is not called; action called with `{ type: 'menu' }`.
  - `loading back button` — only non-close button text `vi.closePreview`, class `primary-action`.
  - `error frame and alert` — `screen.classList` has `error-popup`; `p[role="alert"]` text === `vi.rendererFailed` exactly; context contains `vi.errorContext`.
  - `error buttons by kind` — non-close button texts: retryable `rendererFailed` → `[vi.retry, vi.closePreview]` (retry primary); `webglContextLost` retryable → `[vi.reload, vi.closePreview]`; not retryable → `[vi.closePreview]` with `primary-action`.

- [ ] **Step 2: Run** `npx vitest run src/ui/session-prepare.test.ts` — Expected: new tests FAIL.

- [ ] **Step 3: Implement** both functions per the spec's "Loading" and "Error" sections, moving the existing logic out of `screens.ts` unchanged (status selection, `progress` attributes, reload vs retry, `window.location.reload()`); `h1` `vi.appTitle` kept in the DOM (builder's call whether visible). Wire the `loading` and `error` branches in `screens.ts`, with `role="dialog"`, `aria-modal="true"`, `aria-label` `vi.appTitle`.

- [ ] **Step 4: CSS** — `.loading-popup` / `.error-popup` widths `min(100%, 600px)`; `progress` track (10px, `--line-accent` border, accent gradient fill via `::-webkit-progress-value` / `::-moz-progress-bar`); `progress:indeterminate` runner animation (`left -34% → 102%`, 1.55s), static 40% fill under reduced motion; `.error-popup` rose border/glow and rose `.popup-context-dot`; error `p[role=alert]` styled like `.popup-callout--danger` with the warning icon beside it (icon outside the `p`).

- [ ] **Step 5: Update `ui.test.ts`** — ~395: click `getByRole`-equivalent button with text `vi.closePreview` instead of the first `button`; ~1790–1800: map `button:not(.popup-close)` texts.

- [ ] **Step 6: Run** `npx vitest run src/ui src/app.test.ts` — Expected: PASS (`app.test.ts` ~879 progress value/max unchanged).

- [ ] **Step 7: Commit** — `feat(ui): loading and error popups on the shared frame (#45)`

---

### Task 3: Benchmark stylesheet split and palette fix

**Files:**
- Rewrite: `src/benchmark/style.css`
- Create: `src/benchmark/page-base.css`, `src/benchmark/style.test.ts`
- Modify: `src/benchmark/main.ts`

**Interfaces:**
- Produces: `.bm-*` component classes consumed by Task 4; no `:root`, `html`, `body` or `*` selectors in `style.css`.

- [ ] **Step 1: Write failing test** `style.test.ts` (node env, read files with `fs.readFileSync` + `new URL(..., import.meta.url)`):
  - `benchmark CSS uses theme tokens only` — `style.css` has no match for `/:root|^\s*(html|body|\*)[\s,{]/m` and no `--color-` definitions (`/--color-[\w-]+\s*:/`), and contains `var(--danger)`.
  - `standalone page loads the theme first` — `main.ts` import order: `../ui/theme.css` before `./style.css` before `./page-base.css`.
  - `page base keeps hidden elements hidden` — `page-base.css` contains `[hidden]` with `display: none`.

- [ ] **Step 2: Run** `npx vitest run src/benchmark/style.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement** — move `html, body`, `*` box-sizing, `[hidden]`, `#benchmark` rules into `page-base.css` using theme tokens (`--color-bg`, `--font-sans`; body scrolls). Keep in `style.css` only `.bm-*` rules, rewritten on theme tokens (spec "Benchmark restyle"; component look is finished in Task 4, here only swap tokens: `--color-error` → `--danger`, `--color-*` usages left as the theme's). Update `main.ts` imports.

- [ ] **Step 4: Run** `npx vitest run src/benchmark && npm run typecheck && npm run build` — Expected: PASS; build emits `benchmark.html`.

- [ ] **Step 5: Commit** — `fix(benchmark): stop overriding the app theme and font (#45)`

---

### Task 4: Benchmark restyle and status card

**Files:**
- Modify: `src/benchmark/page.ts` (element creation ~144–226, `refreshControls()` ~242–257), `src/benchmark/style.css`
- Test: `src/benchmark/page.test.ts`

**Interfaces:**
- Consumes: Task 3 stylesheet.
- Produces: `bar.dataset.state: 'setup' | 'loading' | 'ready' | 'measuring'` (`starting` and `running` both → `measuring`), set only in `refreshControls()`; a `span.bm-dot` (aria-hidden) first in the bar.

- [ ] **Step 1: Write failing tests** in `page.test.ts` using the existing `harness()`:
  - `bar state follows the page` — embedded: after mount `data-state="setup"`; after start (load gated) `loading`; after load `ready`; after lock click `measuring`, and still `measuring` once warm-up ends (no extra write needed — `starting` and `running` share it).
  - `cancel while measuring returns bar to setup` — lock, then `#benchmark-cancel` click → `data-state="setup"`, bar hidden (embedded), panel visible.
  - `buttons carry the shared action classes` — `#benchmark-start`, `#benchmark-lock` have `accent-action`; `#benchmark-edit-settings`, `#benchmark-export`, `#benchmark-cancel` have `quiet-action`.
  - `bar dot is decorative` — `.bm-bar .bm-dot` has `aria-hidden="true"`; `#benchmark-status` is still `role="status"`.

- [ ] **Step 2: Run** `npx vitest run src/benchmark/page.test.ts` — Expected: new tests FAIL.

- [ ] **Step 3: Implement** — add the classes and dot at creation; in `refreshControls()` add one line setting `bar.dataset.state` from `state` (no other logic change). CSS in `style.css` per the spec: intro title, lead, bullet card, inset fieldset with accent legend, inputs (44px, accent focus ring), styled checkbox row, full-width outline-accent primary pair, quiet secondaries, `.bm-alert` rose callout, results as cards with accent / rose left edge, `.bm-bar` floating HUD card (elevated surface, accent border, dot accent; emerald and no animation in `[data-state="measuring"]`; dot pulse only in `loading` / `ready`, off under reduced motion; no `backdrop-filter`). Standalone page shell styles go in `page-base.css` (corners, centred, max 48rem).

- [ ] **Step 4: Run** `npx vitest run src/benchmark` — Expected: PASS.

- [ ] **Step 5: Commit** — `feat(benchmark): game-style benchmark panel and status card (#45)`

---

### Task 5: Browser verification, screenshots, README

**Files:**
- Modify (only if an assertion must follow new markup): `tests/browser/*.spec.ts`
- Create: `docs/images/ui-batch-05/*.png`
- Modify: `README.md` (one screenshot next to the Batch 04 one, ~68)

- [ ] **Step 1: Run** `npm run typecheck && npm test && npm run build && npm run assets:check` — Expected: all pass.
- [ ] **Step 2: Run** `npx playwright test tests/browser/phase-7.spec.ts tests/browser/driving.spec.ts tests/browser/lesson-completion.spec.ts tests/browser/phase-5.spec.ts tests/browser/phase-6.spec.ts tests/browser/phase-8-assets.spec.ts tests/browser/shell.spec.ts` — Expected: all pass. Fix markup, not assertions.
- [ ] **Step 3: Screenshots** at 1440×900, 1024×768, 390×844, 360×740 (local only except the README one): briefing stages 1–5 sedan + stage 3 CUV, loading (lesson, sandbox, determinate), error (retryable, context lost, not retryable — route by stubbing asset fetch failure or `page.route` abort), benchmark setup / loading / ready / result in Settings, standalone `/benchmark.html`, and before / after of menu, Settings, HUD, pause, recap for the palette change. At 360px assert `document.documentElement.scrollWidth <= 360` on each prepare screen and on HUD / pause / recap.
- [ ] **Step 4: README** — add the stage 3 briefing screenshot (1440×900) from `docs/images/ui-batch-05/briefing.png` with a one-line caption.
- [ ] **Step 5: Commit** — `docs: batch 05 screenshots and README (#45)`
