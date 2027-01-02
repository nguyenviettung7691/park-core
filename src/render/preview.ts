import { Vector3, WebGLRenderer, type Object3D } from 'three';
import type { World } from 'cannon-es';
import type {
  AttemptSummary, ControllerCalibration, EnvironmentId, InputAction, InputSource, LessonRuntime,
  MessageKey, ObservationRecord, ScenarioDefinition, SensorSnapshot, VehicleId, VehicleTelemetry,
  ActorKind, DriveFacts, Gear, ViewSwitch,
} from '../contracts';
import type {
  PhysicsSnapshot, PreviewPauseReason, SceneAssets, SettingsSaveV1,
} from '../runtime-types';
import { createBayPractice, NO_BAY_PRACTICE, type BayPracticeView } from '../bay-practice';
import { contactStopKey, type ContactWith } from '../contact-stop';
import { createClock } from '../clock';
import { createInputController } from '../input/controller';
import { advanceLesson } from '../lessons/checkpoints';
import { createAttemptTracker, finishAttempt, updateAttemptTracker } from '../lessons/attempt';
import { createPathRecorder } from '../lessons/attempt-path';
import { curbTouchBegan } from '../lessons/edge-warnings';
import { updateFailure, type FailureEvent } from '../lessons/failure';
import { failurePlace } from '../lessons/failure-place';
import { updateParking } from '../lessons/parking';
import { NO_PARKING_HINTS, parkingHints, steadyHints, type ParkingHint } from '../lessons/parking-hints';
import { nextSteering, steeringLesson, type SteeringCue, type SteeringState } from '../lessons/steering-cues';
import {
  createObservationState, stepObservation, type ObservationPrompt, type ObservationState,
} from '../lessons/observation';
import { lessonSide } from '../lessons/lesson-direction';
import { STRICTNESS } from '../lessons/strictness';
import { createDrivingSounds } from '../audio/driving';
import {
  collectStepEvents, createDrivingEventState, queueImpact, type DrivingEvent,
} from '../audio/driving-events';
import { DEFAULT_DRIVING_VOLUME } from '../audio/mix';
import { createAudio, type AudioOutput } from '../sensors/audio';
import { createRumble } from '../haptics/rumble';
import { DEFAULT_RUMBLE_INTENSITY, type RumbleSettings } from '../haptics/rumble-model';
import { createSensors, sensorIgnoredBodies } from '../sensors/proximity';
import { profiles } from '../vehicle/profiles';
import { createVehicleRig, GEAR_SPEED_MPS, SimulationStateError } from '../vehicle/rig';
import {
  addColliderBoxes,
  collidersForEnvironment,
  collidersForScenario,
  createWorld,
  sandboxSpawn,
} from '../world/colliders';
import {
  activeActorCount, actorBoxes, actorPoses, createActorWorld, sensorBoxes, stepActors,
  type ActorPose, type ActorWorldState, type LearnerState,
} from '../world/actors';
import { scheduleForMode } from '../world/actor-schedules';
import { emptyBays } from '../world/practice-bays';
import { createPassedPlaces, freePlaces, placeAt } from '../world/put-back';
import { showDriveNodes } from '../world/assets';
import { mapLayouts, showsBaysInLessons, sightBlockers } from '../world/maps/index';
import { roundMirrorsInView } from '../world/round-mirror-sight';
import { filterProps, lessonProps, type WorldElements } from '../world/world-elements';
import { vehicleFootprint } from '../vehicle/geometry';
import { createViews, type ViewSystem } from '../views/cameras';
import { headEyeLocal, ZERO_SEAT, type SeatOffset } from '../views/head-pose';
import { createLookController, type LookPose } from '../views/look';
import { mirrorCentres, mirrorLookPoses } from '../views/look-targets';
import {
  clampMirrorOffsets, stepMirrorOffsets, ZERO_MIRROR_OFFSETS, type MirrorOffsets,
} from '../views/mirror-adjust';
import { deriveVehicleAssetContract, type MirrorId } from '../vehicle/asset-contract';
import type { RendererPort } from '../views/auxiliary';
import { createActorsScene } from './actors-scene';
import { drawAllOnce, onePixelOfEachKind } from './first-draw';
import { prewarmLightVariants } from './light-variants';
import { createAssetScene, type AssetScene } from './asset-scene';
import { createCarShadows } from './car-shadows';
import { createWeatherScene, rainCountFor } from './weather-scene';
import { gripMultiplier, type Conditions } from '../world/weather/conditions';
import { isCovered, nearOutside } from '../world/weather/covered';
import { weatherSpeedScale } from '../world/npc-speed';
import { weatherHint } from '../world/weather/hints';
import { fitEveryPicture } from './picture-fit';
import { createRainScene } from './rain-scene';
import { fitDrawingBuffer } from './fit';
import { createLampLight } from './lamp-light';
import { switchLamps } from './lamp-switch';
import { createLessonScene, type LessonScene } from './lesson-scene';
import { createPracticeTarget } from './practice-target';
import { createMapStretches } from './map-stretches';
import { createPropsScene } from './props-scene';
import { mountPictureFrames } from '../views/picture-frames';
import { createScreenArt } from '../views/screen-art';

export type PreviewRenderer = RendererPort &
  Pick<WebGLRenderer, 'setSize' | 'dispose' | 'forceContextLoss' | 'compile'>;
export interface PreviewContext {
  getExtension(name: 'WEBGL_lose_context'): WEBGL_lose_context | null;
}
type PointerLockRequest = Promise<void> | void | false;
export interface PreviewDeps {
  now(): number;
  requestFrame(cb: (time: number) => void): number;
  cancelFrame(id: number): void;
  createRenderer(canvas: HTMLCanvasElement, antialias: boolean): PreviewRenderer;
  createContext(canvas: HTMLCanvasElement, antialias: boolean): PreviewContext | null;
  createWorld(): World;
  requestPointerLock(canvas: HTMLCanvasElement): PointerLockRequest;
  exitPointerLock(): void;
}
export interface PrototypeOptions {
  readonly environmentId: EnvironmentId;
  readonly vehicleId: VehicleId;
  readonly sceneAssets: SceneAssets;
  readonly source: InputSource;
  readonly gamepadIndex: number | null;
  readonly calibration: ControllerCalibration | null;
  readonly getGamepads: () => readonly (Gamepad | null)[];
  readonly settings: SettingsSaveV1;
  readonly conditions: Conditions;
  /** Free-drive world switches; lessons ignore them. */
  readonly worldElements: WorldElements;
  /** Sandbox only: stands the car here, not at the map's start (the benchmark's fixed views). `y` is the floor. */
  readonly startAt?: { readonly x: number; readonly y?: number; readonly z: number; readonly yawRad: number };
  /** Sandbox only: the gear it stands in there, P unless given (the benchmark draws the reversing camera). */
  readonly startGear?: Gear;
  /** Sandbox only: how long the traffic has run round the standing car when the drive starts (the benchmark). */
  readonly trafficAheadS?: number;
  /** Sandbox only: it has rained on the car long before, as after half a minute of a drive (the benchmark). */
  readonly startWet?: boolean;
  /** Numbers in [0, 1) for the rain and the lightning; defaults to Math.random. */
  readonly random?: () => number;
}
export interface PreviewFrameSample {
  readonly completedAtMs: number;
  readonly elapsedS: number;
  readonly droppedTimeS: number;
  readonly clampedTimeS: number;
  readonly drawingWidthPx: number;
  readonly drawingHeightPx: number;
}
export interface PreviewEvents {
  onFrame?(sample: PreviewFrameSample): void;
  /** Every turn of the drive's loop, also the ones the frame rate cap leaves undrawn. A number: nothing is allocated. */
  onLoop?(elapsedS: number): void;
  /** `contactWith` is set only when a 'contact' pause hit NPC traffic or the map end. */
  onPaused(reason: PreviewPauseReason, contactWith?: ContactWith): void;
  onFault(kind: 'context-lost' | 'runtime-error', error?: unknown): void;
  onTelemetry(telemetry: VehicleTelemetry): void;
  onSensors(sensors: SensorSnapshot): void;
  onNotice(messageKey: MessageKey): void;
  onLessonUpdate?(runtime: LessonRuntime): void;
  onAttemptOutcome?(summary: AttemptSummary): void;
  /** The driver finished adjusting (or reset) the mirrors of this vehicle. */
  onMirrorOffsets?(vehicleId: VehicleId, offsets: MirrorOffsets): void;
  /** The number of visible scripted actors changed (starts at 0, not reported). */
  onActors?(activeCount: number): void;
  /** Lessons only: the pending observation check changed; null when none (or the attempt ended). */
  onObservationPrompt?(prompt: ObservationPrompt | null): void;
  /** Lessons only: what stops the parked car from finishing changed; empty when nothing (or the attempt ended). */
  onParkingHints?(hints: readonly ParkingHint[]): void;
  /** Lessons 1 to 4: what to do with the wheel now; null when nothing, or when the learner switched the cues off. */
  onSteeringCue?(cue: SteeringCue | null): void;
  /** Free drive only: the bay to practise in, or what can be marked, changed. */
  onBayPractice?(view: BayPracticeView): void;
  /** Free drive only: the car is parked in the marked bay, and the drive stands until `resume`. */
  onBayParked?(facts: DriveFacts): void;
  /** The weather hint for the car's position changed (emitted on change only); null when none. */
  onWeatherHint?(key: MessageKey | null): void;
  /** The driver switched a view from a gamepad or wheel (#141); the app answers with new settings. */
  onViewSwitch?(view: ViewSwitch): void;
}
export type PreviewSessionMode =
  | { readonly kind: 'sandbox' }
  | { readonly kind: 'lesson'; readonly scenario: ScenarioDefinition };

interface LessonEvents {
  onLessonUpdate(runtime: LessonRuntime): void;
  onAttemptOutcome(summary: AttemptSummary): void;
}
export interface Preview {
  unlockAudio(): void;
  resume(): boolean;
  /**
   * After a contact in free drive: stands the car, in P, at a safe place it passed shortly before, else at the
   * start. The drive then waits for `resume`. False when there is no such contact.
   */
  putBack(): boolean;
  pause(): void;
  enqueue(action: InputAction): void;
  selectSource(source: InputSource, index?: number): void;
  setCalibration(value: ControllerCalibration): void;
  requestPointerLock(): Promise<boolean>;
  updateSettings(settings: SettingsSaveV1): void;
  /** Turns the view back to straight ahead: eased during the drive, at once while it is paused. */
  recenterView(): void;
  /** True while the view is straight ahead, so that there is nothing to recenter. */
  viewCentred(): boolean;
  /** Moves the driver eye and seat, clamped to this vehicle's seat range. */
  setSeatOffset(seat: SeatOffset): void;
  /** True while the car is held (stopped, in P or with the parking brake on). */
  seatAdjustAllowed(): boolean;
  /** Applies saved mirror adjustments for the current vehicle. */
  setMirrorOffsets(offsets: MirrorOffsets): void;
  /** Returns every mirror to its default aim and reports it for saving. */
  resetMirrors(): void;
  dispose(): void;
}
/** Less than the mouse turns the view by in one pixel. */
const CENTRED_RAD = 0.001;
export class PreviewStartError extends Error {
  constructor(
    readonly reason: 'webgl-unsupported' | 'renderer-failed' | 'simulation-failed',
    options?: ErrorOptions,
  ) {
    super(reason, options);
    this.name = 'PreviewStartError';
  }
}

function expectedPointerLockDenial(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('name' in error)) return false;
  return error.name === 'NotAllowedError' || error.name === 'SecurityError' ||
    error.name === 'NotSupportedError';
}

/** The reversing camera counts only once its picture has shown: in every other gear it is dark. */
function activeAids(settings: SettingsSaveV1, gear: Gear): AttemptSummary['usedAids'] {
  const aids: AttemptSummary['usedAids'][number][] = [];
  if (settings.cameraMode === 'chase') aids.push('chase');
  if (settings.overhead) aids.push('360');
  if (settings.reversingCamera && gear === 'R') aids.push('reversing-camera');
  if (settings.trajectory) aids.push('trajectory');
  return aids;
}

/** How much the reversing camera lifts the dark at night. */
const NIGHT_GAIN = 10;

function rumbleSettingsOf(settings: SettingsSaveV1): RumbleSettings {
  return {
    enabled: settings.rumbleEnabled ?? true,
    intensity: settings.rumbleIntensity ?? DEFAULT_RUMBLE_INTENSITY,
  };
}

function requireLessonEvents(events: PreviewEvents): LessonEvents {
  if (!events.onLessonUpdate || !events.onAttemptOutcome) {
    throw new Error('Lesson preview requires lesson event handlers');
  }
  return {
    onLessonUpdate: events.onLessonUpdate,
    onAttemptOutcome: events.onAttemptOutcome,
  };
}

export function createPreview(
  canvas: HTMLCanvasElement, container: HTMLElement, events: PreviewEvents,
  prototype: PrototypeOptions, overrides: Partial<PreviewDeps> = {},
  mode: PreviewSessionMode = { kind: 'sandbox' },
): Preview {
  const lessonEvents = mode.kind === 'lesson' ? requireLessonEvents(events) : null;
  const deps: PreviewDeps = {
    now: () => performance.now(),
    requestFrame: (cb) => requestAnimationFrame(cb),
    cancelFrame: (id) => cancelAnimationFrame(id),
    createContext: (element, antialias) => element.getContext('webgl2', { antialias }),
    createRenderer: (element, antialias) => new WebGLRenderer({ canvas: element, antialias }),
    createWorld,
    requestPointerLock: (element) => {
      const request = element.requestPointerLock;
      return typeof request === 'function' ? request.call(element) : false;
    },
    exitPointerLock: () => {
      if (typeof document.exitPointerLock === 'function') document.exitPointerLock();
    },
    ...overrides,
  };
  let context: PreviewContext | null = null;
  let renderer: PreviewRenderer;
  let content: AssetScene | null = null;
  let ownsAssets = false;
  try {
    context = deps.createContext(canvas, prototype.settings.antialias);
    if (!context) throw new PreviewStartError('webgl-unsupported');
    renderer = deps.createRenderer(canvas, prototype.settings.antialias);
  } catch (error) {
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    if (error instanceof PreviewStartError) throw error;
    throw new PreviewStartError('renderer-failed', { cause: error });
  }
  const cleanups: (() => void)[] = [];
  let disposed = false;
  let drawingSize: { width: number; height: number } | null = null;
  let faulted = false;
  let lost = false;
  let running = false;
  let contactStopped = false;
  let frameId: number | null = null;
  const pointerLockWaiters = new Set<(acquired: boolean) => void>();
  const clock = createClock();
  let pending: InputAction[] = [];
  // Toggles queued while paused (the pause menu buttons); they apply on the first step after resume.
  let deferred: InputAction[] = [];
  function settlePointerLockWaiters(acquired: boolean) {
    for (const settle of [...pointerLockWaiters]) settle(acquired);
  }
  function releasePointerLock() {
    if (document.pointerLockElement === canvas) deps.exitPointerLock();
  }
  function stop() {
    running = false;
    if (frameId !== null) deps.cancelFrame(frameId);
    frameId = null;
    pending = [];
    clock.reset();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    stop();
    settlePointerLockWaiters(false);
    releasePointerLock();
    for (const cleanup of cleanups.reverse()) cleanup();
    if (ownsAssets) content?.dispose();
    renderer.dispose();
    if (!lost) renderer.forceContextLoss();
  }
  try {
    const world = deps.createWorld();
    const boxes = mode.kind === 'lesson'
      ? collidersForScenario(mode.scenario)
      : collidersForEnvironment(prototype.environmentId, prototype.worldElements);
    const colliderCleanup = addColliderBoxes(world, boxes);
    const boundaryIds: ReadonlySet<string> = new Set(
      boxes.filter(({ boundary }) => boundary).map(({ id }) => id));
    cleanups.push(colliderCleanup);
    const profile = profiles[prototype.vehicleId];
    const rig = createVehicleRig(world, profile, colliderCleanup.idForBody,
      colliderCleanup.edges);
    cleanups.push(() => rig.dispose());
    const { startAt, startGear } = prototype;
    rig.settle(mode.kind === 'lesson'
      ? mode.scenario.spawnByVehicle[prototype.vehicleId]
      : startAt
        ? { positionM: [startAt.x, (startAt.y ?? 0) + profile.centerOfMassHeightM, startAt.z], yawRad: startAt.yawRad }
        : sandboxSpawn(prototype.environmentId, profile), mode.kind === 'sandbox' ? startGear : undefined);
    let current = rig.snapshot(0);
    let previous = current;
    const start = placeAt(current.telemetry.pose, profile);
    const passedPlaces = mode.kind === 'sandbox' ? createPassedPlaces(boxes, profile) : null;
    // A fresh object every step: the actor world keeps the previous one for trigger edges.
    const learnerOf = (telemetry: VehicleTelemetry): LearnerState => ({
      footprint: vehicleFootprint(telemetry.pose, profile),
      headingRad: telemetry.headingRad,
      signedSpeedMps: telemetry.signedSpeedMps,
      gear: telemetry.gear,
      parkingBrake: telemetry.parkingBrake,
      indicator: telemetry.indicator,
    });
    const actorPlan = scheduleForMode(mode.kind === 'lesson'
      ? { kind: 'lesson', scenario: mode.scenario }
      : {
        kind: 'sandbox', environmentId: prototype.environmentId,
        worldElements: prototype.worldElements,
      });
    const actorKinds: ReadonlyMap<string, ActorKind> = new Map(
      actorPlan.schedule.entries.map(({ actor }) => [actor.id, actor.kind]));
    // Ambient cars slow for corners and rain; lessons keep their timing (no speed scale).
    let actorState: ActorWorldState = createActorWorld(actorPlan.schedule, actorPlan.rules,
      mode.kind === 'sandbox'
        ? {
          speedScaleAt: (x, z, y) => weatherSpeedScale(
            prototype.conditions.weather, isCovered(prototype.environmentId, [x, y, z])),
        }
        : {});
    let learner = learnerOf(current.telemetry);
    const stepsAhead = mode.kind === 'sandbox' ? Math.round((prototype.trafficAheadS ?? 0) * 120) : 0;
    for (let step = 0; step < stepsAhead; step += 1) actorState = stepActors(actorState, learner, 1 / 120).state;
    let currentPoses: readonly ActorPose[] = actorPoses(actorState);
    let previousPoses = currentPoses;
    let activeActors = activeActorCount(actorState);
    const sensors = createSensors(world, rig.body, profile, sensorIgnoredBodies(colliderCleanup),
      () => sensorBoxes(actorState, learner));
    let simulationTime = 0;
    /** Frames drawn since start: browser tests wait on this instead of wall-clock sleeps. */
    let renderedFrames = 0;
    const sceneContent = createAssetScene(prototype.sceneAssets, prototype.vehicleId);
    content = sceneContent;
    ownsAssets = true;
    const lessonScene: LessonScene | null = mode.kind === 'lesson'
      ? createLessonScene(mode.scenario, prototype.sceneAssets.vehicle,
        prototype.sceneAssets.environment.getObjectByName('WheelStopTemplate') ?? null)
      : null;
    const actorsScene = createActorsScene(
      actorPlan.schedule.entries.map((entry) => entry.actor),
      prototype.sceneAssets.npcVehicles,
      prototype.sceneAssets.environment.getObjectByName('PedestrianTemplate') ?? null,
      {
        conditions: prototype.conditions,
        isCovered: (point) => isCovered(prototype.environmentId, point),
      },
    );
    sceneContent.scene.add(actorsScene.group);
    cleanups.push(() => actorsScene.dispose());
    const propsScene = createPropsScene(mode.kind === 'lesson'
      ? lessonProps(mapLayouts[prototype.environmentId].props)
      : filterProps(mapLayouts[prototype.environmentId].props, prototype.worldElements),
      prototype.sceneAssets.environment, prototype.sceneAssets.vehicle);
    sceneContent.scene.add(propsScene.group);
    cleanups.push(() => propsScene.dispose());
    // Free drive only: the lessons keep their traffic's lights as they were made.
    const learnerBody = mode.kind === 'sandbox'
      ? { root: prototype.sceneAssets.vehicle, lengthM: profile.bodySizeM[2] } : undefined;
    actorsScene.update(previousPoses, currentPoses, 0, simulationTime);
    const genericMarkings = prototype.sceneAssets.environment.getObjectByName('ParkingMarkings');
    // Some maps' lessons lay out their own bays over the generic ones; the others (park lay-bys,
    // alley spots) keep their markings, which the lessons drive into.
    if (genericMarkings) {
      genericMarkings.visible =
        mode.kind === 'sandbox' || showsBaysInLessons(prototype.environmentId);
    }
    showDriveNodes(prototype.sceneAssets.environment, mode.kind === 'lesson' ? 'lesson' : 'free-drive');
    let lessonRuntime: LessonRuntime | null = mode.kind === 'lesson'
      ? {
        stageId: mode.scenario.stageId,
        stepIndex: 0,
        stepDwellS: 0,
        parkingDwellS: 0,
        acknowledgedStepIds: [],
      }
      : null;
    let attemptTracker = mode.kind === 'lesson'
      ? createAttemptTracker(mode.scenario.stageId, prototype.vehicleId)
      : null;
    const pathRecorder = mode.kind === 'lesson' ? createPathRecorder(profile, mode.scenario.target.region) : null;
    let speedEnvelopeDwellS = 0;
    let pendingContactId: string | null = null;
    if (lessonScene && lessonRuntime) {
      sceneContent.scene.add(lessonScene.group);
      lessonScene.update(lessonRuntime);
      cleanups.push(() => lessonScene.dispose());
    }
    const bayPractice = mode.kind === 'sandbox'
      ? createBayPractice({ bays: emptyBays(prototype.environmentId, boxes), boxes, profile }) : null;
    const practiceTarget = bayPractice && createPracticeTarget();
    if (practiceTarget) {
      sceneContent.scene.add(practiceTarget.mesh);
      cleanups.push(() => practiceTarget.dispose());
    }
    let bayView = NO_BAY_PRACTICE;
    function showBayPractice() {
      const view = bayPractice!.view();
      if (view === bayView) return;
      if (view.target?.id !== bayView.target?.id) practiceTarget!.show(bayPractice!.bay()?.region ?? null);
      bayView = view;
      events.onBayPractice?.(view);
    }
    const weather = createWeatherScene({
      scene: sceneContent.scene,
      vehicle: prototype.sceneAssets.vehicle,
      lit: sceneContent.lit,
      environmentId: prototype.environmentId,
      conditions: prototype.conditions,
      rainCount: rainCountFor(prototype.settings.preset),
      profile,
      random: prototype.random,
    });
    cleanups.push(() => weather.dispose());
    const parkedCars = [...propsScene.parkedCars, ...lessonScene?.parkedCars ?? []];
    const carShadows = createCarShadows({
      boxes, learner: prototype.sceneAssets.vehicle, profile, npcCars: actorsScene.cars, parkedCars,
    });
    sceneContent.scene.add(carShadows.mesh);
    cleanups.push(() => carShadows.dispose());
    switchLamps(prototype.sceneAssets.environment, prototype.conditions);
    const lampLight = createLampLight({
      environment: prototype.sceneAssets.environment, boxes, conditions: prototype.conditions,
      drive: mode.kind === 'lesson' ? 'lesson' : 'free-drive', simple: prototype.settings.preset === 'performance',
    });
    if (lampLight.mesh) sceneContent.scene.add(lampLight.mesh);
    cleanups.push(() => lampLight.dispose());
    // Before the shader prewarm below, so the beads never compile a program mid-drive.
    const rainScene = createRainScene({
      vehicle: prototype.sceneAssets.vehicle,
      vehicleId: prototype.vehicleId,
      npcCars: actorsScene.cars,
      parkedCars,
      environmentId: prototype.environmentId,
      conditions: prototype.conditions,
      preset: prototype.settings.preset,
      startWet: mode.kind === 'sandbox' ? prototype.startWet : undefined,
      eyes: prototype.sceneAssets.anchors.headClearance,
      random: prototype.random,
    });
    cleanups.push(() => rainScene.dispose());
    // Weather only reaches a car that is not under cover; checked at the body each physics step.
    let carCovered = false;
    // Undefined until the first step reports, so every drive opens with its hint (or none).
    let lastHint: MessageKey | null | undefined;
    function updateWeatherState(telemetry: VehicleTelemetry) {
      const { x, y, z } = rig.body.position;
      carCovered = isCovered(prototype.environmentId, [x, y, z]);
      rig.setGrip(gripMultiplier(prototype.conditions.weather, carCovered));
      const hint = weatherHint(prototype.conditions, carCovered, telemetry);
      if (hint !== lastHint) {
        lastHint = hint;
        events.onWeatherHint?.(hint);
      }
    }
    updateWeatherState(current.telemetry);
    const pictureFrames = mountPictureFrames(container, profile);
    cleanups.push(() => pictureFrames.dispose());
    const screenArt = createScreenArt(profile);
    cleanups.push(() => screenArt.dispose());
    const cameraPosition = new Vector3();
    const roundMirrors = {
      mirrors: mapLayouts[prototype.environmentId].roundMirrors ?? [], walls: sightBlockers(prototype.environmentId, boxes),
    };
    const views: ViewSystem = createViews(
      renderer, sceneContent.scene, prototype.sceneAssets, profile, boxes,
      {
        mirrorQuality: prototype.settings.mirrorQuality,
        overheadQuality: prototype.settings.overheadQuality,
      },
      {
        beforeView: (camera) => {
          weather.beforeView(camera);
          carShadows.setDarkness(weather.lighting.carShadow);
          lampLight.setShare(weather.lighting.lampLight);
        },
        // Such a camera sees far more at night than a mirror shows. Under cover the lamps are enough.
        nightGain: (camera) => prototype.conditions.timeOfDay === 'night' &&
          !isCovered(prototype.environmentId, camera.getWorldPosition(cameraPosition).toArray()) ? NIGHT_GAIN : 1,
        frames: pictureFrames,
        screenArt,
        // Drawing them costs a slow computer more than the painted glass is worth.
        roundMirrors: prototype.settings.preset === 'performance' ? undefined : roundMirrors,
        still: [prototype.sceneAssets.environment, propsScene.group, ...(lampLight.mesh ? [lampLight.mesh] : [])],
      },
    );
    cleanups.push(() => views.dispose());
    // After the views, which look through the triangles of the map.
    fitEveryPicture(sceneContent.scene, [
      createMapStretches(prototype.sceneAssets.environment), (picture) => rainScene.fit(picture),
    ]);
    // Everything a drive can show is prepared now, for every number of lights, so that NPC cars, their
    // beams and lamps, and the learner's switches never hold up a frame (#171).
    // Programs are also keyed on whether they draw to the screen or into a picture. The driver may finish
    // each once more for every kind of picture, so all are drawn into all kinds (#195).
    const pixels = onePixelOfEachKind(views.pictureTargets());
    try {
      // All programs first: the browser links them side by side, and the drawing below waits for them.
      prewarmLightVariants(() => {
        const camera = views.mainCamera();
        renderer.compile(sceneContent.scene, camera);
        const previous = renderer.getRenderTarget();
        renderer.setRenderTarget(pixels[0]!);
        try {
          renderer.compile(sceneContent.scene, camera);
        } finally {
          renderer.setRenderTarget(previous);
        }
      }, weather.headlights, actorsScene.beams);
      prewarmLightVariants(() => {
        drawAllOnce(renderer, sceneContent.scene, [null, ...pixels]);
      }, weather.headlights, actorsScene.beams);
    } finally {
      for (const pixel of pixels) pixel.dispose();
    }
    if (import.meta.env.DEV) {
      // Dev-only browser-test hook (tree-shaken from production builds): compiled shader programs,
      // NPC beams that actually light the scene (beam and every ancestor visible), frames drawn and
      // simulated seconds (so tests wait on the app, not on wall-clock sleeps).
      const hook = window as unknown as { __parkCoreRenderStats?: () => unknown };
      const info = (renderer as Partial<Pick<WebGLRenderer, 'info'>>).info;
      const lit = (node: Object3D | null): boolean => !node || (node.visible && lit(node.parent));
      hook.__parkCoreRenderStats = () => ({
        programs: info?.programs?.length ?? 0,
        npcBeams: actorsScene.beams.filter(lit).length,
        frames: renderedFrames,
        simulationS: simulationTime,
      });
      cleanups.push(() => { delete hook.__parkCoreRenderStats; });
    }
    let currentSettings = prototype.settings;
    const seatRange = deriveVehicleAssetContract(profile).seatRangeM;
    const anchors = prototype.sceneAssets.anchors;
    const mirrors = mirrorCentres(anchors.mirrors);
    // Glances stage the mirrors everywhere; only lessons judge them.
    const look = createLookController(mirrorLookPoses(anchors.driverEyeLocalM, mirrors));
    let seatOffset: SeatOffset = ZERO_SEAT;
    let hintState = NO_PARKING_HINTS;
    let steering: SteeringState | null = null;
    const steeringPlan = mode.kind === 'lesson' ? steeringLesson(mode.scenario, profile,
      boxes.find(({ id }) => id === mode.scenario.target.curbId) ?? null) : null;
    let observation: ObservationState | null = mode.kind === 'lesson'
      ? createObservationState(STRICTNESS[mode.scenario.strictness], mirrors,
        lessonSide(mode.scenario) ?? 'left')
      : null;
    /**
     * Stepped look poses before and after the latest fixed step. The look controller holds the
     * authoritative stepped pose; only the render interpolates between these with `alpha`.
     */
    let lookPrevious: LookPose = look.pose();
    let lookCurrent: LookPose = lookPrevious;
    function renderedLookPose(alpha: number): LookPose {
      return {
        yawRad: lookPrevious.yawRad + (lookCurrent.yawRad - lookPrevious.yawRad) * alpha,
        pitchRad: lookPrevious.pitchRad + (lookCurrent.pitchRad - lookPrevious.pitchRad) * alpha,
      };
    }
    let mouseDx = 0;
    let mouseDy = 0;
    /** Latched recenter request (button edge, or recenterView during the drive), fed to exactly one fixed step. */
    let recenterPending = false;
    /** Mirrors and seat are adjusted only in a held, stopped car, never while it is still rolling. */
    function carHeld() {
      return current.telemetry.totalSpeedMps < GEAR_SPEED_MPS &&
        (current.telemetry.gear === 'P' || current.telemetry.parkingBrake);
    }
    function applySettings(value: SettingsSaveV1) {
      views.setCamera(value.cameraMode);
      views.setOverhead(value.overhead);
      views.setReversingCamera(value.reversingCamera === true);
      views.setTrajectory(value.trajectory);
      views.setFov(value.driverFovDeg);
    }
    applySettings(currentSettings);
    let mirrorOffsets: MirrorOffsets = ZERO_MIRROR_OFFSETS;
    let mirrorSelected: MirrorId | null = null;
    /** Frame time no mirror has turned for yet, kept while a frame's actions wait for a step. */
    let mirrorDtS = 0;
    const mirrorNotices = {
      left: 'mirrorAdjustLeft', right: 'mirrorAdjustRight', rear: 'mirrorAdjustRear',
    } as const;
    /** Applies the controller's mirror state: selection notices, tilt, save on deselect. */
    function syncMirror(dtS: number) {
      const mirror = input.mirrorInput();
      if (mirror.blocked) events.onNotice('mirrorAdjustBlocked');
      if (mirror.selected !== null && dtS > 0) {
        const next = stepMirrorOffsets(mirrorOffsets, mirror.selected, mirror.intent, dtS);
        if (next !== mirrorOffsets) {
          mirrorOffsets = next;
          views.setMirrorOffsets(mirrorOffsets);
        }
      }
      if (mirror.selected === mirrorSelected) return;
      const finished = mirrorSelected !== null && mirror.selected === null;
      mirrorSelected = mirror.selected;
      views.setMirrorHighlight(mirrorSelected);
      if (mirrorSelected !== null) events.onNotice(mirrorNotices[mirrorSelected]);
      if (finished) {
        events.onMirrorOffsets?.(prototype.vehicleId, mirrorOffsets);
        events.onNotice('mirrorAdjustDone');
      }
    }
    const input = createInputController(canvas, prototype.getGamepads);
    cleanups.push(() => input.dispose());
    const rumble = createRumble(() => input.activePad(), deps.now);
    rumble.setSettings(rumbleSettingsOf(currentSettings));
    // The rumble keeps its last actuator, so this cleanup does not depend on input order.
    cleanups.push(() => rumble.dispose());
    if (prototype.calibration) input.setCalibration(prototype.calibration);
    input.selectSource(prototype.source, prototype.gamepadIndex ?? undefined);
    let lastTime = deps.now();
    let lastRenderTime = Number.NEGATIVE_INFINITY;
    /** When the frame rate cap lets the next frame be drawn. */
    let renderDueTime = Number.NEGATIVE_INFINITY;
    let lastTelemetry = -Infinity;
    let latestSensors: SensorSnapshot | null = null;
    let audio: AudioOutput | null = null;
    const drivingEventState = createDrivingEventState();
    /** One-shots collected by fixed steps since the last flush; reused every frame. */
    const drivingEvents: DrivingEvent[] = [];
    const drivingFrame: {
      snapshot: PhysicsSnapshot; events: readonly DrivingEvent[]; actors: readonly ActorPose[];
      ambience: {
        environmentId: EnvironmentId; conditions: Conditions; covered: boolean; nearOutside: number;
      };
    } = {
      snapshot: current, events: drivingEvents, actors: currentPoses,
      ambience: {
        environmentId: prototype.environmentId, conditions: prototype.conditions, covered: false,
        nearOutside: 0,
      },
    };
    /** Hands the latest stepped state and queued one-shots to the soundscape and rumble once. */
    function flushDrivingFeedback() {
      drivingFrame.snapshot = current;
      drivingFrame.actors = currentPoses;
      drivingFrame.ambience.environmentId = prototype.environmentId;
      drivingFrame.ambience.conditions = prototype.conditions;
      const [x, y, z] = current.telemetry.pose.positionM;
      drivingFrame.ambience.covered = isCovered(prototype.environmentId, [x, y, z]);
      // From the ground under the car: the pose is its centre of mass.
      drivingFrame.ambience.nearOutside = nearOutside(
        prototype.environmentId, [x, y - profile.centerOfMassHeightM, z]);
      audio?.drive(drivingFrame);
      rumble.drive(drivingFrame);
      drivingEvents.length = 0;
    }

    function showParkingHints(next: typeof hintState) {
      const changed = next.shown !== hintState.shown;
      hintState = next;
      if (changed) events.onParkingHints?.(next.shown);
    }

    function showSteering(next: SteeringState | null) {
      const cue = next?.shown ?? null;
      const changed = cue !== (steering?.shown ?? null);
      steering = next;
      if (changed) events.onSteeringCue?.(cue);
    }

    function halt() {
      stop();
      // Stale travel would resume with the brake released and reject; leave the stick where it is.
      rig.cancelTravel();
      input.clear();
      syncMirror(0);
      flushDrivingFeedback();
      audio?.suspend();
      rumble.stop();
      releasePointerLock();
    }

    function completeAttempt(summary: AttemptSummary) {
      if (!lessonEvents) return;
      contactStopped = true;
      halt();
      events.onObservationPrompt?.(null);
      showParkingHints(NO_PARKING_HINTS);
      showSteering(null);
      lessonEvents.onAttemptOutcome(summary);
    }

    function pause(reason: PreviewPauseReason, contactWith?: ContactWith) {
      if (!running || disposed || faulted) return;
      halt();
      if (contactWith) events.onPaused(reason, contactWith);
      else events.onPaused(reason);
    }
    /** Ends a free drive on contact: only putting the car back, a reset or the menu continue from here. */
    function stopOnContact(contactWith?: ContactWith) {
      contactStopped = true;
      pause('contact', contactWith);
      events.onNotice(contactStopKey(contactWith));
    }
    /** Stands the car at the first place that is free, and the traffic as it is then. */
    function standBack() {
      const places = passedPlaces!.before(current.telemetry);
      for (const { place, actors } of freePlaces(actorState, places, start)) {
        try {
          rig.standAt(place.pose);
        } catch (error) {
          // Another place may still do, but there is none after the start.
          if (place === start || !(error instanceof SimulationStateError)) throw error;
          continue;
        }
        passedPlaces!.backAt(place);
        actorState = actors;
        return;
      }
    }
    function fault(kind: 'context-lost' | 'runtime-error', error?: unknown) {
      if (disposed || faulted) return;
      faulted = true;
      stop();
      input.clear();
      audio?.suspend();
      rumble.stop();
      releasePointerLock();
      if (kind === 'context-lost') events.onFault(kind);
      else events.onFault(kind, error);
    }
    function resize() {
      const rect = container.getBoundingClientRect();
      const requestedPixelRatio = window.devicePixelRatio * currentSettings.resolutionScale;
      const size = fitDrawingBuffer(rect.width, rect.height, requestedPixelRatio);
      if (!size) {
        views.resize(rect.width, rect.height, requestedPixelRatio);
        return;
      }
      renderer.setSize(size.width, size.height, false);
      drawingSize = { width: size.width, height: size.height };
      views.resize(rect.width, rect.height, size.width / rect.width);
    }
    function onResize() {
      if (disposed || faulted) return;
      try {
        resize();
        redrawPaused();
      } catch (error) { fault('runtime-error', error); }
    }
    function draw(alpha: number, renderDtS: number, time: number) {
      sceneContent.apply({ previous, current, alpha });
      actorsScene.update(previousPoses, currentPoses, alpha, simulationTime, learnerBody);
      carShadows.update();
      views.setLookPose(renderedLookPose(alpha));
      weather.update(renderDtS, current.telemetry, views.mainCamera());
      rainScene.update(renderDtS,
        { wipers: current.telemetry.wipers, covered: carCovered }, views.mainCamera());
      views.render({ previous, current, alpha }, time);
    }
    /** A paused preview draws no frames: what changed has to show under the open settings all the same. */
    function redrawPaused() {
      if (running) return;
      views.setLookPose(look.pose());
      views.render({ previous, current, alpha: 0 }, lastTime);
    }
    function tick() {
      frameId = null;
      if (!running || disposed || faulted) return;
      try {
        const poll = input.poll();
        if (poll.issue) {
          pause(prototype.source === 'gamepad' ? 'controller' : 'focus');
          events.onNotice(poll.issue);
          return;
        }
        if (poll.actions.some((action) => action.type === 'pause' || action.type === 'help')) {
          pause('user');
          return;
        }
        // A view switch is not the car's: like the keyboard keys, it goes to the app's settings.
        for (const action of poll.actions) {
          if (action.type === 'toggle-view') events.onViewSwitch?.(action.view);
          else pending.push(action);
          if (!running || disposed || faulted) return;
        }
        if (input.lookInput().recenter) recenterPending = true;
        const time = deps.now();
        const audioUpdates: {
          readonly sensors: SensorSnapshot;
          readonly speedMps: number;
          readonly simulationTimeS: number;
        }[] = [];
        const elapsedS = (time - lastTime) / 1000;
        const { alpha, droppedTimeS } = clock.advance(elapsedS, () => {
          if (!running || disposed || faulted) return;
          const actions = pending;
          pending = [];
          // Mouse movement of the whole frame (and any recenter) goes to the first step only.
          const lookInput = input.lookInput();
          lookPrevious = lookCurrent;
          look.step({
            mouseDx, mouseDy, stickX: lookInput.stickX, stickY: lookInput.stickY,
            glance: lookInput.glance, recenter: recenterPending,
            staged: currentSettings.cameraMode === 'driver',
          }, 1 / 120);
          lookCurrent = look.pose();
          mouseDx = 0;
          mouseDy = 0;
          recenterPending = false;
          for (const notice of rig.applyInput(poll.frame, actions, 1 / 120)) {
            events.onNotice(notice.messageKey);
          }
          pendingContactId = null;
          world.step(1 / 120);
          if (disposed || faulted) return;
          simulationTime += 1 / 120;
          previous = current;
          current = rig.snapshot(simulationTime);
          learner = learnerOf(current.telemetry);
          updateWeatherState(current.telemetry);
          if (running) passedPlaces?.pass(current, rig.supports().every(Boolean));
          // A contact pause inside world.step has already flushed this drive's audio.
          if (running) collectStepEvents(drivingEventState, previous, current, drivingEvents);
          const actorStep = stepActors(actorState, learner, 1 / 120);
          // A wall hit inside world.step has already stopped a free drive (`running` is false).
          const actorContactId = running ? actorStep.contactId : null;
          if (actorContactId !== null) {
            // Actor contacts end the drive; `previous` holds the pre-contact speed.
            queueImpact(drivingEventState, previous.telemetry.totalSpeedMps, simulationTime,
              drivingEvents);
          }
          actorState = actorStep.state;
          previousPoses = currentPoses;
          currentPoses = actorPoses(actorState);
          const nextActive = activeActorCount(actorState);
          if (nextActive !== activeActors) {
            activeActors = nextActive;
            events.onActors?.(activeActors);
            if (!running || disposed || faulted) return;
          }
          if (actorContactId !== null && mode.kind === 'sandbox') {
            stopOnContact(actorKinds.get(actorContactId));
            return;
          }
          const curbBegan = curbTouchBegan(previous.wheelEdges, current.wheelEdges);
          const inLesson = mode.kind === 'lesson' && lessonRuntime !== null && attemptTracker !== null;
          // In a lesson the warning waits for the failure check: a failure takes precedence.
          if (curbBegan && !inLesson) events.onNotice('curbTouchWarning');
          const sample = sensors.sample(simulationTime);
          if (sample !== latestSensors) {
            latestSensors = sample;
            events.onSensors(sample);
            audioUpdates.push({
              sensors: sample,
              speedMps: current.telemetry.signedSpeedMps,
              simulationTimeS: simulationTime,
            });
          }
          if (bayPractice) {
            const { parked, notice } = bayPractice.step({
              telemetry: current.telemetry, traffic: () => actorBoxes(actorState), actions, sensors: sample,
              activeAids: activeAids(currentSettings, current.telemetry.gear), curbTouchBegan: curbBegan,
              nearMissIds: actorStep.nearMissIds,
            }, 1 / 120);
            showBayPractice();
            if (notice) events.onNotice(notice);
            if (parked) {
              halt();
              events.onBayParked?.(parked);
              return;
            }
          }
          if (mode.kind === 'lesson' && lessonRuntime && attemptTracker && pathRecorder) {
            pathRecorder.step(current.telemetry, sample);
            const failure = updateFailure(
              mode.scenario,
              profile,
              current.telemetry,
              boxes,
              pendingContactId ?? actorContactId,
              current.wheelEdges,
              speedEnvelopeDwellS,
              1 / 120,
            );
            speedEnvelopeDwellS = failure.speedEnvelopeDwellS;
            const tracker = attemptTracker;
            const runtime = lessonRuntime;
            /** Records this step into the attempt and ends it as a fail. */
            const failAttempt = (event: FailureEvent, observationRecord: ObservationRecord | null) => {
              attemptTracker = updateAttemptTracker(
                tracker,
                current.telemetry,
                sample,
                actions,
                activeAids(currentSettings, current.telemetry.gear),
                runtime,
                1 / 120,
                curbBegan,
                actorStep.nearMissIds,
                observationRecord,
              );
              completeAttempt(finishAttempt(attemptTracker, { outcome: 'fail', failure: event },
                pathRecorder.finish(current.telemetry, failurePlace(event, mode.scenario, profile, current,
                  [...boxes, ...actorBoxes(actorState)]))));
            };
            if (failure.event) {
              failAttempt(failure.event, null);
              return;
            }

            // Observation checks run only once no collision, curb or bounds failure took the step.
            let observationRecord: ObservationRecord | null = null;
            let promptChanged = false;
            let prompt: ObservationPrompt | null = null;
            if (observation) {
              const checked = stepObservation(observation, {
                lookPose: lookCurrent,
                eyeLocal: headEyeLocal(anchors.driverEyeLocalM, seatOffset, lookCurrent.yawRad,
                  anchors.headClearance),
                cockpitView: currentSettings.cameraMode === 'driver',
                roundMirrors: () => roundMirrorsInView(
                  roundMirrors.mirrors, roundMirrors.walls, current.telemetry.pose, anchors.driverEyeLocalM),
                timeS: simulationTime,
                signedSpeedMps: current.telemetry.signedSpeedMps,
                gear: current.telemetry.gear,
                indicator: current.telemetry.indicator,
              }, 1 / 120);
              observation = checked.state;
              observationRecord = checked.record;
              if (checked.failure) {
                failAttempt(checked.failure, observationRecord);
                return;
              }
              promptChanged = checked.promptChanged;
              prompt = checked.prompt;
            }
            if (curbBegan) events.onNotice('curbTouchWarning');
            if (promptChanged) {
              events.onObservationPrompt?.(prompt);
              if (!running || disposed || faulted) return;
            }

            const previousRuntime = lessonRuntime;
            const nextRuntime = advanceLesson(
              mode.scenario,
              previousRuntime,
              current.telemetry,
              actions,
              1 / 120,
            );
            const visibleChanged = nextRuntime.stepIndex !== previousRuntime.stepIndex
              || nextRuntime.acknowledgedStepIds.length
                !== previousRuntime.acknowledgedStepIds.length
              || nextRuntime.acknowledgedStepIds.some(
                (id, index) => id !== previousRuntime.acknowledgedStepIds[index],
              );
            lessonRuntime = nextRuntime;
            if (visibleChanged) {
              lessonScene?.update(lessonRuntime);
              lessonEvents?.onLessonUpdate(lessonRuntime);
            }

            const curb = mode.scenario.target.curbId === null
              ? null
              : boxes.find(({ id }) => id === mode.scenario.target.curbId) ?? null;
            const parking = updateParking(
              current.telemetry,
              profile,
              mode.scenario.target,
              curb,
              lessonRuntime.parkingDwellS,
              1 / 120,
            );
            lessonRuntime = { ...lessonRuntime, parkingDwellS: parking.dwellS };
            attemptTracker = updateAttemptTracker(
              attemptTracker,
              current.telemetry,
              sample,
              actions,
              activeAids(currentSettings, current.telemetry.gear),
              lessonRuntime,
              1 / 120,
              curbBegan,
              actorStep.nearMissIds,
              observationRecord,
            );
            // Parking alone is not enough: every lesson step, up to the final "secure the vehicle"
            // step (P, brake, hazard off, engine off), must be done first.
            if (parking.complete && lessonRuntime.stepIndex >= mode.scenario.steps.length) {
              completeAttempt(finishAttempt(attemptTracker, { outcome: 'success' },
                pathRecorder.finish(current.telemetry, null)));
              return;
            }
            const stepsDone = lessonRuntime.stepIndex >= mode.scenario.steps.length;
            // From the last step on: until then each step asks for one thing itself.
            showSteering(steeringPlan && currentSettings.steeringCues !== false
              && lessonRuntime.stepIndex >= mode.scenario.steps.length - 1
              ? nextSteering(steering, steeringPlan, current.telemetry, parking, 1 / 120) : null);
            // While a cue leads the car into place, "change to P" would contradict it.
            showParkingHints(steadyHints(hintState, parkingHints(
              parking, current.telemetry, stepsDone && !steering?.shown,
            ), 1 / 120));
          }
        });
        const audioUpdate = audioUpdates.at(-1);
        if (audioUpdate && running) {
          // With sensors off, an empty snapshot keeps the tone silent and the driving sounds
          // un-ducked; skipping the update would leave the last tone frozen on.
          const heard = currentSettings.sensors !== false
            ? audioUpdate.sensors : { ...audioUpdate.sensors, readings: [] };
          audio?.update(heard, audioUpdate.speedMps, audioUpdate.simulationTimeS);
        }
        if (running) flushDrivingFeedback();
        lastTime = time;
        if (!running || disposed || faulted) return;
        events.onLoop?.(elapsedS);
        mirrorDtS += Math.min(0.1, Math.max(0, elapsedS));
        // Only a car that has carried out this frame's actions can say whether it is held: with Space and
        // M in one frame, the parking brake decides about the mirror. A frame can also run no step.
        if (pending.length === 0) {
          input.setMirrorAdjustAllowed(carHeld());
          syncMirror(mirrorDtS);
          mirrorDtS = 0;
        }
        const frameRateCap = currentSettings.frameRateCap;
        if (frameRateCap === 'display' || time >= renderDueTime) {
          if (frameRateCap !== 'display') {
            // Due one interval after the last frame was due, not after it was drawn: a 60 Hz screen's frame that comes
            // a hair early would be left out, and a 60 FPS cap drew 37 (#174). A long frame is not made up for.
            const capMs = 1000 / frameRateCap;
            renderDueTime = Math.max(renderDueTime, time - capMs) + capMs;
          }
          draw(alpha, Number.isFinite(lastRenderTime)
            ? Math.min(0.1, Math.max(0, (time - lastRenderTime) / 1000)) : 0, time);
          renderedFrames += 1;
          lastRenderTime = time;
          events.onFrame?.({
            completedAtMs: deps.now(),
            elapsedS,
            droppedTimeS,
            clampedTimeS: Math.max(0, elapsedS - 0.1),
            drawingWidthPx: drawingSize?.width ?? canvas.width,
            drawingHeightPx: drawingSize?.height ?? canvas.height,
          });
        }
        if (time - lastTelemetry >= 50) {
          lastTelemetry = time;
          events.onTelemetry(current.telemetry);
        }
        frameId = deps.requestFrame(tick);
      } catch (error) { fault('runtime-error', error); }
    }
    function onBlur() { pause('focus'); }
    function onVisibility() { if (document.hidden) pause('focus'); }
    function editable(target: EventTarget | null) {
      return target instanceof Element &&
        target.closest('input,select,textarea,[contenteditable="true"]') !== null;
    }
    function onKey(event: KeyboardEvent) {
      if (event.code === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !editable(event.target)) {
        event.preventDefault();
        pause('user');
      }
    }
    function onFocus(event: FocusEvent) {
      if (editable(event.target)) pause('focus');
    }
    function onCanvasBlur() {
      if (prototype.source === 'keyboard') pause('focus');
    }
    function onPointerLockChange() {
      if (document.pointerLockElement === canvas) {
        settlePointerLockWaiters(true);
      } else if (running) pause('focus');
    }
    function onPointerLockError() { settlePointerLockWaiters(false); }
    function onMouseMove(event: MouseEvent) {
      if (!running || document.pointerLockElement !== canvas) return;
      // Non-finite movement is rejected by the look controller inside the fixed step.
      mouseDx += event.movementX;
      mouseDy += event.movementY;
    }
    function onLost(event: Event) {
      event.preventDefault();
      lost = true;
      fault('context-lost');
    }
    audio = createAudio((error) => fault('runtime-error', error), createDrivingSounds);
    audio.setVolume(currentSettings.volume);
    audio.setMuted(currentSettings.muted);
    audio.setDrivingVolume(currentSettings.drivingVolume ?? DEFAULT_DRIVING_VOLUME);
    cleanups.push(() => audio?.dispose());
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    document.addEventListener('pointerlockerror', onPointerLockError);
    document.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('blur', onCanvasBlur);
    canvas.addEventListener('webglcontextlost', onLost);
    container.addEventListener('keydown', onKey);
    container.addEventListener('focusin', onFocus);
    cleanups.push(() => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      document.removeEventListener('pointerlockerror', onPointerLockError);
      document.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('blur', onCanvasBlur);
      canvas.removeEventListener('webglcontextlost', onLost);
      container.removeEventListener('keydown', onKey);
      container.removeEventListener('focusin', onFocus);
    });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize);
    cleanups.push(() => observer?.disconnect());
    observer?.observe(container);
    cleanups.push(rig.onContact((colliderId) => {
      if (!running || disposed || faulted) return;
      // `current` is still the pre-contact step: its speed is the closing speed.
      queueImpact(drivingEventState, current.telemetry.totalSpeedMps, simulationTime,
        drivingEvents);
      if (mode.kind === 'lesson') {
        if (pendingContactId === null) pendingContactId = colliderId;
        return;
      }
      stopOnContact(colliderId !== null && boundaryIds.has(colliderId) ? 'map-end' : undefined);
    }));
    resize();
    sceneContent.apply({ previous, current, alpha: 0 });
    views.setLookPose(look.pose());
    // The camera pictures, as cards and on the screen in the car, have scenes and targets of their own to prepare (#171).
    views.renderEverything({ previous, current, alpha: 0 }, lastTime);
    views.render({ previous, current, alpha: 0 }, lastTime);
    return {
      unlockAudio() {
        if (disposed || faulted || !audio) return;
        try {
          void audio.unlock().then((result) => {
            if (!disposed && !faulted && result === 'unavailable') {
              events.onNotice('audioUnavailable');
            }
          }, (error: unknown) => fault('runtime-error', error));
        } catch (error) { fault('runtime-error', error); }
      },
      resume() {
        if (running || disposed || faulted || contactStopped || document.hidden) return false;
        if (document.pointerLockElement !== canvas) {
          events.onNotice('pointerLockDenied');
          return false;
        }
        const issue = input.checkNeutral();
        if (issue) {
          events.onNotice(issue);
          releasePointerLock();
          return false;
        }
        input.clear();
        pending = deferred;
        deferred = [];
        mouseDx = 0;
        mouseDy = 0;
        // The clock restarts at alpha 0, so continue from the stepped pose the paused view shows.
        lookPrevious = lookCurrent;
        clock.reset();
        lastTime = deps.now();
        mirrorDtS = 0;
        lastRenderTime = Number.NEGATIVE_INFINITY;
        renderDueTime = Number.NEGATIVE_INFINITY;
        running = true;
        frameId = deps.requestFrame(tick);
        return true;
      },
      putBack() {
        if (running || disposed || faulted || !contactStopped || !passedPlaces) return false;
        try {
          standBack();
          // Nobody drove it here: no step leads from the contact to this place, and none is heard or felt.
          current = rig.snapshot(simulationTime);
          previous = current;
          learner = learnerOf(current.telemetry);
          updateWeatherState(current.telemetry);
          currentPoses = actorPoses(actorState);
          previousPoses = currentPoses;
          const nextActive = activeActorCount(actorState);
          if (nextActive !== activeActors) {
            activeActors = nextActive;
            events.onActors?.(activeActors);
          }
          look.reset();
          lookPrevious = look.pose();
          lookCurrent = lookPrevious;
          bayPractice?.startOver();
          contactStopped = false;
          views.invalidatePictures();
          draw(0, 0, lastTime);
          return true;
        } catch (error) {
          fault('runtime-error', error);
          return false;
        }
      },
      pause: () => pause('user'),
      enqueue: (action) => {
        if (disposed || faulted) return;
        if (running) input.enqueue(action);
        else if (action.type === 'toggle-headlights' || action.type === 'toggle-wipers') {
          deferred.push(action);
        }
      },
      selectSource(value, index) {
        if (running) throw new Error('Input source can only change while paused');
        // Stop first: once the source changes, the old pad is no longer the active one.
        rumble.stop();
        input.selectSource(value, index);
        prototype = { ...prototype, source: value };
        pending = [];
      },
      setCalibration(value) {
        rumble.stop();
        input.setCalibration(value);
      },
      requestPointerLock() {
        if (disposed || faulted) return Promise.resolve(false);
        if (document.pointerLockElement === canvas) return Promise.resolve(true);
        return new Promise<boolean>((resolve) => {
          let settled = false;
          const settle = (acquired: boolean) => {
            if (settled) return;
            settled = true;
            pointerLockWaiters.delete(settle);
            resolve(acquired);
          };
          pointerLockWaiters.add(settle);
          function fail(error: unknown) {
            settle(false);
            if (!expectedPointerLockDenial(error)) fault('runtime-error', error);
          }
          try {
            const request = deps.requestPointerLock(canvas);
            if (request === false) settle(false);
            else if (request && typeof request.then === 'function') {
              void request.then(() => {
                if (document.pointerLockElement !== canvas) return;
                if (disposed || faulted) {
                  releasePointerLock();
                  settle(false);
                } else settle(true);
              }, fail);
            }
          } catch (error) { fail(error); }
        });
      },
      updateSettings(value) {
        if (disposed || faulted) return;
        try {
          currentSettings = value;
          applySettings(value);
          audio?.setVolume(value.volume);
          audio?.setMuted(value.muted);
          audio?.setDrivingVolume(value.drivingVolume ?? DEFAULT_DRIVING_VOLUME);
          rumble.setSettings(rumbleSettingsOf(value));
          resize();
          redrawPaused();
        } catch (error) { fault('runtime-error', error); }
      },
      recenterView() {
        if (disposed || faulted) return;
        if (running) {
          recenterPending = true;
          return;
        }
        try {
          // No step follows to ease the head back in, and it has to be straight when the drive goes on too.
          look.reset();
          lookPrevious = look.pose();
          lookCurrent = lookPrevious;
          views.invalidateMirrors();
          redrawPaused();
        } catch (error) { fault('runtime-error', error); }
      },
      viewCentred() {
        const { yawRad, pitchRad } = look.pose();
        return Math.abs(yawRad) < CENTRED_RAD && Math.abs(pitchRad) < CENTRED_RAD;
      },
      setSeatOffset(seat) {
        if (disposed || faulted) return;
        try {
          if (!Number.isFinite(seat.foreAftM) || !Number.isFinite(seat.heightM)) {
            throw new RangeError('Seat offset must be finite');
          }
          const clamped: SeatOffset = {
            foreAftM: Math.max(seatRange.foreAft[0], Math.min(seatRange.foreAft[1], seat.foreAftM)),
            heightM: Math.max(seatRange.height[0], Math.min(seatRange.height[1], seat.heightM)),
          };
          seatOffset = clamped;
          views.setSeatOffset(clamped);
          sceneContent.setSeatOffset(clamped);
          if (!running) views.invalidateMirrors();
          redrawPaused();
        } catch (error) { fault('runtime-error', error); }
      },
      // Read from the latest stepped snapshot so it is never a frame behind the hold state.
      seatAdjustAllowed: () => carHeld(),
      setMirrorOffsets(offsets) {
        if (disposed || faulted) return;
        try {
          mirrorOffsets = clampMirrorOffsets(offsets);
          views.setMirrorOffsets(mirrorOffsets);
        } catch (error) { fault('runtime-error', error); }
      },
      resetMirrors() {
        if (disposed || faulted) return;
        try {
          mirrorOffsets = ZERO_MIRROR_OFFSETS;
          views.setMirrorOffsets(mirrorOffsets);
          events.onMirrorOffsets?.(prototype.vehicleId, mirrorOffsets);
          views.invalidateMirrors();
          redrawPaused();
        } catch (error) { fault('runtime-error', error); }
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw new PreviewStartError(error instanceof SimulationStateError
      ? 'simulation-failed' : 'renderer-failed', { cause: error });
  }
}
