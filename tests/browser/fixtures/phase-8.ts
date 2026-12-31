import {
  Box3, Box3Helper, BufferGeometry, Color, Group, LineBasicMaterial, LineLoop,
  Mesh, MeshBasicMaterial, OrthographicCamera,
  PerspectiveCamera, PlaneGeometry, Raycaster, Scene,
  Vector3, WebGLRenderer, type Camera, type Object3D, type WebGLRenderTarget,
} from 'three';
import type {
  EnvironmentId, ScenarioDefinition, SpawnPose, StageId, Vec3Data, VehicleProfile,
} from '../../../src/contracts';
import { scenarios } from '../../../src/lessons/scenarios';
import { isStageId } from '../../../src/lessons/stage-ids';
import { createAssetScene } from '../../../src/render/asset-scene';
import { createActorsScene } from '../../../src/render/actors-scene';
import { createCarShadows } from '../../../src/render/car-shadows';
import { createLampLight } from '../../../src/render/lamp-light';
import { switchLamps } from '../../../src/render/lamp-switch';
import { createLessonScene } from '../../../src/render/lesson-scene';
import { createPropsScene } from '../../../src/render/props-scene';
import { createRainScene } from '../../../src/render/rain-scene';
import { createWeatherScene, rainCountFor } from '../../../src/render/weather-scene';
import { isTimeOfDay } from '../../../src/world/weather/conditions';
import { isCovered } from '../../../src/world/weather/covered';
import { OVERHEAD_EXCLUDED_LAYER } from '../../../src/runtime-types';
import { profiles } from '../../../src/vehicle/profiles';
import { deriveVehicleAssetContract, type MirrorId } from '../../../src/vehicle/asset-contract';
import { deriveGeometry, vehicleFootprint } from '../../../src/vehicle/geometry';
import { createVehicleRig } from '../../../src/vehicle/rig';
import { engagedGear, seatedAt, type ShifterState } from '../../../src/vehicle/shifter';
import { TYRE_HALF_WIDTH_M } from '../../../src/vehicle/tyre-edges';
import { createViews } from '../../../src/views/cameras';
import { createScreenArt } from '../../../src/views/screen-art';
import { loadSceneAssets, showDriveNodes } from '../../../src/world/assets';
import { environmentDimensions, isEnvironmentId } from '../../../src/world/environments';
import {
  activeActorCount, actorPoses, createActorWorld, stepActors, type LearnerState,
} from '../../../src/world/actors';
import { npcCarModels, scheduleForMode } from '../../../src/world/actor-schedules';
import { mapLayouts, showsBaysInLessons, sightBlockers } from '../../../src/world/maps/index';
import { lessonProps } from '../../../src/world/world-elements';
import { wheelStops, wheelStopTouchingPose } from '../../../src/test/wheel-stop-pose';
import {
  addColliderBoxes, collidersForEnvironment, collidersForScenario, createWorld, sandboxSpawn,
} from '../../../src/world/colliders';

export type Shot = 'front' | 'rear' | 'side' | 'driver' | 'driver-neutral' |
  'driver-left' | 'driver-right' | 'overhead' | 'environment' | 'overview' | 'props' | 'alignment' |
  'mirror-rear' | 'mirror-left' | 'mirror-right' | 'steering' | 'chase' | 'stop-closeup' |
  'lamps-rear' | 'lamps-front' | 'curb-closeup' | 'console' | 'overhead-inset' |
  'parked-closeup' | 'npc-closeup';
/** Exterior lamp states for review: telemetry-driven except all-lit, which shows every lit node. */
export type LampState = 'unlit' | 'lights' | 'brake' | 'reverse' | 'left' | 'right' | 'all-lit';
export const LAMP_NODES = ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit'] as const;
export const GEAR_LAMP_NODES = ['GearLampP', 'GearLampR', 'GearLampN', 'GearLampD'] as const;
/**
 * Cluster states for review (issue #96): seatbelt, hazard and ignition, with the other lamps switched on.
 * `all-lit` shows everything a stopped learner can light at once, outside too: unbuckled, in R on the
 * foot and parking brakes, hazards on and a mirror picked for adjustment.
 */
export type ClusterState = 'unbuckled' | 'buckled' | 'hazard' | 'ignition-off' | 'ignition-off-hazard' | 'all-lit';
export const CLUSTER_NODES = ['SeatbeltLamp', 'HazardLamp'] as const;
/** Everything that shows only when lit: the exterior and cockpit lamps and the picked mirror's outline. */
const LIT_NODES = ['HeadlampsLit', ...LAMP_NODES, ...GEAR_LAMP_NODES, ...CLUSTER_NODES, 'IndicatorLeftLamp',
  'IndicatorRightLamp', 'ParkingBrakeLamp', 'HeadlightLamp', 'WiperLamp', 'mirror-highlight'] as const;
/** What `setShifter` applied: null fields mean the served GLB lacks that optional node. */
export interface ShifterReport {
  /** `ShifterPivot` position in its parent (Cockpit) frame. */
  pivot: number[] | null;
  lamps: Record<(typeof GEAR_LAMP_NODES)[number], boolean | null>;
  /** `ParkingBrakeLever` X rotation (radians). */
  leverRad: number | null;
}
interface Pass {
  name: string;
  calls: number;
  triangles: number;
  ceilingVisible: boolean;
}
interface CaptureReport {
  passes: Pass[];
  frames: Pass[][];
  parkedTriangles: number[];
  wheelStopTriangles: number[];
  wheelEdges: string[];
  renderer: string | null;
  mirrorVisibility: Record<MirrorId, number>;
  /** Actors visible at `actorsAtS` (null without the parameter). */
  actorsVisible: number | null;
  /** Most actors visible on any step up to `actorsAtS` (null without the parameter). */
  actorsMaxVisible: number | null;
  /** Settled chassis position (world metres). */
  positionM: number[];
}
/** Seat offset (metres, +Z rearward) and look pose (radians, +yaw left) for seat review shots. */
export interface DriverPose { foreAftM: number; heightM: number; yawRad: number; pitchRad: number }
declare global {
  interface Window {
    /** Set when the browser lost the capture canvas's WebGL context (renders are blank after). */
    phase8ContextLost?: boolean;
    phase8Capture: {
      ready: boolean;
      setShot(shot: Shot): void;
      checkMirror(id: MirrorId, flipFault?: boolean): { left: number[]; right: number[] };
      setOcclusionFault(enabled: boolean): void;
      /** Applies overridden telemetry for a lamp state; returns each lit node's visibility (null if absent). */
      setLamps(state: LampState): Record<(typeof LAMP_NODES)[number], boolean | null>;
      /** Applies overridden telemetry for a stick position and parking brake (gear follows the stick). */
      setShifter(state: ShifterState, parkingBrake: boolean): ShifterReport;
      /** Applies overridden telemetry for a cluster state; returns each new lamp's visibility (null if absent). */
      setCluster(state: ClusterState): Record<(typeof CLUSTER_NODES)[number], boolean | null>;
      /** Names of the learner's lamps now lit, and `mirror-highlight` while a mirror is picked, sorted. */
      litNodes(): string[];
      report(): CaptureReport;
      /** Driver camera at a seat offset and look pose; returns the eye and that frame's main pass. */
      setDriverPose(pose: DriverPose): { eyeLocalM: number[]; main: Pass };
      /** Renders the gameplay view (driver at its current look, or chase) and returns its main pass. */
      measureMain(mode: 'driver' | 'chase'): Pass;
      /** Steps the actors on to `toS` (needs `actorsAtS`; never back) and returns how many are visible. */
      stepActors(toS: number): number;
      /** Advances the rain (needs the `rain` parameter); `armRad` is null without wiper arm nodes. */
      stepRain(seconds: number, wipers: boolean): { windshieldDrops: number; bodyBeads: number; armRad: number | null };
    };
  }
}

/** A fixed camera: eye position and look-at point (world metres). */
interface Viewpoint { readonly from: Vec3Data; readonly at: Vec3Data }
/**
 * Per-environment review framing. `environment` on the lesson maps is an offset from the lesson
 * target (or the origin); on the free-drive-only maps it is a fixed viewpoint. `overview` is a high
 * three-quarter view of the whole map; `wholeMapOverhead` frames the whole map from 25 m above.
 */
const reviewViews: Readonly<Record<EnvironmentId, {
  readonly background: string;
  readonly environment: { readonly offset: Vec3Data } | Viewpoint;
  readonly props: Viewpoint;
  readonly overview: Viewpoint;
  readonly wholeMapOverhead: boolean;
}>> = {
  garage: { background: '#211e25', environment: { offset: [15, 14, 17] },
    props: { from: [-5.8, 2.4, -4.8], at: [-9, 1.4, -8] },
    overview: { from: [40, 52, 58], at: [0, 0, -6] }, wholeMapOverhead: false },
  roadside: { background: '#b7b3af', environment: { offset: [-12, 14, 17] },
    props: { from: [4.6, 2.2, 20], at: [7.6, 0.6, 25] },
    overview: { from: [-58, 62, 74], at: [0, 0, 2] }, wholeMapOverhead: false },
  alley: { background: '#b7c4cf', environment: { from: [-8, 21, 5], at: [-12, 0, -2.5] },
    props: { from: [-11.6, 3, 3.5], at: [-10.8, 0.4, 12] },
    overview: { from: [10, 56, 30], at: [0, 0, -1] }, wholeMapOverhead: true },
  'two-way': { background: '#b7c4cf', environment: { from: [-17, 6, -5], at: [-2, 0.5, 2] },
    props: { from: [-9.5, 2.2, -0.5], at: [-4.4, 0.5, 4.4] },
    overview: { from: [34, 36, -36], at: [0, 0, 0] }, wholeMapOverhead: true },
  park: { background: '#b7c4cf', environment: { from: [-6, 14, -20], at: [6, 0, 1] },
    props: { from: [-25, 2.4, -2.5], at: [-17, 0.3, 3] },
    overview: { from: [36, 40, -44], at: [0, 0, 0] }, wholeMapOverhead: true },
  carpark: { background: '#b7c4cf', environment: { from: [16, 2.1, 21], at: [2, 1, 8] },
    props: { from: [-8.6, 2.1, -8], at: [-12, 0.4, -12.2] },
    overview: { from: [34, 36, 40], at: [0, 2.8, 0] }, wholeMapOverhead: true },
};

/** Spawn square to the target with the leading tyres at first-touch distance from the stop's near face. */
function stopTouchSpawn(scenario: ScenarioDefinition, profile: VehicleProfile): SpawnPose {
  const [stop] = wheelStops(scenario);
  if (!stop) throw new Error('Capture stage has no wheel stop');
  const { pose } = wheelStopTouchingPose(scenario, stop, profile);
  return { positionM: pose.positionM, yawRad: scenario.target.region.headingRad };
}

/** Parallel to the right roadside curb with the right tyres' outer edge 5 mm into its face (touching). */
function curbTouchSpawn(profile: VehicleProfile): SpawnPose {
  const faceX = 4.05;
  return { positionM: [faceX + 0.005 - TYRE_HALF_WIDTH_M - profile.trackM / 2,
    profile.centerOfMassHeightM, 0], yawRad: 0 };
}

interface GroundPose { readonly x: number; readonly y: number; readonly z: number; readonly yawRad: number }

/**
 * Where the main-pass calls peak (chase camera) when the learner drives up as the traffic comes through.
 * Its actors have met only a learner standing at `metAt`, or still at the start without one. For the
 * budget check, not review poses.
 */
const peakPoses: Partial<Record<EnvironmentId, readonly (GroundPose & {
  readonly id: string; readonly metAt?: GroundPose;
})[]>> = {
  // Across the south aisle, at 281 s.
  garage: [{ id: 'aisle-queue', x: 2, y: 0, z: 17.2, yawRad: 0 }],
  // In the cross lane, looking back along it.
  alley: [{ id: 'cross-lane-peak', x: -2.4, y: 0, z: -2, yawRad: Math.PI / 2 }],
  // On L1 and on the roof, from the north end of aisle B south-west over the whole deck: every deck's cars
  // count, seen or not. On L1 it is one call more with a learner who has stood there all along.
  carpark: [{ id: 'l1-peak', x: 9.7, y: 2.8, z: -16.6, yawRad: 2.83,
    metAt: { x: 9.7, y: 2.8, z: -16.6, yawRad: 2.83 } },
    { id: 'roof-peak', x: 9.7, y: 5.6, z: -16.6, yawRad: 2.83 }],
  // Down the whole road from its west end. A learner still at the start would hold the +X car back.
  'two-way': [{ id: 'west-peak', x: -23.5, y: 0, z: -1.6, yawRad: -Math.PI / 2,
    metAt: { x: 20, y: 0, z: -8.7, yawRad: Math.PI / 2 } }],
  park: [{ id: 'west-peak', x: -23.5, y: 0, z: -1.6, yawRad: -Math.PI / 2,
    metAt: { x: 20, y: 0, z: -8.7, yawRad: Math.PI / 2 } }],
};

async function setup() {
  const params = new URLSearchParams(location.search);
  const vehicle = params.get('vehicle') ?? 'sedan';
  const environment = params.get('environment') ?? 'garage';
  const quality = params.get('quality') ?? 'high';
  const fov = Number(params.get('fov') ?? 60);
  if (quality !== 'high' && quality !== 'low') throw new Error('Invalid capture quality');
  if (![50, 60, 80].includes(fov)) throw new Error('Invalid capture FOV');
  if (vehicle !== 'sedan' && vehicle !== 'cuv') throw new Error('Invalid capture vehicle');
  if (!isEnvironmentId(environment)) throw new Error('Invalid capture environment');
  const framing = reviewViews[environment];
  const stage = params.has('stage') ? Number(params.get('stage')) : null;
  if (stage !== null && !isStageId(stage)) throw new Error('Invalid capture stage');
  const atStop = params.get('pose') === 'stop-touch';
  const atCurb = params.get('pose') === 'curb-touch';
  // A map review pose (floor or mid-ramp): the settle holds the car there in P with the parking brake.
  const peakPose = peakPoses[environment]?.find(({ id }) => id === params.get('pose')) ?? null;
  const reviewPose = peakPose
    ?? mapLayouts[environment]?.reviewPoses?.find(({ id }) => id === params.get('pose')) ?? null;
  if (params.has('pose') && !atStop && !atCurb && !reviewPose) throw new Error('Invalid capture pose');
  const actorsAtS = params.has('actorsAtS') ? Number(params.get('actorsAtS')) : null;
  if (actorsAtS !== null && !(Number.isFinite(actorsAtS) && actorsAtS >= 0 && actorsAtS <= 300)) {
    throw new Error('Invalid capture actorsAtS');
  }
  const rain = params.get('rain');
  if (rain !== null && rain !== 'light-rain' && rain !== 'heavy-rain' && rain !== 'storm') {
    throw new Error('Invalid capture rain');
  }
  // Lights the scene for this time of day; without it only a rain capture is lit.
  const timeOfDay = params.get('time');
  if (timeOfDay !== null && !isTimeOfDay(timeOfDay)) throw new Error('Invalid capture time');
  const hasWeather = rain !== null || timeOfDay !== null;
  const scenario = stage === null ? null : scenarios[stage as StageId];
  if (scenario && scenario.environmentId !== environment) throw new Error('Capture stage/environment mismatch');
  // Actor captures load the other car model when the NPC cars use it, as the app does.
  const npcModels = actorsAtS === null ? [] : npcCarModels(scheduleForMode(scenario
    ? { kind: 'lesson', scenario } : { kind: 'sandbox', environmentId: environment }).schedule);
  const assets = await loadSceneAssets(environment, vehicle, new AbortController().signal, undefined,
    { npcModels });
  const canvas = document.querySelector<HTMLCanvasElement>('#asset-renderer')!;
  canvas.addEventListener('webglcontextlost', () => { window.phase8ContextLost = true; });
  const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  const width = window.innerWidth, height = window.innerHeight;
  renderer.setSize(width, height, false);
  const content = createAssetScene(assets, vehicle);
  const boxes = scenario ? collidersForScenario(scenario) : collidersForEnvironment(environment);
  const world = createWorld();
  const removeColliders = addColliderBoxes(world, boxes);
  const rig = createVehicleRig(world, profiles[vehicle], removeColliders.idForBody, removeColliders.edges);
  if (atStop && !scenario) throw new Error('A stop-touch capture needs a stage');
  if (atCurb && (scenario || environment !== 'roadside')) {
    throw new Error('A curb-touch capture needs the roadside sandbox');
  }
  const onGround = ({ x, y, z, yawRad }: GroundPose): SpawnPose =>
    ({ positionM: [x, y + profiles[vehicle].centerOfMassHeightM, z], yawRad });
  if (peakPose) {
    rig.settle(peakPose.metAt ? onGround(peakPose.metAt) : sandboxSpawn(environment, profiles[vehicle]));
  }
  const beforeArriving = peakPose ? rig.snapshot(0).telemetry : null;
  if (reviewPose && scenario) throw new Error('A review-pose capture needs the sandbox');
  rig.settle(atCurb ? curbTouchSpawn(profiles[vehicle]) : scenario ? atStop
    ? stopTouchSpawn(scenario, profiles[vehicle])
    : scenario.spawnByVehicle[vehicle] : reviewPose
    ? onGround(reviewPose)
    : sandboxSpawn(environment, profiles[vehicle]));
  let current = rig.snapshot(0);
  if (atCurb) {
    // One held step so the tyre-edge contact reflects the settled pose (settle resets x/z).
    rig.applyInput({ source: 'gamepad', steering: 0, throttle: 0, brake: 1 }, [], 1 / 120);
    world.step(1 / 120);
    current = rig.snapshot(1 / 120);
  }
  const frame = { previous: current, current, alpha: 1 };
  content.apply(frame);
  // Studio shots re-apply this frame; setLamps swaps in overridden telemetry.
  let studioFrame = frame;
  let allLamps = false;
  const lampNodes = () => LAMP_NODES.map((name) => assets.vehicle.getObjectByName(name) ?? null);
  const applyStudio = () => {
    content.apply(studioFrame);
    // Telemetry lights one indicator side at a time; all-lit shows every lit node for the review.
    if (allLamps) for (const node of lampNodes()) if (node) node.visible = true;
  };
  const lesson = scenario ? createLessonScene(scenario, assets.vehicle,
    assets.environment.getObjectByName('WheelStopTemplate') ?? null) : null;
  if (lesson) {
    content.scene.add(lesson.group);
    lesson.update({ stageId: scenario!.stageId, stepIndex: 0, stepDwellS: 0,
      parkingDwellS: 0, acknowledgedStepIds: [] });
    // Mirrors the preview: some maps' lessons hide the generic bays for their own.
    assets.environment.getObjectByName('ParkingMarkings')!.visible = showsBaysInLessons(environment);
    showDriveNodes(assets.environment, 'lesson');
  }
  const placements = mapLayouts[environment]?.props ?? [];
  const props = createPropsScene(scenario ? lessonProps(placements) : placements,
    assets.environment, assets.vehicle);
  content.scene.add(props.group);
  // The rain of a drive at the High preset: falling streaks, wet cars and their wipers.
  const conditions = { timeOfDay: timeOfDay ?? 'noon', weather: rain ?? 'clear' } as const;
  // Scripted actors: triggers forced at 0, stepped to actorsAtS with the learner held at its pose.
  let actorsVisible: number | null = null;
  let actorsMaxVisible: number | null = null;
  const actors = actorsAtS === null ? null : (() => {
    const plan = scheduleForMode(scenario
      ? { kind: 'lesson', scenario } : { kind: 'sandbox', environmentId: environment });
    let state = createActorWorld(plan.schedule, plan.rules, { forceTriggersAtS: 0 });
    const telemetry = beforeArriving ?? current.telemetry;
    const heldLearner = (): LearnerState => ({
      footprint: vehicleFootprint(telemetry.pose, profiles[vehicle]),
      headingRad: telemetry.headingRad, signedSpeedMps: telemetry.signedSpeedMps,
      gear: telemetry.gear, parkingBrake: telemetry.parkingBrake, indicator: telemetry.indicator,
    });
    let maxVisible = activeActorCount(state);
    let step = 0;
    const stepTo = (toS: number) => {
      for (const steps = Math.round(toS * 120); step < steps; step++) {
        state = stepActors(state, heldLearner(), 1 / 120).state;
        maxVisible = Math.max(maxVisible, activeActorCount(state));
      }
    };
    stepTo(actorsAtS);
    actorsVisible = activeActorCount(state);
    actorsMaxVisible = maxVisible;
    const scene = createActorsScene(plan.schedule.entries.map((entry) => entry.actor),
      assets.npcVehicles, assets.environment.getObjectByName('PedestrianTemplate') ?? null,
      // NPC headlights, as the app switches them; a capture without `time` or `rain` has no lights.
      !hasWeather ? undefined
        : { conditions, isCovered: (point) => isCovered(environment, point) });
    const pose = () => {
      const poses = actorPoses(state);
      // As the app draws free drive.
      scene.update(poses, poses, 1, 0,
        scenario ? undefined : { root: assets.vehicle, lengthM: profiles[vehicle].bodySizeM[2] });
    };
    pose();
    content.scene.add(scene.group);
    return { ...scene, advance(toS: number) {
      stepTo(toS);
      pose();
      carShadows.update();
      return activeActorCount(state);
    } };
  })();
  const parkedCars = [...props.parkedCars, ...lesson?.parkedCars ?? []];
  const carShadows = createCarShadows({
    boxes, learner: assets.vehicle, profile: profiles[vehicle], npcCars: actors?.cars ?? [], parkedCars,
  });
  content.scene.add(carShadows.mesh);
  if (hasWeather) switchLamps(assets.environment, conditions);
  const lampLight = !hasWeather ? null : createLampLight({
    environment: assets.environment, boxes, drive: scenario ? 'lesson' : 'free-drive', conditions, simple: false,
  });
  if (lampLight?.mesh) content.scene.add(lampLight.mesh);
  let randomState = 118;
  const random = () => (randomState = (randomState * 48271) % 2147483647) / 2147483647;
  const wiperArm = assets.vehicle.getObjectByName('WiperArmLeft');
  const wiperRest = wiperArm?.quaternion.clone();
  const rainScene = rain === null ? null : createRainScene({
    vehicle: assets.vehicle, vehicleId: vehicle, npcCars: actors?.cars ?? [], parkedCars,
    environmentId: environment, conditions, preset: 'high', random,
  });
  const weather = !hasWeather ? null : createWeatherScene({
    scene: content.scene, vehicle: assets.vehicle, lit: content.lit, environmentId: environment,
    conditions, rainCount: rainCountFor('high'), profile: profiles[vehicle], random,
  });
  const weatherBackground = weather ? content.scene.background : null;
  const learnerRain = { wipers: false, covered: isCovered(environment, [...current.telemetry.pose.positionM]) };
  function updateRain(dtS: number, from: Camera) {
    rainScene?.update(dtS, learnerRain, from);
    weather?.update(dtS, current.telemetry, from);
  }
  function beforeView(view: Camera) {
    if (!weather) return;
    weather.beforeView(view);
    carShadows.setDarkness(weather.lighting.carShadow);
    lampLight?.setShare(weather.lighting.lampLight);
  }
  const views = createViews(renderer, content.scene, assets, profiles[vehicle], boxes, {
    mirrorQuality: quality,
    overheadQuality: 'high',
  }, {
    beforeView, screenArt: createScreenArt(profiles[vehicle]),
    roundMirrors: { mirrors: mapLayouts[environment].roundMirrors ?? [], walls: sightBlockers(environment, boxes) },
    still: [assets.environment, props.group, ...(lampLight?.mesh ? [lampLight.mesh] : [])],
  });
  views.resize(width, height, 1);
  views.setFov(fov);
  views.setOverhead(true);
  views.setTrajectory(true);
  const ceilingMeshes: Object3D[] = [];
  assets.environment.getObjectByName('Ceiling')?.traverse((node) => {
    if (node instanceof Mesh) ceilingMeshes.push(node);
  });
  const frames: Pass[][] = [];
  let recording = true, passes: Pass[] = [], mirrorIndex = 0;
  const mirrorTargets = new Map<string, WebGLRenderTarget>();
  const mirrorCameras = new Map<string, PerspectiveCamera>();
  /** The in-game 360° picture as it is put together, for a square viewport of any size. */
  let overheadPicture: { scene: Scene; camera: Camera } | null = null;
  const render = renderer.render.bind(renderer);
  renderer.info.autoReset = false;
  renderer.render = (scene, camera) => {
    renderer.info.reset();
    render(scene, camera);
    const target = renderer.getRenderTarget();
    if (target && camera.name.startsWith('mirror-')) {
      mirrorTargets.set(camera.name, target);
      if (camera instanceof PerspectiveCamera) mirrorCameras.set(camera.name, camera);
    }
    if (camera.name === 'overhead-composite') overheadPicture = { scene: scene as Scene, camera };
    if (recording) {
      const name = camera.name.startsWith('mirror-') ? `mirror-${mirrorIndex++}`
        : scene === content.scene && !target ? 'main'
          : camera.name.startsWith('overhead-') && camera.name !== 'overhead-composite' ? 'overhead' : 'camera-screen';
      passes.push({ name, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
        ceilingVisible: ceilingMeshes.some((node) => node.layers.test(camera.layers)) });
    }
  };
  for (const now of [0, 20, 120]) {
    passes = [];
    mirrorIndex = 0;
    updateRain(0, views.mainCamera());
    views.render(frame, now);
    frames.push(passes);
  }
  recording = false;
  const triangles = (root: Object3D) => {
    let count = 0;
    root.traverseVisible((node) => {
      if (node instanceof Mesh) count += (node.geometry.index?.count ??
        node.geometry.getAttribute('position').count) / 3;
    });
    return count;
  };
  const obstacleTriangles = (stops: boolean) => scenario?.obstacles
    .filter(({ kind }) => (kind === 'wheel-stop') === stops)
    .map((box) => triangles(lesson!.group.getObjectByName(box.id)!)) ?? [];
  const parkedTriangles = obstacleTriangles(false);
  const wheelStopTriangles = obstacleTriangles(true);
  const wheelEdges = current.wheelEdges.map((edge) => `${edge.colliderId ?? '-'}:${edge.state}`);
  const context = renderer.getContext();
  const debug = context.getExtension('WEBGL_debug_renderer_info');
  const gpu: unknown = debug ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null;
  const report: CaptureReport = { passes: frames[2]!, frames, parkedTriangles, wheelStopTriangles, wheelEdges,
    renderer: typeof gpu === 'string' ? gpu : null,
    mirrorVisibility: { rear: 0, left: 0, right: 0 }, actorsVisible, actorsMaxVisible,
    positionM: [...current.telemetry.pose.positionM] };
  const contract = deriveVehicleAssetContract(profiles[vehicle]);
  function mirrorVisibility() {
    assets.vehicle.updateMatrixWorld(true);
    const eye = new Vector3(...contract.driverEyeLocalM).applyMatrix4(assets.vehicle.matrixWorld);
    const meshes: Object3D[] = [];
    assets.vehicle.traverseVisible((node) => { if (node instanceof Mesh) meshes.push(node); });
    const visibility = { rear: 0, left: 0, right: 0 };
    for (const id of ['rear', 'left', 'right'] as const) {
      const name = `MirrorSurface${id[0]!.toUpperCase()}${id.slice(1)}`;
      const surface = assets.vehicle.getObjectByName(name);
      if (!(surface instanceof Mesh)) throw new Error(`Missing ${name}`);
      surface.geometry.computeBoundingBox();
      const bounds = surface.geometry.boundingBox;
      if (!bounds) throw new Error(`Missing ${name} bounds`);
      for (let x = 1; x <= 3; x++) for (let y = 1; y <= 3; y++) {
        const point = new Vector3(
          bounds.min.x + (bounds.max.x - bounds.min.x) * x / 4,
          bounds.min.y + (bounds.max.y - bounds.min.y) * y / 4, 0,
        ).applyMatrix4(surface.matrixWorld);
        const ray = new Raycaster(eye, point.clone().sub(eye).normalize(), 0, eye.distanceTo(point) + 0.001);
        ray.layers.enable(1);
        if (ray.intersectObjects(meshes, false)[0]?.object === surface) visibility[id]++;
      }
    }
    return visibility;
  }
  const occluder = new Mesh(new PlaneGeometry(4, 4), new MeshBasicMaterial({ color: '#ff0000' }));
  occluder.name = 'test-only-cockpit-occluder';
  occluder.position.set(...contract.driverEyeLocalM);
  occluder.position.z -= 0.05;
  occluder.visible = false;
  assets.vehicle.add(occluder);
  const alignment = new Group();
  const geometry = deriveGeometry(profiles[vehicle]);
  for (const box of [geometry.chassis, ...geometry.mirrors]) {
    const center = new Vector3(...box.centerLocalM), half = new Vector3(...box.halfExtentsM);
    alignment.add(new Box3Helper(new Box3(center.clone().sub(half), center.clone().add(half)), 0xff0000));
  }
  const body = assets.vehicle.getObjectByName('Body');
  if (!(body instanceof Mesh)) throw new Error('Missing Body mesh');
  body.geometry.computeBoundingBox();
  const bodyLocal = assets.vehicle.matrixWorld.clone().invert().multiply(body.matrixWorld);
  alignment.add(new Box3Helper(body.geometry.boundingBox!.clone().applyMatrix4(bodyLocal), 0xffff00));
  const footprint = vehicleFootprint({ positionM: [0, 0, 0], rotation: [0, 0, 0, 1] }, profiles[vehicle])
    .map(([x, , z]) => new Vector3(x, 0.035 - profiles[vehicle].centerOfMassHeightM, z));
  const footprintLine = new LineLoop(new BufferGeometry().setFromPoints(footprint),
    new LineBasicMaterial({ color: '#9b59b6', depthTest: false }));
  alignment.add(footprintLine);
  alignment.visible = false;
  content.scene.add(alignment);
  const mirrorScene = new Scene();
  const mirrorMaterial = new MeshBasicMaterial({ depthTest: false, depthWrite: false });
  const mirrorPlane = new Mesh(new PlaneGeometry(2, 2), mirrorMaterial);
  mirrorScene.add(mirrorPlane);
  const mirrorCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  mirrorCamera.position.z = 1;
  function showMirror(id: MirrorId) {
    const target = mirrorTargets.get(`mirror-${id}-camera`);
    if (!target) throw new Error(`Missing mirror target ${id}`);
    mirrorMaterial.map = target.texture;
    mirrorMaterial.needsUpdate = true;
    renderer.render(mirrorScene, mirrorCamera);
  }
  /** The in-game 360° picture at full height, centred. */
  function showOverheadInset() {
    if (!overheadPicture) throw new Error('Missing 360° picture');
    renderer.clear();
    renderer.setViewport((width - height) / 2, 0, height, height);
    renderer.render(overheadPicture.scene, overheadPicture.camera);
    renderer.setViewport(0, 0, width, height);
  }
  const studioFloor = new Mesh(new PlaneGeometry(100, 100), new MeshBasicMaterial({ color: '#b8b0a5' }));
  studioFloor.rotation.x = -Math.PI / 2;
  studioFloor.position.y = -0.01;
  studioFloor.visible = false;
  content.scene.add(studioFloor);
  const camera = new PerspectiveCamera(40, width / height, 0.05, 200);
  camera.layers.enable(1);
  // Raindrops and the cones of light under lamps, as in the gameplay views.
  if (hasWeather) camera.layers.enable(OVERHEAD_EXCLUDED_LAYER);
  const consoleCamera = new PerspectiveCamera(55, width / height, 0.02, 50);
  consoleCamera.layers.enable(1);
  const overhead = new OrthographicCamera(-5.4 * width / height, 5.4 * width / height, 5.4, -5.4, 0.1, 100);
  // Whole map, 1 m margin: the half-height fits the map's Z or (at this aspect) its X.
  const [mapX, , mapZ] = environmentDimensions[environment];
  const mapHalf = Math.max(mapZ / 2, mapX / 2 * height / width) + 1;
  const mapOverhead = new OrthographicCamera(-mapHalf * width / height, mapHalf * width / height,
    mapHalf, -mapHalf, 0.1, 100);
  mapOverhead.position.set(0, 25, 0.01);
  mapOverhead.lookAt(0, 0, 0);
  let time = 150;
  /** One frame of the current gameplay view, with every auxiliary view due. */
  function renderViews() {
    updateRain(0, views.mainCamera());
    views.render(frame, time += 100);
  }
  /**
   * This mirror as the driver's eye has it now, wherever it looks. A mirror is drawn only while its glass is in view,
   * and from behind the car it nearly always is. Drawing everything takes four times as long, so that is only for a
   * wall behind the car, which leaves the camera there too little room.
   */
  function renderMirror(id: MirrorId) {
    const mode = views.mainCamera().name === 'chase-camera' ? 'chase' : 'driver';
    updateRain(0, views.mainCamera());
    mirrorTargets.clear();
    views.setCamera('chase');
    views.invalidateMirrors();
    views.render(frame, time += 100);
    views.setCamera(mode);
    if (!mirrorTargets.has(`mirror-${id}-camera`)) views.renderEverything(frame, time += 100);
  }
  /** The world from a review camera. */
  function renderFrom(view: Camera) {
    updateRain(0, view);
    beforeView(view);
    renderer.render(content.scene, view);
  }
  window.phase8Capture = {
    ready: true,
    report: () => ({ ...report, mirrorVisibility: mirrorVisibility() }),
    setOcclusionFault(enabled) { occluder.visible = enabled; },
    setDriverPose({ foreAftM, heightM, yawRad, pitchRad }) {
      const seat = { foreAftM, heightM };
      content.setSeatOffset(seat);
      views.setSeatOffset(seat);
      views.setCamera('driver');
      views.setLookPose({ yawRad, pitchRad });
      assets.environment.visible = true;
      if (lesson) lesson.group.visible = true;
      studioFloor.visible = false;
      alignment.visible = false;
      content.scene.background = weatherBackground ?? new Color(framing.background);
      passes = [];
      mirrorIndex = 0;
      recording = true;
      renderViews();
      recording = false;
      const main = passes.find((pass) => pass.name === 'main');
      if (!main) throw new Error('Driver pose rendered no main pass');
      return { eyeLocalM: [...views.driverEyeLocal()], main };
    },
    measureMain(mode) {
      views.setCamera(mode);
      // The rain's draw distance follows the camera, which this first frame moves.
      if (rainScene) renderViews();
      passes = [];
      mirrorIndex = 0;
      recording = true;
      renderViews();
      recording = false;
      const main = passes.find((pass) => pass.name === 'main');
      if (!main) throw new Error(`${mode} view rendered no main pass`);
      return main;
    },
    setLamps(state) {
      const base = current.telemetry;
      const telemetry = {
        ...base,
        // t = 0 is inside the indicator's lit half-period.
        simulationTimeS: 0,
        headlights: state === 'lights' || state === 'all-lit',
        brake: state === 'brake' || state === 'all-lit' ? 1 : 0,
        gear: state === 'reverse' || state === 'all-lit' ? 'R' as const : 'P' as const,
        indicator: state === 'left' ? 'left' as const : state === 'right' ? 'right' as const : 'off' as const,
      };
      const lit = { ...current, telemetry };
      studioFrame = { previous: lit, current: lit, alpha: 1 };
      allLamps = state === 'all-lit';
      applyStudio();
      const nodes = lampNodes();
      return Object.fromEntries(LAMP_NODES.map((name, i) => [name, nodes[i]?.visible ?? null])) as
        Record<(typeof LAMP_NODES)[number], boolean | null>;
    },
    setShifter(state, parkingBrake) {
      const telemetry = {
        ...current.telemetry,
        // t = 0 is inside the lit half-period, so the blinking channel lamp reads lit.
        simulationTimeS: 0,
        brake: 1,
        gear: engagedGear(state),
        shifter: state,
        parkingBrake,
      };
      const set = { ...current, telemetry };
      studioFrame = { previous: set, current: set, alpha: 1 };
      allLamps = false;
      applyStudio();
      const pivot = assets.vehicle.getObjectByName('ShifterPivot');
      const lever = assets.vehicle.getObjectByName('ParkingBrakeLever');
      return {
        pivot: pivot ? pivot.position.toArray() : null,
        lamps: Object.fromEntries(GEAR_LAMP_NODES.map((name) =>
          [name, assets.vehicle.getObjectByName(name)?.visible ?? null])) as ShifterReport['lamps'],
        leverRad: lever ? lever.rotation.x : null,
      };
    },
    setCluster(state) {
      const telemetry = {
        ...current.telemetry,
        // t = 0 is inside the lit half-period, so the blinking hazard lamp reads lit.
        simulationTimeS: 0,
        gear: state === 'all-lit' ? 'R' as const : 'D' as const,
        shifter: state === 'all-lit' ? seatedAt('R') : current.telemetry.shifter,
        brake: state === 'all-lit' ? 1 : current.telemetry.brake,
        parkingBrake: true,
        headlights: true,
        wipers: true,
        ignition: !state.startsWith('ignition-off'),
        seatbelt: state === 'buckled' || state === 'hazard',
        hazard: state === 'hazard' || state === 'ignition-off-hazard' || state === 'all-lit',
      };
      const set = { ...current, telemetry };
      studioFrame = { previous: set, current: set, alpha: 1 };
      allLamps = false;
      applyStudio();
      views.setMirrorHighlight(state === 'all-lit' ? 'rear' : null);
      return Object.fromEntries(CLUSTER_NODES.map((name) =>
        [name, assets.vehicle.getObjectByName(name)?.visible ?? null])) as
        Record<(typeof CLUSTER_NODES)[number], boolean | null>;
    },
    litNodes() {
      return LIT_NODES.filter((name) => assets.vehicle.getObjectByName(name)?.visible).sort();
    },
    stepActors(toS) {
      if (!actors) throw new Error('stepActors needs the actorsAtS parameter');
      return actors.advance(toS);
    },
    stepRain(seconds, wipers) {
      if (!rainScene) throw new Error('stepRain needs the rain parameter');
      learnerRain.wipers = wipers;
      for (let i = 0; i < Math.round(seconds * 60); i++) updateRain(1 / 60, views.mainCamera());
      const { windshieldDrops, bodyBeads } = rainScene.learner;
      return { windshieldDrops, bodyBeads,
        armRad: wiperArm && wiperRest ? wiperRest.angleTo(wiperArm.quaternion) : null };
    },
    checkMirror(id, flipFault = false) {
      const markers = new Group();
      // Markers sit in the reflected view: placed through the live mirror camera (virtual eye
      // and off-axis frustum), red on the camera's left and yellow on its right.
      renderMirror(id);
      const mirrorView = mirrorCameras.get(`mirror-${id}-camera`);
      if (!mirrorView) throw new Error(`Missing mirror camera ${id}`);
      const at = (x: number, y: number) => new Vector3(x, y, 0.5).unproject(mirrorView);
      const halfWidth = at(1, 0).distanceTo(at(-1, 0)) / 2;
      const halfHeight = at(0, 1).distanceTo(at(0, -1)) / 2;
      for (const [side, color] of [[-1, 0xff0000], [1, 0xffff00]]) {
        const marker = new Mesh(new PlaneGeometry(halfWidth * 0.3, halfHeight * 0.3),
          new MeshBasicMaterial({ color }));
        marker.position.copy(at(side! * 0.4, 0));
        marker.quaternion.copy(mirrorView.quaternion);
        markers.add(marker);
      }
      const environmentVisible = assets.environment.visible;
      const vehicleVisible = assets.vehicle.visible;
      assets.environment.visible = false;
      assets.vehicle.visible = false;
      studioFloor.visible = false;
      alignment.visible = false;
      content.scene.add(markers);
      renderMirror(id);
      const target = mirrorTargets.get(`mirror-${id}-camera`)!;
      target.texture.repeat.x = flipFault ? 1 : -1;
      target.texture.offset.x = flipFault ? 0 : 1;
      showMirror(id);
      const sample = (x: number) => {
        const pixel = new Uint8Array(4);
        context.readPixels(x, Math.floor(height / 2), 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
        return Array.from(pixel);
      };
      const result = { left: sample(Math.floor(width * 0.3)), right: sample(Math.floor(width * 0.7)) };
      target.texture.repeat.x = -1;
      target.texture.offset.x = 1;
      assets.environment.visible = environmentVisible;
      assets.vehicle.visible = vehicleVisible;
      markers.removeFromParent();
      markers.traverse((node) => {
        if (node instanceof Mesh) { node.geometry.dispose(); node.material.dispose(); }
      });
      return result;
    },
    setShot(shot) {
      const studio = shot === 'front' || shot === 'rear' || shot === 'side' ||
        shot === 'alignment' || shot === 'steering' || shot === 'lamps-rear' || shot === 'lamps-front';
      assets.environment.visible = !studio;
      if (lesson) lesson.group.visible = !studio;
      if (actors) actors.group.visible = !studio;
      props.group.visible = !studio;
      carShadows.mesh.visible = !studio;
      if (lampLight?.mesh) lampLight.mesh.visible = !studio;
      studioFloor.visible = studio;
      alignment.visible = shot === 'alignment';
      alignment.position.copy(assets.vehicle.position);
      alignment.quaternion.copy(assets.vehicle.quaternion);
      content.scene.background = !studio && weatherBackground
        ? weatherBackground : new Color(studio ? '#b8b0a5' : framing.background);
      if (shot.startsWith('mirror-')) {
        const id = shot.slice(7) as MirrorId;
        renderMirror(id);
        showMirror(id);
        return;
      }
      if (shot === 'overhead-inset') {
        // The overhead pass is due (30 FPS) at this time step, so the target shows this pose.
        renderViews();
        showOverheadInset();
        return;
      }
      if (shot === 'chase') {
        views.setCamera('chase');
        renderViews();
        return;
      }
      if (shot === 'driver' || shot.startsWith('driver-')) {
        views.setCamera('driver');
        // Same poses as the former mouse-look deltas (0.002 rad/px): (0, 80), (550, 0), (-550, 0).
        const yawRad = shot === 'driver-left' ? -1.1 : shot === 'driver-right' ? 1.1 : 0;
        views.setLookPose({ yawRad, pitchRad: shot === 'driver' ? -0.16 : 0 });
        renderViews();
        return;
      }
      if (shot === 'console') {
        // Look-down from above and behind the console: parking lever in front, gate plate ahead
        // and the dashboard beyond. Cockpit-frame points, so old GLBs (static stick) frame alike.
        const cockpit = assets.vehicle.getObjectByName('Cockpit');
        if (!cockpit) throw new Error('Missing Cockpit node');
        assets.vehicle.updateMatrixWorld(true);
        consoleCamera.position.copy(cockpit.localToWorld(new Vector3(0.16, 1.0, -0.5)));
        consoleCamera.up.set(0, 1, 0).applyQuaternion(assets.vehicle.quaternion);
        consoleCamera.lookAt(cockpit.localToWorld(new Vector3(0.03, 0.43, -1.0)));
        renderFrom(consoleCamera);
        return;
      }
      const origin = assets.vehicle.position;
      if (shot === 'overhead' && framing.wholeMapOverhead) {
        renderFrom(mapOverhead);
        return;
      }
      if (shot === 'overhead') {
        overhead.position.copy(origin).add(new Vector3(0, 25, 0.01));
        overhead.lookAt(origin);
        renderFrom(overhead);
        return;
      }
      if (studio) {
        if (shot === 'steering') {
          rig.applyInput({ source: 'gamepad', steering: 1, throttle: 0, brake: 1 }, [], 1 / 120);
          world.step(1 / 120);
          const steered = rig.snapshot(1 / 120);
          content.apply({ previous: steered, current: steered, alpha: 1 });
        } else applyStudio();
        if (shot === 'lamps-rear' || shot === 'lamps-front') {
          // Low quarter views (forward is -Z): every lamp face on that end is in frame.
          const end = shot === 'lamps-rear' ? 1 : -1;
          camera.position.copy(origin).add(new Vector3(2.3, 1.0, end * 5.0));
          camera.lookAt(origin.clone().add(new Vector3(0.2, 0.05, end * 1.9)));
        } else {
          camera.position.copy(origin).add(shot === 'side' || shot === 'alignment'
            ? new Vector3(7, 1, 0) : new Vector3(4.1, 2.2, shot === 'rear' ? 5.8 : -5.8));
          camera.lookAt(origin.clone().add(new Vector3(0, 0.1, 0)));
        }
      } else if (shot === 'parked-closeup' || shot === 'npc-closeup') {
        const car = shot === 'parked-closeup' ? props.parkedCars[0]
          : actors?.cars.find(({ root }) => root.parent?.visible)?.root;
        const shell = car?.getObjectByName('Exterior');
        if (!shell) throw new Error(`Capture has no car for ${shot}`);
        // Front quarter from the car's left, close enough to see single drops and both arms.
        shell.updateWorldMatrix(true, true);
        camera.position.copy(shell.localToWorld(new Vector3(-1.9, 1.3, -3.1)));
        camera.lookAt(shell.localToWorld(new Vector3(0, 0.35, -0.9)));
      } else if (shot === 'stop-closeup') {
        const stop = scenario?.obstacles.find(({ kind }) => kind === 'wheel-stop');
        if (!stop) throw new Error('Capture stage has no wheel stop');
        // Low, from the far side of the stop, in the gap beside the learner's left tyres.
        const away = Math.sign(stop.centerM[2] - scenario!.target.region.centerM[2]);
        const at = new Vector3(stop.centerM[0] - 0.78, 0.08, stop.centerM[2]);
        camera.position.set(stop.centerM[0] - 1.75, 0.4, stop.centerM[2] + away * 1.1);
        camera.lookAt(at);
      } else if (shot === 'curb-closeup') {
        // Low, ahead of the front-right tyre, looking back along the curb face at the touch.
        const wheel = new Vector3(...current.wheelPoses[1].positionM);
        camera.position.set(4.05 + 0.9, 0.45, wheel.z - 1.9);
        camera.lookAt(new Vector3(4.05 - 0.05, 0.12, wheel.z + 0.2));
      } else if (shot === 'props' || shot === 'overview' || !('offset' in framing.environment)) {
        const view = shot === 'props' ? framing.props : shot === 'overview' ? framing.overview
          : framing.environment as Viewpoint;
        camera.position.set(...view.from);
        camera.lookAt(new Vector3(...view.at));
      } else {
        const target = scenario ? new Vector3(...scenario.target.region.centerM) : new Vector3(0, 0, 0);
        camera.position.copy(target).add(new Vector3(...framing.environment.offset));
        camera.lookAt(target);
      }
      renderFrom(camera);
    },
  };
  window.addEventListener('beforeunload', () => {
    carShadows.dispose();
    lampLight?.dispose();
    rainScene?.dispose();
    weather?.dispose();
    views.dispose();
    lesson?.dispose();
    actors?.dispose();
    props.dispose();
    studioFloor.geometry.dispose();
    studioFloor.material.dispose();
    occluder.geometry.dispose();
    occluder.material.dispose();
    occluder.removeFromParent();
    alignment.traverse((node) => { if (node instanceof Box3Helper) node.dispose(); });
    footprintLine.geometry.dispose();
    footprintLine.material.dispose();
    mirrorPlane.geometry.dispose();
    mirrorMaterial.dispose();
    rig.dispose();
    removeColliders();
    content.dispose();
    renderer.dispose();
  }, { once: true });
}

void setup().catch((error: unknown) => {
  document.querySelector('#failure')!.textContent = error instanceof Error ? error.message : String(error);
  throw error;
});
