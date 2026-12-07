# UI/UX Batch 06 — Session HUD, quick settings, pause and recap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the in-session HUD, pause screen and recap to the Batch 06 prototype, add "Cài đặt nhanh" quick settings (chips + C/O/T/N keys), and close the three Batch 05 follow-ups.

**Architecture:** `src/ui/hud.ts` keeps every element ID and live region and regroups them into four corner containers; new focused modules supply the sensor arc (`hud-illustrations.ts`) and quick settings (`quick-settings.ts`). Pause and recap move from `screens.ts` into `src/ui/session-popups.ts`, mirroring Batch 05's `session-prepare.ts`. A new `quick-setting` screen action toggles one setting while running or paused.

**Tech Stack:** TypeScript, plain DOM, CSS (`src/ui/theme.css` tokens, `src/style.css`), Vitest (jsdom), Playwright browser specs.

**Spec:** `docs/superpowers/specs/2026-12-07-ui-batch-06-session-hud-design.md` — read it, including "Calls settled after the builder check", which overrides earlier lines where they differ.

## Global Constraints

- Copy only in `src/messages.ts` (`vi`); Vietnamese only, no English badges, no emoji icons (inline SVG + text keycaps).
- Colours only from `theme.css` tokens (`--obsidian-*`, `--accent-*`, `--ok`, `--warn`, `--danger`, `--line*`, `--text*`) and existing `--color-sensor-green|yellow|red`.
- No `backdrop-filter`/blur over the canvas; any animation is disabled under `prefers-reduced-motion: reduce`; `#lesson-strip` keeps no transition/animation (phase-7 checks it).
- Keep IDs: `#hud`, `#lesson-strip`, `#observation-checklist`, `#proximity-front`, `#proximity-rear`, `#telemetry`, `#overhead-frame`, `#status-message`, `#driving-controls`, `#session-controls`, `#sensor-announcement`; `#hud[data-session]`, `#hud[data-overhead]`; `[data-telemetry="speed|gear|parking-brake|indicator|brake"]` (brake stays a `meter`). `#status-message` stays a direct child of `#hud`; `#observation-checklist`'s previous element sibling stays `#lesson-strip`.
- `#telemetry` text contains "<n> km/h" as one run, the gear label, "Phanh tay: Bật|Tắt". Sensor nodes: hidden + `textContent === ''` when no sensors.
- New visuals (arcs, step segments, gear rack, HUD chips) are `aria-hidden="true"` or expose state by text/`aria-pressed`; no new live regions.
- No test is skipped or deleted; assertions are updated only where this plan says.
- Layouts work at 1440×900, 1024×768, 390×844, 360×740 with no horizontal scroll; `src/views/layout.ts` is not changed.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and reference `(#48)`.

## Review Focus

1. Pressing C/O/T/N while typing in the pause panel's selects, while Settings/Help is open, or with Ctrl held must not toggle anything — covered in Task 3 tests.
2. Toggling the 360° view (O) mid-drive must relayout the HUD around the inset without overlap — `data-overhead` refresh covered in Task 2; overlap checked by phase-7 spec in Task 10.
3. A quick-setting change when settings persistence is session-only/failed must still apply live and report through the existing persistence notice — Task 2 test.
4. Contact stop in free drive must never show a resume or quick-settings chips — Task 7 test.
5. Lesson pause after Help/Settings closes must return focus into the pause dialog (trapFocus), and the dialog count is 1 — Task 7 test + phase-7 assertion update in Task 10.

---

### Task 1: Copy and controls help

**Files:**
- Modify: `src/messages.ts`, `src/ui/controls-guide.ts:8`
- Test: `src/ui/controls-guide.test.ts`

**Interfaces:**
- Produces `vi` keys: `quickSettings`='Cài đặt nhanh', `quickView`='Góc nhìn', `quickOverhead`='Cam 360°', `quickTrajectory`='Quỹ đạo', `quickSound`='Âm thanh', `pauseHintShort`='Tạm dừng / trợ giúp', `pauseLessonEyebrow`='Tạm dừng bài học', `pauseDriveEyebrow`='Tạm dừng phiên lái', `contactStopEyebrow`='Dừng khẩn cấp', `resumeLesson`='Tiếp tục bài học', `nextAttemptLabel`='Lần thử tiếp theo', `attemptDetails`='Xem chi tiết lượt lái'. Reuse an existing key instead if one already has identical text (check `messages.ts` first).

- [ ] **Step 1: Failing test** — `controls guide renders quick-settings keys as keycaps`: `renderControlsGuide(vi.controlsHelp)` contains `kbd` (or whatever element the guide uses for keys today) with texts `C`, `O`, `T`, `N`; and `vi.controlsHelp` contains `'C: đổi góc nhìn; O: bật/tắt camera 360°; T: bật/tắt quỹ đạo; N: tắt/bật âm thanh; Escape: tạm dừng.'`.
- [ ] **Step 2:** `npx vitest run src/ui/controls-guide.test.ts` → FAIL.
- [ ] **Step 3:** Add the keys; in `controlsHelp` insert `C: đổi góc nhìn; O: bật/tắt camera 360°; T: bật/tắt quỹ đạo; N: tắt/bật âm thanh; ` before `Escape: tạm dừng.`; extend `KEY_PATTERN`'s letter class to `[WSADQEFMCOTN]`. Check the pattern does not now match letters inside Vietnamese words (the lookarounds guard this; add an assertion that "Ô" / "Cam" are not keycapped).
- [ ] **Step 4:** Run `npx vitest run src/ui` → PASS (update any snapshot-like list of keycaps in `controls-guide.test.ts`/`ui.test.ts` to include the four new keys).
- [ ] **Step 5:** Commit `feat(ui): quick-settings copy and controls help keys (#48)`.

### Task 2: `quick-setting` action

**Files:**
- Create: `src/ui/quick-settings.ts` (pure part), `src/ui/quick-settings.test.ts`
- Modify: `src/runtime-types.ts` (`ScreenAction`), `src/app.ts` (action switch, near `case 'update-settings'` ~929)
- Test: `src/app.test.ts`

**Interfaces:**
- Produces: `export type QuickSetting = 'camera' | 'overhead' | 'trajectory' | 'mute';`
  `export function toggleQuickSetting(settings: SettingsSaveV1, setting: QuickSetting): SettingsSaveV1` (camera: driver↔chase; overhead/trajectory: negate; mute: negate `muted`; nothing else changes).
- Produces: `ScreenAction` member `{ readonly type: 'quick-setting'; readonly setting: QuickSetting }`.

- [ ] **Step 1: Failing tests** — `quick-settings.test.ts`: each of the four toggles flips only its field (deep-equal rest), twice returns the original. `app.test.ts`: `quick-setting while running toggles, saves and applies live` — start free drive running, dispatch `{type:'quick-setting', setting:'overhead'}`; expect `#hud` `data-overhead` flips, persisted settings (the fixture's storage) have the new `overhead`, and the fake preview's `updateSettings` received it. Second test: same while `preview === 'paused'`. Third: with settings record `session-only`, the change still applies and the existing session-only notice path is used (mirror the existing update-settings persistence test).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; in `app.ts` handle `quick-setting` when `view.preview !== 'closed'`: `context = { ...context, settings: toggleQuickSetting(context.settings, action.setting) }`, then the same `reportPersistence(persistence.saveSettings(...))`, `refreshPersistence()`, `preview?.updateSettings(...)`, `hud.updateSettings(...)` sequence as `update-settings`; redraw the screen only when paused (so pause chips reflect state).
- [ ] **Step 4:** `npx vitest run src/ui/quick-settings.test.ts src/app.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(app): quick-setting action for in-session toggles (#48)`.

### Task 3: Quick-settings keys

**Files:**
- Modify: `src/ui/quick-settings.ts`, `src/app.ts` (where the canvas is created, ~400)
- Test: `src/ui/quick-settings.test.ts`, `src/app.test.ts`

**Interfaces:**
- Produces: `export function bindQuickSettingKeys(target: HTMLElement, onToggle: (setting: QuickSetting) => void, signal: AbortSignal): void` — map `KeyC→camera, KeyO→overhead, KeyT→trajectory, KeyN→mute` on `keydown`.

- [ ] **Step 1: Failing tests** — fires once per C/O/T/N keydown on a focused target and calls `preventDefault`; ignores: `repeat`, Ctrl/Meta/Alt, target not `document.activeElement`, editable targets (input/select/textarea/contenteditable), other codes (W, F, M, Space, KeyQ, ArrowUp — and does not `preventDefault` them); stops after `signal` aborts. `app.test.ts`: pressing `KeyO` on the running canvas toggles `data-overhead`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; in `app.ts` bind on the new canvas with the preview's lifetime signal (abort where the canvas is removed in `closePreview`), dispatching `onAction({ type: 'quick-setting', setting })`.
- [ ] **Step 4:** Run → PASS; also `npx vitest run src/input` unchanged PASS.
- [ ] **Step 5:** Commit `feat(input): C/O/T/N quick-settings keys (#48)`.

### Task 4: Quick-settings chips

**Files:**
- Modify: `src/ui/quick-settings.ts`, `src/style.css`
- Test: `src/ui/quick-settings.test.ts`

**Interfaces:**
- Produces: `export interface QuickSettingsStrip { readonly element: HTMLElement; update(settings: SettingsSaveV1): void; }`
  `export function renderQuickSettings(settings: SettingsSaveV1, options: { interactive: boolean; onToggle?: (setting: QuickSetting) => void; signal: AbortSignal }): QuickSettingsStrip`
- Element: `div.quick-settings[role=group][aria-label=vi.quickSettings]` with tag `vi.quickSettings`, then four chips in order camera, overhead, trajectory, mute, each `[data-quick-setting=<setting>]` containing a label and a keycap (`C`/`O`/`T`/`N`). Camera label = `${vi.quickView}: ${settings.cameraMode === 'driver' ? vi.driverCamera : vi.chaseCamera}` (if those keys' texts are long, add short `quickViewDriver`='Trong xe' / `quickViewChase`='Bám theo xe'). Interactive → `button` with `aria-pressed` on overhead/trajectory (= on) and mute (= `!muted`, labelled `vi.quickSound`); camera button has no `aria-pressed`. Non-interactive → `span` chips with `data-active`, group `aria-hidden="true"` (HUD use: state is visible only; Settings holds the accessible copy).

- [ ] **Step 1: Failing tests** — renders four chips in order with keycaps; interactive click calls `onToggle('overhead')` etc.; `aria-pressed` reflects settings; `update()` changes label/pressed state without replacing elements; non-interactive has no buttons and is aria-hidden.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement + CSS (`.quick-settings`, `.quick-chip`, `.quick-chip[aria-pressed=true]`/`[data-active=true]` accent fill, `.keycap` reusing the controls-guide keycap look). ≤390px: hide chip label text visually (keep accessible name via `aria-label` on buttons), keep keycap.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(ui): quick-settings chip strip (#48)`.

### Task 5: Sensor arc drawing

**Files:**
- Create: `src/ui/hud-illustrations.ts`, `src/ui/hud-illustrations.test.ts`

**Interfaces:**
- Produces: `export function createSensorArc(side: 'front' | 'rear'): SVGSVGElement` (aria-hidden, class `sensor-arc`, five `path[data-zone]` with zones `left-outer, left, center, right, right-outer`, plus a bumper bar) and `export function setSensorArc(svg: SVGSVGElement, warning: { id: SensorId; band: SensorBand } | null): void` — sets `data-band` on the lit zone (others `clear`); zone from the `SensorId` suffix (`front-left-outer` → `left-outer`, etc.). Rear arc is the front arc mirrored vertically. No text nodes (sensor nodes must have `textContent === ''` when cleared).

- [ ] **Step 1: Failing tests** — five zones per side; `setSensorArc(svg, {id:'rear-right-outer', band:'red'})` lights only `right-outer` with `data-band="red"`; `null` clears all; `svg.textContent === ''`; `aria-hidden="true"`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (geometry is the builder's; follow the prototype's `renderUltrasonicArcSVG` look). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ui): ultrasonic sensor arc drawing (#48)`.

### Task 6: HUD layout

**Files:**
- Modify: `src/ui/hud.ts`, `src/style.css` (HUD block ~51–330, incl. the 768px and max-height media rules), `src/app.ts` (pass settings to the HUD strip if needed)
- Test: `src/ui/ui.test.ts` (HUD tests ~410–560, ~840, ~1925), `src/app.test.ts`

**Interfaces:**
- Consumes: `renderQuickSettings` (Task 4, `interactive: false`), `createSensorArc`/`setSensorArc` (Task 5).
- `Hud` interface unchanged. `updateSettings` also calls the strip's `update`.
- DOM: `#hud` children = `.hud-corner--tl` (`#lesson-strip`, `#observation-checklist`), `.hud-corner--bl` (`#proximity-front`, `#telemetry`, `#driving-controls`), `.hud-corner--br` (`#proximity-rear`, `#overhead-frame`), `#status-message`, `#sensor-announcement`. `#session-controls` stays outside `#hud` (top right) and gains the quick-settings strip below its buttons. Update the paused rule so it hides the corners (`#hud[data-session='paused'] > :not(#status-message)` still works).

Contents:
- `#lesson-strip` free drive: live dot (aria-hidden) + `vi.previewBadge`, hint row with `Escape` keycap + `vi.pauseHintShort`. Lesson: `p.step-eyebrow` "`${vi.taskLabel} n / N`", `div.step-segments[aria-hidden]` with N `span.step-seg` (`data-state` done/current/upcoming), `p.step-instruction`, `p` `vi.acknowledgeHint` when applicable, hint row. Text must still contain the instruction and acknowledgement hint (ui.test ~845).
- `#observation-checklist` full guidance: header (title + `"done / total"` tag) and one `span.obs-chip[data-done]` per target with ✓ or ○ marker and the target label; reduced guidance: text exactly `vi.observationPromptShort`.
- `#telemetry`: `[data-telemetry=speed]` text "`n km/h`" (unit may be wrapped in an inner span as long as `textContent` stays "n km/h"), indicator lamps (aria-hidden) plus `[data-telemetry=indicator]` text as today, `div.gear-rack[aria-hidden]` with P R N D cells (`data-active` on `telemetry.gear` when seated), `[data-telemetry=gear]` with `gearLabel(t)`, parking-brake pill `[data-telemetry=parking-brake]` "Phanh tay: Bật|Tắt", brake `meter`.
- Sensor nodes: keep `reading` span and `.sensor-guidance`, append the arc; `setSensorArc` with the selected warning; class `proximity-warning sensor-<band>` unchanged.
- `#driving-controls` (gamepad only): restyled as a compact row under the telemetry card.

- [ ] **Step 1: Failing tests** in `ui.test.ts`: `hud groups panels into corners` (parents as above; status-message direct child of `#hud`); `lesson step card shows segments` (stage 1 stepIndex 1 → segment 0 `done`, 1 `current`, rest `upcoming`; eyebrow "Thao tác 2 / N"); `checklist chips show progress` (prompt with 3 targets, 1 done → tag "1 / 3", one `[data-done=true]`); `telemetry gear rack lights the seated gear`; `sensor card lights the arc zone of the warning`; `HUD quick-settings strip follows updateSettings`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `hud.ts` + CSS. Panels: translucent `--obsidian-800`-based fill, `--line` border, accent corner ticks (`::before/::after`), no blur. Grid/flex per corner; with `data-overhead=true` the bottom-right corner reserves `--overhead-inset-size`. ≤768px: corners stack top-to-bottom as today's single column, overhead padding-bottom rule kept; `#session-controls` keeps only the pause button visible on narrow screens as today, placed so it cannot overlap `#driving-controls` (fixes the Batch 05 "Xi-nhan phải" / "Tạm dừng" overlap at 360px); narrow screens may hide `.sensor-guidance`, `.sensor-arc`, the hint row and chip labels.
- [ ] **Step 4:** `npx vitest run src/ui src/app.test.ts` → PASS. Update only these existing assertions if they break: exact `#lesson-strip` text equality (switch to `toContain` of the same strings), any check that HUD panels are direct children of `#hud`.
- [ ] **Step 5:** Commit `feat(ui): batch 06 HUD corners, step card, telemetry and sensor cards (#48)`.

### Task 7: Pause panel

**Files:**
- Create: `src/ui/session-popups.ts`, `src/ui/session-popups.test.ts`
- Modify: `src/ui/screens.ts` (paused branches ~315 and ~342–365), `src/style.css` (`.preview-paused` ~455/2110, new `.pause-dock`, `#status-message` pill when `#hud[data-session=paused]`, rose when contact)
- Test: `src/ui/ui.test.ts`, `src/app.test.ts`

**Interfaces:**
- Consumes: `renderQuickSettings` (`interactive: true`, `onToggle → onAction({type:'quick-setting', setting})`).
- Produces: `export interface PauseDeps { onAction; signal; settings: SettingsSaveV1; inputControls(parent: HTMLElement): void; controlsHelp(parent: HTMLElement): void; resumeDisabled: boolean }`
  `export function renderPausePanel(screen: HTMLElement, variant: { kind: 'lesson'; stageId: StageId } | { kind: 'drive'; vehicleId: VehicleId; contact: boolean }, deps: PauseDeps): void`
- `screens.ts` keeps `main` with `data-screen="paused"` (lesson) or `main.preview-paused` (free drive), sets `role="dialog"` (contact: `alertdialog`), `aria-modal="true"`, `aria-labelledby` → the panel title id, adds class `pause-dock`, calls `trapFocus(screen, () => {}, signal)`.
- Order — lesson: eyebrow `vi.pauseLessonEyebrow`, `h1` `vi[scenarios[stageId].titleKey]`, `vi.resumeLesson` (primary), `vi.settingsTitle`, `vi.help`, quick-settings chips, input controls + controls help, `vi.retryLesson`, `vi.closePreview`. Free drive: eyebrow `vi.pauseDriveEyebrow`, `h1` `vi.previewBadge`, vehicle chip (`vi.sedan`/`vi.cuv`), input controls + help, `vi.resumePreview` (primary, disabled when `resumeDisabled`), `vi.settingsTitle`, `vi.help`, `vi.resetPreview`, `vi.closePreview`, quick-settings chips. Contact: eyebrow `vi.contactStopEyebrow` (rose), `h1` `vi.previewBadge`, vehicle chip, `.popup-callout--danger` with `vi.contactStop`, `vi.resetPreview` (primary), `vi.settingsTitle`, `vi.help`, `vi.closePreview`; no resume, no chips, no input controls. The panel does not repeat `vi.pausedNotice` (that is `#status-message`'s pill).

- [ ] **Step 1: Failing tests** (`session-popups.test.ts`): each variant's button names in order; lesson heading = stage title; contact has `role=alertdialog` set by screens and no resume / no `[data-quick-setting]`; chip click dispatches `quick-setting`; `trapFocus` keeps Tab inside; Escape dispatches nothing. `ui.test.ts`: existing pause tests updated to the new names (lesson resume → `vi.resumeLesson`).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement; `inputControls` and `text('p', vi.controlsHelp)` from `screens.ts` are passed in as deps (render the help with `renderControlsFor(source, guideKind)` so keys show as keycaps). CSS: left dock `width: min(380px, 100% - 32px)`, full height scroll, opaque-ish panel (no blur), rose tint for `[role=alertdialog]`; `#status-message` pill bottom-centre while paused, rose when its text is `vi.contactStop` (set `data-tone="danger"` from `app.ts` `notice()` for `contactStop`, cleared otherwise). ≤390px: the dock becomes full width with the pill above the panel bottom.
- [ ] **Step 4:** `npx vitest run src/ui src/app.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(ui): docked pause panel with quick settings (#48)`.

### Task 8: Recap popup

**Files:**
- Modify: `src/ui/session-popups.ts`, `src/ui/screens.ts` (success/fail branch ~301 and `renderSummary` ~109), `src/style.css` (`.recap` rules ~403/460)
- Test: `src/ui/session-popups.test.ts`, `src/ui/ui.test.ts`

**Interfaces:**
- Produces: `export function renderRecapPopup(screen: HTMLElement, state: Extract<AppState, { kind: 'success' | 'fail' }>, deps: { onAction; signal }): void` using `createPopupFrame(screen, { context: <stage label>, onClose: menu, signal })` and `trapFocus(screen, menu, signal)`, `screen` `role=dialog` (fail: `alertdialog`), `aria-modal`.
- Content in order: `h1` `vi.successTitle`/`vi.failTitle`; subtitle `p` "`${vi.stageN} · ${vi[vehicleId]}`"; success: `createParkingIllustration(stageId)` wrapped with an emerald check badge (aria-hidden); history status `p[role=status]` (as today); outcome `p.lead[data-recap-outcome]`; fail with reason: rose badge (`failureText`) + `aside[data-practice-tip]` titled `vi.nextAttemptLabel` with the practice message; `details` with `summary` `vi.attemptDetails` and a two-column grid from `summaryRows`; actions — success: `vi.continue` (primary), `vi.retryLesson`, `vi.closePreview`; fail: `vi.retryLesson` (primary), `vi.closePreview`.

- [ ] **Step 1: Failing tests**: success/fail button names in order; close (X) and Escape → `{type:'menu'}`; initial focus on the primary action (via `mountScreen`); `[data-recap-outcome]` and `[data-practice-tip]` present as before; details grid rows equal `summaryRows(summary)`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement, removing the old recap code from `screens.ts`. Update `ui.test.ts` button-list assertions to account for the frame close button (same approach as Batch 05). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ui): recap popups on the shared frame (#48)`.

### Task 9: Batch 05 follow-ups

**Files:**
- Modify: `src/app.ts` (`showError` ~340), `src/benchmark/style.css` (embedded `.bm-status`)
- Test: `src/app.test.ts`, `src/benchmark/page.test.ts` or a CSS-reading test like Batch 05's

- [ ] **Step 1: Failing tests**: `error screen does not repeat the error in #status-message` — trigger a start failure; `#status-message` text is not the error message (empty), while the popup's `p[role=alert]` has it. Benchmark: embedded mode status card is not `position: fixed` (test reads `benchmark/style.css` for a `.bm-root[data-embedded='true'] .bm-status` rule with `position: sticky` or `static`).
- [ ] **Step 2:** FAIL. **Step 3:** In `showError`, clear the status instead of `notice(messageKey)` (keep any non-error notice paths unchanged; check existing tests at `app.test.ts` ~1045/1119/1433 that read `#status-message` on errors and update them to read the alert instead). Make the embedded status card in-flow/sticky at the top of the benchmark panel; standalone page unchanged. **Step 4:** PASS.
- [ ] **Step 5:** Commit `fix(ui): single error announcement and in-flow embedded benchmark status (#48)`.

### Task 10: Full verification, browser specs, screenshots, README

**Files:**
- Modify: `tests/browser/phase-7.spec.ts` (~165: after Help closes, expect the pause dialog — `getByRole('dialog')` count 1 — and click `vi.resumeLesson` for lesson paths), other specs only where they click the lesson resume by name; `README.md` (Batch 06 section like Batch 05's)
- Create: `docs/images/ui-batch-06/hud.png` (one README screenshot)

- [ ] **Step 1:** `npm test`, `npm run typecheck`, `npm run build`, `npm run assets:check` → all pass.
- [ ] **Step 2:** Browser specs: `driving`, `phase-7`, `lesson-completion`, `phase-5`, `phase-6`, `phase-8-assets`, `shell` (use the project's Playwright command from `package.json`) → pass; fix only assertions listed above.
- [ ] **Step 3:** Screenshots at 1440×900, 1024×768, 390×844, 360×740: free-drive HUD (overhead on/off), lesson HUD with checklist, a sensor warning, gamepad drive controls, each pause variant, success + fail recap, Settings › Đồ họa benchmark loading. Check: no horizontal scroll, no overlap (especially 360px indicator vs pause), chips state after pressing C/O/T/N. Commit only the README image.
- [ ] **Step 4:** Commit `docs: batch 06 screenshot and README (#48)`.
