# Wipers, Headlight/Wiper Buttons and Cluster Lamps — Design

Closes #64 · Part of #44 (item 5: other derived issues). Approved 2026-12-13.

## Intent

Headlights and wipers (added in #56) should work convincingly and be reachable from every
controller without opening the pause panel:

- The wipers "don't work": in the driver view drops keep coming with the wipers on. The glass is
  cleared all at once, once a second, with no visible sweep; heavy rain (12 drops/s at strength 1)
  refills it before the next wipe, so on looks the same as off.
- Gamepads have no wiper button (every Xbox button except L3 is taken; L3 = headlights).
- The car's own instrument cluster shows no headlight or wiper telltale.

## Goals

1. Visible wiper blades sweep the rain layer in the driver view; drops clear only where a blade
   passes.
2. Gamepad: L3 tap = headlights, L3 hold = wipers. Headlights and wipers become calibration
   buttons on gamepads and wheels.
3. Sedan and CUV clusters get a headlight lamp and a wiper lamp driven by telemetry.

## Non-goals / anti-goals

- No 3D wiper arms on the car models; the chase camera shows no wiper motion.
- No change to rain rate, drop look, headlight lighting, or wet grip.
- No guessed default wheel buttons (indices differ per wheel model; untestable here).
- Must not break existing calibration records or muscle memory for current gamepad buttons.

## Approaches considered

- **Wipers.** (A, picked) blades drawn on the 2D windscreen overlay, clearing the drops they
  pass — fixes exactly what was seen, no asset change. (B) 3D wiper arms on the GLBs with drops
  cleared in step — visible in both cameras, but the screen-space drop layer only roughly matches
  the 3D windscreen, and it adds asset review scope. Rejected.
- **Gamepad wipers.** (1, picked) L3 tap/hold — nothing else moves. (2) wipers on R3, recenter
  moved — just relocates the shared button and breaks habit. (3) LB+L3 combo — awkward while
  steering, undiscoverable. Rejected.
- **Wheels.** Calibration steps with no default (picked), matching how indicators, pause and
  mirror already work on wheels.

## Design

### 1. Wiper blades (`src/render/windscreen.ts`, `src/render/preview.ts`)

- While `telemetry.wipers` is on, two blades sweep in the driver view, about one round trip per
  second. Each blade pivots below the bottom edge of the screen (left and right of centre) and
  sweeps an arc from flat ("parked", out of view) up and back.
- Drops clear only when a blade passes over them: a drop is removed when its angle about the
  blade's pivot lies within the angle the blade moved through this frame and its distance from the
  pivot is within the blade's length. Rain keeps adding drops at the current rate.
- Switching off mid-stroke: the blade finishes its return stroke to parked, then is no longer
  drawn. Switching on starts a sweep from parked.
- The blade state lives in `DropsState` (deterministic, unit-testable with an injected random);
  the overlay draws the blades as thin dark strokes alongside the drops, still only in the driver
  camera and hidden while paused. The "glass that was and stays dry is left alone" optimisation
  stays: blades at rest and no drops means no repaint.

### 2. Lamp buttons (`src/input/*`, calibration UI, guides, HUD hints)

- New optional calibration keys `headlightsButton` and `wipersButton` (appended to
  `OPTIONAL_BUTTON_KEYS`, validated like the others; no calibration version bump — absent keys
  are simply unbound).
- Gamepad profile default: `headlightsButton: 10` (L3), no `wipersButton`.
- Behaviour:
  - If `wipersButton` is bound: each button toggles its lamp on press (instant).
  - If `wipersButton` is unbound: the headlights button is dual-use. Release before 0.5 s →
    `toggle-headlights` (fired on release). Held for 0.5 s → `toggle-wipers` fired at the 0.5 s
    mark; release afterwards does nothing.
- Existing gamepad records with no `headlightsButton` keep L3 as headlights (+ hold for wipers)
  as long as L3 is not claimed by another binding — the current `DEFAULT_HEADLIGHTS_BUTTON`
  fallback, now gamepad-only.
- Wheels: both keys are new manual calibration steps with no default. The hard-coded button-10
  headlight fallback no longer applies to wheel records. Unbound → pause panel switches only.
- A hold already in progress at pause/reset stays inert until released (same rule as recenter and
  glances).
- Texts: gamepad wiper hint becomes "hold L3" (Vietnamese, in `src/messages.ts`); controls guide
  and gamepad art gain the L3 tap/hold callout; the wheel guide extras line names headlights and
  wipers as assignable in calibration. Hints name the bound button when calibrated otherwise.

### 3. Cluster lamps (`tools/asset-designs/vehicles.mjs`, `src/render/asset-scene.ts`)

- Both cockpits get `HeadlightLamp` (green low-beam glyph) and `WiperLamp` (wiper glyph) on the
  cluster face, with a dim unlit print in the `Dashboard` mesh like the existing arrows and park
  lamp. Placed where the neutral driver eye sees them over the wheel rim, clear of the existing
  arrows, park lamp and gear readout.
- `asset-scene.ts` finds the optional nodes, hides them at load and shows them from
  `telemetry.headlights` / `telemetry.wipers`; vehicles without the nodes are untouched.
- The sedan and CUV GLBs are regenerated and go through the asset-pipeline candidate review
  (`docs/asset-pipeline.md`); they are promoted only after the user approves the hashes.
- As built: the telltales were authored behind a `--telltales` candidate option; the developer
  approved both candidates on 2026-12-13 and they are promoted (`TELLTALES_DEFAULT` on,
  `--telltales` retired). See `docs/asset-pipeline.md`.

## Constraints

- CI smoke runs on SwiftShader: the overlay is 2D canvas, so no GPU cost; no new lights.
- Run the full `npm run test:browser` locally before the PR (CI runs only `@smoke`).
- PR screenshots use absolute commit-pinned URLs.

## Left to the builder

Exact blade geometry, colours and sweep easing; glyph shapes and exact cluster positions (within
the review gate); the hold threshold constant name; calibration step order and labels.
