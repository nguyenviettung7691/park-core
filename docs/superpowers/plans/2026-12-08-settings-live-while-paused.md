# Settings Live While Paused Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A settings change made while the drive is paused redraws the paused frame at once (#47).

**Architecture:** `updateSettings` in `src/render/preview.ts` renders one frame when the preview is not running, the same way `setSeatOffset` already does. Every caller (Settings popup, pause quick-setting chips) goes through it.

**Tech Stack:** TypeScript, three.js, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-settings-live-while-paused-design.md`

## Global Constraints

- Graphics quality stays locked while paused; no change to `settingsGraphicsDisabled` or `app.ts` graphics guard.
- No render while running from `updateSettings` (the loop draws the next frame anyway).

## Review Focus

- A paused `updateSettings` after `dispose` or a fault must not render or throw (existing early return covers it; keep the render inside the `try`).
- While running, `updateSettings` must not add an extra synchronous render.

---

### Task 1: Paused `updateSettings` redraws the frame

**Files:**
- Modify: `src/render/preview.ts` (`updateSettings`, ~line 870)
- Test: `src/render/preview.test.ts` (next to "re-renders the moved camera when the seat changes while paused")

**Interfaces:**
- Consumes: existing `views.setLookPose`, `look.pose()`, `views.render({ previous, current, alpha: 0 }, lastTime)`.
- Produces: nothing new; `updateSettings(value: SettingsSaveV1): void` unchanged.

- [ ] **Step 1: Write the failing tests**

`it('re-renders the paused frame with new view settings')`: create the preview (paused) with `cameraMode: 'chase'`, `overhead: true`, `trajectory: true`, `driverFovDeg: 72`; record render-call count; call `updateSettings` with `cameraMode: 'driver'`, `overhead: false`, `trajectory: false`, `driverFovDeg: 75`. Assert: more render calls than before; the last main camera rendered is `driver-camera` with `fov === 75`; no `overhead-camera` render after the change; `trajectory-estimate` not visible.

`it('does not render synchronously from updateSettings while running')`: resume the preview, run a frame, record count, call `updateSettings`, assert render count unchanged.

- [ ] **Step 2: Run to verify the first fails**

Run: `npx vitest run src/render/preview.test.ts -t "paused frame"`
Expected: FAIL (render count unchanged).

- [ ] **Step 3: Implement**

In `updateSettings`, after `resize()`, add `if (!running) { views.setLookPose(look.pose()); views.render({ previous, current, alpha: 0 }, lastTime); }`.

- [ ] **Step 4: Run the full checks**

Run: `npx vitest run src/render/preview.test.ts`, then `npm test` and `npm run typecheck`.
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/render/preview.ts src/render/preview.test.ts docs/superpowers
git commit -m "fix(preview): redraw paused frame when settings change (#47)"
```
