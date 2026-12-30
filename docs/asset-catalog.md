# Asset catalog

The 3D models Park-Core ships today. To change one, follow the
[asset pipeline](asset-pipeline.md).

All models are original, shaped low-poly geometry with vertex colours. There are no image
textures or downloaded meshes. They are authored without lighting and lit by the app.

## Models

`npm run assets:check` prints the current numbers.

| Model | Size, W x H x L (m) | Triangles | Bytes |
|---|---|---:|---:|
| [Sedan](../public/assets/vehicles/sedan.glb) | 1.8 x 1.45 x 4.6 | 7,568 | 541,604 |
| [CUV](../public/assets/vehicles/cuv.glb) | 1.8 x 1.62 x 4.35 | 8,182 | 581,796 |
| [Basement](../public/assets/environments/garage.glb) (`garage`) | 52 x 7 x 84 | 12,987 | 1,010,068 |
| [One-way street](../public/assets/environments/roadside.glb) (`roadside`) | 76 x 8 x 120 | 27,016 | 2,167,064 |
| [Alley](../public/assets/environments/alley.glb) | 40 x 8 x 56 | 24,059 | 1,894,580 |
| [Two-way street](../public/assets/environments/two-way.glb) | 88 x 8 x 52 | 28,234 | 2,247,600 |
| [Park](../public/assets/environments/park.glb) | 92 x 8 x 52 | 29,682 | 2,681,272 |
| [Car park](../public/assets/environments/carpark.glb) | 56 x 9 x 68 | 29,025 | 2,251,508 |

Triangle counts include hidden parts, such as unlit lamps. Approved file hashes (SHA-256):

| Model | SHA-256 |
|---|---|
| Sedan | `15692a9c2a5ea768466ae4d080e4f0863899f1e908c0a0502cc135b397fce555` |
| CUV | `2abd233eee40c933f50328276c2e1139fdd8c0d20effdfd286a65bc84468e99d` |
| Basement | `0bbdd142f4e387f1d0ffc720ecc95a265402fbec672e392c1c41e2354745c257` |
| One-way street | `7cccc6208cfceb3dcf44acff309a445d30e89847f88d080022ac15b2eb6f1c1a` |
| Alley | `ccb2aec9b10409350d383b924d3c551c3b0b5c0edc22a22be0e82137a62a0e7c` |
| Two-way street | `ee774a9b4a8a32901a60939aa084e9320360abcea60f5dfd7494b299bd514275` |
| Park | `3f55045e051d235e1acf507f1c27c4b6d4d1eec2091a102244f15c4655dc0287` |
| Car park | `84c7a37933953ba8427838db9528d9887db2c5d42f57bfeb35b3a6e79ee7acfb` |

## Cars

The designs are generic and unbranded. Proportions were inferred from reference views, not
measured from a real car.

**Sedan:** amethyst, with a separate hood and trunk, four doors and a sloping rear window.

| Front | Rear |
|---|---|
| ![Amethyst sedan from the front right](images/vehicles/sedan-front.png) | ![Amethyst sedan from the rear](images/vehicles/sedan-rear.png) |

**CUV:** ivory and charcoal, with a taller body, roof rails and a rear hatch.

| Front | Rear |
|---|---|
| ![Ivory CUV from the front right](images/vehicles/cuv-front.png) | ![Ivory CUV from the rear, with tall corner lamps: white above red above amber](images/vehicles/cuv-rear.png) |

### Cockpits

Both have a dashboard, instrument cluster, camera screen, steering wheel, pedals, console with an open gear
gate, seats and door trims. The sedan has one dial and a parcel shelf; the CUV has two dials
and a cargo cover.

| Sedan | CUV |
|---|---|
| ![Sedan cockpit from the driver's seat](images/vehicles/sedan-cockpit.png) | ![CUV cockpit from the driver's seat](images/vehicles/cuv-cockpit.png) |
| ![Sedan cabin from behind the front seats: pedals, gear gate and parking-brake lever](images/vehicles/sedan-cabin.png) | ![CUV cabin from behind the front seats](images/vehicles/cuv-cabin.png) |

![Sedan instruments, parked with the hazard lights on: both arrows and the hazard, headlight and wiper lamps lit](images/vehicles/sedan-instruments.png)

### Parts the app moves or lights

`src/render/asset-scene.ts` drives these from the car's state. `src/render/car-rain.ts` moves
the wipers.

| Parts | Behaviour |
|---|---|
| `WheelFL`, `WheelFR`, `WheelRL`, `WheelRR` | Roll and steer |
| `SteeringWheelPivot` | Turns with the steering |
| `SpeedometerNeedle` | 0 to 120 km/h over 240 degrees |
| `BrakePedal`, `AcceleratorPedal` | Follow the pedals |
| `ShifterPivot` | Moves along the gear gate |
| `GearLampP`, `GearLampR`, `GearLampN`, `GearLampD` | Show the engaged gear in one place |
| `ParkingBrakeLever`, `ParkingBrakeLamp` | Follow the parking brake |
| `IndicatorLeftLamp`, `IndicatorRightLamp` | Flash at 1.5 Hz |
| `HeadlightLamp`, `WiperLamp`, `SeatbeltLamp`, `HazardLamp` | Lit while they apply |
| `HeadlampsLit` | White with a halo, lit with the headlights. Not in the files: `src/render/car-lamps.ts` lays it over the model's headlamps |
| `RearLampsLit` | Dim red rear lights, lit with the headlights |
| `BrakeLampsLit` | Bright red with a lighter middle and a soft glow, and a bar of light in the middle of the car |
| `ReverseLampsLit` | White, right above the red, lit in R |
| `TurnSignalLeftLit`, `TurnSignalRightLit` | Amber, flash with the indicators |
| `DriverSeat` | Moves with the seat setting |
| `WiperArmLeft`, `WiperArmRight` | Sweep while the wipers run |
| `MirrorRear`, `MirrorLeft`, `MirrorRight` | Tilt; each carries its own live glass |
| `CameraScreen` | The glass of the camera screen: shows the reversing camera or the overhead view |

With the engine off, the instrument cluster is dark except for the hazard flash, and so is the camera screen.

### Eye and mirror positions

Metres from the centre of mass: X right, Y up, -Z forward. The eye comes from
`src/vehicle/profiles.ts` and the mirrors from `vehicleViews` in
`src/vehicle/asset-contract.ts`.

| Car | Driver's eye | Inside mirror | Side mirrors |
|---|---|---|---|
| Sedan | (-0.36, 0.60, -0.665) | (0, 0.74, -1.225) | (+/-0.96, 0.474, -1.45) |
| CUV | (-0.36, 0.68, -0.5462) | (0, 0.82, -1.1062) | (+/-0.965, 0.524, -1.3312) |

The inside glass is 0.24 x 0.06 m and the side glass 0.22 x 0.13 m.

The camera screen comes from `CAMERA_SCREEN` in the same file. Its glass is 0.256 x 0.192 m, stands in the
middle of the car 0.219 m below and 0.668 m ahead of the eye, and is turned to the driver and leaned back by
5 degrees each. That is the same place in both cars as the driver sees it.

## Maps

Pictures of all six maps are in [features](features.md#free-drive).

- **Basement:** a Vietnamese basement car park of about 42 x 53 m under a 3 m ceiling, with 51
  numbered bays, one-way aisles and two 1:8 ramps to a covered lane at street level. It has a
  motorbike area, a lift lobby, stairs, pipes, signs, hose cabinets and four round mirrors, 80 cm across. The
  `Ceiling` is hidden only from the overhead view. `WheelStopTemplate`, 1.8 x 0.11 x 0.15 m,
  is copied for each wheel stop in a lesson.
- **One-way street:** a Vietnamese shopping street with two 2.9 m lanes, parking bays at the right
  curb, a crossing and a loop round a block. It has open shops with painted signs, stalls,
  cafes, trees, poles and cables. Curbs are 0.11 m high and 0.3 m wide.
- **Alley:** a Vietnamese *ngõ* of three 3.2 m lanes in a Z, between house fronts with shutters,
  gates, balconies and painted numbers. It has washing lines, cables, plants, a tea stall, a small
  shrine, a parked car and motorbikes. Traffic uses a gateway at each end.
- **Two-way street:** a Vietnamese shopping street with two 3 m lanes and side streets at both ends.
  It has painted signs, awnings, stalls, food carts, trees, poles and cables, a bus stop, a
  crossing, parked cars and motorbikes, and a school with a gate, yard and banners.
- **Park:** a 5 m road through a Vietnamese park, with two gravel lay-bys and a footpath across. It
  has many kinds of trees, bamboo, a lotus pond with a fishing platform, a pavilion, a drinks cart,
  exercise frames, benches, lamps and a temple gate. Rocks, stones, branches and litter lie by the
  road.
- **Car park:** three decks of 36 x 44 m, 2.8 m apart, with two 1:8 ramps up on the west side and two
  down on the east side. Each deck has a colour, numbered angled bays, crossings and one-way arrows,
  with signs, hose cabinets and seven round mirrors, 80 cm across. The two covered decks also have pipes and ceiling lamps,
  and the roof has lamps on its parapets. It has parked cars and motorbikes, a stair
  and lift core, ticket windows, and houses and a street with shops around it. `LessonOnly` and
  `FreeDriveOnly` hold what stands in one mode alone, such as the lowered barrier.

Every map lists its lamps in the extras of an empty node, `Lamps`: what kind each is, where it shines
from and which way it points. The app draws the faint light under them from this list and switches off what
does not shine by day, so the node also names the mesh of all that shines and how many of its corners are
lamps, signs and shops, and lit windows. `src/world/lamps.ts` describes the list.

Every map also carries a hidden `PedestrianTemplate`, a 1.7 m adult whose arms and legs
move. Obstacles such as motorbikes and rocks are templates that the app copies into place.

| Basement details | One-way street details |
|---|---|
| ![Basement pillar with its row letter and hazard stripes, parked cars, a hose cabinet and pipes](images/environments/garage-details.png) | ![Shop fronts with painted signs, awnings and goods beside the parking bays](images/environments/roadside-details.png) |

| Map | From above | At driving level |
|---|---|---|
| Alley | ![Alley roofs of tile and sheet metal, with cables, balconies and a striped awning](images/environments/alley-overview.png) | ![Alley lane with a walker, parked motorbikes, house number 37 and the shut gate](images/environments/alley-details.png) |
| Two-way street | ![Two-way street looking towards the crossing: shop signs, the school banner and parked cars](images/environments/two-way-overview.png) | ![Two-way street from behind the car: a parking gap, stalls, a warning sign and a food cart](images/environments/two-way-details.png) |
| Park | ![Park road with a lay-by, the footpath, trees, lamp posts and the pavilion](images/environments/park-overview.png) | ![Lotus pond with its warning sign and fishing platform, beside bamboo](images/environments/park-details.png) |
| Car park | ![Car park roof with angled bays, parked cars and motorbikes, and a car on the ramp down past a no-entry sign](images/environments/carpark-overview.png) | ![Middle deck of the car park: pillars marked L1, numbered bays, parked cars and a CUV driving away](images/environments/carpark-details.png) |

![CUV on the one-way street, seen from the overhead camera](images/environments/overhead.png)

Parked lesson cars reuse the car model without its cockpit or live mirrors. Each is fitted to
its simple box collider, so contact is with the box, not the curved body.

![Parked cars beside the lesson 1 bay](images/environments/parked-lesson-cars.png)

## Limits

| Limit | Value |
|---|---:|
| Triangles, car | 10,000 |
| Triangles, parked car | 4,000 |
| Triangles, map | 30,000 |
| Bytes, one car and one map | 5,000,000 |
| Main-view draw calls, free drive | 100 |
| Main-view draw calls, lesson | 140 |

The highest main-view count found in free drive is 88, on the car park's roof in a storm at night
with every lamp lit. On the car park's first level it is 86 and on the one-way street 84, also in a storm at
night with every lamp lit. In the basement it is 80, by day where the learner crosses the south aisle.
At night in a storm it is 74 on the two-way street and in the park, and 66 in the alley. In the lessons,
with every lamp lit as the other cars and walkers come, it is at most 71, in lesson 9 in a storm. These
are the highest found, not proven maximums. Mirrors and the overhead view cost extra and are not included. The live
round mirrors of the basement and the car park, which came after these counts, add one where one is in view.
So does the outline of a bay to practise in, in free drive.
These counts are not a frame-rate measurement.

## Provenance and licence

Park-Core contributors authored the geometry, colours and compositions. No third-party
artwork was imported and no manufacturer is represented. Licence and attribution are embedded
in each file.

The models, their creative sources and pictures of them are
[CC BY-NC 4.0](../public/assets/LICENSE): share and adapt them for noncommercial purposes,
with attribution, a licence link and a note of any changes. Credit "Park-Core contributors,
Park-Core Phase 8 original artwork" and link the
[source repository](https://github.com/nguyenviettung7691/park-core). See the notices for the
[sources](../tools/asset-designs/LICENSE) and [pictures](images/LICENSE).

Code, tools and documents are [MIT](../LICENSE). The artwork is source-available, not open
source, because commercial use is restricted. Earlier MIT grants remain valid.
