# "Hầm gửi xe B1": basement rebuild (design)

Part 2 of 3 of issue #117, "Improve maps immersion". Part 1 rebuilt the one-way street
(`2026-12-22-one-way-street-design.md`, pull request #126). Part 3 covers the other four maps. This
spec covers the basement (`garage`) only.

Items marked **(my call)** were not decided by the user. They can be changed at review.

## Intent and why

Free drive in the basement should feel like a real Vietnamese basement car park, and the linked
lessons should still teach the same skills. (This is my reading, put to the user, who went on
without correcting it. The issue gives no reason.)

Today the map is one bare 30 x 30 m room, 5.6 m high, with four pillars and three painted bays. It
has no parked cars, so the obstacles switch is disabled. Its south side is open to empty space with
nothing to stop the car. One car appears and vanishes beside the walls, three walkers follow them,
and the only sound of its own is a room hum.

## Goals

1. More to drive: a parking floor with a one-way loop, a ramp up, a covered lane at street level
   and a ramp down, driven as one continuous circuit.
2. Make it look and sound like a basement under a Vietnamese apartment or office block.
3. Traffic that arrives from the street and leaves to it, and walkers with somewhere to go.
4. Close the map: no gap to empty space.

## Non-goals

- A second basement level. The user chose one level with ramps.
- Cars that park themselves, moving barrier arms, lifts that open, or mirrors with a live reflection.
- New lessons, tickets, payment or traffic-rule scoring.
- Sample-based audio. Sounds stay synthesised.
- Changes to the other five maps, apart from shared code that keeps their behaviour the same.

## Anti-goals

- Making lessons 1, 2 or 6 easier or harder, or loosening their pass criteria.
- Raising asset budgets, or any sound that could be mistaken for the parking sensor's beep.
- Traffic that drives against the one-way direction.

## Constraints

- Environment id stays `garage`, so saved progress, history and the last chosen map still work. The
  name "Hầm gửi xe B1" stays.
- The gates in `docs/asset-pipeline.md` hold: at most 30,000 environment triangles, 5,000,000 bytes
  per vehicle and map pair, and 100 main-pass draw calls in free drive (140 in lessons).
- The user approves the new GLB by hash and captures before it goes into `public/assets`.
- The ground mesh is centred on the origin, and lessons use map coordinates, so the lesson area
  stays where it is.
- The loader needs the `Pillars`, `Ceiling` and `WheelStopTemplate` nodes on this map.
- Moving actors stand on one fixed floor height today, so cars cannot use a slope yet.

## Approaches

**How it is built.** One shared plan, as for the street: the map moves onto `MapLayout`, which drives
both drawing and collisions. The user picked this for part 1. Extending the present hand-written
lists was dropped, because drawing and collisions could drift apart.

**How much basement.** The user picked *loop and ramp* over *loop only* (simpler, but less to
drive) and *two levels* (thinner detail, and close to the multi-storey car park).

**How the ramp meets the street.** The user picked the first:

1. **Two ramps joined at the top.** Keeps the learner driving without turning round. Takes the
   most space.
2. **One wide two-way ramp.** Smaller, but the learner must turn round or reverse down.
3. **One ramp up, exit only.** Least work, but the learner is stuck at the barrier.

## The basement

Yaw 0 faces -Z and right is +X. Positions are in metres. North (-Z) is the street.

```text
  z=-39     .   ->->- cars leave | cars arrive ->->-    .   street, one way
  z=-34     [gate out] booth + solid street front [gate in]
  z=-29     >  >  >  >  >  top lane (y = 3)  >  >  >  >  >  v
  z=-26     ^ |------------------ wall ------------------| v
            ^ |  bays         north aisle >         bays  | v
   ramp up  ^ |  bays  ^  +--------------------+  v  bays  | v  ramp down
  z=0       ^ |  bays  ^  | lesson bays, z = -5|  v  bays  | v
            ^ |  bays  ^  |  cross aisle >     |  v  bays  | v
            ^ |  START ^  +--------------------+  v  bays  | v
  z=17      ^ <  <  <  <  <   south aisle   <  <  <  <  <  <
  z=20      |   motorbikes   |  lift lobby  |   stairs     |
```

| Part | Position |
|---|---|
| Ground (`environmentDimensions`) | 52 x 7 x 84, centred on the origin |
| Parking floor | x = -20.75 to 20.75, z = -25.6 to 28 at most, floor at y = 0 |
| Ceiling over the floor | underside at y = 3 |
| West and east aisles | x = -15.4 to -9.4 and 9.4 to 15.4 |
| Cross aisle | z = -4 to 2 |
| North and south aisles | z = -20.4 to -14.4 and 14 to 20 |
| Middle bays, two double rows | x = -9.4 to 9.4, z = -14.4 to -4 and 2 to 14 |
| Outer bays | against the north wall and the walls beside the ramps |
| Ramp lanes | x = -25.6 to -21 (up) and 21 to 25.6 (down) |
| Slopes | foot at z = 0, head at z = -24: 3 m in 24 m, 1:8 as in the car park |
| Top lane | y = 3, z = -32 to -26, under a roof |
| Gateways | x = -25.6 to -20.5 (out) and 20.5 to 25.6 (in), raised barrier arms at about z = -33.5 |
| Street front | solid, x = -20.5 to 20.5, z = -36 to -32, with the ticket booth at a gateway |
| Street strip | z = -41.5 to -36, one way towards +X, with shop fronts on its far side **(my call)** |

South of the service rooms the ground runs on unseen behind a wall, only because it must be centred.

I checked the full circuit, the floor loop, the cross aisle, both street turns and the way out of the
starting bay, with both cars at near full steering lock (radius 3% over the least) against the walls
and rows in this table. The least clearance while driving was 0.55 m, and 0.45 m behind the car in
the starting bay, before pillars and furniture. Those must keep at least 0.4 m on the same lines
**(my call)**. The plan may move anything outside the
lesson area by up to 1 m, and may shrink the service rooms.

- **Direction:** everything runs clockwise, all right turns. South aisle west; west aisle north;
  north and cross aisles east; east aisle south. The ramp up is on the west and the ramp down on the
  east. The learner may drive the wrong way; signs and arrows say no, and nothing scores it.
- **One floor per place:** no two drivable surfaces lie above each other. The floor height is a
  single function of x and z, used by the ramps, the traffic and the tests.
- **Spawn:** in a free outer bay beside the west aisle, at about (-18.1, 7.5), facing the aisle (+X)
  **(my call)**. The bays either side stay free. A learner who has not set off is then in nobody's
  way; starting in an aisle would stop all the traffic. This replaces the shared development yard
  spawn for this map only.
- **Leaving:** both barrier arms stand raised, since traffic passes under them **(my call)**. An
  unseen boundary just beyond them, about z = -34.3, ends the drive with "Hết khu vực lái". The parking
  sensors ignore it, as on the street.
- **Closed edges:** walls close every other side, including both ramp lanes.
- **Ceiling:** solid overhead, as in the car park, so the chase camera stays under it. It stays out
  of the overhead inset.
- **Weather:** the whole drivable map is under cover, so it stays dry, with indoor light and no
  falling rain. The sky's colour shows past the gateways. The street strip must look right by day and
  at night under that light; the review captures cover both.

### Pillars and ids

The four pillars at (±9, ±8) keep their position, footprint and ids, since lesson 6 teaches parking
beside them. New pillars stand between bays, on a regular grid, outside the lesson bounds
(x = ±8.5, z = ±13.5). History labels in `src/ui/attempt-summary.ts` cover every new solid, and
attempts saved against the old walls must still show a label.

## Lessons 1, 2 and 6

- Spawns, targets, bounds, obstacles, moving people and cars, conditions and strictness do not
  change.
- Cars and motorbikes placed by the map inside the lesson bounds, or on a lesson actor's path, are
  free-drive only. The rule covers drawing and collisions together. The rest of the basement keeps
  its parked cars in lessons, within the draw-call limit.
- All of the map's painted bays are hidden in lessons, as today, because each lesson draws its own.
- The middle of the floor is therefore open in lessons, as it is now. Ambient traffic and walkers
  do not run in lessons, also as now.
- The lower ceiling changes how lessons look, and keeps the chase camera lower. It must not change
  sensor readings.

## Traffic and walkers

- **Cars:** three schedules, at the existing 10 km/h.
  - Two come in by the ramp down, go along the south aisle, round the floor once and out by the ramp
    up. One uses the north aisle and the other the cross aisle.
  - One takes the short way: down, along the south aisle and straight up.
- **Coming and going:** cars start and end behind the solid street front, between the two gateways.
  An arriving car starts at about x = 5.5 and turns right into the way in. A leaving car turns right
  out of the other gateway and ends at about x = -5.5. The learner must not see a car appear or vanish
  from anywhere they can drive: the furthest view in through the way out reaches x = -8.5, and the
  way in is the mirror image. A test covers it.
- **Slopes:** a car's height and tilt follow the floor. Contact, blocking, sensors, lamps and
  shadows use its true height, so a car on a ramp and a car on the floor beside it do not touch,
  block or sense each other. Sound does not: the volume and pan of its engine follow the distance
  in plan, whatever the height. This is new shared code; actors on flat floors must behave exactly
  as before.
- **Blocked cars wait** for as long as the learner stays; they do not pass or turn back. A learner
  who stops on a driving lane therefore holds up the queue until moving on. Cars do not
  roll while waiting on a slope.
- **Giving way:** cars give way to each other where their routes meet: the lane from the ramp down with
  the east aisle, and the cross aisle with the east aisle. Two cars must never wait for each other for
  good. Cars coming out of the cross aisle or the east aisle also give way there to a learner on
  the lane they join **(my call)**: short of its line, a car waits while the learner stands in its way
  out, or at their present speed would be in it before the car is clear. A learner standing short of
  it, in a bay or at the start, or driving away, holds nobody. Past its line a car only brakes for a
  learner in its path. Cars from the ramp down do not do this: theirs is the main lane.
- **Top lane:** only the learner drives it, between the ramps. At its east end a stop line and a sign
  tell the learner to give way to cars coming in **(my call)**. Cars brake for a learner in their
  path, as on every map; they do not predict one who is about to pull out.
- **No car appears** while the learner stands where it would come in.
- **Walkers:** three routes, starting and ending at doors so nobody vanishes in the open
  **(my call)**: lift lobby to the motorbike area's door, lift lobby to a stair door in the north
  past the parked cars, and stair door to the lobby. They cross aisles at marked crossings, and
  nobody walks on a ramp. They step aside and yield by the existing rules.
- At most five moving actors are visible at once, the existing cap.

## Details

- **Bays:** numbered, 90 degrees, about 2.5 to 2.9 m wide and 5.2 m deep. Eight to twelve hold
  parked cars in free drive, spread so that rows look used. At least six stay free, counting the
  starting bay and the two beside it.
- **Service side (south):** the motorbike area with tight rows (at least 20 bikes, drawn from one
  shared template) behind a low rail; the lift lobby with glass doors and a lit sign; the stairs.
- **Gate:** the booth with a ticket window, raised arms, a height-limit bar and a "HẦM GỬI XE" sign.
- **Walls and ceiling:** pipes in two or three colours, cable trays, air ducts, sprinkler lines, hose
  cabinets, extinguishers, exit signs, pillar numbers and row letters, round mirrors at blind corners.
- **Floor:** arrows, stop lines, crossings, painted speed bumps, tyre marks, damp patches, drains.
- Lit faces only: no new light sources.
- Anything a car can reach collides. Things that hang stay above 2.2 m on every driving line and
  walkway.
- The obstacles switch now works on this map. Off hides parked cars and motorbikes; fixed furniture
  stays. Any text saying the switch does nothing here is corrected.

## Sounds

All go through the existing cabin filter, driving bus and beep ducking.

| Sound | Kind | When |
|---|---|---|
| Ventilation fans | Loop | On the floor; fades on the ramps |
| Room hum | Loop (existing) | As today |
| Street noise, and rain if it rains | Loop (existing beds) | Faint below, rising smoothly up the ramps to the top lane; traffic quieter at night |
| Motorbike with echo | Occasional | Day; rarer at night |
| Tyre squeak on the smooth floor, from afar | Occasional | Day; rare at night |
| Car door closing | Occasional | Day; rare at night |
| Lift chime | Occasional, soft, two falling notes | Day; rare at night |
| Water dripping | Occasional | Always |

"Day" is every time except night. Peaks follow the rules in `src/audio/mix.ts`. The chime must be
clearly lower and softer than the sensor's beep. There is no barrier or car-lock beep. Levels are
starting values and need a listening pass by the user. The car park's sounds do not change.

## Testing

- **Layout:** art and collisions agree. Both cars drive the full circuit and both floor loops at real
  steering limits. Headroom holds everywhere, including the slope heads. No gap lets a car out.
- **Physics:** both cars climb and descend the ramps, stop, hold on the parking brake and move off
  again without scraping.
- **Lessons:** route checks for 1, 2 and 6 pass for both cars, and all three can be completed in the
  browser. Their definitions are unchanged, and no map prop is near them.
- **Traffic:** in a long simulated run, no car moves against the one-way direction, leaves its floor
  height, jams for good or overlaps another. With a learner stopped anywhere on the circuit, cars
  wait, then carry on once the learner moves. With the learner still parked at the spawn,
  traffic flows freely.
- **Other maps:** existing traffic, prop, sound and draw-call tests pass unchanged.
- **Edges:** crossing either gateway ends the drive with its message, and the sensors stay quiet.
- **Sound:** schedules by time and weather, smooth change along the ramps, silence on pause, peaks.
- **Budgets:** triangles, bytes and draw calls, measured at the busiest traffic moment with every
  lamp, the wipers and a mirror highlight on.

Browser checks go through `npm run test:affected`. The pull request gets the `full-tests` label.

## Delivery and approval

This is its own pull request, separate from #126 and opened after #126 merges, because it builds on
that branch's shared code. The new GLB is generated outside the repository and reviewed with
`assets:review`. The user approves its hash and captures before it is copied into
`public/assets/environments`, and then drives and listens. The layout and the GLB change together, so
the check that public GLBs match the generator fails for `garage` until then.

## Risks

- **Cars on slopes** are the main new behaviour, and they touch code every map uses.
- **Draw calls:** the car park and the street already run close to the limit. If parked cars or
  lessons go over, fewer parked cars are placed; the limit does not move.
- **Queues behind a stopped learner** are longer here than on the street, because nobody passes.
- **The performance page** measures this map from its free-drive spawn, so results taken before and
  after this change cannot be compared. The page's notes must say so.
- **Offline download** grows by the new GLB, up to about 2 MB.

## Left to the builder

Exact bay count, numbering and pillar grid; furniture positions and colours; service room sizes;
actor start times; sound synthesis; how slope-following and give-way points are structured.
