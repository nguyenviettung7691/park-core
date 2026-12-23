# Organize Documents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the phase-named documents with six current, reader-based documents, a README of about 100 lines, and pictures taken from today's app.

**Architecture:** New pictures come first, so every new document can use them. New documents are then written beside the old ones, each fact checked against the code. The old documents and pictures are deleted last, after a check that nothing live is lost.

**Tech Stack:** Markdown, Playwright (pictures), Node (link checker), GitHub and shields.io badges.

**Spec:** `docs/superpowers/specs/2026-12-23-organize-documents-design.md` (issue #6)

## Global Constraints

- No change to app behaviour, test behaviour, GLB files or licence terms.
- Documents are in English; interface words quoted from the app stay in Vietnamese.
- Code is the source for values: name the file instead of copying tuning numbers or TypeScript types.
- Targets stay targets. Hardware, instructor and learner checks stay listed as not done.
- No document or picture folder is named after a phase; no picture folder is named after a UI batch.
- `docs/asset-pipeline.md` keeps its path. "Park-Core Phase 8 original artwork" stays as the credit name.
- Other dated files in `docs/superpowers/` are not edited. `tests/browser/phase-*` files keep their names.
- The capture spec, the capture-page edit and the link checker are never committed.
- Do not commit progress notes, test counts, commit ids or dates of work into the six documents.

## Review Focus

- An old statement copied without checking: five lessons, garage-only free drive, "no weather", lessons at clear noon. Task 7 searches for each.
- A rule or limit that existed only in a deleted document. Task 7 reads each one against the new documents.
- A picture that is black, shows fewer than nine lessons, or names a real controller. Task 1 ends with looking at every picture.
- A badge that shows "invalid" or "unknown" on GitHub. Task 7 looks at the pushed README.
- A model picture outside the licence notice. Task 1 writes the notice with the pictures.

## File map

| File | Task | Result |
|---|---|---|
| `docs/images/{app,maps,weather,traffic,vehicles,environments}/`, `docs/images/LICENSE` | 1 | new: 35 pictures, one notice |
| `docs/architecture.md` | 2 | new, from `tech-design.md`, `detail-design.md` and live phase facts |
| `docs/features.md` | 3 | new |
| `docs/development.md` | 4 | new |
| `docs/asset-pipeline.md` | 5 | how to change a model; history removed |
| `docs/asset-catalog.md` | 5 | renamed from `phase-8-asset-catalog.md`; what exists now |
| `src/vehicle/edge-physics.test.ts` | 5 | three comments point at `docs/architecture.md` |
| `README.md` | 6 | rewritten |
| `LICENSE`, `.github/copilot-instructions.md` | 7 | new paths, no phase list, weather rule corrected |
| 25 old documents, all old picture folders | 7 | deleted |

---

### Task 1: Pictures from the current app

**Files:**
- Create: the 35 PNGs below under `docs/images/`, and `docs/images/LICENSE`
- Temporary, never committed: `tests/browser/docs-capture.tmp.spec.ts`, an edit to `tests/browser/fixtures/phase-8.ts`

**Interfaces:**
- Consumes: `enterLessonMenu`, `openSettings`, `closeSettings` (`tests/ui-journey.ts`); `openCapture` (`tests/browser/capture-page.ts`); `installObservationAndPad`, `selectGamepadDevice`, `calibrateThroughUi`, `driveLesson` (`tests/browser/lesson-driver.ts`); `renderStats`, `untilSimulated`, `waitForSimulation` (`tests/browser/frames.ts`).
- Produces: the exact picture paths below. Tasks 3, 5 and 6 link them.

- [ ] **Step 1: Prepare.** Run `npm ci`. If Playwright's Chromium is missing, use installed Chrome with `test.use({ channel: 'chrome' })` in the temporary spec; do not download a browser without the owner's OK.
- [ ] **Step 2: Light the capture page.** Without this edit every model is black, because the page adds lights only for rain. In `tests/browser/fixtures/phase-8.ts`, temporarily change `const weather = rain === null ? null : createWeatherScene({` to `const weather = createWeatherScene({`, change `rainCount: rainCountFor('high')` in that call to `rainCount: rain ? rainCountFor('high') : 0`, and change `views.setOverhead(true)` to `views.setOverhead(false)`.
- [ ] **Step 3: Write the temporary spec.** One test per group, writing straight to `docs/images/`. Run it with `npx playwright test docs-capture.tmp --fully-parallel --workers=4`.

App pictures, live app, 1440x900, new visitor (no saved data) unless noted:

| File | How |
|---|---|
| `app/menu.png` | menu, scrolled until `[data-stage-id="9"]` is in view, so all nine lessons show |
| `app/onboarding.png` | first visit, before skipping |
| `app/free-drive-setup.png` | map `two-way` selected in `#free-drive-map`, scrolled to show map, time, weather and the three world switches |
| `app/settings.png` | `openSettings(page, 'view')` |
| `app/calibration.png` | `installObservationAndPad`, `selectGamepadDevice`, then the calibration popup with at least one captured control |
| `app/briefing.png` | lesson 1 after `#start-stage` |
| `app/hud.png` | lesson 1, driver view, 1 simulated second after the start |
| `app/lesson-checklist.png` | `#lesson-strip` only, device scale 2, belt fastened with `B`, so ticked and open items both show |
| `app/driving.png` | lesson 1, CUV, chase camera and overhead view on |
| `app/recap.png` | lesson 1 really completed by `driveLesson`, as in `lesson-completion.spec.ts` |

World pictures, live app, 1280x720, free drive:

| File | How |
|---|---|
| `weather/sunset-cloudy.png` | roadside, `sunset`, `cloudy`, chase |
| `weather/night.png` | roadside, `night`, `clear`, `L` pressed, driver |
| `weather/fog.png` | roadside, `noon`, `fog`, chase |
| `weather/storm.png` | roadside, `afternoon`, `storm`, driver, `K` pressed, about 1.2 simulated seconds later so the wipers are mid-sweep |
| `traffic/night-traffic.png` | two-way, `night`, `L` pressed; wait until `renderStats(page).npcBeams > 0`, then about 6 simulated seconds until the oncoming car is close |
| `traffic/step-aside.png` | alley, `noon`, chase, creeping in D; one picture every 2 simulated seconds for up to 60, keep the best. Walkers did not appear in the first 16 seconds of a trial. If none works, use the garage or roadside walkers |

Model pictures, `openCapture` on `/tests/browser/fixtures/phase-8.html?vehicle=…&environment=…`, 1280x720:

| File | Vehicle, map | `setShot` |
|---|---|---|
| `maps/garage.png` | sedan, garage | `overview` |
| `maps/roadside.png` | sedan, roadside | `environment` (`overview` shows striping on the road) |
| `maps/park.png`, `maps/alley.png`, `maps/two-way.png`, `maps/carpark.png` | sedan, that map | `overview` |
| `vehicles/sedan-front.png`, `vehicles/cuv-front.png` | each, garage | `front` |
| `vehicles/sedan-rear.png`, `vehicles/cuv-rear.png` | each, garage | `rear` |
| `vehicles/sedan-cockpit.png`, `vehicles/cuv-cockpit.png` | each, garage | `driver`, called twice so the mirrors are current |
| `vehicles/sedan-cabin.png`, `vehicles/cuv-cabin.png` | each, garage | `console` |
| `vehicles/sedan-instruments.png` | sedan, garage | `setCluster('hazard')`, then `setDriverPose({ foreAftM: 0, heightM: 0, yawRad: 0, pitchRad: -0.3 })` |
| `environments/garage-details.png` | sedan, garage | `props` |
| `environments/roadside-details.png` | sedan, roadside | `props` |
| `environments/overhead.png` | cuv, roadside | `overhead` |
| `environments/parked-lesson-cars.png` | cuv, garage, `&stage=1` | `environment` |

- [ ] **Step 4: Look at every picture.** Tile them into one contact sheet, then open any that look doubtful. Each must show what its row says; none may be black, blurred by loading, or show a real controller's name. Vietnamese accents must be intact. Retake failures.
- [ ] **Step 5: Write `docs/images/LICENSE`.** Reuse the text of `docs/images/maps/LICENSE` with the title "Park-Core artwork images" and one added line: "Applies to maps, weather, traffic, vehicles and environments, and to app/driving.png and app/free-drive-setup.png."
- [ ] **Step 6: Remove the temporary files.** Delete the temporary spec and run `git checkout -- tests/browser/fixtures/phase-8.ts`. `git status --short` must list only `docs/images/`. (The unit test that maps every spec fails while the temporary spec exists.)
- [ ] **Step 7: Commit** `docs: take current pictures, sorted by subject (#6)`.

### Task 2: `docs/architecture.md`

**Files:**
- Create: `docs/architecture.md`

**Interfaces:**
- Produces: headings `## Vehicle and physics`, `### Curbs and wheel stops` and `## Acceptance targets`, linked from Tasks 3 to 5.

- [ ] **Step 1: Write the file** with these sections, starting from `docs/tech-design.md`:

| Section | Add from the old documents | Check against |
|---|---|---|
| Scope and fidelity limits | `detail-design.md` 1 | `src/lessons/stage-ids.ts` |
| Stack and constraints | `detail-design.md` 2. State that weather, time of day and lit materials have shipped; no dynamic shadows, UI framework or second renderer | `package.json`, `src/render/lit-materials.ts`, `src/world/weather/` |
| Runtime and update order | `detail-design.md` 3; phase 6 order: failure, then one checkpoint, then parking; phase 2 and 5 rules on focus loss, cancelled loads and who disposes of what | `src/clock.ts`, `src/render/preview.ts` |
| Vehicle and physics | `detail-design.md` 4 and 5: axes, centre of mass, Ackermann, creep, brake impulse. From `phase-3-measurements.md`: why `CorrectedRaycastVehicle` exists, and that it must be re-checked when cannon-es is upgraded | `src/vehicle/rig.ts`, `src/vehicle/profiles.ts` |
| Curbs and wheel stops | climb thresholds and wheel-stop behaviour from the asset catalog, including the open question about shallow grazes | `src/vehicle/edge-physics.test.ts` |
| Input | `detail-design.md` 6: one source at a time, neutral pedals before resume, verify on reconnect | `src/input/` |
| Views and mirrors | `detail-design.md` 7, phase 4 document, and the planar mirror rules from the asset catalog | `src/views/` |
| Sensors, sound and rumble | `detail-design.md` 8 bands and hysteresis | `src/sensors/`, `src/audio/`, `src/haptics/` |
| Maps, weather and actors | colliders are authored, never read from meshes; six maps | `src/world/` |
| Lessons, parking and outcomes | `detail-design.md` 9 and 10: checkpoints advise, parking conditions, failure reasons, free-drive collision stop | `src/lessons/`, `src/contact-stop.ts` |
| Saved data | phase 5 and 6 documents: separate records, never overwrite unreadable data, history in IndexedDB | `src/storage/` |
| Interface rules | `phase-7-ui-ux-improve.md` and `detail-design.md` 12: colour use, one short action, focus, announcements, reduced motion | `src/ui/`, `src/style.css` |
| Offline and installation | `tech-design.md` 9 | `src/pwa/`, `vite.config.ts` |
| Acceptance targets | `detail-design.md` 13 and 14, plus the list of what is unverified | the tests each row names |

- [ ] **Step 2: Check each section** by opening the files in the last column. Drop or correct any statement they contradict. Leave out the TypeScript listing (`detail-design.md` 11) and all dated evidence.
- [ ] **Step 3: Run** `node <path>/check-docs.mjs`. Expected: `0 problems`.
- [ ] **Step 4: Commit** `docs: add the architecture document (#6)`.

### Task 3: `docs/features.md`

**Files:**
- Create: `docs/features.md`

**Interfaces:**
- Consumes: picture paths from Task 1.
- Produces: heading `## Controls`, linked from the README.

- [ ] **Step 1: Write Lessons:** the nine-lesson table (map, manoeuvre, time and weather, difficulty) from `src/lessons/scenarios.ts`; checklist, observation checks, recap, unlocking, history. Pictures: briefing, HUD, checklist, recap.
- [ ] **Step 2: Write Free drive:** six maps with pictures; six times of day and six kinds of weather; tyre grip in the wet; world switches; other road users; collisions stop the drive until Reset or Menu. Check `src/world/weather/conditions.ts` and `src/world/world-elements.ts`.
- [ ] **Step 3: Write Controls:** one keyboard table with every action in `KEYBOARD_BINDINGS` (`src/input/bindings.ts`), including `B`, `H`, `I`, `R`, `V`; one gamepad table from `src/input/bindings.ts`, `lamp-buttons.ts` and `switch-buttons.ts`; the gear stick; wheels and calibration; rumble and its limits. Pictures: onboarding, calibration.
- [ ] **Step 4: Write the rest:** cars, views, mirrors, seat, sensors and sound; settings and graphics presets; offline use, updates and installation for the learner; what the simulator does not claim. Pictures: settings, chase view. Take the offline download size from a fresh `npm run build`.
- [ ] **Step 5: Run** the link checker. Expected: `0 problems`.
- [ ] **Step 6: Commit** `docs: add the feature guide (#6)`.

### Task 4: `docs/development.md`

**Files:**
- Create: `docs/development.md`

- [ ] **Step 1: Write the file** from the README's setup, performance, icon and deployment parts and `detail-design.md` 13. Sections: Set up; Commands (every script in `package.json`, one line each); Tests (what runs on a pull request, nightly, and with the `full-tests` label, linking `../AGENTS.md` for the rules); Performance benchmark (steps, and the target: 2560x1440 at 60 Hz, p95 <=17.5 ms, mean >=57 FPS, zero lost simulation time); Deployment and recovery; Offline releases and withdrawing offline support (keep the `selfDestroying` warning in full); Still to be validated.
- [ ] **Step 2: Check** commands against `package.json`, and test tiers against `.github/workflows/pages.yml` and `full-tests.yml`.
- [ ] **Step 3: Run** the link checker. Expected: `0 problems`.
- [ ] **Step 4: Commit** `docs: add the development guide (#6)`.

### Task 5: Asset documents

**Files:**
- Rename: `docs/phase-8-asset-catalog.md` to `docs/asset-catalog.md` (`git mv`)
- Modify: `docs/asset-catalog.md`, `docs/asset-pipeline.md`, `src/vehicle/edge-physics.test.ts` (comments near lines 340, 428 and 818), links in `.github/copilot-instructions.md`, `README.md`, `docs/tech-design.md`, `docs/implementation-plan.md` and the phase 8 plan and spec

**Interfaces:**
- Consumes: `### Curbs and wheel stops` in `docs/architecture.md`; pictures from Task 1.

- [ ] **Step 1: Rename the catalog** and fix the links to it, so no link breaks before Task 7. Point the picture licence link in both asset documents at `images/LICENSE`.
- [ ] **Step 2: Rewrite the catalog** as: model table; vehicles (appearance, named parts the app moves or lights, eye and mirror positions); maps and their parts; limits and latest measured peaks; provenance and licence. The model table has two vehicles and six maps, with size, triangles, bytes and SHA-256 from `npm run assets:check`. Remove approval stories, superseded hashes, old lesson numbers and the 2026-11-27 render table. Keep a measurement only if it is taken again now or a test asserts it.
- [ ] **Step 3: Trim the pipeline:** replace the per-issue promotion paragraphs with one rule (unapproved features sit behind an opt-in option; promotion makes it the default) and one table of parts and their `buildGlb` options. Correct "four binary files" to eight, and "all five environment GLBs". Say that materials are authored unlit and lit at runtime. Current hashes live only in the catalog.
- [ ] **Step 4: Update the three comments** in `edge-physics.test.ts` to name `docs/architecture.md`, "Curbs and wheel stops". Change comments only.
- [ ] **Step 5: Run** `npm run assets:check`, `npx vitest run src/vehicle/edge-physics.test.ts` and the link checker. Expected: all pass, `0 problems`, and `git diff --stat -- public` is empty.
- [ ] **Step 6: Commit** `docs: cut the asset documents to the current state (#6)`.

### Task 6: `README.md`

**Files:**
- Modify: `README.md` (full rewrite, about 100 lines)

- [ ] **Step 1: Write it** in this order: title and badges; two sentences on what it is, with the live link; `app/menu.png`; features, one line each; `app/driving.png` and `app/hud.png`; Quick start; first-drive keys (`W`, `S`, `A`/`D`, arrows with the brake held, `Space`, `Escape`) linking `docs/features.md#controls`; Documents (five links, plus one line saying `docs/superpowers/` holds dated design records); Prototype limits; Licence.
- [ ] **Step 2: Use these badges** (all nine rendered correctly on 2026-12-23):

```markdown
[![Build and deploy](https://github.com/nguyenviettung7691/park-core/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/nguyenviettung7691/park-core/actions/workflows/pages.yml)
[![Nightly tests](https://github.com/nguyenviettung7691/park-core/actions/workflows/full-tests.yml/badge.svg?branch=main)](https://github.com/nguyenviettung7691/park-core/actions/workflows/full-tests.yml)
[![Live site](https://img.shields.io/website?url=https%3A%2F%2Fpark-core.nguyenviettung.id.vn&label=live%20site)](https://park-core.nguyenviettung.id.vn/)
[![Three.js](https://img.shields.io/github/package-json/dependency-version/nguyenviettung7691/park-core/three?logo=threedotjs&label=Three.js)](https://threejs.org/)
[![cannon-es](https://img.shields.io/github/package-json/dependency-version/nguyenviettung7691/park-core/cannon-es?label=cannon-es)](https://pmndrs.github.io/cannon-es/)
[![TypeScript](https://img.shields.io/github/package-json/dependency-version/nguyenviettung7691/park-core/dev/typescript?logo=typescript&label=TypeScript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/github/package-json/dependency-version/nguyenviettung7691/park-core/dev/vite?logo=vite&label=Vite)](https://vite.dev/)
[![Code: MIT](https://img.shields.io/badge/code-MIT-9B59B6)](LICENSE)
[![Artwork: CC BY-NC 4.0](https://img.shields.io/badge/artwork-CC%20BY--NC%204.0-9B59B6)](public/assets/LICENSE)
```

- [ ] **Step 3: Compare with the old README** (`git show HEAD:README.md`). Every live detail removed must be in `features.md` or `development.md`; add what is missing there.
- [ ] **Step 4: Run** the link checker. Expected: `0 problems`. `wc -l README.md` is about 100.
- [ ] **Step 5: Commit** `docs: shorten the README to the latest state (#6)`.

### Task 7: Delete the old documents and check everything

**Files:**
- Delete (25): `docs/tech-design.md`, `docs/detail-design.md`, `docs/implementation-plan.md`, `PRODUCTION-READINESS-REVIEW.md`, the 12 files matching `docs/phase-*`, and the 9 files matching `docs/superpowers/*/*phase-[4-8]-*`
- Delete: `docs/images/park-core-main.png` and the old folders `lesson-checklist`, `lessons-path`, `npc`, `npc-headlights`, `phase-7`, `phase-8`, `secondary-features`, `test-drive-world`, `ui-batch-01` to `ui-batch-06`, `wipers-lamps`; and in the reused folders `maps` and `weather`, every file Task 1 did not write, including their `LICENSE`
- Modify: `LICENSE`, `.github/copilot-instructions.md`

- [ ] **Step 1: Check for lost facts.** Read each document on the list against the new ones. Move over any rule, limit or reason that is still true and missing.
- [ ] **Step 2: Owner approves the deletion list.** Show the owner every document and picture to be deleted, marking which pictures were retaken and which are dropped. Delete nothing before a clear yes.
- [ ] **Step 3: Delete** the approved files with `git rm`.
- [ ] **Step 4: Update `LICENSE`:** replace `docs/images/phase-8` with "docs/images, as listed in docs/images/LICENSE". Change nothing else.
- [ ] **Step 5: Update `copilot-instructions.md`:** link `architecture.md` and `asset-catalog.md`; remove "Development Phases Tracker"; correct the lighting rule to allow the shipped weather and time of day; replace the outdated key and button list with a link to `docs/features.md#controls`.
- [ ] **Step 6: Run the final document check:** `node <path>/check-docs.mjs --final`. Expected: `0 problems`.
- [ ] **Step 7: Search for old statements:** `git grep -niE "five (authored|parking|lessons)|five-lesson|five-stage|run at clear noon|separate garage sandbox|do not add dynamic shadows, weather" -- '*.md' .github ':!docs/superpowers'`. Expected: no result.
- [ ] **Step 8: Run the project checks** `npm run typecheck`, `npm run assets:check` and `npm run test:affected` (`-- --dry-run` first). The comment change in `src/vehicle` selects several browser specs. If they cannot run on this machine, say so and add the `full-tests` label to the pull request. The mirror test in `driving.spec.ts` is known to fail in local Chrome on `main` too.
- [ ] **Step 9: Commit** `docs: remove the phase documents and old pictures (#6)`, push, and open one pull request with "Closes #6".
- [ ] **Step 10: Look at the branch on GitHub:** README badges, every picture, every table. The owner reviews the pictures there.

If issue #117 (map improvements) merges first, retake the garage and roadside pictures, and any other map it changes, before merging.

This issue owns the whole screenshot clean-up. Issue #3 (user guide) no longer includes it; its guide pictures live in `docs/guide/images` and are not touched here.

## Link checker

Save outside the repository as `check-docs.mjs` and run it from the repository root. On 2026-12-23 it reported `151 links, 0 problems`; with `--final` it reported the old names and unused pictures that Task 7 removes.

```js
// Usage, from the repo root: node <path>/check-docs.mjs [--final]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
const list = (...args) => execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...args], { encoding: 'utf8' })
  .split('\n').filter((file) => file && existsSync(file));
const text = (file) => readFileSync(file, 'utf8').replace(/\r/g, '');
const prose = (file) => text(file).replace(/^```[\s\S]*?^```/gm, ''); // without code blocks
const anchors = (file) => {
  const seen = new Map();
  return prose(file).split('\n').filter((l) => /^#{1,6} /.test(l)).map((l) => {
    const slug = l.replace(/^#+ /, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim().toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '').replace(/ /g, '-');
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    return n ? `${slug}-${n}` : slug;
  });
};
const bad = [];
const used = new Set();
let links = 0;
for (const file of list('*.md')) {
  for (const [, url] of prose(file).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/i.test(url)) continue;
    links++;
    const [path, hash] = decodeURIComponent(url).split('#');
    const target = path ? posix.normalize(posix.join(posix.dirname(file), path)) : file;
    used.add(target);
    if (!existsSync(target)) bad.push(`missing  ${file} -> ${url}`);
    else if (hash && target.endsWith('.md') && !anchors(target).includes(hash)) bad.push(`anchor   ${file} -> ${url}`);
  }
}
if (process.argv.includes('--final')) {
  for (const image of list('docs/images/*.png')) if (!used.has(image)) bad.push(`unused   ${image}`);
  for (const file of list('docs', '*.md')) if (/phase-\d/.test(file) || /images\/ui-batch/.test(file)) bad.push(`name     ${file}`);
  const gone = /phase-\d[\w-]*\.md|(?:tech|detail)-design\.md|implementation-plan\.md|PRODUCTION-READINESS|docs\/images\/phase/;
  for (const file of [...list('*.md', '.github', 'src', 'tools'), 'LICENSE']) {
    if (!file.startsWith('docs/superpowers/') && gone.test(text(file))) bad.push(`old name ${file}`);
  }
}
console.log(`${links} links, ${bad.length} problems`);
for (const line of new Set(bad)) console.log(line);
process.exitCode = bad.length ? 1 : 0;
```
