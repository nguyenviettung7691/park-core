# Test-Drive world elements (issue #59, part of #44 subtask 3)

## Intent

Issue #44 subtask 3 asks that "Test-Drive" (the app's **Lái tự do** / free-drive mode) let the
learner pick any map, configure world elements (pedestrians, obstacles, …) and configure weather.
Map choice (#52) and time of day / weather (#56) already ship as main-menu selects. What is missing
is control over the world elements, so a learner can practise one hazard at a time: an empty alley
to learn its corners, then the same alley with people walking through.

## Goals

- Three on/off switches for free drive: **people** (ambient pedestrians), **moving cars** (ambient
  cars), **obstacles** (layout props: parked motorbikes, parked cars, rocks, stones, branches,
  litter).
- Choices persist between visits, like the map and weather choices. Default: all on (today's world).
- Applied once, when the drive starts.

## Non-goals

- Amount levels or random placement (options B and C, declined).
- Changing world elements mid-drive from the pause panel.
- Any change to lessons: lessons keep their scenario's actors and obstacles.
- New props, actors or GLB changes.

## Anti-goals

- A combination that leaves a map undrivable or a collider without its mesh (or a mesh without its
  collider).

## Approaches

1. **Menu switches applied at drive start (picked).** Mirrors the weather selects; the world is built
   once from the choice, so nothing appears on top of the car.
2. Menu plus live pause-panel switches. Rejected: re-enabling obstacles can drop one onto the car,
   colliders would need rebuilding mid-session; about twice the work.
3. Pause-panel switches that restart the drive. Rejected: sends the learner back to spawn; little
   over approach 1.

## Design

- **Type** `WorldElements = { pedestrians: boolean; cars: boolean; obstacles: boolean }` with
  `DEFAULT_WORLD_ELEMENTS` all true.
- **Menu**: a "Thế giới" group in the setup panel, after the weather select: three checkboxes
  (Người đi bộ · Xe đang chạy · Vật cản). Changing one dispatches
  `{ type: 'select-world-elements', elements }`.
- On **garage** and **roadside** (no layout props) the obstacle checkbox is disabled with a helper
  note, as the indoor-weather note does.
- **App context** gains `selectedWorldElements`; **progress** gains `lastWorldElements`, validated on
  load (missing or malformed → defaults; progress version unchanged, as `lastWeather` was added).
- **Session**: the sandbox mode carries the elements.
  - `scheduleForMode` filters the ambient entries by actor kind.
  - Prop colliders and the props scene both read the same filtered placement list (empty when
    obstacles are off), so mesh and collider always agree. The collider cache is keyed by
    environment + obstacles flag.
- Strings in `src/messages.ts` (Vietnamese).

## Left to the builder

- Exact file split, checkbox styling within the existing theme tokens, and test layout.
- Updating the README/free-drive help text if it describes the setup panel.
- A capture of the setup panel for the PR, linked with commit-pinned URLs.
