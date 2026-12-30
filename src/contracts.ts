// Type-only: shifter.ts imports Gear from here, so a value import would be a runtime cycle.
import type { ShiftMove, ShifterState } from './vehicle/shifter';
import type { vi } from './messages';
import type { Conditions, TimeOfDay, Weather } from './world/weather/conditions';
import type { WorldElements } from './world/world-elements';

export type { ShiftMove, ShifterState };

export type VehicleId = 'sedan' | 'cuv';
export type EnvironmentId = 'roadside' | 'garage' | 'alley' | 'two-way' | 'park' | 'carpark';
export type StageId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type Gear = 'P' | 'R' | 'N' | 'D';
export type CameraMode = 'driver' | 'chase';
export type InputSource = 'keyboard' | 'gamepad';
export type Indicator = 'off' | 'left' | 'right';
export type SensorBand = 'clear' | 'green' | 'yellow' | 'red' | 'stop';
export type MessageKey = keyof typeof vi;
export type Vec3Data = readonly [number, number, number];
export type QuatData = readonly [number, number, number, number];
export type WheelValues = readonly [number, number, number, number];

export interface BodyPose {
  readonly positionM: Vec3Data;
  readonly rotation: QuatData;
}

export interface SpawnPose {
  readonly positionM: Vec3Data;
  readonly yawRad: number;
}

export interface InputFrame {
  readonly source: InputSource;
  readonly steering: number;
  readonly throttle: number;
  readonly brake: number;
}

/** The views a gamepad or wheel can switch while driving (#141). */
export type ViewSwitch = 'camera' | 'overhead' | 'reversing-camera' | 'trajectory' | 'sensors';

export type InputAction =
  /** Travel the gate to this gear, one move per SHIFT_STEP_S. */
  | { readonly type: 'request-gear'; readonly gear: Gear }
  /** One manual gate move of the stick; cancels any pending travel. */
  | { readonly type: 'shift'; readonly move: ShiftMove }
  | { readonly type: 'toggle-parking-brake' }
  | { readonly type: 'set-indicator'; readonly indicator: Indicator }
  | { readonly type: 'toggle-headlights' }
  | { readonly type: 'toggle-wipers' }
  | { readonly type: 'toggle-seatbelt' }
  | { readonly type: 'toggle-hazard' }
  | { readonly type: 'toggle-ignition' }
  | { readonly type: 'set-camera'; readonly mode: CameraMode }
  | { readonly type: 'toggle-360' }
  /** A view switch from a gamepad or wheel; the app runs it, not the car. */
  | { readonly type: 'toggle-view'; readonly view: ViewSwitch }
  | { readonly type: 'recenter-view' }
  | { readonly type: 'acknowledge-step' }
  | { readonly type: 'help' }
  | { readonly type: 'pause' };

export interface VehicleProfile {
  readonly id: VehicleId;
  readonly massKg: number;
  readonly bodySizeM: Vec3Data;
  readonly mirrorWidthM: number;
  readonly mirrorHeightM: number;
  readonly wheelbaseM: number;
  readonly trackM: number;
  readonly frontOverhangM: number;
  readonly rearOverhangM: number;
  readonly frontWeightFraction: number;
  readonly groundClearanceM: number;
  readonly centerOfMassHeightM: number;
  readonly tireRadiusM: number;
  readonly driverEyeLocalM: Vec3Data;
  readonly steeringWheelLockRad: number;
  readonly steeringRatio: number;
  readonly suspensionRestLengthM: number;
  readonly suspensionTravelM: number;
  readonly suspensionStiffness: WheelValues;
  readonly dampingCompression: number;
  readonly dampingRelaxation: number;
  readonly maxSuspensionForceN: number;
  readonly frictionSlip: number;
  readonly rollInfluence: number;
  readonly chassisFriction: number;
  readonly rollingResistance: number;
  readonly linearDamping: number;
  readonly angularDamping: number;
  readonly maxDriveForceN: number;
  readonly creepForwardMps: number;
  readonly creepReverseMps: number;
}

export interface VehicleTelemetry {
  readonly simulationTimeS: number;
  readonly vehicleId: VehicleId;
  readonly pose: BodyPose;
  readonly headingRad: number;
  readonly signedSpeedMps: number;
  readonly totalSpeedMps: number;
  readonly angularSpeedRadps: number;
  readonly steeringWheelRad: number;
  readonly frontWheelAnglesRad: readonly [number, number];
  readonly gear: Gear;
  /** Stick position in the gate; the rig always sets it. */
  readonly shifter?: ShifterState;
  readonly parkingBrake: boolean;
  readonly indicator: Indicator;
  readonly headlights: boolean;
  readonly wipers: boolean;
  /** Engine running: off means no drive force and a dark cluster. */
  readonly ignition: boolean;
  /** True when the driver has buckled up. */
  readonly seatbelt: boolean;
  readonly hazard: boolean;
  readonly brake: number;
  /** Driver's accelerator pedal position (0-1), for cockpit display only. */
  readonly throttle?: number;
}

export type SensorId =
  | 'front-left-outer' | 'front-left' | 'front-center'
  | 'front-right' | 'front-right-outer'
  | 'rear-left-outer' | 'rear-left' | 'rear-center'
  | 'rear-right' | 'rear-right-outer';

export interface SensorReading {
  readonly id: SensorId;
  readonly distanceM: number | null;
  readonly obstacleId: string | null;
  readonly band: SensorBand;
}

export interface SensorSnapshot {
  readonly sampledAtS: number;
  readonly readings: readonly SensorReading[];
}

export interface OrientedRegion {
  readonly centerM: Vec3Data;
  readonly halfWidthM: number;
  readonly halfLengthM: number;
  readonly headingRad: number;
}

export type Checkpoint =
  | { readonly kind: 'region'; readonly regionId: string }
  | { readonly kind: 'heading'; readonly targetRad: number;
      readonly toleranceRad: number }
  | { readonly kind: 'stopped'; readonly dwellS: number }
  | { readonly kind: 'gear'; readonly gear: Gear }
  | { readonly kind: 'parking-brake'; readonly applied: boolean }
  | { readonly kind: 'indicator'; readonly value: Indicator }
  | { readonly kind: 'seatbelt'; readonly buckled: boolean }
  | { readonly kind: 'hazard'; readonly on: boolean }
  | { readonly kind: 'ignition'; readonly on: boolean }
  | { readonly kind: 'acknowledgement' };

export interface LessonStep {
  readonly id: string;
  /** Short title for the lesson checklist row. */
  readonly titleKey: MessageKey;
  readonly instructionKey: MessageKey;
  readonly highlightId: string | null;
  readonly required: readonly Checkpoint[];
  readonly alternativeRegionId: string | null;
}

export interface ParkingTarget {
  readonly region: OrientedRegion;
  readonly insetM: number;
  readonly headingToleranceRad: number;
  readonly stationaryDwellS: number;
  readonly curbId: string | null;
  readonly curbGapRangeM: readonly [number, number] | null;
}

export interface ScenarioCollider {
  readonly id: string;
  readonly kind: 'obstacle' | 'curb' | 'wheel-stop';
  readonly centerM: Vec3Data;
  readonly halfExtentsM: Vec3Data;
  readonly yawRad: number;
}

export type ActorKind = 'pedestrian' | 'car';
export type GroundPoint = readonly [x: number, z: number];
export type ActorTrigger = 'moving-off' | 'reverse-selected' | 'indicator-left'
  | 'indicator-right' | 'first-stop';
export type CheckMoment = 'moving-off' | 'reverse' | 'signal-left' | 'signal-right';
export type ActorDetour =
  /**
   * Held again on its way back, the actor leaves where it stands. With `heldAgain: 'turn-round'` (walkers
   * only) it leaves only at an end of its route: each time it is held it turns round, back the way it came
   * or on along its route, and a step aside near its route's end still leads to that end.
   */
  | { readonly kind: 'turn-back'; readonly heldAgain?: 'turn-round' }
  | { readonly kind: 'offset'; readonly lateralM: number }
  /**
   * Wait for as long as it takes (in a lesson, up to its lifetime): never turn round or step aside, nor,
   * without `headOn`, go back. With `headOn: 'reverse'` a car held nose to nose by the learner (facing
   * up its route where the learner stands, round a corner too) backs out along its route, tail first, to
   * the route's start. It does not begin while another car stands on that way back, so
   * cars queueing behind it all wait; other cars then keep off the way back until it has gone.
   * Its route may be shared only with other 'wait' cars.
   */
  | { readonly kind: 'wait'; readonly headOn?: 'reverse' }
  /**
   * Move to the other lane and back round a stopped learner, only within this stretch of the route.
   * `betweenM` must cover a straight stretch: the pass is measured along the car's heading.
   */
  | { readonly kind: 'pass'; readonly lateralM: number; readonly betweenM: readonly [fromM: number, toM: number] };

/**
 * How an ambient walker yields on one path segment. `roomM`: the furthest the walker may move off
 * the segment's line to its left and right (left of travel) and stay clear of every solid; a
 * walk-round round a stopped learner never goes further, and turns back when neither side has
 * room. Absent: the step-aside side has `lateralM`, other sides are unbounded.
 */
export type PedestrianYield =
  | {
    readonly kind: 'along'; readonly side: 'left' | 'right'; readonly lateralM: number;
    readonly roomM?: readonly [left: number, right: number];
  }
  | { readonly kind: 'crossing'; readonly roomM?: readonly [left: number, right: number] };

/** Flat or evenly sloping rectangle of floor, x and z ascending: y[0] at z[0], y[1] at z[1]. */
export interface FloorPatch {
  readonly x: readonly [number, number];
  readonly z: readonly [number, number];
  readonly y: readonly [number, number];
}

/** First patch containing the point wins; outside every patch the floor is 0. One floor per place. */
export type FloorProfile = readonly FloorPatch[];

export interface ActorDefinition {
  readonly id: string;
  readonly kind: ActorKind;
  /** x = half width, y = half height, z = half length (along travel). */
  readonly halfExtentsM: Vec3Data;
  /** At least two points. */
  readonly path: readonly GroundPoint[];
  readonly cruiseMps: number;
  readonly detour: ActorDetour;
  /** Floor height the actor walks or drives on; absent = ground level (0). */
  readonly floorY?: number;
  /** The sloping floor the actor follows, instead of `floorY` (never both). */
  readonly floor?: FloorProfile;
  /**
   * Cars only: floor height at each path point, even between them, instead of `floorY` and `floor` (never
   * with either). Same length as `path`. For paths that pass above themselves or each other: such a car
   * meets other actors and the learner only where their heights differ by less than half a storey.
   * Heights are finite, and one at each place. A 'pass' car on its way back in takes a moving learner's
   * height as constant: keep passes off slopes.
   */
  readonly pathY?: readonly number[];
  /**
   * Cars in free drive only, with the detour 'wait' and no `headOn`: the path is closed (last point =
   * first). The car is there from the start, whatever its entry's `startS` and `periodS`, and drives
   * round without end. Its give-way stretches hold on every lap; one over the seam ends past the
   * path's length.
   */
  readonly circuit?: true;
  /** Cars only: the vehicle model this NPC is drawn and boxed as. */
  readonly model?: VehicleId;
  /**
   * Cars only: a narrow stretch of this actor's own path, as distances [fromM, toM] along it.
   * Before it has reached fromM the actor stops short of the stretch while another car is in it
   * or will be by the time this actor crosses; once inside it never stops for this rule. A car that
   * would first come up to this one where it waits does not count: it queues behind.
   * Of two cars sharing a pinch, one gives way in full; the other carries `giveWayCurrentOnly`.
   */
  readonly giveWayM?: readonly [fromM: number, toM: number];
  /**
   * Cars with `giveWayM` only: stop short of the stretch only while another car's current box is
   * in it (never for a car about to enter). The other car of the pinch, which gives way in full,
   * never waits once inside, so the two cannot wait for each other.
   */
  readonly giveWayCurrentOnly?: boolean;
  /**
   * Cars only: further stretches, each as `giveWayM` and `giveWayCurrentOnly`. For a car that passes
   * a junction more than once, letting others out on one lap and giving way there on the next.
   * With `learnerOnly` the stretch is kept clear for the learner alone, by the rule of
   * `giveWayToLearner` but whether or not the car carries it; other cars are ignored there.
   * Cars that give way do not count one waiting there as on its way.
   */
  readonly furtherGiveWays?: readonly {
    readonly stretchM: readonly [fromM: number, toM: number]; readonly currentOnly: boolean;
    readonly learnerOnly?: true;
  }[];
  /**
   * Cars that give way in full (`giveWayM`, `furtherGiveWays` that are not `currentOnly`): at those
   * stretches the car, still short of its line, also waits for the learner: one standing in the
   * stretch, or one that at its present speed would be in it before the car has cleared it. The
   * learner is taken to drive on along the route of a scheduled car when it is on one and going the
   * same way, else straight on. One coming up behind the car does not count, nor does one standing
   * short of the stretch. Once past its line the car only brakes for a learner in its path.
   * Absent: cars wait for each other alone.
   */
  readonly giveWayToLearner?: boolean;
  /**
   * With `giveWayToLearner`: one more route on which the learner may drive on, though no car does. A
   * learner on a scheduled car's route as well may take either: the car waits if one of them comes in.
   */
  readonly learnerRoute?: { readonly path: readonly GroundPoint[]; readonly pathY?: readonly number[] };
  /**
   * Cars that give way in full: another car with the detour 'wait' that would first come up behind the
   * learner, who stands, counts no further than there: it queues for as long as the learner stays.
   * Absent: it counts as if it drove on through the learner.
   */
  readonly giveWayPastLearner?: true;
  /** Ambient pedestrians: how each path segment yields, one entry per segment. */
  readonly yields?: readonly PedestrianYield[];
}

export interface LessonActorEntry {
  readonly actor: ActorDefinition;
  readonly trigger: ActorTrigger;
  readonly delayS: number;
  readonly checkMoment: CheckMoment;
  readonly side: 'left' | 'right' | 'rear';
}

export interface AmbientActorEntry {
  readonly actor: ActorDefinition;
  readonly startS: number;
  readonly periodS: number;
  /**
   * A due start waits while any of the learner's footprint is in this area: where a learner who has
   * found the road clear would be hit by an actor appearing now. Absent: no such wait. For an actor with
   * `pathY` the area lies on the deck at its centre's height.
   */
  readonly startClearOf?: OrientedRegion;
}

export type ActorSchedule =
  | { readonly kind: 'lesson'; readonly entries: readonly LessonActorEntry[] }
  | { readonly kind: 'ambient'; readonly entries: readonly AmbientActorEntry[] };

export type ActorRules = 'coach' | 'realistic';
export type Strictness = 'easy' | 'medium' | 'hard';

export interface ScenarioDefinition {
  readonly stageId: StageId;
  readonly environmentId: EnvironmentId;
  readonly titleKey: MessageKey;
  readonly spawnByVehicle: Readonly<Record<VehicleId, SpawnPose>>;
  readonly drivingBounds: OrientedRegion;
  readonly regions: Readonly<Record<string, OrientedRegion>>;
  readonly target: ParkingTarget;
  readonly steps: readonly LessonStep[];
  readonly guidance: 'full' | 'reduced' | 'on-request';
  readonly conditions: Conditions;
  readonly strictness: Strictness;
  readonly obstacles: readonly ScenarioCollider[];
  readonly actors: readonly LessonActorEntry[];
}

export type FailureReason = 'collision' | 'curb-contact' | 'out-of-bounds'
  | 'tipped' | 'speed-envelope' | 'wheel-stop-mounted' | 'missed-observation';

export type ObservationTarget = 'mirror-rear' | 'mirror-left' | 'mirror-right'
  | 'shoulder-left' | 'shoulder-right' | 'rear-window';

export interface ObservationRecord {
  readonly moment: CheckMoment;
  readonly atS: number;
  readonly side: 'left' | 'right' | null; // null iff moment === 'reverse'
  readonly performed: readonly ObservationTarget[];
  readonly missed: readonly ObservationTarget[];
}

/** What is measured while a learner parks. */
export interface DriveFacts {
  readonly vehicleId: VehicleId;
  readonly elapsedSimulationS: number;
  readonly closestSampledClearanceM: number | null;
  readonly peakSpeedMps: number;
  readonly directionChanges: number;
  readonly curbTouches: number;
  readonly nearMisses: readonly { readonly actorId: string; readonly atS: number }[];
  readonly usedAids: readonly ('chase' | '360' | 'reversing-camera' | 'trajectory' | 'help')[];
}

/**
 * Where the car went in an attempt, seen from above (#205). `src/lessons/attempt-path.ts` writes and reads it.
 * Flat lists of small whole numbers, because it is saved with every attempt.
 */
export interface AttemptPath {
  /** The bay of the lesson then: x and z of its middle, half width and half length in cm, heading in 0.1 degrees. */
  readonly bay: readonly number[];
  /**
   * Four numbers for each moment kept: time in 0.1 s, x and z of the car in cm, heading in 0.1 degrees. The first
   * moment as it is, every other as the difference from the one before.
   */
  readonly moments: readonly number[];
  /** Time in 0.1 s, x and z in cm: where the attempt failed, or else what the sensors came closest to. */
  readonly place: readonly number[] | null;
}

export interface AttemptSummary extends DriveFacts {
  readonly stageId: StageId;
  readonly outcome: 'success' | 'fail';
  readonly failureReason: FailureReason | null;
  readonly obstacleId: string | null;
  readonly observations: readonly ObservationRecord[];
  readonly acknowledgedStepIds: readonly string[];
  /** Attempts saved before #205 have none. */
  readonly path?: AttemptPath;
}

export interface CompletedAttemptRecord {
  readonly id: string;
  readonly completedAt: string;
  readonly summary: AttemptSummary;
}

export interface LessonRuntime {
  readonly stageId: StageId;
  readonly stepIndex: number;
  readonly stepDwellS: number;
  readonly parkingDwellS: number;
  readonly acknowledgedStepIds: readonly string[];
}

/** Version 2: lesson ids follow STAGE_IDS; completions may have gaps. */
export interface ProgressSave {
  readonly version: 2;
  readonly completedStages: readonly StageId[];
  readonly lastVehicle: VehicleId;
  /** Added after v1 shipped; older saves lack it and read as 'garage'. */
  readonly lastFreeDriveMap: EnvironmentId;
  /** Added with weather; older saves lack them and read as noon / clear. */
  readonly lastTimeOfDay: TimeOfDay;
  readonly lastWeather: Weather;
  /** Added with world elements; older saves lack it and read as all on. */
  readonly lastWorldElements: WorldElements;
}

export interface PedalBinding {
  readonly kind: 'axis' | 'button';
  readonly index: number;
  readonly released: number;
  readonly pressed: number;
}

export interface ControllerCalibration {
  readonly version: 3;
  readonly deviceId: string;
  readonly steeringAxis: number;
  readonly steeringLeft: number;
  readonly steeringCenter: number;
  readonly steeringRight: number;
  readonly throttle: PedalBinding;
  readonly brake: PedalBinding;
  readonly reverseButton?: number;
  readonly driveButton?: number;
  readonly indicatorLeftButton?: number;
  readonly indicatorRightButton?: number;
  readonly pauseButton?: number;
  readonly mirrorButton?: number;
  readonly lookLeftButton?: number;
  readonly lookRightButton?: number;
  readonly lookBackButton?: number;
  readonly recenterButton?: number;
  readonly headlightsButton?: number;
  readonly wipersButton?: number;
  readonly seatbeltButton?: number;
  readonly hazardButton?: number;
  readonly ignitionButton?: number;
  readonly acknowledgeButton?: number;
  readonly cameraViewButton?: number;
  readonly camera360Button?: number;
  readonly trajectoryButton?: number;
  readonly sensorsButton?: number;
  readonly reversingCameraButton?: number;
  readonly lookStick?: { readonly xAxis: number; readonly yAxis: number };
}

export type AppState =
  | { readonly kind: 'menu' }
  | { readonly kind: 'loading'; readonly stageId: StageId;
      readonly mode: 'lesson' | 'sandbox' }
  | { readonly kind: 'briefing'; readonly stageId: StageId }
  | { readonly kind: 'playing'; readonly lesson: LessonRuntime }
  | { readonly kind: 'paused'; readonly lesson: LessonRuntime;
      readonly reason: 'user' | 'focus' | 'controller' | 'input-source' }
  | { readonly kind: 'success'; readonly summary: AttemptSummary;
      readonly historyStatus: 'saving' | 'persistent' | 'session-only' | 'reset-required' }
  | { readonly kind: 'fail'; readonly summary: AttemptSummary;
      readonly historyStatus: 'saving' | 'persistent' | 'session-only' | 'reset-required' }
  | { readonly kind: 'history-loading' }
  | { readonly kind: 'history-list';
      readonly records: readonly CompletedAttemptRecord[];
      readonly status: 'persistent' | 'session-only' | 'reset-required';
      readonly resetRequested: boolean }
  | { readonly kind: 'history-detail';
      readonly record: CompletedAttemptRecord;
      readonly status: 'persistent' | 'session-only' | 'reset-required';
      readonly resetRequested: boolean }
  | { readonly kind: 'error'; readonly messageKey: MessageKey;
      readonly retryable: boolean };
