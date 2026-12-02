# UI Batch 03 — Settings, Help and History Popups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move Settings, Help and History onto the Batch 01 game-style popup frame, per the Batch 03 prototype, keeping every action, id, label, range and saved value.

**Architecture:** A shared visual frame (`popup-frame.ts`) plus one renderer per popup (`settings-popup.ts`, `help-popup.ts`, `history-popup.ts`); `screens.ts` delegates to them as it does to `renderMainMenu`. Summary data code moves from `screens.ts` to `attempt-summary.ts` (shared with the recap); the keycap guide lives in `controls-guide.ts`.

**Tech Stack:** TypeScript, plain DOM, CSS (`src/ui/theme.css` tokens, `src/style.css`), Vitest + jsdom, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-02-ui-batch-03-settings-help-history-design.md` (issue #39). Executors read the spec; this plan does not repeat its copy table or layout.

## Global Constraints

- All learner-facing copy in `src/messages.ts` `vi`; new keys exactly as the spec's copy table.
- Ids, `data-*` hooks and accessible names listed in the spec's Constraints stay identical; controls stay native `input`/`select`/`button` with `label[for]` of the same text.
- Setting ranges unchanged: FOV 50–80 step 1; volumes 0–1 step 0.05; seat ranges from `deriveVehicleAssetContract`. Saving stays on `change`.
- Header close button accessible name `vi.popupClose` ("Đóng"), never equal to any existing button label.
- Settings/Help: `role="dialog"`, `aria-modal="true"`, `aria-label` as today. History screens: no dialog role, no focus trap, `aria-labelledby` the `h1`, Escape behaviour unchanged.
- No `backdrop-filter` over the paused canvas (`.app-popup.preview-paused`).
- Recap (`success`/`fail`) DOM and look unchanged.
- No test skipped or deleted; only the four assertion updates the spec lists.
- Commits end with `(#39)` and the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` trailer.

## Review Focus

1. **Settings opened from onboarding step 1 (`open-settings` tab `input`) and returning** — close returns to the onboarding step, focus restores. Pinned in Task 3 test `close from settings opened by onboarding returns to onboarding`.
2. **Slider dragged then released** — readout follows during drag, exactly one `update-settings` on release. Pinned in Task 3 test `slider readout updates on input and saves on change`.
3. **History with more than 20 runs** — "Xem thêm" still pages and moves focus to the first new card in the new card markup. Pinned in Task 5 test `pages records and focuses the first new card`.
4. **Controls copy edited later** — the keycap guide never throws and its `textContent` still equals the source string for any input. Pinned in Task 1 test `unknown text stays plain and textContent round-trips`.
5. **Phone width 360px with long controller names** — no horizontal scroll in the Điều khiển tab. Pinned in Task 6 browser check.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/messages.ts` (modify) | New keys from the spec copy table |
| `src/ui/attempt-summary.ts` (create) + test | Summary rows, labels, statuses, `observationChecks` (moved from `screens.ts`) |
| `src/ui/controls-guide.ts` (create) + test | `renderControlsGuide(text)` keycap list |
| `src/ui/popup-frame.ts` (create) + test | Frame visuals, `trapFocus` |
| `src/ui/view-settings.ts` (modify) | Card/switch/readout markup; same controls and ids |
| `src/ui/settings-popup.ts` (create) + test | Tabs, panel, input tab guide, persistence notices |
| `src/ui/help-popup.ts` (create) + test | Help body and onboarding reset card |
| `src/ui/history-popup.ts` (create) + test | Loading, list, detail, reset card |
| `src/ui/screens.ts` (modify) | Delegation, initial-focus rule, Escape-cancels-card |
| `src/ui/main-menu.ts` (modify) | Use `renderControlsGuide` in the full-controls disclosure |
| `src/style.css` (modify) | `.app-popup` and children styles; remove superseded plain-panel rules only where unused |
| `tests/ui-journey.ts`, `tests/browser/phase-6.spec.ts`, `tests/browser/lesson-completion.spec.ts` (modify) | The spec's assertion updates |
| `README.md`, `docs/images/ui-batch-03/*.png` | Screenshot |

---

### Task 1: Copy, summary extraction and keycap guide

**Files:**
- Modify: `src/messages.ts`, `src/ui/screens.ts` (remove moved code, import it), `src/ui/main-menu.ts:189-191`
- Create: `src/ui/attempt-summary.ts`, `src/ui/attempt-summary.test.ts`, `src/ui/controls-guide.ts`, `src/ui/controls-guide.test.ts`

**Interfaces:**
- Produces:
  - `vi.popupClose … vi.onboardingResetBody` (spec table).
  - `attempt-summary.ts`: `type SummaryRow = readonly [string, string] | string`; `summaryRows(summary: AttemptSummary): readonly SummaryRow[]` (unchanged output); `metricRows(summary): readonly (readonly [string, string])[]` (summaryRows without the observation section); `failureText(summary): string`; `recordLabel(record: CompletedAttemptRecord): string`; `historyStatusText(status: AttemptHistoryStatus): string`; `observationChecks(summary): readonly { readonly moment: string; readonly checks: readonly { readonly label: string; readonly ok: boolean }[] }[]` (same order and labels as `observationRows`).
  - `controls-guide.ts`: `renderControlsGuide(text: string): HTMLUListElement` (class `controls-guide-list`).

- [ ] **Step 1: Write failing tests.**
  - `attempt-summary.test.ts`: `summaryRows` for a fixture with a failure, obstacle and two reverse observation records equals the rows the old `screens.ts` produced (copy the expected array from a run of the current code before moving it); `metricRows` has no string entries and no `historyObservation` label; `observationChecks` returns `moment` `"${vi.observationMomentReverse} 1"`, `"… 2"` and `ok` matching `performed`.
  - `controls-guide.test.ts`:
    - `keycaps the controls help`: `renderControlsGuide(vi.controlsHelp)` → `textContent === vi.controlsHelp`; `kbd.keycap` texts include `W`, `S`, `A`, `D`, `Space`, `Q`, `E`, `F`, `M`, `Escape`, `→`, `↓`, `←`; exactly one `kbd.keycap--accent` with text `P→D`; no `kbd` whose text is `P`.
    - `splits clauses into lines`: more than 8 `li`; first `li` text starts with `W: ga;`.
    - `unknown text stays plain and textContent round-trips`: for `'Z: bay; . ; P'`, `''` and `'W'`, no throw and `textContent` equals input.
- [ ] **Step 2: Run** `npx vitest run src/ui/attempt-summary.test.ts src/ui/controls-guide.test.ts` — FAIL (modules missing).
- [ ] **Step 3: Add copy keys; move the summary code** verbatim into `attempt-summary.ts` (lookup tables included; `PRACTICE_MESSAGES` stays in `screens.ts`), add `metricRows` and `observationChecks`; `screens.ts` imports them. **Write `renderControlsGuide`**: split into lines after `; ` and after `. ` (separator stays at the end of its line); inside a line, tokenise on a regex matching `P→D|Space|Escape|[WSADQEFM](?=[:/;, ]|$)|→|↓|←` at word boundaries; `P→D` → `kbd.keycap.keycap--accent`, other matches → `kbd.keycap`, rest → text nodes.
- [ ] **Step 4: Use it in the menu**: replace the plain `p` in the full-controls `details` in `main-menu.ts` with `renderControlsGuide(vi.controlsHelp)`; `main-menu.test.ts` still passes (it checks the text).
- [ ] **Step 5: Run** `npx vitest run && npm run typecheck` — PASS (all existing `ui.test.ts` history/recap tests unchanged).
- [ ] **Step 6: Commit** — `feat(ui): shared attempt summary, keycap controls guide and batch 03 copy (#39)`.

### Task 2: Popup frame

**Files:**
- Create: `src/ui/popup-frame.ts`, `src/ui/popup-frame.test.ts`
- Modify: `src/style.css` (new `/* ---------- App popups (UI batch 03) ---------- */` section)

**Interfaces:**
- Produces:
  - `interface PopupFrameOptions { readonly context: string; readonly onClose: () => void; readonly signal: AbortSignal }`
  - `createPopupFrame(screen: HTMLElement, options: PopupFrameOptions): { readonly body: HTMLDivElement; readonly context: HTMLSpanElement }` — adds `game-popup app-popup` to `screen`; appends 4 `.popup-corner` (aria-hidden), `.popup-hairline`, `header.popup-header` (emblem `img.popup-emblem` `/park-core-mark.svg` alt "", `span.popup-wordmark` `vi.appTitle`, `span.popup-context` with dot + text, `button.popup-close` `aria-label` `vi.popupClose` with X SVG), and `div.popup-body`.
  - `trapFocus(screen: HTMLElement, onEscape: () => void, signal: AbortSignal): void` — the Escape + Tab-wrap logic now inline in `screens.ts` (same focusable selector).

- [ ] **Step 1: Write failing tests** (`popup-frame.test.ts`, jsdom):
  - `builds the frame`: classes `game-popup app-popup`; header has wordmark text `vi.appTitle` and it is not an `h1`; context text equals option; close `aria-label` `vi.popupClose`; `body` is the last child.
  - `close calls onClose`; after `signal` abort, close no longer calls it.
  - `trapFocus`: Escape calls `onEscape` and `preventDefault`s; Tab on last focusable wraps to first; Shift+Tab on first wraps to last.
- [ ] **Step 2: Run** `npx vitest run src/ui/popup-frame.test.ts` — FAIL.
- [ ] **Step 3: Implement** the module and the CSS: `#screen-layer .app-popup { width: min(100%, 780px); max-height: calc(100dvh - 2 * var(--space-2)); align-self: center; margin: auto; }`; hairline/header `flex: 0 0 auto`; `.popup-body { overflow-y: auto; overscroll-behavior: contain; padding: clamp(16px, 3vw, 28px); display: grid; gap: var(--space-3); }`; `.app-popup.preview-paused { backdrop-filter: none; background: var(--obsidian-800); }`; context dot; shared atoms used by later tasks: `.popup-card` (+ `.popup-card-title` with accent bar/icon), `.popup-callout` (`--info`, `--warn`), `.popup-actions`, `.confirm-card` (amber), `.outcome-badge[data-outcome]`.
- [ ] **Step 4: Run** the test and `npm run typecheck` — PASS.
- [ ] **Step 5: Commit** — `feat(ui): shared game popup frame (#39)`.

### Task 3: Settings popup

**Files:**
- Create: `src/ui/settings-popup.ts`, `src/ui/settings-popup.test.ts`
- Modify: `src/ui/view-settings.ts`, `src/ui/screens.ts` (overlay `settings` branch, focus, Escape), `src/style.css`, `tests/ui-journey.ts:19`, `src/ui/ui.test.ts` (only if a test clicks tabs by `aria-pressed`)

**Interfaces:**
- Consumes: `createPopupFrame`, `trapFocus` (Task 2); `renderControlsGuide` (Task 1).
- Produces: `renderSettingsPopup(screen: HTMLElement, overlay: { readonly tab: SettingsTab; readonly returnTo: OverlayReturn }, context: ScreenContext, deps: SettingsPopupDeps): MountedViewSettings | undefined` with `interface SettingsPopupDeps { onAction(action: ScreenAction): void; readonly signal: AbortSignal; readonly seat: { readonly vehicleId: VehicleId; readonly adjustable: boolean }; inputControls(parent: HTMLElement): void; persistenceNotices(parent: HTMLElement): void }`. The benchmark lazy-load wiring stays in `screens.ts`, now querying inside the returned panel.

- [ ] **Step 1: Write failing tests** (`settings-popup.test.ts`, mounting through `mountScreen` with the `ui.test.ts` context fixture):
  - `renders tabs as a tablist`: 3 `[role=tab]` named `vi.viewTab/audioTab/inputTab`; the active one `aria-selected="true"` and focused on mount; `[role=tabpanel]` `aria-labelledby` its id; context badge text `Cài đặt · Góc nhìn`.
  - `arrow keys switch tabs`: ArrowRight on the focused `view` tab → `open-settings` `audio`; ArrowLeft on `view` → `input` (wraps).
  - `groups the view tab`: two `.popup-card` with titles `vi.settingsGroupView` and `vi.settingsGroupGraphics`; `#graphics-controls` inside the second.
  - `switches keep checkbox semantics`: `#overhead-view` is `input[type=checkbox][role=switch]`, labelled `vi.overheadView`.
  - `slider readout updates on input and saves on change`: set `#driver-fov` value 72, dispatch `input` → readout `72°`, no action; dispatch `change` → exactly one `update-settings` with `driverFovDeg: 72`. Volume readout shows `50%` for 0.5.
  - `input tab has the controls guide`: `details.controls-guide` summary `vi.fullControls`, contains `ul.controls-guide-list`; `#input-source` present.
  - `escape cancels a pending record reset`: context `recordStatus.settings: 'reset-required'`, `resetRequested: 'settings'` → `[data-confirm-reset="settings"]` focused; Escape → `cancel-reset`, not `close-overlay`.
  - `header close and back both close the overlay`: header `vi.popupClose` and bottom `vi.tutorialBack` each dispatch `close-overlay`.
  - In `src/app.test.ts`: `close from settings opened by onboarding returns to onboarding` — open onboarding, click `vi.inputSetup` (opens settings `input`), click the header `vi.popupClose`; `[data-screen="onboarding"]` (or the onboarding popup) is shown again.
  - Existing `disables graphics controls … paused preview` and the benchmark test still pass; add assertion the screen has `preview-paused` and `app-popup`.
- [ ] **Step 2: Run** `npx vitest run src/ui/settings-popup.test.ts` — FAIL.
- [ ] **Step 3: Update `view-settings.ts` markup** without changing control ids, ranges or save events: `field` produces `.setting-row` (label left, control right) for selects; `checkbox` produces `.setting-row.setting-switch` with the input visually hidden but focusable + `span.switch-track`, `role="switch"`; `range` produces `.setting-slider` with label + `output.setting-value` (`for` the input) updated on `input` and mount, and sets `--fill` on the input. Value formats: FOV `NN°`; seat `+N cm` / `0 cm` / `−N cm`; volumes/intensity `NN%`. Wrap the view group in `.popup-card` titled `vi.settingsGroupView`, the graphics group in `.popup-card` titled `vi.settingsGroupGraphics`, the audio group in `.popup-card` titled `vi.settingsGroupAudio`; mute adds `data-muted` on the audio card for the dim style only.
- [ ] **Step 4: Implement `settings-popup.ts`** and switch the overlay `settings` branch of `screens.ts` to it (frame with `onClose` → `close-overlay`; h1 `vi.settingsTitle`; tablist; panel; input tab = card `vi.settingsGroupInput` with `inputControls` + guide `details`; persistence notices; bottom `vi.tutorialBack` as `.quiet-action`). In `screens.ts`: replace the inline keydown handler with `trapFocus`, whose `onEscape` dispatches `cancel-reset` when `context.resetRequested` else `cancel-onboarding-reset` when `context.onboardingResetRequested` (Help) else `close-overlay`; initial focus per the spec (pending confirm → active tab → first enabled non-`.popup-close` button).
- [ ] **Step 5: Update `tests/ui-journey.ts:19`** to `getByRole('tab', { name: vi.viewTab … })` (keep the same name it used).
- [ ] **Step 6: Run** `npx vitest run && npm run typecheck` — PASS.
- [ ] **Step 7: Commit** — `feat(settings): game-style settings popup (#39)`.

### Task 4: Help popup

**Files:**
- Create: `src/ui/help-popup.ts`, `src/ui/help-popup.test.ts`
- Modify: `src/ui/screens.ts` (overlay `help` branch), `src/messages.ts` (only if `onboardingResetBody` needs correcting — check `src/storage/onboarding.ts` `reset()` and the app's first-run check), `src/style.css`

**Interfaces:**
- Consumes: Tasks 1–3 (`createPopupFrame`, `renderControlsGuide`, focus/Escape rule in `screens.ts`).
- Produces: `renderHelpPopup(body: HTMLElement, context: ScreenContext, deps: { onAction(action: ScreenAction): void; readonly signal: AbortSignal }): void` and the shared `renderConfirmCard(parent: HTMLElement, options: { readonly title: string; readonly body: string; readonly confirm: string; readonly cancel: string; onConfirm(): void; onCancel(): void; readonly signal: AbortSignal }): HTMLButtonElement` (returns the confirm button) — exported from `help-popup.ts`, reused by Task 5.

- [ ] **Step 1: Write failing tests**:
  - `renders help`: context badge `vi.help`; h1 `vi.help`; card titled `vi.helpControlsHeading` containing `ul.controls-guide-list`; callouts with `vi.sensorGuidance` (`.popup-callout--info`) and `vi.menuNotice` (`.popup-callout--warn`); buttons `vi.replayTutorial`, `vi.tutorialRecordReset`, `vi.tutorialBack`.
  - `reset card replaces the reset button`: `onboardingResetRequested: true` → no `vi.tutorialRecordReset` button; `.confirm-card` with eyebrow `vi.confirmEyebrow`, h2 `vi.onboardingResetTitle`, text `vi.onboardingResetBody`; confirm `vi.tutorialRecordConfirm` focused; clicking it → `confirm-onboarding-reset`; `vi.cancel` → `cancel-onboarding-reset`.
  - `escape cancels the onboarding reset card` → `cancel-onboarding-reset`; without a pending card → `close-overlay`.
  - Existing `phase-7` help assertions (unit counterparts in `ui.test.ts`) still pass.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch the `help` branch in `screens.ts`. Verify `onboardingResetBody` against the real reset behaviour and adjust the sentence if needed (note the ruling in the commit body).
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck` — PASS.
- [ ] **Step 5: Commit** — `feat(help): game-style help popup with keycaps (#39)`.

### Task 5: History popup

**Files:**
- Create: `src/ui/history-popup.ts`, `src/ui/history-popup.test.ts`
- Modify: `src/ui/screens.ts` (`history-loading`, `history-list`, `history-detail` branches), `src/style.css`, `tests/browser/phase-6.spec.ts:135-136`, `tests/browser/lesson-completion.spec.ts:81`

**Interfaces:**
- Consumes: `createPopupFrame` (Task 2), `renderConfirmCard` (Task 4), `attempt-summary` (Task 1).
- Produces: `renderHistoryPopup(screen: HTMLElement, state: Extract<AppState, { kind: 'history-loading' | 'history-list' | 'history-detail' }>, deps: { onAction(action: ScreenAction): void; readonly signal: AbortSignal }): void`.

- [ ] **Step 1: Write failing tests**:
  - `list cards`: two records (one success, one fail) → each `[data-attempt-id]` button keeps `aria-label` `recordLabel(record)` and `data-outcome`; contains `time`, `[data-outcome-badge]` text `vi.outcomeSuccess` / `vi.outcomeFail`, `strong` `vi.stage2`, vehicle text, `vi.historyRowDetail`; click → `select-attempt`. Screen has no `role`, `aria-labelledby` → the `h1` (`vi.openHistory`); context badge `vi.openHistory`.
  - `empty state`: no records → `vi.historyEmpty` card; `vi.historyReset` disabled; no `vi.historyPickHint`.
  - `pages records and focuses the first new card`: 45 records → 20 cards, count `Số lượt đang hiển thị: 20 / 45`; click `vi.showMoreHistory` → 40 cards, focus on card 21; again → 45, button hidden.
  - `detail`: banner `h2` `recordLabel`; `details.run-details` **not** open; summary `vi.metricDetails`; `dl` has `vi.historyPeakSpeed`; near-miss value has `data-warn` when non-zero; `vi.historyObservation` `h3`; chips with `data-ok="true|false"` and text `✓ …`/`✗ …`; context badge `vi.historyDetailContext`.
  - `reset card`: `resetRequested: true` on list and on detail → `vi.historyReset` button absent, `.confirm-card` with `vi.historyResetTitle`/`vi.historyResetBody`, `vi.confirmHistoryReset` focused after `mountScreen`; actions `confirm-history-reset` / `cancel-history-reset`.
  - `loading`: `vi.historyLoading` role status; `vi.closePreview` present.
  - Existing `ui.test.ts` history tests (obstacle label, localized steps, paging) still pass.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** and switch the three branches. Header close → `menu`. Bottom buttons: list = `vi.historyReset` (quiet, danger tint) + `vi.closePreview`; detail = `vi.backToHistory` + `vi.historyReset` + `vi.closePreview`. Initial focus for a pending history reset uses the confirm button (extend the `screens.ts` focus rule).
- [ ] **Step 4: Update the two browser assertions** to check `data-outcome` and the badge text (`[data-outcome-badge]` has `vi.outcomeSuccess` / `vi.outcomeFail`).
- [ ] **Step 5: Run** `npx vitest run && npm run typecheck` — PASS.
- [ ] **Step 6: Commit** — `feat(history): game-style history popup with run detail grid (#39)`.

### Task 6: Verification, screenshots and README

**Files:**
- Modify: `README.md`; Create: `docs/images/ui-batch-03/*.png`

- [ ] **Step 1: Run** `npm test`, `npm run typecheck`, `npm run build`, `npm run assets:check` — all PASS.
- [ ] **Step 2: Run** `npx playwright test tests/browser/phase-6.spec.ts tests/browser/phase-7.spec.ts tests/browser/shell.spec.ts tests/browser/lesson-completion.spec.ts tests/browser/driving.spec.ts tests/browser/phase-8-assets.spec.ts tests/browser/phase-5.spec.ts` — PASS.
- [ ] **Step 3: Screenshots** with the dev server at 1440×900, 1024×768, 390×844, 360×740: each settings tab from the menu; Điều khiển tab with gamepad selected (long device names, check `document.documentElement.scrollWidth <= innerWidth`); view tab from pause (graphics disabled, no blur, centred); Help with the reset card; History list with records and empty; History detail opened; history reset card. Fix any overflow or contrast issue found, re-run Step 1.
- [ ] **Step 4: README** — add the settings popup screenshot (`docs/images/ui-batch-03/settings.png`) next to the Batch 01/02 ones.
- [ ] **Step 5: Commit** — `docs: batch 03 screenshots and README (#39)`.
