# Asset Pipeline: Reference to Reviewed GLB

## Reference-driven requests

This is the shared workflow for Copilot, Claude Code and manual authoring.
Instruction discovery varies by harness; explicitly ask the harness to read this
file if its entry point was not loaded. No external generation service or Blender
installation is required. Blender export is a future adapter to the same contract,
not a separate runtime pipeline.

Copyable request:

> Read docs/asset-pipeline.md and inspect the attached reference. Prepare the brief
> and impact table below, implement a candidate, run the affected checks, and
> present reference/before/after captures for my visual approval.

Before editing, record a compact brief in the session workspace:

| Field | Required information |
|---|---|
| Target | Sedan/CUV; exterior/interior/both; reference attachment IDs/local paths |
| Observed | Silhouette, proportions, windows, wheel placement, controls, colors |
| Inferred | Hidden surfaces/interior, scale, dimensions, eye and mirror placement |
| Features | Requested behavior beyond static artwork, runtime owner, tests |
| Constraints | Visual priorities, exclusions, source rights/provenance |
| Proposed changes | Dimensions/anchors, affected systems, required review shots |

Reference-driven dimension/anchor changes and consistent redesign of unseen parts
are allowed. Label inferred choices; a single screenshot is not a metric scan.
Without supplied scale, use an explicitly provisional vehicle-class scale. Ask
when ambiguity affects vehicle class, lesson compatibility, feature scope or
permitted use. Do not publish reference images without permission or assume our
artwork license covers them.

### Dependency map

| Change | Check before accepting |
|---|---|
| Exterior | Silhouette, glazing, chase/overhead views, mirrored self-visibility, parked clones |
| Cockpit/eye | Neutral POV, dashboard, pillars/headliner, FOV/look limits, clipping, all mirror faces |
| Dimensions/axles/tires/COM | Profiles, chassis/mirror colliders, wheels/suspension, sensor origins, trajectory, parking footprint, spawns/routes |
| Mirrors | Housing, display plane/UVs, virtual camera, collision envelope and layer are separate contracts |
| New feature | Behavior, named parts/pivots, runtime integration and regression tests; geometry alone is not implementation |

For example, an animated steering wheel requires a transformable part and a
telemetry-driven update; it is not delivered by adding a static wheel mesh.
Do not retune handling from a picture, move obstacles, weaken lesson criteria or
raise budgets just to pass a new asset. A failed scripted route witness requires
investigation; it does not prove that no valid driving route exists.

### Candidate loop and approval

1. Read the brief and relevant current code, not old dated plans.
   Capture a baseline review before editing dimensions or camera contracts.
2. Record the impact table; change shared physical/view contracts when needed.
3. Generate only the selected vehicle to a candidate directory outside `public`.
4. Run parity/contract checks and the runtime review command below. Candidate
   requests must load candidate bytes, not the old public GLB.
5. Inspect reference, previous and candidate captures. Include neutral cockpit,
   look-down/side views, all mirrors, silhouette and geometry overlays. Red boxes
   show chassis/mirror colliders, yellow the body shell, purple the parking
   footprint. Record
   inferred geometry and remaining uncertainty.
6. Developer approves the candidate hash and appearance separately from automated
   success. Do not auto-update visual baselines. Copy only the approved GLB into
   `public\assets\vehicles`, recheck parity and update relevant provenance/catalog
   evidence. Keep unapproved candidates and screenshots out of public assets.

Missing image inspection, WebGL or browser tooling means visual validation is
**unverified/blocked**, never successful. Copilot/Claude entry-point loading must
be verified in the harness being used; these files alone do not prove discovery.

The current body art is centered on Z=0, whereas physical axle/overhang extents
are asymmetric: sedan artwork [-2.3, 2.3] versus collider [-2.115, 2.485] m;
CUV [-2.175, 2.175] versus [-1.9462, 2.4038] m. Reports expose this known mismatch.
Workflow setup preserves it rather than silently migrating artwork/physics.
New dimensional changes require explicit review of extents, not just equal sizes.

## Validation selection

Use generator/loader and view tests for every asset request. Dimension changes
also require vehicle, sensors, trajectory, parking, scenario-route and lesson
journey coverage. Anchor changes require neutral/FOV/look and mirror review.
Run typecheck/build for code changes and production asset-load checks before
promotion.

Keep the existing gates: <=10,000 vehicle triangles, <=4,000 parked triangles,
<=30,000 environment triangles, <=5,000,000 bytes per selected pair, and <=100
sandbox / <=140 lesson **main-pass** draw calls. Report auxiliary/full-frame costs
separately. Mirrors remain capped at 15 FPS, and the overhead view draws only some of its parts in a frame.
Screenshot checks on CI/SwiftShader do not verify 1440p60 performance, optical
mirror calibration or training readiness.

## Generate and edit

From the repository root:

```powershell
node tools\generate-assets.mjs
npm run assets:check
```

For a selected candidate (the output root contains `public\assets\vehicles`):

```powershell
npm run assets:generate -- --vehicle sedan --out C:\asset-work\candidate
npm run assets:check -- --vehicle sedan --candidate C:\asset-work\candidate
npm run assets:review -- --vehicle sedan --candidate C:\asset-work\candidate --out C:\asset-work\review
```

### Reviewing an environment candidate

Candidate maps (none at present; all six maps are promoted) are generated only
outside the repository and checked or reviewed only with `--candidate`; plain
`npm run assets:check` stays promoted-only:

```powershell
npm run assets:generate -- --environment alley --out C:\asset-work\maps
npm run assets:check -- --environment alley --candidate C:\asset-work\maps
npm run assets:review -- --environment alley --candidate C:\asset-work\maps --out C:\asset-work\maps-review
```

Repeat the review per map with the same `--out`: each map gets a fresh
`<out>\<id>\` (refused if not empty) with `report.json`, `metrics.json`
(SHA-256, triangles, bytes, main-pass draw calls) and `review.html`, and
`<out>\index.html` is rewritten to link every map with its hash and metrics.
`tests\browser\environment-review.spec.ts` serves the candidate bytes to the
phase-8 fixture with sedan and CUV at 1280x720, with the map's props and its
free-drive ambient actors, captures overview, environment, whole-map overhead,
props, chase, driver, driver-left/right and rear-mirror shots, and fails on
page errors or a sandbox main pass over 100 calls (driver at rest, widest looks
and chase). A map with `reviewPoses` in its layout, as all six have, also gets
captures at each pose: the fixture settles the car there in P with the parking
brake (`pose=<id>`), and the spec captures chase, driver and `overhead-inset` (the in-game overhead
view at full size) and gates
that pose's main pass too. `busiestAtS` in the spec lists a map's busiest moments
per pose, which are gated in a storm at night: find them by stepping the actors
through at least one full traffic cycle in one page (`stepActors`), and again
after changing the map's art, props or traffic. `picturesAtS` and `picturesPose` move a map's
pictures to another moment or place when the measured one does not suit them, as in the
basement and the park. The spec is skipped without the
review environment variables.

> [!NOTE]
> A fixture page opened without `time` or `rain` has no lights and renders lit materials black,
> so give every new review capture a `time`. The car review passes `time=noon` and the map review
> `time=daytime`. `asset-review.spec.ts` fails a picture that is more than 98% one colour, or more
> than 5% black, which an unlit car or cockpit exceeds.

The developer approves each map by hash and captures; only then is the GLB
promoted into `public\assets\environments` and the default asset set.

### Features awaiting approval

An unapproved feature sits behind an opt-in generator option that is off by default. Plain
generation then always reproduces the approved public GLBs, and `assets:check` stays green.

After the developer approves the candidate hash and captures, promote it in one reviewed
change: make the feature the default, regenerate with `node tools\generate-assets.mjs`,
confirm the public GLBs match the approved candidate, update the [catalog](asset-catalog.md),
then run `npm run assets:check` and the full suites.

After promoting a car or map, run `npm run menu:pictures` and look at the result:
the main menu shows a picture of each one.
`src/test/menu-pictures.test.mjs` fails while a picture shows an older model.

These features are promoted. Each has a `*_DEFAULT` constant in `tools\generate-assets.mjs`
and can be left out with `buildGlb(id, { option: false })`:

| Option | Adds |
|---|---|
| `lamps` | `RearLampsLit`, `BrakeLampsLit`, `ReverseLampsLit`, `TurnSignalLeftLit`, `TurnSignalRightLit` |
| `driverSeat` | `DriverSeat` as its own movable part |
| `shifter` | Gear gate, `ShifterPivot`, gear letters, parking-brake lever and lamp |
| `telltales` | `HeadlightLamp`, `WiperLamp` |
| `secondary` | `SeatbeltLamp`, `HazardLamp` |
| `wiperArms` | `WiperArmLeft`, `WiperArmRight` |
| `pedestrians` | `PedestrianTemplate`, in maps |
| `mapLamps` | `Lamps`: the list of a map's lamps, and what goes on and off with them |

Rules that go with them:

- A part that glows must be listed in `KEEP_UNLIT` in `src\render\lit-materials.ts`, or it is
  lit like the dashboard and renders dark.
- A new lamp on a map is built with `addLamp` in `tools\asset-designs\lamp-art.mjs`, which also lists it.
  Without that it shines, but has no light under it. A new kind of lamp needs its shape in
  `src\render\lamp-light.ts`.
- Wiper geometry comes from `windshields` in `src\vehicle\asset-contract.ts`, shared with the
  rain simulation, so a blade clears the glass it covers.
- `src\world\head-clearance.test.ts` keeps every eye position at least 0.12 m from the car,
  across the seat range and all look angles.
- `PedestrianTemplate` parts must match `createPlaceholderPedestrian` in
  `src\render\actors-scene.ts`, which is used when a map has no template.
- `asset-review.spec.ts` has a `cluster` view for the lamps, and `rain-review.spec.ts` covers a
  storm before, during and after a wipe, with draw-call limits on the busiest maps.

Prop templates: a map's GLB may carry a `PropTemplates` group under `WallsAndCurbs`. The loader
(`src\world\assets.ts`) hides every template and requires only those that
`templatesFor(layout.props)` uses; each is a single-material Mesh authored at the identity
transform. `src\render\props-scene.ts` joins copies of them, one for each of the layout's props, into one mesh.

Use your session workspace in place of `C:\asset-work`. Choose an empty output
directory for each review: existing evidence is never overwritten or mixed with
another run. The review output must be outside the repository or inside
`test-results`; it contains `report.json` and
an `index.html` linking per-environment `review.html`, view-limit captures and
metrics. The command runs focused
generator/loader/view tests and the candidate browser review, using Playwright's
existing local server. It fails on stale candidate bytes, test failures or missing
browser tooling. It does not copy candidates into public assets or approve them.
Install the project's locked dependencies and Playwright Chromium when missing.
The focused unit run includes the "checked-in GLBs in sync" test: it compares
the public GLBs with default generation, which keeps unapproved options off and
authors promoted ones, so it passes before and after promotion. After promotion, run `npm run assets:check` and
the full suites.
If dimensional/anchor changes make the old public GLB incompatible with the new
contract, the report labels its baseline unavailable. Use the pre-edit review for
comparison; do not bypass validation just to obtain a before image.

The shared physical authority is `src\vehicle\profiles.ts`; view poses and required
node roles are in `src\vehicle\asset-contract.ts`. Generator modules consume these
typed definitions through Node's native type stripping; use the supported Node
versions from `package.json`. Geometry, cockpit, wheel and mirror authors remain
separate functions within the licensed creative source.

The initial review has **no approved pixel baselines** and reports that fact.
After a developer approves captures, store those images in a chosen baseline
directory, named `sedan-garage-front.png`, etc., and add
`--baseline C:\asset-work\approved` to the review command. These are explicit
snapshot assertions; missing/mismatched snapshots fail and are never created or
updated automatically. Keep browser/GPU configuration consistent. The report's
visual approval stays pending until the developer records approval in the brief.

CI runs both the asset suite (including parked lesson cars) and the review suite on `main`, and
on pull requests that change asset files, their renderer or `src\vehicle`. Successful and failed artifacts are retained
for seven days. The local review command is intentionally focused; use the
dependency map above to select additional vehicle/lesson tests when needed.

The deterministic Node-only generator writes eight binary glTF 2.0 files with
embedded mesh data, static vertex colors and `KHR_materials_unlit`. The app swaps
these for lit materials when it loads them (`src\render\lit-materials.ts`).
No downloaded art, image textures, external GLB resources, Blender requirement,
new runtime dependencies or dynamic shadows are involved.

- `tools\generate-assets.mjs`: shared-profile adapter, GLB writer and selected-output CLI.
- `tools\asset-workflow.mjs`: parity/budget checks and runtime review command.
- `tools\asset-geometry.mjs`: reusable box/cylinder/torus, polygon, transform
  and merge mechanics (MIT).
- `tools\asset-designs`: original geometry, palettes and scene compositions
  (CC BY-NC 4.0).
- `public\assets`: generated artwork and its license notice.

Edit creative definitions and regenerate; do not hand-edit binary GLBs.
The [asset catalog](asset-catalog.md) has current pictures, dimensions, triangle counts,
file sizes, hashes and draw calls.

## Geometry and runtime contracts

Vehicles use meters, +Y up, -Z forward and a center-of-mass root. `Body` is a
shaped shell, not a solid validation box. Required bounds, cockpit containment,
eye/mirror transforms and independent wheel nodes remain validated against
`src\vehicle\profiles.ts`. Mirror collider positions follow `sideMirrorZOffsetM`.

`Exterior` groups the shell and static details; four wheels remain separate.
`Cockpit` contains seats, dashboard, instruments and steering wheel.
Both cockpits also have optional named controls that `src\render\asset-scene.ts`
drives from telemetry each rendered frame. `SteeringWheelPivot` (under the raked
`SteeringColumn`) turns with `steeringWheelRad`. `SpeedometerNeedle` sweeps
0-120 km/h over 240 degrees. `IndicatorLeftLamp`/`IndicatorRightLamp` flash at
1.5 Hz on simulation time. `ParkingBrakeLamp` follows the parking brake, and
`BrakePedal`/`AcceleratorPedal` rotate about their hinges with brake and the
optional `throttle` telemetry. The console `ParkingBrakeLever` lifts 0.35 rad
while the parking brake is applied. `DriverSeat` (the driver's cushion,
backrest, bolsters and headrest as one mesh, `DriverSeatParts`) sits at its authored
position plus the seat offset, moved with the driver eye. Vehicles without a node are left untouched;
geometry alone is not the feature.
Exterior lamp nodes are hidden by default and shown from telemetry:
`RearLampsLit` (headlights on), `BrakeLampsLit` (brake above 0.05), `ReverseLampsLit`
(gear R) and `TurnSignalLeftLit`/`TurnSignalRightLit` (the indicator flash). They sit under
`Body`, are one batched unlit mesh each, and parked clones hide them (parked
clones also fit their bounds without the `*Lit` nodes). Their vertex colours have an
alpha, for the soft glow round a lamp. In the app `src\render\car-lamps.ts` draws all lit
lamps of a car in one call, so a new lamp must be named in its `CAR_LAMPS`.
Every panel must face outwards: a lamp seen from behind is not drawn.
The lit headlamps are not nodes of the model: `HEADLAMP_FACES` in that file has their places, so change it
with the headlamps of a model. `src\render\car-lamps.test.ts` fails while they differ.
The driven exterior uses outward-only opaque glazing: no transparency sorting,
with open interior sightlines. That glazing is excluded from mirror passes.
`ParkedGlazing` is hidden on the driven car and enabled on parked clones.
Planar mirror surfaces have UV coordinates for the existing capped-rate
RenderTargets. Intentional anchor updates must change the shared view contract
(`vehicleViews` in `src\vehicle\asset-contract.ts`) and pass loader/render checks.
Both vehicles share one cabin view: it moves the side mirrors (glass and colliders)
forward via `sideMirrorZOffsetM` and places the rearview glass under the windshield
header. Each `Mirror*` node is the glass pivot and shares its `MirrorSurface*` pose,
size and default aim from the contract (`glass`, `sideInnerEdgeInwardRad`,
`sideGlassRiseM`). The renderer reflects the driver eye in the live glass plane and
renders through the glass rectangle, so there is no separate mirror camera anchor; the
loader rejects glass off its pivot or off the contract size. Exact anchors are in the
catalog.

Whatever a map draws on a floor stays at most 3 cm over it, under the dark patches of the cars.
The environment floor contract and named Ground/ParkingMarkings/WallsAndCurbs
groups remain. What a map draws only in lessons or only in free drive goes under an optional
`LessonOnly` or `FreeDriveOnly` node, as in the car park; the app shows the one for the current mode. Garage pipes and fixtures belong to Ceiling, whose rendering
layer is excluded from the overhead view. Paint and other flat things on the ground stay less than 5 cm
above it: the overhead view draws them in their true place, and makes anything higher lean. Lamp faces are unlit geometry,
not new lights. Fixed color shading is not an image-based light bake.

The garage GLB carries a hidden `WallsAndCurbs/WheelStopTemplate` (one mesh,
1.8 x 0.11 x 0.15 m, centred on its origin). The loader requires it, and
`createLessonScene` clones it for every `wheel-stop` collider in the scenario,
taking the collider's id, position and yaw; it throws if a stage has stops but no
template, and never builds a parked car for a stop. Roadside curbs are 0.3 m wide and
0.11 m tall (`CurbSolids`, main-street faces at x = +/-4.05 m); art and colliders both come
from `src\world\maps\oneWay.ts` and must move together.

`src\world\colliders.ts` and `src\lessons\scenarios.ts` remain authoritative.
Parked lesson cars clone exterior/wheel resources, fit their visible bounds
to existing collider boxes and own their copies. They do not create physics
vehicles or mutate the live car. Generic environment bay markings are hidden
in lessons to avoid contradicting the lesson target; sandbox markings remain.

## Validation and licensing

Generator and loader regressions cover deterministic GLBs, dimensions,
anchors, geometry/payload budgets, cockpit sightlines, mirror UVs and layer
assignment. Render tests exercise actual GLTFLoader/WebGL and multi-pass views.
These checks do not replace manual mirror-landmark, vehicle-clearance,
instructor, real-wheel or reference-hardware validation. SwiftShader captures do
not verify 1440p60 performance or training readiness.

Application and functional generator code remain MIT. New artwork and its
creative sources use [CC BY-NC 4.0](../public/assets/LICENSE), with original
provenance and attribution embedded in each GLB. New artwork-focused images
have a [separate notice](images/LICENSE). Freely available noncommercial
artwork is source-available, not OSI-open-source; older MIT releases retain
their previously granted permissions.
