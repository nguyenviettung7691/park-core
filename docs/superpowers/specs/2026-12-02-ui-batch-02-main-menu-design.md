# UI/UX Batch 02 — Main Menu

Date: 2026-12-02
Parent issue: #8 · Batch issue: #37
Builds on: Batch 01 design system (`docs/superpowers/specs/2026-12-01-ui-batch-01-onboarding-design.md`, merged in #36)
Prototype: `ui-prototypes/02-main-menu.html` on branch `ui-prototypes` (reference only; never merged).

## Intent

Make the main menu feel like a game's lesson hub: one spotlighted lesson with a
drawing of exactly what that exercise asks for, a roadmap of all five lessons
with progress, and clear entry points to the vehicle and controls setup, free
drive, history, help and settings. The prototype shows the look; the project's
lesson rules, copy and actions stay authoritative.

## Goals

- Rebuild the menu screen to the prototype's layout, on the Batch 01 tokens and atoms.
- Five new per-lesson illustrations that show the real manoeuvre, sized for sedan or CUV.
- Let learners preview any lesson, including locked ones, without being able to start a locked one.
- Show progress ("Tiến độ: x / 5 hoàn thành") and the current vehicle and input in the header.
- Keep every existing action, guard and persistence notice.

## Non-goals

- No redesign of the Settings, Help or History popups (Batch 03), calibration (Batch 04),
  briefing/loading (Batch 05) or HUD/recap (Batch 06). Briefing and recap keep
  `createParkingIllustration` until their batches.
- No change to unlock rules, lesson steps, start/free-drive guards, or saved data.
- No redesign of the controls guide text ("Xem đầy đủ điều khiển"); Batches 03–04 own it.

## Anti-goals

- A drawing that teaches the wrong manoeuvre (the prototype's 90° sweep for stage 2 and
  3-step correction for stage 4 are wrong for this project).
- A way to start a locked lesson, or a preview that silently changes which lesson Start launches.
- English labels in the learner-facing UI ("FREE ROAM", "TELEMETRY LOG", …).
- Toasts standing in for real actions.

## Constraints

- TypeScript + plain DOM; copy in `src/messages.ts` (`vi`); Batch 01 tokens/atoms in `src/ui/theme.css`.
- Hooks other code and tests rely on stay: `[data-screen="menu"]`, `#start-stage`, `#vehicle`,
  `[data-stage-id="N"]` with `aria-pressed`, `.brand-mark` (production Pages test), `#input-source`
  and the existing input/calibration controls' ids and labels, buttons whose accessible names
  equal `vi.freeDrive`, `vi.openHistory`, `vi.help`, `vi.settingsTitle`, `vi.startStage`.
- Tests that assert locked `[data-stage-id]` buttons are disabled, or that cards emit
  `select-stage`, are updated to the new rule (a locked card is enabled and carries
  `data-locked="true"`; `#start-stage` is disabled while a locked lesson is previewed; cards emit
  `preview-stage`): `tests/browser/phase-5.spec.ts` (≈ lines 52, 63),
  `tests/browser/lesson-completion.spec.ts` (≈ lines 25, 69), `src/ui/ui.test.ts` (≈ lines 89, 255)
  and `src/app.test.ts` (≈ lines 262–325). `tests/production/pages.spec.ts` and
  `phase-6.spec.ts` only assert enabled cards and are left alone. No test is skipped or deleted.
- No `backdrop-filter` over the WebGL canvas (the menu can appear while a preview is closed only,
  so blur on the menu shell is allowed, as on `.game-popup`).

## Approaches

Decided with the owner:

- **Locked lessons:** previewable (owner's choice) rather than disabled as today.
- **Preview state — B, separate preview value (chosen):** add `previewStageId: StageId | null` to
  the app context. Clicking any card sets it; clicking an unlocked card also sets
  `selectedStageId` as today. The spotlight shows `previewStageId ?? selectedStageId`.
  - *A, let `selectedStageId` hold locked stages:* least code, but `selectedStageId` would stop
    meaning "startable" and other paths (default lesson to open, continue-after-success) assume it
    does; also `refreshPersistence` resets locked selections to 1 on every save. Rejected.
  - *C, menu-local state:* lost on every redraw (input or vehicle change). Rejected.
- **Structure (builder's call, approved with the design):** move the menu out of
  `src/ui/screens.ts` into `src/ui/main-menu.ts`; new `src/ui/lesson-illustrations.ts` for the
  five drawings. The menu is the only consumer of the new drawings in this batch.

## Behaviour and state rules

- `ScreenContext` gains `previewStageId: StageId | null`, initially `null`.
- New action `{ type: 'preview-stage'; stageId: StageId }`: sets `previewStageId` and, if the stage
  is unlocked, also `selectedStageId` (same as `select-stage` today). Ignored outside the menu.
  The existing `select-stage` action stays for compatibility; cards emit `preview-stage`.
- `previewStageId` resets to `null` on start, free drive, continue and retry, and whenever it
  equals `selectedStageId`. It survives Help, Settings and History round-trips (builder's call:
  a learner returning to the menu expects the lesson they were looking at). `refreshPersistence`
  never touches it.
- Spotlight stage = `previewStageId ?? selectedStageId`.
- `#start-stage` launches the **spotlight** stage when it is unlocked; it is disabled when the
  spotlight stage is locked or when the input is not ready (existing guard). The app's `start`
  guard stays.
- Locked spotlight shows the hint `vi.menuLockedHint` next to the disabled Start.
- Lái tự do disabled when the input is not ready (as today).
- `select-vehicle` now also redraws the screen (today it only saves), so the header badge,
  vehicle tag and drawing update (builder's call, from the review).
- Focus on mount: if the redraw was caused by a menu control (vehicle select, input source,
  device controls), focus returns to the element with the same `id` after the redraw; otherwise
  the card for the spotlight stage, else the first enabled button (builder's call, from the
  review). The app records the active element's `id` before `drawScreen()` and the menu restores
  it on mount.

## Layout and components

Shell: `main[data-screen="menu"].screen.panel.menu-shell` — a `.game-popup`-style frame (hairline,
corner ticks) at `width: min(100%, 1100px)`.

1. **Header** (`.menu-header`)
   - Left: `img.brand-mark` (`/park-core-mark.svg`, decorative), `h1` "Park-Core" (`vi.appTitle`),
     chip `vi.menuChip` ("MENU CHÍNH"), tagline `vi.menuTitle`.
   - Right: two mono badges — `vi.menuVehicleBadge` ("XE") + current vehicle name, and
     `vi.menuInputBadge` ("ĐIỀU KHIỂN") + `vi.keyboard` / `vi.gamepad`.
2. **Lesson spotlight** (`section.lesson-spotlight`, `aria-label` `vi.menuSpotlightLabel`)
   - Left stage (`.illustration-stage`, reused from Batch 01): tag `GIAI ĐOẠN 0N // <short tag>`,
     vehicle tag (`vi.menuVehicleTagSedan` / `…Cuv`), the lesson drawing, caption pill.
   - Right: eyebrow `vi.yourNextLesson` + status pill (`vi.menuStatusReady` "Sẵn sàng" /
     `vi.completedStage` / `vi.menuStatusLocked` "Đã khóa"), `h2` `vi.stageN`, `p` `vi.goalN`,
     `#start-stage.primary-action` with play icon, locked hint when locked.
3. **Roadmap** (`section`, heading `vi.curriculum` with accent bar, summary
   `vi.menuProgress` → "Tiến độ: {done} / 5 hoàn thành", counting `progress.completedStages`).
   - `.stage-list[role=group][aria-label=vi.stageListLabel]` of five `button[data-stage-id]`
     cards, `aria-pressed` = is spotlight, `data-locked` on locked cards, 4 columns ≥1024px,
     2 ≥640px, 1 below.
   - Card: chip `GIAI ĐOẠN 0N`, `ĐANG CHỌN` (`vi.menuSelectedTag`) on the spotlight card, title
     `vi.stageN`, footer: `✓ vi.completedStage` / `● vi.menuUnlocked` ("Đã mở khóa") /
     `🔒 vi.lockedStage` (lock as inline SVG, not emoji).
4. **Vehicle and controls** (`section.setup-panel`, heading `vi.setupLabel` with icon, mono
   subtitle `vi.menuSetupSubtitle` "CẤU HÌNH PHƯƠNG TIỆN & THIẾT BỊ")
   - `#vehicle` select, then the existing `inputControls` output unchanged in content
     (input source, device, profile buttons, scan, calibrate, saved-calibration verify,
     status messages), restyled as label/control rows and chip buttons.
   - `details` "Xem đầy đủ điều khiển" with `vi.controlsHelp` (text unchanged).
5. **Navigation** (`nav.menu-nav`, `aria-label` `vi.menuNavLabel`): four `button.menu-nav-btn`
   rows — icon tile + label + chevron icon — `vi.freeDrive`, `vi.openHistory`, `vi.help`,
   `vi.settingsTitle`; 2 columns ≥640px. Button `textContent` equals the label exactly
   (icons are SVG with no text).
6. **Footer notes**: `vi.sandboxLabel`, `vi.menuNotice` as accent-bar notes; persistence notices
   (existing `persistenceNotices`) above the setup panel, styled as Batch 01 callouts.

Responsive: spotlight two columns ≥1024px, stacked below with the drawing capped at 260px tall.
No horizontal scroll at 360px.

## Lesson illustrations (`src/ui/lesson-illustrations.ts`)

`createLessonIllustration(stageId: StageId, vehicleId: VehicleId): SVGSVGElement` —
`role="img"`, `aria-label` = `vi.menuArtLabelN` (one sentence describing the manoeuvre),
ids prefixed `ls-`. Player car width/length differ for sedan vs CUV (prototype values
46×100 / 52×106). Ported from the prototype's `getLessonSVG`, corrected to the scenarios in
`src/lessons/scenarios.ts`:

| Stage | Draw | Correction vs prototype |
|---|---|---|
| 1 | Garage, target bay between two parked cars, player behind it, straight forward arrow (D) | none |
| 2 | Garage, target bay between two parked cars, player in aisle **facing away**, straight reverse arrow (R), rear sensor arcs | replace 90° sweep with straight reverse |
| 3 | Road, curb **right**, parked cars front and rear, target zone, S-curve reverse (R), front/rear gap markers, right indicator | none (check curb side) |
| 4 | Garage, narrow bay with **one** neighbouring car on the left, pillars, wheel stop at the end, straight reverse (R), amber clearance zone | remove 3-step correction and second car; add pillars and wheel stop |
| 5 | Road, curb right, parked cars slightly **further** apart than stage 3 but a **shorter target zone** (6.5 m vs 7 m), **offset start** marker, S-curve reverse + small forward centring nudge | prototype implies a tighter car gap; follow the scenario |

Animated paths use `.anim-dash` / `.anim-bay`; no drop-shadow filter on the animated SVG (Batch 01
review note).

## Vietnamese copy

Reused unchanged: `appTitle`, `menuTitle`, `yourNextLesson`, `curriculum`, `setupLabel`,
`stage1..5`, `goal1..5`, `stageListLabel`, `completedStage`, `lockedStage`, `startStage`,
`freeDrive`, `openHistory`, `help`, `settingsTitle`, `vehicleLabel`, `sedan`, `cuv`, `keyboard`,
`gamepad`, `fullControls`, `controlsHelp`, `sandboxLabel`, `menuNotice`, and all input/calibration
strings used by `inputControls`.

New keys:

| Key | Text |
|---|---|
| `menuChip` | MENU CHÍNH |
| `menuVehicleBadge` | XE |
| `menuInputBadge` | ĐIỀU KHIỂN |
| `menuSpotlightLabel` | Chi tiết bài tập đang chọn |
| `menuStatusReady` | Sẵn sàng |
| `menuStatusLocked` | Đã khóa |
| `menuLockedHint` | Hoàn thành giai đoạn trước để mở khóa bài này. |
| `menuProgress` | Tiến độ: {done} / 5 hoàn thành (function or template) |
| `menuSelectedTag` | ĐANG CHỌN |
| `menuUnlocked` | Đã mở khóa |
| `menuStagePrefix` | GIAI ĐOẠN |
| `menuSetupSubtitle` | CẤU HÌNH PHƯƠNG TIỆN & THIẾT BỊ |
| `menuNavLabel` | Điều hướng chức năng |
| `menuVehicleTagSedan` | SEDAN · 4 CHỖ |
| `menuVehicleTagCuv` | CUV · GẦM CAO |
| `menuStageTag1..5` | TIẾN VÀO Ô · LÙI VÀO Ô · ĐỖ SONG SONG · LÙI Ô HẸP · SONG SONG THÍCH ỨNG |
| `menuStageCaption1` | Tiến thẳng (D) vào ô giữa hai xe · Dừng, về P, kéo phanh tay |
| `menuStageCaption2` | Quan sát rồi lùi thẳng (R) vào ô |
| `menuStageCaption3` | Bật xi-nhan phải · Lùi song song sát lề phải |
| `menuStageCaption4` | Ô hẹp cạnh xe và trụ · Lùi thẳng (R) tới chặn bánh |
| `menuStageCaption5` | Xuất phát lệch · Căn giữa khoảng trống sát lề |
| `menuArtLabel1..5` | one-sentence descriptions of each drawing (builder writes, grounded in the caption) |

## Verification

- Unit tests for the menu module (structure, preview rules, start/free-drive guards, focus,
  progress count, button labels) and the illustrations (role/label, sedan vs CUV size, stage 2/4
  straight reverse with no sweep path, stage 4 wheel stop).
- App tests for `preview-stage` and `previewStageId` lifecycle.
- `npm test`, typecheck, build, assets:check; browser specs `phase-5`, `phase-6`, `phase-7`,
  `shell`, `lesson-completion` (with the locked-card assertions updated as above).
- Screenshots of the menu at 1440×900, 1024×768, 390×844, 360×740 with stage 1 selected and a
  locked stage previewed, plus gamepad input selected.

## Left to the builder

- Exact SVG coordinates and the five `menuArtLabel` sentences.
- How to share `inputControls` / `persistenceNotices` between `screens.ts` and `main-menu.ts`
  (extract to a helper module, or pass in).
- Icon artwork for the four nav rows and the lock glyph.
