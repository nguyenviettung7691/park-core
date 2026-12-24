# "Đường 1 chiều": one-way street rebuild (design)

Part 1 of 3 of issue #117, "Improve maps immersion". Part 2 rebuilds "Hầm gửi xe B1". Part 3 adds
details, sounds and path fixes to the other four maps at their current size. Each part gets its own
spec, plan and pull request. This spec covers the street only.

Items marked **(my call)** were not decided by the user. They can be changed at review.

## Intent and why

Free drive should feel like a real street, and the linked lessons should still teach the same
skills. (The user confirmed the plan built on this reading; the issue itself gives no reason.)

Today the `roadside` map is 32 m of road beside a bare fence. One of its two moving cars drives
towards the learner through the parking bays, the only sound of its own is birdsong, and nothing
stops the learner driving off the end.

## Goals

1. Rename the map from "Đỗ xe ven đường" to "Đường 1 chiều" everywhere the learner sees it.
2. Make it a one-way street with two lanes, for lessons 4 and 9 and for free-drive traffic.
3. Give more road to drive: a 100 m street and a one-way loop round a block.
4. Make it look and sound like a Vietnamese shopping street.
5. Give cars and walkers routes that make sense, and stop blocked cars turning back.

## Non-goals

- Changes to the other five maps, apart from shared code that must keep their behaviour the same.
- New kinds of moving traffic. Motorbikes stay parked; passing ones are heard, not seen.
- Traffic lights, traffic-rule scoring, or new lessons.
- Sample-based audio. Sounds stay synthesised, as decided for the existing ambience.

## Anti-goals

- Making lessons 4 or 9 easier or harder, or loosening their pass criteria.
- Raising asset budgets, or hiding the parking-sensor beep under ambience.
- Traffic that drives against the one-way direction at any time.

## Constraints

- Environment id stays `roadside`, so saved progress, history and the last chosen map still work.
- The gates in `docs/asset-pipeline.md` hold: at most 30,000 environment triangles, 5,000,000
  bytes per vehicle and map pair, and 100 main-pass draw calls in free drive (140 in lessons).
- The user approves the new GLB by hash and captures before it goes into `public/assets`.
- The ground mesh must be centred on the origin (loader contract).
- Lesson positions are tied to the right kerb at x = 4.2, so that kerb does not move.

## Approaches

1. **One shared plan (picked by the user).** Move the map onto `MapLayout`, as the four newer maps
   are, so one plan drives the drawing and the collisions. The lesson area stays put and the street
   grows round it. Costs the move up front.
2. **Extend by hand.** Starts faster, but drawing and collisions stay in two lists that can drift
   apart, and parked motorbikes and cars are not supported without extra code.
3. **Separate large map for free drive.** No lesson risk, but two versions of the street to
   maintain, and lessons 4 and 9 keep the bare look.

The user also approved the loop, over a straight street that needs a restart after each pass.

## The street

Yaw 0 faces -Z, which is the direction of travel on the main street. Right is +X. Positions are in
metres. The lesson area is the middle, z = -15.5 to 15.5.

| Part | Position |
|---|---|
| Ground (`environmentDimensions`) | 76 x 8 x 120, centred on the origin |
| Area the learner can drive | z = -50 to 50 on the main street, plus the loop |
| Main street kerb faces | x = -4.05 and 4.05, as today |
| Left lane / right lane | x = -4.05 to -1.15 / -1.15 to 1.75 |
| Parking bays | x = 1.75 to 4.05, against the right kerb |
| Pavements | x = -8 to -4.35 and 4.35 to 8 |
| Left shop-houses | x = -14 to -8 |
| Block of shop-houses | x = 8 to 22, z = -33 to 34 |
| Exit side street | z = -40 to -35 |
| Return side street | z = 36 to 41 |
| Back street | lane x = 24 to 29, pavements either side |
| Houses and schoolyard | x = 31 to 37 |

The block's z range leaves room for a narrow pavement on each side street. The plan may move
anything outside the lesson area by up to 1 m if the turn checks need it.

- **Loop:** one 5 m lane, all right turns, clockwise: right off the main street, along the back
  street towards +Z, and right twice more to rejoin. The bays stop short of both side-street mouths.
- **Markings:** a dashed lane line at x = -1.15, lane arrows, bay outlines, a zebra crossing near
  z = -26, one-way signs at the start and no-entry signs facing anyone going the wrong way.
- **Ends of the road:** the road and shop fronts carry on for 10 m past z = 50 and z = -50, where
  traffic comes and goes. A boundary there ends the free drive as any collision does, but with its
  own message, "Hết khu vực lái" plus the usual reset hint. The parking sensors ignore it, so they
  do not beep at open road. **(my call)** Nothing visible blocks the road, because traffic uses it.
- **Closed edges:** buildings, walls and the two end boundaries leave no gap a car can drive out
  through. The ground beyond the left shop-houses carries plain low roofs, so the overhead view does
  not show bare ground.
- **Spawn:** the right lane at about z = 30, facing -Z.

### Kerbs and ids

`roadside-curb-right` stays one unbroken kerb through the whole lesson area, because both lessons
measure their gap to it. `roadside-curb-left` keeps its id too. Kerb pieces beyond the side streets
get suffixed ids. The history labels in `src/ui/attempt-summary.ts` cover every new solid.

The old fence at x = 8 and the concrete block at x = -7.2 go; shop fronts replace them.

## Lessons

- **Lesson 4:** spawn, target, bounds, obstacles and passing car are unchanged.
- **Lesson 9:** the spawn and its setup region move from x = -1.5 to about x = -0.3. Today the
  learner straddles the new lane line, which leaves the passing car 1.5 m for a 2.1 m body. The
  start is still off the ideal position, in a storm, with the same target. The exact x may move by
  0.2 m to satisfy the route and passing checks. Its passing car waits instead of turning back.
- **Bays in lessons:** the painted bays inside the lesson area are hidden in lessons, as today, so
  they do not contradict the target. Bays outside it stay visible.
- **Parked cars in lessons:** layout cars inside the lesson area are free-drive only, because each
  lesson places its own. The rule covers drawing and collisions together.
- **Names:** the titles of stages 4 and 9 change "Lề đường" to "Đường 1 chiều". The kerb label
  "Lề đường" in the attempt history stays, since it names the kerb.

## Traffic and walkers

- **Cars:** three. One keeps to the left lane (x = -2.6), one to the right lane (x = 0.3), and one
  leaves the right lane at the exit side street, goes round the loop and drives off at the far end.
  All enter at the map edge behind the learner, at the existing 20 km/h, slowing for corners.
- **Rejoining:** the loop car gives way to main-street cars before it turns back in, using the
  existing give-way rule.
- **Blocked cars:** two new behaviours replace `turn-back` for cars on this map.
  - *Pass:* on the main street, a car held by a stopped learner moves to the other lane, passes and
    returns. It starts only when the whole passing stretch is clear of the learner, walkers and
    other cars, including any coming up from behind.
  - *Wait:* everywhere else, and whenever passing is not clear, it waits for as long as it takes.
  - Lesson 4's passing car keeps its present sideways shift. Lesson 9's uses *wait*.
  - Other maps keep `turn-back` in this part.
- **Walkers:** one on each main-street pavement, one round the block, and one crossing at the zebra.
  They step aside and yield by the existing rules. A walker may end its route at a shop door.
- At most five moving actors are visible at once, the existing cap.

## Details

- **Main street, full detail:** shop-houses with signs, awnings, shutters and balconies; a pavement
  café with low stools; market stalls; power poles with cable bundles; street lamps; trees in kerb
  planters; bins; drain covers; parked motorbikes.
- **Back street, light detail:** plainer houses, a schoolyard wall, a few trees and poles.
- **Why two levels:** `two-way` spends 15,116 triangles on about 120 m of frontage. This map has
  over 300 m, so the same detail throughout would break the 30,000 limit. Repeated items reuse
  hidden templates drawn as instances.
- Street lamps have lit faces but add no light sources, to stay inside the light budget.
- Furniture stands clear of the walkers' lines and the bays. Anything a car can reach collides.
- **Parked cars:** six to eight in free drive, leaving at least two bays free. Each parked car is a
  separate clone today. They are drawn as instances instead, so extra cars add no draw calls. The
  look on other maps must not change.
- The menu's obstacles switch now affects this map, because it has props. Off hides parked cars and
  motorbikes; buildings and fixed furniture stay.

## Sounds

All go through the existing cabin filter, driving bus and beep ducking.

| Sound | Kind | When |
|---|---|---|
| Distant traffic | Loop | Always; quieter at night |
| Café and market chatter | Loop (existing market bed) | Not at night; faint in heavy rain and storms |
| Car horns, far off | Occasional | Day; rare at night |
| Motorbike passing | Occasional | Day; rarer at night and in heavy rain |
| Street vendor's call | Occasional, a sung two- or three-note phrase without words | Day, dry weather |
| Birds | Occasional (existing) | As today |

The new peaks follow the existing rules in `src/audio/mix.ts`. They are starting values and need a
listening pass by the user.

## Testing

- **Layout:** art and collisions agree; a sedan and a CUV can drive the full loop at real steering
  limits; at least two bays are free; the lesson area holds no free-drive prop during lessons.
- **Lessons:** route checks for 4 and 9 pass for both vehicles, and both can be completed in the
  browser. The passing cars clear a learner at the spawn.
- **Traffic:** in a long simulated run, no car on this map ever moves against the one-way direction.
  With no learner in the way, traffic never jams for good. Pass happens only when clear; otherwise the car waits, then carries on once the learner moves.
- **Other maps:** existing traffic, prop and draw-call tests pass unchanged.
- **Ends of the road:** crossing either end stops the drive with its own message, and the sensors
  stay quiet on the approach.
- **Sound:** schedules by time and weather, silence on pause, and the peak limits.
- **Budgets:** triangles, bytes and draw calls, measured at the busiest traffic moment.

Browser checks go through `npm run test:affected`. The pull request gets the `full-tests` label,
because the change is broad.

## Asset approval

The new GLB is generated outside the repository and reviewed with `assets:review`. The user approves
its hash and captures, and only then is it copied into `public/assets/environments`. The layout and
the GLB must change together, so the pull request stays a draft until that approval; the check that
public GLBs match the generator fails for `roadside` until then.

## Risks

- **Open pull request #125** (rain and wipers) changes the same parked-car and preview code.
  Whichever merges second reconciles, and the parked-car instances must then carry its rain beads.
- **Lesson cars appear 18.5 m behind the learner**, as today. On a longer street this may be
  noticeable in the mirrors. Moving their start changes the check timing, so it is left alone here.
- **View distance:** more is visible at once, so draw calls are checked looking down the full street
  as well as at the spawn.

## Left to the builder

Shop widths, heights and colours; exact furniture positions; actor start times; sound synthesis;
how instancing and the pass check are structured.

## As built

The text above is as approved. The build differs from it here:

- **Parked cars** are not drawn as instances. Pull request #125 already draws each parked car as
  one merged mesh, one draw call, with its own rain beads.
- **Spawn:** z = 20, not about 30, so that a car held behind a learner there stands clear of the
  return street's mouth and can pass.
- **Loop car:** it passes, rather than only waits, on its first main-street stretch (z = 34 to
  -20), waits everywhere else and rejoins into the left lane (x = -2.6), leaving by it. After
  rejoining it does not pass.
- **Bays:** the bay at z = -49.2 straddles the north end boundary and always holds a car.
- **Passing range:** cars change lane only between z = 34 and -20, and the whole pass must fit
  there, so a car gets past only a learner stopped between about z = 22 and -6. Elsewhere cars
  wait until the learner moves.
- **Parked cars in view:** three of the six stand at or past the drivable ends (z = -55.6, -49.2
  and 54).
- **Draw calls:** the highest count found in free drive is 96 of 100. It comes from a sweep of
  places and times, so it is not a proven maximum.
