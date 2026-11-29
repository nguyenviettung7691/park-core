# Observation Checks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Measure mirror, shoulder and rear-window looks from the cockpit view before every manoeuvre, coach them in stages 1–2, fail a stage 3+ reverse without them, and show/store a per-manoeuvre recap.

**Architecture:** Pure modules evaluated inside the existing 1/120 s fixed step of `src/render/preview.ts`: a look-target detector (`src/lessons/observation-looks.ts`) and a moment/verdict state machine (`src/lessons/observation.ts`), fed by the stepped look pose and eye point. Held glances in `src/views/look.ts` gain mirror stages so controller users can do every check. Records flow into `AttemptSummary`, attempt history, the HUD and the results screen.

**Tech Stack:** TypeScript (strict), Three.js, Vitest (+jsdom, fake-indexeddb), Playwright (Chromium).

**Spec:** `docs/superpowers/specs/2026-11-29-observation-checks-design.md` (read it with this plan).

## Global Constraints

- Everything advances only on the fixed step, `dtS = 1/120`; no wall-clock or render-rate dependence in any verdict.
- Yaw is positive to the **left**, limits +110° / −160°; pitch positive up. View direction for `(yaw, pitch)` in vehicle-local space is `(-sin(yaw)·cos(pitch), sin(pitch), -cos(yaw)·cos(pitch))` (matches `updateDriverCamera` in `src/views/cameras.ts`).
- Thresholds (named exported constants): `MIRROR_CONE_RAD = 18°`, `DWELL_S = 0.3`, `MAX_LOOK_SPEED_RAD_S = 90°/s`, shoulder `|yaw| ≥ 90°`, rear window `yaw ≤ −135°`, `MOVING_SPEED_MPS = 0.2`, `REST_SPEED_MPS = 0.1`, `REVERSE_REST_S = 1.5`, `SIGNAL_GRACE_S = 3`, `WINDOW_S = 8`, `MAX_OBSERVATION_RECORDS = 32`, `ENFORCE_FROM_STAGE = 3`, `GLANCE_MIRROR_STAGE_S = 0.8`.
- Only the cockpit view counts: `cameraMode === 'driver'`. The overhead inset does not matter.
- Lessons only; sandbox unchanged.
- All user-visible strings Vietnamese, in `src/messages.ts`.
- No new dependencies, no asset/GLB changes, no change to draw-call or triangle gates.
- Attempt-history changes stay version-safe: records without `observations` load as `[]`; `DATABASE_VERSION` unchanged.
- Fast checks before each commit: `npm run typecheck` and `npx vitest run <touched test files>`. Full `npx vitest run` before Task 5's commit and at the end.

Simplification from the spec: records beyond 32 are evaluated (and can fail the attempt) but not stored or counted.

## Review Focus

1. Learner still holding look-back while the car starts rolling back: a look completed on the commit step counts (window end is inclusive). → Task 4 test `counts a look completed on the commit step`.
2. Seat at its extremes plus head lean: staged glances still complete every mirror. → Task 4 test `staged glances pass at seat extremes for both vehicles`.
3. Indicator flicked on and off (or left↔right) at rest and while moving: no stray records, prompt returns to `null` or the next pending moment. → Task 4 test `cancelled and switched indicators leave no stray records`.
4. R selected while still rolling forward, then rolling back: it is a new reverse because the car moved forward. → Task 4 test `rolling forward makes the next reverse new`.
5. Attempt ends (success or any failure) while a prompt is shown: the HUD checklist clears. → Task 5 test `clears the observation prompt when the attempt ends`.

---

### Task 1: Types, attempt summary and history storage

**Files:**
- Modify: `src/contracts.ts` (types), `src/lessons/attempt.ts`, `src/storage/attempt-history.ts`
- Modify: every test fixture building an `AttemptSummary` literal (typecheck lists them; add `observations: []`)
- Test: `src/lessons/attempt.test.ts`, `src/storage/attempt-history.test.ts`

**Interfaces:**
- Produces (in `src/contracts.ts`):
  ```ts
  export type ObservationTarget = 'mirror-rear' | 'mirror-left' | 'mirror-right'
    | 'shoulder-left' | 'shoulder-right' | 'rear-window';
  export interface ObservationRecord {
    readonly moment: CheckMoment; readonly atS: number;
    readonly side: 'left' | 'right' | null; // null iff moment === 'reverse'
    readonly performed: readonly ObservationTarget[];
    readonly missed: readonly ObservationTarget[];
  }
  ```
  `FailureReason` gains `'missed-observation'`; `AttemptSummary` gains `readonly observations: readonly ObservationRecord[]` (after `nearMisses`).
- Produces (in `src/lessons/attempt.ts`): `AttemptTracker.observations`; `updateAttemptTracker(..., nearMissIds = [], observationRecord: ObservationRecord | null = null)` appends while fewer than `MAX_OBSERVATION_RECORDS` (export the constant from `attempt.ts`); `finishAttempt` copies them.

- [ ] **Step 1: Write failing tests**
  - `attempt.test.ts` `records observation records up to the cap`: 33 updates each with a record → summary has 32, equal to the first 32 in order.
  - `attempt-history.test.ts` `round-trips observations`: append a summary with one reverse record (`side: null`, performed `['mirror-rear']`, missed `['mirror-left','mirror-right','rear-window']`) and one `moving-off` record (`side: 'left'`) → loaded record deep-equals.
  - `loads records without observations as []` for both legacy key sets (base keys, and base + `nearMisses`).
  - `rejects invalid observations`: unknown moment, unknown target, duplicate target, a target in both lists, `side: null` on a non-reverse moment, `side: 'left'` on reverse, negative `atS` → record dropped (same handling as other invalid records in this file).
  - `accepts missed-observation failure reason`.
- [ ] **Step 2: Run** `npx vitest run src/lessons/attempt.test.ts src/storage/attempt-history.test.ts` — expect FAIL (types/fields missing).
- [ ] **Step 3: Implement** the types, tracker field and validation. In `attempt-history.ts` add `'missed-observation'` to `FAILURE_REASONS`, accept a third key set `[...SUMMARY_KEYS_WITH_NEAR_MISSES, 'observations']`, and add `validateObservations(value): ObservationRecord[] | null` next to `validateNearMisses`.
- [ ] **Step 4: Run** `npm run typecheck` (fix fixtures) and the two test files — expect PASS.
- [ ] **Step 5: Commit** `feat(observation): observation records in attempt summary and history (#24)`.

### Task 2: Look geometry and staged glances

**Files:**
- Create: `src/views/look-targets.ts`, `src/views/look-targets.test.ts`
- Modify: `src/views/look.ts`, `src/views/look.test.ts`

**Interfaces:**
- Produces (`look-targets.ts`):
  - `viewDirection(pose: LookPose): Vec3Data` (formula in Global Constraints).
  - `lookPoseToward(eye: Vec3Data, point: Vec3Data): LookPose` (inverse of `viewDirection`).
  - `angleBetween(a: Vec3Data, b: Vec3Data): number` (radians, clamped acos of normalised dot).
  - `type MirrorCentres = Readonly<Record<MirrorId, Vec3Data>>`; `mirrorCentres(mirrors: Readonly<Record<MirrorId, MirrorSpec>>): MirrorCentres` (each `positionM`).
  - `type MirrorLookPoses = Readonly<Record<MirrorId, LookPose>>`; `mirrorLookPoses(eye: Vec3Data, centres: MirrorCentres): MirrorLookPoses`.
- Produces (`look.ts`): `createLookController(mirrors?: MirrorLookPoses)`. Without `mirrors`, behaviour is exactly today's (existing tests unchanged). With `mirrors`, a held glance's target is a stage chosen by the time it has been held (`heldS`, accumulated from `dtS`, reset when the glance changes or is released):
  - `left`: `mirrors.left` while `heldS < 0.8`, then `+110°, 0`.
  - `right`: `mirrors.rear` while `heldS < 0.8`, `mirrors.right` while `< 1.6`, then `−110°, 0`.
  - `back`: unchanged.

- [ ] **Step 1: Write failing tests**
  - `look-targets.test.ts` `viewDirection and lookPoseToward invert`: for yaw ∈ {−150°, −33°, 0, 37°, 100°} × pitch ∈ {−30°, 0, 12°}, `lookPoseToward([0,0,0], viewDirection(p))` ≈ `p` (1e-9).
  - `mirror poses match measured geometry`: for both profiles, with `deriveVehicleAssetContract(profile).mirrors` and `profile.driverEyeLocalM`: rear ≈ yaw −32.7°/pitch +11.9°, left ≈ +37.5°/−8°, right ≈ −59.3°/−5° (±1.5° yaw, ±1.5° pitch).
  - `look.test.ts` `staged right glance visits rear mirror, right mirror, shoulder`: step 1/120 with glance `right` and fixed `mirrors`; at 0.7 s pose within 2° of `mirrors.rear`, at 1.5 s within 2° of `mirrors.right`, at 2.4 s within 2° of −110°.
  - `staged left glance visits left mirror then shoulder` (0.7 s → mirror, 1.6 s → +110°).
  - `releasing mid-stage returns to the free pose`, `switching glance restarts the stage clock`, `back glance is unchanged with mirrors`.
- [ ] **Step 2: Run** `npx vitest run src/views/look-targets.test.ts src/views/look.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** `feat(look): mirror stages in held glances (#24)`.

### Task 3: Look-target detector

**Files:**
- Create: `src/lessons/observation-looks.ts`, `src/lessons/observation-looks.test.ts`

**Interfaces:**
- Consumes: `viewDirection`, `angleBetween`, `MirrorCentres` (Task 2); `ObservationTarget` (Task 1).
- Produces:
  ```ts
  export interface LookSample { readonly lookPose: LookPose; readonly eyeLocal: Vec3Data;
    readonly cockpitView: boolean; }
  export function targetsOn(pose: LookPose, eye: Vec3Data, mirrors: MirrorCentres): ReadonlySet<ObservationTarget>;
  export interface LookTargetState { /* immutable; per-target dwellS, lastCompletedS, previous direction */ }
  export function createLookTargets(mirrors: MirrorCentres): LookTargetState;
  export function stepLookTargets(state: LookTargetState, sample: LookSample, timeS: number, dtS: number): LookTargetState;
  export function lastCompletedS(state: LookTargetState, target: ObservationTarget): number | null;
  ```
  Plus the threshold constants from Global Constraints. Rules: a target's dwell grows by `dtS` on a step where `cockpitView`, the target is in `targetsOn`, and the angular speed (angle between this and the previous step's view direction ÷ `dtS`; 0 on the first step) ≤ `MAX_LOOK_SPEED_RAD_S`; otherwise dwell resets to 0. When dwell ≥ `DWELL_S − 1e-9`, `lastCompletedS = timeS` (refreshed every qualifying step while held). Mirror direction is from `eyeLocal` to the mirror centre.

- [ ] **Step 1: Write failing tests**
  - `targetsOn thresholds`: mirror at 17.5° off-axis on, 18.5° off; yaw 89° no shoulder-left, 90.5° yes; yaw −134° no rear-window, −136° yes; yaw −140° gives both shoulder-right and rear-window.
  - `completes after 0.3 s dwell, not 0.25 s` (36 vs 30 steps of 1/120 on the rear mirror pose).
  - `a 120°/s sweep completes nothing`: sweep yaw +110° → −160° at 120°/s, pitch moving linearly 0→12°→0 to pass through the rear mirror cone too.
  - `chase view completes nothing`: same held pose with `cockpitView: false`.
  - `holding refreshes lastCompletedS`, `deterministic`: two runs of the same 600-step sequence give deep-equal states.
- [ ] **Step 2: Run** `npx vitest run src/lessons/observation-looks.test.ts` — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(observation): look-target detection with dwell and anti-spin (#24)`.

### Task 4: Check moments, verdicts and prompts

**Files:**
- Create: `src/lessons/observation.ts`, `src/lessons/observation.test.ts`

**Interfaces:**
- Consumes: Task 3 detector; Task 1 types; `FailureEvent` from `src/lessons/failure.ts`.
- Produces:
  ```ts
  export interface ObservationSample extends LookSample {
    readonly timeS: number; readonly signedSpeedMps: number;
    readonly gear: Gear; readonly indicator: Indicator; }
  export interface ObservationPrompt { readonly moment: CheckMoment;
    readonly side: 'left' | 'right' | null;
    readonly required: readonly ObservationTarget[]; readonly done: readonly ObservationTarget[]; }
  export interface ObservationState { /* immutable */ }
  export interface ObservationStep { readonly state: ObservationState;
    readonly record: ObservationRecord | null; readonly failure: FailureEvent | null;
    readonly prompt: ObservationPrompt | null; readonly promptChanged: boolean; }
  export function requiredTargets(moment: CheckMoment): readonly ObservationTarget[];
  export function createObservationState(stageId: StageId, mirrors: MirrorCentres): ObservationState;
  export function stepObservation(state: ObservationState, sample: ObservationSample, dtS: number): ObservationStep;
  ```
  `requiredTargets`: reverse → `['mirror-rear','mirror-left','mirror-right','rear-window']`; `moving-off`/`signal-left` with side left → `['mirror-rear','mirror-left','shoulder-left']`; right → `['mirror-rear','mirror-right','shoulder-right']` (for `moving-off` the side comes from the record; give `requiredTargets(moment, side)` that signature if cleaner, used consistently).

  Each step: first `stepLookTargets`, then moment logic. These are the rules from the spec's "Check moments and commit points", in the form the tests pin:
  - **Forward start:** previous `signedSpeed ≤ 0.2` and now `> 0.2`. **Rearward start:** previous `≥ −0.2` and now `< −0.2`.
  - **Reverse due:** no reverse record yet, or `signedSpeed > 0.2` seen since the last reverse record, or consecutive rest (`|v| < 0.1`) since the last reverse record reached 1.5 s.
  - **First move-off:** the first start of the attempt, if forward. A first start that is rearward clears it.
  - **Signal:** an indicator change to `left`/`right` (from anything else) replaces any pending signal with `{side, onS, moving: |v| > 0.2}`. Indicator `off` drops it. Moving signal: commits at `onS + 3 s`, `windowStart = max(onS − 8, lastCommitS)`, moment `signal-<side>`. At-rest signal: consumed by the next start. Forward → merged into the first move-off (`moving-off`, signal side) when that start is the first move-off, else `signal-<side>`. Rearward → replaced by the reverse record if a reverse is due, else `signal-<side>`.
  - **Window:** performed iff `windowStart ≤ lastCompletedS ≤ commitS`, default `windowStart = max(commitS − 8, lastCommitS)`; `lastCommitS` starts at −∞ and is set by every record.
  - **Failure:** `stageId ≥ 3`, moment `reverse`, missed non-empty → `{ reason: 'missed-observation', obstacleId: null }`.
  - **Prompt** (computed each step, `promptChanged` by value comparison with the previous step's): in R with a reverse due and `|v| ≤ 0.2` → reverse; else a pending signal (an at-rest signal before the first move-off is shown as `moving-off` with that side); else first move-off not done and `|v| ≤ 0.2` → `moving-off` left; else `null`. `done` = required targets performed if committed now.

- [ ] **Step 1: Write failing tests** (helper that builds samples and runs N steps):
  - `first move-off needs rear, left mirror, left shoulder`, `only the first forward start is a move-off`.
  - `every new reverse is checked`; `a speed dip and a 1 s pause are one reverse`; `a 1.5 s stop makes the next reverse new`; `rolling forward makes the next reverse new` (R selected at +0.3 m/s, then rolling back).
  - `signal while moving commits after 3 s and counts mirrors 8 s before the signal`.
  - `at-rest signal merges with the first move-off`; `at-rest signal before a due reverse is replaced by the reverse`.
  - `cancelled and switched indicators leave no stray records`.
  - `looks older than 8 s or before the previous commit do not count`; `counts a look completed on the commit step`.
  - `stage 2 missed reverse records but never fails`; `stage 3 missed reverse fails with missed-observation`; `stage 3 missed move-off is a warning only`.
  - `prompt lists required targets and ticks done ones`; `promptChanged only on change`.
  - `deterministic` (two identical runs deep-equal).
  - Integration, real controller: for both profiles with `mirrorLookPoses(profile.driverEyeLocalM, mirrorCentres(contract.mirrors))`, drive `createLookController(mirrors)` at 1/120: hold `right` 2.4 s, release 0.5 s, hold `left` 1.6 s, release 0.5 s, hold `back` 0.8 s, release; eye from `headEyeLocal(eye, seat, pose.yawRad, contract.headClearance)`; then start reversing in stage 3 → record with `missed: []`, no failure. `staged glances pass at seat extremes for both vehicles`: repeat at all four corners of `contract.seatRangeM`.
- [ ] **Step 2: Run** `npx vitest run src/lessons/observation.test.ts` — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat(observation): check moments, verdicts and coach prompts (#24)`.

### Task 5: Wire into the fixed step

**Files:**
- Modify: `src/render/preview.ts` (the app/HUD wiring is Task 6)
- Test: `src/render/preview.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: `PreviewEvents.onObservationPrompt?(prompt: ObservationPrompt | null): void`.

Integration in `preview.ts`:
- `const mirrors = mirrorCentres(prototype.sceneAssets.anchors.mirrors)`; `createLookController(mirrorLookPoses(prototype.sceneAssets.anchors.driverEyeLocalM, mirrors))`, in sandbox too (glances behave the same everywhere).
- Keep the clamped seat in a `seatOffset` variable updated by `setSeatOffset`.
- Lesson mode only: `observation = createObservationState(stageId, mirrors)`. In the step, after `updateFailure` returns no event, call `stepObservation` with `timeS = simulationTime`, `lookPose = lookCurrent`, `eyeLocal = headEyeLocal(anchors.driverEyeLocalM, seatOffset, lookCurrent.yawRad, anchors.headClearance)`, `cockpitView = currentSettings.cameraMode === 'driver'` and the telemetry fields. Pass `record` into the following `updateAttemptTracker` call. On `failure`, finish the attempt as `fail` with it (same pattern as the `updateFailure` branch). Emit `onObservationPrompt(prompt)` when `promptChanged`. Emit `onObservationPrompt(null)` in `completeAttempt`.

- [ ] **Step 1: Write failing tests** in `preview.test.ts`, following its existing lesson-outcome tests:
  - `fails a stage 3 reverse without observation` (drive the fake input to R and reverse with no look input) → outcome `fail`, `failureReason: 'missed-observation'`, `observations[0].moment === 'reverse'`.
  - `stage 2 reverse without observation is recorded, not failed`.
  - `reports observation prompts` (prompt with moment `reverse` after selecting R at rest).
  - `clears the observation prompt when the attempt ends`.
  - `chase camera looks do not count` (settings `cameraMode: 'chase'`, glance held via calibration buttons, then reverse in stage 3 → `missed-observation`).
- [ ] **Step 2: Run** `npx vitest run src/render/preview.test.ts` — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run` — expect PASS (fix any existing lesson tests that now reverse in stage 3+ without looks by giving them looks; never by weakening the rule).
- [ ] **Step 5: Commit** `feat(observation): evaluate checks in the lesson loop (#24)`.

### Task 6: HUD checklist, results recap and messages

**Files:**
- Modify: `src/messages.ts`, `src/ui/hud.ts`, `src/ui/screens.ts`, `src/app.ts`
- Test: `src/ui/ui.test.ts`, `src/app.test.ts`

**Interfaces:**
- Consumes: `ObservationPrompt` (Task 4), `onObservationPrompt` (Task 5).
- Produces: `Hud.updateObservation(prompt: ObservationPrompt | null, guidance: ScenarioDefinition['guidance']): void`. `app.ts` calls it from `onObservationPrompt` with `scenarios[stageId].guidance`, and with `null` when a session ends.

Messages (exact copy):
- Targets: `observationMirrorRear: 'Gương chiếu hậu'`, `observationMirrorLeft: 'Gương trái'`, `observationMirrorRight: 'Gương phải'`, `observationShoulderLeft: 'Ngoái vai trái'`, `observationShoulderRight: 'Ngoái vai phải'`, `observationRearWindow: 'Nhìn kính sau'`.
- Prompts: `observationPromptReverse: 'Quan sát trước khi lùi'`, `observationPromptMoveOff: 'Quan sát trước khi xuất phát'`, `observationPromptSignal: 'Quan sát trước khi chuyển hướng'`, `observationPromptShort: 'Quan sát xung quanh'`.
- Recap: `historyObservation: 'Quan sát'`, `observationMomentReverse: 'Lùi xe lần'` (rendered `Lùi xe lần 2`), `observationMomentMoveOff: 'Xuất phát'`, `observationMomentSignalLeft: 'Xi-nhan trái'`, `observationMomentSignalRight: 'Xi-nhan phải'`.
- Failure: `failureMissedObservation: 'Không quan sát đủ trước khi lùi xe'`, mapped in `FAILURE_MESSAGES`.

HUD: a new `observation-checklist` element after `lesson-strip`, `role="status"`, `aria-live="polite"`, hidden when `prompt === null` or guidance `on-request`. `full`: `"<prompt title>: ✓ Gương chiếu hậu · Gương trái · …"` (✓ prefix only on `done`). `reduced`: `observationPromptShort` only.

Results/history (`summaryRows`): when `observations.length > 0`, one row per record: label = moment label (reverses numbered 1, 2, … in order), value = required targets in order, each `✓ name` or `✗ name`, joined with ` · `. For a `missed-observation` failure, the failure row reads `failureMissedObservation + ': ' + missed names of the last reverse record`.

- [ ] **Step 1: Write failing tests** in `ui.test.ts`: checklist text for `full` with two done targets; `reduced` shows only the short line; `on-request` hidden; `null` hidden. Results rows for a summary with two reverses and a move-off (labels `Lùi xe lần 1`, `Lùi xe lần 2`, `Xuất phát`; ✓/✗ order); the failure row lists the missed names. In `app.test.ts`: `onObservationPrompt` reaches the HUD with the stage's guidance.
- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts src/app.test.ts` — expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run` — expect PASS.
- [ ] **Step 5: Commit** `feat(observation): coach checklist and results recap (#24)`.

### Task 7: Browser lesson driver and end-to-end checks

**Files:**
- Modify: `tests/browser/lesson-driver.ts`, `tests/browser/lesson-completion.spec.ts`

**Interfaces:**
- Consumes: the gamepad look-button calibration steps (`src/ui/calibration.ts`, `LOOK_BUTTON_STEPS`) and staged glances (Task 2).
- Produces: `observe(page)` in `lesson-driver.ts`. It holds look-right 2.6 s, releases 0.5 s, holds look-left 1.8 s, releases 0.5 s, holds look-back 1.0 s, releases 0.5 s, with the brake held. `driveLesson(..., options?: { skipObservation?: boolean })`.

- [ ] **Step 1:** Extend `calibrateThroughUi` to bind look-left, look-right and look-back to free pad buttons (14, 15, 13; not 0, 4, 5, 6 or 7), and to skip recenter and stick. Assert the saved calibration has them.
- [ ] **Step 2:** In `driveLesson`, call `observe` before entering `drive`, and again before resuming after any actor wait or stop of ≥ 1.5 s, unless `skipObservation`.
- [ ] **Step 3:** Add a spec `stage 3 reverse without observation fails` using `skipObservation: true`. It expects a `fail` outcome with `failureReason === 'missed-observation'`. Make `driveLesson` return a fail outcome instead of throwing when the option is set.
- [ ] **Step 4: Run** `npx playwright test tests/browser/lesson-completion.spec.ts --trace off`. Expected: all stages pass for both vehicles, the new spec passes, and every recorded reverse has `missed: []`.
- [ ] **Step 5: Run** `npx playwright test --trace off`. Expected: the full browser suite is green, apart from failures shown to be pre-existing on `main`.
- [ ] **Step 6: Commit** `test(observation): lesson driver performs checks; missed-check failure spec (#24)`.
