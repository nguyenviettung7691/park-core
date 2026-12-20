# Remove Small-Screen Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drop all phone/small-tablet responsive CSS and tests, and show a persistent Vietnamese notice below 1024px wide.

**Architecture:** Desktop layout becomes the only layout in `src/style.css`. A static `.screen-notice` element in `index.html` is shown by one `@media (max-width: 1023px)` rule. `body` gets `min-width: 1024px`. No JS.

**Tech Stack:** Vite, TypeScript, plain CSS, Playwright (`tests/browser`), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-remove-small-screen-support-design.md` (issue #110)

## Global Constraints

- Cutoff is exactly 1024px: notice visible at `max-width: 1023px`, hidden at 1024px.
- Notice is persistent, non-blocking, not dismissible, no JS; must not intercept pointer events on the app.
- Notice text is Vietnamese (`<html lang="vi">`).
- `body { min-width: 1024px }`.
- Keep every `prefers-reduced-motion` block untouched.
- `@media (min-width: 769px) and (max-height: 800px)` keeps its height condition only.
- Do not edit `benchmark.html`, `tests/browser/fixtures/*`, or `src/benchmark/*`.

## Review Focus

- A `max-width` removal that drops desktop rules nested in it (e.g. `#lesson-strip .step-row .step-instruction` margin) — desktop visuals must not change.
- `.hud-corner { display: contents }` and the single-column HUD grid must NOT leak into the desktop layout.
- Notice must not cover the top of the HUD/menu with no way past it: it is a thin strip and the app stays usable below it.
- Tests that assert `scrollWidth <= innerWidth` at widths below 1024 now fail by design (min-width); they must move to widths ≥1024.
- Viewport exactly 1023 vs 1024 boundary.

---

### Task 1: Notice banner and body min-width

**Files:**
- Modify: `index.html`, `src/style.css`
- Test: `tests/browser/shell.spec.ts`

**Interfaces:**
- Produces: element `.screen-notice` (`role="note"`), a direct child of `<body>` before `#app`.

- [ ] **Step 1: Write failing test** in `tests/browser/shell.spec.ts`: `test('screen notice shows below 1024px and hides at 1024px', ...)`. At `setViewportSize({ width: 1023, height: 768 })` then `goto('/')`, `expect(page.locator('.screen-notice')).toBeVisible()` and `toContainText('1024px')`; at `{ width: 1024, height: 768 }` expect `.screen-notice` `toBeHidden()`. Also at 1023 assert the `#app` first interactive control is still clickable (`page.getByRole('button').first()` `toBeVisible`).
- [ ] **Step 2: Run** `npx playwright test tests/browser/shell.spec.ts -g "screen notice"` — expect FAIL (element missing).
- [ ] **Step 3: Add to `index.html`** `<div class="screen-notice" role="note">` with text: "Park-Core được thiết kế cho màn hình lớn như laptop hoặc máy tính để bàn. Vui lòng dùng thiết bị có màn hình rộng từ 1024px để có trải nghiệm tốt nhất." Placed before `#app`.
- [ ] **Step 4: In `src/style.css`** add `.screen-notice { display: none }` and `@media (max-width: 1023px) { .screen-notice { display: block; position: fixed; top: 0; left: 0; width: 100vw; z-index: <above #app layers>; pointer-events: none; ...theme tokens, small font } }`; add `min-width: 1024px` to the existing `body` rule (line ~24). Use theme tokens from `src/ui/theme.css`. Because `width: 100vw` ignores the body min-width, keep the strip at viewport width.
- [ ] **Step 5: Run** the same command — expect PASS.
- [ ] **Step 6: Commit** `git add index.html src/style.css tests/browser/shell.spec.ts && git commit -m "Add large-screen notice and body min-width (#110)"`

### Task 2: Remove small-screen CSS

**Files:**
- Modify: `src/style.css`

**Interfaces:**
- Consumes: Task 1's `@media (max-width: 1023px)` block stays — it is the only max-width block that survives.

- [ ] **Step 1: Baseline screenshots** at 1280×720 and 1024×600 of: menu, lesson menu, settings tabs, history, pause dock, HUD while driving (use the dev server and the built-in browser). Keep them in the scratchpad for comparison.
- [ ] **Step 2: Delete** these blocks, keeping rules that apply at ≥1024px: `max-width: 768px` (~L620; its contents are all small-screen overrides — delete whole block, including `.hud-corner { display: contents }`), `480px` (~L654, L1361, L2766), `390px` (~L669, L3522, L3723), `639px` (~L1892, L3322), `640px` (~L3710). Change `@media (min-width: 769px) and (max-height: 800px)` to `@media (max-height: 800px)`.
- [ ] **Step 3: Unwrap** `min-width` blocks (640px at ~L1196, L2460, L3244; 768px at ~L2467; 1024px at ~L1877, L2473) into base rules: move each rule out of its `@media`, placing it after the base rule it overrides so specificity/order is preserved. The 1024px blocks: delete the `min-width` wrapper only.
- [ ] **Step 4: Verify** `grep -n "@media" src/style.css` shows only `prefers-reduced-motion`, `(max-height: 800px)` and the Task 1 notice block. Run `npx tsc --noEmit` and `npm test` (Vitest) — expect PASS.
- [ ] **Step 5: Compare** screenshots to Step 1 at 1280×720 and 1024×600; any visual difference at ≥1024px is a bug, fix it.
- [ ] **Step 6: Commit** `git commit -am "Remove small-screen responsive CSS (#110)"`

### Task 3: Update browser tests for the 1024px floor

**Files:**
- Modify: `tests/browser/phase-7.spec.ts`, `tests/browser/driving.spec.ts`, `tests/browser/shell.spec.ts`

- [ ] **Step 1: `phase-7.spec.ts`** — remove `[412, 915]` and `[390, 844]` from the overhead-inset loop (~L72) and the lesson-journey loop (~L150, remove `[390, 844]`); change the calibration test's `setViewportSize` (~L97) from 390×844 to 1024×768 (long-name overflow assertion stays).
- [ ] **Step 2: `driving.spec.ts`** — ~L488 change width 640 → 1024 (and the `<= 640` bound to `<= 1024`); ~L750 change 800×600 to 1024×600 and its `[800, 600]` expectation.
- [ ] **Step 3: `driving.spec.ts` and `shell.spec.ts` extreme viewports** — replace `[400, 3000]` with `[1024, 3000]` in the loop and Firefox `checkFreshViewport` calls (`[5000, 300]` stays). Canvas clamp assertions stay.
- [ ] **Step 4: Run** `npx playwright test tests/browser/shell.spec.ts tests/browser/phase-7.spec.ts tests/browser/driving.spec.ts --project=chromium` (or the repo's `test:affected`) — expect PASS. Fix anything that fails because of Task 2 unwrapping.
- [ ] **Step 5: Commit** `git commit -am "Tests: raise minimum viewport to 1024px (#110)"`

### Task 4: Final verification and PR

- [ ] **Step 1:** Grep tests and docs for leftover phone widths: `grep -rnE "390|412|480|640|768" tests/browser README.md` and fix stale ones.
- [ ] **Step 2:** Run the repo's full check script (see `package.json`, `AGENTS.md`) — expect PASS.
- [ ] **Step 3:** Push, open a draft PR "Remove small-screen support (#110)" mirroring the repo PR template, `Closes #110`; then follow the `ccd_pr` binding flow.
