# Secondary features in the lessons (issue #98, task 2 of #90)

## Intent
#96 made seatbelt, hazard light and ignition real vehicle state. Task 2 teaches them: the lessons
require them at the point a real driver would use them, so learners practise the routine.

## Goals
- Buckle up before driving, every lesson.
- Switch the engine off when parked, every lesson.
- Use the hazard light in the harsh-weather lessons.

## Non-goals
- No headlight or wiper requirements (they stay weather hints).
- Lessons still start with the engine on (decided in #96).
- No gamepad/wheel mappings or Controls Guide (task 3). Until then the new requirements are
  keyboard-only: a gamepad learner cannot finish a lesson. Flagged on the PR; task 3 closes it.

## Approaches
1. **Three checkpoint kinds** `seatbelt {buckled}`, `hazard {on}`, `ignition {on}`, beside
   `parking-brake` (chosen: same pattern, real state, per-kind checklist labels).
2. One generic `switch` kind keyed by name (rejected: per-name labels and hints still needed).
3. Reuse `acknowledgement` (rejected: does not check the real state).

Placement: **extra requirements inside existing steps** (chosen by the developer), shown as
checklist items; no new steps, so the lesson card stays short on phones.

## Design
- `Checkpoint` gains the three kinds; `checkpointSatisfied` reads `telemetry.seatbelt`,
  `.hazard`, `.ignition`; `checkpointLabel` gets one label key per kind and value.
- Lessons 1-9: first step also requires `seatbelt {buckled:true}` (lesson 1: `survey-space`;
  others: `signal-and-survey` or their first step).
- Lessons 1-9: final secure step also requires `ignition {on:false}` (after P and the brake).
- Lessons 5, 8, 9 (fog, heavy rain, storm): `set-parallel` also requires `hazard {on:true}`; the
  final step requires `hazard {on:false}`.
- Instruction text names the action and its key (B / H / I). Shared instructions get variants,
  so lessons that do not need the new action keep their wording.
- Tests: checkpoint and checklist unit tests, scenario tests (each lesson's data), route tests
  (the simulated perfect run presses the switches), and the browser lesson driver learns B/H/I.

## Constraints
- Spec of record for state: `2026-12-17-secondary-features-state-design.md`.
- Keys B/H/I are provisional (task 3).
- A step is only complete with the car in the stated state; ignition off in the final step must
  not break lesson completion, results or the HUD.
