# Improve HUD (issue #89)

## Intent
Make the driving HUD calmer and less obstructive: fewer permanent text blocks, no layout shift,
no duplicated controls. Players keep the same information at a glance.

## Goals
1. One compact top-down car silhouette replaces the two Sensors panels (front/rear text blocks).
   Front and rear arcs are coloured by the worst band at that end; one numeric readout shows the
   nearest distance of the two ends ("2.5m+" when nothing is detected, e.g. "0.6m").
2. Quick settings gain a sensors on/off hotkey and a full-screen hotkey; the panel's unused
   whitespace is removed.
3. Telemetry shows icons instead of the "Phanh tay", "Chân ga", "Phanh chân" labels. The
   situational weather hint moves out of the panel to the top of the bottom-left stack.
4. Pause Menu: controls guide gets a show/hide toggle; headlight and wiper buttons and the
   quick-settings chips are removed.

## Non-goals / anti-goals
- No change to sensor band thresholds (green <=2.5 m, yellow <=1.2, red <=0.6, stop <=0.3).
  Silhouette maps stop to red. The issue's 1.5/0.8 figures are not adopted.
- Full screen is not a saved setting. No new lesson or scoring behaviour.
- Not a way to lose safety information: the disclaimer stays reachable in Help.

## Approaches
- A. Saved `sensors` setting (chosen by user): optional field, default on, fifth quick-settings
  chip; off hides the silhouette AND stops proximity tones. Consistent with camera/overhead/
  trajectory; survives reload.
- B. Session-only flag: no schema change but resets each run and is inconsistent. Rejected.

## Design
- **Setting.** `SettingsSaveV1.sensors?: boolean` (absent = on); persistence validation accepts
  absent/boolean, drops anything else. `QuickSetting` gains `'sensors'`; `toggleQuickSetting`
  flips it. Chip shows pressed state. Hotkey **R** (my call; F/M/L/K/Q/E/W/S/A/D/C/O/T/N/Space
  are taken), added to `controlsHelp` text and the key pattern in `controls-guide.ts`.
- **Audio.** The preview's tone path (`sensors/audio.ts` update via `preview.updateSettings`)
  skips tones when sensors are off; driving sounds are unaffected. Existing mute is independent.
- **Silhouette.** `hud-illustrations.ts` gains a single SVG (car outline + front and rear arcs,
  reusing the five-zone arc and band colours). `hud.ts` renders one `#proximity` node with the
  SVG and a readout; hidden when sensors are off or no snapshot. Aria-live announcements keep
  working (front/rear announcement text unchanged). `sensorReminder` text and the per-panel
  guidance are removed from the HUD; Help keeps `sensorGuidance` (verify it covers "may miss
  obstacles"; extend if not).
- **Full screen.** Hotkey **V** (my call; F11 remains the browser's own) toggles
  `document.requestFullscreen()` / `exitFullscreen()` from the canvas key handler; chip shows
  active state via `fullscreenchange`. Fails silently if the API is unavailable/denied.
- **Quick settings strip.** Add the two chips; tighten padding/gaps in `.quick-settings` /
  `#session-controls` CSS.
- **Telemetry icons.** Inline SVG icons (parking-brake "P"-in-circle, gas pedal, brake pedal)
  with accessible names preserved (`aria-label`/`title`); the parking-brake on/off state stays
  visible via icon state, not text.
- **Hint placement.** The weather hint becomes its own element, first child of the bottom-left
  corner stack (above the silhouette), hidden when empty. Corner is bottom-anchored, so showing
  it does not move the panels below. Mobile/narrow grid layout updated accordingly.
- **Pause Menu.** `renderPausePanel`: remove `lamps()` and `chips()`; wrap the controls guide in
  a toggle (button, `aria-expanded`, default shown; not persisted). `toggle-headlights/wipers`
  actions stay (used by hotkeys/gamepad).

## Constraints
- TypeScript/Three.js architecture; Vietnamese strings in `src/messages.ts`.
- Tests: update unit tests for hud, quick-settings, persistence, session-popups; update
  `tests/browser/driving.spec.ts` and `affected-map.json` where specs change; run
  `npm run test:affected` before the PR.
- Visual changes verified in a browser (desktop and narrow viewport).

## Left to the builder
Exact icon artwork, silhouette proportions, spacing values, and string wording for new chips.
