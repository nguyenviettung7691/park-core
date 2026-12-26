# The alley, two-way street, park and car park (design)

Part 3 of 3 of issue #117, "Improve maps immersion". Part 1 rebuilt the one-way street
(`2026-12-22-one-way-street-design.md`, #126) and part 2 the basement
(`2026-12-23-basement-b1-design.md`, #130). This spec covers `alley`, `two-way`, `park` and
`carpark`.

Items marked **(my call)** were not decided by the user. They can be changed at review.

## Intent and why

After parts 1 and 2 these four maps feel empty beside the first two. Free drive in them should feel as
alive, and the linked lessons should teach exactly what they teach now. (My reading, as in part 2: the
issue gives no reason, and asks for the most work on the first two maps.)

What is wrong today:

- **Cars appear and vanish in view:** mid-lane in the alley, at the bare road ends of the two-way street
  and the park. The car park has no cars at all.
- **Edges:** a learner can drive off both ends of the two-way street and the park.
- **Sound:** each map has one sound of its own (dogs, market, birds, hum).
- **The car park has one ramp strip,** driven both up and down.
- **Walkers and cars sometimes overlap** on the alley and the park (found in part 2's checks).

## Goals

1. Traffic that comes from somewhere and goes somewhere, on every map.
2. A car park with a one-way circuit: up in the west, down in the east.
3. Richer Vietnamese detail and a layered soundscape on each map.
4. No open edge to empty space.

## Non-goals

- New lessons, tickets, payment or traffic-rule scoring; cars that park themselves; moving barrier arms;
  live mirrors; recorded audio.
- Larger drivable areas. The user approved keeping these maps at their size; the car park's new ramps are
  the one exception.
- The millimetre graze of a stopped learner near bends (all maps; a separate change).
- Changes to the street or the basement, apart from shared code that keeps their behaviour the same.

## Anti-goals

- Making lessons 3, 5, 7 or 8 easier or harder, or loosening their pass criteria.
- Raising any asset budget, or adding a sound that could be mistaken for the parking sensor's beep.
- Cars driving against a one-way direction, or visibly appearing or vanishing.

## Constraints

- Environment ids, names, saved progress and history stay valid. Attempts saved against a removed solid
  must still show a label.
- Budgets in `docs/asset-pipeline.md` hold: 30,000 triangles per environment, 5,000,000 bytes per vehicle
  and map pair, 100 main-pass draw calls in free drive (140 in lessons).
- The user approves each new GLB by hash and captures before it goes into `public/assets`.
- The ground mesh is centred on the origin and lessons use map coordinates, so lesson areas stay where
  they are.
- At most five moving actors are visible at once. Ambient traffic does not run in lessons.
- Unit tests must stay quick (#65): long traffic simulations are few and shared.

## Approaches

**Car park traffic.** The user picked *one-way cars* over leaving the car park without traffic. Cars could
not meet on the present strip, which is one lane wide and used both ways.

**Coming down.** The user picked the first:

1. **New ramps down**, in a strip outside the east side. Full one-way circuit for the learner too. Makes
   the map about 5 m wider.
2. **Share the present ramps.** No rebuild, but cars and learner would meet head-on in a walled lane.

**Delivery.** One design, two pull requests: the three outdoor maps with the overlap fix, then the car park
**(my call)**. One request would hold the simple maps back behind the car park's new structure.

**How it is built.** All four maps already use one shared `MapLayout` plan for drawing, collisions and
traffic. The car park reuses the basement's floor profile, queueing and give-way code.

## Rules for all four maps

Yaw 0 faces -Z and right is +X. Positions are in metres.

- **Beyond the edge:** the ground may grow past the drivable area to hold scenery and hidden stretches
  where cars start and end. The learner cannot go there: an unseen boundary, ignored by the sensors, ends the
  drive with "Hết khu vực lái", as on the street. The overhead inset keeps showing the drivable area
  at today's scale.
- **Hidden starts and ends:** no car may be seen to appear or vanish from any place, deck or camera
  a learner can use, apart from the overhead inset. A test covers sight lines from the drivable area.
- **Blocked cars wait** in free drive, as in the basement, for as long as the learner stays. They no longer
  turn back. Lesson actors keep today's behaviour. Two cars must never wait for each other for good, and
  no car starts while the learner stands where it would come in.
- **Head-on exception (my call):** where a car on the alley or the two-way street meets the learner nose to
  nose with no room to pass, it backs out after today's hold, tail first, all the way to its hidden start. Otherwise the
  learner would have to reverse the length of the lane.
- **Walkers** start and end at doors, gateways or behind scenery. They keep stepping aside and
  yielding by the existing rules, and never share a stretch with a car that is too narrow for both.
- **Overlaps:** no actor may drive or walk through another, wherever the learner is within the
  drivable area. The "wandering learner" test moves to a map where actors still detour, since cars in the
  basement no longer do.
- **Speeds** stay as they are per map.
- **Lesson areas** get no new prop, and nothing new stands within a lesson's bounds or on a lesson actor's
  path. New solids elsewhere must not change a lesson's sensor readings.
- **Details** use lit faces, no new light sources. Anything a car can reach collides. Things that hang stay
  above 2.2 m on every driving line and walkway.

## The alley (lesson 5)

The learner starts in lane A (x = -12) heading -Z, turns into the cross lane (z = -2) heading +X, then into
lane C (x = 12) heading -Z. All that stays, and so do the lane widths.

- **The car travels the learner's way.** It comes from a new side lane behind lane A's dead end, which opens
  as a gateway at about z = -9.2, carved from `alley-block-s`. The side lane bends out of sight. The car
  turns into the cross lane, goes down lane C and leaves by an open gateway in place of `alley-gate-c`,
  then round another bend out of sight.
- Unseen boundaries stand in both gateways. The gate behind the start stays shut.
- Lane A's dead end stops being a parking spot, since cars come through it. The cross lane's dead end and the
  parallel bay remain. Lesson 5's end wall at x = 19.2 stays.
- The car gives way at the corner to a learner in lane A who is about to turn, by the basement's rule for
  joining cars **(my call)**.
- **Clearance:** the car must make both turns at real steering limits. House `alley-house-s1` may stand
  back further if the turn out of the gateway needs it; nothing inside lesson 5's bounds may move.
- **Walkers** (three) use doorways, the yards at the corners and the cross lane's bay. Any stretch they share
  with the car is wide enough for both, or they wait in a yard or doorway until it has passed.
- **Details:** washing lines and cable bundles overhead, potted plants, plastic stools and a tea stall in a
  yard, letter boxes, meters, water tanks, a small shrine, air conditioners, posters and painted phone numbers.

## The two-way street (lesson 8)

- **Road ends:** the road runs on past x = ±29.5 and bends out of sight between more shop-houses. Boundaries
  stand at about x = ±29.
- The two cars, their give-way at the parked row, the start and the four walkers stay. The
  cars now come from and go to the bends.
- **The parked row** leaves no room for the learner and the car heading -X side by side. That car waits
  short of the row, at its east end, while the learner is beside the row or about to pull out along it
  **(my call)**. If both are already in, the head-on exception applies.
- A learner still parked at the start holds back the car heading +X, out of sight; the other keeps running.
- **Details:** awnings, street-food carts, stools, shop goods on the pavement, a school gate with a banner,
  street trees in planters, power poles with cable bundles, bins, signs and a bus stop.

## The park (lesson 3)

- **Road ends:** as on the two-way street, with the road curving away behind trees and hedges. Boundaries
  stand at about x = ±29.
- **A second car** runs towards +X in the learner's lane **(my call)**. It enters only when the learner's
  start and the lane behind it are clear, so a learner who has not set off holds nobody in view.
- The present car (-X) and three walkers stay, on the footpath and out through the hedge gaps.
- **Details:** more tree and shrub kinds, a pond with lotus and a fishing platform, a refreshment cart,
  a pavilion, exercise frames, bins, signs, lamp posts (unlit by day), a low temple gate in the distance.

## The car park (lesson 7)

North (-Z) is the top. The three decks (y = 0, 2.8 and 5.6), the bays, aisle A (southward) and aisle B
(northward) stay.

```text
        up strip                                     new down strip
  z=-22  +---------------------------------------------------+
         | arrive >  > |A|  <  <  <  <  |B| >  >  >  >  >  v  |   north aisle
  z=-11  | ^ |  bays   |v|  island bays |^|  bays   | | v     |
         | ^ |         |v|              |^|         | | v     |
         | ^ |         |v|              |^| lesson  | | v     |
  z=11   | ^ |         |v|              |^| 7's bay | | v     |
         | ^  <  <  <  |A|  >  >  >  >  |B|  <  <  <  < arrive|   south aisle
  z=22   +---------------------------[ in ]----------[out]---+
                 solid street front         street
```

| Part | Position |
|---|---|
| Up strip (west) | As now: x = -17.55 to -13.95, foot z = 11.2, head z = -11.2; now up only |
| Down strip (east) | x = 18.25 to 22.35, walled, same slope (1:8) and length; 4.1 m wide so that the turns fit |
| Down ramps | L2 to L1 above L1 to L0, both heading south, head z = -11.2, foot z = 11.2 |
| Deck openings | Through the east edge at the north aisle (L1, L2) and the south aisle (L0, L1) |
| Way in | The present opening at aisle B, x = 7.5 to 11.9 |
| Way out | L0 only, straight on south from the strip at about z = 22 |
| Street front and street | South of z = 22, about 2 m and 6 m deep, with shops on the far side; not drivable |
| Building over the street | From the west end to x = 7.5; traffic comes and goes under it at x = -10 |
| Ground | About 45 m wide; deep enough for the street, and centred on the origin |

*As built:* the ground is 56 m wide. The extra is scenery only, so that the overhead inset shows no sky on the east strip.

- **Circuit:** the learner can drive up in the west, cross the roof, come down in the east and, on L0,
  turn back into the south aisle to start again, all in one-way lanes. Driving the wrong way, including
  down the west ramps, is signed against but not scored.
- **One height:** the floor under a car depends on its deck as well as x and z, because ramps and decks lie
  above each other. Each traffic path carries its own heights. Cars on different decks never block,
  touch or sense each other.
- **Free-drive start:** in a square (90-degree) bay on L0, facing aisle A **(my call)**. It takes the place
  of some angled bays in the west row, because driving forwards out of an angled bay points up the one-way aisle.
  The bays beside and across from it stay free. Both cars must be able to turn right out of it in one go;
  if they cannot, the island bays opposite give way. Starting at the way in would hold up every car.
  Lesson 7 keeps its own start at (8.8, 16).
- **Barrier:** in free drive the arm stands raised, with an unseen boundary where it was lowered and another
  at the way out. In lesson 7 the arm is drawn and collides exactly as today, and L0's
  east opening is closed with a fixed barrier where the parapet stands now, so what the learner can touch and
  what the sensors read do not change **(my call)**.
- **Cars:** two, at the existing 10 km/h, in free drive only.
  - One makes the full tour: in from the street, L0, up to the roof, down and out.
  - One circles L1 without end: aisle A, south aisle east, aisle B, north aisle west. It is already there
    when the drive starts.
- **Coming and going:** the street runs two ways. A car comes from the west, turns left into the way in, and
  leaves by turning right out of the way out, heading west. Both ends lie under a building that spans the
  street west of x = 7.5, so they are hidden from the decks as well as from the ground.
- **Giving way:** the L1 car gives way to cars from both ramps. On L0, a car coming in gives way
  to a learner coming from the down ramp along the south aisle, by the basement's rule for joining cars.
  A leaving car and an arriving car give way to each other on the street without either waiting for good.
- **Walkers:** the three, one per deck, stay on routes from the stair and lift core. They cross aisles
  at marked crossings and never walk on a ramp.
- **Existing routes and tests** that go down the west ramp move to the east.
- **Details:** convex mirrors at ramp corners, height bars, hose cabinets, extinguishers, pipes, cable
  trays, a ticket booth, "LỐI LÊN", "LỐI XUỐNG" and "LỐI RA" signs, more parked cars and
  motorbikes in free drive, and water tanks and antennas on the roof. The obstacles switch hides parked vehicles.

## Sounds

All are synthesised, and go through the existing cabin filter, driving bus and beep ducking. Loops
continue; the rest are occasional. The present sound of each map stays.

| Map | Added |
|---|---|
| Alley | Loops: faint traffic, night insects. Occasional: passing motorbike, street vendor's call, kitchen clatter, murmuring television |
| Two-way street | Loop: traffic bed. Occasional: horns, motorbikes, vendor; school bell and children by day |
| Park | Loops: cicadas at noon and in the afternoon, crickets at night, frogs at night and in rain, leaves in the wind, faint traffic |
| Car park | Loop: street noise, louder near the open edges and on the roof. Occasional: echoing motorbike, tyre squeak, car door, soft lift chime |

- "Day" is every time except night. Traffic, vendors and motorbikes are rarer at night; insects and birds
  stop in a storm.
- Voices have no words. Vendors and children are melodic murmurs **(my call)**.
- The car park reuses the basement's voices. Peaks follow `src/audio/mix.ts`. Nothing resembles the sensor's
  880 Hz beep, including the school bell, which is lower and softer. Levels need a listening pass by the user.

## Testing

- **Layout:** art and collisions agree. Both cars drive every route, circuit and turn at real steering
  limits. Headroom holds on all ramps and landings. No gap lets a car out.
- **Physics:** both cars climb and descend the car park's ramps, stop, hold and move off again.
- **Lessons:** definitions unchanged; route checks and browser runs for 3, 5, 7 and 8 pass, with the same
  sensor readings as before at the lesson's key positions.
- **Traffic:** in a long simulated run no car goes the wrong way, leaves its floor, jams for good, overlaps
  another actor or is seen to appear or vanish. A learner stopped anywhere holds cars up only until moving
  on. One parked at the start leaves traffic flowing.
- **Edges:** crossing any boundary ends the drive with its message.
- **Sound:** schedules by time and weather, silence on pause, peaks.
- **Budgets:** triangles, bytes and draw calls, at the busiest moment with every lamp, the wipers and a mirror
  highlight on.
- **Other maps:** street and basement tests pass unchanged.

Browser checks go through `npm run test:affected`; both pull requests get the `full-tests` label.

## Delivery and approval

1. Alley, two-way street and park, with the overlap fix and waiting cars.
2. Car park.

Both build on #130. Each new GLB is generated outside the repository and reviewed with `assets:review`. The
user approves its hash and captures, then drives and listens, before each merge.

## Risks

- **The alley is tight.** The turn out of the gateway is checked before anything else is built. If a car cannot make the turn out of the gateway with house `s1` moved back, the car
  starts from the shut gate behind the learner's start instead, and the design comes back to the user.
- **The car park's draw calls** already run close to the limit. If parked cars take it over, fewer are placed.
- **Queues:** cars that wait can stand behind a stopped learner on narrow roads.
- **The turn out of the alley's gateway** was checked while planning, with both cars at full lock: it fits, by
  0.12 m or more, with houses `s1` and `s2` 0.4 m further back.
- **Offline download** grows with the four GLBs, by about 3 MB in all.
- **Open pull request #127** moves documents and may conflict.

## Left to the builder

Furniture, colours and sign positions; exact bends and scenery beyond the edges; ground sizes; which bay is
the car park's start; walker routes within the rules; actor start times; sound synthesis; how each path's
heights are stored.
