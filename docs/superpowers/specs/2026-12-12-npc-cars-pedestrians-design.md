# NPC cars and pedestrians (part of #44 item 4)

## Intent

Issue #44 item 4 says the moving NPCs break immersion:

- **NPC cars** have incorrect proportions, their wheels don't turn, and their lamps and speed
  ignore the environment.
- **NPC pedestrians** walk a fixed pattern. On tight maps that can make them impossible to get
  past, and their routes don't fit the place.

The app exists for realistic practice, so other road users should look real and react the way
real ones do. The learner should be able to get past them the way they would in real life.

### Today (what this changes)

- `createParkedVehicle` (`src/render/parked-vehicle.ts`) clones the **learner's own** vehicle
  GLB and scales it **non-uniformly** into the actor box. The box is
  `CAR_HALF_EXTENTS_M = [0.9, 0.8, 2.3]` in `src/world/actor-schedules.ts`. A sedan (1.45 m tall)
  ends up stretched to 1.6 m, a CUV (4.35 m long) to 4.6 m, and the wheels and mirrors distort
  with the body.
- `src/render/actors-scene.ts` never moves the wheels. The only lamp it drives is
  `BrakeLampsLit`, shown while `pose.braking` is set. NPCs have no headlights.
- `src/world/actors.ts` runs each actor at a constant `cruiseMps`. It reacts only to:
  - Rule 1: the learner in its corridor → brake.
  - Rule 1b: other actors → yield.
  - Rule 5: held for `BLOCKED_WAIT_S` (3 s) → detour. Every ambient actor uses `turn-back`.

  A pedestrian therefore stops dead in the lane, then turns around.
- Ambient routes live in `ambientSchedules` (`src/world/actor-schedules.ts`): one or two straight
  walkers per map, sometimes down the middle of a lane.

## Goals

### Pedestrians: free drive and Test-Drive only

**Yield-or-go (the user's rule).** A pedestrian behaves as a real person does:

- If the learner's car is coming fast or is close, they stop and yield.
- If the car is slow or far away, they pass confidently, and the learner must wait.

**Measured as time to arrival.** The pedestrian looks at the stretch of path it is about to walk:
the next `GAP_LOOKAHEAD_M`, about 2 m, plus its own box. It asks whether the learner's car will
reach that stretch within `YIELD_GAP_S`, about 3 s.

- To answer, sweep the learner's footprint along its current heading. The sweep length is
  `|signedSpeed| × YIELD_GAP_S`, and it goes backwards when reversing.
- The pedestrian also yields when a *moving* learner (`|speed| ≥ ~0.5 m/s`) is within
  `YIELD_CLOSE_M`, about 2 m, of that stretch. This is "too close". *(Builder-check call: a
  stopped learner never makes them wait just by being near; otherwise a learner stopping to let
  someone cross would deadlock with them.)*
- A car that is stopped or creeping (`|speed| < ~0.5 m/s`) counts as slow, so the pedestrian
  goes. The one exception is when the car's footprint actually sits on the stretch, for example a
  car stopped on the crossing. Then the pedestrian waits, and after `HELD_BY_LEARNER_MAX_S`
  walks around it using the existing `offset` detour, never `turn-back`. *(My call.)*

**Yielding means stepping aside, not freezing in the lane.**

- *Walking along a lane, alley or aisle:* the pedestrian steps sideways to the edge (the wall,
  the kerb, the fronts of the parked cars) and waits there facing the lane.
- *About to cross a road or aisle:* the pedestrian waits at the kerb or edge, before stepping in.
- Once the yield-or-go check says "go" again (the car has passed, stopped well back, or gone
  slow and far), the pedestrian carries on. From a step-aside it rejoins the route after the
  car's footprint is clear.
- A stopped car parked beside a stepped-aside pedestrian does not trap them. "Slow and not ahead"
  means go, and they walk on along the edge line past the car.

**Committed means keep going.** A pedestrian whose box already overlaps the learner's swept lane
(mid-crossing, in front of the car) does not freeze or turn back. They keep walking at
`COMMITTED_PACE`, about 1.3× cruise, to clear the lane. Contact and near-miss scoring stay exactly
as today (Rules 3 and 4).

**Routes that fit each map.**

- **Two-way road:** walkers stay on the sidewalks. They cross only at the zebra (x = 20) and the
  mid-block crossing (x = -14).
- **Alley:** walkers keep to one side, beside the wall, never on the centre line.
- **Car park:** walkers use the aisle edges and the bay fronts. Each one stays on its own deck,
  as today.
- **Park:** walkers stay on the footpath. They cross the road only at the hedge gap.
- **Garage and roadside:** routes along the walls and sidewalks.

Each map gets a few more walkers than today, about 3–5, with staggered start times and periods
so there is no single obvious loop. Some routes run in the opposite direction.

### Cars: all modes

**True proportions.**

- NPC cars alternate between sedan and CUV by a fixed rule, never by the learner's choice:
  even-indexed car actors per schedule are sedans, odd-indexed ones CUVs. Each `car(...)`
  definition carries its `model`, so the box is static and lessons don't depend on the learner's
  car. *(Builder-check call.)*
- Each is scaled **uniformly** to its real `profiles[id].bodySizeM`.
- The car's **actor box** is that model's true length and height, and its **mirror width**
  (`mirrorWidthM`), so that mirrors count in every clearance:
  - sedan `[1.06, 0.725, 2.3]`;
  - CUV `[1.07, 0.81, 2.175]`.

  *(Final-review update: the measured mirror housings stick out about 4 cm past
  `mirrorWidthM / 2`, so the half widths carry a 0.04 m pad,
  `NPC_MIRROR_HOUSING_PAD_M`.)*

  *(Builder-check call.)* On the two-way road, the oncoming NPC cars can then no longer both
  squeeze through where the parked row narrows the road. As on a real narrow street, one gives
  way through the existing actor-yield rule (1b). The builder may nudge the NPC lanes within the
  carriageway; the road and the parked row stay as they are.

**Wheels.**

- All four wheels roll at the car's real travel: rotation = distance ÷ tyre radius, from
  `strideM`, which already holds the distance travelled. They stop when the car stops.
- The front wheels steer, following the turn of the route (corners, lane changes, detours):
  - angle ≈ atan(wheelbase × curvature), where curvature is yaw change per metre, eased so the
    wheels never flick at polyline vertices;
  - clamped to ±35°;
  - back to straight on straights.

**Lamps.** These are glowing lamp shapes only. **No new SpotLights**: CI's SwiftShader smoke
tests are sensitive to per-pixel lights.

- **Headlights** are on when either of these holds:
  - time of day is `night`, `sunset` or `daybreak`;
  - weather is `fog`, `light-rain`, `heavy-rain` or `storm`.

  Indoors (`isCovered` at the car's position) they are always on. The headlamp glow is
  emissive panels built at runtime on the front of the cloned car. No GLB change, so the asset
  pipeline's candidate review is not involved.
- **Brake lamps** light whenever the car is slowing: braking for the learner or another actor,
  or easing down for a corner or condition limit.
- **Turn signals** (`TurnSignalLeftLit` / `TurnSignalRightLit`, which already exist in the GLB)
  blink at about 1.5 Hz before the route turns or changes lane, and while starting a step-aside
  or offset detour. They stop once the turn is done.

**Speed that fits the conditions.** This applies to ambient cars only; lesson cars keep their
exact timing.

- **Corners:** before a route vertex whose turn is sharp, the car eases down so that lateral
  acceleration through it stays gentle (about ≤ 2 m/s², with a floor of about 1.5 m/s). It then
  speeds back up.
- **Weather**, outside covered areas:
  - `light-rain`, `heavy-rain`, `fog`: cruise × 0.7.
  - `storm`: cruise × 0.5.
  - Covered areas: no scaling.
- **Garage and car park** keep `GARAGE_CAR_MPS`, 10 km/h.
- **Giving way to crossing pedestrians** already happens through Rule 1b. The new behaviour must
  keep it: a car never drives through a committed or crossing pedestrian.

## Non-goals

- Free-roaming pedestrians on a walk graph (approach B, declined).
- Any change to **lesson pedestrians**. Scenario actors keep their scripted paths and today's
  behaviour, coach and realistic rules alike.
- New or changed GLBs, new NPC models beyond sedan and CUV, and body-colour variety.
- **Static parked cars** (props and lesson obstacles built by `createParkedVehicle`). They are
  stretched the same way, but fixing them changes prop and lesson colliders. NPC cars get their
  own factory, and `createParkedVehicle` stays as it is. This could be a later follow-up.
  *(My call.)*
- Real light sources for NPC headlights.
- Ramps: actors stay on one floor, as today.
- Wiper fix and gamepad mapping: #44 item 5, separate.

## Anti-goals

These would make the work a failure even if it technically ran:

- A pedestrian the learner still cannot get past on a tight map.
- A pedestrian that steps aside into a wall, a parked car or another collider.
- An NPC car that visibly clips a parked car, a wall or another NPC because its box changed or
  its mirrors overhang.
- Any lesson whose outcome or timing changes.
- A SwiftShader smoke-test regression.

## Approaches

| # | Approach | Trade-offs | Decision |
|---|---|---|---|
| A | **Extend today's NPC system.** New rules in `actors.ts` (yield-or-go, step-aside, condition and corner speed), better ambient routes per map, car visuals upgraded in the render layer. | Reuses the tested braking, multi-floor, scoring and detour machinery; lessons untouched. Walkers still follow authored routes. | **Picked by the user:** smallest change that delivers everything; cars and pedestrians share the speed and giving-way rules. |
| B | Free-roaming pedestrians on a per-map sidewalk and crossing graph with random routes. | Rejected: large rewrite, non-deterministic, lessons would need the old system alongside. | |
| C | As A, split into two sub-issues and PRs (cars, then pedestrians). | Rejected: two review rounds, and the same code touched twice. | |

## Design (decided)

1. **One sub-issue** under #44, one PR. "Closes #<sub> · Part of #44".
2. **Lesson pedestrians are untouched.** The new pedestrian rules run only for
   `schedule.kind === 'ambient'`.
3. **Car visuals apply everywhere.** True size, wheels and lamps apply in lessons too.
4. **Lesson cars keep their timing.** Lesson schedules use no corner or weather speed caps (lessons
   run at noon in clear weather anyway). If true-size car boxes shift any lesson scenario's
   timing or contact checks, retune that scenario's car path or entry so its outcome is
   unchanged. The existing scenario tests are the proof.
5. **Conditions reach the actor world** at creation. For example, `createActorWorld(schedule,
   rules, { conditions, environmentId })` is enough to apply the weather speed caps and the
   covered check. Headlight state is computed by a pure helper, something like
   `npcHeadlightsOn(conditions, covered)`, and drawn in `actors-scene.ts`.
6. **The pedestrian step-aside is authored per route, not discovered.** Each ambient pedestrian
   gives, per path segment, how it yields:
   - `along`: step sideways to `side` by `lateralM`;
   - `crossing`: wait at the segment's start.

   Map tests check that every step-aside spot and every edge line is clear of that map's
   colliders and props. Extend the existing `layout-test-utils` checks.
7. **The determinism and deadlock guarantees of `actors.ts` stay.** Same inputs give the same
   poses. Only one-way yields between actors, and every hold has a timeout.
8. **A second vehicle GLB is loaded** for the alternate NPC model, when the session has any car
   actor. It goes through the same `loadSceneAssets` validation as the learner car.
9. **The ambient cap is raised.** `MAX_AMBIENT_ACTIVE` may go from 3 to 5 to make room for the
   extra walkers. Check it against the SwiftShader smoke tests and `npm run test:browser`.

## Left to the builder

- Exact constant values within the ranges above: `YIELD_GAP_S`, `YIELD_CLOSE_M`,
  `GAP_LOOKAHEAD_M`, `COMMITTED_PACE`, corner limits, blink rate.
- Exact new routes per map, within the per-map rules above.
- How the step-aside is represented as a path. Reusing `offsetPath`, a new `PathGeometry`, or a
  lateral offset on the cursor are all fine.
- Turn-signal trigger thresholds.
- Steering smoothing method.
- Where the headlamp panels sit on each model, and their shape.
- File split and test layout.
- README note and screenshot, following the earlier #44 PRs: one NPC-at-night shot and one
  step-aside shot, in `docs/images/`.
