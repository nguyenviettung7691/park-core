# UI/UX Batch 05 — Session prepare: benchmark, lesson briefing, loading and error

Date: 2026-12-06
Parent issue: #8 · Batch issue: (created with this batch)
Builds on: Batch 01 design system (#35/#36), Batch 02 main menu and lesson drawings (#37/#38),
Batch 03 shared popup frame (#39/#40), Batch 04 calibration (#41/#42).
Prototype: `ui-prototypes/05-session-prepare.html` on branch `ui-prototypes` (reference only;
never merged).

## Intent

The screens a learner passes through between the menu and the wheel — lesson briefing, asset
loading, start-up errors — are still the pre-redesign plain panel, and the graphics benchmark
inside Settings › Đồ họa (and its standalone diagnostic page `benchmark.html`) still uses its own
old palette. Bring them onto the shared game-style popup frame and the theme tokens so the trip
from menu to driving feels like one game. The prototype shows the look; the app's lessons, copy,
flow and benchmark rules stay authoritative.

## Goals

- **Lesson briefing** on the shared popup frame: lesson title, the Batch 02 top-down drawing for
  the lesson *and the selected vehicle*, goal text, vehicle chip, readiness note, a "Mục tiêu đầu
  tiên" objective card, primary "Bắt đầu lái" and quiet "Quay lại menu".
- **Loading** as a compact popup: status text, a styled progress bar that is exact when the byte
  total is known and an animated indeterminate runner otherwise, "Quay lại menu".
- **Error** as a compact popup with a rose frame tint and a rose error callout; retry / reload /
  back behaviour unchanged.
- **Benchmark** (stays in Settings › Đồ họa, owner's decision): restyled to the prototype — lead
  text, bullet card, machine-info fieldset with styled inputs and checkbox, outline-accent
  "Tải và chuẩn bị…" / "Khóa con trỏ và bắt đầu đo", quiet secondary actions, styled results — and
  the fixed status bar restyled as a floating game-HUD card. Logic in `page.ts` unchanged.
- **Benchmark palette fix**: `src/benchmark/style.css` stops redefining the theme's `--color-*`
  tokens on `:root` (today it is imported after `theme.css` in `src/main.ts`, so its old
  `--color-bg`, `--color-panel`, `--color-accent`… values override the theme across the whole
  app). The standalone page imports `theme.css` so both look the same.
  The same file's global `html, body { font-family: system-ui … }` also beats theme.css's
  `body { font-family: var(--font-sans) }`. Removing both is intended (owner's decision): the
  whole app switches to Inter and the not-yet-redesigned screens (HUD, pause, recap, preview
  controls) take the theme colours (e.g. accent #9b59b6 → #8b5cf6, panel #211d25 → #13101e).
  Nothing is pinned to the old look; Batch 06 redesigns those screens.

## Non-goals

- No change to the benchmark's measurement, validation, cases, timing, pointer-lock flow,
  settings-lock hand-off, results wording or export; no move out of Settings (option rejected by
  the owner).
- No change to app state (`AppState`, `ShellView`), actions, asset loading or retry logic.
- Recap (success / fail), pause screen, HUD and in-session shortcuts (Batch 06).
- The old `createParkingIllustration` stays for the recap; only the briefing stops using it.

## Anti-goals

- Prototype-only parts in the learner UI: the "Bài 01–05" lesson inspector tabs, the Sedan/CUV
  toolbar toggle, the "Kiểm thử luồng chuyển cảnh" helper buttons, toasts, the split layout with
  a small 3D viewport beside the benchmark form (the real run is full screen at 2560×1440).
- The prototype's lesson drawings: they contradict `src/lessons/scenarios.ts` (stage 2 and 4 are
  straight reverses, not an arc or a D→R correction; stage 4 has one neighbouring car, pillars
  and a wheel stop). Use Batch 02's `createLessonIllustration`, which follows the scenarios.
- English labels in the learner UI ("STAGE 01 · FORWARD BAY", "LOADING // 3D ENGINE",
  "ERR // WEBGL INIT", "BENCHMARK // CẤU HÌNH ĐO"); context badges are Vietnamese.
- Any animation or extra compositing over the benchmark canvas while warming up or measuring
  (it would change what is measured): the floating status card is static in `starting` /
  `running`; the live dot does not pulse there.
- `backdrop-filter` over the live / paused WebGL canvas, and over the benchmark stage
  (the existing `:has(#benchmark-canvas)` rule stays).
- Emoji icons (🚘, ⚠, ◎) — use small inline SVG icons like the other popups.

## Constraints

- TypeScript + plain DOM; copy in `src/messages.ts` (`vi`); tokens and atoms in
  `src/ui/theme.css` (`.game-popup`, popup corners, `.primary-action`, `.quiet-action`,
  `.accent-action`); popup CSS in `src/style.css` (`.app-popup` layout and header,
  `.popup-title`, `.popup-context-dot`, `.popup-callout` + `--danger/--warn/--info/--accent`,
  base `button` / `input` / `h1`). Reuse these in the app. The standalone `benchmark.html`
  imports only `theme.css` (importing `style.css` would make its page unscrollable via
  `html, body { overflow: hidden }`), so the benchmark CSS carries its own rose callout and
  title styles built from theme tokens (e.g. `--danger`).
- The benchmark's Vietnamese strings stay where they are in `page.ts` (the standalone page has no
  `vi` dependency today; moving them is out of scope).
- Hooks tests rely on stay exactly:
  - every screen stays `main` in `#screen-layer` with `data-screen` = `briefing` / `loading` /
    `error`; the briefing shows an `svg[role="img"]` (`phase-7.spec.ts`);
  - the briefing has a heading named exactly `vi.stage{n}` (`lesson-completion.spec.ts:30`) and
    exactly one heading matching `/giai đoạn 1/i` (`phase-6.spec.ts:14/90`) — the eyebrow is a
    `p`, not a heading, and must not contain "Giai đoạn"; the objective `h2` text is
    `vi.briefingStep` only;
  - the vehicle chip shows the full `vi.sedan` / `vi.cuv` text (`lesson-completion.spec.ts:31`);
  - on loading, the first `[role="status"]` in `#screen-layer` is the loading status text
    (`phase-5.spec.ts:64`) — no earlier status element (the frame's context badge has none);
  - buttons keep accessible names `vi.startDriving`, `vi.closePreview`, `vi.retry`, `vi.reload`
    (`lesson-completion`, `phase-7`, `phase-8-assets`, `app.test.ts`);
  - loading keeps one `progress` element (no `value` when the total is unknown; `value` / `max`
    when known — `ui.test.ts` ~395, `app.test.ts` ~879) and a `role="status"` text;
  - error keeps the message in a `p[role="alert"]`;
  - benchmark ids: `#graphics-benchmark-root`, `#graphics-benchmark-toggle`, `#benchmark-status`,
    `#benchmark-cancel`, `#benchmark-start`, `#benchmark-lock`, `#benchmark-export`,
    `#benchmark-edit-settings`, `#benchmark-results`, `#benchmark-stage`, `#benchmark-canvas`,
    `#meta-*`, `#meta-confirm-zoom`, `[data-case-id][data-status]`, `.bm-alert`, `.bm-root`,
    `data-embedded`; hidden / disabled rules in `refreshControls()` unchanged
    (`driving.spec.ts` 419–505, `page.test.ts`).
- No test is skipped or deleted; assertions are updated, not removed. Known updates:
  - `ui.test.ts` ~131: the briefing drawing's label is now `vi.menuArtLabel3` ("Sơ đồ: …"),
    not one containing "minh họa" — assert the Batch 02 label.
  - `ui.test.ts` ~1790–1800: button-text lists now start with the frame's close button (empty
    text, `aria-label` "Đóng") — assert the non-close buttons, or the list with the close first.
  - `ui.test.ts` ~395 clicks the first `button`; that is now the frame close, which also goes to
    the menu — keep the expectation, or click `vi.closePreview` by name.

## Approaches

Decided with the owner:

- **A — new `src/ui/session-prepare.ts` on the shared frame + benchmark restyle (chosen).**
  `screens.ts` delegates `briefing`, `loading` and `error` to
  `renderBriefingPopup` / `renderLoadingPopup` / `renderErrorPopup`, as it does for Help and
  Settings. The benchmark keeps its logic in `page.ts`; only classes / wrapper elements change and
  its CSS is rebuilt on theme tokens.
- **B — CSS-only restyle.** Cannot add the frame header, objective card, indeterminate runner or
  rose frame. Rejected.
- **C — also split benchmark logic from view.** Rewrites ~650 lines of timing-sensitive
  measuring code for a visual change. Rejected (same reason Batch 04 kept calibration whole).
- **Benchmark placement — stay in Settings › Đồ họa (chosen)** over its own popup: keeps the
  measure → change a setting → measure again loop on one screen, no new overlay kind or route.

## Shared frame use

All three screens: `createPopupFrame(screen, { context, onClose: menu, signal })` and
`trapFocus(screen, menu, signal)` — the close button and Escape do what "Quay lại menu" does
(`onAction({ type: 'menu' })`). Initial focus is unchanged by the existing `mountScreen` rule
(first enabled, visible, non-close button): "Bắt đầu lái" on the briefing, "Quay lại menu" on
loading, "Thử lại" / "Tải lại trang" / "Quay lại menu" on error. These screens are shown from the
menu with no preview running behind them, so no `preview-paused` handling is needed.

### Lesson briefing

- Context badge: `vi.briefingContext` ("Chuẩn bị bài học").
- Eyebrow above the title: `vi.briefingEyebrow` with the stage number, e.g. "Bài 3 / 5"
  (builder's call on the exact format, Vietnamese only).
- `h1` = `vi[scenario.titleKey]` (unchanged text).
- Drawing in an inset "diagram box" (radial accent glow, subtle border):
  `createLessonIllustration(stageId, context.selectedVehicleId)` — the same drawing the menu
  spotlight shows, so a CUV learner sees the CUV footprint.
- `p.lead` = `vi.goal{n}` (unchanged).
- Meta row: a vehicle chip (small car icon + `vi.sedan` / `vi.cuv`).
- Readiness note: `vi.briefingNotice` as a muted note, keeps `role="status"`.
- Objective card: accent-bordered card, heading `h2` `vi.briefingStep` ("Mục tiêu đầu tiên")
  with a small target icon, text = the first step's instruction (unchanged source).
- Actions: `vi.startDriving` primary full width, `vi.closePreview` quiet full width.
- Shell width about `min(100%, 680px)`; body scrolls under the fixed header on short screens.

### Loading

- Context badge: `vi.loadingContextLesson` ("Bài học") when `state.mode === 'lesson'`,
  `vi.loadingContextSandbox` ("Lái thử") for `sandbox`.
- `h1` `vi.appTitle` stays (visually the compact brand title of the prototype, or visually
  hidden if the frame wordmark already shows it — builder's call, keep it in the DOM).
- Status `p[role=status][aria-live=polite]`: unchanged texts (`loadingVehicle` /
  `loadingEnvironment` once progress arrives). Before any progress, lesson mode shows the new
  `vi.loadingLesson` ("Đang chuẩn bị môi trường bài học...") instead of the sandbox-worded
  `vi.loadingAssets` ("…lái thử..."); sandbox keeps `vi.loadingAssets`.
- Progress: the native `progress` stays (same attributes and `aria-label`), restyled as the
  prototype's 10px track with accent gradient fill. When it has no `value` it shows the animated
  indeterminate runner (CSS on `progress:indeterminate`); under `prefers-reduced-motion` the
  runner is a static partial fill.
- `vi.closePreview` primary full width (today it is primary; kept).
- Shell width about `min(100%, 600px)`.

### Error

- Screen gets `.error-popup`: rose-tinted outer border and glow; the frame's context dot turns
  rose. Context badge: `vi.errorContext` ("Không thể bắt đầu").
- `h1` `vi.appTitle` as for loading.
- Message: `p[role=alert]` styled as the rose callout with a warning icon (icon `aria-hidden`,
  outside the `p` text so the alert text stays exactly `vi[messageKey]`).
- Buttons exactly as today: retryable → `vi.reload` for `webglContextLost` else `vi.retry`
  (primary); `vi.closePreview` (quiet when retryable, primary when not).
- Shell width about `min(100%, 600px)`.

## Benchmark restyle

Logic, ids, order of elements, texts and `refreshControls()` rules unchanged. Visual / markup only:

- `src/benchmark/style.css`: remove the `:root` token block and the global `html, body` /
  `*` rules from the part the app imports. `--color-error` exists only there and is used by
  `.bm-alert` (including the import-failure fallback in `screens.ts`): replace its uses with the
  theme's `--danger`. Split so the app imports only `.bm-*` component
  styles, and the standalone page additionally gets page-level base styles (body background,
  font, `[hidden]`), either a second small file imported by `src/benchmark/main.ts` or a
  `body:has(#benchmark)` scope (builder's call). `src/benchmark/main.ts` imports
  `../ui/theme.css` first.
- Component styles use theme tokens: intro `h1` in the popup title style; lead paragraph; the
  instruction `ul` as the prototype's accent bullet card; fieldset as an inset card with accent
  legend; labels / hints / inputs in the popup form style (inset background, accent focus ring,
  44px min height kept); the zoom checkbox as the styled accent checkbox row.
- Buttons: `#benchmark-start` and `#benchmark-lock` outline-accent full width (same look as
  `.accent-action`); `#benchmark-edit-settings` and `#benchmark-export` quiet; disabled buttons
  look disabled. Done by adding the existing classes in `page.ts` or by `.bm-root` selectors
  (builder's call).
- `.bm-alert` → rose callout. `.bm-results` → result rows as small cards: complete = accent left
  edge, invalid = rose left edge (existing `data-status` hooks).
- `.bm-bar` (fixed status + "Hủy") → floating HUD card: dark elevated surface, accent border,
  status dot, status text, "Hủy" as a small quiet button. The dot follows a `data-state`
  attribute set only in `refreshControls()`: `setup`, `loading`, `ready`, and one shared value
  `measuring` for both `starting` and `running` (my call, from review: `begin()` moves
  `starting` → `running` without calling `refreshControls()`, and no write is added to that
  timing-sensitive path). Accent while loading / ready, emerald while measuring. No animation and no `backdrop-filter` in `starting` / `running`; the loading / ready
  dot may pulse (off under reduced motion).
- Embedded mode only: the section sits inside Settings › Đồ họa below the toggle; no extra
  brand header (the Settings frame already has one). Standalone page: the panel gets the popup
  shell look (corners, header-like title "Park-Core — Kiểm tra hiệu năng"), centred, max ~48rem.
- `.bm-stage` stays fixed full-screen black behind the bar.

## Vietnamese copy

Reused unchanged: `stage1–5`, `goal1–5`, `menuArtLabel1–5`, `sedan`, `cuv`, `briefingNotice`,
`briefingStep`, `startDriving`, `closePreview`, `appTitle`, `loadingAssets`, `loadingVehicle`,
`loadingEnvironment`, every error `messageKey`, `retry`, `reload`, `popupClose`, all benchmark
strings in `page.ts`.

New keys:

| Key | Text |
|---|---|
| `briefingContext` | Chuẩn bị bài học |
| `briefingEyebrow` | Bài |
| `loadingContextLesson` | Bài học |
| `loadingContextSandbox` | Lái thử |
| `loadingLesson` | Đang chuẩn bị môi trường bài học... |
| `errorContext` | Không thể bắt đầu |

## Verification

- Unit tests (`session-prepare.test.ts`): frame header + context per screen, close and Escape →
  `menu`, briefing uses `createLessonIllustration` for the selected vehicle
  (`data-lesson-stage`, CUV vs sedan), objective card text = first step instruction, loading
  context and lesson copy by mode, determinate vs indeterminate `progress`, error callout keeps
  `role=alert` text, button sets per error kind.
- Benchmark: `page.test.ts` keeps passing; add a check that the bar's `data-state` follows the
  page state and that the app no longer gets benchmark `:root` overrides (e.g. a test reading
  `benchmark/style.css` has no `:root` / `--color-` definitions).
- Existing `ui.test.ts` / `app.test.ts` cases keep passing with the assertion updates listed in
  Constraints.
- `npm test`, typecheck, build, assets:check; browser specs `phase-7`, `driving`,
  `lesson-completion`, `phase-5`, `phase-8-assets`, `shell`.
- Screenshots at 1440×900, 1024×768, 390×844, 360×740: briefing stages 1–5 (sedan) and one
  CUV, loading (lesson, sandbox, determinate), each error kind (retryable, context lost,
  non-retryable), benchmark setup / loading / ready / result in Settings, standalone
  `benchmark.html`, plus before / after shots of the menu, Settings, HUD, pause and recap to
  record the intended font and colour change from the palette fix and catch anything broken
  (contrast, overflow from the wider Inter metrics). Only the README screenshot is committed to `docs/images/ui-batch-05/`.

## Left to the builder

Exact spacing, icon drawings, eyebrow format, whether loading / error show the `h1` visibly,
how the benchmark CSS split is organised, whether benchmark buttons get classes in `page.ts`
or are styled by selector.
