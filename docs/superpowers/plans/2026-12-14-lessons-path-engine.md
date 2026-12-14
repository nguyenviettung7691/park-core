# Lessons path engine (#84) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lessons carry their own time of day, weather and strictness tier; the existing five are renumbered 1, 2, 4, 6, 9 with one-way conversion of saved progress and attempt history.

**Architecture:** A tier table (`src/lessons/strictness.ts`) feeds observation judging, parking heading tolerance and actor rules. One ordered list (`src/lessons/stage-ids.ts`) replaces every hard-coded `[1..5]`. Conversion lives next to each store (progress save version 2, IndexedDB version 3) using one shared legacy map.

**Tech Stack:** TypeScript, Vite, Vitest (+ fake-indexeddb), Playwright, Three.js.

**Spec:** `docs/superpowers/specs/2026-12-14-lessons-path-design.md` (sub-issue #84 = delivery step 1).

## Global Constraints

- Tiers: easy = look window none (since last commit), missed reverse never fails, heading 8°, actors `'coach'`; medium = 15 s, fails, 6°, `'realistic'`; hard = 8 s, fails, 5°, `'realistic'`.
- Look dwell 0.3 s, look-speed cap, `SIGNAL_GRACE_S` and `stationaryDwellS` stay unchanged on every tier.
- Legacy map old→new: 1→1, 2→2, 3→4, 4→6, 5→9. `STAGE_IDS = [1, 2, 4, 6, 9]` in this sub-issue.
- Per lesson (new id): 1 daytime·clear·easy·full; 2 noon·clear·easy·full; 4 afternoon·light-rain·easy·full; 6 night·clear·medium·reduced; 9 sunset·storm·hard·on-request.
- Unlocked = every completed lesson + the first not-completed lesson in `STAGE_IDS` order. Only completions are stored.
- Stage title texts use the new number: `Giai đoạn 4 — Lề đường: đỗ song song`, `Giai đoạn 6 — …`, `Giai đoạn 9 — …`.
- Briefing eyebrow: `${vi.briefingEyebrow} ${stageId} / ${last of STAGE_IDS}` (reads "… 9 / 9" on the last lesson now and after #85/#86).
- `LESSON_CONDITIONS` stays for the benchmark only.
- Before the PR: `npm run typecheck`, `npm test`, `npm run test:affected`; the PR gets the `full-tests` label (broad change).

## Review Focus

1. A v2 progress save loaded again is not remapped a second time ({4} stays {4}, not {6}). → Task 5 test.
2. A v2 save with gaps is valid: `[1, 2, 4]` gives unlocked `[1, 2, 4, 6]` (6 is the first not-completed id in `STAGE_IDS`; 3 does not exist until #85). → Task 5 test.
3. History DB opened from version 1 runs both migrations in order (curbTouches added, stageId remapped). → Task 6 test.
4. Easy tier: a look made long before still counts at the first move-off, but a look made before a committed reverse does not count for the next reverse. → Task 2 test.
5. Rain grip on lessons 4 (0.75) and 9 (0.55) may break the scripted browser driver in `lesson-completion.spec.ts`. → Task 7 runs that spec for both vehicles.

---

### Task 1: Strictness tiers and per-lesson conditions on scenarios

**Files:**
- Create: `src/lessons/strictness.ts`, `src/lessons/strictness.test.ts`
- Modify: `src/contracts.ts` (ScenarioDefinition), `src/lessons/scenarios.ts`, `src/lessons/scenarios.test.ts`

**Interfaces:**
- Produces: `type Strictness = 'easy' | 'medium' | 'hard'` (in `contracts.ts`); `ScenarioDefinition.conditions: Conditions`, `ScenarioDefinition.strictness: Strictness`.
- Produces: `interface StrictnessRules { readonly lookWindowS: number | null; readonly failOnMissedReverse: boolean; readonly headingToleranceRad: number; readonly actorRules: ActorRules }` and `const STRICTNESS: Readonly<Record<Strictness, StrictnessRules>>` from `src/lessons/strictness.ts`.

- [ ] **Step 1: Write failing tests**
  - `strictness.test.ts › 'pins the tier table'`: `STRICTNESS.easy` equals `{ lookWindowS: null, failOnMissedReverse: false, headingToleranceRad: 8°, actorRules: 'coach' }`; medium `{ 15, true, 6°, 'realistic' }`; hard `{ 8, true, 5°, 'realistic' }` (degrees as `n * Math.PI / 180`, `toBeCloseTo`). Also `STRICTNESS.hard.lookWindowS === WINDOW_S`.
  - `scenarios.test.ts › 'every scenario target uses its tier heading tolerance'`: for every scenario, `target.headingToleranceRad` ≈ `STRICTNESS[s.strictness].headingToleranceRad`.
  - `scenarios.test.ts › 'pins conditions, tier and guidance per lesson'`: table over current keys 1–5 (old numbering, renumbered in Task 4): 1 daytime/clear/easy/full, 2 noon/clear/easy/full, 3 afternoon/light-rain/easy/full, 4 night/clear/medium/reduced, 5 sunset/storm/hard/on-request.
- [ ] **Step 2:** `npx vitest run src/lessons/strictness.test.ts src/lessons/scenarios.test.ts` → FAIL (module/fields missing).
- [ ] **Step 3: Implement.** Add the types and table. In `scenarios.ts`, give `target()` a `strictness: Strictness` parameter that sets `headingToleranceRad` from `STRICTNESS`, and add `conditions`/`strictness` to each scenario per the table.
- [ ] **Step 4:** Same command → PASS; `npm run typecheck` → clean (fix any test fixtures building a `ScenarioDefinition` by hand).
- [ ] **Step 5: Commit** `feat(lessons): strictness tiers and per-lesson conditions (#84)`.

### Task 2: Observation and actors follow the tier

**Files:**
- Modify: `src/lessons/observation.ts`, `src/lessons/observation.test.ts`, `src/render/preview.ts` (createObservationState call), `src/world/actors.ts`, `src/world/actors.test.ts`, `src/world/actor-schedules.ts`

**Interfaces:**
- Consumes: `STRICTNESS`, `StrictnessRules` (Task 1).
- Produces: `createObservationState(rules: Pick<StrictnessRules, 'lookWindowS' | 'failOnMissedReverse'>, mirrors: MirrorCentres): ObservationState` (the state stores `rules` instead of `stageId`); `rulesForScenario(scenario: ScenarioDefinition): ActorRules` replacing `rulesForStage`. `ENFORCE_FROM_STAGE` is removed; `WINDOW_S` stays exported (= hard tier window).

- [ ] **Step 1: Write failing tests** in `observation.test.ts` (convert existing `stageId` arguments to `STRICTNESS.hard`/`.easy` so today's cases keep their meaning; replace the `ENFORCE_FROM_STAGE` constant assertion):
  - `'easy: a look 30 s before the first move-off still counts'` → record `missed: []`.
  - `'easy: a look before a committed reverse does not count for the next reverse'` → second reverse record lists the target as missed.
  - `'easy: a missed reverse check records but does not fail'` → `failure === null`, `record.missed.length > 0`.
  - `'medium: a look 12 s before reverse counts, 16 s does not'`.
  - `'medium/hard: a missed reverse check fails with missed-observation'`.
  - `'the coach prompt uses the tier window'`: easy prompt shows a 30 s-old look as done; hard does not.
  - `actors.test.ts › 'coach rules on the easy tier only'`: `rulesForScenario` over all scenarios equals `'coach'` iff `strictness === 'easy'`.
- [ ] **Step 2:** `npx vitest run src/lessons/observation.test.ts src/world/actors.test.ts` → FAIL.
- [ ] **Step 3: Implement.** Window start = `lookWindowS === null ? floorS : Math.max(commitS - lookWindowS, floorS)` for both default and moving-signal windows; failure when `rules.failOnMissedReverse && missed.length > 0` on a reverse. `preview.ts` passes `STRICTNESS[mode.scenario.strictness]`; `actor-schedules.ts` calls `rulesForScenario(mode.scenario)`.
- [ ] **Step 4:** Same command → PASS; `npx vitest run src/render src/world src/app-observation.test.ts` → PASS; typecheck clean.
- [ ] **Step 5: Commit** `feat(lessons): look window, reverse enforcement and coached actors by tier (#84)`.

### Task 3: Lessons run in their own conditions; briefing shows them

**Files:**
- Create: `src/ui/condition-labels.ts` (move `TIME_NAMES` / `WEATHER_NAMES` out of `main-menu.ts`, exported)
- Modify: `src/app.ts` (~line 583), `src/ui/main-menu.ts`, `src/ui/session-prepare.ts`, `src/ui/session-prepare.test.ts`, `src/app.test.ts`

**Interfaces:**
- Consumes: `scenario.conditions` (Task 1).
- Produces: `TIME_NAMES`, `WEATHER_NAMES` from `src/ui/condition-labels.ts`.

- [ ] **Step 1: Write failing tests**
  - `session-prepare.test.ts › 'briefing shows the lesson time of day and weather'`: for lesson 4 (old id 3 until Task 4 — use `scenarios[x].conditions` so the test survives renumbering) the `.briefing-meta` contains `vi.timeAfternoon` and `vi.weatherLightRain`.
  - `app.test.ts`: the preview opened for a lesson receives `conditions` equal to that scenario's `conditions`; free drive still receives `selectedConditions` (extend the existing conditions test in that file).
- [ ] **Step 2:** `npx vitest run src/ui/session-prepare.test.ts src/app.test.ts` → FAIL.
- [ ] **Step 3: Implement.** App passes `mode.scenario.conditions` for lessons (update the comment). Briefing adds two chips in `.briefing-meta` after the vehicle chip, using the existing chip style and `prepareIcon` if a fitting icon exists, else text only.
- [ ] **Step 4:** Same command → PASS; typecheck clean.
- [ ] **Step 5: Commit** `feat(lessons): lessons run in their own time and weather (#84)`.

### Task 4: Renumber to 1, 2, 4, 6, 9 with one lesson list

**Files:**
- Create: `src/lessons/stage-ids.ts`, `src/lessons/stage-ids.test.ts`
- Modify: `src/contracts.ts` (`StageId = 1 | 2 | 4 | 6 | 9`), `src/lessons/scenarios.ts` (keys and `stageId` fields), `src/messages.ts` (rename `stage`, `goal`, `menuStageTag`, `menuStageCaption`, `menuArtLabel` keys 3→4, 4→6, 5→9 and the "Giai đoạn" numbers), `src/ui/lesson-illustrations.ts` (switch cases), `src/ui/main-menu.ts` (`STAGES` → `STAGE_IDS`; `pad` must still give `01`…`09`), `src/ui/session-prepare.ts` (eyebrow), `src/storage/persistence.ts` and `src/storage/attempt-history.ts` (use `STAGE_IDS`/`isStageId`; conversion comes in Tasks 5–6), every unit test and browser file that names stage 3, 4 or 5: `src/**/*.test.ts` hits from `grep -rln "stageId\|stage[1-5]\b" src`, `tests/browser/lesson-completion.spec.ts`, `tests/browser/lesson-driver.ts` (`stageId === 4` → `6`), `tests/browser/lesson-driver-timing.spec.ts` (fixture stage 3 → 4), `tests/browser/phase-7.spec.ts`, `tests/browser/fixtures/phase-8.ts`.

**Interfaces:**
- Produces: `STAGE_IDS: readonly StageId[]` (`[1, 2, 4, 6, 9]`), `isStageId(value: unknown): value is StageId`, `LEGACY_STAGE_MAP: Readonly<Record<1 | 2 | 3 | 4 | 5, StageId>>`, `nextStageId(id: StageId): StageId | null` — all from `src/lessons/stage-ids.ts`.

- [ ] **Step 1: Write failing tests** in `stage-ids.test.ts`: `STAGE_IDS` equals `[1, 2, 4, 6, 9]` and equals the sorted numeric keys of `scenarios`; each scenario's `stageId` equals its key; `LEGACY_STAGE_MAP` equals `{1:1, 2:2, 3:4, 4:6, 5:9}`; `isStageId(3) === false`, `isStageId(9) === true`; `nextStageId(2) === 4`, `nextStageId(9) === null`. Update `scenarios.test.ts`'s per-lesson table (Task 1) to the new keys.
- [ ] **Step 2:** `npx vitest run src/lessons/stage-ids.test.ts` → FAIL.
- [ ] **Step 3: Implement** the module and the renumbering across the listed files. In `lesson-completion.spec.ts` drive `STAGE_IDS`, and replace the `stageId + 1` / `+ 2` / `=== 5` / `toHaveCount(5)` unlock assertions with `nextStageId` and `STAGE_IDS.length`. In `main-menu.test.ts`, assert the cards render in `STAGE_IDS` order with codes `01 02 04 06 09`.
- [ ] **Step 4:** `npm run typecheck` → clean; `npm test` → all PASS. Interim rule until Task 5: the progress validator accepts a prefix of `STAGE_IDS` (was `1…n`); update persistence test ids to match.
- [ ] **Step 5: Commit** `refactor(lessons): renumber lessons to 1, 2, 4, 6, 9 with one lesson list (#84)`.

### Task 5: Progress save version 2 and the new unlock rule

**Files:**
- Modify: `src/contracts.ts` (`ProgressSaveV1` → `ProgressSave` with `version: 2`; update its importers), `src/storage/persistence.ts`, `src/storage/persistence.test.ts` (or the existing test file covering `unlockedStages`)

**Interfaces:**
- Consumes: `STAGE_IDS`, `isStageId`, `LEGACY_STAGE_MAP` (Task 4).
- Produces: `unlockedStages(progress: ProgressSave): readonly StageId[]` (new rule, `STAGE_IDS` order); `recordStageSuccess` unchanged signature. Storage key `park-core.progress.v1` is kept.

- [ ] **Step 1: Write failing tests**
  - `'converts a version 1 save: [1, 2, 3] → [1, 2, 4], other fields kept'` and `[1..5] → [1, 2, 4, 6, 9]`.
  - `'a version 1 save that was invalid under v1 rules (gaps, unknown ids, duplicates) loads as default'`.
  - `'a version 2 save is not remapped: [4] stays [4]'` (Review Focus 1).
  - `'unlocked = completed + first not-completed'`: `[]` → `[1]`; `[1, 2, 4]` → `[1, 2, 4, 6]` (Review Focus 2); all → `STAGE_IDS`.
  - `'version 2 rejects unknown ids and duplicates, accepts gaps'`.
  - `'recordStageSuccess on a locked lesson is a no-op; on the open one appends in STAGE_IDS order'`.
  - `'saving writes version 2'`.
- [ ] **Step 2:** `npx vitest run src/storage` → FAIL.
- [ ] **Step 3: Implement.** Parse v1 with today's rules (contiguous 1…n), then map through `LEGACY_STAGE_MAP` and return a v2 object; parse v2 with `isStageId` + unique.
- [ ] **Step 4:** `npx vitest run src/storage` → PASS; `npm run typecheck` → clean.
- [ ] **Step 5: Commit** `feat(storage): progress save v2 converts old lesson numbers; unlock next unfinished (#84)`.

### Task 6: Attempt history database version 3

**Files:**
- Modify: `src/storage/attempt-history.ts`, `src/storage/attempt-history.test.ts`

**Interfaces:**
- Consumes: `LEGACY_STAGE_MAP`, `STAGE_IDS` (Task 4).
- Produces: `DATABASE_VERSION = 3`; `migrateV2ToV3(store)` beside `migrateV1ToV2`, run when `oldVersion < 3`.

- [ ] **Step 1: Write failing tests** (fake-indexeddb, modelled on `'migrates v1 records to v2 …'`):
  - `'migrates v2 records to v3 by remapping stageId 3→4, 4→6, 5→9'`.
  - `'migrates a v1 database through v2 and v3'` (curbTouches 0 and remapped id; Review Focus 3).
  - `'leaves a record with an unknown legacy stageId untouched (it then fails validation as today)'`.
- [ ] **Step 2:** `npx vitest run src/storage/attempt-history.test.ts` → FAIL.
- [ ] **Step 3: Implement** the cursor migration (same guards as `migrateV1ToV2`).
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5: Commit** `feat(storage): attempt history v3 converts old lesson numbers (#84)`.

### Task 7: Verify, screenshot, PR

- [ ] **Step 1:** `npm run typecheck` and `npm test` → clean / all PASS.
- [ ] **Step 2:** `npx playwright test tests/browser/lesson-completion.spec.ts --trace off` → PASS for both vehicles on all five lessons (Review Focus 5). If rain grip breaks the scripted driver on 4 or 9, fix the driver's speed/route, not the lesson.
- [ ] **Step 3:** `npm run test:affected` → PASS.
- [ ] **Step 4:** Screenshot the main menu (cards 01 02 04 06 09) and the lesson 4 briefing (time/weather chips) into `docs/images/lessons-path/`.
- [ ] **Step 5:** Push `claude/58-lessons-path-engine`, open a draft PR "Lessons path: engine for 9 lessons" with "Closes #84 · Part of #58", screenshots embedded, label `full-tests`.
