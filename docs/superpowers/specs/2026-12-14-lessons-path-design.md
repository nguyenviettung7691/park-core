# Revised lessons path (#58, Task 2)

## Intent
Today's 5 lessons only use the garage and the roadside, always at noon in clear weather, and the
look checks are strict from lesson 3 (looks only count in the 8 s before moving, a missed reverse
check fails). Learners fail on the check timing rather than the driving, and they never meet the
other four maps or any bad conditions. The revised path is a course from a quiet garage to hard
parking in rain, fog, darkness and traffic, getting harder lesson by lesson.

## Goals
- 9 lessons in increasing difficulty; every map, time of day and weather is used by at least one.
- Each lesson carries its own time of day, weather and strictness tier.
- Easy lessons forgive look-check timing; only hard lessons keep today's strict rules.
- Returning players keep the lessons they finished.

## Non-goals
- Driving-route lessons (navigating the alley, ramps, junctions). Every lesson ends in one marked
  parking space, as today (user picked "parking only").
- New maps, new actor kinds, or new failure reasons.
- A player-chosen time/weather for lessons (lessons use their own; free drive is unchanged).

## Anti-goals
- A lesson that cannot be completed by both vehicles (every scenario needs a route test).
- Losing or scrambling a returning player's progress or attempt history.
- Strictness that disagrees between the coach prompt and what actually fails the attempt.

## The path
| # | Map | Scenario | Time · Weather | Tier | Guidance |
|---|---|---|---|---|---|
| 1 | garage | Forward into a bay (old 1) | daytime · clear | easy | full |
| 2 | garage | Reverse into a bay (old 2) | noon · clear | easy | full |
| 3 | park | Forward into the north gravel lay-by; pedestrian on the footpath | daybreak · cloudy | easy | full |
| 4 | roadside | Parallel park against the right curb (old 3) | afternoon · light-rain | easy | full |
| 5 | alley | Parallel park in the cross-lane bay; motorbikes narrow the lane | sunset · fog | medium | reduced |
| 6 | garage | Reverse into a narrow bay between pillars (old 4) | night · clear | medium | reduced |
| 7 | carpark | Forward into a 60° bay off aisle B on L0; car passing behind | afternoon · cloudy | medium | reduced |
| 8 | two-way | Parallel park into a gap on the north kerb; oncoming car, pedestrians | night · heavy-rain | hard | reduced |
| 9 | roadside | Adaptive parallel park (old 5) | sunset · storm | hard | on-request |

Weather goes on outdoor lessons; covered areas (garage, carpark L0) stay dry and unlit by the sky,
so their weather and time of day are nominal (lesson 6's night is a label; lesson 8 covers night
outdoors). No new garage lighting work. Rain lowers grip on lessons 4, 8 and 9 (existing `gripMultiplier`); that is intended.

## Strictness tiers
| Tier | Look window (looks count since…) | Missed reverse check | Parking heading tolerance | Other road users |
|---|---|---|---|---|
| easy | the last checked moment (no time limit) | recorded, never fails | 8° | coach (stop short of the car) |
| medium | 15 s before the commit point | fails | 6° | realistic |
| hard | 8 s before the commit point (today) | fails | 5° (today) | realistic |

Look dwell (0.3 s), look-speed cap, signal grace and stationary dwell stay as today on every tier.
The coach prompt uses the same window as judging, so a tick on the prompt always means the look
counts. Missed checks on any tier still show in results and history.

## Approaches
1. **Renumber lessons 1–9 (picked).** Lesson id = number shown in the menu. Old saves and history
   are converted once: 1→1, 2→2, 3→4, 4→6, 5→9. Smallest change; a future reorder needs another
   conversion.
2. String lesson ids, number by position. Robust to reorders but rewrites saves, history, every
   message key and tests: a large refactor for a benefit that may never be used.
3. Keep ids 1–5, add 6–9 with a separate display order. No conversion, but internal id and shown
   number disagree everywhere. Dropped.

## Design
- **Contracts.** `ScenarioDefinition` gains `conditions: Conditions` and
  `strictness: 'easy' | 'medium' | 'hard'`. `StageId` is the union of the lessons that exist, and
  one exported ordered list (`STAGE_IDS`) replaces the hard-coded `[1..5]` lists in persistence,
  attempt history, the main menu and `isStageId`. The briefing eyebrow shows `n / STAGE_IDS.length`.
- **Tier parameters.** A small table keyed by tier (in `src/lessons/`) gives the look window
  (`null` = since last commit), whether a missed reverse check fails, and the heading tolerance.
  Observation takes the tier instead of comparing `stageId >= ENFORCE_FROM_STAGE`; scenario targets
  take the heading tolerance from the tier; `rulesForStage` (src/world/actors.ts) returns `'coach'`
  for the easy tier instead of `stageId <= 2` (user's pick: lesson 4, old 3, becomes coached).
- **Conditions.** Lessons run in `scenario.conditions` instead of `LESSON_CONDITIONS` (app and
  render preview). The benchmark keeps fixed conditions. The briefing shows the lesson's time of
  day and weather using the free-drive labels.
- **Unlocking.** Unlocked = every completed lesson plus the first not-completed lesson in path
  order. Only completions are stored and converted, not unlocks (builder's call). A converted save
  with old 1–3 done has new 1, 2, 4 done and new 3 open; old 4 (new 6), open but unfinished before,
  opens again after new 3 and 5.
- **Conversion.** Progress save moves to a new version; loading the old version maps
  `completedStages` with the table above. Attempt history (IndexedDB) bumps its database version
  and remaps `stageId` in the upgrade. Both conversions are one-way and unit-tested.
- **New lessons** follow the existing scenario style: spawns for both vehicles, regions, target,
  steps with `titleKey`, obstacles, one or two lesson actors with check moments, a route test in
  `scenario-routes.test.ts`, a menu illustration, and the stage texts (title, goal, tag, caption,
  step titles/instructions).

## Delivery (sub-issues under #58, run in order)
1. **Engine:** contracts, tiers, per-lesson conditions, `STAGE_IDS`, renumbering the existing five
   to 1, 2, 4, 6, 9 with save/history conversion, briefing conditions. Until 2 and 3 land, the
   path is 1, 2, 4, 6, 9 (the menu shows those numbers) and unlocks in that order.
2. **Lessons 3 (park) and 5 (alley).**
3. **Lessons 7 (carpark) and 8 (two-way).**
Each: spec → plan → subagent-driven execution → draft PR "Closes #sub · Part of #58".

## Left to the builder
Exact spawn/target coordinates and actor timings for the new lessons (proved by route tests),
Vietnamese texts, illustration details, the exact tier-table location, and how the conversion
tests are split.
