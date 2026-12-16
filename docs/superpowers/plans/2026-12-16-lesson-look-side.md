# Lesson Look-Check Side Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The look-check panel and the lesson result use the lesson's own side (right on lessons 3, 4, 5, 7, 8, 9) when no indicator is on, so they agree (#93).

**Architecture:** A pure `lessonSide(scenario)` in `src/lessons/lesson-direction.ts` derives the side from the lesson's indicator checkpoint, else geometry. The observation state carries a `defaultSide` that replaces the two hardcoded `'left'` defaults; `preview.ts` passes it in.

**Tech Stack:** TypeScript, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-lesson-look-side-design.md`

## Global Constraints

- Lessons with no side (1, 2, 6) keep `'left'`: no behaviour change there.
- An active indicator always overrides the default side.
- Reverse checks (`side: null`, all mirrors + rear window) are unchanged.
- Actor `side`/`checkMoment` metadata in `scenarios.ts` is not touched.
- Before the PR run `npm run test:affected` (AGENTS.md).

## Review Focus

- Learner on lesson 3 turns the indicator **left** before moving off: the prompt and record must say left (indicator wins over default). → Task 2 test.
- Learner on a right-side lesson moves off with no indicator: record side is right, missed targets are the right mirror/shoulder. → Task 2 test.
- Lesson 9 (no indicator checkpoint) must still get `right` via geometry. → Task 1 test.
- A scenario whose target is directly ahead/behind (lateral < 0.01 m) returns `null`, not a throw. → Task 1 test (lessons 1, 2, 6).
- Saved attempt records from before the fix (side `'left'` on lesson 3) still render in history — no schema change, nothing to test beyond the existing storage tests passing.

---

### Task 1: `lessonSide`

**Files:**
- Modify: `src/lessons/lesson-direction.ts`
- Test: `src/lessons/lesson-direction.test.ts`

**Interfaces:**
- Produces: `export function lessonSide(scenario: ScenarioDefinition): 'left' | 'right' | null`

- [ ] **Step 1: Write the failing tests** in a new `describe('lessonSide', ...)`:
  - `it('gives right to lessons 3, 4, 5, 7, 8 and 9 and no side to 1, 2 and 6')`: loop `STAGE_IDS`, expect `'right'` for `[3, 4, 5, 7, 8, 9]`, else `null` (message `stage ${id}`).
  - `it('reads the indicator checkpoint before geometry')`: take `scenarios[3]`, replace its `{ kind: 'indicator', value: 'right' }` checkpoint with `value: 'left'`; expect `'left'`.
  - `it('falls back to geometry without an indicator checkpoint')`: `scenarios[3]` with every `indicator` checkpoint filtered out → `'right'`.

- [ ] **Step 2: Run** `npx vitest run src/lessons/lesson-direction.test.ts` — Expected: FAIL, `lessonSide` is not exported.

- [ ] **Step 3: Implement `lessonSide`** next to `lessonGear`: first `indicator` checkpoint whose value is `'left'`/`'right'` in step order wins; otherwise `frameOffset(headingFrame(spawn.yawRad), spawn.positionM, region.centerM).lateralM` using `scenario.spawnByVehicle.sedan` and `scenario.target.region`; `> 0.01` → `'right'`, `< -0.01` → `'left'`, else `null`. Doc comment in the style of `lessonGear`.

- [ ] **Step 4: Run** the same command — Expected: PASS.

- [ ] **Step 5: Commit** `feat(lessons): lessonSide derives each lesson's look-check side (#93)`.

### Task 2: Observation default side, wired from the lesson

**Files:**
- Modify: `src/lessons/observation.ts`, `src/render/preview.ts:446`
- Test: `src/lessons/observation.test.ts`

**Interfaces:**
- Consumes: `lessonSide` from Task 1.
- Produces: `createObservationState(rules: ObservationRules, mirrors: MirrorCentres, defaultSide: 'left' | 'right' = 'left'): ObservationState`; `ObservationState` gains `readonly defaultSide: 'left' | 'right'`.

- [ ] **Step 1: Write the failing tests.** Give the test helper `run` an optional 4th parameter `defaultSide: 'left' | 'right' = 'left'` passed to `createObservationState`. New `describe('lesson default side', ...)`:
  - `it('a right-side lesson prompts the right side before any indicator')`: `run([{ s: 0.2 }], STRICTNESS.hard, mirrors, 'right')`; prompt at 0.1 s equals `{ moment: 'moving-off', side: 'right', required: ['mirror-rear', 'mirror-right', 'shoulder-right'], done: [] }`.
  - `it('an unsignalled move-off records the lesson side')`: `run([{ s: 0.2 }, ...looks(REAR, RIGHT, SH_RIGHT), { s: 0.5, v: 0.5 }], STRICTNESS.hard, mirrors, 'right')`; record matches `{ moment: 'moving-off', side: 'right', performed: ['mirror-rear', 'mirror-right', 'shoulder-right'], missed: [] }`.
  - `it('the indicator overrides the lesson side')`: default `'right'`, segments `[{ s: 0.2 }, { s: 0.5, ind: 'left' }, { s: 0.5, v: 0.5 }]`; prompt at 0.5 s has `side: 'left'`, record has `side: 'left'`.
  - `it('lesson 3 prompt and record list the same targets')`: default `lessonSide(scenarios[3])!`, segments `[{ s: 0.2 }, ...looks(REAR, RIGHT, SH_RIGHT), { s: 0.5, v: 0.5 }]`; the prompt's `required` at 0.1 s equals `[...record.performed, ...record.missed]` of the single record and both have `side: 'right'`.

- [ ] **Step 2: Run** `npx vitest run src/lessons/observation.test.ts` — Expected: the four new tests FAIL (side `'left'`); existing tests pass.

- [ ] **Step 3: Implement.** Store `defaultSide` on the state (and carry it through the returned state). In `stepObservation` replace `const side = sample.indicator === 'off' ? 'left' : sample.indicator` with `state.defaultSide`, and the pending prompt's `side: 'left'` with `side: state.defaultSide`. Update the `requiredTargets` doc comment ("left when null" stays true for its own default). In `preview.ts` pass `lessonSide(mode.scenario) ?? 'left'` as the third argument.

- [ ] **Step 4: Run** `npx vitest run src/lessons src/render/preview.test.ts src/ui` — Expected: PASS.

- [ ] **Step 5: Commit** `fix(lessons): look check uses the lesson's side before the indicator is on (#93)`.

### Task 3: Verify and ship

- [ ] **Step 1:** `npx tsc --noEmit` — Expected: no errors.
- [ ] **Step 2:** `npm run test:affected` — Expected: all pass.
- [ ] **Step 3:** Push the branch and open a draft PR `Fix #93: look check uses the lesson's side`, body referencing the spec and `Closes #93`.
