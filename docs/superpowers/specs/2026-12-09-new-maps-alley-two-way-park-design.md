# New Maps: Alley, Two-Way Road, Park (issue #44, subtask 1)

Status: approved 2026-12-09. Sub-issue nguyenviettung7691/park-core#52 of #44,
part 1 ("Add more maps for learners that reflect the more difficult real-world
situations"), refined in a brainstorming conversation on 2026-12-09.

## Intent

Park-Core has two maps today: the B1 `garage` and the `roadside` street. Both are
open and forgiving. Learners in Vietnam park in much tighter, messier places:
narrow alleys lined with motorbikes, small two-way streets where people step
out to cross, and park or country-road verges with stones and branches on the
ground. This work adds three maps that put the learner in those situations so
the later subtasks (weather, Test-Drive configuration, lesson review) have
somewhere to happen.

## Decisions made in the conversation

1. **Scope:** three flat maps in this subtask — alley, small two-way road,
   park / country road. The **small multi-storey car park** (ramps between
   floors, tight lanes, diagonal bays) moves to its own sub-issue, because
   ramps need tilted ground, physics changes and lesson regions at more than one
   height. That sub-issue is created alongside this one.
2. **Obstacles are in fixed positions.** Lessons, tests and screenshot checks all
   assume a deterministic world. Random or learner-chosen placement belongs to
   subtask 3 ("configure world elements").
3. **Approach B (decided):** each map's GLB holds only the permanent world (ground,
   road, walls, curbs, buildings, trees, markings). Movable obstacles (motorbikes,
   rocks, branches, litter) are **hidden templates** shipped in the GLB, the same
   pattern as `WheelStopTemplate`, and a **placement list in TypeScript** says
   where each copy goes and adds its collider. Parked cars reuse the existing
   parked-vehicle clones (`createParkedVehicle`).
4. **Reachability:** Test-Drive (free drive) gets a basic **map picker** now, so the
   new maps can be driven before subtasks 3 and 4 land. Subtask 3 extends it.

## Goals

- Three new environment ids, each with a generated GLB, colliders, ambient actors
  and a fixed obstacle placement list:
  - `alley` — narrow lane with tight corners and parked motorbikes / cars on the
    sides.
  - `two-way` — small two-way road with occasional pedestrians crossing and
    motorbikes / cars parked at the roadside.
  - `park` — country road through a park, with paved or gravel verges large
    enough to park on, and small stones, rocks, branches and litter on the ground.
- Each map has at least two places a learner can park (marked or obvious), so free
  drive on it is useful and subtask 4 has targets to choose from.
- Free drive can be started on any of the five maps from the main menu.
- The new obstacle and placement system is data-driven, so subtask 3 can switch
  obstacles on and off or reposition them without regenerating GLBs.
- Every new GLB passes the asset workflow's candidate review and developer approval
  before it is promoted to `public/assets/environments`.

## Non-goals

- The multi-storey car park (own sub-issue).
- Lighting, time of day, weather (subtask 2).
- Configuring pedestrians, obstacles or weather in Test-Drive (subtask 3). This
  subtask adds only the map choice.
- New or changed lessons, and the observation-timing relaxation (subtask 4). The
  five existing stages keep their current maps and coordinates.
- Moving motorbikes, cyclists, junctions, traffic lights, open-world traffic.
- Random placement.

## Anti-goals

- Changing anything a current lesson depends on: `garage` and `roadside` GLBs,
  colliders, scenarios and their approved SHA-256 hashes stay byte-identical.
- Bypassing the asset candidate review gate (CLAUDE.md, `docs/asset-pipeline.md`).
- Breaking the gates: <=30,000 environment triangles, <=5,000,000 bytes per
  vehicle/environment pair, <=100 sandbox main-pass draw calls.
- Cluttering a map so much that a normal car cannot get through it with care. Every
  map must be drivable end to end by both the sedan and the CUV.

## Constraints from the existing code

- `EnvironmentId` in `src/contracts.ts` is the union every map-keyed record uses:
  `environmentDimensions` and loader checks in `src/world/assets.ts`,
  `environmentColliders` in `src/world/colliders.ts`, `ambientSchedules` in
  `src/world/actor-schedules.ts`, `tools/generate-assets.mjs` (`allAssetIds`,
  dimensions) and `tools/asset-workflow.mjs` (asset ids, pair-size check, review
  pages). All of them extend to the new ids.
- The loader requires one root node named `<id> asset`, a `Ground` at y = -0.12
  spanning the map dimensions, and `ParkingMarkings` and `WallsAndCurbs` groups.
  New maps meet the same contract. Garage-only rules (`Pillars`, `Ceiling`,
  required `WheelStopTemplate`) stay garage-only.
- Colliders are boxes that can only rotate about the vertical axis (`yawRad`), on
  flat ground at y = 0. Everything in these maps fits that.
- Curbs are 0.11 m tall and use the `curb` collider kind; art and colliders move
  together.
- Actors are pure logic on straight-segment paths (`pedestrian`, `car` in
  `actor-schedules.ts`); free drive uses looping `ambient` entries with
  `realistic` rules.
- All GLBs are original, deterministic, generated by `tools/asset-designs/*.mjs`,
  CC-BY-NC-4.0, flat-shaded unlit colours from `palette.mjs`.

## Map designs

Dimensions are the GLB bounds (x width, y height, z length) in metres. Layouts are
the builder's to refine within these intents; the numbers are starting points.

### `alley` — about 40 x 8 x 40

- A lane about **3.2 m** wide between two-to-three-storey building fronts (walls
  as obstacle colliders), forming a **Z or L route with two 90° corners** whose
  inside corners are tight enough that a careless turn touches the wall.
- Parked **motorbikes** in rows along one side in places, narrowing the usable
  lane to about 2.6 m; one **parked car** tucked into a recess.
- Small details that sell the place: doorsteps, shutters, a plant pot or two
  (visual only, inside the building footprint).
- Parking: at least two **recesses / gaps between houses** where a car can nose in
  or parallel park.
- Ambient actors: one pedestrian walking the alley; one car entering and leaving
  slowly on the main straight.

### `two-way` — about 60 x 6 x 30

- A **two-lane road** (two lanes of about 3 m, dashed centre line) with **0.11 m
  curbs** and sidewalks on both sides; shop fronts or a fence behind the
  sidewalks.
- One **zebra crossing** plus one mid-block spot where pedestrians cross without a
  crossing.
- Motorbikes parked on the sidewalk edge, and parked cars along one kerb with
  **parallel-parking gaps** between them.
- Ambient actors: cars in **both directions**; pedestrians crossing the road at both
  crossing points on staggered loops; pedestrians walking the sidewalks.

### `park` — about 60 x 8 x 40

- A **country road** of about 5 m with no curbs, through parkland (grass ground,
  trees, benches, a low fence or hedge).
- Wide **paved or gravel verges / lay-bys** big enough to park on, marked by a change
  of surface rather than painted bays.
- Scattered **stones, rocks, branches and litter** on the road edge and verges.
- Ambient actors: a pedestrian or jogger on a footpath that crosses the road; one
  slow car on the road.

## Obstacle templates and placements

- **Templates in the GLB** under a hidden `WallsAndCurbs/PropTemplates` group:
  `MotorbikeTemplate`, `RockTemplate`, `StoneTemplate`, `BranchTemplate`,
  `LitterTemplate`. Each is centred on its origin at ground level, original
  artwork, low poly. Only the maps that use a template carry it. The loader hides
  every template; it requires a template only when that map's placement list uses
  it.
- **Placement list in TypeScript**, new module (suggested `src/world/props.ts`):
  per environment, an ordered list of `{ id, kind, x, z, yawRad }`. The list is
  data, so subtask 3 can filter or move entries.
- **Colliders per kind** (my call, for the builder to keep consistent):
  - `motorbike` and `rock`: solid `obstacle` colliders, so the car stops against
    them, the sensors see them and, once lessons use these maps, touching one is a
    collision.
  - `stone`, `branch`, `litter`: **visual only**, no collider. They are lower than
    either vehicle's ground clearance and the current physics has no way to drive
    over a small object convincingly; they are there to be noticed, not hit.
  - Parked cars: existing parked-vehicle clones fitted to their collider boxes.
- Props are part of the **map**, so they appear in free drive. Their colliders join
  the environment's colliders.
- **Rendering cost:** clones of one template on one map are merged into a single
  mesh (or rendered as one instanced mesh) so a map's props add a handful of draw
  calls, not one per prop.

## Test-Drive map picker

- The main menu's setup block, which already has the vehicle `<select>`, gets a
  **map `<select>`** labelled in Vietnamese (e.g. "Bản đồ lái tự do") with all five
  maps: Hầm gửi xe B1 (`garage`), Đỗ xe ven đường (`roadside`), Ngõ hẹp
  (`alley`), Đường hai chiều (`two-way`), Công viên – đường quê (`park`). The
  exact labels are the builder's call, matching the existing tone in
  `src/messages.ts`.
- **Free drive** loads the chosen map; lessons ignore it and keep their own map.
- The choice is remembered the same way the selected vehicle is
  (`progress.lastVehicle` in `src/storage/persistence.ts`).
- Default `garage`, so current behaviour does not change until someone picks
  another map.

## Asset approval

Per `docs/asset-pipeline.md`: generate the three new GLBs as candidates outside the
repository, extend `assets:check` / `assets:review` to cover the new ids, and
produce the review page (captures from the driver's seat, chase and overhead on
each map, plus triangle, byte and draw-call metrics). **The developer approves
the candidate captures and hashes before the GLBs are written to
`public/assets/environments`**, and the approved hashes are recorded in
`docs/asset-pipeline.md` like earlier promotions. Existing GLBs must keep their
recorded hashes.

**Delivery (decided):** one PR that pauses for review, as with #29 and #33. The
builder implements everything (generator, loader, colliders, props, actors,
picker), produces the three candidates and one review page, and **stops**. **One
review round covers all three maps.** After the developer approves the hashes and
captures, the same PR promotes the GLBs, records the hashes and finishes the
new-map end-to-end and sync checks. Until approval, tests that need the public
GLBs of the new maps may run against the candidate output, or be the last task in
the plan.

Each new GLB also carries the hidden `PedestrianTemplate` (existing convention).

## Testing

- Generator and loader tests for each new id: deterministic bytes, dimensions,
  contract nodes, template presence, triangle and byte budgets.
- Collider tests: every new map's colliders sit inside its ground; spawn poses are
  clear of every collider (including props) for both vehicles.
- Placement tests: every placement references a template the map carries; solid
  kinds produce colliders, visual kinds do not.
- Actor schedule tests for the new ambient entries (paths stay on walkable /
  drivable ground, crossings intersect the road).
- UI tests for the map picker (options, persistence, free drive uses it, lessons
  ignore it).
- A Playwright end-to-end check that free drive loads and renders each new map, and
  the existing draw-call / benchmark checks stay within limits.
- Software tests do not prove the maps are good to train on; the developer's review
  of the captures and a drive-through is the check for that.

## Left to the builder

- Exact layouts, coordinates, building and prop artwork within the intents above.
- Spawn pose for free drive on each map (clear, facing the most interesting route).
- Merged mesh versus instanced mesh for prop rendering.
- Message keys and exact Vietnamese labels.
- How to persist the map choice (follow the vehicle selection).
