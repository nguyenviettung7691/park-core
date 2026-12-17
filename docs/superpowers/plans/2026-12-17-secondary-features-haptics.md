# Controller haptics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every control (handbrake, wipers, headlights, gear lever, seatbelt, hazard, ignition, steering, brake, gas) has its own rumble feel (issue #101, task 3b of #90).

**Architecture:** New driving events carry the switch changes. The rumble model turns every event into timed pieces on a pending list, picks the strongest due piece per frame, and adds continuous weak layers (steering, brake, gas) to the curb scrub. The actuator wrapper sends `trigger-rumble` when a piece asks for it and the pad supports it, else dual-rumble.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-secondary-features-haptics-design.md`

## Global Constraints
- Values (before intensity), from the spec table: handbrake strong 0.6 / weak 0.5, 140 ms; gear 0.3 / 0.5, 90 ms; wipers two weak 0.45 pieces 70 ms at 0 and 160 ms; headlights trigger 0.5, 90 ms with fallback 0.2 / 0.35; seatbelt two 0.25 / 0.3 pieces 25 ms at 0 and 85 ms; hazard one 0.15 / 0.2, 25 ms; ignition on: five 0.35 / 0.5 pieces 80 ms at 0,140,280,420,560 ms, a 0.9 / 0.6 kick 120 ms at 700 ms, then idle weak 0.3,0.25,0.2,0.15,0.1,0.05 pieces 100 ms at 820 + 100·i ms; ignition off 0.5 / 0.3, 100 ms.
- Continuous (weak only, ignition on): steering 0.05–0.12 by wheel rate, needs speed > 0.05; brake 0.04–0.1 by pressure, needs speed > 0.2; gas 0.05–0.15 by throttle, wobbles with speed. Summed with scrub, capped at 1.
- Every piece <= `MAX_EFFECT_MS`; settings (enabled, intensity) scale/disable everything; rumble never throws; existing impact, thump, indicator-stalk and scrub behaviour is unchanged.
- CRLF files; commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus
1. A weaker piece never cuts a stronger running one; a later ignition-off cancels pending ignition-on pieces. (Task 2)
2. Nothing rumbles with the engine off or intensity 0, and pending pieces are dropped on reset/stop. (Tasks 2, 3)
3. Continuous layers are silent when stopped / wheel still, and do not change the existing scrub levels. (Task 3)
4. Pad without `trigger-rumble` still gets the headlight feel. (Task 4)

---

### Task 1: Driving events

**Files:** Modify `src/audio/driving-events.ts`; Test `src/audio/driving-events.test.ts`

**Interfaces:** Produces `DrivingEvent` kinds `{kind:'wipers'|'headlights'|'seatbelt'|'hazard'|'ignition'; on: boolean}`, emitted by `collectStepEvents` when the matching telemetry field changes (hazard once, not per side).

- [ ] Test: each field flip emits exactly its event with the new `on`; unchanged fields emit nothing; hazard flip also still emits one `tick`.
- [ ] Run `npx vitest run src/audio` — Expected: FAIL. Implement; fix any exhaustive switches (`tsc`). Run again — Expected: PASS.
- [ ] Commit `feat(#101): driving events for wipers, headlights, seatbelt, hazard and ignition`.

### Task 2: One-shot pieces and sequences in the model

**Files:** Modify `src/haptics/rumble-model.ts`; Test `src/haptics/rumble-model.test.ts`

**Interfaces:** `RumbleEffect` gains `trigger?: number`; `RumbleState` gains `pending` (timed pieces); every event maps to timed pieces per Global Constraints; the strongest due piece per frame follows the existing replace/ring-out rules; an `ignition` event clears pending pieces first; reset and `rumbleStop` clear them; while pieces are pending the state stays active and no reset is sent.

- [ ] Tests: handbrake and gear new values (update the old expectations); wipers/seatbelt/ignition-on produce the listed pieces at the listed times across frames; headlights effect carries `trigger` 0.5 x intensity plus fallback; ignition-off cancels pending crank pieces; a stronger running piece is not cut by a weaker one; reset/stop clear pending; intensity scaling.
- [ ] Run `npx vitest run src/haptics` — Expected: FAIL. Implement. Run — Expected: PASS.
- [ ] Commit `feat(#101): rumble pieces for the switches, handbrake, gear and ignition`.

### Task 3: Continuous steering, brake and gas layers

**Files:** Modify `src/haptics/rumble-model.ts`; Test `src/haptics/rumble-model.test.ts`

**Interfaces:** the scrub path becomes `continuousLevel(frame, state, nowMs)` = scrub + steering + brake + gas (weak only, capped at 1); `RumbleState` tracks the previous steering angle and time.

- [ ] Tests: wheel turning while moving rumbles, wheel still or car stopped does not; brake pressed while moving rumbles in 0.04–0.1 x intensity; throttle rumbles within 0.05–0.15; engine off silences all; existing scrub tests unchanged; a one-shot carries the continuous level on its weak motor.
- [ ] Run — Expected: FAIL; implement; run — Expected: PASS. Commit `feat(#101): continuous steering, brake and gas rumble`.

### Task 4: Trigger rumble in the wrapper, checks, PR

**Files:** Modify `src/haptics/rumble.ts`; Test `src/haptics/rumble.test.ts`

**Interfaces:** an effect with `trigger` is sent as `'trigger-rumble'` `{startDelay:0, duration, strongMagnitude:0, weakMagnitude:0, leftTrigger:trigger, rightTrigger:trigger}` only when `actuator.effects` includes `'trigger-rumble'`; otherwise as dual-rumble with its strong/weak.

- [ ] Tests: supported pad gets trigger-rumble; unsupported pad and one with a throwing `effects` getter get dual-rumble; never throws.
- [ ] Implement; `npx tsc --noEmit`, `npx vitest run`, `npm run test:affected`; self-review; push; draft PR "Closes #101 · Part of #90"; bind with ccd_pr.
