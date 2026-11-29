# Observation Checks Design (issue #24)

Status: draft for approval (builder check done). Source: GitHub issue
nguyenviettung7691/park-core#24 (part of #5), refined in a brainstorming
conversation on 2026-11-29.

## Intent

Park-Core is a parking trainer. This is the sub-issue that turns the immersion
work into the training goal: a learner should finish sessions **checking
mirrors and blind spots out of habit**, the way a driving instructor teaches
it. Head movement (#23) made real shoulder checks possible and the reactive
world (#25) gave a reason to look; this work measures whether the learner
looked, coaches them in early stages, and enforces it from stage 3 like a real
driving test.

## Decisions made in the conversation

1. **What counts as looking at a mirror (decided, option A):** the centre of
   the cockpit view must point at the mirror glass and hold briefly. A mirror
   that is merely on screen does not count. At the default 60° FOV the rear-view
   and driver mirrors are visible when looking straight ahead (measured from the
   default eye: rear-view ≈ 33° right / 12° up, driver mirror ≈ 37° left /
   8° down, passenger mirror ≈ 59° right / 5° down, same for sedan and CUV
   within 2°), so the "on screen" rule would pass two of three mirror checks
   automatically.
2. **Overhead and chase views do not count as looking** (issue's proposal,
   agreed). Only the cockpit (driver camera) pose counts.
3. **How often a check moment happens (decided, option 2):** every start of
   rearward motion, plus the first move-off of the attempt, plus every time an
   indicator is switched on. Short forward corrections inside a manoeuvre need
   no checks.
4. **Strictness (decided in the issue):** stages 1–2 coaching only; stage 3+
   a missed check before reversing fails the attempt, other missed checks are
   recap warnings.
5. **Required looks, look thresholds, coach prompt and recap (proposed by me,
   approved as proposed):** see Design below.
6. **Approach (decided, A):** a pure observation module integrated in the
   fixed-step loop.
7. **What makes a reverse "new" (decided after the builder check, option a):**
   only a reverse after a real stop (at rest for at least 1.5 s) or after
   driving forward needs fresh checks. Speed dips while reversing do not.
   Waiting for a #25 actor (held ≈ 3 s) does need a fresh check before
   rolling back again.
8. **Mirror checks without a mouse (decided after the builder check,
   option a):** held glances pause at the mirrors on the way to the
   shoulder, so wheel and gamepad users can do every check with the existing
   look buttons. No new bindings.

## Goals

- Detect check moments deterministically on the 1/120 s fixed-step clock.
- Detect completed looks from the stepped cockpit look pose and eye point.
- Judge each manoeuvre when the car actually starts moving, against looks in
  a short window before it.
- Coach prompt with a live checklist at the moment, scaled by stage guidance.
- Stage 3+: missing any reversing check fails the attempt with a new failure
  reason that names what was skipped.
- Per-manoeuvre recap on the results screen, stored in attempt history.

## Non-goals

- Eye or webcam tracking.
- Changing target boxes, stage layouts, spawns, actor schedules, or parking
  pass criteria other than the new check rule.
- New controller bindings or calibration steps (decision 8 reuses #23's look
  buttons). Keyboard players keep mouse look only; Q/E stay the indicators.
- Observation checks in free drive (sandbox). Lessons only.
- Checks during motion (continuous observation while reversing).

## Anti-goals (a failure even if it technically works)

- **False fails:** a learner who clearly looked is failed because of tight
  thresholds or controller look latency (glance spring settle ≈ 0.36 s).
- **Spin-to-pass:** sweeping the camera past every target without pausing
  satisfies the checks.
- **Non-determinism:** the same inputs give a different verdict; evaluation
  that depends on render frame rate, wall time or mesh data.
- Nagging: prompts for every small forward correction.

## Current state this builds on

- `src/render/preview.ts` fixed step (1/120 s): look controller step
  (`src/views/look.ts`) → `rig.applyInput` → `world.step` → `rig.snapshot` →
  `stepActors` → sensors → `updateFailure` → `advanceLesson` →
  `updateParking` → `updateAttemptTracker`. The stepped look pose
  (`lookCurrent`) is authoritative; rendering only interpolates it.
- Look yaw is positive to the left, limits +110° / −160°; pitch −45°/+35°.
  Held glances target left +110°, right −110°, back −160°/−5°.
- Eye point: `headEyeLocal(baseEye, seat, yaw, clearance)`
  (`src/views/head-pose.ts`), vehicle-local metres.
- Mirror glass poses per vehicle: `deriveVehicleAssetContract(profile).mirrors`
  (`rear`, `left`, `right`), vehicle-local.
- Moment detection already exists for actors (`triggerFired` in
  `src/world/actors.ts`, `MOVING_SPEED_MPS` 0.2 m/s); `CheckMoment`
  (`'moving-off' | 'reverse' | 'signal-left' | 'signal-right'`) exists in
  `src/contracts.ts` and each lesson actor entry carries one, plus a side.
- Camera mode `driver | chase` is in `SettingsSaveV1`; `activeAids` already
  records chase/360 use.
- Stage guidance: stages 1–3 `full`, stage 4 `reduced`, stage 5 `on-request`.
- `AttemptSummary` was extended version-safely for `nearMisses` (#25);
  `src/storage/attempt-history.ts` reads older records as `[]`.
- Lesson-completion browser tests drive real attempts through a gamepad
  (`tests/browser/lesson-driver.ts`).
- Vehicles are left-hand drive; traffic keeps right (driver side = left =
  traffic side when pulling out from the right curb).

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **Pure module `src/lessons/observation.ts`**, stepped in the fixed loop next to the failure and attempt updates | Deterministic and unit-testable from scripted look/telemetry sequences; mirrors how #25 added actors. One more integration call in `preview.ts`. |
| B | Fold into `updateAttemptTracker` | Fewer files, but turns a simple stats accumulator into a moment detector, dwell timers and a failure path; harder tests. |
| C | Record a look/telemetry trace and judge after the fact | Easy to inspect, but coach prompts and the stage 3+ failure need live answers anyway, so it duplicates logic. |

## Design

### Look targets

`ObservationTarget = 'mirror-rear' | 'mirror-left' | 'mirror-right' |
'shoulder-left' | 'shoulder-right' | 'rear-window'`.

Each fixed step the module gets the stepped look pose, the eye point
(vehicle-local, from `headEyeLocal` with the current seat offset and the
stepped yaw) and whether the cockpit view is active (`cameraMode === 'driver'`;
the overhead inset being on does not matter, the cockpit view is still shown).

- **Mirror target:** the angle between the view direction (from yaw/pitch, in
  the same convention as `cameras.ts`) and the direction from the eye to the
  mirror glass centre is ≤ `MIRROR_CONE_RAD` (18°). Glass centres come from the
  asset contract at module creation; the direction is recomputed each step from
  the current eye, so seat position and head lean are accounted for.
- **Shoulder left:** yaw ≥ +90°. **Shoulder right:** yaw ≤ −90°.
- **Rear window:** yaw ≤ −135°.
- **Dwell:** a target completes when it has been "on" for
  `DWELL_S` (0.3 s) of consecutive fixed steps, with the look angular speed
  ≤ `MAX_LOOK_SPEED_RAD_S` (90°/s) on each counted step. The speed is the
  angle between the current view direction and the one 12 fixed steps
  (0.1 s) earlier, over the time between them (fewer steps while fewer
  exist), so a render frame's mouse movement landing on one fixed step
  does not depend on frame rate. A step that is off-target, too fast, or not in the cockpit view
  resets that target's dwell. This is the anti-spin rule: a sweep through a
  ~36° cone at more than 90°/s never accumulates 0.3 s.
- On completion the module records the **completion time** for that target
  (latest wins). Holding a target keeps refreshing it (completion time =
  latest step at which dwell ≥ 0.3 s), so a long look stays valid until it
  ends.
- Targets are independent: one pose can satisfy several (e.g. a −140° look is
  both shoulder-right and rear-window).
- All thresholds are named constants, tunable ±30 % during review. Unit tests
  pin that a held keyboard/controller glance and a moderate mouse turn pass
  with margin (see Validation).

### Check moments and commit points

The module tracks the car with the same 0.2 m/s threshold as the actor
triggers. "At rest" = `|signedSpeed| ≤ 0.2 m/s`.

- **Reverse:** a commit point is the step where `signedSpeed` drops below
  −0.2 m/s (rearward motion) **and** a new reverse is due. A new reverse is
  due for the attempt's first rearward motion, after the car has moved
  forward (`signedSpeed > +0.2 m/s` in a gear other than R) since the last
  reverse commit, or after
  it has been fully at rest (`|signedSpeed| < 0.1 m/s`, the checkpoint
  "stopped" threshold) for `REVERSE_REST_S` (1.5 s) of consecutive steps
  since the last reverse commit. A dip below 0.2 m/s while reversing, or a
  shorter pause, is the same manoeuvre and needs no new checks. Required:
  `mirror-rear`, `mirror-left`, `mirror-right`, `rear-window`.
- **First move-off:** the first transition of the attempt from at rest to
  `signedSpeed > +0.2 m/s`. Side = the indicator side if an indicator is on at
  the commit point, else left. Required: `mirror-rear`, the mirror on that
  side, the shoulder on that side. If the attempt's first motion is rearward,
  it is a reverse moment and there is no separate move-off moment; the first
  forward start later is not a move-off moment (option 2: only the first
  start of the attempt).
- **Signal:** every `off → left|right` indicator change (also `left ↔ right`)
  opens a signal moment for that side. Required: `mirror-rear`, the mirror on
  that side, the shoulder on that side.
  - If the car is at rest when the indicator goes on, the commit point is the
    next start from rest. If that start is forward, it merges with the first
    move-off when they coincide (one record, signal side); if that start is
    rearward, the reverse moment replaces it (one reverse record; reverse
    already includes both mirrors).
  - If the car is moving when the indicator goes on, the commit point is
    3 s after switching on (`SIGNAL_GRACE_S`).
  - If the indicator is switched off before the commit point, the moment is
    dropped (no record).
- **Window:** a required target is **performed** if its latest completion
  time is ≥ `windowStart` and ≤ the commit time, where
  `windowStart = max(commit − 8 s, previous commit time)`. For a signal
  moment with a moving car, `windowStart = max(indicatorOn − 8 s,
  previous commit)` so mirrors checked just before signalling count
  (mirror–signal–manoeuvre). Using the previous commit as a floor means each
  manoeuvre needs fresh looks. Only commits made at a motion start (move-off,
  reverse, at-rest signal) raise the floor; a moving signal's timed commit
  does not, so it never discards looks made for the next reverse. A moving
  signal's own floor is the floor as it stood when its indicator went on.
  A signal counts as moving only if the car was above 0.2 m/s on the step
  before the indicator went on (ruling during implementation).
- The coach prompt (below) opens when the moment becomes **pending**: R is
  selected, an indicator goes on, or the car is at rest before the first
  start. A pending reverse is shown while the car is in R and a new reverse
  is due (so after a 1.5 s stop in R the checklist reappears, cleared of
  looks from before the last commit).

### Staged glances (`src/views/look.ts`, decision 8)

Held glances become a short sequence of targets instead of one:

- **look-left:** left mirror → left shoulder (+110°).
- **look-right:** rear-view mirror → right mirror → right shoulder (−110°).
- **look-back:** unchanged (−160° / −5°).

Each mirror stage aims the view at that mirror's glass centre seen from the
**default** eye (yaw/pitch derived once per vehicle from the asset contract
and passed to `createLookController`; seat and lean shift the true direction
by a few degrees, well inside the 18° cone). The controller stays on each
mirror stage for `GLANCE_MIRROR_STAGE_S` (≈ 0.8 s from entering the stage:
spring travel plus a ≥ 0.5 s settled hold), then moves on; the final
shoulder target holds for as long as the button is held. Releasing at any
stage returns to the free pose as today. The spring, limits and free-look
behaviour are unchanged. Head lean (`headOffsetLocal`) still depends only on
yaw, so it starts only past 60°, after the mirror stages.

This is a behaviour change to #23: reaching the shoulder takes about 0.8 s
(left) or 1.6 s (right) longer. A glance must still satisfy the observation
dwell rule with margin on every stage; a unit test drives the real
controller and the real observation module together for both vehicles.

### Verdict and strictness

At each commit point the module emits an `ObservationRecord`:

```ts
interface ObservationRecord {
  readonly moment: CheckMoment;           // reuses the #25 type
  readonly atS: number;                    // attempt simulation time of the commit
  readonly side: 'left' | 'right' | null;  // null for reverse
  readonly performed: readonly ObservationTarget[];
  readonly missed: readonly ObservationTarget[];
}
```

- Stages 1–2: records only; never fails.
- Stage 3+: a `reverse` record with any `missed` target produces a
  `FailureEvent { reason: 'missed-observation', obstacleId: null }` in the
  same step. Missed move-off/signal targets stay warnings.
- Precedence: physics/actor/edge failures from `updateFailure` win when they
  happen in the same step (same rule as #25).
- The rule is the stage id (`stageId >= 3`), next to `rulesForStage`.

### Module API (`src/lessons/observation.ts`, new, pure)

- `createObservationState(stageId, mirrorCentresLocal)`.
- `stepObservation(state, sample, dtS) → { state, record: ObservationRecord |
  null, failure: FailureEvent | null, prompt: ObservationPrompt | null }`,
  where `sample = { timeS, lookPose, eyeLocal, cockpitView, signedSpeedMps,
  gear, indicator }`.
- `ObservationPrompt = { moment, side, required, done }` with `done` = targets
  currently valid in the window; `null` when nothing is pending. Emitted only
  when it changes (by value), so the HUD is not updated every step.
- No time source other than `timeS`/`dtS`; immutable state like
  `AttemptTracker`.

### Integration (`src/render/preview.ts`)

- Created with the attempt (lesson mode only) and reset on restart/retry.
- Stepped inside the fixed step after `rig.snapshot`, using `lookCurrent`,
  the eye from `headEyeLocal` (current seat offset, stepped yaw) and
  `currentSettings.cameraMode === 'driver'`.
- An observation failure is handled where `updateFailure` failures are:
  finish the attempt as `fail`. Records are passed to the attempt tracker.
- Prompt changes go out through a new optional lesson event
  (`onObservationPrompt`) to the HUD.
- Paused: nothing steps (same as the look controller).

### Coach prompt (`src/ui/hud.ts`)

Scaled by the stage's existing `guidance` value (my call, see "Calls made"):

- `full` (stages 1–3): a checklist under the lesson strip, each required
  target with ✓ when done, e.g. "Quan sát trước khi lùi: ✓ Gương chiếu hậu ·
  ✓ Gương trái · Gương phải · Nhìn kính sau". Ticks expire with the window.
- `reduced` (stage 4): one short line ("Quan sát xung quanh").
- `on-request` (stage 5): no prompt, like a test.
- `aria-live="polite"` like the coach strip; all strings Vietnamese in
  `src/messages.ts`.

### Attempt summary, history and results

- `AttemptSummary` gains `observations: readonly ObservationRecord[]`,
  capped at 32 records per attempt (later ones are counted but not stored;
  a stage attempt has far fewer). `FailureReason` gains
  `'missed-observation'`.
- `src/storage/attempt-history.ts`: version-safe extension as for
  `nearMisses`; older records without the field read as `[]`; records with
  unknown targets/moments are rejected by validation like other bad fields.
- Results and history detail (`src/ui/screens.ts`): an "Observation" section,
  one row per record in order — moment label with an index for repeated
  reverses ("Lùi xe lần 2"), then ✓/✗ per required target. A
  `missed-observation` failure message names the missed targets of the
  failing reverse.

## Validation

- **Unit (`observation.test.ts`):**
  - determinism: the same sample sequence gives identical state and records;
  - each target: on/off at the threshold angles (both vehicles, default seat
    and seat extremes);
  - dwell: 0.3 s passes, 0.25 s doesn't; a 120°/s sweep through every target
    never completes any (anti-spin);
  - no false fail with latency: holding look-left, look-right and look-back
    through the real `createLookController` (spring, staged glances)
    completes every mirror, shoulder and rear-window target for both
    vehicles; a mouse turn to each mirror at a moderate speed then a 0.4 s
    hold completes it;
  - reverse moments: a speed dip and a 1 s pause while reversing are one
    manoeuvre; a 1.5 s stop or a forward move makes the next reverse new;
  - cockpit-only: the same poses in chase mode complete nothing;
  - moments: first move-off once, signal while moving
    (3 s grace) and at rest (merged with move-off / replaced by reverse),
    indicator cancelled before commit drops the moment;
  - window: looks 9 s before commit, or before the previous commit, don't
    count;
  - strictness: stage 2 missed reverse → record only; stage 3 missed reverse
    → `missed-observation` failure; stage 3 missed move-off → warning only.
- **Storage/UI:** observations persist and render; old records load; the
  failure message renders.
- **Look tests (`look.test.ts`):** staged glance order and timing; release
  mid-sequence returns to the free pose; look-back unchanged.
- **Browser:** the lesson-completion driver performs the required checks
  before each new reverse with the gamepad look buttons (hold look-right,
  look-left; look-back), and all lesson-completion specs still pass. A
  stage 3 spec that reverses without checks ends in `missed-observation`.
- Software tests do not show performance or training readiness (as in the
  existing docs).

## Calls made during the write-up (author's calls, not discussed)

- **Coach prompt follows the stage `guidance` field** rather than stage
  numbers. In conversation I said "stages 3–4 short line", but stage 3 has
  `full` guidance today, so stage 3 (the first enforced stage) gets the full
  checklist, stage 4 the short line, stage 5 nothing.
- **Look direction uses the live eye point** (seat + lean), not a fixed
  per-vehicle angle, so the targets stay right at every seat position.
- **Window floor = previous commit**, so one set of looks can't cover two
  manoeuvres.
- **Signal at rest merges** with the start it precedes, to avoid two rows for
  one manoeuvre.
- **Records capped at 32** to bound storage.

## Left to the builder

- Exact constant values within the stated ranges, tuned so the unit tests
  pass with margin.
- File split inside the module, message wording, HUD layout of the checklist.
- Exact `GLANCE_MIRROR_STAGE_S`, within the dwell-margin test.
