# Remove small-screen support (issue #110)

## Intent
Park-Core is a 3D driving simulator meant for laptop/desktop screens. Phone and small-tablet layouts are wasted effort: remove them, and tell small-screen users to use a larger device.

## Goals
- Remove all small-screen responsive CSS from `src/style.css`; the desktop layout is the only layout.
- Add a persistent, non-blocking notice (Vietnamese) shown when the viewport is narrower than 1024px.
- `body { min-width: 1024px }` so a narrow window scrolls sideways instead of crushing the HUD.

## Non-goals / anti-goals
- No JS device detection, no blocking overlay, no dismiss button (small laptop windows must stay usable).
- No change to `prefers-reduced-motion` blocks or to desktop-height rules (`min-width: 769px and max-height: 800px` keeps its height condition, loses the width one).
- Not touching `benchmark.html` or the test fixtures' viewport meta tags unless they break.

## Approaches
- **A (chosen):** delete `max-width` blocks, fold `min-width` blocks into base rules, CSS-only banner in `index.html`.
- B: banner rendered from TS via `matchMedia` - more code for what CSS does; rejected.
- C: keep tablet rules, remove only phone rules - contradicts the issue; rejected.

## Design
- `index.html`: add `<div class="screen-notice" role="note">` with Vietnamese text (e.g. "Park-Core được thiết kế cho màn hình lớn như laptop hoặc máy tính để bàn. Vui lòng dùng thiết bị có màn hình rộng từ 1024px để có trải nghiệm tốt nhất."). Hidden by default; `@media (max-width: 1023px)` shows it as a fixed top strip above the app (high z-index, pointer-events none for the strip's surroundings).
- `src/style.css`: remove `max-width` media blocks (768, 640, 639, 480, 390); keep their desktop rules as base; unwrap `min-width` blocks (640, 768, 1024) into base rules. Check each removal for cascade side effects (e.g. HUD `display: contents` rules must not leak).
- `body` gets `min-width: 1024px`.

## Tests
- Drop/adjust phone and narrow-width checks: `phase-7.spec.ts` (390x844), `driving.spec.ts` (640, 800), `shell.spec.ts` / `phase-7.spec.ts` width loops below 1024.
- New browser test: notice visible at 800px wide, hidden at 1024px.
- Run `npm run test:affected` / typecheck; screenshot at 1280x720 and 1024x600 to confirm no desktop regression.

## Left to the builder
Exact notice wording/styling, which tests to adjust once the CSS is gone, README note if it mentions mobile (none found).
