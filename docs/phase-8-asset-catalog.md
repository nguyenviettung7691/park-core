# Phase 8 Original 3D Asset Catalog

Captured and measured: 2026-11-05; vehicle pictures, payload and render-call
measurements refreshed for issue #12 on 2026-11-26; pictures that show the basement retaken
for issue #117 on 2026-12-23, and pictures of the alley, two-way street and park added for it on
2026-12-25, in installed Chrome. These are actual GLTFLoader/WebGL renders,
not the earlier concept drawings. Artwork uses shaped low-poly geometry,
vertex colors and unlit materials; there are no image textures, downloaded
meshes, dynamic shadows or custom shaders.

## Vehicles

The amethyst sedan has a boxy three-box body. Its lower shell is closed: hood,
belt ledges, trunk deck, fascias, floor and lined wheel wells all share edges.
It has a faceted hood with a raised center panel, painted A/B/C pillars and
roof rails meeting the glass, four doors with a front quarter window, dark
wrap-around bumpers, a grille between rectangular headlamps, red/amber tail
lamps, an amber rear side marker and an exhaust tip. The ivory/charcoal CUV is a
two-box wagon on the same closed shell construction: a chamfered nose with corner
headlamps wrapping the chamfer, a dark grille, chunky wrap-around bumpers, dark
fender flares, framed windshield and raked hatch glass, thick D-pillars, roof rails
on feet and tall red corner tail lamps. Both include handles, door seams, grilles, bumpers, static lamp colors,
mirror housings and independently animated alloy wheels. Designs are generic and
unbranded.

| Asset | Width x height x length (m) | Stored triangles | Nodes / meshes | GLB bytes |
|---|---|---:|---:|---:|
| [Sedan](../public/assets/vehicles/sedan.glb) | 1.8 x 1.45 x 4.6 | 5,108 | 44 / 32 | 383,492 |
| [CUV](../public/assets/vehicles/cuv.glb) | 1.8 x 1.62 x 4.35 | 5,758 | 45 / 33 | 427,492 |

Counts include the cockpit, mirror surfaces and both stored glazing variants,
even when one is hidden, and the four hidden exterior lit-lamp meshes (next
section). Both are below the 10,000-triangle vehicle gate.

### Exterior lamps (issue #11): approved and promoted

The vehicle GLBs have four hidden lit-lamp nodes under `Body` (so under
`Exterior`): `BrakeLampsLit`, `ReverseLampsLit`, `TurnSignalLeftLit` and
`TurnSignalRightLit`. Each is one batched mesh of thin (6 mm) bright vertex-color
panels placed 4 mm outboard of the static lamps. `exteriorLampState` and
`createAssetScene.apply` in `src/render/asset-scene.ts` show them from telemetry:
brake above 0.05, reverse in R, and the indicators from the same 1.5 Hz flash as
the cockpit arrows. Parked lesson cars hide them. Placements of the sedan high
mount and the reverse/side-repeater lamps are inferred, not measured.

The lamps were **approved by the developer** (delegated approval on 2026-11-27,
PR #22) and are promoted: default generation authors them and the public GLBs
carry them. Promoted SHA-256: sedan
`e409a8961635fad8fea9a355979baf46e9546d45f774177a0ea5a9ff624d9a5b`, CUV
`7cb934d717dc51da168959d9a3876324bec6a8e21b48eed1917b39ea3133276b`. They add
132 (sedan) and 108 (CUV) stored triangles and no main-pass draw calls while
hidden. These hashes differ from the pre-merge candidates (`84eaccc0…`,
`d4626703…`) only because the PR #21 mirror glass and housings were merged in
before promotion; the lamp geometry is unchanged.

### Driver seat (issue #23): approved and promoted

The driver's cushion, backrest, bolsters and headrest are one mesh,
`DriverSeatParts`, under `Cockpit/DriverSeat` (origin at the cushion-top centre,
x = -0.31 m, unrotated). `src/render/asset-scene.ts` sets it to its authored
position plus the seat offset (fore/aft -0.10 to +0.10 m, +Z rearward; height
-0.03 to +0.05 m for the sedan and -0.03 to +0.03 m for the CUV, whose headliner
is closer to the eye). The passenger seat and rear bench stay in
`SeatsAndInterior`. Stored triangles are unchanged (5,108 sedan, 5,758 CUV); the
split adds two nodes and one mesh per vehicle.

The seat was **approved by the developer** by hash and appearance (2026-11-28,
PR #28) and is promoted: default generation authors it and the public GLBs carry
it. Promoted SHA-256 (superseding the lamp hashes above): sedan
`702d24364c3d362f87d108d2145d1116099ee64236aed8745eeafed04a4b3af3`, CUV
`c3ee1543916650ba2f2b18a753faa1d538a512b7a23c8c1c05da5bfe0b6d65a7`. In the
candidate seat review (garage, 1280 x 720, default and both extreme seats, neutral,
left 110, right 110, back 160 and look-down poses) the sandbox main pass peaked at
35 calls / 6,166 triangles (sedan) and 33 / 6,758 (CUV), one call above the
pre-seat baseline (34 and 32). The lesson main pass, including the widest looks at
the maximum seat, peaked at 67 (sedan, Stage 1) and 65 (CUV, Stage 1). All are
within the 100 sandbox / 140 lesson gates.

### Gated shifter (issue #32): approved and promoted

Both cockpits carry a console gate plate with four notches (P, R, N, D, top to
bottom) and a channel on the right. The stick is its own mesh under
`Cockpit/ShifterPivot`, whose origin is the P notch on the plate top (unrotated);
`src/render/asset-scene.ts` offsets it to the current notch or channel row. The
cluster has one gear readout: the four `GearLampP/R/N/D` glyphs share one place
and nothing is drawn while unlit, so the engaged gear's letter shows (the stick
row's letter blinks in the channel). The parking-brake lamp is the ISO circled (P)
symbol. Both vehicles have a shortened (0.17 m) console `ParkingBrakeLever`
centred between the front seats; the sedan's is new and is original artwork
derived from the CUV lever (no external reference), and the CUV hinge is
unchanged. The CUV shifter boot is removed so the stick travels the open gate.
Stored triangles: 6,176 (sedan) and 6,766 (CUV), within the 10,000 gate.

The cockpit was **approved by the developer** by hash and appearance (2026-11-30,
PR #33) and is promoted: default generation authors it and the public GLBs carry
it. Promoted SHA-256 (superseding the seat hashes above): sedan
`dfa9bb905ddd5eeb194b7e82c557009716b5135c2c7df11109f91e7c44df2deb`, CUV
`51331713c89bd204013d73bff1bfdaf941187162346c56f736d287fd29aeafd8`.
`buildGlb(id, { shifter: false })` remains as a programmatic opt-out.

### Cluster telltales (issue #64): approved and promoted

Both clusters add a headlight telltale, `HeadlightLamp` (green low-beam "D" lamp
with three horizontal rays, about 2.1 x 1.75 cm), and a wiper telltale,
`WiperLamp` (white-blue windscreen arc on a base with a blade line, about
2.4 x 1.45 cm). They are lit meshes in front of the cluster face, with dim prints
merged into `Dashboard`. `src/render/asset-scene.ts` hides them at load and shows them from
`telemetry.headlights` / `telemetry.wipers`. Sedan: in the arrows' row, between
each arrow and the dial (headlight left, wiper right). CUV: side by side below
the left arrow, mirroring the gear readout. Both are visible over the wheel rim
from the neutral eye (not checked across the seat range). Stored triangles: 6,632
(sedan) and 7,222 (CUV), within the 10,000 gate. While unlit they add no
main-pass calls (review peaks unchanged at 36 sedan / 34 CUV in sandbox); lit,
each adds one call where the cluster is in view.

The telltales were **approved by the developer** by hash and appearance
(2026-12-13) and are promoted: default generation authors them and the public
GLBs carry them. Promoted SHA-256 (superseding the shifter hashes above): sedan
`7e9c1dc1a90b68bcf3ea335135a3886df7c62290c3048731f5ff997469109188`, CUV
`df43946d300ea9a7c0dd77eea19bdb63ec806eda2c681cf07b590904b914bde1`.
`buildGlb(id, { telltales: false })` remains as a programmatic opt-out.

Both cars carry two physical wiper arms, `WiperArmLeft` and `WiperArmRight`
(issue #118), under `Body` on the windshield. Pivots, blade lengths, rest angle
and sweep come from `windshields` in `src/vehicle/asset-contract.ts`, which the
rain simulation (`src/render/windshield-drops.ts`) also uses, so the glass a
blade covers is the glass it clears: about 75% (sedan) and 73% (CUV).
`src/render/car-rain.ts` turns the learner's and NPC cars' arms; a parked car's
arms, wheels, glass and trim join its body mesh, so it is one draw call. An NPC
car's fixed shell joins its body mesh too; its four wheels are one instanced
mesh, its two arms another, and its lamps stay separate. Raindrops are runtime
geometry, not part of the GLBs, and one instanced mesh on every wet car.
Stored triangles: 6,896 (sedan) and 7,486 (CUV), within the 10,000 gate.
Highest main-pass calls measured by the `rain` review view in a storm at High:
57 (sedan) and 55 (CUV) of 100 in free drive, on the two-way street of that time (before issue #117) 84 s in, and
59, 60 and 64 of 140 in lessons 4, 8 and 9.

The arms were **approved by the developer** by hash and appearance (2026-12-22)
and are promoted: default generation authors them and the public GLBs carry
them. Promoted SHA-256 (superseding the issue #96 hashes in
[asset-pipeline.md](asset-pipeline.md)): sedan
`ee1dbcf1b7e6266f18a2a9e130dacf14d8aff13fab9eda811eb95053db632fd3`, CUV
`13db6fc2a2676d9e0d177b3abe8281a1c9ba16bbb029f6b3b5e4179895e7757a`.
`buildGlb(id, { wiperArms: false })` remains as a programmatic opt-out.

### Sedan: front and rear

Sedan exterior redesigned for issue #12 (captured 2026-11-25). The windshield foot
moved back to z = -1.68 m and the rear-window foot forward to 1.75 m. The hood is
now 0.62 m (was 0.43 m) and the trunk deck 0.55 m (was 0.93 m). The roof rear
moved to z = 0.85 m and the side glass leans in from 0.81 to 0.72 m half-width.
These values are inferred from two reference views, not measured. The unchanged
dashboard limits how far back the windshield can go, so the hood ratio is still
shorter than the reference. The physical profile dimensions and wheel positions
are unchanged, and so is the visual/physical Z-extent mismatch. The exterior
subtask kept the eye and mirror anchors; the interior subtask below moved them.
Each side mirror housing has a low arm to the door belt, below the driver's
sightline.

![Amethyst sedan, faceted hood, grille, headlamps and wrap-around bumper](images/phase-8/sedan-front.png)

![Sedan rear, short trunk deck, red/amber tail lamps, plate and exhaust](images/phase-8/sedan-rear.png)

### CUV: front and rear

CUV exterior redesigned for issue #12 (captured 2026-11-26). It shares the sedan's
closed shell builder (`authorClosedShell`). The windshield foot moved back to
z = -1.62 m (was -1.75 m); the reference places it further back, but the
unchanged CUV dashboard and headliner limit it, so the hood is still shorter
than the reference. The roof (z -1.10 to 1.15 m), hatch-glass foot (1.975 m) and
belt (0.99 m) are unchanged; side glass leans in from 0.82 to 0.74 m half-width.
A fixed front quarter window ends at z = -0.88 m so the unchanged side-mirror
anchor sits at the front door corner, and each mirror housing gains an arm and
foot to the door belt. These values are inferred from two reference views, not
measured. Physical profile, colliders and wheels are unchanged, as is the
visual/physical Z-extent mismatch. The later CUV interior subtask moved the side
mirrors to the A-pillar base, so the front quarter window (divider at z = -0.88 m)
was removed and the front door glass runs from the A-pillar to the B-pillar.

![Ivory CUV, chamfered nose, corner headlamps, grille, flares and roof rails](images/phase-8/cuv-front.png)

![CUV raked hatch glass, thick D-pillars, tall corner tail lamps and plate](images/phase-8/cuv-rear.png)

### Cockpits and mirrors

The sedan cabin was redesigned for issue #12 (captured 2026-11-25). It has:

- A dashboard with vents, center stack (radio, buttons, knobs) and glovebox.
- An instrument binnacle with speedometer, left/right arrows, P lamp and
  headlamp icon.
- A three-spoke wheel on a 25-degree raked column, brake and accelerator
  pedals and a footrest.
- Bucket seats with bolsters and headrests, a rear bench with headrests, and a
  center console with shifter, cupholders and a storage bin.
- Door trims with armrests, handles and pockets, plus a firewall, kick panels,
  floor, headliner, sun visors and a parcel shelf.

The wheel, needle, arrows, P lamp and pedals are live: `src/render/asset-scene.ts`
drives them from telemetry each rendered frame. Positive steering (left) turns
the wheel counter-clockwise. The needle covers 0-120 km/h over 240 degrees, the
arrows flash at 1.5 Hz, and the pedals travel 0.3 rad. Captures look slightly
downward to show controls; application camera controls are unchanged.

The CUV cabin was redesigned for issue #12 (captured 2026-11-26). It reuses the
sedan cabin with its Cockpit node shifted by the eye difference (+0.18 m up,
+0.119 m back), because the CUV windshield foot, header and wheel wells sit at
nearly the same eye-relative places. CUV-specific parts follow its references:
a speedometer and a static second gauge with the P lamp between them and the
turn arrows outboard (the binnacle hood hides arrows placed above the dials);
ribbed brake/accelerator pads; a shifter boot; beige door trims; a cargo cover
over the open cargo bay instead of the sedan's parcel shelf and bulkhead; and a
console hand lever, `ParkingBrakeLever`, that lifts 0.35 rad while the parking
brake is applied. It has the same live controls as the sedan.

![Sedan cockpit: live cluster, raked three-spoke wheel, rearview and left mirror in view](images/phase-8/sedan-cockpit.png)

![Sedan cabin cutaway (left side clipped for this capture only)](images/phase-8/sedan-cabin.png)

![Sedan instruments while driving: 25 km/h, left indicator lit, wheel turned left](images/phase-8/sedan-instruments.png)

![CUV cockpit: twin-dial cluster, three-spoke wheel, rearview and left mirror in view](images/phase-8/cuv-cockpit.png)

![CUV cabin from behind the front seats: bucket seats, beige door trims, console](images/phase-8/cuv-cabin.png)

Driven-car window faces are opaque and outward-facing: exterior views show
closed windows while interior rays see the culled backfaces. These faces are
excluded from mirror renders. Stationary cars use separate double-sided
glazing. This is not a transparent-glass simulation.

Vehicle roots remain center-of-mass based, in meters, +Y up and -Z forward.
The sedan and CUV interior subtasks each moved the eye back 0.3 m. They also
moved the side mirror anchors, cameras and collider boxes forward 0.585 m to the
A-pillar base, and put the rearview camera and display together under the
windshield header. The previous sedan values were eye (-0.36, 0.60, -0.965),
rearview camera (0, 0.72, -1.715) and side mirrors (+/-0.96, 0.43, -0.865). The
previous CUV values were eye (-0.36, 0.68, -0.8462), rearview camera
(0, 0.80, -1.5962) and side mirrors (+/-0.965, 0.48, -0.7462). The physical
dimensions and chassis colliders are unchanged:

| Vehicle | COM height (m) | `DriverEye` local (m) | `MirrorRear` local (m) | Left/right mirror local (m) |
|---|---:|---|---|---|
| Sedan | 0.52 | (-0.36, 0.60, -0.665) | (0, 0.74, -1.225) | (+/-0.96, 0.474, -1.45) |
| CUV | 0.62 | (-0.36, 0.68, -0.5462) | (0, 0.82, -1.1062) | (+/-0.965, 0.524, -1.3312) |

Issue #9 (2026-11-26) made the mirrors true planar reflections. Each `Mirror*` node is
now the glass pivot and shares the `MirrorSurface*` pose: the renderer reflects the
driver eye in the live glass plane and renders through the glass rectangle with an
off-axis frustum, so the image scale follows glass size and distance. Glass is 0.24 x
0.06 m (rearview) and 0.22 x 0.13 m (sides, passenger 1.3x convex). Side mirrors aim at
the common setting: the inner view edge shows a sliver of the car's flank (about 5
degrees outward for the driver, 4 for the passenger), centre ray 3 degrees down; the
rearview looks straight back, 2 degrees down. Side glass sits 0.044 m above its
mount centre so the passenger face clears the dashboard from the eye. Each side-mirror
collider is that mount box grown to cover the whole visible housing (shell, arm and
foot, dimensions shared through `MIRROR_HOUSING`), so contact matches what the driver
sees; the ground footprint used for driving bounds and curb gaps keeps the mount width
(`mirrorWidthM`), since mirrors ride above curbs and markings. Drivers can tilt each
glass +/-12 degrees when stopped in P or with the parking brake on (M selects, arrows
tilt). The two cabin pictures above predate these changes; the cockpit pictures show them.

Both vehicles: the rearview glass hangs from the headliner on a stem and each housing
sits behind its glass, so no reflection sees its own housing. Updates keep the existing
15 FPS cap; the reflections follow real optics but are not calibrated on hardware.
Loaded-mesh 9 x 9 ray grids verify both side faces are unobstructed from
each fixed eye; this does not establish optical calibration.

## Environments and modular objects

| Asset | Declared width x height x depth (m) | Stored triangles | Nodes / meshes | GLB bytes |
|---|---|---:|---:|---:|
| [Hầm gửi xe B1](../public/assets/environments/garage.glb) (`garage`) | 52 x 7 x 84 | 12,923 | 24 / 16 | 1,004,652 |
| [Đường 1 chiều](../public/assets/environments/roadside.glb) (`roadside`) | 76 x 8 x 120 | 27,016 | 21 / 16 | 2,166,232 |
| [Alley](../public/assets/environments/alley.glb) (`alley`) | 40 x 8 x 56 | 24,059 | 18 / 13 | 1,894,008 |
| [Two-way street](../public/assets/environments/two-way.glb) (`two-way`) | 88 x 8 x 52 | 28,234 | 18 / 13 | 2,246,756 |
| [Park](../public/assets/environments/park.glb) (`park`) | 92 x 8 x 52 | 29,682 | 21 / 16 | 2,680,736 |

All are below the 30,000-triangle environment gate. Repeated static details
are merged into compatible batches rather than separate objects/draw calls.

### Hầm gửi xe B1

The `garage` map (issue #117) is a Vietnamese basement car park. Its parking floor is about
42 x 53 m under a 3 m ceiling, with 51 numbered bays and one-way aisles driven clockwise. On the
west side a 1:8 ramp climbs 3 m to a covered lane at street level, and another comes back down on
the east side. A gateway with a raised barrier arm at each end of that lane opens to a street with
shop fronts. A motorbike area, a lift lobby and stairs line the south side; pipes, ducts, signs,
hose cabinets and round mirrors dress the walls and ceiling. Parked cars and motorbikes are props
that the obstacle switch can remove. One layout (`src/world/maps/basement.ts`) drives both the
drawing and the collisions. Lamp faces are geometry, not lights or an image-based lighting bake.
All artwork is original. The GLB has 8 drawn meshes and motorbike, pedestrian and wheel-stop
templates.

The most main-pass calls found with every learner lamp lit is 92 in free drive (gate 100), by day
with the sedan in chase view in the south aisle at x 15, z 17.2, 161 s, and 63 in lessons 1, 2 and 6
(gate 140). These are the highest found in a sweep, not a proven maximum.

![Basement from above with the ceiling hidden: bays, one-way aisles, the ramp up, the motorbike area and the street beyond](images/phase-8/garage-overview.png)

![Basement pillar with its row letter and hazard stripes, parked cars, a hose cabinet, pipes and ducts](images/phase-8/garage-details.png)

#### Wheel stops (issue #11)

`WallsAndCurbs/WheelStopTemplate` is a hidden template: one batched mesh, 68
triangles, a 1.8 x 0.11 x 0.15 m concrete prism with 0.025 m top chamfers and two
yellow bands. The lesson scene clones it per `wheel-stop` collider (half extents
0.9 x 0.055 x 0.075 m) in stages 1, 2 and 4: `stage1-wheel-stop` at z = -6.70,
`stage2-wheel-stop` at z = -8.60 and `stage4-wheel-stop` at (x 5.4, z = -8.60). The
garage GLB of that time grew by that template (+68 triangles, +6,172 bytes). The car's tyres
meet the stop's top edge when the tyre centre is about 0.24 m from its near face;
measured resting poses leave 0.29 to 0.83 m of margin inside the target (minimum
0.288 m, stage 4 sedan). A 15 km/h approach fails with `wheel-stop-mounted`.
Climbing is momentum-only, so the measured mount threshold is far below that
(coasting from 1 m with no brake, leading axle into the stop, both vehicles):
reversing in stages 2 and 4 a 1.2 m/s (4.3 km/h) arrival rests touching and
1.5 m/s (5.4 km/h, walking pace) mounts the stop and fails; nose-in in stage 1,
1.5 m/s climbs part way and rolls back and 2.0 m/s (7.2 km/h) fails. Braking hard
at first touch from 2.5 m/s still mounts it in stages 2 and 4. Creep
(0.56 m/s reverse, 0.83 m/s forward) never does. `edge-physics.test.ts` pins these
speeds (`coasting into the stop`).
The stop is a simple box collider, not per-polygon contact. The environment
GLBs (0.11 m curbs, this template) were **approved by the developer** (delegated
approval on 2026-11-27, PR #22). Environment SHA-256: roadside
`bfa62e02433f425ff100b75f3a38d1622cb90063d17d74e7ea7108a1fc755360`, garage
`bf7adefc4a4844f160048a6a176fc983648657148323e6cff1148ac62860778d`. These are the
hashes of that approval. Issue #117 replaced both GLBs, each **approved by the developer** by
hash and captures on 2026-12-23. SHA-256: roadside (the one-way street)
`e21c3af13934eb345cd022e5540a286a29f7f9b9b61d50b5bc77acdf1c218ca7`, garage (the basement)
`ee2540f654b335d5087f0acaec189203ecd57e7ed2630ca5cdb8fcdd84d6f24f`.

The cockpit pictures above also show ceiling fixtures and pipe runs.
All overhead details remain in `Ceiling`, excluded from the overhead camera
but retained in ordinary views.

![CUV overhead view with ceiling removed by the existing camera layer](images/phase-8/overhead.png)

### Đường 1 chiều

The `roadside` map (issue #117) is a one-way Vietnamese shopping street about 100 m long,
with two 2.9 m lanes running the same way, parking bays against the right kerb, a zebra
crossing and a drivable one-way loop round a block. Open shop-houses with painted signs and
awnings line it, with stalls, cafes, trees, bins, traffic signs, poles and cables; parked
cars and motorbikes are props that the obstacle switch can remove. One layout
(`src/world/maps/oneWay.ts`) drives both the drawing and the collisions. All artwork is
original. The GLB has 9 drawn meshes, a motorbike template and the pedestrian template.

The most main-pass calls found in free drive (gate 100) is 96, in a night storm with every
learner lamp lit (reverse, brake, handbrake, headlights, wipers, hazards and seatbelt warning)
and a mirror picked for adjustment. It is 95 without the mirror and 87 with only the headlights
on, all at (-1.15, -47, 0) in chase view, 86-94 s. This is the highest found in a sweep, not a
proven maximum.

![One-way shopping street from above its south half, with parked cars, the zebra and the school behind the block](images/phase-8/roadside-overview.png)

![Shop fronts, painted signs, awnings, goods and parking bays on Đường 1 chiều](images/phase-8/roadside-details.png)

Issue #11 lowered the curb to 0.11 m (collider centre y 0.055, half extents
0.15 x 0.055 x 16 m at x = +/-4.2; art and joint lines moved with it). It was
first lowered to 0.12 m, but a hard brake in reverse beside that curb left the
sedan's chassis corner only 0.8 mm above the curb top, so it now matches the
0.11 m wheel stops. Tyres rest on the curb's top edge through tyre-edge contact
(`src/vehicle/tyre-edges.ts`, `rig.ts`) instead of hitting a vertical wall: a
touch is a warning in lessons and climbing or mounting fails. Roadside driving
bounds are the curb's outer face (half width 4.35 m). (This paragraph records the change on
the road as it was before issue #117. The kerbs are now 0.3 x 0.11 m `CurbSolids` with the
main-street faces at x = +/-4.05 m.)

Lowest chassis-box corner above the curb top during a hard brake (brake 1) from
2 m/s beside the curb, tyre 0.02 m from its face (`edge-physics.test.ts`), for
corners within 0.5 m of the curb face in plan (the asserted figure), with the
lowest of all four corners in brackets:

| Vehicle | D | D, steer +0.4 | D, steer -0.4 | R | R, steer +0.4 | R, steer -0.4 |
|---|---:|---:|---:|---:|---:|---:|
| Sedan | 13.763 (13.763) mm | 14.293 (10.590) mm | 34.451 (13.944) mm | 10.754 (10.754) mm | 22.208 (-5.290) mm | 14.522 (6.545) mm |
| CUV | 38.046 (38.046) mm | 38.233 (34.761) mm | 63.177 (31.707) mm | 34.470 (34.470) mm | 47.784 (17.798) mm | 38.889 (29.676) mm |

The test requires at least 2 mm near the curb (sedan minimum 10.754 mm, R). Since
the review-r1 edge fix (a steered tyre grazing the curb is held at the face
instead of rubbing 3 cm into it), the sedan in R with steer +0.4 rolls toward the
far side: its lowest corner (far rear, about 1.8 m from the curb) dips 5.3 mm
below curb height there, over open road, so the all-corner figure is no longer a
clearance. The simulation is deterministic, so the 2 mm bound is not a noise
allowance: it is a margin, so a tuning change that eats clearance fails the test
before it shows as a chassis hit (which the test also checks). Peak chassis roll in the same cases (degrees, rolling about the travel axis;
`edge-physics.test.ts` asserts each at most 0.2 degrees above the measured
value, so a tuning change that grows edge-induced roll fails before it becomes a
chassis contact):

| Vehicle | D | D, steer +0.4 | D, steer -0.4 | R | R, steer +0.4 | R, steer -0.4 |
|---|---:|---:|---:|---:|---:|---:|
| Sedan | 0.000 | 0.451 | 1.192 | 0.000 | 0.814 | 0.396 |
| CUV | 0.000 | 0.517 | 1.091 | 0.000 | 0.816 | 0.449 |

The larger steered-tyre roll (up to 1.19 degrees, from 0.43 degrees sedan D and
0.49 degrees CUV D at steer -0.4 before the review-r1 edge fix) is the stiff sidewall holding the tyre at the curb face; the
state stays `touching` and no chassis contact occurs.

**Curb climb thresholds (measured; approved by the developer on 2026-11-27, PR #22).** A car
coasting (no pedal, parking brake off) into a 0.11 m curb face climbs only through
momentum. Measured in D and R for both vehicles (`edge-physics.test.ts`, with a
small tolerance band so the figures are pinned but not knife-edge):

| Approach | Worst tyre state |
|---|---|
| Square to the face, 1.4 m/s (5.0 km/h) | `touching` (a warning). It climbs from about 1.5 m/s (sedan, either gear; CUV in R) or 1.8 m/s (CUV in D), and is `over` by 1.8 m/s |
| Face angled 15, 30 or 45 degrees from square, 1.0 m/s | `touching` |
| Face angled 15, 30, 45 or 75 degrees, 1.5 m/s (5.4 km/h) | `climbing` or `over`: a lesson `curb-contact` failure. Climbing starts from about 1.2-1.3 m/s at these angles |
| Creep (no throttle) at any angle 15-90 degrees | never climbs (R13) |

The threshold does not rise with the approach angle: a shallow graze (about 30
degrees, into-face speed about 0.6 m/s) can climb at 1.2-1.5 m/s while a square
hit at the same speed only touches, because one wheel meeting the edge first
carries the car's momentum and the engagement advances by the rolling distance.
Creep speed (0.56 m/s reverse) is far below all of these. Whether a shallow graze
should be more forgiving is a developer product ruling that is not yet made; the
minimal lever would be to scale the engagement advance (or the impact-damper cap)
by the into-face fraction. Until then these thresholds are pinned as measured.

With that change the roadside GLB's
triangle count was unchanged and it grew by 4 bytes (to 162,800).

### Alley

The `alley` map (issue #117) is a Vietnamese *ngõ*: two lanes joined by a cross lane, between
house fronts with shutters, gates, balconies and painted numbers. Washing lines and cable bundles
hang overhead, and there are potted plants, a tea stall with plastic stools, a small shrine, water
tanks and air conditioners. A free-drive car comes out of a
hidden side lane through a gateway at the far end of the first lane and leaves by another gateway
at the far end of the last; unseen boundaries in the two gateways end the drive. One layout
(`src/world/maps/alley.ts`) drives both the drawing and the collisions. All artwork is original.
The GLB has 6 drawn meshes, a motorbike template and the pedestrian template.

The most main-pass calls found in free drive (gate 100) is 72, in a night storm with every learner
lamp lit and a mirror picked for adjustment, in chase view; lesson 5 reaches 55 at its start (gate
140). These are the highest found in a sweep, not a proven maximum.

![Alley from above: tiled and sheet-metal roofs, cables, balconies and a striped awning](images/phase-8/alley-overview.png)

![Alley lane with a walker, parked motorbikes, house number 37 and the shut gate](images/phase-8/alley-details.png)

### Two-way street

The `two-way` map (issue #117) is a Vietnamese shopping street with one lane each way and side
streets at both ends. Shops with painted signs, striped awnings and pavement stalls line it, with
food carts, street trees, power poles with cables, a bus stop, a zebra crossing and a school with
a gate, a yard and banners. Parked cars and motorbikes are props that the obstacle switch can
remove. Unseen boundaries at the road ends end the drive. One layout (`src/world/maps/twoWay.ts`)
drives both the drawing and the collisions. All artwork is original. The GLB has 6 drawn meshes, a
motorbike template and the pedestrian template.

The most main-pass calls found in free drive (gate 100) is 83, in a night storm with every learner
lamp lit and a mirror picked for adjustment, in chase view; lesson 8 reaches 57 at its start (gate
140). These are the highest found in a sweep, not a proven maximum.

![Two-way street from above, looking towards the zebra: shop signs, the school warning banner and parked cars](images/phase-8/two-way-overview.png)

![Two-way street from behind the learner's car: parking bay, stalls, a warning sign and a food cart](images/phase-8/two-way-details.png)

### Park

The `park` map (issue #117) is a road through a Vietnamese park, with a lay-by on each side and a
footpath across. It has many kinds of trees and palms, a banyan, bamboo, a lotus pond with a
fishing platform, a pavilion, a drinks cart, exercise frames, benches, lamp posts and a temple gate
past the hedges. A car drives each way and comes from and goes round bends hidden by bamboo;
unseen boundaries at the road ends end the drive. One layout (`src/world/maps/park.ts`) drives both
the drawing and the collisions. All artwork is original. The GLB has 6 drawn meshes, branch,
litter, rock and stone templates and the pedestrian template.

The most main-pass calls found in free drive (gate 100) is 83, in a night storm with every learner
lamp lit, in chase view; lesson 3 reaches 58 at its start (gate 140). These are the highest found
in a sweep, not a proven maximum.

![Park from above: the road, a lay-by, the footpath, trees, lamp posts and the pavilion](images/phase-8/park-overview.png)

![Lotus pond with its warning sign and fishing platform, beside bamboo](images/phase-8/park-details.png)

### Parked lesson cars and guidance

Every existing lesson obstacle now has a visible stationary car, reusing the
selected vehicle's exterior and wheels without its cockpit or live mirror
surfaces. Each owns cloned geometry/materials and is fitted to the exact
collider box before applying its yaw. Stationary geometry is 2,790 triangles
for sedan and 2,996 for CUV, below the 4,000-triangle gate.

![Stage 1 parked CUV obstacles beside the unchanged lesson target](images/phase-8/lesson-parked-cars.png)

Stages 1, 2, 3 and 5 each have two parked cars; Stage 4 has one. Narrow
obstacles intentionally produce narrower visual cars to match the unchanged
training layout. Collision remains a **simple box approximation**, not
per-polygon contact with curved artwork. No physics vehicles are added.

Generic environment bay lines are hidden during lessons so they cannot
contradict lesson targets. Sandbox bay lines, target/highlight planes,
trajectory guidance and sensor overlays retain their existing behavior.

## Payload and actual rendering measurements

Only the selected vehicle/environment pair is loaded; parked cars reuse it.
All GLBs are self-contained and use no external image/buffer resources.

| Selected pair | Uncompressed bytes |
|---|---:|
| Sedan + garage | 1,521,480 |
| Sedan + roadside | 2,683,060 |
| CUV + garage | 1,559,828 |
| CUV + roadside | 2,721,408 |
| Sedan + alley | 2,410,836 |
| CUV + alley | 2,449,184 |
| Sedan + two-way | 2,763,584 |
| CUV + two-way | 2,801,932 |
| Sedan + park | 3,197,564 |
| CUV + park | 3,235,912 |

All pairs are below the 5,000,000-byte gate (measured 2026-12-23; the alley, two-way and park
pairs 2026-12-25).

The test fixture measures the real view pipeline at a settled spawn with
driver view, trajectory and overhead enabled, 1280 x 720. Counters are reset
and read **around each actual render**, not once across unrelated passes.
The table reports an auxiliary-update frame at 80 ms:

| Scene | Main calls / triangles | Three mirror calls | Overhead calls | Composite calls | Full-frame calls |
|---|---:|---|---:|---:|---:|
| Sedan + garage | 34 / 6,166 | 20 + 19 + 21 | 35 | 1 | 130 |
| Sedan + roadside | 30 / 5,986 | 20 + 20 + 21 | 35 | 1 | 127 |
| CUV + garage | 32 / 5,952 | 20 + 19 + 20 | 36 | 1 | 128 |
| CUV + roadside | 28 / 5,772 | 20 + 20 + 20 | 36 | 1 | 125 |
| Stage 1, CUV | 64 / 11,912 | 20 + 21 + 21 | 36 | 1 | 163 |
| Stage 2, CUV | 28 / 5,788 | 49 + 39 + 38 | 36 | 1 | 191 |
| Stage 3, CUV | 39 / 7,498 | 35 + 23 + 37 | 53 | 1 | 188 |
| Stage 4, CUV | 29 / 5,800 | 38 + 27 + 38 | 37 | 1 | 170 |
| Stage 5, CUV | 33 / 6,538 | 29 + 21 + 33 | 52 | 1 | 169 |

Measured 2026-11-27 with the promoted lamp GLBs (issue #11), the garage wheel
stops and the PR #21 planar mirrors. The sedan's lesson stages peak at 66
main-pass calls (Stage 1, 11,714 triangles). At the wheel-stop touching poses
(stages 1, 2, 4) the main pass peaks at 39 calls (sedan) and 35 (CUV). Every
sampled frame stayed at or below the 100 sandbox / 140 lesson main-pass gates.
Parked clones are 2,790 (sedan) and 2,996 (CUV) triangles, below the 4,000 gate.
The hidden lit-lamp meshes add no draw calls; each is one batched mesh, so a lit node adds one call where it is in view.
The rows above describe both maps before issue #117, with the stage numbers of that time (stage 4
is now lesson 6). The same fixture measured on the rebuilt maps on 2026-12-23 (spawn, no actors):

| Scene | Main calls / triangles | Three mirror calls | Overhead calls | Composite calls | Full-frame calls |
|---|---:|---|---:|---:|---:|
| Sedan + roadside | 41 / 45,930 | 24 + 22 + 24 | 44 | 1 | 156 |
| CUV + roadside | 39 / 46,516 | 24 + 22 + 23 | 44 | 1 | 153 |
| Sedan + garage | 40 / 35,417 | 21 + 21 + 21 | 40 | 1 | 144 |
| CUV + garage | 38 / 36,003 | 21 + 21 + 20 | 40 | 1 | 141 |
| Lesson 1, CUV | 44 / 37,843 | 23 + 23 + 21 | 42 | 1 | 154 |
| Lesson 2, CUV | 35 / 22,511 | 28 + 27 + 26 | 42 | 1 | 159 |
| Lesson 6, CUV | 35 / 22,511 | 27 + 25 + 26 | 41 | 1 | 155 |

With traffic and walkers the counts are higher (see each map's section above).

The table predates the issue #23 `DriverSeat` split, which adds at most one
main-pass call where the seat is in view (see "Driver seat (issue #23)" above). It also predates the issue #32 gated shifter, which adds
the visible new meshes (`ShifterPivot`, one lit `GearLamp` and the new sedan lever, about 2-3
main-pass calls where the cockpit is in view; measured peaks with the shifter were 36/100 in
sandbox and 68/140 in lessons; see "Gated shifter (issue #32)" above). The issue #64 cluster
telltales add one main-pass call each while lit (see "Cluster telltales (issue #64)" above).

The gates are <=100 **main-pass** calls in sandbox and <=140 in lessons,
not limits on the sum of all camera passes. These sampled poses pass; their
full-frame costs are explicitly larger. A frame at 20 ms has no mirror
update, preserving the existing rate cap. Counts are not an FPS benchmark
or a worst-case guarantee for every driving pose.

## Cockpit visibility (issue #11)

Neutral driver-view captures at the stage 1 touching pose (1280 x 720, idle
telemetry) were checked for both vehicles after the physics, lamp and stop changes,
and no cockpit anchor was moved. The steering wheel rim, the left and right
indicator arrows and the P lamp are visible. The CUV shows both dial needles.
In the sedan the speedometer needle is visible only as a short tip above the wheel
rim at 0 km/h, so it is mostly hidden by the rim in the neutral pose (not checked at
speed). The cockpit anchors are unchanged by issue #11.

## Reproduce and inspect

```powershell
node tools\generate-assets.mjs
npx vitest run src\world\generate-assets src\world\assets.test.mjs
npx playwright test phase-8-assets.spec.ts
```

Plain generation reproduces the approved public GLBs, including the promoted
issue #11 exterior lamps, the issue #23 `DriverSeat`, the issue #32 gated shifter and the
issue #64 cluster telltales.

Exterior lamp captures (unlit, brake, reverse, left, right and all-lit, from the
rear and front quarter) come from `asset-review.spec.ts`. It loads the public GLB,
or candidate bytes through `PARK_CORE_REVIEW_VEHICLE` and
`PARK_CORE_REVIEW_CANDIDATE` (the `assets:review` command sets both and links
them as `<vehicle>-lamps`):

```powershell
$env:PARK_CORE_REVIEW_VEHICLE='sedan'
$env:PARK_CORE_REVIEW_CANDIDATE='<candidate root containing public\assets\vehicles\sedan.glb>'
npx playwright test asset-review.spec.ts -g "exterior lamp"
```

The lamp test fails if the served GLB lacks any of the four lit-lamp nodes.
`phase-8-assets.spec.ts` also captures the wheel-stop rest poses (stages 1, 2, 4)
and a right-tyre touch on the roadside curb.

Editable artwork is in `tools\asset-designs`; generic geometry helpers and the
GLB writer are separate. Browser captures are written to test artifacts, never
automatically over the committed pictures. Inspect artifacts before choosing
updated catalog images. The fixture and its capture API are test-only, not
part of the production app. See [asset pipeline](asset-pipeline.md).

## Verification limits

Final software checks for issue #12 (2026-11-26) passed: 567 unit/DOM/physics/asset
tests, the CUV `assets:review` (72 focused generator/loader checks plus four browser
review checks), typecheck, production build, 50 Chromium browser checks (including
both five-stage journeys) and six production checks. The focused asset selection
overlaps the ordinary suite; these numbers are not additive. No lint script exists. The existing bundle-size
warning remains.

The branch includes the current Phase 7 learner experience. Its app captures
follow the real tutorial/menu/settings/briefing flow rather than bypassing it.
The independent whole-branch review found side-mirror housing obstruction;
driver-eye grid regressions reproduced it before the housing correction,
and all software gates above passed after that fix.

Captures used Chromium 156.0.8078.4 with ANGLE Vulkan **SwiftShader**, not the
host's hardware GPU. App screenshots are 1920 x 1080; asset captures are
1280 x 720. The 2560 x 1440 benchmark was attempted with honest metadata,
but the host display was 144 Hz, so the existing 60 Hz eligibility gate
rejected it before measurement. No cases or FPS were measured.

Issue #11 captures and measurements also came from SwiftShader. They do not
verify 1440p60 performance or training readiness, and the physics, lamp and stop
behaviour have not been validated against a real vehicle or reference hardware.

The approved 1440p60 target (p95 <=17.5 ms, mean >=57 FPS, zero loss) is
**unverified**. These runs used Node 24.13.1, below the declared 24.15.0
floor for that major. Supported-Node, reference/minimum-PC, physical wheel,
manual labeled mirror-landmark, vehicle-clearance, route and instructor
validation remain pending. Artwork and software checks do not establish
real-world training readiness.

## Provenance and license

Original geometry, palette choices and compositions were authored for
Park-Core by Park-Core contributors. No third-party artwork was imported;
no manufacturer identity is claimed. Regeneration is deterministic, and
license/attribution metadata is embedded in each GLB.

New creative definitions, GLBs and artwork-focused pictures are
[CC BY-NC 4.0](../public/assets/LICENSE): freely share/adapt for
**noncommercial** purposes with attribution, a license link and an indication
of changes. Attribute "Park-Core contributors, Park-Core Phase 8 original
artwork" and link the [source repository](https://github.com/nguyenviettung7691/park-core).
See the [creative-source notice](../tools/asset-designs/LICENSE) and
[picture notice](images/phase-8/LICENSE).

Application code, generic generation mechanics and technical documentation
remain [MIT](../LICENSE). The new artwork is source-available, **not
OSI-open-source** because commercial use is restricted. Existing MIT grants
on earlier versions remain valid; dependency/tool licenses are unchanged.
