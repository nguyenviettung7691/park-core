# Organize documents: design

Date: 2026-12-23. Issue: https://github.com/nguyenviettung7691/park-core/issues/6

Status: waiting for the owner's approval. The structure (by reader) and the deletions were chosen by
the owner on 2026-12-23; points marked *(my call)* were not discussed one by one.

## Intent

Anyone opening a Park-Core document, person or AI assistant, should be able to trust that it
describes today's app, and find the right file from its name. (The reason is our reading of the
issue; the owner has not corrected it.)

Today 22 documents are named after build phases, several cover the same work, and the "current"
documents are out of date:

| Document | Says | The app |
|---|---|---|
| README, `tech-design.md` | five lessons | nine (`src/lessons/stage-ids.ts`) |
| README | lessons always run at clear noon | each lesson has its own time and weather (`src/lessons/scenarios.ts`) |
| README controls | no seatbelt, hazard, ignition, sensor or fullscreen key | `B`, `H`, `I`, `R`, `V` (`src/input/bindings.ts`) |
| `tech-design.md`, `copilot-instructions.md` | do not add weather | weather and time of day have shipped (`src/world/weather/`) |
| `tech-design.md` | free drive is garage only | six maps |
| `detail-design.md` | contracts with five stages and two maps | `src/contracts.ts` |
| Asset catalog | measurements from 2026-11-27, two maps, old lesson numbers | six maps, later cockpit, lamp and wiper parts |

## Goals

1. Six current documents, each for one kind of reader, with no phase or batch names.
2. Every live fact from a deleted document is kept in one of the six; everything else goes.
3. A README of about 100 lines that shows only the latest state, with useful badges.
4. Every remaining picture is taken from the current app; every other picture file is removed.
5. No broken link, anchor or image.

## Non-goals

- No change to app behaviour, tests' behaviour, GLB files or licence terms.
- The dated specs and plans in `docs/superpowers/` that are not named after a phase stay as they are.
  They are records of their day; their prose may name files that no longer exist.
- Test files such as `tests/browser/phase-8-assets.spec.ts` keep their names. CI and the affected-test
  map depend on them, and the issue is about documents.
- No screenshot tool or documentation site is added.

## Anti-goals

- Losing a rule, limit or measurement that exists only in a deleted document.
- Copying an old statement into a new file without checking it against the code.
- Implying more than is proven: targets stay targets, and hardware, instructor and learner checks
  stay listed as not done.

## Approaches

| | Layout | Trade-off |
|---|---|---|
| **A. By reader (chosen by the owner)** | features, architecture, development, two asset documents | Fewest overlaps; most rewriting, so facts must be checked |
| B. Light merge | keep both design documents, move README detail out | Quicker, but the two design documents still overlap |
| C. By subsystem | one document each for vehicle, views, lessons, world, UI | Handy when changing code, but about ten files |

## Target layout

```text
README.md                 what it is, 3 pictures, quick start, links
docs/features.md          for learners and the curious: what the app does and how to control it
docs/architecture.md      for people changing the code: structure, rules, limits and why
docs/development.md       for contributors and the owner: set up, test, measure, release
docs/asset-pipeline.md    how to change a 3D model (path unchanged)
docs/asset-catalog.md     which 3D models exist now (was phase-8-asset-catalog.md)
docs/images/              app/ maps/ weather/ traffic/ vehicles/ environments/ + one LICENSE
docs/superpowers/         dated design records, without the phase-named ones
```

`docs/asset-pipeline.md` keeps its path because `CLAUDE.md`, `AGENTS.md`, `copilot-instructions.md`
and the asset check in `.github/workflows/pages.yml` name it.

### README.md (about 100 lines)

In this order: name and badges; two sentences on what it is; menu picture; features as one line each;
driving and HUD pictures; quick start (`npm ci`, `npm run dev`, Node version); the six keys needed to
start driving, linking to the full table; links to the five documents; prototype limits; licence.

Badges *(my call)*:

| Badge | Source |
|---|---|
| Build and deploy | GitHub badge for `pages.yml`, branch `main` |
| Nightly tests | GitHub badge for `full-tests.yml`, branch `main` |
| Live site | shields.io website check, linking to the app |
| Three.js, cannon-es, TypeScript, Vite | shields.io, version read from `package.json` so it stays current |
| Code: MIT | `LICENSE` |
| Artwork: CC BY-NC 4.0 | `public/assets/LICENSE` |

If a version badge does not render, fall back to the present plain badge for that tool.

### docs/features.md

- The nine lessons in a table (map, manoeuvre, time and weather, difficulty), the checklist,
  observation checks, recap, unlocking and history.
- Free drive: the six maps, time of day, weather, world switches, other road users, and what a
  collision does.
- Vehicles, views, mirrors, seat position, sensors, sound and rumble.
- Controls: one keyboard table and one gamepad table, taken from `src/input/bindings.ts` and
  `src/input/profiles.ts`; wheels and calibration.
- Settings and graphics presets; offline use, updates and installation, from the learner's side.
- What the simulator does not claim.

### docs/architecture.md

Built from `tech-design.md` as the base, plus what is still true in `detail-design.md` and the phase
documents. Sections: scope and fidelity limits; stack and constraints; runtime boundaries and update
order; vehicle and physics; input; views and mirrors; sensors, sound and rumble; maps, weather and
actors; lessons, parking and outcomes; saved data; interface rules; offline and installation;
acceptance targets and what is unverified.

Rules for what goes in:

- **Code is the source for values.** Name the file instead of copying a table of tuning numbers or
  TypeScript types. Keep a number only when it is a requirement or explains a decision, such as the
  2-second parking hold.
- **Keep the why.** Reasons that the code cannot show are the main value of this file.
- **Constraints match what shipped.** Weather and time of day are allowed; dynamic shadows, custom
  graphics pipelines and UI frameworks remain ruled out where the code still follows that rule.

### docs/development.md

Setup and commands; test tiers (smoke on pull requests, affected, nightly, `full-tests` label),
linking to `AGENTS.md` for the rules rather than repeating them; regenerating icons; running the
benchmark and its approved target; deployment, recovery and custom domain; how offline copies follow
a release and how to withdraw offline support; the list of validation still to be done.

### Asset documents

- **`asset-pipeline.md` is how; `asset-catalog.md` is what.** Promotion stories and superseded file
  hashes go. Rules they contain, such as opt-in options for unapproved features, stay once.
- The catalog lists two vehicles and all six maps with size, triangles, bytes and current hash, read
  from the files; the named parts the app moves or lights; wheel stops; provenance and licence.
- A measurement stays only if it is measured again or an automated test still checks it. Otherwise it
  goes. The render-call table is replaced by the limits and the latest measured peaks.
- Curb and wheel-stop climb behaviour is physics, so it moves to `architecture.md`. The three comments
  in `src/vehicle/edge-physics.test.ts` that cite the old catalog are updated.
- The attribution name "Park-Core Phase 8 original artwork" stays. It is written inside the
  published licence and models, so changing it is a licensing matter, not a tidy-up.

## Where each document goes

| Old document | Result |
|---|---|
| `docs/tech-design.md` | becomes `docs/architecture.md`; deployment part to `development.md` |
| `docs/detail-design.md` | reasons, rules, acceptance targets to `architecture.md`; lesson table to `features.md`; benchmark procedure to `development.md`; type listing dropped; file deleted |
| `docs/implementation-plan.md` | deleted (history) |
| `PRODUCTION-READINESS-REVIEW.md` | deleted (history) |
| `docs/phase-2-*` (2 files) | deleted; clean start-up and shutdown rules checked against `architecture.md` first |
| `docs/phase-3-*` (3 files) | cannon-es braking correction, its cause, the re-check on upgrade, and measured gates to `architecture.md`; deleted |
| `docs/phase-4-*` (2 files) | camera, mirror, sensor and trajectory rules to `architecture.md`; deleted |
| `docs/phase-5-*` (2 files) | loading, ownership and save-recovery rules to `architecture.md`; deleted |
| `docs/phase-6-*` (2 files) | evaluation order, history storage and recap rules to `architecture.md`; deleted |
| `docs/phase-7-ui-ux-improve.md` | interface and accessibility rules still followed to `architecture.md`; deleted |
| `docs/phase-8-asset-catalog.md` | renamed `docs/asset-catalog.md` and cut to the current state |
| `docs/superpowers/` phase 4 to 8 (5 plans, 4 specs) | deleted after the same check for live facts |

That deletes 25 documents, renames one and adds three. The old text stays in git history.

Other files that change: `LICENSE` (new picture folders), `CLAUDE.md` and `AGENTS.md` only if a link
moves, and `.github/copilot-instructions.md` (new links, no phase list, weather rule corrected).

## Pictures

72 PNGs become about 35. All are retaken from the current app; none is carried over, because even
recent ones may predate the wipers or HUD changes.

| Folder | Pictures | Used in |
|---|---|---|
| `app/` | menu, free-drive setup, onboarding, settings, calibration, briefing, HUD, lesson checklist, chase view driving, recap | README (menu, driving, HUD), features |
| `maps/` | garage, roadside, park, alley, two-way, carpark | features, catalog |
| `weather/` | cloudy sunset, night with headlights, fog, storm | features |
| `traffic/` | oncoming car at night, walkers stepping aside | features |
| `vehicles/` | sedan and CUV: front, rear, cockpit, cabin; sedan instruments | catalog |
| `environments/` | garage details, roadside details, overhead view, parked lesson cars | catalog |

- App pictures: 1440x900 through the real interface, Vietnamese text, nine lessons visible in the
  menu. Model pictures: 1280x720 from the existing capture page (`tests/browser/fixtures/phase-8.html`).
  That page has drawn models black since they became lit, unless it rains, so it gets the app's noon
  light in a temporary edit that is not committed.
- The recap comes from a lesson really completed by the existing test driver, not a mock-up.
- No personal controller name appears; the calibration picture uses the tests' simulated gamepad.
- The capture script is throwaway and is not committed *(my call)*.
- The five picture licence files merge into `docs/images/LICENSE`. It covers the same kinds of picture as
  today: `maps/`, `weather/`, `traffic/`, `vehicles/`, `environments/`, and in `app/` the chase view and
  the free-drive setup. No terms change.
- Every picture has alt text that describes what it shows.

Old pull requests that show pictures by commit keep working. Those that point at a branch depend on
that branch, as they do today.

## Delivery

The detailed plan is written into issue #6 first. Then one branch and one
pull request close it, in commits that can be reviewed separately: pictures, new documents, asset
documents, README, then deletions and links. Deletions come last so
every fact can be checked against its source. The owner reviews the pictures on the pull request.

Issue #117 (map improvements) is open. If it merges first, the map pictures are retaken after it.

This issue owns the screenshot clean-up that issue #3 (user guide) had also planned (owner's decision,
2026-12-23). The owner approves the list of files to delete before anything is deleted.

The owner added a wiki copy of the documents on 2026-12-25. It has its own
[design](2026-12-25-wiki-mirror-design.md).

## Done when

- `git ls-files` shows no document or picture folder named after a phase, and no picture folder named
  after a UI batch. (Dated records such as `2026-12-01-ui-batch-01-onboarding.md` stay.)
- A link check over all Markdown finds no missing file, anchor or image (today: 151 links, 0 broken).
- Every PNG in `docs/images` is used by a document.
- Outside `docs/superpowers`, no text names a deleted document.
- Each row of the "says / the app" table above is corrected.
- Each deleted document has been read against the new ones, and its live facts found there.
- `npm run assets:check`, `npm run typecheck` and `npm run test:affected` pass, and GLBs are unchanged.
- The README, badges and pictures have been looked at on GitHub, not only in an editor.

## Left to the builder

Exact headings and wording, which sample poses to photograph, and the order of work within a commit.
