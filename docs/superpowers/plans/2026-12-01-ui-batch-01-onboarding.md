# UI Batch 01 — Onboarding and Baseline Design System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port the Batch 01 prototype's design system app-wide and rebuild the onboarding popup on it, with the "P" emblem as logo and favicon.

**Architecture:** A new `src/ui/theme.css` (fonts, tokens, legacy-token remap, shared atoms, popup frame, motion) loads before `src/style.css`. Onboarding is rebuilt in `src/ui/onboarding.ts` using SVG factories from a new `src/ui/onboarding-illustrations.ts`; one new screen action (`tutorial-go`) is handled in `src/app.ts`. Untouched screens re-skin through re-pointed legacy tokens.

**Tech Stack:** TypeScript, Vite, plain DOM + CSS, Vitest (jsdom per file), Playwright (Chromium).

**Spec:** `docs/superpowers/specs/2026-12-01-ui-batch-01-onboarding-design.md` — read it; palette values, copy dictionary, structure and state rules are defined there and not repeated here.

**Prototype reference:** `git show origin/ui-prototypes:ui-prototypes/01-onboarding.html` (read-only; never merge that branch). SVG markup is ported from its `renderStep1SVG`, `renderStep2KeyboardSVG`, `renderStep2WheelSVG`, `renderStep3SVG`.

## Global Constraints

- No new npm dependencies; no Tailwind; no runtime requests to CDNs or Google Fonts.
- All learner-facing copy comes from `vi` in `src/messages.ts`; new keys exactly as the spec's copy table.
- Existing `vi` strings reused unchanged (notably `tutorialGoalCopy`, `keyboard*`, `gamepadControls`, `controllerNeedsSetup`, `menuNotice`, `goalDiagram`).
- Button `textContent` must equal its `vi` label exactly (tests match `node.textContent === text`): arrows and icons are inline SVG with no text nodes, `aria-hidden="true"`.
- Keep hooks: `[data-screen="onboarding"]`, `[data-onboarding-step]`, `[data-action]`, `.primary-action` = the step's primary button.
- Real bindings only: Space phanh tay · Q / E xi-nhan · F xác nhận · M gương. Never "Camera", "Góc nhìn", a timer, or a version badge.
- `--color-sensor-*` unchanged. No `backdrop-filter` on `.preview-shell`, `#hud` or anything over the canvas. `src/benchmark/style.css` untouched.
- Every animation off under `prefers-reduced-motion: reduce`.
- Commits end with the session's Co-Authored-By / Claude-Session lines and reference `(#35)`.

## Review Focus

1. **360px-wide phone** — the popup stacks, nothing scrolls horizontally, the primary button is reachable. Pinned in Task 6 browser check.
2. **Short viewport (1024×600, landscape phone)** — the popup scrolls inside itself; header and stepper do not overflow the screen. Pinned in Task 6.
3. **Gamepad picked with no controller connected** — `select-input` sends `gamepadIndex: null`, banner is amber, nothing throws. Pinned in Task 5 test `device switch with no devices`.
4. **Arrow keys with modifiers or auto-repeat beyond bounds** — `Alt+ArrowLeft` (browser back) is not swallowed; ArrowLeft on step 0 / ArrowRight on step 2 do nothing. Pinned in Task 5 test `arrow keys are bounded and ignore modifiers`.
5. **Existing text-matching tests** — `f.click('Tiếp theo')`, `'Quay lại'`, `'Bỏ qua hướng dẫn'`, `'Thiết lập điều khiển'` still find buttons. Pinned in Task 5 test `button text equals vi labels`, and by `src/app.test.ts` passing unchanged.

---

## File Structure

| File | Responsibility |
|---|---|
| `public/fonts/*.woff2`, `public/fonts/OFL-*.txt` (create) | Self-hosted fonts, latin + vietnamese subsets, licences |
| `src/ui/theme.css` (create) | `@font-face`, tokens, legacy remap, atoms, `.game-popup`, motion |
| `src/ui/theme.test.ts` (create) | Guards tokens, remap, font files, no CDN, reduced motion |
| `src/main.ts` (modify) | Import `./ui/theme.css` before `./style.css` |
| `public/park-core-mark.svg` (replace) | "P" emblem logo/favicon |
| `src/messages.ts` (modify) | New `tutorial*` keys |
| `src/runtime-types.ts`, `src/app.ts` (modify) | `tutorial-go` action |
| `src/ui/onboarding-illustrations.ts` (create) | Four SVG factories |
| `src/ui/onboarding-illustrations.test.ts` (create) | Content and accessibility of the SVGs |
| `src/ui/onboarding.ts` (rewrite) | Popup DOM, events |
| `src/ui/onboarding.test.ts` (extend) | Behaviour |
| `src/style.css` (modify) | Onboarding/popup layout rules; delete superseded `.onboarding`/`.intro-layout`/`.tutorial-progress`/`.control-card` rules (keep `.lesson-art`, `.intro-copy`, `.safety-note` — the menu uses them) |
| `README.md`, `docs/images/ui-batch-01/onboarding.png` | New screenshot |

---

### Task 1: Fonts, tokens and shared atoms

**Files:**
- Create: `public/fonts/` (18 woff2 + 3 OFL), `src/ui/theme.css`, `src/ui/theme.test.ts`
- Modify: `src/main.ts`, `src/style.css:1-19` (`:root` block moves out)

**Interfaces:**
- Produces: CSS custom properties from the spec's palette (`--obsidian-*`, `--accent-*`, `--text*`, `--line*`, `--ok`, `--warn`, `--warn-key`, `--danger`, `--info`, `--radius-sm|--radius|--radius-lg`, `--shadow-popup`, `--glow-accent`, `--ease-out`, `--font-sans|--font-display|--font-mono`); classes `.primary-action`, `.quiet-action`, `.ghost-action`, `.accent-action`, `.keycap` (+`--accent`, `--warn`), `.eyebrow`, `.eyebrow--chip`, `.panel`, `.game-popup` (+ `.popup-hairline`, `.popup-corner`), keyframes `stage-enter`, `bay-pulse`, `dash-flow`; utility classes `.anim-stage`, `.anim-bay`, `.anim-dash`.

- [ ] **Step 1: Fetch font files.** In the scratchpad, `npm pack @fontsource/inter @fontsource/plus-jakarta-sans @fontsource/jetbrains-mono`, extract each into its own empty dir, copy `files/<family>-{latin,vietnamese}-<weight>-normal.woff2` for Inter 400/500/600/700, Plus Jakarta Sans 700/800, JetBrains Mono 500/600/700 into `public/fonts/`, and each package's `LICENSE` as `public/fonts/OFL-<family>.txt`. Copy the subsets' `unicode-range` values from the packages' `<weight>.css`.

- [ ] **Step 2: Write the failing test** `src/ui/theme.test.ts` (node env, reads files with `node:fs`):
  - `declares the violet accent scale` — theme.css contains `--accent-600: #8b5cf6` and `--accent-500: #a855f7`.
  - `re-points legacy tokens` — contains `--color-accent: var(--accent-600)`, `--color-bg: var(--obsidian-950)`, `--color-panel: var(--obsidian-800)`, and still contains `--color-sensor-green: #66cc88`.
  - `self-hosts every declared font` — every `url(/fonts/…woff2)` in theme.css exists under `public/fonts`; count of `@font-face` = 18.
  - `requests nothing remote` — theme.css, style.css and index.html contain no `fonts.googleapis`, `cdn.`, or `@import url(http`.
  - `turns motion off for reduced-motion users` — theme.css has a `@media (prefers-reduced-motion: reduce)` block mentioning `animation: none` and `transition: none`.

- [ ] **Step 3: Run** `npx vitest run src/ui/theme.test.ts` — expect FAIL (file missing).

- [ ] **Step 4: Implement `src/ui/theme.css`** with the spec's palette, legacy table, atoms and frame. `:root` keeps `--space-1..3`, `--control-min: 44px`, `color-scheme: dark`, `accent-color: var(--accent-600)`. `body` uses `--font-sans`. Atoms per spec "Shared atoms"; `.primary-action` ports `.btn-game-primary` (gradient 135deg `#8b5cf6 → #7c3aed 55% → #6d28d9`, the three-layer shadow, `::after` sweep). `:focus-visible { outline: 2px solid var(--accent-400); outline-offset: 2px }`. `backdrop-filter: blur(16px)` appears only on `.game-popup`. `#app` background = the prototype's ambient gradient. Remove the old `:root` block from `style.css`; add `import './ui/theme.css';` as the first line of `src/main.ts`.

- [ ] **Step 5: Run** `npx vitest run src/ui/theme.test.ts && npm run typecheck && npm run build` — expect PASS and build success.

- [ ] **Step 6: Commit** — `feat(ui): baseline violet design system and self-hosted fonts (#35)`.

### Task 2: "P" emblem logo and favicon

**Files:**
- Replace: `public/park-core-mark.svg`
- Test: `src/ui/theme.test.ts` (extend)

**Interfaces:** Produces the same path `/park-core-mark.svg`; no code references change.

- [ ] **Step 1: Write the failing test** `logo is the violet P emblem` — the SVG has `viewBox="0 0 64 64"`, contains `#8b5cf6` or `#a855f7` (case-insensitive), contains no `#9b59b6`, no `<text`, no `href=` to external resources.
- [ ] **Step 2: Run** it — expect FAIL (old mark has `#9b59b6`).
- [ ] **Step 3: Draw the emblem** on a 64×64 grid: rounded tile (rx 14) with a solid violet gradient (`#8b5cf6 → #6d28d9`) and a 2px `#c084fc` border; the prototype's "P" (outline path `M5 4H14C17.31 4 20 6.69 20 10C20 13.31 17.31 16 14 16H9V20H5V4Z` scaled ×2.2 and centred, white stroke ≈4.5, round joins) plus the inner bowl at 35% white. Check it at 16px by rendering in Chromium (screenshot at deviceScaleFactor 1).
- [ ] **Step 4: Run** `npx vitest run src/ui/theme.test.ts src/ui/ui.test.ts` — PASS.
- [ ] **Step 5: Commit** — `feat(brand): P emblem logo and favicon (#35)`.

### Task 3: Copy and the `tutorial-go` action

**Files:**
- Modify: `src/messages.ts`, `src/runtime-types.ts:168`, `src/app.ts:650-660`
- Test: `src/app.test.ts`

**Interfaces:**
- Produces: `vi.tutorialClose … vi.tutorialNoticeTitle` (spec table, verbatim); action `{ readonly type: 'tutorial-go'; readonly step: OnboardingStep }` in `ScreenAction`.

- [ ] **Step 1: Write the failing test** in `src/app.test.ts` — `tutorial-go jumps between onboarding steps and ignores other overlays`: fresh app shows `[data-onboarding-step="0"]`; clicking the stepper tab `[data-step-tab="2"]` gives `[data-onboarding-step="2"]`. (This test goes green only after Task 5; for this task assert via a direct dispatch helper if the fixture exposes one, otherwise mark it `it.todo` here and convert it in Task 5.)
- [ ] **Step 2: Add the `vi` keys** exactly as the spec's "New keys" table.
- [ ] **Step 3: Add the action type** and handle it in `app.ts` in the same case block as `tutorial-next`/`tutorial-back`: ignore unless `view.overlay?.kind === 'onboarding'` and `step` is 0, 1 or 2; then set the step and `drawScreen()`.
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run src/app.test.ts` — PASS.
- [ ] **Step 5: Commit** — `feat(onboarding): copy keys and tutorial-go action (#35)`.

### Task 4: Onboarding illustrations

**Files:**
- Create: `src/ui/onboarding-illustrations.ts`, `src/ui/onboarding-illustrations.test.ts`

**Interfaces:**
- Produces:
  - `createGoalIllustration(): SVGSVGElement`
  - `createKeyboardIllustration(): SVGSVGElement`
  - `createGamepadIllustration(): SVGSVGElement`
  - `createReadyIllustration(): SVGSVGElement`
  - Each: `viewBox="0 0 480 335"` (goal/ready `0 0 480 330`), `role="img"`, `aria-label` (goal = `vi.goalDiagram`; others = the step's stage label from `vi`), class `onboarding-illustration`. Animated parts use `.anim-bay` / `.anim-dash` (from Task 1), not inline `<style>`. Gradient/filter ids are prefixed `ob-` to avoid clashes with `createParkingIllustration`.

- [ ] **Step 1: Write the failing tests** (`// @vitest-environment jsdom`):
  - `goal diagram shows the three completion conditions` — text includes `vi.tutorialGoalInside`, `vi.tutorialGoalStopP`, `vi.tutorialGoalBrake`; aria-label equals `vi.goalDiagram`.
  - `keyboard map uses the real bindings` — text includes `Xi-nhan`, `Xác nhận`, `Gương`, `Phanh tay`, `không phải lùi`, `→ ↓ ↓ ↓ ←`; does not match `/Camera|Góc nhìn/`.
  - `gamepad map uses the real bindings` — includes `D-pad`, `Phanh tay`, `Xi-nhan`, `P`, `R`, `N`, `D`; not `/Camera|Góc nhìn/`.
  - `ready diagram promises no timer` — includes `vi.tutorialReadyStarts`, `vi.tutorialPauseTitle`, `ESC`; does not match `/00:00|Đồng hồ|CHỜ LỆNH/`.
  - `ids do not collide` — mounting all four plus `createParkingIllustration(1)` in one document yields no duplicate `id` attributes.
- [ ] **Step 2: Run** `npx vitest run src/ui/onboarding-illustrations.test.ts` — FAIL.
- [ ] **Step 3: Port the four SVGs** from the prototype functions, applying the spec's corrections (function strip labels; `PHÍM CHỨC NĂNG NHANH` strip: `SPACE Phanh tay`, `Q / E Xi-nhan`, `F Xác nhận`, `M Gương`; gamepad strip `[SPACE] Phanh tay`, `[Q / E] Xi-nhan`, `[F] Xác nhận`, `[↑↓←→] Số`; ready diagram drops the timer pill and uses the pause rows from `vi`). Visible SVG strings come from a `const LABELS` map in this module or from `vi`; `font-family` attributes use `var()`-free literal stacks (`Inter, system-ui, sans-serif` / `'JetBrains Mono', ui-monospace, monospace`). Build with `innerHTML` on an SVG element as `illustrations.ts` does.
- [ ] **Step 4: Run** the test — PASS.
- [ ] **Step 5: Commit** — `feat(onboarding): game-style step illustrations with real controls (#35)`.

### Task 5: Onboarding popup

**Files:**
- Rewrite: `src/ui/onboarding.ts`
- Modify: `src/style.css` (new `.onboarding-*`, `.illustration-stage`, `.stepper`, `.device-switch`, `.sim-floor`, `.onboarding-scrim` rules; delete superseded ones listed in File Structure)
- Test: `src/ui/onboarding.test.ts`, `src/app.test.ts` (convert Task 3's todo)

**Interfaces:**
- Consumes: Task 1 classes, Task 3 `vi` keys + `tutorial-go`, Task 4 factories, existing `InputSetup` and `ScreenAction` `select-input`.
- Produces: unchanged `mountOnboarding(root, overlay, context, input, onAction): () => void`. DOM hooks: `section.game-popup.onboarding[role=dialog][aria-modal=true][aria-labelledby=onboarding-headline]`, `[data-step-tab="0|1|2"]` buttons in `[role=tablist]`, `[data-input-source="keyboard|gamepad"]` switch buttons with `aria-pressed`, `[data-controller-status="ready|needs-setup"]`, `.sim-floor` (origin menu) or `.onboarding-scrim` (origin paused).

- [ ] **Step 1: Write the failing tests** (keep the three existing ones):
  - `is a labelled dialog with the P emblem header` — `role=dialog`, `aria-modal="true"`, labelled element text equals the step headline; header `img[src="/park-core-mark.svg"]` with `alt=""`; close button `aria-label === vi.tutorialClose` emits `dismiss-tutorial`.
  - `button text equals vi labels` — on step 1 there are buttons whose `textContent` is exactly `vi.tutorialBack`, `vi.tutorialNext`, `vi.inputSetup`, `vi.skipTutorial`; on step 2 exactly `vi.finishTutorial`.
  - `stepper marks done, current and upcoming steps` — on step 1: tab 0 status `vi.tutorialStepDone`, tab 1 `aria-selected="true"` with `vi.tutorialStepCurrent`, tab 2 empty; clicking tab 2 emits `{ type: 'tutorial-go', step: 2 }`.
  - `arrow keys are bounded and ignore modifiers` — on step 1 `ArrowRight` emits `tutorial-next`, `ArrowLeft` emits `tutorial-back`; on step 0 `ArrowLeft` emits nothing; on step 2 `ArrowRight` emits nothing; `ArrowLeft` with `altKey` emits nothing; after unmount, keys emit nothing.
  - `device switch selects the real input` — keyboard context: clicking `[data-input-source="gamepad"]` emits `{ type: 'select-input', source: 'gamepad', gamepadIndex: 3 }` when `input.devices = [{ index: 3, id: 'x' }]` and `input.index = null`; the keyboard button has `aria-pressed="true"`.
  - `device switch with no devices` — same click with `devices: []` emits `gamepadIndex: null`.
  - `controller banner reflects calibration` — gamepad + `ready: true` → `[data-controller-status="ready"]` with `vi.tutorialControllerReady`; `ready: false` → `needs-setup` with `vi.controllerNeedsSetup`; keyboard → no banner.
  - `keyboard step teaches the real extras` — step 1 keyboard text contains `vi.keyboardExtra`.
  - `backdrop follows origin` — origin `menu` renders `.sim-floor` and no `.onboarding-scrim`; origin `paused` the reverse.
  - `ready step keeps the experimental notice` — step 2 contains `vi.menuNotice` and `vi.tutorialNoticeTitle`.
  - `focus` — after mount, `document.activeElement` is `.primary-action`.
- [ ] **Step 2: Run** `npx vitest run src/ui/onboarding.test.ts` — FAIL.
- [ ] **Step 3: Implement** per the spec's Structure, Steps, Stepper and State rules. Notes the spec leaves to code: the root returned to `#screen-layer` is a wrapper `div.onboarding-overlay` holding the backdrop and the popup (so `unmount` removes both); the keydown listener goes on `window` with the existing `AbortController` signal and ignores events whose target is an `input`/`select`/`textarea` or that carry `altKey|ctrlKey|metaKey`; the headline for step 0 is `vi.tutorialGoal` split at the first `. ` into two spans (second gets `.headline-accent`); the "P" in the lead and "Escape" in the ready copy are wrapped in `kbd.keycap` by splitting on the exact substrings, leaving the full sentence as the element's text. After a `select-input` click, the redraw re-mounts; set focus on mount to `[data-input-source][aria-pressed="true"]` when `overlay.step === 1` and `document.activeElement` was a switch button before (pass via a module-level `let refocusSwitch = false` set in the click handler).
- [ ] **Step 4: Style it** in `style.css`: two columns at `min-width: 1024px` (6/6), stacked below with illustration max-height 240px; popup `max-height: calc(100dvh - 2 * var(--space-2))` with `overflow: auto` on the body; `.sim-floor` per the prototype (`perspective(680px) rotateX(62deg) scale(1.75)`, masked); `.onboarding-scrim` = `rgb(7 5 12 / 0.72)`; stepper status hidden below 640px.
- [ ] **Step 5: Convert** Task 3's `it.todo` into the real app-level test.
- [ ] **Step 6: Run** `npx vitest run src/ui src/app.test.ts && npm run typecheck` — PASS.
- [ ] **Step 7: Commit** — `feat(onboarding): game-style onboarding popup (#35)`.

### Task 6: App-wide re-skin check and browser verification

**Files:**
- Modify: `src/style.css`, `src/ui/theme.css` (regression fixes only)
- Create: `docs/images/ui-batch-01/onboarding.png`; Modify: `README.md:56`

- [ ] **Step 1: Capture "before" screenshots** from `main` (`git worktree add` in the scratchpad), and "after" from this branch, with Playwright at 1440×900, DPR 1, for: onboarding steps 0–2 (keyboard + gamepad), menu, settings (every tab), help, history, calibration (if reachable without a device, else skip and say so), briefing, results/recap, paused shell, running HUD. Also onboarding at 1024×768, 1024×600 and 390×844, and 360×740.
- [ ] **Step 2: Inspect** each pair. Fix contrast/spacing regressions by adjusting legacy mappings or adding scoped rules; no layout redesign of other screens. Confirm: no horizontal scroll at 360px (`document.documentElement.scrollWidth <= innerWidth`); primary button visible after scrolling at 1024×600; `getComputedStyle(.preview-shell).backdropFilter === 'none'`.
- [ ] **Step 3: Run** the full gate: `npm test && npm run typecheck && npm run build && npm run assets:check`, then `npx playwright test tests/browser/phase-7.spec.ts tests/browser/shell.spec.ts tests/browser/lesson-completion.spec.ts --trace off`. Expect all PASS.
- [ ] **Step 4: Update README** — replace the Phase 7 onboarding image with `docs/images/ui-batch-01/onboarding.png` (1440×900 step 0, DPR 2) and a caption describing the new popup.
- [ ] **Step 5: Commit** — `fix(ui): re-skin follow-ups and README screenshot (#35)`; push; update PR #36 body with the before/after screenshot summary.
