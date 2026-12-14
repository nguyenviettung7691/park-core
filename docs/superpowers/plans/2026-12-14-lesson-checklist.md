# Lesson Checklist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the HUD lesson card's progress bars with a step list (done / current / upcoming) whose current step shows live sub-items, one per requirement.

**Architecture:** A pure helper `lessonChecklist()` in `src/lessons/checklist.ts` derives a view model from the scenario, the lesson runtime and the latest telemetry, reusing `checkpointSatisfied` from `checkpoints.ts`. The HUD keeps the last lesson runtime and last telemetry and re-renders the coach card from both `updateLesson()` and `update()`; `keyedContent` keeps the DOM unchanged unless a tick flips. No change to `LessonRuntime`, step advancement or the `Hud` interface.

**Tech Stack:** TypeScript, Vitest (jsdom), Playwright, plain DOM + `src/style.css`.

**Spec:** `docs/superpowers/specs/2026-12-14-lesson-checklist-design.md`

## Global Constraints

- All UI copy is Vietnamese and lives in `src/messages.ts` (`vi`); keys are `MessageKey`.
- `on-request` guidance shows step titles and ticks only: no sub-items, no instruction sentence.
- The card is display-only (pointer lock): no buttons, no focusable elements.
- Do not change `LessonRuntime`, `advanceLesson` behaviour, or the `Hud` interface.
- Before the PR run `npm run test:affected`; any new browser spec goes in `tests/browser/affected-map.json`.

## Review Focus

- **Stopped sub-item vs dwell:** the HUD only receives the runtime on visible changes, so `stepDwellS` is stale. The checklist evaluates `stopped` as "speed below threshold" (dwell treated as met); the step then advances ~0.5 s later. Pinned by `checklist.test.ts › stopped ticks on speed alone`.
- **Taller card overlapping other HUD panels** (observation chips, telemetry, overhead inset) at the smallest supported viewport. Pinned by the existing non-overlap assertions in `tests/browser/phase-7.spec.ts`, run in Task 3.
- **Telemetry arrives before the first lesson update / after the lesson ends** (null lesson, null telemetry): card must render free-drive or nothing, never throw. Pinned by `ui.test.ts › lesson checklist tolerates missing telemetry`.
- **Last step finished** (`stepIndex === steps.length`): every row done, no current row, no crash. Pinned by `checklist.test.ts › all steps done after the last step`.
- **Per-frame re-render cost:** `update()` runs every frame; the coach key must only change when a tick flips. Pinned by `ui.test.ts › coach DOM is reused when ticks do not change`.

---

### Task 1: Short step titles

**Files:**
- Modify: `src/contracts.ts` (`LessonStep`)
- Modify: `src/messages.ts` (new `stepTitle*` keys)
- Modify: `src/lessons/scenarios.ts` (`step()` helper + every step)
- Test: `src/lessons/scenarios.test.ts`

**Interfaces:**
- Produces: `LessonStep.titleKey: MessageKey` (required). `step(id, titleKey, instructionKey, highlightId, required, alternativeRegionId?)` — `titleKey` is the new 2nd argument.

- [ ] **Step 1: Write the failing test** in `scenarios.test.ts`:

```ts
it('every step has a short, non-empty title', () => {
  for (const scenario of Object.values(scenarios)) {
    for (const step of scenario.steps) {
      const title = messages[step.titleKey];
      expect(title, step.id).toBeTruthy();
      expect(title.length, step.id).toBeLessThanOrEqual(32);
    }
  }
});
```

- [ ] **Step 2: Run** `npx vitest run src/lessons/scenarios.test.ts` — expect FAIL (type error / undefined title).

- [ ] **Step 3: Implement.** Add `readonly titleKey: MessageKey` after `id` in `LessonStep`. Add these keys to `vi` next to the `lesson*` instruction keys, and pass them in `scenarios.ts`:

| Key | Text | Steps |
|---|---|---|
| `stepTitleSurveySpace` | Quan sát ô đỗ | 1 `survey-space` |
| `stepTitleSelectDrive` | Cài số D và xuất phát | 1 `select-drive` |
| `stepTitleEnterAndSecure` | Vào ô và cố định xe | 1 `secure-vehicle` |
| `stepTitleApproachStart` | Đến vị trí bắt đầu | 2 `approach-space`, 5 `adapt-position` |
| `stepTitleStopAndCheck` | Dừng và quan sát | 2 `stop-and-check` |
| `stepTitleSelectReverse` | Chọn số lùi | 2 `select-reverse`, 3 `reverse-into-space` |
| `stepTitleReverseAndSecure` | Lùi vào ô và cố định xe | 2 `reverse-and-secure`, 4 `check-clearance` |
| `stepTitleSignalRight` | Bật xi-nhan phải | 3 `signal-and-survey` |
| `stepTitleSetParallel` | Đặt xe song song | 3 `set-parallel` |
| `stepTitleAlignAndSecure` | Chỉnh thẳng và cố định xe | 3 `align-and-secure`, 5 `reverse-and-align` |
| `stepTitleAssessPillars` | Quan sát trụ | 4 `assess-pillars` |
| `stepTitleStopAndReverse` | Dừng và chọn số lùi | 4 `stop-and-select-reverse` |
| `stepTitleRecall` | Nhắc lại trình tự | 5 `recall-sequence` |

Fix any other `LessonStep` literals the compiler flags (e.g. `scenario-test-utils.ts`, tests).

- [ ] **Step 4: Run** `npx vitest run src/lessons` and `npx tsc --noEmit` — expect PASS.

- [ ] **Step 5: Commit** `feat(lessons): short step titles (#76)`.

---

### Task 2: `lessonChecklist` helper

**Files:**
- Create: `src/lessons/checklist.ts`
- Modify: `src/lessons/checkpoints.ts` (export `checkpointSatisfied`, `STOPPED_SPEED_MPS`)
- Modify: `src/messages.ts` (`checkItem*` keys)
- Test: `src/lessons/checklist.test.ts`

**Interfaces:**
- Consumes: `LessonStep.titleKey` (Task 1); `checkpointSatisfied(checkpoint, step, scenario, runtime, telemetry): boolean`.
- Produces:

```ts
export type ChecklistStepState = 'done' | 'current' | 'upcoming';
export interface ChecklistItem { readonly labelKey: MessageKey; readonly done: boolean }
export interface ChecklistStep {
  readonly id: string;
  readonly titleKey: MessageKey;
  readonly instructionKey: MessageKey;
  readonly state: ChecklistStepState;
  readonly items: readonly ChecklistItem[]; // only non-empty for the current step
}
export function checkpointLabel(checkpoint: Checkpoint): MessageKey;
export function lessonChecklist(
  scenario: ScenarioDefinition,
  runtime: LessonRuntime,
  telemetry: VehicleTelemetry | null,
): readonly ChecklistStep[];
```

Rules: index `< stepIndex` → done, `=== stepIndex` → current, else upcoming. Current items: one per `required` checkpoint in order; `done` is `checkpointSatisfied(...)` evaluated with `{ ...runtime, stepDwellS: Infinity }` (see Review Focus); with `telemetry === null` every item is `false` except `acknowledgement`, which reads `runtime.acknowledgedStepIds`. Guidance filtering is the HUD's job, not this helper's.

Label keys and text (`vi`):

| Checkpoint | Key | Text |
|---|---|---|
| gear P / R / N / D | `checkItemGearP` / `R` / `N` / `D` | Chuyển về số P / Cài số R / Về số N / Cài số D |
| parking-brake applied / released | `checkItemBrakeOn` / `checkItemBrakeOff` | Kéo phanh tay / Nhả phanh tay |
| indicator left / right / off | `checkItemIndicatorLeft` / `Right` / `Off` | Bật xi-nhan trái / Bật xi-nhan phải / Tắt xi-nhan |
| stopped | `checkItemStopped` | Dừng hẳn |
| acknowledgement | `checkItemAcknowledge` | Nhấn F xác nhận |
| heading | `checkItemHeading` | Xe thẳng hướng |
| region `setup` / `target` / other | `checkItemRegionSetup` / `Target` / `Other` | Vào vị trí bắt đầu / Vào trong ô đỗ / Đến vị trí |

- [ ] **Step 1: Write failing tests** in `checklist.test.ts` (build telemetry with the helpers in `scenario-test-utils.ts`; stage 2 = `scenarios[2]`):

```ts
it('marks steps done, current and upcoming', () => {
  const list = lessonChecklist(scenarios[2], runtime({ stepIndex: 2 }), telemetry());
  expect(list.map((s) => s.state)).toEqual(['done', 'done', 'current', 'upcoming']);
  expect(list.map((s) => s.items.length)).toEqual([0, 0, 2, 0]);
});
it('ticks each requirement of the current step live', () => {
  const items = lessonChecklist(scenarios[2], runtime({ stepIndex: 2 }),
    telemetry({ gear: 'R', parkingBrake: true }))[2].items;
  expect(items).toEqual([
    { labelKey: 'checkItemGearR', done: true },
    { labelKey: 'checkItemBrakeOff', done: false },
  ]);
});
it('stopped ticks on speed alone', () => {
  const items = lessonChecklist(scenarios[2], runtime({ stepIndex: 1, stepDwellS: 0 }),
    telemetry({ totalSpeedMps: 0 }))[1].items;
  expect(items[0]).toEqual({ labelKey: 'checkItemStopped', done: true });
});
it('acknowledgement reads the runtime even without telemetry', () => {
  const items = lessonChecklist(scenarios[2],
    runtime({ stepIndex: 1, acknowledgedStepIds: ['stop-and-check'] }), null)[1].items;
  expect(items.map((i) => i.done)).toEqual([false, true]);
});
it('all steps done after the last step', () => {
  const list = lessonChecklist(scenarios[1], runtime({ stepIndex: scenarios[1].steps.length }), telemetry());
  expect(list.every((s) => s.state === 'done' && s.items.length === 0)).toBe(true);
});
it('labels regions by id', () => {
  expect(checkpointLabel({ kind: 'region', regionId: 'setup' })).toBe('checkItemRegionSetup');
  expect(checkpointLabel({ kind: 'region', regionId: 'target' })).toBe('checkItemRegionTarget');
  expect(checkpointLabel({ kind: 'region', regionId: 'lane' })).toBe('checkItemRegionOther');
});
it('every checkpoint used by a scenario has a non-empty label', () => {
  for (const scenario of Object.values(scenarios))
    for (const step of scenario.steps)
      for (const c of step.required) expect(messages[checkpointLabel(c)]).toBeTruthy();
});
```

(`runtime()` / `telemetry()` are small local factories with defaults: stage from scenario, `stepIndex 0`, `stepDwellS 0`, `acknowledgedStepIds []`; telemetry parked at origin, gear `P`, brake on, speed 0 — reuse `scenario-test-utils.ts` if it already has them.)

- [ ] **Step 2: Run** `npx vitest run src/lessons/checklist.test.ts` — expect FAIL (module not found).

- [ ] **Step 3: Implement** `checklist.ts` per the Interfaces block; export `checkpointSatisfied` from `checkpoints.ts` unchanged. `checkpointLabel` is an exhaustive `switch` on `kind`.

- [ ] **Step 4: Run** `npx vitest run src/lessons` — expect PASS.

- [ ] **Step 5: Commit** `feat(lessons): derive lesson checklist from step data (#76)`.

---

### Task 3: Render the checklist on the HUD lesson card

**Files:**
- Modify: `src/ui/hud.ts` (`updateLesson`, `update`, coach rendering)
- Modify: `src/style.css` (replace `.step-segments`/`.step-seg` rules with `.step-list` rules)
- Modify: `src/messages.ts` (`checklistStateDone: 'đã xong'`, `checklistStateCurrent: 'đang làm'`)
- Test: `src/ui/ui.test.ts`; verify with `tests/browser/phase-7.spec.ts`

**Interfaces:**
- Consumes: `lessonChecklist`, `ChecklistStep` (Task 2); `scenarios[stageId].guidance`.
- Produces: DOM inside `#lesson-strip` (used by tests and CSS):

```
p.step-eyebrow            "Thao tác n / total"   (unchanged)
ol.step-list
  li.step-row[data-state=done|current|upcoming]
    span.step-mark (aria-hidden: ✓ / ▸ / ○)
    span.sr-only   "đã xong" | "đang làm"   (none for upcoming)
    span.step-title
    p.step-instruction            (current row, not on-request)
    ul.step-items                 (current row, not on-request)
      li.step-item[data-done=true|false]  mark (aria-hidden ✓/☐) + label
p.step-acknowledge        (unchanged condition)
pause hint row            (unchanged)
```

HUD state: keep `lastLesson: LessonRuntime | null` and `lastTelemetry: VehicleTelemetry | null`; `updateLesson` sets `lastLesson`, `update` sets `lastTelemetry`, both call one `renderLesson()`. Coach key = `stage:stepIndex:ack:` + current items' done flags joined (e.g. `2:2:false:10`), so the card only rebuilds when a tick flips. Free-drive branch unchanged.

- [ ] **Step 1: Update/write failing tests** in `ui.test.ts`. Replace `'lesson step card shows segments'` with:

```ts
it('lesson card lists every step with live sub-items', () => {
  // setSession('running'); updateLesson(stage 2, stepIndex 2); update(telemetry gear R, brake on)
  const rows = [...coach.querySelectorAll<HTMLElement>('ol.step-list > li.step-row')];
  expect(rows.map((r) => r.dataset.state)).toEqual(['done', 'done', 'current', 'upcoming']);
  expect(rows[0].querySelector('.step-title')?.textContent).toBe(messages.stepTitleApproachStart);
  expect(rows[2].querySelector('p.step-instruction')?.textContent).toBe(messages.lessonConfirmSurroundings);
  const items = [...rows[2].querySelectorAll<HTMLElement>('li.step-item')];
  expect(items.map((i) => [i.textContent?.includes(messages.checkItemGearR) || i.textContent?.includes(messages.checkItemBrakeOff), i.dataset.done]))
    .toEqual([[true, 'true'], [true, 'false']]);
  expect(coach.querySelector('p.step-eyebrow')?.textContent).toBe('Thao tác 3 / 4');
  expect(coach.querySelector('.step-segments')).toBeNull();
});
it('ticks update when telemetry changes', () => {
  // same setup, then update(telemetry gear R, brake off) → second item data-done="true"
});
it('coach DOM is reused when ticks do not change', () => {
  // capture coach.firstElementChild, call update() with an identical-tick telemetry (different speed/pose), expect same node
});
it('on-request lessons show titles and ticks only', () => {
  // updateLesson(stage 5, stepIndex 1): 3 rows, no p.step-instruction, no ul.step-items
});
it('lesson checklist tolerates missing telemetry', () => {
  // updateLesson(stage 1, stepIndex 1) with no update() call, then update(null): no throw, row 1 current, items all data-done="false"
});
```

Keep the existing focus/no-action test at line ~1105 passing (it asserts `lessonApproachForward` text is present — still true for stage 1 step 1).

- [ ] **Step 2: Run** `npx vitest run src/ui/ui.test.ts` — expect the new tests to FAIL.

- [ ] **Step 3: Implement** the HUD changes and CSS. CSS: reuse coach tokens — done rows `color: var(--text-muted)`, current row title `color: var(--text-strong); font-weight: 700` with `--accent-300` mark, upcoming `var(--text-muted)` at reduced opacity; `.step-item[data-done='true']` mark in `--accent-300`; compact spacing (`gap: 4px`, `font-size: 0.8125rem` for rows/items) so the card grows as little as possible. No transitions/animations (phase-7 asserts none on `#lesson-strip`).

- [ ] **Step 4: Run** `npx vitest run src/ui` and `npx tsc --noEmit` — expect PASS.

- [ ] **Step 5: Run** `npx playwright test tests/browser/phase-7.spec.ts --trace off` — expect PASS (non-overlap and no-animation checks on `#lesson-strip`). If overlap fails, tighten CSS (spacing / max-width), not the test.

- [ ] **Step 6: Commit** `feat(hud): lesson checklist on the lesson card (#76)`.

---

### Task 4: Verify, screenshot, PR

- [ ] **Step 1:** `npm run test:affected` — expect PASS. If it fell back to the full suite and you did not run it, plan to add the `full-tests` label.
- [ ] **Step 2:** Screenshot the running stage 2 lesson card mid-lesson (dev server + Playwright, `deviceScaleFactor: 2`) to `docs/images/lesson-checklist/stage2-checklist.png`; add a short "Lesson checklist" line + image to `README.md` near the lessons section.
- [ ] **Step 3:** Commit `docs: lesson checklist screenshot (#76)`, push `claude/58-lesson-checklist`, open a draft PR "Lessons: step-by-step lesson checklist" with body `Closes #76 · Part of #58`.
