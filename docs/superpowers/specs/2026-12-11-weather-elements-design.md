# Weather elements: time of day, weather, and how they change driving (#44 subtask 2)

Part of #44 ("Improve world map immersion"), item 2. Tracked as its own sub-issue under #44.

## Intent

Learners should practise in the conditions that make real parking hard: low sun, dusk, night,
fog and rain. Weather is not decoration. It changes what the learner can see and how the car
behaves, so a drive at night in heavy rain is a harder drive than at noon in clear weather.

## Goals

- **Time of day** per drive: daybreak, daytime (morning), noon, afternoon, sunset, night.
  Fixed for the whole drive; it does not advance while driving.
- **Weather** per drive: clear, cloudy, fog, light rain, heavy rain, storm.
- **Lighting that reacts**: a sun/moon and sky light set by time of day and dimmed/greyed by
  weather; a sky colour as the scene background; fog that hides distant things.
- **Indoor vs outdoor**: the garage, and the covered decks of the car park (L0 and L1), stay
  under steady ceiling light and are dry; the sun and rain reach only outdoor areas
  (all of roadside, alley, two-way, park; the car park's open roof L2 and the street outside).
- **Driving effects**:
  - Wet road grip: tyre grip × 0.75 (light rain), × 0.6 (heavy rain), × 0.55 (storm) while the
    car is outdoors; × 1 when covered or in dry weather. Longer braking and easier slides follow
    from the physics, including on the car park ramps.
  - Visibility: fog and rain shorten the fog distance (fog ≈ 25 m, storm ≈ 40 m, heavy rain
    ≈ 60 m, light rain ≈ 120 m, otherwise no fog). Night outdoors is dark apart from what the
    headlights reach and a dim moonlight.
  - Headlights: a new on/off control. Two real spot lights from the front of the car (low beam).
    The HUD shows a headlight indicator when on (the car model has no headlight lamp node).
  - Wipers: a new on/off control. In rain, drops build up on the windscreen in the driver view
    until the wipers are on; with wipers on they are swept away about once a second. Rate of
    build-up follows the rain strength.
  - A Vietnamese HUD hint when it is night or foggy and the headlights are off, and when it is
    raining and the wipers are off. Hints only: nothing fails the drive.
- **Choosing it**: two selects next to the free-drive map picker on the main menu
  ("Thời điểm", "Thời tiết"), remembered like the last free-drive map. Lessons always run at
  clear noon until subtask 4 assigns weather to lessons.

## Non-goals

- Test-Drive settings for world/weather beyond the two selects (subtask 3).
- Lessons using weather, lesson pass/fail rules affected by weather (subtask 4).
- Time passing during a drive; shadows; puddles/reflections; wind pushing the car.
- Street lamps on outdoor maps, wiper arms, lit headlamp glass on the car model: each needs a
  model change and the candidate review; left for later.
- Any change to the GLB files.

## Anti-goals

- Noticeably lower frame rate: the scene is drawn several times per frame (main, mirrors,
  overhead). No shadows, a hard cap on real lights, rain particle count scaled by graphics preset.
- Weather that only looks different. If a learner can't tell from the driving, it failed.
- Breaking existing lessons: clear noon must keep every lesson passable exactly as today.
- Night so dark the game is unplayable without headlights in the cockpit: the instrument cluster
  and lit lamp nodes stay readable.

## Constraints (from the project as it is)

- Every map, vehicle and prop GLB uses `KHR_materials_unlit`; the scene has no lights and a
  fixed `#151318` background (`src/render/asset-scene.ts`). The placeholder pedestrian uses
  `MeshStandardMaterial` and renders black today.
- GLBs go through the asset-pipeline candidate review (`docs/asset-pipeline.md`). This work
  must not change GLBs, so it does not touch that gate.
- Grip comes from the raycast-vehicle wheels' `frictionSlip` (`src/vehicle/profiles.ts`,
  `src/vehicle/rig.ts`).
- UI strings are Vietnamese, in `src/messages.ts`. Driving runs under pointer lock, so new
  actions go on keys / gamepad and in the pause panel, never on clickable HUD buttons.
- Keys already used include W A S D Q E F M C N O T Space and the arrows.

## Approaches

- **A. Colour-grade the unlit materials.** Keep unlit, tint/darken everything by time of day,
  add sky, fog and rain on top. Noon matches today exactly, but headlights can only be faked as a
  glowing patch; obstacles never light up as you approach at night. Rejected: night and fog are
  where weather changes driving, and A can't make those real.
- **B. Real lights, materials swapped at load (picked by the user).** When a GLB loads, replace
  each unlit material with a cheap lit one (Lambert) keeping its colour; add a sky/ground
  hemisphere light and a directional sun/moon; real spot lights for headlights; scene fog;
  rain particles. No shadows. GLBs unchanged, so no candidate review. Everything looks a little
  different from the approved captures, even at noon (faces get shading).
- **C. Full physically based lighting with shadows and rebuilt assets.** Best look, but every
  asset goes back through the review and shadows multiply per view. Rejected as too costly.

## Design (decided)

- **Conditions type**: `{ timeOfDay, weather }`, chosen per session. Free drive takes it from
  the main-menu selects (persisted with progress); lessons use `{ noon, clear }`.
- **Lit materials**: on load, every `MeshBasicMaterial` coming from a GLB (environment, vehicle,
  props, actors, parked vehicles) is replaced with `MeshLambertMaterial` of the same colour,
  map, vertex colours, transparency and side. Lamp nodes that are meant to glow (the vehicle's
  `*Lit` nodes, gear/indicator lamps, ceiling fixtures) stay unlit / emissive so they read in
  the dark. Lesson overlays (`lesson-scene.ts`) stay unlit. The mirror glass (`MirrorSurface*`)
  must stay `MeshBasicMaterial`: the loader contract (`src/world/assets.ts`) and mirror setup
  (`src/views/cameras.ts`) require it, so the swap runs after the contract check and skips them.
- **Night cockpit** (builder-check call): the cluster is merged into the one `Dashboard` mesh,
  so the dashboard gets a small emissive floor (its own colour x ~0.15, raised at night, sunset
  and daybreak) instead of an extra light. `SpeedometerNeedle` and the lamp nodes stay unlit.
  The cockpit stays readable within the light budget.
- **Lighting presets**: a table per time of day giving sun direction, sun colour/intensity,
  hemisphere sky/ground colours/intensity, and sky background colour. Weather modifies it:
  cloudy and rain grey the sky and move light from sun to hemisphere; storm darker still with
  occasional lightning flashes (brief hemisphere spike). Noon/clear is tuned so the maps read
  close to today's look.
- **Indoor**: each map declares covered areas (boxes in map space; the garage is wholly covered;
  the car park's L0/L1 footprint under the L2 slab and L1 under L2). When the camera is inside a
  covered area, the sun fades out and a steady indoor light (hemisphere set to the ceiling
  preset) takes over; rain particles are not drawn inside covered areas; grip uses the car's
  position. With no shadows this is the honest approximation: it is judged per view by where
  that view's camera is.
  Indoors ignores time of day and weather (builder-check call): steady indoor light, no fog,
  no rain, dry grip, no headlight/wiper hints, as in real enclosed parking. The garage is wholly
  covered, so there the selects only change what is seen through its openings; the main menu
  notes "Bản đồ trong nhà: thời tiết không ảnh hưởng" when the garage is picked. The car park's
  covered decks still see the weather beyond the parapets. The garage's `CeilingFixtures` become
  Lambert like everything else; the car park has no fixtures and relies on the indoor preset.
- **Fog**: `scene.fog` linear fog coloured to the sky, distance from the weather; fog and sky
  darken with the time of day.
- **Rain**: one instanced/points streak system following the active camera, count by graphics
  preset, angle steeper in storm. Not drawn while the camera is covered.
- **Windscreen drops**: a screen-space overlay drawn only in the driver view, build-up rate by
  rain strength, cleared by wiper sweeps.
- **Headlights / wipers**: new input actions `toggle-headlights`, `toggle-wipers`; state lives in
  the session (not the rig physics). Keyboard: `L` headlights, `K` wipers. Pause panel gets
  both as toggles. Gamepad: L3 (button 10, free in the default
  mapping) toggles headlights; wipers are toggled from the pause panel.
  Headlights are two `SpotLight`s parented to the vehicle at the front corners, aimed slightly
  down, ~40 m reach. HUD: a headlight indicator and a wiper indicator.
- **Grip**: the rig gets a grip multiplier each step from conditions + whether the car is
  covered; it scales each wheel's `frictionSlip` from the profile value.
- **Light budget**: at most 2 headlight spots + 1 directional + 1 hemisphere at any time.

## Left to the builder

- Exact lighting/sky/fog numbers per preset, tuned by eye on all six maps and checked with
  screenshots at each time of day; noon/clear first.
- Where the conditions plumbing sits (session start, render setup) and how covered areas are
  expressed per map module.
- The rain visual technique and per-preset counts, within the frame-rate anti-goal.
- Vietnamese wording for the selects, options and hints, in the style of existing messages.
- Whether a lightning flash also plays a sound (only if the audio module makes it trivial).
