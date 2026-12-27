# Steering cues: plan

Design: [2026-12-26-steering-cues-design.md](../specs/2026-12-26-steering-cues-design.md)

1. `src/lessons/lesson-sim-test-utils.ts` and `cue-follower-test-utils.ts`: the lesson without a screen, and the learner.
2. `src/lessons/steering-cues.ts`, test first: which cue for which place (`steering-cues.test.ts`), then the drives
   (`steering-cues.sweep.test.ts`).
3. Setting `steeringCues`: `runtime-types.ts`, `persistence.ts` (older saves load), switch in `view-settings.ts`.
4. `preview.ts` sends a cue when it changes; `app.ts` passes it on; `hud.ts` shows it; `style.css` makes room at 1280x720.
5. Browser test: the cue shows, changes, and goes away with the setting. Add it to `affected-map.json`.
6. Pictures of every cue in both cars from the running app; settle what each cue says to watch for.
7. Guide chapters 5, 8 and 11 (and 2) in both languages, labels, changelog. `docs/features.md`, `docs/architecture.md`.
8. Merge `main`, `npm run test:affected`, PR.
