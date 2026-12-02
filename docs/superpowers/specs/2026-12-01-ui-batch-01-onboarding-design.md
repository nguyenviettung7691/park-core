# UI/UX Batch 01 — Onboarding and Baseline Design System

Date: 2026-12-01
Parent issue: #8 (UI/UX redesign) · Batch issue: #35
Prototype: `ui-prototypes/01-onboarding.html` on branch `ui-prototypes`
(reference only; never merged into `main`).

## Intent

Issue #8 asks for the whole UI to feel like a well-designed game screen, built
in six batches of owner-designed HTML prototypes. Batch 01 is the baseline: it
sets the shared design system that Batches 02–06 reuse, and applies it fully to
the first-time-learner onboarding popup.

The prototype demonstrates look and interaction, not product rules. Where it
conflicts with the project (key bindings, lesson rules, copy), the project wins.

## Goals

- Port the prototype's visual language into the app as an **app-wide** baseline:
  palette, surfaces, typography, primary/secondary/ghost buttons, keycaps, focus
  ring, popup frame, and motion.
- Rebuild the onboarding popup to the prototype's layout: a header bar, a
  two-column body (illustration stage + step content), and a clickable 3-segment
  stepper footer.
- Replace the onboarding illustrations with the prototype's SVGs (goal bay,
  keyboard map, wheel/gamepad map, pause-and-pacing), corrected to real controls.
- Adopt the prototype's "P" emblem as the new logo and favicon.
- Keep every existing onboarding behaviour, action, persistence notice, and
  test hook.

## Non-goals

- No layout redesign of Main Menu, Settings, Help, History, Calibration, Session
  Prepare, or HUD. Those are Batches 02–06. They only pick up the new tokens and
  shared atoms.
- No in-session quick-settings bar (Batch 06), even though the prototype's
  background previews one.
- No new lesson rules, no timer, no version badge.
- No Tailwind, no frontend framework, no runtime CDN requests.

## Anti-goals

- Showing controls or features that do not exist (Q/E "Camera", F "Góc nhìn",
  "Hỗ trợ đỗ", lesson timer). Teaching a wrong key is worse than the old UI.
- Hiding the session-only / unreadable onboarding-record warning.
- Breaking existing screens' contrast or legibility while re-skinning them.
- Motion that ignores `prefers-reduced-motion`.

## Constraints

- TypeScript + Vite, DOM built imperatively (no framework). Onboarding stays in
  `src/ui/onboarding.ts` with signature `mountOnboarding(root, overlay, context,
  input, onAction) => unmount`.
- All learner-facing copy lives in `src/messages.ts` (`vi`).
- Static GitHub Pages deploy; assets come from `public/`.
- Existing hooks used by tests must keep working: `[data-screen="onboarding"]`,
  `[data-onboarding-step]`, `[data-action="…"]`, `.primary-action` as the step's
  primary button, button accessible names equal to `vi.tutorialNext`,
  `vi.tutorialBack`, etc. (decorative arrows are `aria-hidden`).
- The HUD sensor colours (`--color-sensor-*`) stay unchanged.

## Approaches

Decided with the owner in conversation:

- **Accent:** the prototype's violet (`#8B5CF6` / `#A855F7`) replaces the current
  amethyst `#9b59b6`. Chosen over keeping `#9b59b6` with a derived scale, because
  the prototype is the reviewed visual source and is still clearly purple.
- **Reach — A, app-wide baseline (chosen):** new tokens in `src/ui/theme.css`;
  the existing token names (`--color-accent`, `--color-panel`, …) are re-pointed
  at the new values, and shared atoms (`.primary-action`, `.quiet-action`,
  `.panel`, `kbd`, focus ring, fonts) are restyled everywhere. Only onboarding
  gets the full new layout.
  - *B, onboarding-scoped `--pc-*` system:* zero risk elsewhere, but two visual
    systems until Batch 06 and every later batch re-migrates. Rejected.
  - *C, global colours, scoped components:* consistent colour but mixed button
    shapes. Rejected.
- **Logo:** adopt the prototype's "P" emblem as the logo and favicon now
  (replacing the car-in-bay mark), rather than recolouring the old mark.

## Design system (baseline)

### Fonts

Self-hosted `.woff2` in `public/fonts/`, Latin + Vietnamese subsets, declared via
`@font-face` with `font-display: swap`:

| Token | Family | Weights | Use |
|---|---|---|---|
| `--font-sans` | Inter | 400, 500, 600, 700 | body, controls |
| `--font-display` | Plus Jakarta Sans | 700, 800 | headlines, primary buttons, wordmark |
| `--font-mono` | JetBrains Mono | 500, 600, 700 | eyebrows, step labels, keycaps, telemetry tags |

Each falls back to the system stack (`system-ui, sans-serif` / `ui-monospace,
monospace`). Source: the OFL-licensed `@fontsource` packages; files are copied,
not added as dependencies. Font licence text goes beside the files.

### Palette (`:root`, `src/ui/theme.css`)

```css
/* surfaces */
--obsidian-950: #07050c;  --obsidian-900: #0b0912;  --obsidian-850: #100d1a;
--obsidian-800: #13101e;  --obsidian-700: #1b162b;  --obsidian-600: #251e3b;
/* accent */
--accent-300: #d8b4fe;  --accent-400: #c084fc;  --accent-500: #a855f7;
--accent-600: #8b5cf6;  --accent-700: #7c3aed;  --accent-800: #6d28d9;
/* text */
--text-strong: #ffffff;  --text: #f4f2f8;  --text-muted: #a1a1aa;  --text-faint: #71717a;
/* lines */
--line: rgb(255 255 255 / 0.08);  --line-strong: rgb(255 255 255 / 0.12);
--line-accent: rgb(168 85 247 / 0.4);
/* semantic */
--ok: #34d399;  --warn: #fbbf24;  --warn-key: #f59e0b;  --danger: #fb7185;  --info: #38bdf8;
/* shape & depth */
--radius-sm: 8px;  --radius: 12px;  --radius-lg: 16px;
--shadow-popup: 0 28px 90px -15px rgb(0 0 0 / 0.85), 0 0 50px -12px rgb(139 92 246 / 0.22);
--glow-accent: 0 0 16px rgb(139 92 246 / 0.3);
--ease-out: cubic-bezier(0.22, 1, 0.36, 1);
```

Legacy names are re-pointed, not removed, so untouched screens follow:

| Legacy token | New value |
|---|---|
| `--color-bg` | `--obsidian-950` |
| `--color-panel` | `--obsidian-800` |
| `--color-text` | `--text` |
| `--color-text-secondary` | `#d4d4d8` (keeps body-copy contrast) |
| `--color-accent` | `--accent-600` |
| `--color-accent-light` | `--accent-300` |
| `--color-border` | `--line-strong` resolved to an opaque `#2c2440` where an opaque border is needed |
| `--radius` | 12px |

`#app` background becomes the prototype's ambient glow (two violet radial
gradients over a vertical obsidian gradient).

### Shared atoms (app-wide)

- **`.primary-action`** — the prototype's `btn-game-primary`: violet gradient,
  inner highlight, outer glow, hover lift + light sweep, press-down. Display font,
  bold. Minimum height `--control-min` (44px).
- **`.quiet-action`** — secondary: translucent white fill, `--line-strong`
  border, text brightens on hover.
- **`.ghost-action`** (new) — text-only, muted, used for "Bỏ qua hướng dẫn".
- **`.accent-action`** (new) — violet-tinted outline with icon, used for
  "Thiết lập điều khiển".
- **`kbd` / `.keycap`** — mono, bold, small rounded key with a border; variants
  `.keycap--accent`, `.keycap--warn` (brake S).
- **`.eyebrow`** — mono, uppercase, letter-spaced, accent-300; the step chip
  variant `.eyebrow--chip` has the tinted pill background.
- **Focus** — `:focus-visible` ring `2px solid --accent-400`, 2px offset, on
  every interactive element.
- **`.panel`** — obsidian-800 at 90%, `--line-strong` border, `--radius-lg`,
  `--shadow-popup`. `backdrop-filter: blur()` only on menu-layer popups
  (`.game-popup`), never on anything over the live WebGL canvas
  (`.preview-shell`, HUD), to avoid a per-frame GPU cost (builder's call, from
  the review). The benchmark page is not restyled.

### Popup frame (`.game-popup`, reusable by later batches)

- 2px top hairline gradient (transparent → accent-500 → transparent).
- Four corner ticks (accent-400; bottom pair at 60% opacity).
- Header bar: emblem + `PARK-CORE` wordmark (display, extra-bold, tracked) on
  the left; context label (mono, accent-300) and a square close button on the
  right.
- Body and footer separated by `--line`.

### Motion

- `stage-enter` (0.32s, `--ease-out`): fade + 8px rise on step content.
- `bay-pulse` (2.8s) on the goal bay; `dash-flow` (1.4s) on dashed paths.
- Button sweep on hover.
- All of the above disabled under `@media (prefers-reduced-motion: reduce)`.

## Logo and favicon

`public/park-core-mark.svg` is replaced by the prototype's emblem: a rounded
square tile with a violet gradient fill and an accent-400 border, holding the
"P" glyph (outlined stroke + 35%-opacity inner bowl). It must read at 16×16
(favicon) and 48px (menu), so the tile is solid rather than translucent on the
favicon. Same file is used by the menu, the popup header, and `index.html`
(path unchanged, so no reference changes). The old file is overwritten; git
history keeps it.

## Onboarding popup

### Structure

```
section.game-popup.onboarding[role=dialog][aria-modal][aria-labelledby]
  (data-screen="onboarding", data-onboarding-step="0|1|2")
├─ header.popup-header
│   ├─ emblem img (decorative) + "PARK-CORE" wordmark
│   └─ context label "Làm quen trước khi lái" + close button (✕)
├─ div.onboarding-body (2 columns ≥ 1024px, stacked below)
│   ├─ div.illustration-stage
│   │   ├─ stage tag row: left label (with square bullet) · right tag
│   │   ├─ figure > step SVG (role=img, aria-label)
│   │   └─ caption pill
│   └─ div.step-content
│       ├─ step chip "0N / 03 · LABEL" (+ device switch on step 2)
│       ├─ h2 headline (#onboarding-headline)
│       ├─ step body (lead / cards / callouts)
│       ├─ storage notice (only when not persistent)
│       └─ footer.action-row
└─ footer.stepper (role=tablist) — three tabs
```

Backdrop (builder's call, from the review): when `overlay.origin === 'menu'`,
the popup draws the perspective floor grid (`.sim-floor`, CSS gradient lines,
3D-rotated, radially masked) and faint parking-bay outlines behind itself.
When opened from a paused session (`origin === 'paused'`, via *Xem lại hướng
dẫn* in Settings), it draws only a translucent obsidian scrim so the learner's
paused 3D scene stays visible. No fake HUD elements in either case.

### Steps

**Step 0 — Mục tiêu**
- Stage tag: `SƠ ĐỒ MỤC TIÊU Ô ĐỖ` · `MINH HỌA`.
- SVG: the prototype's perspective bay with ghost neighbours, glowing target
  bay, centred car, and three callout badges (see copy). `aria-label` =
  `vi.goalDiagram`.
- Caption pill: `3 điều kiện hoàn thành bài đỗ xe`.
- Headline `vi.tutorialGoal`, rendered as two lines ("Chậm một chút." /
  gradient "Tự tin hơn."). Lead `vi.tutorialGoalCopy` with "P" shown as a keycap.
- Three cards: BƯỚC 1/2/3.
- Actions: primary `Tiếp theo →`; ghost `Bỏ qua hướng dẫn`.

**Step 1 — Điều khiển**
- Device switch (segmented, `role=group`, `aria-label="Chọn thiết bị điều
  khiển"`): `Bàn phím` / `Tay lái / gamepad` (`vi.keyboard` / `vi.gamepad`), with
  inline icons. The pressed side has `aria-pressed="true"`. Clicking the other
  side emits `select-input` (see State rules).
- Keyboard mode
  - Stage tag `SƠ ĐỒ PHÍM BÀN PHÍM` · `BÀN PHÍM`.
  - SVG: WASD cluster (W ga, A trái, S phanh highlighted amber, D phải, callout
    "S = Phanh (không phải lùi)" / "Giữ S khi gạt cần số"); arrow keys → gated
    P-R-N-D track, sequence badge `P → D: → ↓ ↓ ↓ ← · Lùi: R`; function-key strip
    **corrected** to `SPACE Phanh tay` · `Q / E Xi-nhan` · `F Xác nhận` ·
    `M Gương`.
  - Caption pill: `Mẹo: luôn giữ phanh S trước khi gạt số`.
  - Cards: `vi.keyboardPedals` (W/S keycaps), `vi.keyboardSteer` (A/D keycaps),
    `vi.keyboardGear` (arrow keycap group), `vi.keyboardExtra` (small, muted).
- Gamepad mode
  - Stage tag `SƠ ĐỒ TAY LÁI & BÀN ĐẠP` · `TAY LÁI / GAMEPAD`.
  - SVG: wheel with D-pad and R / D / 0 buttons, pedal pair, on-screen P/R/N/D
    bar; keyboard strip **corrected** to `[SPACE] Phanh tay` · `[Q / E] Xi-nhan`
    · `[F] Xác nhận` · `[↑↓←→] Số`.
  - Caption pill: `Có thể dùng nút P / R / N / D trên màn hình`.
  - Card: `vi.gamepadControls` (full text, unchanged).
  - Status banner: green `Tay lái đã được hiệu chỉnh và sẵn sàng.` when
    `input?.ready`, otherwise amber `vi.controllerNeedsSetup` (with pulsing dot).
    No prototype "toggle state" link.
- Actions: quiet `← Quay lại`; primary `Tiếp theo →`; accent
  `⚙ Thiết lập điều khiển` (`open-settings`, tab `input`); ghost `Bỏ qua hướng dẫn`.

**Step 2 — Sẵn sàng**
- Stage tag `NHỊP ĐỘ & TẠM DỪNG` · `SẴN SÀNG`.
- SVG: simulator viewport frame with lane lines and a glowing "Bắt đầu lái"
  badge; caption inside: `Bài học chỉ bắt đầu khi bạn chọn Bắt đầu lái.`
  (replaces the prototype's timer text and "CHỜ LỆNH 00:00" pill, which is
  removed). ESC keycap → mini pause card titled `TẠM DỪNG` with rows
  `Tạm dừng để quan sát`, `Xem trợ giúp`, `Thay đổi cài đặt`.
- Caption pill: `Nhấn ESC khi đang lái để tạm dừng`.
- Headline `vi.tutorialReady`; lead `vi.tutorialReadyCopy` with "Escape" as a
  keycap.
- Notice callout (left accent bar, info icon): title `THỬ NGHIỆM`, body
  `vi.menuNotice` (unchanged text).
- Actions: quiet `← Quay lại`; primary `vi.finishTutorial` ("Chọn bài học") with
  arrow icon → `dismiss-tutorial`; ghost `Bỏ qua hướng dẫn`.

### Stepper footer

Three tabs `01 · Mục tiêu`, `02 · Điều khiển`, `03 · Sẵn sàng`, each a progress
bar + mono label + status. States:

| State | Bar | Label | Status |
|---|---|---|---|
| before current | 100%, accent-500 at 75% | zinc-200 | `✓ XONG` (ok green) |
| current | 100%, gradient accent-600→400 | white bold | `ĐANG XEM` (accent-400); `aria-selected="true"` |
| after current | 0% | muted | empty |

Clicking a tab emits `tutorial-go` with that step. Status words are hidden below
640px.

### State rules

- **Step navigation:** `tutorial-next`, `tutorial-back` (existing) and new
  `{ type: 'tutorial-go'; step: 0 | 1 | 2 }`, handled in `app.ts` beside the
  existing two (ignored unless the overlay is onboarding). `ArrowLeft` /
  `ArrowRight` on the popup move one step (bounded); ignored when focus is in a
  form control. The listener is removed on unmount.
- **Dismiss:** close ✕, `Bỏ qua hướng dẫn`, and step-2 primary all emit
  `dismiss-tutorial` (persists dismissal, as today). `Escape` does nothing new.
- **Device switch:** emits `{ type: 'select-input', source, gamepadIndex }`
  where `gamepadIndex` is `input?.index ?? input?.devices[0]?.index ?? null` for
  gamepad and `null` for keyboard. The app redraws; the popup stays on step 1
  with focus on the newly pressed switch button. Which mode is shown follows
  `context.settings.inputSource`.
- **Input setup:** `open-settings` tab `input`; returns to the same step (existing
  `returnTo` behaviour).
- **Storage notice:** unchanged logic — shown under the step body when
  `context.onboarding.status !== 'persistent'`; `role="alert"` for
  `reset-required`, `role="status"` for `session-only`. Styled as an amber
  callout (alert) or muted callout (status).
- **Focus:** on mount, the primary button; after a device switch, the pressed
  switch button.
- **Responsive:** two columns ≥ 1024px; stacked below, illustration capped at
  ~240px height; popup scrolls internally when taller than the viewport. No
  horizontal scroll at 360px.

## Vietnamese copy dictionary

Existing keys reused unchanged: `appTitle`, `tutorialLabel`, `tutorialGoal`,
`tutorialGoalCopy`, `tutorialControls`, `tutorialReady`, `tutorialReadyCopy`,
`tutorialStepGoal`, `tutorialStepControls`, `tutorialStepReady`, `tutorialNext`,
`tutorialBack`, `skipTutorial`, `finishTutorial`, `inputSetup`, `keyboard`,
`gamepad`, `keyboardPedals`, `keyboardSteer`, `keyboardGear`, `keyboardExtra`,
`gamepadControls`, `controllerNeedsSetup`, `menuNotice`, `goalDiagram`,
`tutorialRecord`, `sessionOnlyRecord`, `unreadableRecord`.

New keys:

| Key | Text |
|---|---|
| `tutorialClose` | Đóng hướng dẫn |
| `tutorialStepsLabel` | Các bước hướng dẫn |
| `tutorialStepDone` | ✓ XONG |
| `tutorialStepCurrent` | ĐANG XEM |
| `tutorialDeviceLabel` | Chọn thiết bị điều khiển |
| `tutorialGoalStage` | SƠ ĐỒ MỤC TIÊU Ô ĐỖ |
| `tutorialGoalTag` | MINH HỌA |
| `tutorialGoalCaption` | 3 điều kiện hoàn thành bài đỗ xe |
| `tutorialGoalInside` | Toàn bộ xe trong ô |
| `tutorialGoalInsideHint` | TRONG VẠCH Ô ĐỖ |
| `tutorialGoalStopP` | Dừng hẳn, về P |
| `tutorialGoalStopPHint` | XE ĐỨNG YÊN |
| `tutorialGoalBrake` | Kéo phanh tay |
| `tutorialGoalBrakeHint` | HOÀN THÀNH BÀI |
| `tutorialGoalStep` | BƯỚC |
| `tutorialKeyboardStage` | SƠ ĐỒ PHÍM BÀN PHÍM |
| `tutorialGamepadStage` | SƠ ĐỒ TAY LÁI & BÀN ĐẠP |
| `tutorialKeyboardCaption` | Mẹo: luôn giữ phanh S trước khi gạt số |
| `tutorialGamepadCaption` | Có thể dùng nút P / R / N / D trên màn hình |
| `tutorialControllerReady` | Tay lái đã được hiệu chỉnh và sẵn sàng. |
| `tutorialReadyStage` | NHỊP ĐỘ & TẠM DỪNG |
| `tutorialReadyTag` | SẴN SÀNG |
| `tutorialReadyCaption` | Nhấn ESC khi đang lái để tạm dừng |
| `tutorialReadyStarts` | Bài học chỉ bắt đầu khi bạn chọn Bắt đầu lái. |
| `tutorialPauseTitle` | TẠM DỪNG |
| `tutorialPauseObserve` | Tạm dừng để quan sát |
| `tutorialPauseHelp` | Xem trợ giúp |
| `tutorialPauseSettings` | Thay đổi cài đặt |
| `tutorialNoticeTitle` | THỬ NGHIỆM |

Step cards (step 0) use `BƯỚC 1–3` with titles `tutorialGoalInside`,
`tutorialGoalStopP`, `tutorialGoalBrake`. SVG key labels (Ga, Phanh, Trái, Phải,
Xi-nhan, Xác nhận, Gương, Phanh tay, Số, Tạm dừng, Bắt đầu lái, Phím mũi tên,
"S = Phanh (không phải lùi)", "Giữ S khi gạt cần số", "D-pad: Gạt số",
"Nút 0: Phanh tay", "CỤM BÀN ĐẠP", "THANH SỐ MÀN HÌNH", "PHÍM CHỨC NĂNG NHANH")
come from a small label map in the illustration module, so they stay
Vietnamese and testable.

## Files

- `src/ui/theme.css` (new): fonts, tokens, legacy re-pointing, shared atoms,
  popup frame, motion. Imported before `style.css`.
- `src/style.css`: remove the old onboarding/intro rules superseded by the new
  ones; keep everything else.
- `src/ui/onboarding.ts`: rebuilt.
- `src/ui/onboarding-illustrations.ts` (new): four SVG factories.
- `src/messages.ts`: new keys.
- `src/runtime-types.ts`, `src/app.ts`: `tutorial-go` action.
- `public/park-core-mark.svg`: new emblem. `public/fonts/*` + licence.
- Tests: `src/ui/onboarding.test.ts`, `src/app.test.ts` updates.
- README: replace the Phase 7 onboarding screenshot with a new one.

## Verification

- `npm run typecheck`, `npm test`, `npm run build`, browser specs touching
  onboarding (`phase-7.spec.ts`, `lesson-completion.spec.ts`).
- Screenshots of every screen (menu, settings tabs, help, history, calibration,
  briefing, results, paused, HUD) before and after, to catch re-skin
  regressions; onboarding at 1440×900, 1024×768 and 390×844.
- Owner decision: no review stop. The whole batch is built in one go on one
  branch; the builder checks the before/after screenshots and fixes any
  regressions, and the owner reviews everything in the draft PR (#36), with the
  screenshots attached there.
- Software tests do not establish training readiness (AGENTS.md).

## Left to the builder

- Exact SVG coordinate tweaks needed after re-labelling keys.
- Which `@fontsource` subset files to copy, and the exact unicode-ranges.
- Fine-tuning legacy-token mappings where a screen loses contrast.
- The wordmark size and the emblem's favicon simplification.
