# UI/UX Batch 06 — Session HUD, quick settings, pause and recap

Date: 2026-12-07
Parent issue: #8 · Batch issue: #48
Builds on: Batch 01 design system (#35/#36), Batch 02 lesson drawings (#37/#38), Batch 03 shared
popup frame (#39/#40), Batch 04 calibration (#41/#42), Batch 05 session prepare (#45/#46).
Prototype: `ui-prototypes/06-session-hud.html` on branch `ui-prototypes` (reference only; never
merged).

## Intent

The last batch of the redesign covers what the learner sees *while driving*: the HUD, the pause
screen and the attempt recap. They are still the pre-redesign plain panels (they only picked up
the theme colours and Inter through Batch 05's palette fix). Issue #8 asks for a HUD that feels
like a well-designed game screen, and for shortcuts that change frequently used settings from the
driving session without opening the menu. The prototype shows the look; the app's lessons, copy,
state machine and controls stay authoritative.

## Goals

- **Driving HUD** (free drive and lesson), arranged in four corners like the prototype:
  - **Top left** — free drive: a mode banner (live dot + `vi.previewBadge`, `ESC` keycap +
    "Tạm dừng / trợ giúp"). Lesson: a step card — eyebrow "Thao tác n / N", segmented progress
    bar (done / current / upcoming segments, one per scenario step), the step instruction, the
    acknowledgement hint when it applies, the `ESC` hint — and under it the observation
    checklist as a card with a title, an "x / y" count tag and one chip per required target
    (✓ done, ○ pending).
  - **Top right** — the session actions ("Tạm dừng", "Đặt lại xe", "Quay lại menu") and under them
    the **"Cài đặt nhanh"** strip (see Quick settings).
  - **Bottom left** — front sensor card, then the telemetry card: large speed + "km/h", left /
    right indicator lamps, the gear (P R N D rack with the current gear lit; an in-progress shift
    shows `gearLabel`'s "R…" form), parking-brake pill, brake meter.
  - **Bottom right** — rear sensor card above the real 360° overhead view (when on).
  - **Sensor cards**: headline text as today, the reminder line, and a new ultrasonic-arc drawing
    with **five** zones per side matching the app's sensors (outer-left, left, centre, right,
    outer-right), the warning zone lit in its band colour (green / yellow / red; stop = red).
    Card tint follows the band (clear = neutral, green/yellow = amber family, red/stop = rose).
- **Quick settings** ("Cài đặt nhanh") — four chips with keycaps, and keyboard shortcuts:

  | Chip | Key | Setting | Values |
  |------|-----|---------|--------|
  | Góc nhìn: Trong xe / Bám theo xe | **C** | `cameraMode` | driver ↔ chase |
  | Cam 360° | **O** | `overhead` | on ↔ off |
  | Quỹ đạo | **T** | `trajectory` | on ↔ off |
  | Âm thanh | **N** | `muted` | unmuted ↔ muted |

  A change applies live and is saved exactly like the same change in Settings. Chips show their
  state (`aria-pressed` on the three toggles; the view chip names the current view). The keys
  are added to the keyboard controls help (`vi.controlsHelp` and its keycap pattern) so Help,
  Settings › "See full controls" and the pause screen list them.
- **Pause screen** as a panel docked on the left so the paused scene stays visible:
  - Lesson: eyebrow "Tạm dừng bài học", title = lesson title, "Tiếp tục" (resume), "Cài đặt",
    "Trợ giúp", the input-source selector + controls guide, "Thử lại bài học", "Quay lại menu".
  - Free drive: eyebrow "Tạm dừng phiên lái", title `vi.previewBadge`, vehicle chip, input
    source + guide, "Tiếp tục lái thử", "Cài đặt", "Trợ giúp", "Đặt lại xe", "Quay lại menu".
  - Free-drive contact stop: rose variant — eyebrow "Dừng khẩn cấp", a rose callout with
    `vi.contactStop`, primary "Đặt lại xe", then "Cài đặt", "Trợ giúp", "Quay lại menu";
    still no resume (as today).
  - `#status-message` becomes the bottom-centre status pill while paused (rose for contact),
    carrying `vi.pausedNotice` / `vi.contactStop` as today; the panel does not repeat that text.
- **Recap** (success / fail) on the shared popup frame (compact, centred): title, "Giai đoạn n —
  … · vehicle" subtitle, success drawing (existing `createParkingIllustration`) with an emerald
  check badge, history-save status, outcome line, fail reason badge (rose) + "Lần thử tiếp
  theo" coaching card, the existing `<details>` "Xem chi tiết lượt lái" restyled as an accordion
  with a two-column metrics grid, then the existing actions (success: "Tiếp tục" primary,
  "Thử lại bài học", "Quay lại menu"; fail: "Thử lại bài học" primary, "Quay lại menu").
- **Batch 05 follow-ups**:
  1. The error screen's text is no longer announced twice: `#status-message` does not repeat
     the error that the popup's `p[role=alert]` already carries.
  2. At 360px the HUD's indicator / gear controls no longer sit under "Tạm dừng" (new layout;
     verified by screenshot).
  3. In Settings › Đồ họa the benchmark status card no longer covers the top of the form while
     loading / ready (in-flow or sticky in embedded mode; standalone page unchanged).

## Non-goals

- No change to driving, physics, sensors, lessons, scoring, observation rules, attempt summary
  contents, history, persistence format (`SettingsSaveV1` is unchanged), pointer-lock flow or the
  benchmark's measurement.
- No new settings, no assists gating per lesson, no gamepad-button bindings for quick settings
  (gamepad users use the chips while the pointer is free, or Settings).
- No change to which actions exist on pause / recap beyond the contact-stop primary action order.

## Anti-goals

- Prototype-only parts in the learner UI: the variant switcher toolbar, Sedan/CUV toggle, the
  "+ Ga (W)" / "Phanh (S)" pedal buttons, the sensor-scenario dock, the step-pill switcher on the
  step card, clickable observation chips (they are status, not controls), the mock 360° SVG
  (the app renders a real overhead view), the "Căn giữa (R)" chip (no keyboard look exists), the
  stage-toggle pills on recap, sample metric values and English badges ("360° TOP", "SEDAN").
- Prototype keys that clash with real controls: **F** stays "confirm step", no **R** / **V**.
- Any change that makes quick-settings keys fire while typing in an input, while a popup is open,
  or with Ctrl/Meta/Alt held; or while the canvas does not have focus.
- `backdrop-filter`, blur or animated effects over the live WebGL canvas (HUD panels are
  translucent fills only). Live-dot pulse honours `prefers-reduced-motion`.
- Emoji icons — small inline SVG like the other popups (keycaps are text).
- Wrong copy from the prototype: lesson pause resume is not "Tiếp tục lái thử" (use a lesson
  wording), lesson recap does not invent metrics or "Về hành trình" (use `vi.continue`).

## Constraints

- TypeScript + plain DOM; copy in `src/messages.ts` (`vi`); tokens in `src/ui/theme.css`
  (Batch 01 obsidian / accent / `--ok` `--warn` `--danger` / radii / fonts; the prototype's
  palette maps onto these, no new hex colours except existing `--color-sensor-*`); layout CSS in
  `src/style.css`. Reuse `createPopupFrame`, `trapFocus`, `.primary-action`, `.quiet-action`,
  `.popup-callout--danger`, keycap styling from `token-list.ts` / controls guide.
- **Hooks tests rely on stay** (update assertions, never skip or delete):
  - IDs `#hud`, `#lesson-strip`, `#observation-checklist`, `#proximity-front`, `#proximity-rear`,
    `#telemetry`, `#overhead-frame`, `#status-message` (role=status, aria-live polite),
    `#driving-controls`, `#session-controls`, `#sensor-announcement`; `#hud[data-session]`,
    `#hud[data-overhead]`; `[data-telemetry="speed|gear|parking-brake|indicator|brake"]` (brake
    stays a `meter`).
  - Text: `#telemetry` contains "<n> km/h" as one run (e.g. "3 km/h"), the gear letter, and
    "Phanh tay: Bật/Tắt"; `#proximity-front` contains "Trước:" and "d,dd m";
    `#observation-checklist` text for reduced guidance stays exactly `vi.observationPromptShort`.
  - Lesson strip and checklist stay polite live regions; sensors announce only through
    `#sensor-announcement`. New visuals (arc, progress segments, gear rack, chips) are
    `aria-hidden` or carry state via text / `aria-pressed`, so announcements do not grow.
  - `#driving-controls` stays the only place with clickable gear / parking-brake / indicator
    buttons and stays shown only for the gamepad source (`setDriveControls`). It is restyled to
    sit with the telemetry card.
  - Pause keeps `main.preview-paused` (free drive) / `data-screen="paused"` (lesson), the button
    names `vi.resumePreview`, `vi.settingsTitle`, `vi.help`, `vi.resetPreview`, `vi.retryLesson`,
    `vi.closePreview`, the input controls, resume disabled when input is not ready, Escape
    behaviour as today. Recap keeps `[data-recap-outcome]`, `[data-practice-tip]`, the button
    names, and `data-screen="success|fail"`.
- **Quick settings need a new action.** `update-settings` is ignored while the preview is running
  (`app.ts` ~944, by design for the settings panel's stale copy). Add
  `{ type: 'quick-setting'; setting: 'camera' | 'overhead' | 'trajectory' | 'mute' }` that
  toggles that one field on the *current* `context.settings`, saves through the same persistence
  path, and calls `preview.updateSettings` + `hud.updateSettings`. Allowed while running or
  paused; never touches graphics fields.
- Key listener: on the canvas like `controller.ts` (`keydown`, ignore repeats, editable targets,
  modifiers, and when the canvas is not the active element), `preventDefault` only for C/O/T/N.
  It must not interfere with `movementKeys`, shift arrows, Q/E, Space, F, M.
- Layout must work at 1440×900, 1024×768, 390×844 and 360×740 with no horizontal scroll and no
  overlap between corners; the overhead inset keeps using `--overhead-inset-size`.

## Approaches

Decided with the owner:

- **1 — Rebuild the HUD layout keeping its hooks; pause and recap to a new module (chosen).**
  `hud.ts` keeps the element IDs and live regions and regroups them into corner containers;
  sensor cards get the arc drawing (new `src/ui/hud-illustrations.ts` or similar); a quick-
  settings strip and key listener live beside the HUD. Pause and recap move out of `screens.ts`
  into `src/ui/session-popups.ts`, the way Batch 05 moved briefing / loading / error into
  `session-prepare.ts`.
- **2 — New HUD from scratch with new IDs.** Closer to the prototype markup but breaks hundreds
  of unit and browser assertions and reopens settled accessibility work. Rejected.
- **3 — CSS-only restyle.** Cannot add corner grouping, arc drawing, step card, quick settings or
  the docked pause. Rejected.
- **Quick-settings keys — option A (chosen):** chips + C / O / T / N. Rejected: chips only (not
  usable mid-drive because the pointer is locked); the prototype's F / C / T / V / R (moves the
  learned "confirm step" key, and R has nothing to re-centre on keyboard).
- **Pause placement — left dock (owner agreed)** over the centred popup frame, so the scene stays
  visible.

## Vietnamese copy (new keys)

| Key | Text |
|-----|------|
| `quickSettings` | Cài đặt nhanh |
| `quickView` | Góc nhìn |
| `quickOverhead` | Cam 360° |
| `quickTrajectory` | Quỹ đạo |
| `quickSound` | Âm thanh |
| `pauseHintShort` | Tạm dừng / trợ giúp |
| `pauseLessonEyebrow` | Tạm dừng bài học |
| `pauseDriveEyebrow` | Tạm dừng phiên lái |
| `contactStopEyebrow` | Dừng khẩn cấp |
| `resumeLesson` | Tiếp tục bài học |
| `nextAttemptLabel` | Lần thử tiếp theo |
| `attemptDetails` | Xem chi tiết lượt lái |

`vi.controlsHelp` gains "C: đổi góc nhìn; O: bật/tắt camera 360°; T: bật/tắt quỹ đạo; N: tắt/bật
âm thanh" before "Escape: tạm dừng", and the keycap pattern in `controls-guide.ts` adds C, O, T, N.
Existing keys (`driverCamera`, `chaseCamera`, `previewBadge`, `pausedNotice`, `contactStop`,
`practiceLabel`, …) are reused where they fit; the builder may reuse an existing key instead of a
new one with the same text.

## Verification

- Unit tests: HUD corner structure and that every hook above still exists; sensor arc lights the
  right zone per `SensorId` and band; step card segments per step index; checklist chips + count;
  quick-settings chips reflect settings and dispatch `quick-setting`; key listener fires for
  C/O/T/N only under the stated conditions; `quick-setting` in `app.ts` toggles, saves and
  applies while running; pause variants (lesson / free drive / contact) render the listed
  actions; recap variants keep hooks; error screen leaves `#status-message` empty (or not
  repeating the error); controls help lists the new keys.
- Existing `ui.test.ts`, `app.test.ts`, browser specs keep passing with assertion updates only.
- `npm test`, `npm run typecheck`, `npm run build`, `npm run assets:check`; browser specs
  `driving`, `phase-7`, `lesson-completion`, `phase-5`, `phase-6`, `phase-8-assets`, `shell`.
- Screenshots at 1440×900, 1024×768, 390×844, 360×740: free-drive HUD (overhead on / off),
  lesson HUD with checklist, a sensor warning, gamepad drive controls, each pause variant,
  success and fail recap, Settings › Đồ họa benchmark loading. Only the README screenshot is
  committed, to `docs/images/ui-batch-06/`.

## Calls settled after the builder check

These were open after the first draft; each is the author's call (owner may override):

1. **Where the chips are clickable.** While running, the pointer is always locked (keyboard and
   gamepad), so the HUD strip is a live *status* display with keycaps; the keys are how it is used
   mid-drive. The **pause panel** (lesson and free drive, not contact stop) gets the same
   "Cài đặt nhanh" chip row, clickable, dispatching `quick-setting`. The rest of the HUD stays
   hidden while paused as today (`#hud[data-session='paused']`); no duplicate session actions.
2. **Pause panel is a modal dialog**: `role="dialog"` + `aria-modal="true"` (contact stop:
   `role="alertdialog"`), labelled by its title, focus trapped with `trapFocus`. Escape does
   nothing while paused (as today; Escape cannot re-acquire pointer lock).
3. **Recap close (X) and Escape go to the menu** — same as "Quay lại menu", consistent with the
   Batch 05 popups. Initial focus stays on the primary action.
4. **Phones (≤ 390px)**: `src/views/layout.ts` (overhead size) is not changed; the HUD stacks above
   the overhead inset as today. On narrow screens the builder may hide the sensor reminder line,
   the arc drawing, chip labels (keycap + icon only, accessible name kept) and the mode-banner hint;
   no state text (speed, gear, brake, warnings, step instruction, checklist) is dropped.
5. **Resume labels**: free drive keeps `vi.resumePreview` ("Tiếp tục lái thử"); lesson pause uses
   the new `vi.resumeLesson` ("Tiếp tục bài học"). Lesson-path assertions that click the old
   name are updated (this supersedes the Constraints line listing only `vi.resumePreview`).

## PR review follow-ups

These come from the user's review of PR #49 and override the earlier lines where they differ.

1. **No session buttons on the HUD.** Driving only runs while the pointer is locked: resume asks
   for the lock, and losing it pauses. That makes "Tạm dừng", "Đặt lại xe" and "Quay lại menu"
   impossible to click during a drive, and they were hidden whenever the session was not running.
   Escape pauses, and the pause panel already holds Reset and Menu (lesson pause: Retry and Menu).
   `#session-controls` now holds only the status-only quick-settings strip and is hidden at
   ≤ 768px. The `pause` and `input-action` ScreenActions are gone.
2. **No `#driving-controls`.** The gamepad P/R/N/D, parking-brake and indicator buttons could not
   be clicked for the same reason. The gamepad and keyboard already map those actions, so they are
   removed along with `Hud.setDriveControls`.
3. **Both sensor cards sit above the control panel.** The bottom-left corner stacks
   `#proximity-front`, `#proximity-rear`, `#telemetry`. The bottom-right corner keeps only
   `#overhead-frame` above the 360° inset.
4. **Separate gas and brake bars.** Gas and brake are separate pedals and can be held at the same
   time (gamepad triggers), so one bar cannot show both. `#telemetry` shows two labelled meters:
   `[data-telemetry="throttle"]` (green, from `telemetry.throttle`, 0 when missing) and
   `[data-telemetry="brake"]` (rose). Each meter is named with `vi.throttle` / `vi.brake`, and the
   visible label is drawn from `data-label` so the card holds no text while hidden.

## Left to the builder

Exact spacing, panel corner "reticle" details, arc geometry, chip icons, how the corner
containers are named, whether the gear rack is drawn in `#telemetry` or `#driving-controls`
doubles as it for gamepad, mobile collapse rules (e.g. quick-settings strip wrapping or hiding
labels at ≤ 390px), and file split for the new modules.
