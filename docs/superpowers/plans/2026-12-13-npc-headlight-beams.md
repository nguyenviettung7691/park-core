# NPC Car Headlight Beams and Glare Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** NPC cars with headlights on light the world with a real beam like the learner's car, and their lamps glare when facing the camera, without mid-drive shader stutter.

**Architecture:** `createNpcCar` (`src/render/npc-car.ts`) gains one `SpotLight` (+ target) and two glare sprites, all toggled with the existing `headlights` flag, and makes its own materials light-receiving. A new pure helper (`src/render/light-variants.ts`) pre-compiles every visible-spot-light count that can occur in the drive, called once from `src/render/preview.ts` at drive start, so lights appearing/disappearing never compile a new shader mid-drive.

**Tech Stack:** TypeScript, Three.js (`SpotLight`, `Sprite`, `WebGLRenderer.compile`), Vitest (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-npc-headlight-beams-design.md` (issue #67, part of #44)

## Global Constraints

- One combined beam per NPC car; at most 2 NPC cars per map → at most 2 extra lights.
- Beam matches the learner's lamps (`src/render/weather-scene.ts`): colour `0xfff2dc`, distance 40 m, aim 3° down towards a point 10 m ahead, lamp height 0.65 m; intensity/angle/penumbra tuned so the pool reads like two learner lamps (start from intensity 800, angle 0.5 rad, penumbra 0.4).
- Hide, don't zero: unused beams are `visible = false`, never visible at intensity 0.
- No new shader program may be compiled after drive start because NPC beams or the learner's headlights change visibility.
- No shadows; no change to `npcHeadlightsOn`, NPC behaviour, lamp panels, brake/indicator lamps, or the learner's headlights; no new GLBs.
- Before the PR: `npm run typecheck`, `npm test`, `npm run build`, full `npm run test:browser`, plus before/after frame-time numbers (benchmark page = garage with NPC lights; a night two-way free drive). If CI-style smoke fails or frame time regresses badly, STOP and report to the user — do not weaken the effect.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, subjects reference `(#67)`.

## Review Focus

1. **NPC car of the other model** (CUV NPC while driving the sedan): its body must receive light (template not made lit today). → Task 1 test `NPC car bodies use lit materials for either model`.
2. **NPC car hidden (inactive cycle) while its beam is on:** the beam must not light the scene from a hidden car. Hidden wrapper ⇒ three skips the light; Task 1 test `beam is a descendant of the car root` pins that it lives under the wrapper.
3. **Glare seen from behind / side-on:** zero opacity from behind. → Task 1 test `glare fades from facing to side-on and is gone from behind`.
4. **Learner's headlights toggled mid-drive after NPC beams appear:** no new program. → Task 2 covers every count combination; Task 3 browser check.
5. **Mirror and overhead passes** render the same scene: glare opacity must be computed per camera (per pass), not once per frame. → Task 1 uses `onBeforeRender(…, camera)`; test `glare opacity follows the rendering camera`.

---

### Task 1: Beam, glare and lit materials on the NPC car

**Files:**
- Modify: `src/render/npc-car.ts`
- Test: `src/render/npc-car.test.ts`

**Interfaces:**
- Produces:
  - `NpcCar` gains `readonly beam: SpotLight` (named `NpcHeadlightBeam`, target named `NpcHeadlightBeamTarget`, both under `root`).
  - Glare sprites `NpcGlareLeft` / `NpcGlareRight` under `root`, at the headlamp panel positions, slightly proud.
  - `export function glareFacing(lampForward: Vector3, toCamera: Vector3): number` — `max(0, dot(normalized forward, normalized toCamera))`, raised to a power so side-on fades fast (builder's exponent, e.g. 2); returns 0 from behind.
  - `update(pose, headlights, timeS)` unchanged in signature; `beam.visible`, glare visibility and `HeadlampsLit` all follow `headlights`.
  - `createNpcCar` calls `makeLit(root)` (from `./lit-materials`) on its cloned body, so either template becomes light-receiving; lamp panels stay unlit (`HeadlampsLit` ends with `Lit`, kept by `KEEP_UNLIT`; glare sprites are `SpriteMaterial`, untouched).
- Glare: one `SpriteMaterial` per sprite, `blending: AdditiveBlending`, `depthWrite: false`, `depthTest: true`, `fog: true`, `transparent: true`, a soft radial texture (CanvasTexture or DataTexture generated once and shared). `sprite.onBeforeRender = (_r, _s, camera) => material.opacity = glareFacing(forward, camera − lamp)`, computed in world space.

- [ ] **Step 1: Write failing tests** (extend `npc-car.test.ts`, using its existing template fixture):
  - `beam is a descendant of the car root, hidden until headlights are on` — `car.beam` found via `car.root.getObjectByName('NpcHeadlightBeam')`; `visible` false; `update(pose, true, 0)` → true; `update(pose, false, 0)` → false.
  - `beam matches the learner lamp colour, reach and downward aim` — color hex `0xfff2dc`, distance 40, target world position is ahead (−z) and below the beam (`targetY < beamY`), angle down ≈ 3° (±0.5°).
  - `glare sprites show only with the headlights` — two sprites named as above; visible follows `headlights`.
  - `glare fades from facing to side-on and is gone from behind` — `glareFacing(fwd, fwd) === 1`; `glareFacing(fwd, sideways) < 0.05`; `glareFacing(fwd, -fwd) === 0`.
  - `glare opacity follows the rendering camera` — call the sprite's `onBeforeRender` with a camera in front (opacity > 0.9) then behind (opacity 0).
  - `NPC car bodies use lit materials for either model` — build from an unlit (MeshBasicMaterial) template for both `'sedan'` and `'cuv'`: every mesh under `Exterior` and the wheels is not `MeshBasicMaterial`; `HeadlampLeft` still is.
- [ ] **Step 2: Run** `npx vitest run src/render/npc-car.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Update the header doc comment ("lamps are meshes only (no lights)") to describe the beam and glare.
- [ ] **Step 4: Run** the same, then `npm run typecheck` and `npm test` — Expected: PASS (fix existing tests that assumed no lights, keeping intent).
- [ ] **Step 5: Commit** `feat(npc): headlight beam, lamp glare and lit bodies on NPC cars (#67)`.

### Task 2: Pre-compile light-count variants at drive start

**Files:**
- Create: `src/render/light-variants.ts`, `src/render/light-variants.test.ts`
- Modify: `src/render/preview.ts` (call once after the scene, weather and actors are built, before the first frame); `src/render/actors-scene.ts` (expose the NPC beams)

**Interfaces:**
- Consumes: `NpcCar.beam` (Task 1).
- Produces:
  - `ActorsScene` gains `readonly beams: readonly SpotLight[]` (one per NPC car, definition order).
  - `export function prewarmLightVariants(compile: () => void, learnerLights: readonly Object3D[], npcBeams: readonly Object3D[]): void` — remembers every given light's `visible`, then for learner lights all-off and all-on (skip "on" if the list is empty) × k = 0..npcBeams.length visible NPC beams (the first k shown, the rest hidden; for a beam to count its car must be visible — set the beam's ancestors visible during the compile and restore them), calls `compile()` once per combination; finally restores every remembered `visible` (beams and ancestors).
  - Weather scene must expose its two learner headlight spots for this (if `createWeatherScene` doesn't already return them, add `readonly headlights: readonly SpotLight[]`).
  - In `preview.ts`: `prewarmLightVariants(() => renderer.compile(scene, views.mainCamera()), weather.headlights, actorsScene.beams)`, skipped when `actorsScene.beams` is empty AND the learner's lights can't be switched (always run otherwise; cheap at load). Builder finds the renderer/scene handles already in `preview.ts`.
- Rationale (for the doc comment): three.js keys shader programs on the visible light count; compiling every count once at load means NPC cars entering/leaving and the learner's L switch only hit the program cache.

- [ ] **Step 1: Write failing tests** in `light-variants.test.ts` with plain `Object3D`s and a `compile` spy that records `[learnerVisibleCount, visibleNpcBeamCount]` by walking visibility (a beam counts only if it and all ancestors are visible):
  - `compiles every learner on/off × NPC beam count once` — 2 learner lights, 2 beams in hidden parents → records exactly `[0,0] [0,1] [0,2] [2,0] [2,1] [2,2]` (any order, no duplicates).
  - `restores every visibility it touched` — mixed initial visibilities (including hidden parents) are identical afterwards.
  - `no NPC beams and no learner lights compiles once` — `compile` called once.
- [ ] **Step 2: Run** `npx vitest run src/render/light-variants.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the helper, the `beams` / `headlights` exposure and the `preview.ts` call; add a preview test (in `src/render/preview.test.ts`, following its renderer fake) `drive start pre-compiles light variants before the first frame` — the fake renderer's `compile` is called ≥ 1 time before the first `render`.
- [ ] **Step 4: Run** `npx vitest run src/render`, `npm run typecheck`, `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `perf(render): pre-compile light-count variants at drive start (#67)`.

### Task 3: Browser check, performance numbers and PR

**Files:**
- Create: `tests/browser/npc-headlights.spec.ts` (untagged; not `@smoke` unless it is cheap)
- Possibly modify: `src/render/preview.ts` (dev-only debug hook, see Step 1)
- Create: `docs/images/npc-headlights/*.png`

- [ ] **Step 1: No-new-programs check.** Expose `renderer.info.programs.length` to tests only in dev builds (e.g. `if (import.meta.env.DEV) (window as …).__parkCoreRenderPrograms = () => renderer.info.programs?.length ?? 0`; builder may reuse an existing dev hook if one exists). Spec `night two-way drive: NPC beams and the L switch compile no new programs` — start a free drive on the two-way map at night with moving cars on (follow `tests/browser/weather.spec.ts` / `maps.spec.ts` for setup), wait ~2 s, read the count, then press `L` twice and wait ~8 s (long enough for an NPC car to enter or leave; builder confirms from the schedule's cruise speed), read again → equal.
- [ ] **Step 2: Run** the new spec, then the full `npm run test:browser` — Expected: all pass (pre-existing skip allowed). If `@smoke` specs fail or slow down materially on this machine, STOP and report.
- [ ] **Step 3: Performance numbers.** Before (on `refs/remotes/origin/main` build) and after: (a) benchmark page results (garage, NPC lights always on under cover); (b) a scratch Playwright script measuring mean and p95 frame interval over ~10 s of a night two-way free drive. Keep scripts in the session scratchpad. Record numbers for the PR; STOP and report if p95 regresses by more than ~20%.
- [ ] **Step 4: Screenshots** (deviceScaleFactor 2) into `docs/images/npc-headlights/`: (a) night two-way, an oncoming NPC car with its pool on the road and glare; (b) the same from the chase camera showing the pool and light falling on a kerb/pedestrian or the learner's car; (c) the garage with an NPC car's beam on a pillar/wall. Look at each before committing.
- [ ] **Step 5: Commit** `test(npc): NPC beams compile no new programs; screenshots (#67)`, push the branch, open a draft PR "Closes #67 · Part of #44" with numbers and commit-pinned `?raw=true` image URLs.
