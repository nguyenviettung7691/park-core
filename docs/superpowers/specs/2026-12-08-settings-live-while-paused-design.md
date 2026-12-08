# Settings changes show live behind the paused session (#47)

## Intent

Issue #47: a setting changed in the Settings popup during a paused drive should show
straight away in the scene under the popup, not only after the player closes Settings and
resumes.

## Cause

`preview.updateSettings` applies the new camera mode, driver FOV, overhead view, trajectory
and resolution immediately, but a paused preview draws no frames, so the still frame under
the popup keeps showing the old view until driving resumes. Audio and rumble already act
live (no frame needed); seat changes already redraw one frame while paused
(`setSeatOffset`).

## Goals

- While paused, any `updateSettings` call redraws one frame, so camera mode, FOV, overhead
  inset, trajectory and resolution scale show under the Settings popup at once.
- Covers both Settings › Hiển thị and the pause panel's quick-setting chips (both go through
  `preview.updateSettings`).

## Non-goals

- Graphics quality stays locked while paused (decided with the user): anti-aliasing and
  mirror/overhead quality are baked in when the scene is built; changing them mid-drive
  would mean rebuilding the renderer.
- No change to how settings are saved or to the Settings popup UI.

## Approaches

1. **Redraw one frame in `preview.updateSettings` when not running** (picked). Same pattern
   `setSeatOffset` already uses; one place, covers every caller.
2. Redraw from `app.ts` after each settings action: spreads the fix over several handlers
   and needs a new preview method anyway.
3. Keep the render loop ticking while paused: wastes GPU/battery under every pause overlay.

## Design

In `updateSettings`, after applying settings and resizing, if the preview is not running,
set the look pose and render one frame from the current snapshot (`alpha: 0`), as
`setSeatOffset` does. Tests in `src/render/preview.test.ts` check that a paused
`updateSettings` renders a new frame with the new camera/FOV/overhead/trajectory state.
