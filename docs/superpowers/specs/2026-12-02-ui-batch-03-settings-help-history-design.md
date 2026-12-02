# UI/UX Batch 03 — Settings, Help and History popups

Date: 2026-12-02
Parent issue: #8 · Batch issue: #39
Builds on: Batch 01 design system (`2026-12-01-ui-batch-01-onboarding-design.md`, #35/#36) and
Batch 02 main menu (`2026-12-02-ui-batch-02-main-menu-design.md`, #37/#38).
Prototype: `ui-prototypes/03-settings.html` on branch `ui-prototypes` (reference only; never merged).

## Intent

The three secondary popups — Settings (Góc nhìn / Âm thanh / Điều khiển), Help, and History
(list and run detail) — still look like the pre-redesign plain panel. Bring them into the same
game-style popup frame the onboarding and main menu use, so every screen a learner opens from
the menu or the pause screen feels like one product. The prototype shows the look; the project's
settings ranges, copy, actions and saved data stay authoritative.

## Goals

- One shared popup frame (`src/ui/popup-frame.ts`) — corners, hairline, P-emblem header,
  context badge, close button, Escape and focus trap — used by all three popups and reusable by
  Batches 04–06.
- Settings: real tabs, grouped cards with icon headings, switch-style toggles, sliders with a
  live value readout and filled track, select rows; the controls tab gains the
  "Xem đầy đủ điều khiển" disclosure.
- Help: the controls guide shown with keycaps, the two notices as callouts, actions as a stack.
- History: run cards with time, lesson, vehicle and a pass/fail badge; detail with a headline
  banner, a metric grid and ✓/✗ observation chips; reset confirmation as an inline warning card.
- Keep every existing action, guard, persistence notice, id and accessible name.

## Non-goals

- No redesign of the onboarding popup or main menu (they keep their own frame code; moving them
  onto `popup-frame.ts` is later clean-up), the pause screen and recap (Batch 06), calibration and
  the gamepad controls guide (Batch 04), or the benchmark panel inside Settings (Batch 05 — it is
  only placed inside the new graphics card, unchanged).
- No new settings, no change to setting ranges, defaults, saved data, or the history store.
- No in-session settings shortcuts (issue #8's shortcut item belongs with the HUD, Batch 06).

## Anti-goals

- A slider whose range or meaning differs from the app's (the prototype's −20…+20° "Góc nhìn dọc"
  pitch is wrong: the app's control is the driver field of view, 50–80°).
- English labels in the learner UI ("SIMULATOR", "TELEMETRY LOG").
- A toast standing in for a real action ("Đã lưu thiết lập." — settings already save on change,
  and save failures already show as persistence notices) or demo-only actions
  ("Khôi phục 4 lượt lái mẫu").
- A second stacked dialog for reset confirmation (owner chose the inline card).
- `backdrop-filter` over the live or paused WebGL canvas.

## Constraints

- TypeScript + plain DOM; copy in `src/messages.ts` (`vi`); tokens and atoms in `src/ui/theme.css`
  (`.game-popup`, `.popup-*`, `.primary-action`, `.quiet-action`, `.ghost-action`,
  `.accent-action`, `.keycap`, `.eyebrow`, `.eyebrow--chip`); popup CSS in `src/style.css`.
- Hooks other code and tests rely on stay exactly:
  - `main[data-screen="settings" | "help" | "history-list" | "history-detail" | "history-loading"]`,
    overlays keep `role="dialog"`, `aria-modal="true"` and their `aria-label` (`vi.help` /
    `vi.settingsTitle`).
  - All control ids in `view-settings.ts` and `inputControls` (`#camera-mode`, `#overhead-view`,
    `#trajectory-view`, `#driver-fov`, `#recenter-view`, `#reset-mirrors`, `#seat-fore-aft`,
    `#seat-height`, `#reset-seat`, `#seat-adjust-hint`, `#graphics-controls`, `#graphics-preset`,
    `#resolution-scale`, `#frame-rate-cap`, `#anti-aliasing`, `#mirror-quality`,
    `#overhead-quality`, `#graphics-benchmark-toggle`, `#graphics-benchmark-root`, `#view-controls`,
    `#volume`, `#mute-audio`, `#driving-volume`, `#rumble-enabled`, `#rumble-intensity`,
    `#rumble-note`, `#input-source`, `#input-device`, `#discover-devices`, `#calibrate-device`,
    `#verify-saved-calibration`, `#profile-match-status`, `#look-buttons-notice`), each still a
    native `input`/`select`/`button` labelled by a `label[for]` with the same text.
  - Settings checkboxes stay `input[type=checkbox]` (styled as switches; `role="switch"` added),
    sliders stay `input[type=range]` with the same min/max/step and the same `change`-to-save
    behaviour.
  - Buttons whose accessible names equal `vi.tutorialBack`, `vi.closePreview`, `vi.backToHistory`,
    `vi.historyReset`, `vi.confirmHistoryReset`, `vi.cancelHistoryReset`, `vi.replayTutorial`,
    `vi.tutorialRecordReset`, `vi.tutorialRecordConfirm`, `vi.cancel`, `vi.showMoreHistory`,
    `vi.viewTab`, `vi.audioTab`, `vi.inputTab`; `[data-attempt-id]`, `[data-outcome]`,
    `[data-reset-record]`, `[data-confirm-reset]`, `[data-controller-profile]`;
    history rows keep `aria-label` = `recordLabel(record)`.
  - The header close button's accessible name must not equal any of those (Playwright
    `exact: true` lookups would find two buttons). It uses the new `vi.popupClose` ("Đóng").
  - Recap screens (`success` / `fail`) keep their current look and DOM (`details dl`,
    `data-recap-outcome`, `data-practice-tip`); they share the summary data code with History.
- Settings opened from the pause screen (`returnTo.kind === 'paused'`, or onboarding from paused)
  keeps graphics controls disabled, as today.
- No test is skipped or deleted. Assertions updated, not removed:
  - `tests/ui-journey.ts:19` (`openSettings`) clicks a tab by role `button` → role `tab`.
  - `tests/browser/phase-6.spec.ts:135-136` (card text ends `/— Đạt$/`) and
    `tests/browser/lesson-completion.spec.ts:81` (card contains `— Đạt`) → assert the card's
    `data-outcome` and its outcome badge text instead, because the card now ends with
    "Chi tiết".
  - The two `vi.metricDetails` clicks (`phase-6.spec.ts:138`, `lesson-completion.spec.ts:83`)
    stay valid: the History detail disclosure stays **closed** by default (builder's call, see
    History detail).

## Approaches

Decided with the owner:

- **Reset confirmation — inline warning card (chosen).** "Đặt lại lịch sử" is replaced, in
  place, by an amber card with an eyebrow, a question, a one-line consequence and the existing
  "Xác nhận xóa lịch sử" / "Hủy" buttons; focus moves to the confirm button. One dialog, one
  focus trap, same actions as today.
  - *Separate stacked dialog (prototype):* closer to the prototype, but needs a second focus trap
    and layered Escape handling. Rejected.
- **Structure — new popup modules (chosen).**
  - `src/ui/popup-frame.ts`: `createPopupFrame(screen, options)` builds corners, hairline, header
    (emblem, wordmark `vi.appTitle`, context badge, close button) and returns the body element;
    `trapFocus(screen, onEscape, signal)` holds the Escape + Tab-wrap logic now inline in
    `screens.ts`.
  - `src/ui/settings-popup.ts`, `src/ui/help-popup.ts`, `src/ui/history-popup.ts`: one renderer
    each; `screens.ts` delegates to them as it does to `renderMainMenu`.
  - `src/ui/attempt-summary.ts`: the summary data code moved out of `screens.ts`
    (`summaryRows`, `observationRows`, `failureText`, `recordLabel`, `historyStatusText` and
    their lookup tables; `PRACTICE_MESSAGES` stays with the recap), plus a structured `observationChecks(summary)` for the chips. Recap and
    History both import it.
  - `view-settings.ts` keeps its controls, ids and save logic; only its markup helpers change
    (group cards, switch markup, value readouts).
  - *Restyle in place in `screens.ts`:* smallest diff, but `screens.ts` keeps growing and each
    batch would hand-copy the frame. Rejected.

## Behaviour and state rules

- **Frame.** All three popups use `screen.classList.add('game-popup', 'app-popup')` and the shared
  frame. Header: emblem + `vi.appTitle` on the left; on the right the context badge (dot + mono
  text) and the close button (`aria-label` `vi.popupClose`, X icon). Close does exactly what the
  popup's bottom back button does: `close-overlay` for Settings/Help, `menu` for History.
- **Context badge text:** Settings → `${vi.settingsTitle} · ${tab label}`; Help → `vi.help`;
  History list and loading → `vi.openHistory`; History detail → `vi.historyDetailContext`.
- **Title.** Each popup has an `h1` with the section title (`vi.settingsTitle`, `vi.help`,
  `vi.openHistory`); the wordmark in the header is not a heading (a `span`), so each popup has
  one `h1`.
- **Roles (builder's call, from review).** Settings and Help stay `role="dialog"` +
  `aria-modal="true"` + `aria-label`, with the focus trap, as today. History screens are **not**
  dialogs: they stay ordinary `main` screens (no role change, no focus trap, so the
  `[role='dialog']` scrim rule, `getByRole('dialog')` lookups and the app's inert handling are
  untouched); they get `aria-labelledby` pointing at the `h1`. `createPopupFrame` builds only the
  visuals; `trapFocus` is called by the Settings/Help path in `screens.ts`.
- **Body scrolls, frame doesn't.** Header and hairline stay fixed; the body scrolls inside
  `max-height: calc(100dvh - 2 * var(--space-2))`, as the onboarding popup does.
- **Initial focus (new rule, extends today's).** Today only a pending persistence-record reset
  focuses its confirm button (`screens.ts:592-598`); otherwise the first enabled button gets
  focus (for Settings that is the first tab). New: the confirm button of any pending reset
  (persistence record, history via `state.resetRequested`, onboarding via
  `context.onboardingResetRequested`), else the **active** settings tab, else the first enabled
  button excluding `.popup-close`. Focus restore on close is unchanged (`restoreOverlayFocus`
  by label).
- **Escape** on Settings/Help: if a reset card is pending (onboarding reset in Help, persistence
  record reset in Settings), Escape cancels the card (`cancel-onboarding-reset` /
  `cancel-reset`); otherwise it closes (`close-overlay`), as today. Tab wraps inside the popup.
  History keeps today's Escape behaviour (no new handling; `phase-6.spec.ts:146-148` relies on
  it).
- **Settings tabs.** A `div[role=tablist]` (`aria-label` `vi.settingsTabsLabel`) of three
  `button[role=tab]` with `aria-selected`, `aria-controls` pointing at the panel
  (`div[role=tabpanel]`, `aria-labelledby` the tab). Clicking dispatches `open-settings` as
  today (the app redraws). Left/Right arrow keys move between tabs and dispatch
  `open-settings` (builder's call: standard tab keyboard pattern). `aria-pressed` is dropped.
- **Settings groups (Góc nhìn tab).** Card 1 "Góc nhìn & ghế lái" (`vi.settingsGroupView`):
  camera select, overhead switch, trajectory switch, FOV slider (50–80°, readout `NN°`),
  recenter + reset-mirrors as quiet buttons side by side, seat sliders (readout `±N cm`), reset
  seat, seat hint. Card 2 "Đồ họa & hiệu năng" (`vi.settingsGroupGraphics`): the existing
  `#graphics-controls` group — preset, resolution scale, frame-rate cap, anti-aliasing switch,
  mirror quality, overhead quality, benchmark toggle and root (benchmark content unchanged).
- **Âm thanh tab.** One card: master volume slider (readout `NN%` from 0–1), mute switch, driving
  sounds slider, rumble switch, rumble intensity slider, rumble note. When muted, the two volume
  sliders are **not** disabled (today they stay usable) — they get a dimmed style only
  (builder's call: keep today's behaviour, just signal it). Rumble intensity stays disabled when
  rumble is off, as today.
- **Slider readout** updates on `input` (live) while saving stays on `change`. The filled track
  is a CSS custom property `--fill` (0–100%) set on `input` and mount.
- **Điều khiển tab.** One card: `inputControls` output unchanged in content (same as the menu's
  setup panel since Batch 02), then a `details.controls-guide` with summary `vi.fullControls` and
  the keycap rendering of `vi.controlsHelp`. Batch 04 will swap this guide for gamepad users.
- **Persistence notices** (`persistenceNotices`) stay at the end of the Settings body, styled as
  Batch 01 callouts (as in the menu).
- **Help.** Body: a "Phím điều khiển" card (`vi.helpControlsHeading`) with the keycap guide;
  callout (info) `vi.sensorGuidance`; callout (warn) `vi.menuNotice`; onboarding status notice
  when not persistent (as today); actions: `vi.replayTutorial` (accent), `vi.tutorialRecordReset`
  (quiet) → when requested, the inline warning card with `vi.onboardingResetTitle`,
  `vi.onboardingResetBody`, buttons `vi.tutorialRecordConfirm` / `vi.cancel`; bottom
  `vi.tutorialBack`.
- **Keycap rendering** (`renderControlsGuide(text)` in `src/ui/controls-guide.ts`, used by Help,
  the Settings guide and the main menu's "Xem đầy đủ điều khiển" disclosure, which today renders
  a plain `p` at `main-menu.ts:189-191`): splits `vi.controlsHelp` and wraps key tokens (`W`,
  `S`, `A`, `D`, `→`, `↓`, `←`, `Space`, `Q`, `E`, `F`, `M`, `Escape`) in `kbd.keycap`; the gear
  sequence `P→D` gets `kbd.keycap.keycap--accent`; a standalone `P` (gear name, "ở số P") stays
  plain text — there is no P key. All other text stays as text nodes, so the element's
  `textContent` equals `vi.controlsHelp` exactly. The text is split into lines at `; ` and at
  `. ` between clauses (each line a `li` in a `ul`, separators kept in the text). Unknown tokens
  stay plain text — no crash if the copy changes. The pause screen's plain `controlsHelp`
  paragraph is left for Batch 06.
- **History list.** `h1` + status line (`historyStatusText`, role status/alert as today), then
  the `ol.history-list` of cards. Each card button keeps `aria-label`, `data-attempt-id`,
  `data-outcome`; visible: `time` (mono), outcome badge (`vi.outcomeSuccess` green /
  `vi.outcomeFail` rose, dot, `data-outcome-badge`), lesson `strong` (`vi.stageN`), vehicle line (`vi[vehicleId]`), and
  a right-side "Chi tiết" (`vi.historyRowDetail`) with chevron. Empty state: a dashed card
  with `vi.historyEmpty`. Footer row: count (`vi.historyCount: x / n`, role status), hint
  `vi.historyPickHint` when there are records, "Xem thêm" (paging by 20, unchanged), then
  actions `vi.historyReset` (quiet, danger tint; disabled when there are no records — new,
  harmless: the action is already a no-op then — builder confirms) and `vi.closePreview`.
- **History detail.** Status line, then a banner card (border green when passed, accent when
  not): `recordLabel(record)` as `h2`, and the outcome line (`vi.recapSuccess` or
  `failureText`). Then `details.run-details` (closed by default, as today — two browser specs
  click it open) with summary `vi.metricDetails`: a metric
  grid (`dl`, two columns ≥640px) of the `summaryRows` label/value pairs except observation
  rows; the near-miss value is amber when non-zero. Then "Quan sát" (`vi.historyObservation`)
  `h3` and, per observation record, its moment label and a row of chips (✓ green / ✗ rose,
  target label). Actions: `vi.backToHistory`, `vi.historyReset`, `vi.closePreview`.
- **History reset card** replaces the reset button in place (both list and detail): eyebrow
  `vi.confirmEyebrow`, `h2` `vi.historyResetTitle`, `p` `vi.historyResetBody`, buttons
  `vi.confirmHistoryReset` (danger) and `vi.cancelHistoryReset` (quiet). `role="alertdialog"` is
  **not** used (it is inside the dialog); the card is a `section` with `aria-labelledby` its
  title, and focus moves to the confirm button on mount.
- **History loading** uses the frame with `vi.historyLoading` (role status) and
  `vi.closePreview`.
- **Over the paused preview** (`.preview-paused` on the screen element): required override —
  the base `.game-popup` (`theme.css:280-292`) blurs; `.app-popup.preview-paused` sets
  `backdrop-filter: none` and an opaque background (`var(--obsidian-800)`).

## Layout

Shell width `min(100%, 780px)` for all three (prototype `max-w-[780px]`), centred in the screen
layer — including over the paused preview, where the popup overrides the existing
`#screen-layer .preview-paused` top-pinning (`style.css:494-497`) with `align-self: center;
margin: auto`. Body padding `clamp(16px, 3vw, 28px)`, sections spaced `var(--space-3)`.

```
┌─ ◤ ───────────────────────────────────────────── ◥ ┐
│ (P) PARK-CORE                ● Cài đặt · Góc nhìn  ✕ │
├─────────────────────────────────────────────────────┤
│ Cài đặt                                              │
│ [ Góc nhìn ][ Âm thanh ][ Điều khiển ]               │
│ ┌ ▍Góc nhìn & ghế lái ───────────────────────────┐  │
│ │ Góc nhìn            [ Trong xe          ▾ ]    │  │
│ │ Camera từ trên cao                    (  ●)    │  │
│ │ Góc nhìn dọc                           65°     │  │
│ │ ━━━━━━━━━━━━━━━●───────────────────────        │  │
│ │ [Đưa camera về giữa] [Đặt lại gương]           │  │
│ └────────────────────────────────────────────────┘  │
│ ┌ ▍Đồ họa & hiệu năng ───────────────────────────┐  │
│ └────────────────────────────────────────────────┘  │
│ [ Quay lại ]                                         │
└ ◣ ────────────────────────────────────────────── ◢ ┘
```

- Rows: label left, control right (`display:flex; justify-content:space-between`) for selects and
  switches; sliders are label + readout on one line, track full width below.
- Switch: 44×24 track, accent fill when checked, knob 18px; the native checkbox is visually
  hidden but focusable, with `:focus-visible` ring on the track.
- Range: 6px track with `linear-gradient(var(--accent-600) var(--fill), var(--obsidian-600) var(--fill))`,
  18px thumb with glow.
- Tabs: pill group; selected tab `.accent-action`-style gradient with glow.
- History cards: full-width rows; at <640px the "Chi tiết" column wraps below.
- No horizontal scroll at 360px; buttons ≥ `--control-min` tall.

## Vietnamese copy

Reused unchanged: everything listed in Constraints, plus `settingsTitle`, `help`, `openHistory`,
`viewSettings`, `graphicsSettings`, `cameraMode`, `driverCamera`, `chaseCamera`, `overheadView`,
`trajectoryView`, `driverFov`, `recenterView`, `resetMirrors`, `seatForeAft`, `seatHeight`,
`resetSeat`, `seatAdjustBlocked`, graphics labels, `masterVolume`, `muteAll`,
`drivingSoundsVolume`, `controllerRumble`, `rumbleIntensity`, `rumbleNote`, `fullControls`,
`controlsHelp`, `sensorGuidance`, `menuNotice`, history labels and statuses, `metricDetails`,
`historyObservation`, `recapSuccess`, `outcomeSuccess`, `outcomeFail`.

New keys:

| Key | Text |
|---|---|
| `popupClose` | Đóng |
| `settingsTabsLabel` | Nhóm cài đặt |
| `settingsGroupView` | Góc nhìn & ghế lái |
| `settingsGroupGraphics` | Đồ họa & hiệu năng |
| `settingsGroupAudio` | Âm thanh & rung |
| `settingsGroupInput` | Nguồn điều khiển & thiết bị |
| `helpControlsHeading` | Phím điều khiển |
| `historyDetailContext` | Chi tiết lượt lái |
| `historyRowDetail` | Chi tiết |
| `historyPickHint` | Chọn một lượt để xem thông số chi tiết. |
| `confirmEyebrow` | XÁC NHẬN THAO TÁC |
| `historyResetTitle` | Đặt lại toàn bộ lịch sử lượt lái? |
| `historyResetBody` | Mọi lượt lái đã lưu trên thiết bị này sẽ bị xóa và không thể khôi phục. |
| `onboardingResetTitle` | Đặt lại hướng dẫn làm quen? |
| `onboardingResetBody` | Hướng dẫn làm quen sẽ được xem như chưa hoàn thành và tự mở lại ở lần vào tiếp theo. |

(The builder checks `onboardingResetBody` against what `onboarding.reset()` actually does and
adjusts the sentence if the tutorial does not reopen automatically.)

## Verification

- Unit tests: `popup-frame` (header parts, close label, Escape, Tab wrap, close skipped for
  initial focus), `settings-popup` (tabs roles/selection/arrow keys, groups, switches keep
  checkbox semantics, active tab focused, Escape cancels a pending record reset, readouts update on `input` and save only on `change`, graphics disabled
  from pause, controls guide present on the input tab), `controls-guide` (keycaps, P→D accent,
  standalone P plain, `textContent` equals `vi.controlsHelp`), `help-popup` (reset card flow,
  Escape cancels it), `history-popup` (card content and badge, empty
  state, paging, detail grid and chips, reset card replaces the button and focuses confirm,
  reset disabled with no records), `attempt-summary` (moved rows unchanged, `observationChecks`).
- Existing `ui.test.ts` / `app.test.ts` cases keep passing; tab clicks move to role `tab`.
- `npm test`, typecheck, build, assets:check; browser specs `phase-6`, `phase-7`, `shell`,
  `lesson-completion`, `driving` (settings/seat parts), `phase-8-assets`.
- Screenshots at 1440×900, 1024×768, 390×844, 360×740: each settings tab from the menu, the view
  tab from pause (graphics disabled, no blur), Help with the reset card, History list (records
  and empty), History detail, history reset card. README gets one new screenshot.

## Left to the builder

Icon choice per group heading; exact spacing; whether the history list "Xem thêm" sits inside
the footer row or under the list; how the keycap tokenizer is written, as long as the
`textContent` rule holds.
