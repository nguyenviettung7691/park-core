# UI Batch 04 — Calibration Popup and Gamepad Controls Guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the controller calibration popup onto the shared game-style popup frame with redrawn controller illustrations, and show a gamepad / wheel controls guide wherever the keyboard guide appears when the input source is `gamepad`.

**Architecture:** `calibration.ts` keeps its state machine; only its element creation, placement, classes and a few `refresh()` additions change (approach A). `controller-illustrations.ts` is redrawn and gains look parts, direction cues and a labelled guide mode. A new `gamepad-guide.ts` renders diagram + chip list; `controls-guide.ts` picks keyboard or gamepad guide by source.

**Tech Stack:** TypeScript, plain DOM + inline SVG, CSS (`src/ui/theme.css` tokens, `src/style.css`), Vitest + jsdom, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-03-ui-batch-04-calibration-gamepad-guide-design.md` (issue #41). Executors read the spec; this plan does not repeat its copy table, hook list or layout notes.

## Global Constraints

- All learner-facing copy in `src/messages.ts` `vi`; new keys exactly as the spec's copy table.
- Every hook in the spec's Constraints stays identical (`.calibration` `main` dialog, `[data-calibration-*]`, `[data-capture-progress]`, `[data-controller-illustration]`, `[data-manual-controls]`, `[data-illustration-kind]`, `[data-look-skip]`, `[data-manual-fallback]`, `p[role=alert]`, device-setup ids).
- The calibration state machine (sampling, thresholds, step order, conflict rules, validation, save, focus hand-offs) is not changed. `src/input/*` and stored data are not changed.
- Exactly one `details` inside `.calibration` (raw values, closed by default); the checklist is a `button[aria-expanded]` disclosure.
- Header close button name `vi.popupClose`; close and Escape both call `onCancel`.
- No `backdrop-filter` over the paused canvas; pulse animation off under `prefers-reduced-motion`.
- No test skipped or deleted; the only planned existing-assertion change is `ui.test.ts` ~1031 (Tab wraps to the close button).
- Commits end with `(#41)` and the `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` trailer.

## Review Focus

1. **Device disconnects mid-calibration** — the dot turns amber, the device pill shows `vi.controllerDisconnected`, the error callout appears, progress returns to 0, checklist rows return to pending. Pinned in Task 3 test `disconnect shows amber pill, error callout and resets progress`.
2. **Very long device id (Long wheel device ×24) at 360px** — pill ellipsises with full id in `title`, no horizontal scroll. Pinned in Task 3 test `device pill keeps the full id in title` and Task 6 browser check.
3. **Look step skipped then calibration restarted (manual)** — skipped tags clear after `resetLook`. Pinned in Task 4 test `restart clears skipped look rows`.
4. **Learner switches input source with Help/menu disclosure open** — the redrawn screen shows the other guide; keyboard users never see the gamepad guide. Pinned in Task 2 test `source switch picks the guide`.
5. **Tab cycling while capture/skip/fallback are hidden** — focus never lands on a hidden button. Pinned in Task 3 test `Tab wrap skips hidden buttons`.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/messages.ts` (modify) | New keys from the spec copy table |
| `src/ui/controller-illustrations.ts` (rewrite) + `controller-illustrations.test.ts` (create) | Gamepad / wheel SVGs, active part, direction, guide labels |
| `src/ui/gamepad-guide.ts` (create) + test | Diagram + chip list of `vi.gamepadControls` |
| `src/ui/controls-guide.ts` (modify) + test | `renderControlsFor(source, kind)` |
| `src/ui/help-popup.ts`, `settings-popup.ts`, `main-menu.ts`, `screens.ts` (modify) | Use `renderControlsFor`; pass `input`; device-setup row classes |
| `src/app.ts` (modify) | `InputSetup.guideKind`; `paused` flag to `mountCalibration` |
| `src/ui/popup-frame.ts` (modify) | `trapFocus` skips `[hidden]` |
| `src/ui/calibration.ts` (modify) | Frame, heading block, progress bar, banner tones, checklist |
| `src/style.css` (modify) | Calibration popup, illustration, guide, device-setup styles |
| `docs/images/ui-batch-04/`, `README.md` | Screenshots |

---

### Task 1: Copy keys and redrawn controller illustrations

**Files:**
- Modify: `src/messages.ts` (add every key in the spec's copy table)
- Rewrite: `src/ui/controller-illustrations.ts`
- Create: `src/ui/controller-illustrations.test.ts`
- Modify: `src/style.css` (`.controller-illustration` rules, ~609–626)

**Interfaces:**
- Produces:
  - `type CalibrationPart = 'steering' | 'throttle' | 'brake' | 'reverse' | 'drive' | 'look' | 'look-stick'`
  - `interface IllustrationOptions { readonly direction?: 'left' | 'right'; readonly labels?: boolean; readonly idle?: boolean }`
  - `createControllerIllustration(kind: 'wheel' | 'gamepad', part: CalibrationPart, options?: IllustrationOptions): SVGSVGElement`
  - `idle: true` → `data-highlighted-part="none"`, no `data-active` anywhere (used after completion and in guide mode).

- [ ] **Step 1: Write failing tests** in `controller-illustrations.test.ts` (`// @vitest-environment jsdom`):
  - `marks only the requested part active` — for each kind × each of the 7 parts: `svg.getAttribute('data-highlighted-part') === part`; every `[data-active="true"]` element has `data-part === part`; at least one exists. For `wheel` + `look-stick`, the active group is `look` (fallback) and `data-highlighted-part` is `'look'`.
  - `keeps role, label and kind` — `role="img"`, `aria-label` === `` `${vi.controllerIllustration} — ${vi.gamepadIllustration} — ${vi.calibrationPartLook}` `` for gamepad+look; `data-controller-kind`.
  - `gamepad has a right stick and four face buttons in one look group` — `[data-part="look-stick"]` exists; `[data-part="look"] circle` length 4.
  - `wheel rotates with direction` — wheel + steering + `{direction:'left'}`: the `[data-part="steering"]` element's `transform` contains `rotate(-36`; `'right'` → `rotate(36`; no direction → no rotate.
  - `stick shows an arrow for direction` — gamepad + steering + `{direction:'left'}` has `[data-direction-cue="left"]`.
  - `filter ids are unique per instance` — two drawings: their `filter` element ids differ, and each `[filter]` attribute references its own id.
  - `guide mode labels` — gamepad `{labels:true, idle:true}`: `[data-guide-label]` texts include `vi.guideSteer`, `vi.illusThrottleTrigger`… exactly the spec's gamepad set (`guideSteer`, `illusThrottleTrigger`, `illusBrakeTrigger`, "R / D", `guideShifter`, `guideHandbrake`, `guideLook`); wheel set is `guideSteer`, `illusThrottlePedal`, `illusBrakePedal`, "R / D", `guideLook` and excludes `guideShifter`/`guideHandbrake`; `data-highlighted-part="none"`; no `[data-active]`.
  - `labels off by default` — no `[data-guide-label]`.

- [ ] **Step 2: Run** `npx vitest run src/ui/controller-illustrations.test.ts` — Expected: FAIL (new parts/options missing).

- [ ] **Step 3: Add the copy keys** to `vi` and **implement** the new drawings, ported from the prototype's `renderDeviceIllustration` (viewBox `0 0 380 215`) with the spec's corrections: gamepad = LT/RT triggers with `illusBrakeTrigger`/`illusThrottleTrigger` text, LB "R"/RB "D", left stick (`steering`), D-pad (decorative), right stick (`look-stick`, new, right of the D-pad below the face buttons), face buttons as one `look` group; wheel = three-spoke wheel `steering` group rotated by direction, brake pedal left / gas pedal right with `illusBrakePedal`/`illusThrottlePedal`, R and D boxes, small hub button cluster as `look`. Colours via classes (`.ci-body`, `.ci-part`, `.ci-label`, `[data-active="true"]`) in CSS, not hex attributes, except SVG filter internals. Filter id = `ci-glow-${counter++}`. Guide labels are `text[data-guide-label]` with a short leader line.

- [ ] **Step 4: CSS** — replace `.controller-illustration` rules: base strokes `var(--obsidian-500)`-family, active stroke `var(--accent-300)`, active fill accent at ~35% alpha, `filter: url(#…)` set by attribute, `.controller-illustration [data-active="true"] { animation: ci-pulse 1.4s ease-in-out infinite }`, disabled in `@media (prefers-reduced-motion: reduce)`.

- [ ] **Step 5: Run** `npx vitest run src/ui/controller-illustrations.test.ts src/ui/ui.test.ts` — Expected: PASS (existing calibration tests still read `data-highlighted-part` for required steps).

- [ ] **Step 6: Commit** — `feat(calibration): game-style controller illustrations with look parts and guide labels (#41)`

---

### Task 2: Gamepad controls guide and source-aware guide placement

**Files:**
- Create: `src/ui/gamepad-guide.ts`, `src/ui/gamepad-guide.test.ts`
- Modify: `src/ui/controls-guide.ts`, `src/ui/controls-guide.test.ts`
- Modify: `src/ui/screens.ts` (`InputSetup` + pass `input` to Help / Settings), `src/ui/help-popup.ts`, `src/ui/settings-popup.ts`, `src/ui/main-menu.ts:189-192`, `src/app.ts:204-217` (`inputSetup()`)
- Modify tests: `help-popup.test.ts`, `settings-popup.test.ts`, `main-menu.test.ts`
- Modify: `src/style.css` (guide figure + chips)

**Interfaces:**
- Consumes: `createControllerIllustration(kind, 'steering', { labels: true, idle: true })` (Task 1).
- Produces:
  - `InputSetup.guideKind?: 'gamepad' | 'wheel'` (optional so existing test fixtures compile)
  - `renderGamepadGuide(kind: 'gamepad' | 'wheel'): HTMLDivElement` — root `div.gamepad-guide` containing `figure` (+ `figcaption` `vi.gamepadGuideCaption`) and `ul.controls-guide-list`.
  - `renderControlsFor(source: InputSource, kind?: 'gamepad' | 'wheel'): HTMLElement` — `keyboard` → `renderControlsGuide(vi.controlsHelp)`; `gamepad` → `renderGamepadGuide(kind ?? 'gamepad')`.
  - `guideKindFor(profileKind: 'gamepad' | 'wheel' | undefined, calibration: ControllerCalibration | undefined): 'gamepad' | 'wheel'` exported from `gamepad-guide.ts` (pure; used by `app.ts`).
  - `renderHelpPopup(body, context, deps)` deps gain `input?: InputSetup`; `renderSettingsPopup` already receives `input` via its deps object — confirm, else add `input?: InputSetup`.

- [ ] **Step 1: Write failing tests**
  - `gamepad-guide.test.ts`:
    - `list text equals gamepadControls` — `guide.querySelector('ul')!.textContent === vi.gamepadControls`.
    - `chips the control tokens` — `kbd.keycap` texts include `D-pad`, `P / R / N / D`, `R / D`, `nút 0`, `Space`, `Q / E`, `F`; the `R / D` inside `P / R / N / D` is not a separate chip (count of `P / R / N / D` chips = occurrences in the copy).
    - `draws the requested kind with labels` — `svg[data-controller-kind="wheel"]` for `'wheel'`; `[data-guide-label]` present; caption text `vi.gamepadGuideCaption`.
    - `guideKindFor` — profile `'wheel'` → wheel; no profile + calibration with `throttle.kind 'axis'` → wheel; `'button'` → gamepad; neither → gamepad; profile wins over calibration.
  - `controls-guide.test.ts`: `source switch picks the guide` — `renderControlsFor('keyboard')` is `ul.controls-guide-list` with text `vi.controlsHelp`; `renderControlsFor('gamepad','wheel')` is `.gamepad-guide` with a wheel svg.
  - `help-popup.test.ts`: with `input.source 'gamepad'` the card heading is `vi.helpGamepadHeading` and contains `.gamepad-guide`; keyboard keeps `vi.helpControlsHeading` and no `.gamepad-guide`.
  - `settings-popup.test.ts`: input tab with gamepad source → `details.controls-guide .gamepad-guide`.
  - `main-menu.test.ts`: gamepad source → the "Xem đầy đủ điều khiển" disclosure contains `.gamepad-guide`; `input.guideKind 'wheel'` → wheel svg.

- [ ] **Step 2: Run** `npx vitest run src/ui/gamepad-guide.test.ts src/ui/controls-guide.test.ts src/ui/help-popup.test.ts src/ui/settings-popup.test.ts src/ui/main-menu.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement.** Gamepad token pattern (exact, longest first so `P / R / N / D` wins over `R / D`):

```ts
const GAMEPAD_TOKENS = /P \/ R \/ N \/ D|R \/ D|Q \/ E|D-pad|nút 0|Space|(?<![\p{L}\p{N}])F(?![\p{L}\p{N}])/gu;
```

  Reuse the line splitting of `renderControlsGuide` (`/(?<=[;.] )/`) — extract a shared `renderTokenList(text, pattern, accent?)` in `controls-guide.ts` and have both guides use it (keyboard behaviour and its tests unchanged). Source for Help/Settings/menu = `input?.source ?? context.settings.inputSource`, kind = `input?.guideKind`. In `app.ts` `inputSetup()`: `guideKind: guideKindFor(matchedProfile?.kind, calibration)`.

- [ ] **Step 4: CSS** — `.gamepad-guide figure` inset card (radial accent glow background like the prototype `.svg-viewport`), svg `max-width: 420px; width: 100%`, caption muted 12.5px; `.gamepad-guide .keycap` allows multi-word chips (`white-space: nowrap`).

- [ ] **Step 5: Run** the Step 2 command plus `npx vitest run src/app.test.ts` — Expected: PASS.

- [ ] **Step 6: Commit** — `feat(guide): gamepad and wheel controls guide in help, settings and menu (#41)`

---

### Task 3: Calibration popup on the shared frame

**Files:**
- Modify: `src/ui/popup-frame.ts:9` (FOCUSABLE), `src/ui/popup-frame.test.ts`
- Modify: `src/ui/calibration.ts`
- Modify: `src/app.ts:237` (pass `paused`)
- Modify: `src/ui/ui.test.ts` (~1031 assertion; new tests in the calibration section)
- Modify: `src/style.css` (replace `.calibration …` rules ~558–640)

**Interfaces:**
- Consumes: `createPopupFrame`, `trapFocus` (Batch 03); `createControllerIllustration(kind, part, { direction, idle })` (Task 1).
- Produces: `mountCalibration(root, selectedIndex, getGamepads, onComplete, onCancel, profile?, options?: { readonly paused?: boolean }): () => void` (re-exported from `screens.ts` unchanged).

- [ ] **Step 1: Write failing tests** (in `ui.test.ts`, calibration section; `popup-frame.test.ts`):
  - `popup-frame.test.ts` `Tab wrap skips hidden buttons` — a hidden last button is never focused; Tab from the last visible control goes to the first.
  - `calibration sits in the popup frame` — `.calibration.game-popup.app-popup`, `role=dialog`, `aria-label` `vi.calibrationTitle`, one `h1` with `vi.calibrationTitle`, `.popup-close` with `aria-label` `vi.popupClose`; clicking it calls `cancel` once; `.popup-context` text `vi.calibrationModeManual` (no profile) / `vi.calibrationModeProfile` (profile) and switches to manual after `[data-manual-fallback]` click.
  - `device pill keeps the full id in title` — `[data-calibration-device]` `title` === pad id; the pill's dot has `data-state="ok"`.
  - `disconnect shows amber pill, error callout and resets progress` — after 2 manual captures set `pad.connected = false`, tick: dot `data-state="warn"`, device text `vi.controllerDisconnected`, `p[role=alert]` not hidden with `vi.controllerDisconnected`, `[data-capture-progress]` contains `0 / 9`, progress bar `style.width === '0%'`.
  - `error callout is hidden while empty` — fresh mount: `p[role=alert]` `hidden === true`, still in DOM.
  - `progress bar follows required steps` — manual after 3 captures: `.calibration-progress-fill` width `${Math.round(3/9*100)}%`; profile path after all 6 → `100%`; look-progress line `[data-look-progress]` absent before look steps, shows `${vi.lookStepsProgress}: 1 / 5` after one manual look step.
  - `banner tone follows the step` — `[data-calibration-step]` `data-tone`: `'prompt'` on a step, `'waiting'` while profile awaits release, `'complete'` on `vi.lookSetupComplete`.
  - `illustration stays visible during look steps` — on `look-left`: `figure[data-controller-illustration]` not hidden, svg `data-highlighted-part="look"`; on `look-stick`: `'look-stick'` (gamepad kind).
  - `steering steps pass a direction` — manual `steering-left` svg has `[data-direction-cue="left"]`; `steering-center` has none.
  - `paused option adds preview-paused` — `mountCalibration(…, undefined, { paused: true })` → screen has `preview-paused`.
  - Update existing `groups device setup…` (~1031): expect Tab from `summary` to focus `element.querySelector('.popup-close')`.

- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts src/ui/popup-frame.test.ts` — Expected: new tests FAIL.

- [ ] **Step 3: Implement.**
  - `popup-frame.ts`: FOCUSABLE → `'button:not(:disabled):not([hidden]), input:not(:disabled):not([hidden]), select:not(:disabled):not([hidden]), summary'`.
  - `calibration.ts`: screen classes `screen calibration` + frame (`createPopupFrame(screen, { context: modeLabel(), onClose: onCancel, signal })`, keep returned `context` span to update its text node in `refresh()`); replace the inline keydown with `trapFocus(screen, onCancel, listeners.signal)`; build into `body`, in order: heading block (`h1`, help `p`, device pill `span.calibration-device` = dot `span[data-state]` + `[data-calibration-device]` text), error callout, progress card (`[data-capture-progress]` + `div.calibration-progress` > `div.calibration-progress-fill` aria-hidden + `[data-look-progress]`), kind row, illustration figure, instruction banner, manual controls, action rows (capture+skip row; fallback; save; cancel), checklist slot (Task 4), raw-values `details`. Same element instances and listeners as today — move, don't recreate. Button classes per spec (fallback `.outline-action` — add atom to `theme.css` if absent, else `.quiet-action` with an accent modifier).
  - `refresh()` additions only: context text, dot state (`pad && !issue ? 'ok' : 'warn'`), `device.title`, `error.hidden = !message`, progress fill width, look progress text/hidden, `instruction.dataset.tone`, illustration part/direction/idle (remove `illustration.hidden = lookStep !== null`). `renderIllustration` key includes direction and idle.
  - Direction: `steering-left` → `'left'`, `steering-right` → `'right'` on both paths.
  - `app.ts`: pass `{ paused: view.preview === 'paused' }` (use the same predicate Settings uses for `.preview-paused`).

- [ ] **Step 4: CSS** — popup shell `min(100%, 780px)` centred (reuse `.app-popup` rules); `.calibration-device` pill (mono, ellipsis, `max-width: 100%`); dot ok emerald / warn amber; progress card inset with 6px track and accent gradient fill; figure inset with radial glow; `[data-calibration-step]` banner with `[data-tone="waiting"]` emerald and `[data-tone="complete"]` accent; fieldset card with accent legend, rows label-left ≥640px; `details` inset accordion; `pre` mono wraps. Remove the obsolete `.calibration` rules they replace.

- [ ] **Step 5: Run** `npm test` and `npm run typecheck` — Expected: PASS.

- [ ] **Step 6: Commit** — `feat(calibration): game-style calibration popup on the shared frame (#41)`

---

### Task 4: "Vị trí đã lưu" checklist

**Files:**
- Modify: `src/ui/calibration.ts`, `src/ui/ui.test.ts`, `src/style.css`

**Interfaces:**
- Consumes: Task 3 layout (checklist slot after the actions, before raw values).
- Produces: DOM `div.calibration-checklist` > `button[aria-expanded][aria-controls][data-checklist-toggle]` + `ol[data-checklist]` (`hidden` when collapsed); rows `li[data-check-step=<step id>][data-check-state=recorded|current|pending|skipped]`.

- [ ] **Step 1: Write failing tests**
  - `checklist is collapsed and lists the path's steps` — manual: toggle text contains `vi.calibrationChecklist`, `aria-expanded="false"`, list hidden; ids = 9 manual ids + `look-left, look-right, look-back, recenter, look-stick`; profile path: 6 profile ids + 4 look ids. `element.querySelectorAll('details').length === 1`.
  - `rows follow progress` — manual after 2 captures: first two `recorded` (tag `vi.checklistRecorded`), third `current` (`vi.checklistCurrent`), rest `pending` (`vi.checklistPending`); row label of `steering-center` is `vi.checkSteeringCenter`.
  - `look rows show binding or skipped` — bind look-left to button 2, skip look-right: look-left tag `` `${vi.checklistRecorded} · ${vi.button} 2` ``, look-right `skipped` with `vi.checklistSkipped`; manual stick recorded → `` `${vi.axis} 2 / 3` `` in its tag.
  - `restart clears skipped look rows` — after skipping a look step, trigger `clearManual` (change steering axis field) → no `skipped` rows.
  - `toggle expands` — click → `aria-expanded="true"`, list not hidden.

- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts` — Expected: new tests FAIL.

- [ ] **Step 3: Implement.** Add `const skippedLook = new Set<string>()`: add the step id in `skipLookStep`, `clear()` in `resetLook`. Step label map from step id → `vi.check*` (profile `throttle`/`brake` → `checkThrottlePressed`/`checkBrakePressed`). `renderChecklist()` called from `refresh()`, rebuilds rows only when a content key (`path|completed|lookIndex|bindings|skipped`) changes; toggle state survives rebuilds.

- [ ] **Step 4: CSS** — inset accordion; rows `display:flex; justify-content:space-between`; current row accent-tinted border; tags mono 11px: recorded emerald, skipped dim, pending muted.

- [ ] **Step 5: Run** `npm test` — Expected: PASS.

- [ ] **Step 6: Commit** — `feat(calibration): saved positions checklist (#41)`

---

### Task 5: Device setup rows

**Files:**
- Modify: `src/ui/screens.ts:143-209` (`inputControls`), `src/style.css` (~378–390, ~1602–1645, ~2117), `src/ui/ui.test.ts` (device setup section ~296–360, ~1532)

**Interfaces:** none new (classes only).

- [ ] **Step 1: Write failing tests** (extend existing device-setup tests):
  - `#profile-match-status` has class `callout` and `callout--info` when no match, `callout--accent` when matched.
  - suggested profile button contains `span.profile-tag[aria-hidden="true"]` with `vi.profileSuggestedTag`; its accessible name (button `textContent` minus the tag) — assert `getAttribute('aria-label') === profile.name` so the name stays the profile name.
  - `vi.controllerNeedsSetup` paragraph has `callout callout--info`; `#look-buttons-notice` has `callout callout--warn` and keeps `role="status"`.
  - `#calibrate-device` has `primary-action`; `#discover-devices`, `#verify-saved-calibration` have `quiet-action`.
  - `vi.deviceHelp` / `vi.savedCalibrationHelp` paragraphs have `helper-note`.
  - Use the callout class names Batch 01–03 already define in `theme.css`; if names differ from `callout--info/--warn/--accent`, use the existing ones in both code and tests.

- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts src/ui/main-menu.test.ts src/ui/settings-popup.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implement** the class changes in `inputControls`; add `aria-label = profile.name` to profile buttons so the tag doesn't change their name (Playwright `getByRole('button', { name: profile.name, exact: true })` lookups stay valid).

- [ ] **Step 4: CSS** — profile chips per prototype `.profile-chip` (selected/suggested gradient border), full-width actions inside `.setup-panel` and `.settings-input`; remove superseded rules.

- [ ] **Step 5: Run** `npm test` — Expected: PASS.

- [ ] **Step 6: Commit** — `feat(menu): game-style device setup rows (#41)`

---

### Task 6: Browser verification, screenshots, README

**Files:**
- Modify (only if an assertion must follow new markup): `tests/browser/phase-7.spec.ts`, `tests/browser/lesson-driver.ts`
- Create: `docs/images/ui-batch-04/*.png`
- Modify: `README.md` (one screenshot, next to the Batch 03 one)

- [ ] **Step 1: Run** `npm run typecheck && npm test && npm run build && npm run assets:check` — Expected: all pass.
- [ ] **Step 2: Run** `npx playwright test tests/browser/phase-7.spec.ts tests/browser/driving.spec.ts tests/browser/lesson-completion.spec.ts tests/browser/shell.spec.ts tests/browser/phase-6.spec.ts` — Expected: all pass. Fix markup (not assertions) unless the spec says the assertion changes.
- [ ] **Step 3: Screenshots** with an injected pad (reuse `installObservationAndPad` / `selectGamepadDevice` from `lesson-driver.ts`) at 1440×900, 1024×768, 390×844, 360×740: profile verification step 1 and release state, manual steering fieldset, pedal fieldset, look step, complete state, checklist open, error callout (disconnect), Help with gamepad guide (gamepad and wheel kinds), device setup panel, calibration over the paused preview (no blur). At 360px assert `document.documentElement.scrollWidth <= 360` on each calibration state. Save the 1440×900 set to `docs/images/ui-batch-04/`.
- [ ] **Step 4: README** — add the calibration screenshot with a one-line caption under the UI redesign section.
- [ ] **Step 5: Commit** — `docs: batch 04 screenshots and README (#41)`
