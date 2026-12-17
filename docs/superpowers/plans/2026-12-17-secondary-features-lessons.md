# Secondary features in the lessons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lessons ask the learner to buckle up, use hazards in harsh weather and switch the engine off when parked, as extra checklist items inside existing steps (issue #98, task 2 of #90).

**Architecture:** Three new `Checkpoint` kinds (`seatbelt`, `hazard`, `ignition`) read the Task 1 telemetry, beside `parking-brake`. Scenario step data gains the requirements; instruction texts name the keys. Lesson *success* stays decided by the parking check (`parking.ts`), exactly as for the existing indicator/gear items: the steps are the coaching checklist, and the alternative region still skips a step.

**Tech Stack:** TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-secondary-features-lessons-design.md` (state: `2026-12-17-secondary-features-state-design.md`)

## Global Constraints
- Lessons still start with ignition ON, belt off, hazard off (rig `settle`, #96).
- Keys B / H / I (provisional until task 3). No headlight/wiper requirements.
- UI copy is Vietnamese in `src/messages.ts`; labels name the key, like `checkItemAcknowledge` ("Nhấn F xác nhận").
- Files are CRLF; edit with CRLF-aware tools. Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Browser specs wait on app state via `tests/browser/frames.ts`; run `npm run test:affected` before the PR; do not run the full browser suite by default.

## Review Focus
1. Learner never presses B but reaches the target: the first step skips through the alternative region and the lesson still succeeds (success is parking-based). Pinned in Task 1.
2. Ignition off at the finish must not block success: `evaluateParking` does not read ignition. Pinned in Task 1.
3. Checklist labels exist for both values of each new checkpoint (on/off), not only the ones lessons use. Pinned in Task 1.
4. Lesson 9 has no `set-parallel` step: hazard goes on its `adapt-position` step (ruling in ledger). Pinned in Task 2.
5. Retry / restart resets belt, hazard and ignition (rig `settle`, #96): the first step is unmet again on a retry. Covered by #96's settle test; Task 2 adds nothing.

---

### Task 1: Checkpoint kinds, checks and labels

**Files:**
- Modify: `src/contracts.ts` (`Checkpoint` union), `src/lessons/checkpoints.ts` (`checkpointSatisfied`), `src/lessons/checklist.ts` (`checkpointLabel`), `src/messages.ts`
- Test: `src/lessons/checkpoints.test.ts`, `src/lessons/checklist.test.ts`, `src/lessons/parking.test.ts`

**Interfaces:**
- Produces: `Checkpoint` members `{ kind: 'seatbelt'; buckled: boolean }`, `{ kind: 'hazard'; on: boolean }`, `{ kind: 'ignition'; on: boolean }`; message keys `checkItemSeatbeltOn` "Thắt dây an toàn (B)", `checkItemSeatbeltOff` "Tháo dây an toàn (B)", `checkItemHazardOn` "Bật đèn khẩn cấp (H)", `checkItemHazardOff` "Tắt đèn khẩn cấp (H)", `checkItemIgnitionOn` "Khởi động động cơ (I)", `checkItemIgnitionOff` "Tắt động cơ (I)".

- [ ] **Step 1: Write the failing tests.**
  - `checkpoints.test.ts`: `checkpointSatisfied` for each new kind is true exactly when `telemetry.seatbelt === buckled`, `.hazard === on`, `.ignition === on` (both values, via `telemetry({ seatbelt, hazard, ignition })`). A step requiring `{kind:'seatbelt',buckled:true}` stays on the step with the belt off and advances once buckled. A step requiring the belt with the car inside its `alternativeRegionId` still advances (Review Focus 1).
  - `checklist.test.ts`: `checkpointLabel` returns the six keys above for the six value combinations; a current step with `seatbelt` shows `done:false` then `done:true` as telemetry changes.
  - `parking.test.ts`: a pose that is otherwise eligible stays eligible and completes with `ignition: false` (Review Focus 2).
- [ ] **Step 2: Run** `npx vitest run src/lessons` — Expected: FAIL (type errors/unknown kinds/missing keys).
- [ ] **Step 3: Implement** the three union members; `checkpointSatisfied` cases comparing to the telemetry fields; `checkpointLabel` cases (`checkpoint.buckled ? 'checkItemSeatbeltOn' : 'checkItemSeatbeltOff'`, etc.); the six messages. Run `npx tsc --noEmit` and fix any exhaustive-switch errors it reports elsewhere.
- [ ] **Step 4: Run** `npx vitest run src/lessons && npx tsc --noEmit` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(#98): seatbelt, hazard and ignition lesson checkpoints`.

### Task 2: Lesson data and instruction text

**Files:**
- Modify: `src/lessons/scenarios.ts`, `src/messages.ts`
- Test: `src/lessons/scenarios.test.ts`

**Interfaces:**
- Consumes: Task 1 checkpoint kinds and keys.
- Produces: scenario steps as the spec lists; new message key `lessonSetParallelHazard`; changed texts for `lessonSurveySpace`, `lessonSignalRight`, `lessonAssessPillars`, `lessonRecallApproach` (first steps), `lessonSecureVehicle`, `lessonPullIntoLayBy`, `lessonEnterAngledBay`, `lessonAlignAtKerb`, `lessonAlignInBay`, `lessonCorrectAlignment`, `lessonPauseAndCheck`, `lessonReverseAndAlign`, `lessonReverseIntoBay` (final steps), `lessonAdaptPosition` (stage 9 hazard).

- [ ] **Step 1: Write the failing tests** in `scenarios.test.ts`, over `scenarios` for stages 1-9: the first step requires `{kind:'seatbelt',buckled:true}`; the last step requires `{kind:'ignition',on:false}` (and still `gear P` and `parking-brake applied`); stages 5 and 8 `set-parallel` and stage 9 `adapt-position` require `{kind:'hazard',on:true}` and the last step of 5, 8, 9 requires `{kind:'hazard',on:false}`; no other lesson requires a hazard; every step's `instructionKey` texts for these steps mention the key letter (`B`, `I`, `H` respectively).
- [ ] **Step 2: Run** `npx vitest run src/lessons/scenarios.test.ts` — Expected: FAIL on the new assertions.
- [ ] **Step 3: Implement** the data: add the seatbelt requirement to each lesson's first step; ignition-off after the brake requirement in each final step (stage 1 `secure-vehicle`; 2 `reverse-and-secure`; 3 `enter-and-secure`; 4, 5, 8 `align-and-secure`; 6 `check-clearance`; 7 `turn-in-and-secure`; 9 `reverse-and-align`); hazard as above (stages 5 and 8 `set-parallel` use `lessonSetParallelHazard`: "Bật đèn khẩn cấp (H), chọn vị trí bắt đầu cạnh ô, giữ khoảng cách an toàn."). First-step texts gain a leading "Thắt dây an toàn (B), " clause; final-step texts gain ", rồi tắt động cơ (I)" (texts that do not end with a P instruction get "Cuối cùng, tắt động cơ (I)." appended); stage 9's `lessonAdaptPosition` gains "Bật đèn khẩn cấp (H) trong thời tiết xấu."; stages 5, 8, 9 final texts also say to turn the hazard off (H).
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit` — Expected: full unit suite PASS (fix any test that pinned the old wording or step data).
- [ ] **Step 5: Commit** `feat(#98): lessons require seatbelt, hazard and ignition`.

### Task 3: Browser lesson driver, docs, PR

**Files:**
- Modify: `tests/browser/lesson-driver.ts`, `docs/` entry only if lessons are documented there (grep `docs/` for "xi-nhan phải" or lesson steps; update the lesson table if one exists)
- Test: `tests/browser/lesson-completion.spec.ts` (existing, driven by the driver)

**Interfaces:**
- Consumes: Task 2 step data (the driver reads `scenario.steps[...].required`).

- [ ] **Step 1: Teach the driver** in the `prepare` phase: press `KeyB` while the current step requires `seatbelt buckled` and `tel.seatbelt` is false; `KeyH` while a step requires `hazard on` and `tel.hazard` is false; in the final secure phase press `KeyH` to turn the hazard off (when `tel.hazard`) and `KeyI` once P and the brake are set (when `tel.ignition`), using the existing `press(code, now)` helper.
- [ ] **Step 2: Run** `npx playwright test lesson-completion --trace off --grep "stage 1|stage 5|stage 8"` — Expected: PASS, with the checklist reaching its last step in each.
- [ ] **Step 3: Run** `npm run test:affected` — Expected: exit 0.
- [ ] **Step 4: Commit, push, open a draft PR** "Secondary features: lesson requirements (#98)" with body "Closes #98 · Part of #90", noting that success stays parking-based and that gamepad learners cannot tick the new items until task 3; bind it with the ccd_pr tools.
