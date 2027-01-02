# Architecture

How Park-Core is built, the rules it keeps, and why. Tuning values live in the code; this
document names the file to look in. For what the learner can do, see [features](features.md).
For setup, tests and releases, see [development](development.md).

## Scope and fidelity limits

Park-Core teaches low-speed parking: observe the space, choose a set-up position, move
slowly, check clearance, correct, and secure the car. It follows Vietnamese right-hand
traffic with left-hand-drive cars.  The interface is in Vietnamese.

It prefers believable low-speed behaviour and useful spatial feedback over scores or
photorealism. Repositioning is never penalised, and there are no stars, streaks or timers.

It is an educational approximation, not a validated driver-training or vehicle-dynamics
model. Tyres are rays, colliders are simple boxes, the drivetrain is simplified and
dimensions are training geometry, not legal minimums. It does not reproduce the official
driving test and does not replace qualified instruction.

Out of scope: manual gears, high-speed handling, force feedback, touch driving, VR,
accounts, online sync, official exam content and randomly generated parking.

## Stack and constraints

- Strict TypeScript and Vite. Exact versions are in `package.json`.
- Three.js with one `WebGLRenderer`. The interface is plain HTML and CSS over the canvas.
- cannon-es for physics, with one world and one active car.
- Vitest for unit, DOM, physics and asset tests. Playwright for Chromium.

Keep the renderer, physics loop and interface light. Do not add a UI framework, a second
renderer or simulation loop, dynamic shadows, or a general engine layer such as an ECS or
event bus.

The dark patch on the ground under every car is a fixed shape, not a computed shadow.
`src/render/car-shadows.ts` lays all patches as one mesh, so they take one draw call in each view
and in each part of the overhead view. Each patch follows the floors, ramps and curbs under its car; on a level floor
it is two triangles. They lie 3.5 cm over the floor: nothing a map
paints on a floor may be higher than 3 cm, or it shows through. `src/render/lighting-presets.ts`
says how dark they are at each time of day and in each weather.
`tests/browser/car-shadows.spec.ts` measures that they never flicker.

The light under the lamps of a map is drawn too, and no light source. `src/render/lamp-light.ts` reads the
list of lamps that the map's model carries (`src/world/lamps.ts`) and makes one mesh of all their patches and
cones, so it takes one draw call in each picture. A patch is cut to the floors, ramps and curbs around the
floor under its lamp, 3.5 cm over them, so it reaches no other deck. A cone is a flat shape that turns to the
camera. The mesh is drawn differently per picture:

- On the screen it adds light. Colours are stored there as the eye sees them, so a painted line stays as much
  brighter than the road as it was.
- The mirror and camera pictures add up amounts of light, where the same would drown the lines. There a patch
  multiplies what is under it. The cones are left out: from above they would cover the car.

`src/render/lamp-switch.ts` runs once before a drive. When the outdoor lamps are off, it gives them, the signs
and the shops the light of the day, and dark glass to the windows. `outdoorLampsOn` in
`src/world/weather/conditions.ts` is the rule. `tests/browser/lamp-light.spec.ts` measures that the light shows
in every view and never flickers.

`src/render/car-lamps.ts` draws all lit lamps of a car as one mesh, so a car takes one draw call for them,
and none in a view that sees them only from behind. The model's own lamp nodes stay as switches: code
sets their `visible`, and they draw nothing themselves. Lamps fade in fog at half the rate of the car, so
that braking still shows. The reversing camera leaves out the learner's own lamps: it sits right behind them,
and their glow would cover the corners of its picture.

The lit headlamps are not in the models. `addHeadlamps` in the same file lays them just over the model's
headlamps, on the learner's car and on the other cars alike. Their halos belong to the same mesh, so they
take no draw call of their own. Each halo turns to the camera, is bright from straight ahead and gone from
the side, and stands in the plane across the nose of the car: the car never cuts it, and a wall hides it.
The headlamps follow the headlight switch as the beams do, also with the engine off.

Models are authored without lighting. `src/render/lit-materials.ts` swaps their materials
for simple lit ones at load, so time of day, weather and headlights work. It adds one small
shader patch, which keeps the dashboard readable at night. three.js compiles one program
per number of visible lights, so `src/render/light-variants.ts` prepares every count while
loading to avoid stutter during a drive. Compiling is not enough: the graphics driver finishes a
program when it first draws, and shapes and textures are uploaded then. So
`src/render/first-draw.ts` draws the whole scene once for every count, hidden objects included,
into a single pixel. It does so on the screen and in every kind of picture the views draw into, because a
driver may finish a program once more for another way to store pixels or another edge smoothing.
`tests/browser/first-draws.spec.ts` fails when a drive still draws, compiles
or uploads something for the first time. Whatever a drive can show must be in the scene, hidden,
before that step in `src/render/preview.ts`.

The supported target is desktop Chromium with WebGL2 on Windows 11 and Linux. Firefox is
not tested.

## Runtime and update order

| Area | Responsibility |
|---|---|
| `src/app.ts`, `src/contracts.ts` | Menu, loading, briefing, pause, outcome and retry; shared types |
| `src/input` | Keyboard, gamepad, calibration and one-shot actions |
| `src/vehicle` | Car profiles, steering, drivetrain, tyres and telemetry |
| `src/world` | Maps, colliders, weather rules, road users and asset loading |
| `src/lessons` | Scenarios, steps, observation checks, parking, failure and recap |
| `src/render`, `src/views` | Scene, lighting, rain, cameras, mirrors, overhead view, reversing camera and path lines |
| `src/sensors`, `src/audio`, `src/haptics` | Parking sensors, sound and rumble |
| `src/ui`, `src/storage`, `src/pwa` | Screens and HUD, saved data, offline use |
| `src/benchmark` | The separate performance page |

Areas exchange typed input, telemetry and events. They do not read each other's DOM.

`src/clock.ts` runs physics at a fixed 1/120 s, with at most eight steps per animation
frame and at most 0.1 s of elapsed time accepted. Time beyond that is dropped and reported,
never caught up later. The frame-rate cap limits rendering only.

The loop also reports each of its turns to `src/graphics-offer.ts`, which notices a drive that stays slow and, once it
has stopped, may offer a lower graphics level in the pause panel or the results. The rules and their reasons are in
[the design note](superpowers/specs/2026-12-27-offer-lower-graphics-design.md).

Each step in `src/render/preview.ts` does this, in order:

1. Apply input and one-shot actions, then step physics.
2. Move the scripted road users.
3. In free drive, stop on contact, or else remember the place.
4. Sample the parking sensors.
5. In a lesson, check failure, then observation, then at most one lesson step, then parking.
   In free drive, step the practice in a marked bay.

Failure therefore wins when a failure and a success fall in the same step.

| Update | Rate |
|---|---|
| Sensors | 20 Hz, simulation time |
| HUD telemetry | up to 20 Hz |
| Mirrors in view | up to 15 Hz each, 10 below 5 km/h, 2 seen from outside; not all in the same frame |
| Round mirrors of the map | one at a time, up to 10 Hz (5 at low quality), never in a frame with a mirror of the car |
| Reversing camera | up to 20 Hz |
| Overhead view | every frame, from parts drawn 15 times a second each (about 7 at low quality) |

Car and wheel positions are interpolated from the same two steps, so wheels never lag the
body.

Pausing stops simulation time, sound and held input. The drive pauses when the tab is
hidden, the window or canvas loses focus, pointer lock is lost or the controller
disconnects. Only the learner can resume, with the pedals released.

Loading is cancellable, and a load that finishes after it was cancelled is thrown away.
The app owns loaded models until the drive starts; the drive then owns and disposes them.
A lost WebGL context is recovered by building a new renderer on a new canvas. The drawing
size is capped at 2560x1440 (`src/render/fit.ts`).

## Vehicle and physics

The two cars, a sedan and a B-segment CUV, are generic. Their values are in
`src/vehicle/profiles.ts` and are tuning, not manufacturer data.

Units are metres, kilograms, seconds and radians; the HUD shows km/h. Y is up and the car
faces -Z. The origin of a car is its centre of mass, and every anchor, collider and axle is
relative to it. Positive steering is left. Wheels are always ordered front-left,
front-right, rear-left, rear-right.

Rules in `src/vehicle/rig.ts` and `src/vehicle/steering.ts`:

- Steering is Ackermann: the inner front wheel turns more than the outer one.
- The front wheels drive. Force fades from 12 to 15 km/h. That is the limit of the
  simulation, not a real governor.
- In D and R the car creeps when the pedals are released.
- Any braking above 2% cuts drive, including creep. So does the parking brake.
- The stick moves one gate step at a time, only when stopped with at least 20% brake.
  Refused shifts are explained and never queued.
- P holds all wheels and the parking brake holds the rear wheels. The larger demand is used,
  not the sum. On ramps the held wheels also cancel the pull of the slope.
- cannon-es takes brake values as an impulse per step, so force is multiplied by the step.
- There is no continuous collision detection. Keep obstacles thicker than the distance the car
  covers in one step, about 0.035 m at 15 km/h.

**Corrected engine class.** `CorrectedRaycastVehicle` overrides three cannon-es 0.20.0 methods:
`updateFriction` (braking and holding on slopes), `castRay` (tyres meeting edges) and
`updateVehicle` (the direction wheels spin). In the original friction code, every braked wheel cancels the whole contact speed, so four braked wheels
over-correct and a parked car starts to shake and drift. Bullet, which cannon-es ports,
divides by the number of wheels on the ground; the correction restores that. No tuning
value could fix it. Check all three methods whenever cannon-es is upgraded.
`src/vehicle/vehicle.test.ts` pins settling, holding, creep, turning circle and braking.

### Curbs and wheel stops

Curbs and basement wheel stops are 0.11 m high. Tyres meet them through
`src/vehicle/tyre-edges.ts` instead of hitting a vertical wall. In a lesson:

- Touching a curb is a warning. Climbing it fails.
- Resting against a wheel stop is fine. Mounting it fails.

The curb is 0.11 m because at 0.12 m the sedan's body came within 0.8 mm of the curb top
under hard reverse braking.

Climbing comes only from momentum. `src/vehicle/edge-physics.sweep.test.ts` pins these speeds:

| Approach, coasting | Result |
|---|---|
| Creep, at any angle | never climbs |
| Square to a curb, 1.4 m/s | touches only |
| 15 to 45 degrees off square, 1.0 m/s | touches only |
| 15 to 75 degrees off square, 1.5 m/s | climbs |
| Reversing to a wheel stop, 1.2 m/s | rests against it |
| Reversing to a wheel stop, 1.5 m/s | mounts it |

A shallow graze can climb at a speed where a square hit only touches, because one wheel
meets the edge first and carries the car's momentum. Whether a graze should be more
forgiving is an open product decision. The simplest change would be to scale the engagement
by how directly the tyre meets the face.

## Input

- One source at a time, keyboard or a calibrated controller. Their pedals and steering are
  never mixed. The source can be changed only from the menu or while paused.
- One-shot actions run once per press. The same key held down does nothing more.
- `S` is always the brake, never reverse.
- Keys act only while the driving canvas has focus and no form field is being edited.
- Profile names such as "Xbox" are suggestions. The learner still checks steering, throttle,
  brake and gears.
- A calibration is saved only after every control was checked, including its return to rest.
- Calibration is stored by the browser's device name, which is not unique, so it is checked
  again after reconnecting.
- A disconnected or invalid controller pauses the drive. It never keeps the last throttle
  or falls back to the keyboard silently.

One table, `src/input/bindings.ts`, holds what the player presses for each action on each
device. The HUD, Help and calibration read their labels from it.

## Views and mirrors

- **Driver view** starts at the car's eye point. Limits for looking, leaning and seat
  position are in `src/views`. There is no head bob or camera shake.
- **Chase view** shortens at once when something blocks it and eases back when clear.
- **Mirrors** are true flat reflections: each pass mirrors the driver's eye in the glass and
  renders through the glass outline (`src/views/mirror-optics.ts`). The passenger mirror is
  wider, like a convex one. They follow real optics but have not been checked against a real
  car.
- **What a mirror costs** (#228): each of its pictures draws the map again, so three things keep that low.
  - A mirror is drawn only while its glass is in the main view, and always in the frame in which it comes into view.
    So it never opens on an old picture.
  - While the car stands or creeps, below 5 km/h, it is drawn less often, but not while its glass is being tilted. From
    outside, where it is a few pixels wide, it is drawn twice a second.
  - The parts of the learner's own car whose boxes lie outside the picture are left out, such as the hood, the wheels
    and the dashboard (`src/views/in-picture.ts`). three.js goes by a ball round each part, which is often far larger.
  - A lesson counts a look into a mirror by where the eyes point (`src/lessons/observation-looks.ts`), whether or not
    the mirror was drawn.
- **What a picture leaves out** (#229): before every picture of a frame, `src/render/picture-fit.ts` asks
  everything that can be drawn with less work what this picture needs. It goes by where the picture looks and by
  how many pixels a thing takes up in it, never by metres alone: what is far away in the main view may fill a mirror.
  - A map has one mesh for all of its walls, one for its signs and so on. On a map much longer than wide, which is a
    street, `src/render/map-stretches.ts` cuts the large ones into slices of 4 m while loading. A picture then draws
    only the slices that it can show, still in one draw call, and the near end first. From far to near each wall would
    be coloured in and painted over again, and that doubled the time of a frame on a weak graphics card.
  - Raindrops (`src/render/car-rain.ts`) on another car are left out under a pixel and have a simpler shape under six.
    The driver's view, the mirrors and the reversing camera draw only those drops of the learner's car that they can show.
  - All shapes are in the same buffers from the start, so no first use can hold up a frame.
  - `drawAllOnce` (`src/render/first-draw.ts`) draws everything whole, whatever a picture would leave out.
- **Colour space:** every small picture is stored with `SRGBColorSpace`. Without it a picture has very few dark
  shades: at night the light under a lamp gets coloured rings, and dark walls turn navy blue. `src/views/views.test.ts`
  checks all of them.
- **Round mirrors of a map** (`src/views/round-mirrors.ts`): the glass is a part of a ball, 80 cm across, which
  turns 20° from its middle to its rim (`src/views/round-mirror-optics.ts`).
  - `MapLayout.roundMirrors` says where they hang. The generator paints a still picture on the glass, and the app
    lays the live one over it, which fades in over 0.3 s. The "performance" preset keeps the painted one.
  - Every pixel of the glass works out where the look of the eye bounces to, takes what it meets to be 9 m away,
    and looks that place up in the picture, which is 256 pixels wide. So the picture stays right while the eye
    moves on between two drawings. Things much nearer than 9 m stand a little off.
  - Only a mirror within 35 m that no wall hides is drawn (`src/world/round-mirror-sight.ts`), the one that is most
    out of date for its size. All share one texture and one mesh: one more draw call, on a layer for the driver and
    chase views alone, so no mirror or camera shows a mirror in a mirror.
  - Falling rain is left out: its streaks would cover a picture this small.
  - `tests/browser/round-mirrors.spec.ts` stands a block round the corner and compares where it shows with the law
    of reflection (`src/test/round-mirror-spot.ts`).
- **Overhead view** (`src/views/surround-camera.ts`, `src/views/surround-picture.ts`) is put together
  like the 360° picture of a real car:
  - The ground, which is all that lies less than 5 cm up, is drawn from straight above. Lines, the lessons'
    purple areas and the dark patches under cars are in their true place, whatever their height.
  - What stands on it is drawn from four cameras as high as on a real car: 0.65 m in front, 0.8 m behind
    and just under both mirrors. Their pictures are laid out over the ground, so upright things lean away
    from the car with their feet in place. Two pictures meet at 45° from each corner.
  - The parts take turns: the ground, then front and rear, then left and right. Every frame moves each
    one to where the ground now lies under the tyres. The body dips when braking, so it is no guide. A part shows
    0.5 m more than is needed on each side, for the way the car goes until it is drawn again.
  - A map has one mesh for all of its kerbs, one for all of its walls and so on, and those reach into every
    picture. So `src/views/still-parts.ts` notes while the drive loads on which squares of ground each mesh has
    faces, and each part leaves out the meshes with none where it looks. On average over the six maps the five parts
    then take 21 draw calls instead of 51. The list of what this may leave out is `ViewOptions.still`: put nothing on
    it that moves, or it goes missing from the picture.
  - The learner's own car is one picture, taken in even light while the drive loads. The path lines lie
    under it and over all else.
  - The ceiling and falling rain are hidden only for these cameras; the ceiling still collides.

  ![The overhead view between two parked cars, beside a pillar and on a ramp: the lines on the ground are straight, and the cars and the pillar lean away](images/app/surround-camera.png)

- **Path lines** follow a simple bicycle model for up to 3 m, or to the first overlap. They
  ignore slip and later steering, so they are an estimate.
- **Reversing camera** (`src/views/reversing-camera.ts`) sits 0.8 m above the ground just outside the
  drawn bumper, looks 45° down and sees 125° across, mirrored. Its pass has two steps: a flat picture
  into a target, then a shader that bends it like the lens in `src/views/lens.ts`.
  `src/views/lens-picture.ts` does both for any lens. The guide lines are placed by
  the same lens formula: fixed ones at 0.5, 1.5 and 3 m, and bending ones from the path lines' own
  samples. With the path lines on, those are worked out once a frame for both, and otherwise as often as the camera
  draws. Distances count from the physics body, like the parking sensors, which ends 13 cm (sedan) to
  18 cm (CUV) behind the drawn bumper. Outdoors at night the bending step also lifts the dark parts.

  ![Reversing camera at the moment the car touches a pole, sedan on the left and CUV on the right: the foot of the pole still stands a little way from the bumper](images/app/reversing-camera-contact.png)

- **Size of the camera pictures:** at high quality the reversing camera draws 768 pixels across and the overhead view
  24 for a metre, with two samples for each pixel. At low quality it is 512 and 16, without extra samples. More
  could hardly be seen at the size they show at.
- **One timetable** (`src/views/picture-timetable.ts`) says which small pictures a frame draws: the three
  mirrors, a round mirror of the map, the reversing camera and the next parts of the overhead view. The bending lines
  of the reversing camera have a turn as well, as they take as long as a picture. Each has a rate, and every frame
  draws its share of all of them: one or two at 60 FPS. With a clock for each, some frames drew one and others
  five, and frames that differ in work are finished at uneven moments. A picture that comes on is drawn at once. A
  new picture gets a rate in the timetable and is drawn when the timetable says so, never by a clock of its own. A
  rate may change while driving, as that of the mirrors does. A round mirror waits for a frame without a mirror of the
  car, because each of them draws the whole map again. `src/views/views.test.ts` fails when a frame draws more
  than two, or more than three while the learner looks round quickly.

- **Camera screen** (`src/views/dash-screen.ts`) is where both cameras show from the driver's seat: the
  part `CameraScreen` in the middle of the dashboard.
  - It shows one thing at a time. `screenShows` picks it in every frame, from the engine, the gear and the two
    switches: nothing with the engine off, the reversing camera in R, or else the overhead view, or else the
    words that no camera is active. A camera that does not show is not drawn.
  - That is put together in a target of 512 by 384, which the glass shows as a mirror shows its picture, before
    the main view of the same frame. The reversing camera is put there when the timetable has drawn it again,
    the overhead view in every frame, and the words once.
  - The page cannot draw on the glass. So `src/views/guide-lines.ts` draws the guide lines as one ribbon in the
    scene, and `src/views/screen-art.ts` paints the words on canvases when the drive loads.
  - The glass is unlit, like the gauges. Where the cameras lift the dark at night, it shines at 60%.
  - `src/world/camera-screen.test.ts` checks both models: from no seat position does the steering wheel, at any
    angle, hide a part of the screen.
- **Picture layout** (`src/views/layout.ts`): from outside, both cameras are cards over the main view, at the
  bottom right. `src/views/picture-frames.ts` draws their borders, names and guide lines, as SVG over the canvas.
  Keep other panels out of that corner, and off the camera screen:
  `tests/browser/reversing-camera.spec.ts` measures every lesson step with its longest texts.

Extra views draw into their own targets and must restore the renderer's state, even when a
pass throws. Where everything stands is worked out once, before the first pass of a frame, so nothing in the scene may
be moved between two passes. A mirror, overhead or reversing camera picture is an aid, not proof that the learner looked.

## Sensors, sound and rumble

Each bumper casts five rays, 0.45 m above the ground, up to 2.5 m
(`src/sensors/proximity.ts`). They cast against physics boxes, not visible meshes, and
ignore the learner's own car, floors, ramps and wheel stops.

| Distance | Band | Beep |
|---|---|---|
| over 2.5 m, or nothing found | none | silent |
| up to 2.5 m | green | every 1 s |
| up to 1.2 m | yellow | every 0.5 s |
| up to 0.6 m | red | every 0.2 s |
| up to 0.3 m | STOP | continuous |

A closer band applies at once. Leaving a band needs an extra 0.05 m, which stops flicker.

The rays have gaps, can miss low objects and do not cover the sides. The interface must
never say that the way is clear, and it always shows a label and distance, not only a
colour. Sound starts only after a click, stops on pause and at the end, and its absence
never hides a visual warning.

Rumble (`src/haptics`) follows driving events and never changes the simulation. Every effect
is at most 0.5 s long, so a missed stop cannot leave a controller shaking.

## Maps, weather and road users

There are six maps. Each is described once in `src/world/maps`, which produces both its colliders
and its model. Physics boxes never come from a visible mesh at runtime.

The one-way street keeps the id `roadside` and the basement the id `garage`, so older saves still
work. Unseen boundaries stop the learner where traffic comes and goes: at the road ends of both
streets and the park, and in the gateways of the basement, the alley and the car park. The parking
sensors do not report them. On the one-way street, in the basement and in the car park, the map's own
parked vehicles in or near the lesson area appear only in free drive. A map's solids can also be
limited to one mode (`only`). In the car park, the lowered barrier at the way in and the wall that
closes the way to the east ramps stand in lessons alone.

Weather and time of day are in `src/world/weather`. Rain reduces tyre grip and fog and rain
shorten the view. The basement stays dry, and so does the car park wherever a deck or ramp is overhead.

Road users are scripted, not intelligent. Lesson road users start on lesson events. In free
drive they repeat a schedule: walkers yield or go depending on the gap, and cars slow for corners and weather and brake for the learner. On the one-way street, a
blocked car may overtake a stopped learner between fixed points, once the other lane is clear. In
the basement, blocked cars always wait, and cars follow the ramps by a floor profile
(`src/world/floor-profile.ts`). In the alley, the two-way street and the park, they wait too, but a
car held nose to nose with the learner backs out along its route. Walkers there leave only at an end
of their route: held again on the way back, they turn round. In the car park, cars wait as in the
basement. Their paths carry their own heights (`pathY`), so cars on different decks never block or
touch each other or the learner, and one car circles the middle deck without end (`circuit`). The rules
are in `src/world/actors.ts`.

Nobody turns in jerks. A route is a line of straight pieces, and the actor rounds off each joint of it
(`src/world/route-curve.ts`). A car's own curves, such as a lane change, are no tighter than a circle of
5.5 m radius, a small car's turning circle; a few corners drawn tighter stay as they are drawn. A walker
turns at most half a turn in a second, on the spot or as it walks. Distances are those of the straight
pieces, so bends change no speed, stretch or timing. The box used for contact, for the parking sensors and
by other road users is the one that is drawn, turned with it. A walker with no room to turn beside someone
steps on first, and turns once there is room. A car that turns back backs out over the way it came. A car
that moves out beside a standing learner takes the shortest way out that stays 0.1 m clear of them.

## Lessons, parking and outcomes

Lessons are plain data in `src/lessons/scenarios.ts`: car start, target, driving area, steps
and road users, for each of nine lessons. There is no scripting language or generic
workflow engine.

Steps guide without demanding one exact path. A step may allow another region that shows the
learner is already further along. Steps check only what can be measured, such as position,
gear, brake or indicator. When the learner confirms a step, the app records the confirmation,
not a claim that they looked.

Difficulty is one of three levels in `src/lessons/strictness.ts`:

| Level | Heading tolerance | Looks before moving off, reversing or signalling |
|---|---|---|
| easy | 8 degrees | recorded; missing one does not fail |
| medium | 6 degrees | must be recent; a missed look before reversing fails |
| hard | 5 degrees | must be more recent still; same failure |

A look means the driver view pointed at the mirror or window for long enough. It cannot
prove that the learner saw anything. Whoever looks within 5° of a round mirror of the map, and nearer to it than
to the mirror of the car beside it, does not look into that of the car.

**Steering cues** (`src/lessons/steering-cues.ts`) are the lines on the step card that say when to steer
in lessons 1 to 4. `nextSteering` is a pure function of its last state, the car and the parking result,
called each physics step once the lesson's last step is current. It only advises: it never touches the
steps, the failures or the target. What to know before changing it:

- The S into a kerbside space has a straight part between the two turns. With only two turns, a learner
  0.6 s late in lesson 4 leaves the driving area.
- It measures how long the learner takes to brake and to turn the wheel, up to 3.2 s, and shows every cue
  that much earlier. A learner who needs more than 1.2 s to turn the wheel is stopped before every turn.
  A "stop" left unanswered for longer than 3.2 s was not seen and does not count.
- Corrections go one move at a time, from standstill to standstill. `src/lessons/steering-way.ts` picks them:
  it searches turn, straight, turn, roll on, for the way with the fewest moves that stays clear of the parked
  cars, the kerb and the driving area. No move is shorter than what this learner rolls before braking, and
  each keeps room for braking a third later than usual. If driving back to the start and coming in again is
  simpler, it asks for that.
- After a stop, the next cue is chosen only once the car is at rest: it rocks on its springs first.
- A car that stands keeps its cue, however long the learner reads. Plans made anew at every step while
  standing once left the card stuck.
- While a cue shows, the parking hints for P, parking brake and engine are held back, so the card never
  asks for two different things.
- The `steering-cues*.sweep.test.ts` files drive the lessons on the real physics with learners who are
  late (up to 3 s), brake to read, miss a cue or start by steering the wrong way. They also check that the
  angle and landmarks in the Vietnamese words are what the learner has when acting on them.

**Success** needs every lesson step done, and all of these for two seconds without a break:

- the whole car, mirrors included, is inside the bay with 0.05 m to spare;
- the heading is within tolerance; a car facing the wrong way does not pass;
- the car is still, in P, with the parking brake on and the engine off;
- in curb lessons (4, 8 and 9), the body is 0.15 to 0.30 m from the curb.

**Failure** is any of: contact with an obstacle, car or person; climbing a curb; mounting a
wheel stop; leaving the driving area; tipping past 30 degrees; more than 15 km/h for one
second; or, at the medium and hard levels, a missed look before reversing. The first reason is
kept for the recap. A retry starts again from the original position and carries nothing over. A physics error is shown as an app error, never as the learner's failure.

**The path of an attempt** (`src/lessons/attempt-path.ts`) is recorded in every lesson. The recorder looks at the car
five times a simulated second and keeps a moment for every 0.15 m rolled and for the start and end of each stop. It
holds at most 200 moments in arrays made before the drive; when they are full, it drops every other one and keeps
the stops. So a path takes about 0.1 to 1.2 kB, and never more than 2.5 kB. It is saved with the bay in centimetres and
tenths of a second. The drawing in the recap takes the bay from the attempt, and what stands around it from the
lesson of today: if the lesson's bay has moved since, the surroundings are left out.

Only a real lesson success unlocks the next lesson. Free drive never does; there, contact
stops the car until the learner puts it back nearby, resets it or returns to the menu.

**Putting the car back** (`src/world/put-back.ts`). While the learner drives, a place is remembered every
metre, 80 at most, when all wheels stand on the ground and the car has room around it: 0.15 m beside the
mirrors and 1 m ahead and behind. After a contact, only places at least 5 m and 3 s back count, the latest
first. The road users are simulated 5 s ahead without the learner's car, and a place that one of them comes
to in that time is passed over. Then `standAt` in `src/vehicle/rig.ts` sets the car down, on a ramp too, and
refuses a place where it would touch something. The place used and all later ones are forgotten, so another contact
soon after leads further back. The start comes last: if a road user is in the way there, the
traffic goes on unseen until it is free. Nothing is loaded again. The mirrors and camera pictures are all drawn
anew at once (`invalidatePictures`), because the drive may wait a while before it goes on.

**Practising in a bay** (`src/bay-practice.ts`, #204). Free drive has no lesson, and this adds none: no steps, no
failures, nothing saved. `createBayPractice` is asked once per physics step and uses the lessons' own `updateParking`,
`parkingHints` and facts, with the limits of the easy level. What to know before changing it:

- The bays (`src/world/practice-bays.ts`) come from each map's own layout. `emptyBays` leaves out those in which
  something solid stands; cars and people of the traffic are looked at when the learner presses.
  `practice-bays.sweep.test.ts` searches a way from the map's start into every bay with both cars.
- The acknowledge action marks a bay, because free drive has no step to confirm. A press while the car moves only says
  to stop first. Bays straight behind the car are offered last, since the learner has just left one there.
- A car of the traffic takes the bay by standing in it for two seconds. Driving through does not count, nor does a person.
- The outline (`src/render/practice-target.ts`) is one mesh for all bays. It is in the scene from the start, hidden, so
  that its first draw happens while loading. It costs one draw call in each view that shows it.

## Saved data

Everything stays in the browser. There are no accounts and nothing is uploaded.

| Record | Holds |
|---|---|
| `park-core.progress.v1` | finished lessons, last car and free-drive choices |
| `park-core.settings.v1` | settings, including graphics, seat and mirrors |
| `park-core.calibration.v1` | controller calibration |
| `park-core.onboarding.v1` | whether the introduction was finished or skipped |
| `park-core.graphics-offer.v1` | the answer to the offer of lower graphics |
| `park-core.computer.v1` | the details of the computer entered for the benchmark |
| IndexedDB `park-core.attempt-history` | finished attempts, each with the path of the car (none in attempts from before #205) |

- Unlocks are worked out from the finished lessons: each finished lesson, plus the first one not
  finished. Saves upgraded from the old five lessons can have gaps. A stored unlock number is
  never trusted.
- Stored values are checked when read. An unreadable record is left untouched until the
  learner confirms a reset of that record only. The answer to the graphics offer and the details of the computer
  are the exceptions: if one cannot be read, the next answer or benchmark replaces it.
- When storage is blocked or full, practice continues and the interface says the data will
  not be kept. A failed save is never shown as saved.
- Older formats are upgraded when read. The key names keep `v1`; the version is inside the
  record.
- An attempt in progress is never saved.
- The offline copy of the app is separate. Downloading, updating or withdrawing it never reads,
  changes or clears these records.

## Interface rules

- The interface accent is violet, from the `--accent-*` values in `src/ui/theme.css`. In the 3D
  scene, target bays and path lines are amethyst, `#9B59B6`.
- Green, yellow and red carry a meaning: ready, warning, danger and sensor distance. Do not use
  them, blue or orange as an accent.
- Each screen has one main action and a clear way back.
- While driving, guidance never opens a dialog, takes focus or pauses. Settings stay in
  popups.
- The distance sensors stand beside the speed panel where both fit left of the car's gauges, and on top of it in a
  narrower window. The condition in `src/ui/styles/hud.css` holds the place of the gauges and the width of both
  panels. `reversing-camera.spec.ts` measures them against the models of both cars.
- While the pointer is locked, `Escape` is the reliable way to pause.
- No instruction depends only on colour, sound or hovering.
- Popups hold keyboard focus and give it back. Closing one never resumes the drive.
- Screen readers hear lesson changes, not every telemetry update. The step card is rebuilt at every tick, so it
  is no live region: `#lesson-announcement` reads a new step with what it asks, then each requirement the first
  time it is met. Lesson 9 reads only step titles. The steering cue and the parking messages on the card have
  live regions of their own, which stay in place when the card is rebuilt.
- Reduced-motion settings are respected. Main controls are at least 44 px. The settings are smaller, at least 24 px,
  because over a paused drive they stay on the left, where the pause menu is, and leave most of the picture free.
- A change in the settings shows at once in the paused picture behind them. A paused drive draws no frames of its own,
  so whatever changes its picture asks `src/render/preview.ts` for one.
- The pause menu's title and buttons come first and fit a window 720 px high; the list of controls is folded up to 900 px.
- Whatever cannot be undone asks first, in the one dialog of `src/ui/confirm-dialog.ts`: it says what will be lost, and
  the focus and `Escape` are on the way back. A drive is at stake once its car has moved, until the lesson ends, the
  car touches something or it stands in the marked bay (`driveAtStake()` in `src/app.ts`). Only in that time does
  the browser ask too, before the page closes or reloads.
- Loading shows no percentage unless the total size is known.
- Recaps count a change of direction only when the car really moves the other way, above
  0.2 m/s; moving the gear stick alone does not count.
- Recaps state what was recorded. They do not praise, compare or claim competence. The attempt from above follows the
  same rule: it draws no ideal path, and the boundary of the driving area only after the car has left it.
- The window must be at least 1024 px wide. Below that, the app shows a notice.

## Offline and installation

`vite-plugin-pwa` generates `sw.js`, which saves every built file up to 5 MB,
except the English user guide, which the app does not link.
`tests/production/precache.spec.ts` fails if a built file is neither saved nor deliberately
left out. Models, fonts and pages keep their names between releases, so each carries a
content fingerprint. A new release downloads completely before it is offered.

`src/pwa/offline.ts` reports when the page is ready offline and when an update is waiting.
The app checks for updates and offers them only on the plain main menu, never during a
drive. If another tab updates the app during a drive, that drive continues, but the next
load returns to the menu and reloads, because the old files are gone.

`src/pwa/install.ts` keeps the browser's install offer. The menu shows its button only while
an offer exists, and never inside the installed app. The development server never registers
the worker.

## Licensing

Code, tools and documents are [MIT](../LICENSE). The 3D artwork, its creative sources and
pictures of it are CC BY-NC 4.0, which rules out commercial use. See the notices for the
[models](../public/assets/LICENSE), [sources](../tools/asset-designs/LICENSE) and
[pictures](images/LICENSE).

## Acceptance targets

If a value misses its target, fix the behaviour and measure again; do not move the target. Only the
repository owner makes an exception, as once for the p95 limit below.

| Area | Target |
|---|---|
| Steering | Correct signs in D and R; turning circle within 5% of the geometric one at up to 1 m/s |
| Standing still | In P or on the parking brake, at most 0.02 m of drift in 60 s |
| Settling | All wheels carry load within 3 s, without body contact |
| Creep | Target speed +/-0.1 m/s within 6 s |
| Braking | From 5 km/h to a stop within 0.5 m |
| Frame rate | Same creep, steering and stopping at 30, 60 and 144 FPS; no jump after a pause |
| Models | Dimensions and anchors match their metadata within 0.02 m |
| Lessons | All nine can be finished with both cars, from an empty profile |
| Layout | No overlapping panels at 1280x720 and 2560x1440 |
| Repeated use | Ten retries or map changes leave nothing behind |
| Performance | 2560x1440 at 60 Hz or more: p95 frame interval <=18 ms, mean >=57 FPS, no lost simulation time |

The reference computer kept all three limits on all six maps at 60 Hz, with the graphics a new learner gets:
60 FPS, a p95 of 17.0 to 17.6 ms and no simulation time lost. The p95 limit was 17.5 ms before; the owner
raised it on 31 December 2026, when the basement missed it by 0.1 ms. The minimum computer, a laptop
with built-in Intel graphics, held 60 FPS at 1920x1200
([results](development.md#results-so-far)). These remain unverified: real wheels and controllers,
mirrors against a real car, lesson wording reviewed by a Vietnamese driving instructor, and learning
results with real learners. Passing tests do not establish any of them.
