# Lesson checklist (#58, Task 1)

## Intent
Learners only see the current step's sentence and a row of bars. Most steps silently need several
things at once (e.g. gear R **and** parking brake released), so a learner can stall without knowing
which part is missing, and finished/upcoming steps have no text. The checklist shows the whole
lesson's progress and guides the current step item by item.

## Goals
- The HUD lesson card lists every step of the current lesson: done (✓), current, upcoming.
- The current step expands into live sub-items, one per requirement, ticked while satisfied.
- Built from each scenario's step data, so Task 2's revised/added lessons get a checklist for free.

## Non-goals
- Revising the lessons path or relaxing requirements (Task 2 of #58).
- Clickable controls on the card (driving runs under pointer lock; the card is display-only).
- Changing how steps advance or what `LessonRuntime` stores.

## Anti-goals
- A tick that disagrees with what actually advances the lesson.
- Hand-written per-lesson checklist text that drifts from the real requirements.

## Approaches
1. **Derive each frame from step data (picked).** A pure helper `lessonChecklist(scenario, runtime,
   telemetry)` in `src/lessons/checklist.ts` reuses the exported `checkpointSatisfied` from
   `checkpoints.ts` and returns a view model; `hud.ts` renders it. No stored state changes.
2. Record sub-item completion in `LessonRuntime`. Ticks would persist, but it changes the runtime
   contract and advancement code, and ticks could disagree with what advances the step.
3. Hand-author checklist text per scenario. Nicest wording, but duplicates requirements and must be
   redone for Task 2.

The user picked option A for layout (full list on the driving screen) and approach 1.

## Design
- `LessonStep` gains `titleKey: MessageKey`: a short Vietnamese title per step (new messages), used
  for list rows. The existing `instructionKey` sentence still shows under the current step.
- View model: `{ steps: { id, titleKey, state: 'done' | 'current' | 'upcoming',
  items: { labelKey, done }[] }[] }`. Items are only filled for the current step.
- Sub-item labels come from the checkpoint kind: gear (`Số P/R/N/D`), parking brake (`Kéo phanh tay`
  / `Nhả phanh tay`), indicator (`Bật xi-nhan trái/phải`, `Tắt xi-nhan`), stopped (`Dừng hẳn`),
  acknowledgement (`Nhấn F xác nhận`), heading (`Xe thẳng hướng`), region by id (`setup` →
  `Vào vị trí bắt đầu`, `target` → `Vào trong ô đỗ`, other ids → a generic `Đến vị trí`).
- Steps skipped through `alternativeRegionId` simply show as done.
- Card layout: eyebrow `Thao tác n / total` stays; the segment bars are replaced by the step list;
  the current row shows its title, the instruction sentence, then the sub-item chips; the
  acknowledgement hint and pause hint rows stay.
- Guidance levels: `full` and `reduced` show everything; `on-request` (stage 5) shows titles and
  ticks but no sub-items and no instruction sentence.
- Accessibility: the list is an `<ol>`; state is carried as text for screen readers
  (visually hidden "đã xong" / "đang làm"), like the observation chips.
- Re-render keyed on stage, step index, and the current items' done flags, so the DOM only changes
  when a tick changes.

## Left to the builder
Exact Vietnamese step titles, CSS details matching the existing coach card tokens, and test split
(unit tests for the helper; HUD unit test; browser spec only if an existing coach-card spec needs
updating, mapped in `tests/browser/affected-map.json`).
