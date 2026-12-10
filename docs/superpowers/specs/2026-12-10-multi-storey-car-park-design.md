# Multi-Storey Car Park Map (issue #44, subtask 1, part 2)

Status: approved 2026-12-10. Sub-issue nguyenviettung7691/park-core#53 of #44, split
from #52 (alley, two-way road, park; merged in PR #54). Refined in a brainstorming
conversation on 2026-12-10.

## Intent

Learners in Vietnam often have to park inside small multi-storey buildings: a
narrow ramp between floors, tight one-way aisles between pillars, and angled bays
they have to swing into. None of the five existing maps has height, slopes or a
ceiling. This work adds a sixth map, a small multi-storey car park, that free drive
can load from the map picker, and the floor-aware plumbing that the later lesson
subtask (#44 part 4) needs to put targets on an upper floor.

## Decisions made in the conversation

1. **Straight ramps, not a spiral.** Floors are joined by straight ramps (stacked
   or switchback), not a curved helix. A helix needs ground that curves and slopes
   at once and is far harder to make smooth.
2. **Approach A (decided): any collider box can tilt as well as turn.** `ColliderBox`
   gains a pitch angle beside `yawRad`. A ramp is an ordinary `ground` box tilted to
   the ramp grade; each upper floor is a flat `ground` slab at its height. Every
   consumer of boxes (physics bodies, proximity sensors, actor rays, camera
   occlusion, generator art) handles the tilted case through one shared
   ray-versus-oriented-box routine.
3. **Parking sensors ignore ground surfaces.** Today the proximity rays report any
   static body they hit, including the ground. On flat maps they never hit it; at
   the foot of a ramp they would hit the slope and beep. From now on sensors skip
   bodies of collider kind `ground`. Walls, pillars, parapets, parked cars and
   actors still report.
4. **No new lessons.** Lessons on this map belong to subtask 4. This subtask makes
   spawn points, parking spots, props, actors and lesson regions floor-aware so that
   subtask can use them without more engine work.
5. **Ramp physics stays honest.** The rig's idle creep is capped at 0.5 m/s², less
   than gravity pulls on a car-park ramp. Without throttle the car stops on the
   ramp and rolls back; P and the parking brake hold it. That's close to a real
   automatic on a steep ramp and is kept as a feature (hill-start practice). There's
   no hill-hold assist.

## Goals

- A new environment id, **`carpark`** (my call), with a generated GLB, a map
  layout (solids, props, spawn, route, parking spots), colliders and ambient actors,
  reachable from the free-drive map picker.
- The building: **a ground floor and two upper decks** (my call: L0 at y = 0,
  L1 at y = 2.8, open roof deck L2 at y = 5.6), joined by **straight ramps** with
  **tight lanes** and **angled (diagonal) bays** on every floor.
- Both vehicles (sedan, CUV) can drive the whole route: in from the street
  entrance, up every ramp to the roof, and back down.
- At least two usable parking spots on **each** floor (spec goal carried from #52),
  including angled bays, recorded as `OrientedRegion`s at their floor height.
- Tilted colliders, and floor heights for props, actors, regions and routes, as
  general engine features rather than special cases for this map.
- The new GLB passes the asset workflow's candidate review and the developer's hash
  approval before it is promoted to `public/assets/environments`.

## Non-goals

- Spiral / helical ramps, banked curves.
- Lessons or parking targets used by a stage (subtask 4). The five stages keep
  their maps and coordinates.
- Lighting, sky, time of day and weather (subtask 2), including indoor lighting.
- Configurable obstacles or actors in Test-Drive (subtask 3).
- Hill-hold assist, gradient-aware creep, or changing the vehicles' drive force.
- Ambient actors that use the ramps (cars or people walking between floors), lifts
  and stairs you can use.
- Tilted curbs or wheel stops; curbs or wheel stops on upper floors (see
  constraints).

## Anti-goals

- Changing anything existing maps or lessons depend on. `garage`, `roadside`,
  `alley`, `two-way` and `park` GLBs keep their recorded SHA-256 hashes, and their
  colliders, layouts and scenario data stay value-identical. An absent pitch means
  0, and the existing data doesn't spell it out.
- Bypassing the asset candidate review gate (CLAUDE.md, `docs/asset-pipeline.md`).
- Breaking the gates: <=30,000 environment triangles, <=5,000,000 bytes per
  vehicle/environment pair, <=100 sandbox main-pass draw calls.
- A ramp a vehicle can't climb from a standstill at full throttle, or that throws
  the car (pitch or vertical-speed spikes, wheels catching) at the ramp joins.
- A map so tight that a careful learner can't get either vehicle round it.

## Constraints from the existing code

- `EnvironmentId` (`src/contracts.ts`) is the union every map-keyed record extends:
  `MENU_ORDER`, `PROMOTED_ENVIRONMENT_IDS` and `environmentDimensions`
  (`src/world/environments.ts`), loader checks (`src/world/assets.ts`),
  `ambientSchedules` (`src/world/actor-schedules.ts`), `mapLayouts`
  (`src/world/maps/index.ts`), `tools/generate-assets.mjs`,
  `tools/asset-workflow.mjs`, `tools/asset-designs/*`, the main-menu picker and
  `src/messages.ts` labels.
- **Colliders** are `ColliderBox { id, kind, centerM, halfExtentsM, yawRad }`
  (`src/runtime-types.ts`). Box consumers that assume yaw only today:
  `addColliderBoxes` (`src/world/colliders.ts`, cannon body quaternion),
  `rayBoxDistance` in `src/views/cameras.ts` (chase-camera occlusion, which also
  skips `ground` boxes), `src/sensors/actor-rays.ts`, `src/world/footprint.ts`,
  `src/views/trajectory.ts`, the layout test utilities
  (`src/world/maps/layout-test-utils.ts`) and the generator's layout art
  (`tools/asset-designs/layout-art.mjs`).
- **Vehicle physics** is a cannon-es `RaycastVehicle` subclass (`src/vehicle/rig.ts`).
  The wheel rays already follow whatever surface they hit, so tilted ground boxes
  need no wheel changes. Creep: `CREEP_MAX_ACCEL_MPS2 = 0.5`. Drive force: sedan
  2400 N / 1450 kg (≈1.66 m/s²), CUV 2600 N / 1400 kg (≈1.86 m/s²); rolling
  resistance 0.015 g (≈0.15 m/s²). At a 1:7 grade (gravity ≈1.38 m/s²) the sedan
  has only ≈0.13 m/s² to spare, which is too little. **The ramp grade is 1:8
  (≈7.1°, gravity ≈1.22 m/s², sedan margin ≈0.29 m/s²) or gentler.** The builder
  may choose a gentler grade if the climb test or the drive-through shows it is
  needed.
- **Tyre edges** (curbs, wheel stops; `src/vehicle/tyre-edges.ts`, `rig.ts`)
  assume one ground level: when the wheel ray misses, the edge support falls back
  to `lowestEdgeBottomY`, the lowest edge box's bottom across the whole map.
  So this map has **no curb or wheel-stop colliders above L0 and none on ramps**.
  Lane edges on upper floors and ramps are parapets, kerb-height walls drawn as art
  with `obstacle` colliders, or painted lines.
- **Spawn and settling**: `sandboxSpawn` puts the chassis at
  `centerOfMassHeightM` above y = 0, and the rig settles there. Free-drive spawn on
  this map is on L0 (flat), so no change is needed. Spawns on upper floors (for
  subtask 4) add the floor height.
- **Regions** (`OrientedRegion`) already carry a full `centerM: Vec3Data`, but
  everything reads only x and z: `src/render/lesson-scene.ts` draws them at a fixed
  y of 0.015, and the parking evaluation (`src/lessons/parking.ts`) tests the
  footprint in plan. Floors at different heights overlap in plan, so both must
  respect `centerM[1]`.
- **Props** (`PropPlacement { id, kind, x, z, yawRad }`) and **actor paths**
  (`GroundPoint = [x, z]`) are 2-D today.
- **Layout routes** (`MapLayout.route: GroundPoint[]`) and the route-clearance and
  narrowest-width helpers sweep a footprint in plan against every collider. With
  stacked floors a 2-D sweep would collide with the pillars of the floor below.
- The garage-only loader rules (`Pillars`, `Ceiling`, required
  `WheelStopTemplate`) stay garage-only. The new map follows the layout-map
  contract from #52: root `carpark asset`, `Ground` at y = -0.12 spanning the
  dimensions (the L0 slab), `ParkingMarkings`, `WallsAndCurbs`, hidden
  `PedestrianTemplate`, and `PropTemplates` as the placement list needs.
- GLBs are original, deterministic, generated by `tools/asset-designs/*.mjs`,
  CC-BY-NC-4.0, flat-shaded unlit colours from `palette.mjs`.

## Engine changes

### Tilted boxes

- `ColliderBox` and `LayoutSolid` gain an optional **`pitchRad`** (absent = 0).
  Convention (my call): the box is first pitched about its local X axis, then
  yawed about world Y, so `q = yaw(yawRad) * pitch(pitchRad)`. Positive pitch raises
  the box's local **-Z** end. Yaw 0 faces -Z as everywhere else, so a car at the
  ramp's yaw driving forward over a positive-pitch ramp climbs.
- `pitchRad` is allowed on `ground` and `obstacle` kinds. A non-zero pitch on
  `curb` or `wheel-stop` is a validation error (tyre-edge code is flat-only).
- One shared, pure **ray-versus-oriented-box** function (world ray → box local
  frame through the inverse rotation → slab test) replaces the yaw-only versions in
  the camera and actor-ray code. Its output for zero pitch must match the current
  functions exactly, which existing tests cover.
- `addColliderBoxes` builds the cannon quaternion from yaw and pitch.
- `LayoutSolid.kind` widens to include **`ground`** (floor slabs and ramps the
  runtime collides and the generator draws as drivable surface). New art kinds as
  needed (suggested: `slab`, `ramp`, `pillar`, `parapet`).

### Ground and sensors

- Proximity sensors skip bodies whose collider kind is `ground` (decision 3). They
  already take an `ignored` body set, so this goes through that or a kind lookup.
- **Chase-camera occlusion** includes ground boxes that lie **above** the car, so
  the camera doesn't pass through the ceiling slab. The floor the car stands on and
  the ramp under it must not pull the camera in. (Suggested rule: ignore ground
  boxes whose top surface at the car's x, z is at or below the car's wheel contact
  height plus a small margin.)
- **Overhead inset** (my call): on `garage` the `Ceiling` node sits on
  `OVERHEAD_EXCLUDED_LAYER`. That can't work here, because each upper slab is a
  ceiling for one floor and the floor for the next. Instead the overhead camera's
  **near plane is moved** so it starts just below the lowest ground surface above the
  car (found from the ground colliders at the car's x, z). The inset then shows the
  car's own floor on L0, L1 and under-deck ramp sections, and the full view on the
  roof. This is a camera-only change, so the GLB node contract stays as in #52, and
  garage behaviour doesn't change (its ceiling exclusion stays). The review page's
  overhead captures on each floor use the same rule.
- **Body contact with ground stays a contact** (my call). The car's body touching a
  ramp crest or a slab underside counts as a collision, exactly as it does today
  (`contactStop` in free drive, a `collision` failure in lessons): in real life
  scraping the car is a fault. The geometry has to make this avoidable. Ramp grade
  changes at the joins stay under both vehicles' approach, departure and break-over
  angles, and headroom over every ramp leaves room above the taller CUV.
- Ground-hugging overlays (trajectory lines, region and spot markings) are drawn at
  the height of the surface under them, or for regions at `centerM[1]`, plus the
  current small offset, instead of a fixed y.

### Floor heights for data

- `PropPlacement` gains an optional **`y`** (floor height, absent = 0). Prop
  colliders and render clones use it.
- Ambient actor paths gain an optional constant **floor height** per actor (my
  call: one height per actor, so no actor uses a ramp). Actor boxes and actor rays
  use it.
- `MapLayout.route` points gain an optional y (or the route becomes per-floor
  segments). The route-clearance and narrowest-width helpers test a footprint at
  that height against only the colliders it can touch: the floor's own vertical
  band, not the pillars below or the slab above. On a ramp segment the footprint's
  y follows the slope. The exact representation is the builder's call.
- **Parking evaluation** treats a region as reachable only when the vehicle is on
  its floor: `|vehicle ground-contact y − region.centerM[1]| ≤ 0.5 m` (my call on the
  threshold). The lesson region meshes draw at `centerM[1]`. Values for all existing
  scenarios are y = 0, so their results don't change.

## The map: `carpark`, about 36 x 8 x 40 m (starting numbers, builder refines)

- **Floors.** L0 ground floor at y = 0 (the `Ground` slab). L1 deck top at
  y = 2.8. L2 open roof deck top at y = 5.6. Slabs about 0.25 m thick, so the
  covered floors have about 2.55 m headroom, plus beams if drawn. The CUV (1.62 m)
  and sedan (1.45 m) fit with margin. A **new roof-to-ceiling clearance test** (my
  call; the existing head-clearance test is about the driver's eye inside the
  cockpit) checks that both vehicles' roofs clear every slab and beam along the
  route, including where a ramp passes under the deck above.
- **Street entrance.** The car spawns on L0 at the entrance, just inside the
  building line, facing into the building on the circulation route.
- **Ramps.** Straight single-lane ramps about **3.6 m** wide between parapets
  (tight, shared by up and down traffic, as in small Vietnamese buildings), at
  **1:8 or gentler**, with short flat landings at top and bottom. Rise 2.8 m means
  about 22.4 m of slope per ramp. Suggested arrangement: stacked ramps along one
  long side (L0→L1 directly under L1→L2, a constant 2.8 m apart), so on each floor
  you drive a one-way loop from the arrival end round to the departure end. A
  switchback is also acceptable. The builder picks whichever fits 40 m better.
  Ramp joins overlap the slab inside its thickness, with the top surfaces meeting
  at the floor line.
- **Tight lanes.** One-way aisles about **4.0–4.5 m** wide between pillar lines,
  narrow enough that a careless turn touches a pillar. Each floor's loop has at
  least two 90° turns around a pillar.
- **Angled bays.** 60° (or 45°) **diagonal bays** about 2.5 x 5.0 m, painted, angled
  to suit the one-way flow, on at least one side of each aisle. Pillars between
  some bays. A few bays hold parked cars (existing parked-vehicle clones, at floor
  height). At least two empty bays per floor are recorded in `parkingSpots`.
- **Edges.** Parapets (about 1.0–1.1 m) at deck edges and along both sides of every
  ramp, as `obstacle` colliders, so no car can drive off a deck or ramp. No curbs
  above L0.
- **Details that sell the place** (visual only, inside walls): a stair/lift core
  block (solid obstacle), floor-level signs ("L1", arrows), a ticket barrier
  housing at the entrance kept clear of the route, ceiling beams on covered floors
  (above headroom).
- **Ambient actors:** a pedestrian walking between the stair core and parked cars on
  L0, and another on the roof deck L2. Both are flat paths at their floor height.
  No actor uses the ramps.
- **Map picker label:** "Bãi đỗ xe nhiều tầng" (my call, in the tone of the others).
  Menu position after `park`.

## Asset approval and delivery

Same process as #52 (`docs/asset-pipeline.md`, PR #54). One PR that pauses for
review. The builder implements the engine changes, layout, generator, loader,
colliders, props, actors and picker, produces the candidate GLB and its review
page (driver-seat, chase and overhead captures on each floor and on a ramp, plus
triangle, byte and draw-call metrics), and **stops**. After the developer approves
the captures and hash, the same PR promotes the GLB, records the hash in
`docs/asset-pipeline.md`, and finishes the new-map end-to-end checks. Existing
GLB hashes stay as recorded. PR title/body: "Closes #53 · Part of #44". Screenshots
in the PR body use absolute commit-pinned URLs.

## Testing

- **Ray-versus-oriented-box**: hits, misses, ray starting inside, and grazing cases
  for pitched and yawed boxes. It must equal the previous yaw-only results on zero
  pitch.
- **Collider wiring**: cannon body orientation matches `yawRad`/`pitchRad`. Pitch on
  a curb or wheel stop is rejected. Existing maps' collider lists don't change.
- **Ramp physics** (headless, both vehicles): from a standstill at the ramp foot,
  full throttle reaches the top deck. P and the parking brake each hold the car
  still on the ramp, up-facing and down-facing. Releasing the brake in D with no
  throttle mid-ramp rolls back. Driving over every ramp join keeps all four wheels
  in contact, with no chassis pitch-rate or vertical-speed spike beyond a bound the
  builder sets from flat-ground driving, and no body contact with any ground box.
- **Overhead inset**: on L0 and L1 the overhead camera's near plane sits below the
  slab above the car. On the roof and on the other maps it's unchanged.
- **Sensors**: approaching a ramp foot head-on gives `clear` on all sensors. A
  parapet or pillar still reports.
- **Camera**: on L0 and L1 under a slab, the chase camera stays below the ceiling.
  On a ramp, the camera isn't pulled in by the ramp under the car.
- **Parking evaluation**: a car on L0 directly under an L1 spot isn't inside it.
  A car in the L1 spot is. Existing scenario results don't change.
- **Layout tests**, as for #52: colliders inside the map bounds, spawn clear, route
  clear end to end for both vehicles (floor-aware sweep), narrowest width recorded,
  at least two parking spots per floor, each fitting both vehicles.
- **Generator and loader**: deterministic bytes, dimensions, contract nodes,
  templates, triangle and byte budgets. Existing GLB hashes are unchanged.
- **Actors**: paths lie on their floor's walkable area, clear of solids.
- **UI**: the picker lists six maps and free drive loads `carpark`.
- **Playwright**: free drive loads and renders `carpark`. Draw-call and benchmark
  checks stay within limits.
- Software tests don't show that the map is good to train on. The developer's
  review of the captures and a drive-through up to the roof and back is the check.

## Left to the builder

- Exact layout, coordinates, ramp arrangement (stacked vs switchback), bay angle
  (45° or 60°), and the artwork, within the intents above.
- Exact ramp grade at 1:8 or gentler.
- How routes carry height (optional y per point, or per-floor segments).
- How sensors identify ground bodies (ignored set vs kind lookup).
- The camera's "ground above the car" rule details.
- Message keys.
- Template choice for any new props (e.g. barrier housing), merged vs instanced.
