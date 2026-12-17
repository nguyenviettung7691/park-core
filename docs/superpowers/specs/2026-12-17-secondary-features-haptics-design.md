# Controller haptics for the secondary switches and existing actions — design

Issue #101 (task 3b of #90). Follows #100 (button mappings).

## Intent
Give gamepad drivers a physical feel for every control: the new seatbelt, hazard and ignition
switches, and the existing handbrake, wipers, headlights, gear lever, steering, brake and gas.

## Goals
- Every action in the table below produces its own recognisable feel.
- Continuous layers (steering, brake, gas) and one-shots (clicks, thumps) are felt together.
- Ignition resembles a real engine start: crank, catch, idle settle.
- The existing intensity and on/off settings scale and disable everything; existing curb scrub,
  bump and impact feel is unchanged.

## Non-goals
- No new settings (per-effect toggles). No audio changes. No wheel force feedback.
- Feel cannot be verified without hardware; values are a starting point for a tuning pass.

## Approaches
1. **One summed effect plus a small sequence player (chosen).** Each frame sums continuous
   layers and any one-shot into a single dual-rumble effect, refreshed in short overlapping
   pieces like the curb scrub. A timed sequence plays the multi-piece ignition. Headlights use
   trigger-rumble when the pad supports it, else dual-rumble. Fits the one-effect-at-a-time
   actuator and extends the tested model.
2. A separate channel engine merged at the end: more flexible, but rewrites working code for
   effects that still reach the device as one call.
3. Only add one-shots: cannot do the continuous steering, brake and gas feel.

## Design
**Events** (`src/audio/driving-events.ts`, same step-diff style as today): add
`{kind:'wipers', on}`, `{kind:'headlights', on}`, `{kind:'seatbelt', on}`,
`{kind:'hazard', on}`, `{kind:'ignition', on}`. Audio ignores them (as it does `gear`).

**One-shots** (before intensity; strong/weak, duration):

| Event | Effect |
|---|---|
| parking-brake (handbrake) | 0.6 / 0.5, 140 ms |
| wipers | two swishes, weak 0.45, 70 ms each, 90 ms apart |
| headlights | trigger-rumble 0.5 for 90 ms (both triggers); fallback dual-rumble 0.2 / 0.35, 90 ms |
| gear | 0.3 / 0.5, 90 ms |
| seatbelt | two clicks, 0.25 / 0.3, 25 ms each, 60 ms apart |
| hazard | one click, 0.15 / 0.2, 25 ms |

**Ignition** (on): a sequence of timed pieces: crank pulses (strong 0.35, weak 0.5, 80 ms on /
60 ms off, five times, about 0.7 s), a kick (0.9 / 0.6, 120 ms), then an idle shudder fading
from weak 0.3 to 0 over 0.6 s. Ignition off: one 0.5 / 0.3 shutdown thud, 100 ms. A new
one-shot of lower rank does not cut a running sequence piece; the sequence does not exceed the
500 ms per-piece cap (each piece is a separate effect).

**Continuous layers** (weak motor only, summed with a one-shot and the curb scrub, capped at 1,
only while the engine is on):
- steering: 0.05–0.12, scaled by steering-wheel angular rate; silent when the wheel is still
  or the car is stopped.
- brake: 0.04–0.1, scaled by brake pressure while moving.
- gas: 0.05–0.15, scaled by throttle; engine-like pulse rate follows speed (about 8 Hz at
  idle-pressed up to 22 Hz); silent when throttle is 0 or the engine is off.

**Trigger rumble:** the actuator wrapper (`src/haptics/rumble.ts`) tests
`actuator.effects` for `'trigger-rumble'`; the model emits `trigger` effects flagged as
optional with a dual-rumble fallback in the same action, so the wrapper decides.

**Stop and reset:** unchanged rules: reset when disabled, intensity 0, pad gone, or on stop;
sequence and continuous state clear on reset.

## Constraints
- Rumble stays best-effort and never throws; every piece is bounded by `MAX_EFFECT_MS`.
- Existing tests for scrub, one-shot priority and stop semantics keep passing.

## Left to the builder
Exact piece scheduling between frames (one pending piece per call, driven by frame time), the
jitter-free pulse-rate phase for gas, and the module split (`rumble-model.ts` vs a new
`rumble-sequences.ts`).

## Tests
Model: each event's effect; continuous layers sum and are silent when engine off/stopped;
sequence timing across frames; sequence not cut by weaker one-shots; reset clears it.
Wrapper: trigger-rumble used when supported, dual-rumble fallback otherwise, never throws.
Events: new events from snapshot diffs, hazard single event. No browser spec (no hardware).
