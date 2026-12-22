# Rain Drops and Wipers on the Cars — Design

Closes #118. Approved 2026-12-22. Builds on #56 (weather) and #64 (wipers).

"Decided" marks what the developer chose. "Call" marks a choice made while writing this, open to
correction.

## Intent

Rain drops and wiper blades are today a flat 2D layer over the driver view
(`src/render/windscreen.ts`). The ticket asks for real drops on the windows and body of every car,
NPC cars included, and real wiper arms on every car, driven by the existing wiper function. The
purpose, as we read it, is immersion: rain that belongs to the cars from every camera.

## Goals

1. Drops sit on the glass and bodywork of the learner's car, NPC cars and parked cars, and show in
   driver view, chase view and mirrors.
2. The sedan and CUV models have two front wiper arms that sweep the windshield. The learner's
   follow the existing wiper switch.
3. The windshield simulation keeps its rules: 12 drops/s x rain strength, at most 150 drops, a
   1 s cycle, a blade removes only what it passes, switching off finishes the stroke then parks,
   and no new drops under cover while existing ones stay.
4. Side and rear windows get fully wet and stay wet (decided: fully realistic, even though this
   makes mirror checks harder in the rainy lessons).

## Non-goals

- Rear wipers, washer fluid, wiper speeds, trickling or merging drops, drying, refraction.
- Changes to controls, HUD, hints, cluster lamp, wiper sound, rumble, falling rain, grip or lesson
  rules.
- Drops on wheels, underbody, mirror glass, pedestrians, motorbikes or scenery.

## Anti-goals

- A flat screen layer surviving in any view.
- Drops floating off the surface, showing through bodywork, or appearing inside the cabin.
- A stutter when rain, wipers or an NPC car starts, or a raised render budget.

## Approaches considered

- **A. Real 3D beads (decided).** Small instanced beads on the surfaces. Keeps the drop rules and
  works in every view. Trade-off: countable beads, not a continuous sheen; needs per-car limits.
- **B. Painted wet surface.** A shader on paint and glass. Densest look, but it replaces the
  simulation, needs new glass visible from inside, and costs most on weak graphics.
- **C. Today's drawing on the panes.** Most reuse, but the body stays dry and drops look flat.

## Design

### 1. Wiper arms (vehicle models)

- Each GLB gains two nodes under `Exterior`, `WiperArmLeft` and `WiperArmRight`. Each is one mesh
  (arm plus blade) whose origin is its pivot at the windshield foot and whose local Z is
  perpendicular to the glass, so rotating about Z sweeps the blade along the glass.
- Tandem layout: both rest pointing to the car's right, low along the glass foot, and sweep
  counter-clockwise as the driver sees them. At rest they must not cross each other.
- Windshield corners, pivots, rest angle, sweep angle and blade length live once, per vehicle, in
  `src/vehicle/asset-contract.ts`. The generator and the runtime both read them.
- Starting geometry, from a coverage calculation on both windshields: pivots about 0.5 m left of
  centre and at centre, blades about 0.7 m, sweep about 100 degrees. That clears about 75% of the
  sedan glass and 73% of the CUV glass without passing the glass edge. **The swept share must be at
  least 70%.** Today's blades sweep the whole screen, so the unswept corners staying wet is new and
  intended.
- NPC and parked cars get the arms because they clone `Exterior`. The arms must not change the
  bounds those clones are scaled by.
- Budgets stay: 10,000 triangles per vehicle, 4,000 per parked car.
- The arms follow `docs/asset-pipeline.md`: an opt-in generator option, off by default, then
  candidate GLBs and review captures. **The developer approves each hash and appearance before
  promotion.** Work that needs promoted models waits for that approval.

### 2. Windshield drops

- `stepDrops` stays the pure, seeded simulation. Its coordinates change from screen fractions to
  metres on the windshield plane, and its blades come from the vehicle contract. Drops spawn only
  inside the glass outline.
- One wiper phase drives both the arm rotation and the removal of drops, so the visible blade and
  the cleared area cannot disagree.
- The learner's 150-drop limit and fill rate do not vary with the graphics preset.
- As today, the learner's blades follow the wiper switch alone, not the ignition.

### 3. Drops on the rest of the car

- At load, bead positions are sampled once per vehicle model, deterministically and evenly by area,
  over outward paint and the side and rear glass. The underside, wheel wells and lamps are left
  out. The windshield is left out because section 2 owns it.
- The learner's car starts dry. Its beads appear in shuffled order at the windshield's pace: full
  after 12.5 s at storm strength, longer in lighter rain. Under cover the count holds.
- Bead limits per car (call; tune by measurement, never above these):

| Preset | Learner's body and windows | Each other car, body and windows |
|---|---|---|
| High | 1,500 | 500 |
| Balanced, Custom | 800 | 250 |
| Performance | 300 | 100 |

- As with falling rain, a preset change applies from the next drive.

### 4. NPC and parked cars

- In rain, a car outdoors at the start of the drive starts fully wet (call: it was already out in
  the rain). A car that starts under cover starts dry.
- NPC wipers run whenever it is raining and that car is not under cover. On entering cover they
  finish the stroke and park. Each NPC starts at a different phase, runs its own windshield
  simulation with the learner's rules, and pauses it while hidden.
- Parked cars are switched off: arms at rest, windshield beaded, nothing updated per frame.

### 5. Look and rendering

- A bead is a low-poly flattened dome, 2 to 6 mm in radius, lying on the surface normal and just
  proud of it. It is pale and translucent, and lit like the car so it does not glow at night.
- Beads are instanced: at most two draw calls per car, windshield plus the rest, and one where the
  car is static. They are children of the car, so they follow pose and scale.
- Beads show in the main view and mirrors but not the overhead view, where they are too small to
  see. Beads and wiper arms on other cars are not drawn beyond 15 m, where they are under a pixel wide (measured).
- In dry weather, or on a wholly covered map, no beads are created.
- Bead shaders are compiled at load with the existing light variants.
- The 2D overlay, its canvas and its calls in `preview.ts` are removed. While paused, the last 3D
  frame stays visible with its drops.

## Checks

- **Unit:** existing drop and wiper rules on the new coordinates; swept share at least 70% on both
  cars; drops inside the glass; arm angle and cleared area agree; bead placement deterministic,
  on-surface and outward; NPC wipers under cover; parked cars static; resources disposed.
- **Models:** arm nodes, pivots, triangle budgets, unchanged clone bounds, head clearance.
- **Visual:** rainy captures of both cars in driver (ahead and side), chase and mirror views with
  wipers at rest and mid-stroke, plus an NPC and a parked car. The review fixture is dry today and
  needs a rain setting.
- **Performance:** measure draw calls early, before finishing the look. Gates stay at 100 main-pass
  calls in free drive and 140 in lessons. The highest recorded map peak is 80, on the car park.
  Compare frame time before and after in a storm. If a gate fails, reduce beads or draw distance on
  other cars; if that is not enough, stop and report numbers.
- `npm run test:affected`, and the `full-tests` label on the PR, since this touches shared rendering.

## Left to the builder

Bead mesh and exact colours, arm shape and exact contract values within the rules above, sampling
method, module boundaries, and how rain and cover state reach each car.
