# Lesson look-check side (#93) — short design

## Intent
The look-check panel and the lesson result must list the same side-specific targets (side mirror,
shoulder check), and that side must match the lesson's objective. Today Lesson 3 shows the left
mirror in the panel (before the right indicator is on) and the right mirror in the result.

## Cause
`src/lessons/observation.ts` defaults the side to `'left'` whenever no indicator is on: both the
pending moving-off prompt and a moving-off record committed without a signal. Lessons 3, 4, 5, 7, 8
start with "signal right", so the panel shows left until the indicator goes on. Lesson 9 parks at
the right kerb with no signal step; an unsignalled move-off records left.

## Goals / non-goals
- Goal: per-lesson look side drives the default side; panel and result agree.
- Non-goal: changing required targets per moment, reverse checks, or the actor `side` metadata
  (unused, describes where the hazard comes from).
- Anti-goal: changing behaviour of lessons with no side (1, 2, 6) — they keep `'left'`.

## Approaches
1. **Derived lesson side (picked).** `lessonSide(scenario)` in `lesson-direction.ts`: the first
   `indicator` checkpoint's value; else geometry (target's lateral offset from spawn along the spawn's
   right axis, like `lessonGear`); else `null`. Observation state takes a default side
   (`side ?? 'left'`). No new scenario data to keep in sync.
2. Explicit `lookSide` field on every scenario — simple, but duplicates the indicator step and can drift.
3. Hide side targets until the indicator is on — panel and result could still disagree for
   unsignalled move-offs; less helpful coaching.

## Design
- `lessonSide(scenario): 'left' | 'right' | null` (lessons 3,4,5,7,8,9 → right; 1,2,6 → null).
- `createObservationState(rules, mirrors, defaultSide = 'left')`; replace both hardcoded `'left'`
  defaults in `stepObservation` with `state.defaultSide`. An active indicator still wins.
- `preview.ts` passes `lessonSide(mode.scenario) ?? 'left'`.
- Tests first: per-lesson `lessonSide` table; observation tests that a right default shows/records
  right targets with no indicator and that an indicator overrides it.
