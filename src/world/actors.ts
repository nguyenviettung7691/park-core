import type {
  ActorDefinition,
  ActorDetour,
  ActorKind,
  ActorRules,
  ActorSchedule,
  ActorTrigger,
  Gear,
  GroundPoint,
  Indicator,
  PedestrianYield,
  ScenarioDefinition,
  Vec3Data,
} from '../contracts';
import { STRICTNESS } from '../lessons/strictness';
import { profiles } from '../vehicle/profiles';
import { floorHeightAt, floorPoseAt } from './floor-profile';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { COMFORT_DECEL_MPS2, cornerSpeedLimit, pathBends } from './npc-speed';
import { sameFloor, toBoxWorld } from './oriented-box';
import {
  convexHull, gapDecision, GAP_LOOKAHEAD_M, YIELD_CLOSE_M, YIELD_GAP_S, type GapDecision, type Point,
} from './pedestrian-gap';
import {
  jointReaches, jointReachM, laneChangeJointM, shortestLaneChangeM, WALKER_TURN_RAD_S,
} from './route-curve';

const MOVING_SPEED_MPS = 0.2;
const FIRST_STOP_DWELL_S = 0.5;
const TIME_EPSILON_S = 1e-9;
const SWEEP_STEP_M = 0.05;
/** Just past a path's vertex. */
const PAST_VERTEX_M = 1e-6;
/** An actor is never further than this off the straight line between two places in one bend of its path. */
const BEND_OFF_LINE_M = 0.2;
const STOPPED_SPEED_MPS = 0.05;
const OTHER_HORIZON_S = 1.5;
const OTHER_SAMPLE_M = 0.5;
/** How far past its projection another actor's path counts as \"its path\" for the keep-clearing rule. */
const OTHER_PATH_MARGIN_M = 3;
const DETOUR_MIN_TRANSITION_M = 2;
/** Side-steps never yaw the actor more than this. */
const DETOUR_MAX_YAW_RAD = Math.PI / 9;
/** Ambient walkers: a committed walker clears the learner's lane at this multiple of cruise. */
const COMMITTED_PACE = 1.3;
/** A step-aside stays at the edge this far before rejoining the route. */
const STEP_ASIDE_HOLD_M = 4;
/** A crossing walker held too long walks round to its left (+), at least this far. */
const CROSSING_STEP_ASIDE_M = 1;
/** A walk-round clears the blocking learner's footprint by this much beyond the walker's box. */
const WALK_ROUND_MARGIN_M = 0.2;
/**
 * A walk-round steps out this steeply: the walker stands about 1.7 m short of the car it walks
 * round, so it must be fully out before its box reaches the car (and its gap stretch stays clear).
 */
const WALK_ROUND_OUT_YAW_RAD = 75 * Math.PI / 180;

export const PEDESTRIAN_STOP_DISTANCE_M = 0.5;
export const CAR_DECEL_MPS2 = 6;
export const LOOKAHEAD_MARGIN_M = { pedestrian: 0.5, car: 1.0 } as const;
export const COACH_GAP_M = 0.3;
export const BLOCKED_WAIT_S = 3;
/**
 * A walker that turns round when held (`heldAgain`) waits this long for another actor on its way back:
 * one face to face with it on its way out turns back first, and then both can go on.
 */
export const BLOCKED_ON_WAY_BACK_WAIT_S = 2 * BLOCKED_WAIT_S;
/**
 * A 'pass' car inside its stretch stops this much further back from the learner than other cars:
 * its 8 m lane change cannot clear a car 1 m ahead.
 */
export const PASS_STANDOFF_M = 7;
/** A passing car stays out until its tail is this far past the learner's far end. */
const PASS_CLEAR_M = 1;
/** Other actors must stay off the passing path until this long after the pass. */
const PASS_SPARE_S = 2;
/** A pass, or a way back in, that was not clear is looked at again after this long. */
const PASS_RETRY_S = 0.5;
/** A learner that keeps an actor held (corridor never clear) forces a detour after this long. */
export const HELD_BY_LEARNER_MAX_S = 10;
/** Free drive: an ambient start waits while the learner overlaps this much of the start of its path. */
export const START_CLEAR_M = 3;
/** Free-drive cap: an ambient start waits while this many ambient actors are visible. */
export const MAX_AMBIENT_ACTIVE = 5;
/** Corridor must stay clear this long before a new encounter can record another near miss. */
export const NEAR_MISS_REARM_S = 1;
export const LESSON_LIFETIME_S = 15;
export const ACCEL_MPS2 = { pedestrian: 1, car: 2 } as const;
export { COMFORT_DECEL_MPS2, CORNER_LATERAL_MPS2, CORNER_MIN_MPS } from './npc-speed';
/** Front-wheel steer limit drawn on NPC cars. */
export const STEER_MAX_RAD = 35 * Math.PI / 180;
/** Steer is read from the yaw change over a window this long, centred on the car. */
export const STEER_WINDOW_M = 2;
/** A car indicates when the path turns more than INDICATE_YAW_RAD within this distance ahead. */
export const INDICATE_AHEAD_M = 12;
export const INDICATE_YAW_RAD = 15 * Math.PI / 180;

/** Half a storey: with path heights (`pathY`) on either side, only floors nearer than this meet. */
export const HALF_STOREY_M = 1.4;

/** Ambient-car speed factor at a position (weather and cover); lessons never use it. */
export type SpeedScaleAt = (x: number, z: number, floorY: number) => number;
const FULL_SPEED: SpeedScaleAt = () => 1;

export interface LearnerState {
  readonly footprint: readonly Vec3Data[];
  readonly headingRad: number;
  readonly signedSpeedMps: number;
  readonly gear: Gear;
  readonly parkingBrake: boolean;
  readonly indicator: Indicator;
}

export interface ActorPose {
  readonly id: string;
  readonly kind: ActorKind;
  readonly visible: boolean;
  readonly positionM: Vec3Data;
  readonly yawRad: number;
  /** Positive raises the front; 0 on a flat floor and for pedestrians. */
  readonly pitchRad: number;
  readonly braking: boolean;
  readonly strideM: number;
  /** Front-wheel steer, + = left; 0 for pedestrians. */
  readonly steerRad: number;
  /** Always 'off' for pedestrians. */
  readonly indicator: Indicator;
  /** Backing out tail first: `yawRad` stays the route's and `strideM` runs backwards. */
  readonly reversing: boolean;
  /** Its path has its own heights (`pathY`): decks lie above each other, so height counts for its sound. */
  readonly ownHeights?: true;
}

export interface ActorBox {
  readonly id: string;
  /** Centre of the box as drawn: a tilted car leans about the floor point under it. */
  readonly centerM: Vec3Data;
  readonly halfExtentsM: Vec3Data;
  readonly yawRad: number;
  /** Left out while the actor stands level. */
  readonly pitchRad?: number;
}

interface ActorCursor {
  readonly distanceM: number;
  readonly speedMps: number;
  /** Simulation time the actor appeared, or null while it is waiting. */
  readonly activeSinceS: number | null;
  readonly finished: boolean;
  /** Ambient repeat index of the current appearance; -1 before the first. */
  readonly cycle: number;
  /** Lesson entries only: simulation time the trigger fired. */
  readonly triggeredAtS: number | null;
  /** True while the actor is braking for the learner. */
  readonly braking: boolean;
  /** True from the first braking of an encounter until the corridor has been clear for NEAR_MISS_REARM_S. */
  readonly encounterLatched: boolean;
  /** Continuous time the corridor has been clear while latched. */
  readonly clearS: number;
  /**
   * Time held (stopped by the learner or another actor); paused while the learner stays in the
   * corridor. A yield-or-go walker's 'yield' waits count apart, in yieldS.
   */
  readonly blockedS: number;
  /** Ambient walkers: time stopped yielding to a moving learner; kept and reset as blockedS. */
  readonly yieldS: number;
  /** Time stopped since a give-way hold began (kept apart from blockedS); reset once moving. */
  readonly giveWayS: number;
  /** Cars with a `learnerOnly` stretch: stopped short of it for the learner. */
  readonly waitsForLearner: boolean;
  /**
   * 'pass' cars: time held by a stopped learner; set back by PASS_RETRY_S when a pass is not clear.
   * Cars that reverse when head-on: time held nose to nose by a stopped learner; set back alike
   * when the way back is not free.
   */
  readonly passHeldS: number;
  /** Cars that reverse when head-on: time held nose to nose, moving learner or not (as blockedS). */
  readonly headOnS: number;
  /**
   * 'pass' cars staying out in the other lane because the way back in is not clear: time since it
   * was last looked at. Null otherwise.
   */
  readonly stayOutS: number | null;
  /** Path taken after being blocked; null while on the scheduled path. */
  readonly detour: PathGeometry | null;
  /** Distance walked so far less distanceM, so strides stay continuous from path to path. */
  readonly strideBaseM: number;
  /** True while braking for the learner (not for another actor); lets earlier actors yield to it. */
  readonly learnerHeld: boolean;
  /** Ambient walkers and 'pass' cars: `detour` is a step-aside path (stepAsidePath). */
  readonly stepAside: boolean;
  /** Ambient walkers: the edge wait timed out; walk on along the edge despite a 'yield'. */
  readonly walkOnAtEdge: boolean;
  /**
   * Walkers: how far the walker is turned from its path's direction (left is +), while it turns on the
   * spot or looks at a car from the edge of the way. Its box is turned with it.
   */
  readonly turnRad: number;
  /** The walker cannot turn any further without touching what stands beside it: it steps on as it faces. */
  readonly turnStuck: boolean;
  /** Walkers: waiting at the edge for a car, it turns to look at the way it stepped out of. */
  readonly facesWay: boolean;
}

/**
 * The way of an actor: straight pieces between the points, each joint rounded off over `reachM` either side
 * of it. Distances are along the straight pieces, the few centimetres a bend saves left out, so that a
 * place has the same distance whatever the bends.
 */
interface PathGeometry {
  readonly points: readonly GroundPoint[];
  readonly cumulativeM: readonly number[];
  readonly lengthM: number;
  /** How far before and past each point the bend there starts and ends (0: none). */
  readonly reachM: Float64Array;
  /**
   * Ways back only: the paths it goes back over, one after the other. The actor is where it was on them,
   * bends and all; `points` only outline it.
   */
  readonly legs?: readonly PathLeg[];
  /** Floor height at each point; on every path of an actor with `pathY`, and on no other. */
  readonly heightsM?: readonly number[];
  /**
   * Circuits only: three laps end to end, for the bends at the seam (see bendDistance). Distances on a
   * circuit's path wrap: any distance is a place on it.
   */
  readonly laps?: { readonly points: readonly GroundPoint[]; readonly cumulativeM: readonly number[] };
  /** A way back driven tail first: the actor on it faces against the path's direction. */
  readonly reversed?: true;
  /** Step-aside paths only. */
  readonly aside?: StepAside;
  /** Step-aside paths and the way back of a walker that turns round: where it left its path before this one. */
  readonly leftFrom?: PathPlace;
}

/** From startM on of a way back it is on `path`, at fromM and then on (sign 1) or back (sign -1) from there. */
interface PathLeg {
  readonly startM: number;
  readonly path: PathGeometry;
  readonly fromM: number;
  readonly sign: 1 | -1;
}

/** A place on a path. */
interface PathPlace {
  readonly path: PathGeometry;
  readonly distanceM: number;
}

interface StepAside {
  /**
   * Walkers: 'yield', stepped to the edge for a moving car; 'round', walking round a stopped one.
   * Cars: 'pass', driving round a stopped learner through the other lane.
   */
  readonly kind: 'yield' | 'round' | 'pass';
  /** The stretch [fromM, toM] walked fully offset, and where the path is back on the route. */
  readonly fromM: number;
  readonly toM: number;
  readonly backM: number;
  /** The authored step-aside offset (left of travel +) this walker keeps using. */
  readonly sideLateralM: number;
  /** The offset (left of travel +) actually taken. */
  readonly lateralM: number;
  /**
   * Up to here the path goes the route's way. Then, with too little route left to ease back in, it goes
   * across to the route's end: along a house front, to the door. An offset from that leg would lead into the
   * house. Null: there is no such leg.
   */
  readonly acrossFromM: number | null;
  /** Route distance where the step-aside began (null: not on the scheduled route). */
  readonly startRouteM: number | null;
  /** Passes only: the look-ahead while the way back in is undecided. */
  readonly stayOut?: StayOut;
  /** Past backM, route distance = distance + routeOffsetM (null: not on the scheduled route). */
  readonly routeOffsetM: number | null;
}

/** A pass that stays out in the other lane; the same path as the pass itself up to the pass's toM. */
interface StayOut {
  /** Runs on in the other lane beyond lastM by more than the car ever looks ahead. */
  readonly path: PathGeometry;
  /** The last point the car can go back in from and be in lane by the end of its stretch. */
  readonly lastM: number;
}

interface LearnerRoute {
  readonly definition: ActorDefinition;
  readonly path: PathGeometry;
}

export interface ActorWorldState {
  readonly schedule: ActorSchedule;
  readonly rules: ActorRules;
  readonly forceTriggersAtS: number | null;
  readonly speedScaleAt: SpeedScaleAt;
  readonly paths: readonly PathGeometry[];
  /** Each entry's `learnerRoute`, as a car's on it. */
  readonly learnerRoutes: readonly (LearnerRoute | undefined)[];
  /** apart[i * n + j]: the scheduled paths of entries i and j can never bring their boxes together. */
  readonly apart: readonly boolean[];
  /** Some actor has path heights: boxes are given heights to compare. */
  readonly stacked: boolean;
  readonly stepCount: number;
  readonly timeS: number;
  readonly cursors: readonly ActorCursor[];
  readonly previous: LearnerState | null;
  readonly hasMoved: boolean;
  readonly slowSteps: number;
}

export interface ActorStepResult {
  readonly state: ActorWorldState;
  readonly contactId: string | null;
  readonly nearMissIds: readonly string[];
}

export function rulesForScenario(scenario: ScenarioDefinition): ActorRules {
  return STRICTNESS[scenario.strictness].actorRules;
}

function definitionOf(schedule: ActorSchedule, index: number): ActorDefinition {
  return schedule.entries[index].actor;
}

/**
 * The path through the points. `reachOf`: how far either side of a point its bend may reach, by how much it
 * turns (route-curve.ts has the usual ones).
 */
function buildPath(points: readonly GroundPoint[], reachOf: (turnRad: number, index: number) => number,
  heightsM?: readonly number[], closed = false): PathGeometry {
  if (points.length < 2) throw new Error('Actor path needs at least two points');
  const cumulativeM = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulativeM.push(cumulativeM[i - 1] + Math.hypot(
      points[i][0] - points[i - 1][0],
      points[i][1] - points[i - 1][1],
    ));
  }
  const lengthM = cumulativeM[cumulativeM.length - 1];
  const reachM = jointReaches(points, cumulativeM, closed, reachOf);
  return heightsM === undefined ? { points, cumulativeM, lengthM, reachM }
    : { points, cumulativeM, lengthM, reachM, heightsM };
}

const usualReach = (kind: ActorKind) => (turnRad: number) => jointReachM(kind, turnRad);

/** An actor's scheduled path. Throws where `pathY` or `circuit` is combined with what it cannot work with. */
function buildRoute(definition: ActorDefinition, kind: ActorSchedule['kind']): PathGeometry {
  const { id, path: points, pathY, circuit, detour } = definition;
  const refuse = (why: string): never => { throw new Error(`Actor ${id}: ${why}`); };
  if (pathY !== undefined) {
    if (definition.kind !== 'car') refuse('pathY is for cars only');
    if (definition.floorY !== undefined || definition.floor !== undefined) {
      refuse('pathY goes in place of floorY and floor, not with floorY or floor');
    }
    if (pathY.length !== points.length) refuse('pathY needs one height per path point');
    if (!pathY.every(Number.isFinite)) refuse('pathY needs finite heights');
    if (points.some(([x, z], i) => i > 0 && x === points[i - 1][0] && z === points[i - 1][1] && pathY[i] !== pathY[i - 1])) {
      refuse('pathY has two heights at one place');
    }
    if (turnsRound(definition)) refuse('pathY does not go with heldAgain');
  }
  const path = buildPath(points, usualReach(definition.kind), pathY, circuit);
  if (circuit === undefined) return path;
  if (kind !== 'ambient') refuse('a circuit is for free drive only');
  if (definition.kind !== 'car') refuse('a circuit is for cars only');
  if (detour.kind !== 'wait' || detour.headOn !== undefined) refuse(`a circuit needs the detour 'wait' without headOn`);
  const last = points.length - 1;
  if (points[0][0] !== points[last][0] || points[0][1] !== points[last][1]
    || (pathY !== undefined && pathY[0] !== pathY[last])) refuse('a circuit must be closed: its last point is its first');
  const { cumulativeM, lengthM } = path;
  for (const stretch of [definition.giveWayM, ...(definition.furtherGiveWays ?? []).map(({ stretchM }) => stretchM)]) {
    if (stretch !== undefined && !(stretch[0] >= 0 && stretch[0] < lengthM && stretch[1] > stretch[0]
      && stretch[1] - stretch[0] < lengthM)) {
      refuse(`a circuit's stretch starts on the lap and is shorter than it; over the seam it ends past ${lengthM}`);
    }
  }
  const lap = points.slice(1), lapM = cumulativeM.slice(1);
  return {
    ...path,
    laps: {
      points: [...points, ...lap, ...lap],
      cumulativeM: [...cumulativeM, ...lapM.map((m) => m + lengthM), ...lapM.map((m) => m + 2 * lengthM)],
    },
  };
}

/** The definition's `learnerRoute`, as the route of a car on it. */
function buildLearnerRoute({ learnerRoute, ...definition }: ActorDefinition): LearnerRoute | undefined {
  if (learnerRoute === undefined) return undefined;
  const { circuit: _circuit, pathY: _pathY, ...car } = definition;
  const onIt: ActorDefinition = { ...car, ...learnerRoute };
  return { definition: onIt, path: buildRoute(onIt, 'ambient') };
}

/** `distanceM`, but no further than the path's end; a circuit has none. */
function reachOn(path: PathGeometry, distanceM: number): number {
  return path.laps === undefined ? Math.min(path.lengthM, distanceM) : distanceM;
}

/** The distance within [0, lengthM). */
function wrapped(distanceM: number, lengthM: number): number {
  const rest = distanceM % lengthM;
  return rest < 0 ? rest + lengthM : rest;
}

/** Where distanceM of the path lies on `path.laps ?? path`, whose bends include any at a circuit's seam. */
function bendDistance(path: PathGeometry, distanceM: number): number {
  return path.laps === undefined ? distanceM : path.lengthM + distanceM;
}

function freezeState(state: ActorWorldState): ActorWorldState {
  for (const cursor of state.cursors) Object.freeze(cursor);
  Object.freeze(state.cursors);
  return Object.freeze(state);
}

const idleCursor: ActorCursor = {
  distanceM: 0,
  speedMps: 0,
  activeSinceS: null,
  finished: false,
  cycle: -1,
  triggeredAtS: null,
  braking: false,
  encounterLatched: false,
  clearS: 0,
  blockedS: 0,
  yieldS: 0,
  giveWayS: 0,
  waitsForLearner: false,
  passHeldS: 0,
  headOnS: 0,
  stayOutS: null,
  detour: null,
  strideBaseM: 0,
  learnerHeld: false,
  stepAside: false,
  walkOnAtEdge: false,
  turnRad: 0,
  turnStuck: false,
  facesWay: false,
};

/**
 * The actor's cruise speed along the path: half of it backing out from a learner nose to nose. A car that
 * only turns back ('turn-back', in lessons) keeps its speed, so that the way is as soon clear.
 */
function cruiseOn(definition: ActorDefinition, path: PathGeometry): number {
  return path.reversed === true && definition.detour.kind !== 'turn-back' ? definition.cruiseMps / 2 : definition.cruiseMps;
}

/**
 * Speed the actor drives towards at distanceM: cruise, except that an ambient car is capped by
 * speedScaleAt and by the corners ahead. Lesson actors and pedestrians keep cruise.
 */
function targetSpeed(state: ActorWorldState, definition: ActorDefinition, path: PathGeometry,
  distanceM: number): number {
  const cruiseMps = cruiseOn(definition, path);
  if (state.schedule.kind !== 'ambient' || definition.kind !== 'car') return cruiseMps;
  locate(path, distanceM);
  const scaled = cruiseMps * state.speedScaleAt(atX, atZ, floorYHere(definition));
  const { points, cumulativeM } = path.laps ?? path;
  return Math.min(scaled,
    cornerSpeedLimit(points, cumulativeM, bendDistance(path, distanceM), cruiseMps));
}

function activate(cursor: ActorCursor, definition: ActorDefinition, timeS: number,
  cycle: number, speedMps: number): ActorCursor {
  return {
    ...cursor,
    distanceM: 0,
    speedMps,
    activeSinceS: timeS,
    finished: false,
    cycle,
    braking: false,
    encounterLatched: false,
    clearS: 0,
    blockedS: 0,
    yieldS: 0,
    giveWayS: 0,
    waitsForLearner: false,
    passHeldS: 0,
    headOnS: 0,
    stayOutS: null,
    detour: null,
    strideBaseM: 0,
    learnerHeld: false,
    stepAside: false,
    walkOnAtEdge: false,
    turnRad: 0,
    turnStuck: false,
    facesWay: false,
  };
}

/**
 * Starts every actor whose scheduled appearance time has been reached. `before`: the cursors at
 * the start of this step (null at creation, when there is no learner either); otherwise the
 * learner scratch holds this step's learner.
 */
const spawnBox = new Float64Array(8);
const spawnBounds = new Float64Array(4);

/** Height at (x, z) of the floor an actor without path heights stands on. */
function actorFloorY(definition: ActorDefinition, x: number, z: number): number {
  return definition.floor === undefined ? definition.floorY ?? 0
    : floorHeightAt(definition.floor, x, z);
}

/** Height of the actor's floor at the place on its path that locate() or writeBox() last wrote. */
function floorYHere(definition: ActorDefinition): number {
  return definition.pathY === undefined ? actorFloorY(definition, atX, atZ) : atY;
}

/** The two actors are compared place by place, by the heights of their floors there. */
function byHeight(a: ActorDefinition, b: ActorDefinition): boolean {
  return a.pathY !== undefined || b.pathY !== undefined;
}

/** Stands for a box compared in plan alone: it is level with every height. */
const ANY_HEIGHT = NaN;

/** Two floor heights less than half a storey apart (always, with ANY_HEIGHT). */
function level(aY: number, bY: number): boolean {
  return !(Math.abs(aY - bY) >= HALF_STOREY_M);
}

/** The height at which the actor's box just written is compared with the other actor's boxes. */
function heightAgainst(definition: ActorDefinition, other: ActorDefinition): number {
  return byHeight(definition, other) ? floorYHere(definition) : ANY_HEIGHT;
}

/**
 * Actors meet only on one floor: their paths may overlap in plan on different floors. A sloping
 * floor is the only floor at each place, so an actor on one shares it with every other actor.
 * With path heights on either side they may meet: byHeight decides at each place.
 */
function sameActorFloor(a: ActorDefinition, b: ActorDefinition): boolean {
  return byHeight(a, b) || a.floor !== undefined || b.floor !== undefined || (a.floorY ?? 0) === (b.floorY ?? 0);
}

/** The learner is in the area this entry's starts keep clear of (AmbientActorEntry.startClearOf). */
function startHeldByLearner(state: ActorWorldState, index: number): boolean {
  const entry = state.schedule.entries[index];
  if (!('periodS' in entry) || entry.startClearOf === undefined
    || !learnerOnFloorOf(entry.actor)) return false;
  const { centerM, halfWidthM, halfLengthM, headingRad } = entry.startClearOf;
  if (!level(learnerYFor(entry.actor), centerM[1])) return false;
  orientedRectangle(centerM, halfWidthM, halfLengthM, headingRad).forEach(([x, , z], i) => {
    spawnBox[2 * i] = x;
    spawnBox[2 * i + 1] = z;
  });
  return flatOverlap(spawnBox, 0, 4, learnerScratch.points, 0, learnerScratch.count);
}

function spawnClear(state: ActorWorldState, cursors: readonly ActorCursor[], index: number): boolean {
  if (startHeldByLearner(state, index)) return false;
  const definition = definitionOf(state.schedule, index);
  const path = state.paths[index];
  if (learnerOnFloorOf(definition) && corridorBlocked(definition, path, 0, START_CLEAR_M,
    learnerScratch.points, 0, learnerScratch.count, learnerScratch.bounds,
    learnerYFor(definition))) return false;
  return cursors.every((cursor, other) => {
    if (other === index || !isVisible(cursor)
      || !sameActorFloor(definition, definitionOf(state.schedule, other))) return true;
    const otherPath = pathOf(state, other, cursor);
    const otherDefinition = definitionOf(state.schedule, other);
    // A car does not start on a reversing car's way back either.
    const reachM = otherPath.reversed === true && definition.kind === 'car'
      ? otherPath.lengthM : cursor.distanceM;
    if (boxesMeetPath(otherDefinition, otherPath, cursor.distanceM, reachM, definition, path,
      START_CLEAR_M)) return false;
    // Nor does a walker start so close in front of another that neither could stop for the other.
    return definition.kind === 'car' || otherDefinition.kind === 'car'
      || !boxesMeetPath(otherDefinition, otherPath, cursor.distanceM,
        Math.min(otherPath.lengthM, aheadOf(otherDefinition, cursor)), definition, path,
        aheadOf(definition, { distanceM: 0, speedMps: definition.cruiseMps }));
  });
}

/**
 * The boxes of `definition` between fromM and toM of its path meet the box of `along` swept over
 * the first alongM of `alongPath`.
 */
function boxesMeetPath(definition: ActorDefinition, path: PathGeometry, fromM: number, toM: number,
  along: ActorDefinition, alongPath: PathGeometry, alongM: number): boolean {
  for (let at = fromM; ; at += OTHER_SAMPLE_M) {
    writeBox(spawnBox, 0, definition, path, Math.min(at, toM), 0);
    writeBounds(spawnBounds, spawnBox, 0, 4);
    const y = heightAgainst(definition, along);
    if (corridorBlocked(along, alongPath, 0, alongM, spawnBox, 0, 4, spawnBounds, y)) return true;
    if (at >= toM) return false;
  }
}

/**
 * The way back to its route's start for a car standing at distanceM, driven tail first, or null
 * while another car is on it: standing there, not able to stop short of it, or itself reversing
 * across it. That car may be waiting for this one, and the two would wait for each other for good.
 * Once this car has begun, others keep off its whole way back (Rule 1b) and none starts on it
 * (spawnClear). Walkers on it do not count: it waits for them, and they always move on.
 */
function freeWayBack(state: ActorWorldState, index: number, path: PathGeometry,
  distanceM: number): PathGeometry | null {
  const definition = definitionOf(state.schedule, index);
  const back = wayBack([{ path, distanceM }], true);
  for (let j = 0; j < state.cursors.length; j += 1) {
    const other = state.cursors[j];
    const otherDefinition = definitionOf(state.schedule, j);
    if (j === index || otherDefinition.kind !== 'car' || !isVisible(other)
      || !sameActorFloor(definition, otherDefinition)) continue;
    const otherPath = pathOf(state, j, other);
    const stopM = (other.speedMps * other.speedMps) / (2 * decelOf(otherDefinition));
    const reachM = otherPath.reversed === true ? otherPath.lengthM : other.distanceM + stopM;
    if (boxesMeetPath(otherDefinition, otherPath, other.distanceM, reachM, definition, back,
      back.lengthM)) return null;
  }
  return back;
}

/** Puts every circuit car on the road, for good, before anything else starts. */
function startCircuits(state: ActorWorldState, cursors: ActorCursor[]): void {
  state.schedule.entries.forEach(({ actor }, index) => {
    if (actor.circuit !== true) return;
    cursors[index] = activate(cursors[index], actor, state.timeS, 0,
      targetSpeed(state, actor, state.paths[index], 0));
  });
}

function startDueActors(state: ActorWorldState, cursors: ActorCursor[],
  before: readonly ActorCursor[] | null): void {
  const { schedule, timeS } = state;
  if (schedule.kind === 'lesson') {
    schedule.entries.forEach((entry, index) => {
      const cursor = cursors[index];
      if (cursor.activeSinceS !== null || cursor.triggeredAtS === null) return;
      const startS = cursor.triggeredAtS + entry.delayS;
      if (timeS >= startS - TIME_EPSILON_S) {
        cursors[index] = activate(cursor, entry.actor, timeS, 0, entry.actor.cruiseMps);
      }
    });
    return;
  }
  schedule.entries.forEach((entry, index) => {
    if (entry.actor.circuit === true || timeS < entry.startS - TIME_EPSILON_S) return;
    const cycle = Math.floor((timeS - entry.startS) / entry.periodS + TIME_EPSILON_S);
    if (cycle > cursors[index].cycle) {
      // Never restart an actor that is (or was, at the start of this step) still visible: its
      // appearance for this cycle waits until it has finished and been hidden for a step. Only the
      // latest due cycle starts, so an appearance deferred past its period is skipped.
      if (isVisible(cursors[index]) || (before !== null && isVisible(before[index]))) return;
      // Free-drive cap: stay hidden (and retry next step) while the cap is already reached.
      if (cursors.filter(isVisible).length >= MAX_AMBIENT_ACTIVE) return;
      // Spawn clear: same retry while the learner or another visible actor sits on the first
      // START_CLEAR_M of the path, or the learner is in the entry's startClearOf area.
      if (before !== null && !spawnClear(state, cursors, index)) return;
      cursors[index] = activate(cursors[index], entry.actor, timeS, cycle,
        targetSpeed(state, entry.actor, state.paths[index], 0));
    }
  });
}

export function createActorWorld(
  schedule: ActorSchedule,
  rules: ActorRules,
  options: { readonly forceTriggersAtS?: number; readonly speedScaleAt?: SpeedScaleAt } = {},
): ActorWorldState {
  const forceS = options.forceTriggersAtS ?? null;
  const cursors: ActorCursor[] = schedule.entries.map(() => ({
    ...idleCursor,
    triggeredAtS: schedule.kind === 'lesson' ? forceS : null,
  }));
  const paths = schedule.entries.map((entry) => buildRoute(entry.actor, schedule.kind));
  const state: ActorWorldState = {
    schedule,
    rules,
    forceTriggersAtS: forceS,
    speedScaleAt: options.speedScaleAt ?? FULL_SPEED,
    paths,
    learnerRoutes: schedule.entries.map((entry) => buildLearnerRoute(entry.actor)),
    apart: Object.freeze(schedule.entries.flatMap((a, i) => schedule.entries.map((b, j) =>
      i !== j && pathsApart(a.actor, paths[i], b.actor, paths[j])))),
    stacked: schedule.entries.some(({ actor }) => actor.pathY !== undefined),
    stepCount: 0,
    timeS: 0,
    cursors,
    previous: null,
    hasMoved: false,
    slowSteps: 0,
  };
  startCircuits(state, cursors);
  startDueActors(state, cursors, null);
  return freezeState(state);
}

function triggerFired(
  trigger: ActorTrigger,
  learner: LearnerState,
  previous: LearnerState | null,
  firstStop: boolean,
): boolean {
  switch (trigger) {
    case 'moving-off':
      return (learner.gear === 'D' || learner.gear === 'R')
        && !learner.parkingBrake
        && Math.abs(learner.signedSpeedMps) > MOVING_SPEED_MPS;
    case 'reverse-selected':
      return learner.gear === 'R' && previous?.gear !== 'R';
    case 'indicator-left':
      return learner.indicator === 'left' && previous?.indicator !== 'left';
    case 'indicator-right':
      return learner.indicator === 'right' && previous?.indicator !== 'right';
    case 'first-stop':
      return firstStop;
  }
}

function pathOf(state: ActorWorldState, index: number, cursor: ActorCursor): PathGeometry {
  return cursor.detour ?? state.paths[index];
}

// ---- Non-allocating geometry. Bit-identical to orientedRectangle + polygonsOverlap: the same
// corner arithmetic, the same separating axes (edges of the concatenated point list) and the
// same 1e-8 tolerance; only the storage differs (flat x,z pairs in Float64Arrays). ----

/** pointAlong results, written by locate() (avoids an object per sample). */
let atX = 0;
let atZ = 0;
let atYaw = 0;
/** In a bend atYaw is worked out only when asked for (yawHere): most places are looked at for their box alone. */
let atYawKnown = true;
/** Floor height there; written only on a path with heights. */
let atY = 0;

/** Its cosine and sine. */
let atCos = 1;
let atSin = 0;
/** The most the path turns there per metre: 0 where it is straight for half a SWEEP_STEP_M around. */
let atTurnPerM = 0;

/** What locate() needs of each segment of a path: its yaw, and that yaw's cosine and sine; then each point's most turn per metre. */
const segmentTurns = new WeakMap<PathGeometry, Float64Array>();
/** The path and segment locate() was last on: most calls stay on them or go on to the next one. */
let lastPath: PathGeometry | undefined;
let lastTurns: Float64Array = new Float64Array(0);
let lastSegment = 0;

function turnsOf(path: PathGeometry): Float64Array {
  let turns = segmentTurns.get(path);
  if (turns !== undefined) return turns;
  const { points, reachM } = path;
  const last = points.length - 1;
  turns = new Float64Array(3 * last + points.length);
  for (let i = 0; i < last; i += 1) {
    const dx = points[i + 1][0] - points[i][0], dz = points[i + 1][1] - points[i][1];
    // Local -z faces travel, matching the vehicle convention (yaw 0 faces -z).
    const yaw = Math.atan2(0 - dx, 0 - dz); // 0 - avoids -0 flipping pi sign
    turns[3 * i] = yaw;
    turns[3 * i + 1] = Math.cos(yaw);
    turns[3 * i + 2] = Math.sin(yaw);
  }
  for (let i = 0; i <= last; i += 1) {
    if (reachM[i] === 0) continue;
    const turnRad = wrapAngle(turns[3 * (i === last ? 0 : i)] - turns[3 * (i === 0 ? last - 1 : i - 1)]);
    turns[3 * last + i] = Math.tan(Math.abs(turnRad) / 2) / reachM[i];
  }
  segmentTurns.set(path, turns);
  return turns;
}

/** The angle within [-pi, pi]. */
function wrapAngle(angleRad: number): number {
  return Math.abs(angleRad) <= Math.PI ? angleRad : Math.atan2(Math.sin(angleRad), Math.cos(angleRad));
}

function locate(path: PathGeometry, distanceM: number): void {
  if (path.legs !== undefined) {
    locateOnWayBack(path, path.legs, distanceM);
    return;
  }
  const { points, cumulativeM, heightsM, reachM } = path;
  const clamped = path.laps === undefined ? Math.min(Math.max(distanceM, 0), path.lengthM)
    : wrapped(distanceM, path.lengthM);
  if (path !== lastPath) {
    lastTurns = turnsOf(path);
    lastPath = path;
    lastSegment = 0;
  }
  // The first segment that ends at or past it, else the last. Unless that is the one found last or
  // the next, by halving, as routes have hundreds of points.
  const final = points.length - 2;
  let segment = lastSegment;
  if (segment < final && clamped > cumulativeM[segment + 1]) segment += 1;
  if (!((segment === 0 || clamped > cumulativeM[segment])
    && (segment === final || clamped <= cumulativeM[segment + 1]))) {
    segment = 0;
    for (let last = final; segment < last;) {
      const middle = (segment + last) >> 1;
      if (clamped <= cumulativeM[middle + 1]) last = middle;
      else segment = middle + 1;
    }
  }
  lastSegment = segment;
  const from = points[segment], to = points[segment + 1];
  const startM = cumulativeM[segment];
  const length = cumulativeM[segment + 1] - startM;
  const sinceM = clamped - startM, untilM = length - sinceM;
  const t = length > 0 ? sinceM / length : 0;
  if (heightsM !== undefined) atY = heightsM[segment] + (heightsM[segment + 1] - heightsM[segment]) * t;
  const beforeM = reachM[segment], aheadM = reachM[segment + 1];
  if (sinceM < beforeM) {
    locateInBend(path, segment, 0.5 + sinceM / (2 * beforeM));
    return;
  }
  if (untilM < aheadM) {
    locateInBend(path, segment + 1, 0.5 - untilM / (2 * aheadM));
    return;
  }
  atX = from[0] + (to[0] - from[0]) * t;
  atZ = from[1] + (to[1] - from[1]) * t;
  atYaw = lastTurns[3 * segment];
  atYawKnown = true;
  atCos = lastTurns[3 * segment + 1];
  atSin = lastTurns[3 * segment + 2];
  atTurnPerM = beforeM > 0 && sinceM < beforeM + SWEEP_STEP_M / 2 ? lastTurns[3 * final + 3 + segment]
    : aheadM > 0 && untilM < aheadM + SWEEP_STEP_M / 2 ? lastTurns[3 * final + 4 + segment] : 0;
}

/**
 * Part t (0 to 1) of the way through the bend at point i: a parabola from reachM short of the point to reachM
 * past it, straight on with the pieces at both ends. The actor faces along it.
 */
function locateInBend(path: PathGeometry, i: number, t: number): void {
  const { points, reachM } = path;
  const last = points.length - 1;
  const before = 3 * (i === 0 ? last - 1 : i - 1), after = 3 * (i === last ? 0 : i);
  const cosIn = lastTurns[before + 1], sinIn = lastTurns[before + 2];
  const cosOut = lastTurns[after + 1], sinOut = lastTurns[after + 2];
  const rest = 1 - t, inM = reachM[i] * rest * rest, outM = reachM[i] * t * t;
  // The way the actor faces is (-sin, -cos).
  atX = points[i][0] + sinIn * inM - sinOut * outM;
  atZ = points[i][1] + cosIn * inM - cosOut * outM;
  const cos = cosIn * rest + cosOut * t, sin = sinIn * rest + sinOut * t;
  const length = Math.sqrt(cos * cos + sin * sin);
  atCos = cos / length;
  atSin = sin / length;
  atYawKnown = false;
  atTurnPerM = lastTurns[3 * last + i];
}

/** The yaw where locate() was last. */
function yawHere(): number {
  if (!atYawKnown) {
    atYaw = Math.atan2(atSin, atCos);
    atYawKnown = true;
  }
  return atYaw;
}

/** On a way back: where the actor was, and facing the other way unless it backs out. */
function locateOnWayBack(path: PathGeometry, legs: readonly PathLeg[], distanceM: number): void {
  const clamped = Math.min(Math.max(distanceM, 0), path.lengthM);
  let k = 0;
  while (k < legs.length - 1 && clamped > legs[k + 1].startM) k += 1;
  const leg = legs[k];
  locate(leg.path, leg.fromM + leg.sign * (clamped - leg.startM));
  if (leg.sign > 0 || path.reversed === true) return;
  if (atYawKnown) atYaw = atYaw > 0 ? atYaw - Math.PI : atYaw + Math.PI;
  atCos = -atCos;
  atSin = -atSin;
}

/** Floor height at distanceM of a path with heights; past an end its slope there runs on. */
function heightAlong(path: PathGeometry, distanceM: number): number {
  locate(path, distanceM);
  const pastM = distanceM < 0 ? distanceM : Math.max(distanceM - path.lengthM, 0);
  if (path.laps !== undefined || pastM === 0) return atY;
  const { cumulativeM, heightsM } = path;
  const from = pastM < 0 ? 0 : cumulativeM.length - 2;
  const lengthM = cumulativeM[from + 1] - cumulativeM[from];
  return lengthM === 0 ? atY : atY + (heightsM![from + 1] - heightsM![from]) / lengthM * pastM;
}

/**
 * Writes the 4 corners (x,z) of the actor's box at distanceM into out[offset..offset+8), longer by
 * alongM at each end and turned by turnRad from its path's direction.
 */
function writeBox(
  out: Float64Array,
  offset: number,
  definition: ActorDefinition,
  path: PathGeometry,
  distanceM: number,
  inflateM: number,
  alongM = 0,
  turnRad = 0,
): void {
  locate(path, distanceM);
  // Moving alongM either way in a bend, the ends of the box go sideways as it turns.
  const acrossM = alongM === 0 || atTurnPerM === 0 ? 0
    : atTurnPerM * alongM * (definition.halfExtentsM[2] + definition.halfExtentsM[0] + alongM);
  const halfWidthM = definition.halfExtentsM[0] + inflateM + acrossM;
  const halfLengthM = definition.halfExtentsM[2] + inflateM + alongM + acrossM;
  let cos = atCos, sin = atSin;
  if (turnRad !== 0) {
    const cosBy = Math.cos(turnRad), sinBy = Math.sin(turnRad);
    cos = atCos * cosBy - atSin * sinBy;
    sin = atSin * cosBy + atCos * sinBy;
  }
  const nw = -halfWidthM, nl = -halfLengthM;
  out[offset] = atX + cos * nw + sin * nl;
  out[offset + 1] = atZ - sin * nw + cos * nl;
  out[offset + 2] = atX + cos * halfWidthM + sin * nl;
  out[offset + 3] = atZ - sin * halfWidthM + cos * nl;
  out[offset + 4] = atX + cos * halfWidthM + sin * halfLengthM;
  out[offset + 5] = atZ - sin * halfWidthM + cos * halfLengthM;
  out[offset + 6] = atX + cos * nw + sin * halfLengthM;
  out[offset + 7] = atZ - sin * nw + cos * halfLengthM;
}

function pointX(a: Float64Array, aOff: number, aN: number, b: Float64Array, bOff: number,
  k: number): number {
  return k < aN ? a[aOff + 2 * k] : b[bOff + 2 * (k - aN)];
}

function pointZ(a: Float64Array, aOff: number, aN: number, b: Float64Array, bOff: number,
  k: number): number {
  return k < aN ? a[aOff + 2 * k + 1] : b[bOff + 2 * (k - aN) + 1];
}

/** polygonsOverlap on flat polygons of aN and bN points. */
function flatOverlap(
  a: Float64Array, aOff: number, aN: number,
  b: Float64Array, bOff: number, bN: number,
): boolean {
  const n = aN + bN;
  for (let k = 0; k < n; k += 1) {
    const m = (k + 1) % n;
    const px = pointX(a, aOff, aN, b, bOff, k), pz = pointZ(a, aOff, aN, b, bOff, k);
    const nx = pointX(a, aOff, aN, b, bOff, m), nz = pointZ(a, aOff, aN, b, bOff, m);
    const axisX = -(nz - pz), axisZ = nx - px;
    let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
    for (let i = 0; i < aN; i += 1) {
      const v = a[aOff + 2 * i] * axisX + a[aOff + 2 * i + 1] * axisZ;
      if (v < aMin) aMin = v;
      if (v > aMax) aMax = v;
    }
    for (let i = 0; i < bN; i += 1) {
      const v = b[bOff + 2 * i] * axisX + b[bOff + 2 * i + 1] * axisZ;
      if (v < bMin) bMin = v;
      if (v > bMax) bMax = v;
    }
    if (!(aMax >= bMin - 1e-8 && bMax >= aMin - 1e-8)) return false;
  }
  return true;
}

/** Axis-aligned bounds [minX, minZ, maxX, maxZ] of `count` points (cheap pre-reject only), from out[at]. */
function writeBounds(out: Float64Array, points: Float64Array, offset: number, count: number, at = 0): void {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < count; i += 1) {
    const x = points[offset + 2 * i], z = points[offset + 2 * i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  out[at] = minX; out[at + 1] = minZ; out[at + 2] = maxX; out[at + 3] = maxZ;
}

/** Bounds slack: far above rounding, far below any meaningful gap. */
const BOUNDS_SLACK_M = 1e-3;

function boundsApart(a: Float64Array, aOff: number, b: Float64Array, bOff: number): boolean {
  return a[aOff] > b[bOff + 2] + BOUNDS_SLACK_M || b[bOff] > a[aOff + 2] + BOUNDS_SLACK_M
    || a[aOff + 1] > b[bOff + 3] + BOUNDS_SLACK_M || b[bOff + 1] > a[aOff + 3] + BOUNDS_SLACK_M;
}

/** Conservative bounds of every box centred on the path between fromM and toM. */
function writeCorridorBounds(
  out: Float64Array,
  definition: ActorDefinition,
  path: PathGeometry,
  fromM: number,
  toM: number,
  inflateM: number,
): void {
  let radiusM = Math.hypot(definition.halfExtentsM[0] + inflateM, definition.halfExtentsM[2] + inflateM);
  // A whole bend is inside its corner, which is looked at below; of a part of one that corner may be left out.
  locate(path, fromM);
  let partOfBend = atTurnPerM > 0;
  let minX = atX, maxX = atX, minZ = atZ, maxZ = atZ;
  locate(path, toM);
  partOfBend ||= atTurnPerM > 0;
  if (partOfBend) radiusM += BEND_OFF_LINE_M;
  minX = Math.min(minX, atX); maxX = Math.max(maxX, atX);
  minZ = Math.min(minZ, atZ); maxZ = Math.max(maxZ, atZ);
  // The corners between. On a circuit, on its laps: from the first, as far again as asked for, at most
  // one lap. One just outside does no harm: these bounds only rule out.
  const { points, cumulativeM } = path.laps ?? path;
  const startM = path.laps === undefined ? fromM : wrapped(fromM, path.lengthM);
  const endM = startM + Math.min(toM - fromM, path.laps === undefined ? Infinity : path.lengthM);
  let i = 0;
  for (let high = points.length; i < high;) {
    const middle = (i + high) >> 1;
    if (cumulativeM[middle] < startM - PAST_VERTEX_M) i = middle + 1;
    else high = middle;
  }
  for (; i < points.length && cumulativeM[i] <= endM + PAST_VERTEX_M; i += 1) {
    const x = points[i][0], z = points[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  out[0] = minX - radiusM; out[1] = minZ - radiusM;
  out[2] = maxX + radiusM; out[3] = maxZ + radiusM;
}

const boxScratch = new Float64Array(8);

/** Give-way: the stop point sits this far before the stretch, and the crossing check runs this much long. */
const GIVE_WAY_MARGIN_M = 0.3;
const GIVE_WAY_SLACK_S = 0.5;
/** A give-way hold waits for a whole car to cross a pinch; it still times out into the detour. */
export const GIVE_WAY_MAX_S = 20;
const GIVE_WAY_SAMPLE_M = 1;
let giveWayStretch = new Float64Array(8 * 64);
/** Floor height at each stretch box and at the car's own box; written only in a stacked world. */
let giveWayStretchY = new Float64Array(64);
let giveWayOwnY = 0;
const giveWayOther = new Float64Array(8);
const giveWayOwn = new Float64Array(8);
const giveWayOwnBounds = new Float64Array(4);

/** Time to drive `distanceM` from `speedMps`, accelerating at `accelMps2` up to `cruiseMps`. */
function crossTimeS(distanceM: number, speedMps: number, cruiseMps: number, accelMps2: number): number {
  if (speedMps >= cruiseMps) return distanceM / cruiseMps;
  const accelM = (cruiseMps * cruiseMps - speedMps * speedMps) / (2 * accelMps2);
  if (distanceM <= accelM) {
    return (Math.sqrt(speedMps * speedMps + 2 * accelMps2 * distanceM) - speedMps) / accelMps2;
  }
  return (cruiseMps - speedMps) / accelMps2 + (distanceM - accelM) / cruiseMps;
}

/** The box, on a floor at boxY, meets one of the first `count` boxes of the stretch in giveWayStretch. */
function inStretch(box: Float64Array, corners: number, boxY: number, count: number): boolean {
  for (let k = 0; k < count; k += 1) {
    if (level(giveWayStretchY[k], boxY)
      && flatOverlap(giveWayStretch, 8 * k, 4, box, 0, corners)) return true;
  }
  return false;
}

/**
 * Where routeM of the path is as seen from the stretch. On a circuit: past the stretch's start while in
 * it, else short of it, however often it has been by.
 */
function beforeStretch(path: PathGeometry, routeM: number, stretch: readonly [number, number]): number {
  if (path.laps === undefined) return routeM;
  const sinceM = wrapped(routeM - stretch[0], path.lengthM);
  return stretch[0] + (sinceM < stretch[1] - stretch[0] ? sinceM : sinceM - path.lengthM);
}

/**
 * Narrow-stretch give-way (ActorDefinition.giveWayM). True while this car, not yet at the start of
 * its stretch, is within braking range of it and another car on its floor is in the stretch or
 * would reach it before this car has crossed (the other at its cruise or current speed). A car that
 * comes up to this one's present box first does not count beyond it: it queues behind, and the two
 * would wait for each other for good. Nor does one that waits for the learner (waitsForLearner) count
 * beyond its present box: it may stay there as long as the learner does. With currentOnly (see
 * giveWayCurrentOnly), only another car's current box in the stretch holds it. Without it, a car that
 * opts in (giveWayToLearner) is held by the loaded learner too (learnerInWay). With learnerOnly nothing
 * but the learner holds it. With giveWayPastLearner another car that comes up behind the learner, who
 * stands, does not count beyond there either.
 */
function giveWayHeld(
  state: ActorWorldState,
  index: number,
  cursor: ActorCursor,
  definition: ActorDefinition,
  path: PathGeometry,
  stretch: ActorDefinition['giveWayM'],
  currentOnly: boolean,
  learnerOnly: boolean,
  learner: LearnerState,
): boolean {
  const offsetM = routeOffsetOf(cursor, path);
  if (stretch === undefined || offsetM === null) return false;
  const routeM = beforeStretch(path, cursor.distanceM + offsetM, stretch);
  if (routeM >= stretch[0]) return false;
  const stopM = (cursor.speedMps * cursor.speedMps) / (2 * decelOf(definition));
  if (routeM + stopM + GIVE_WAY_MARGIN_M < stretch[0]) return false;
  const crossS = crossTimeS(stretch[1] - routeM, cursor.speedMps, definition.cruiseMps,
    ACCEL_MPS2.car) + GIVE_WAY_SLACK_S;
  let count = 0;
  const addOwn = (distanceM: number) => {
    if (giveWayStretch.length < 8 * (count + 1)) {
      const grown = new Float64Array(giveWayStretch.length * 2);
      grown.set(giveWayStretch);
      giveWayStretch = grown;
      const grownY = new Float64Array(grown.length / 8);
      grownY.set(giveWayStretchY);
      giveWayStretchY = grownY;
    }
    writeBox(giveWayStretch, 8 * count, definition, state.paths[index], distanceM, 0);
    if (state.stacked) giveWayStretchY[count] = floorYHere(definition);
    count += 1;
  };
  for (let at = stretch[0]; at < stretch[1]; at += GIVE_WAY_SAMPLE_M) addOwn(at);
  addOwn(stretch[1]);
  writeBox(giveWayOwn, 0, definition, path, cursor.distanceM, 0);
  if (state.stacked) giveWayOwnY = floorYHere(definition);
  writeBounds(giveWayOwnBounds, giveWayOwn, 0, 4);
  if (learnerOnly) return learnerInWay(state, index, stretch, count, learner, crossS);
  if (definition.giveWayToLearner === true && !currentOnly
    && learnerInWay(state, index, stretch, count, learner, crossS)) return true;
  for (let j = 0; j < state.cursors.length; j += 1) {
    const other = state.cursors[j];
    const otherDefinition = definitionOf(state.schedule, j);
    if (j === index || otherDefinition.kind !== 'car' || !sameActorFloor(definition, otherDefinition)) {
      continue;
    }
    if (currentOnly) {
      if (!isVisible(other)) continue;
      writeBox(giveWayOther, 0, otherDefinition, pathOf(state, j, other), other.distanceM, 0);
      if (inStretch(giveWayOther, 4, heightAgainst(otherDefinition, definition), count)) return true;
      continue;
    }
    // A car that is not on the road yet but is due to appear before this one has crossed counts
    // from its start, so a car cannot slip in behind the decision.
    let startsInS = 0;
    if (!isVisible(other)) {
      const entry = state.schedule.entries[j];
      if (state.schedule.kind !== 'ambient' || !('periodS' in entry)) continue;
      const due = Math.floor((state.timeS - entry.startS) / entry.periodS + TIME_EPSILON_S);
      startsInS = state.timeS < entry.startS
        ? entry.startS - state.timeS
        : due > other.cycle ? 0 : entry.startS + (due + 1) * entry.periodS - state.timeS;
      // A start the learner is holding back does not count: were the learner queueing behind this
      // car, the two would wait for each other for good.
      if (startsInS >= crossS || startHeldByLearner(state, j)) continue;
    }
    const visible = isVisible(other);
    const otherPath = visible ? pathOf(state, j, other) : state.paths[j];
    const fromM = visible ? other.distanceM : 0;
    const ownY = byHeight(definition, otherDefinition) ? giveWayOwnY : ANY_HEIGHT;
    const reachM = other.waitsForLearner ? fromM : reachOn(otherPath, fromM
      + (visible ? Math.max(other.speedMps, cruiseOn(otherDefinition, otherPath)) * crossS
        : otherDefinition.cruiseMps * (crossS - startsInS)));
    const waitsBehind = definition.giveWayPastLearner === true && Math.abs(learner.signedSpeedMps) <= MOVING_SPEED_MPS
      && otherDefinition.detour.kind === 'wait' && learnerOnFloorOf(otherDefinition);
    for (let at = fromM; ; at += GIVE_WAY_SAMPLE_M) {
      writeBox(giveWayOther, 0, otherDefinition, otherPath, Math.min(at, reachM), 0);
      if (inStretch(giveWayOther, 4, heightAgainst(otherDefinition, definition), count)) return true;
      if (at >= reachM || corridorBlocked(otherDefinition, otherPath, at,
        at + LOOKAHEAD_MARGIN_M.car, giveWayOwn, 0, 4, giveWayOwnBounds, ownY)
        || (waitsBehind && corridorBlocked(otherDefinition, otherPath, at, at + LOOKAHEAD_MARGIN_M.car,
          learnerScratch.points, 0, learnerScratch.count, learnerScratch.bounds, learnerYFor(otherDefinition)))) break;
    }
  }
  return false;
}

/** The learner is on a scheduled car's route within this far of its line and this much of its heading. */
const LEARNER_ROUTE_LATERAL_M = 2;
const LEARNER_ROUTE_COS = Math.cos(Math.PI / 4);
/** The learner faces a car when its heading is within this of opposite to the car's route there. */
const NOSE_TO_NOSE_COS = Math.cos(Math.PI / 4);
/** Two walkers go the same way, not across each other's, within this of one heading. */
const SAME_WAY_COS = Math.cos(Math.PI / 4);

/**
 * The loaded learner stands in the stretch, or driving on at its present speed would be in it within
 * withinS: along every scheduled car's route it is on and going the way of, and the giving car's
 * `learnerRoute`, or straight on if there is none. Coming to the giving car's present box first it
 * does not count beyond it: it queues behind. The stretch's `count` boxes are in giveWayStretch, the
 * car's own box in giveWayOwn.
 */
function learnerInWay(state: ActorWorldState, index: number, stretch: readonly [number, number],
  count: number, learner: LearnerState, withinS: number): boolean {
  const definition = definitionOf(state.schedule, index);
  if (!learnerOnFloorOf(definition)) return false;
  // As finely as the car looks ahead: were it let go, it must not have to stop for the learner.
  if (corridorBlocked(definition, state.paths[index], stretch[0], stretch[1], learnerScratch.points, 0,
    learnerScratch.count, learnerScratch.bounds, learnerYFor(definition))) return true;
  const reachM = Math.abs(learner.signedSpeedMps) * withinS;
  if (reachM === 0) return false;
  const travelYaw = learner.signedSpeedMps > 0 ? learner.headingRad : learner.headingRad + Math.PI;
  const further = state.learnerRoutes[index];
  let onRoute = false;
  for (let j = 0; j <= state.paths.length; j += 1) {
    const last = j === state.paths.length;
    const route = last ? further?.definition : definitionOf(state.schedule, j);
    const path = last ? further?.path : state.paths[j];
    if (route === undefined || path === undefined || route.kind !== 'car') continue;
    const heights = byHeight(definition, route);
    const fromM = learnerRouteM(route, path, travelYaw, heights);
    if (fromM === null) continue;
    onRoute = true;
    if (learnerMeetsStretch(route, path, fromM, reachM, travelYaw, count, heights)) return true;
  }
  return !onRoute && learnerMeetsStretch(null, null, 0, reachM, travelYaw, count, definition.pathY !== undefined);
}

/** Floor height a part t of the way along the segment that ends at point i. */
function heightOnSegment(heightsM: readonly number[], i: number, t: number): number {
  return heightsM[i - 1] + (heightsM[i] - heightsM[i - 1]) * t;
}

/**
 * How far along the actor's path the loaded learner is, travelling at travelYaw; null when not on it.
 * With `heights` it is not on a stretch of it on another deck.
 */
function learnerRouteM(route: ActorDefinition, path: PathGeometry, travelYaw: number,
  heights: boolean): number | null {
  const dirX = -Math.sin(travelYaw), dirZ = -Math.cos(travelYaw);
  let nearestM = LEARNER_ROUTE_LATERAL_M;
  let foundM: number | null = null;
  for (let i = 1; i < path.points.length; i += 1) {
    const [x0, z0] = path.points[i - 1];
    const lengthM = path.cumulativeM[i] - path.cumulativeM[i - 1];
    if (lengthM === 0) continue;
    const ux = (path.points[i][0] - x0) / lengthM, uz = (path.points[i][1] - z0) / lengthM;
    if (ux * dirX + uz * dirZ < LEARNER_ROUTE_COS) continue;
    const alongM = Math.min(lengthM,
      Math.max(0, (learnerScratch.x - x0) * ux + (learnerScratch.z - z0) * uz));
    const awayM = Math.hypot(learnerScratch.x - x0 - ux * alongM, learnerScratch.z - z0 - uz * alongM);
    if (awayM >= nearestM || (heights && !level(learnerScratch.y, path.heightsM === undefined
      ? actorFloorY(route, x0 + ux * alongM, z0 + uz * alongM)
      : heightOnSegment(path.heightsM, i, alongM / lengthM)))) continue;
    nearestM = awayM;
    foundM = path.cumulativeM[i - 1] + alongM;
  }
  return foundM;
}

/**
 * The loaded learner, moved on by up to reachM, meets a stretch box before the giving car's own box.
 * Along `path` from fromM it keeps its place beside the line and turns with it; with no path it goes
 * straight on. That straight line ignores walls and the floor's height, which is accepted because a
 * wait it causes lasts only while the learner moves. With `heights` it meets only what is on its own
 * deck: along `path`, `route`'s, it climbs and descends with that route's floor.
 */
function learnerMeetsStretch(route: ActorDefinition | null, path: PathGeometry | null, fromM: number,
  reachM: number, travelYaw: number, count: number, heights: boolean): boolean {
  const { points, count: corners, x, y, z } = learnerScratch;
  if (learnerOn.length < points.length) learnerOn = new Float64Array(points.length);
  let startX = x, startZ = z, startCos = Math.cos(travelYaw), startSin = Math.sin(travelYaw), aboveFloorM = 0;
  if (path !== null) {
    locate(path, fromM);
    startX = atX; startZ = atZ; startCos = atCos; startSin = atSin;
    if (heights) aboveFloorM = y - floorYHere(route!);
  }
  for (let movedM = 0; ; movedM += GIVE_WAY_SAMPLE_M) {
    const alongM = Math.min(movedM, reachM);
    if (path === null) {
      atX = startX - startSin * alongM;
      atZ = startZ - startCos * alongM;
      atCos = startCos;
      atSin = startSin;
    } else locate(path, fromM + alongM);
    const learnerY = !heights ? ANY_HEIGHT : path === null ? y : floorYHere(route!) + aboveFloorM;
    const cos = atCos * startCos + atSin * startSin, sin = atSin * startCos - atCos * startSin;
    for (let i = 0; i < corners; i += 1) {
      const dx = points[2 * i] - startX, dz = points[2 * i + 1] - startZ;
      learnerOn[2 * i] = atX + cos * dx + sin * dz;
      learnerOn[2 * i + 1] = atZ - sin * dx + cos * dz;
    }
    writeBounds(learnerOnBounds, learnerOn, 0, corners);
    if (level(giveWayOwnY, learnerY) && !boundsApart(giveWayOwnBounds, 0, learnerOnBounds, 0)
      && flatOverlap(giveWayOwn, 0, 4, learnerOn, 0, corners)) return false;
    if (inStretch(learnerOn, corners, learnerY, count)) return true;
    if (movedM >= reachM) return false;
  }
}

const learnerScratch = {
  points: new Float64Array(8), count: 0, bounds: new Float64Array(4), x: 0, y: 0, z: 0,
};

/** Height of the actor's floor at the loaded learner's own place (it may be far down a slope). */
function floorYAtLearner(definition: ActorDefinition): number {
  return actorFloorY(definition, learnerScratch.x, learnerScratch.z);
}

/**
 * The loaded learner is on the actor's floor; an actor on another floor ignores it entirely. An actor
 * with path heights may meet it anywhere: learnerYFor is compared at each place.
 */
function learnerOnFloorOf(definition: ActorDefinition): boolean {
  return definition.pathY !== undefined || sameFloor(learnerScratch.y, floorYAtLearner(definition));
}

/** The loaded learner's height, to compare with the actor's floor at each place on its path. */
function learnerYFor(definition: ActorDefinition): number {
  return definition.pathY === undefined ? ANY_HEIGHT : learnerScratch.y;
}
const corridorBoundsScratch = new Float64Array(4);

function loadLearner(learner: LearnerState): void {
  const count = learner.footprint.length;
  if (learnerScratch.points.length < 2 * count) learnerScratch.points = new Float64Array(2 * count);
  learner.footprint.forEach((point, i) => {
    learnerScratch.points[2 * i] = point[0];
    learnerScratch.points[2 * i + 1] = point[2];
  });
  learnerScratch.count = count;
  let sumX = 0, sumY = 0, sumZ = 0;
  for (const point of learner.footprint) {
    sumX += point[0];
    sumY += point[1];
    sumZ += point[2];
  }
  learnerScratch.x = count === 0 ? 0 : sumX / count;
  learnerScratch.y = count === 0 ? 0 : sumY / count;
  learnerScratch.z = count === 0 ? 0 : sumZ / count;
  writeBounds(learnerScratch.bounds, learnerScratch.points, 0, count);
}

/** The loaded learner footprint overlaps the actor's box at distanceM, turned by turnRad from its path. */
function overlapsLearner(
  definition: ActorDefinition,
  path: PathGeometry,
  distanceM: number,
  inflateM: number,
  turnRad = 0,
): boolean {
  if (!learnerOnFloorOf(definition)) return false;
  writeBox(boxScratch, 0, definition, path, distanceM, inflateM, 0, turnRad);
  return level(atY, learnerYFor(definition))
    && flatOverlap(boxScratch, 0, 4, learnerScratch.points, 0, learnerScratch.count);
}

/** The first distance past atM where the path goes on to its next segment; Infinity past its last corner. */
function nextVertexM(path: PathGeometry, atM: number): number {
  const { cumulativeM, lengthM } = path;
  const lapM = path.laps === undefined ? 0 : Math.floor(atM / lengthM) * lengthM;
  const onM = atM - lapM + PAST_VERTEX_M;
  // The first corner past it, or the last point of all; halving, as in locate().
  let low = 0;
  for (let high = cumulativeM.length - 1; low < high;) {
    const middle = (low + high) >> 1;
    if (cumulativeM[middle] > onM) high = middle;
    else low = middle + 1;
  }
  return cumulativeM[low] > onM ? lapM + cumulativeM[low] : Infinity;
}

/**
 * Sweeps the actor's box along its path from fromM to toM, in pieces of at most SWEEP_STEP_M. On a straight
 * piece the box moves along its own length and covers just a longer box; in a bend that box is as much
 * wider as the actor turns on it (writeBox): nothing between two places is missed. The target stands on a floor at
 * targetY and is met only where the actor's own floor is level with that (ANY_HEIGHT: compared in plan alone).
 */
function corridorBlocked(
  definition: ActorDefinition,
  path: PathGeometry,
  fromM: number,
  toM: number,
  target: Float64Array,
  targetOffset: number,
  targetCount: number,
  targetBounds: Float64Array,
  targetY: number,
): boolean {
  const end = reachOn(path, toM);
  const heights = !Number.isNaN(targetY);
  writeCorridorBounds(corridorBoundsScratch, definition, path, fromM, Math.max(end, fromM), 0);
  if (boundsApart(corridorBoundsScratch, 0, targetBounds, 0)) return false;
  // Far from the target the box cannot reach it before its middle has gone the distance between.
  const boxReachM = Math.hypot(definition.halfExtentsM[0], definition.halfExtentsM[2]);
  let vertexM = -Infinity;
  for (let distanceM = fromM; distanceM < end;) {
    if (vertexM <= distanceM) vertexM = nextVertexM(path, distanceM);
    const pieceEndM = Math.min(distanceM + SWEEP_STEP_M, vertexM, end);
    // Its middle is on the piece's own segment, whichever side of a corner the piece is.
    const middleM = (distanceM + pieceEndM) / 2;
    writeBox(boxScratch, 0, definition, path, middleM, 0, (pieceEndM - distanceM) / 2);
    const awayM = Math.hypot(Math.max(targetBounds[0] - atX, atX - targetBounds[2], 0),
      Math.max(targetBounds[1] - atZ, atZ - targetBounds[3], 0));
    const clearToM = middleM + awayM - boxReachM - BOUNDS_SLACK_M;
    if (clearToM >= pieceEndM) {
      distanceM = clearToM;
      continue;
    }
    if (!(heights && !level(floorYHere(definition), targetY))
      && flatOverlap(boxScratch, 0, 4, target, targetOffset, targetCount)) return true;
    distanceM = pieceEndM;
  }
  writeBox(boxScratch, 0, definition, path, Math.max(end, fromM), 0);
  if (heights && !level(floorYHere(definition), targetY)) return false;
  return flatOverlap(boxScratch, 0, 4, target, targetOffset, targetCount);
}

/**
 * One visible actor this step, as seen by the others (only built when 2 or more are visible).
 * Box lists are flat: box k occupies [8k, 8k+8). Scratch storage is reused across steps.
 */
interface ActorFrame {
  index: number;
  definition: ActorDefinition;
  path: PathGeometry;
  distanceM: number;
  speedMps: number;
  /** ActorCursor.turnRad; from a walker's own turn in this step on, as it then faces (turnWalker). */
  turnRad: number;
  aheadM: number;
  /** The path its corridor and projection are swept along (lookPathOf). */
  lookPath: PathGeometry;
  /** Held by the learner, leaving on a detour, or past one round the learner: others yield to it. */
  committed: boolean;
  onDetour: boolean;
  /** Box 0: current box. Boxes 1..projectionEnd-1: next OTHER_HORIZON_S at its current speed
   * along lookPath (sampled every OTHER_SAMPLE_M, then the end of the horizon, box `reachBox`,
   * or -1).
   * Boxes 0..pathEnd-1 except reachBox: its path ahead (OTHER_PATH_MARGIN_M past the horizon).
   * Boxes 0..wayEnd-1 except reachBox: the same, but for a reversing car its whole way back. */
  boxes: Float64Array;
  /** Floor height at each box; written only in a stacked world, as corridorY. */
  boxY: Float64Array;
  stacked: boolean;
  reachBox: number;
  projectionEnd: number;
  pathEnd: number;
  wayEnd: number;
  /** Bounds of each box (4 per box) and of all of them (`sweepBounds`). */
  boxBounds: Float64Array;
  sweepBounds: Float64Array;
  /** The boxes and their bounds are built on first use this step; `reachBounds`, at once, holds them all
   * and the corridor too, with room to spare. */
  boxesBuilt: boolean;
  reachBounds: Float64Array;
  /** Own corridor (Rule 1 samples), built on first use this step. */
  corridor: Float64Array;
  corridorY: Float64Array;
  corridorCount: number;
  corridorBounds: Float64Array;
  corridorBuilt: boolean;
}

const framePool: ActorFrame[] = [];

function frameAt(slot: number): ActorFrame {
  framePool[slot] ??= {
    index: 0, definition: undefined as unknown as ActorDefinition,
    path: undefined as unknown as PathGeometry, distanceM: 0, speedMps: 0, turnRad: 0, aheadM: 0,
    lookPath: undefined as unknown as PathGeometry, committed: false,
    onDetour: false, boxes: new Float64Array(8 * 32), boxY: new Float64Array(32),
    stacked: false, reachBox: -1, projectionEnd: 0, pathEnd: 0, wayEnd: 0,
    boxBounds: new Float64Array(4 * 32), sweepBounds: new Float64Array(4),
    boxesBuilt: false, reachBounds: new Float64Array(4),
    corridor: new Float64Array(8 * 96), corridorY: new Float64Array(96),
    corridorCount: 0, corridorBounds: new Float64Array(4),
    corridorBuilt: false,
  };
  return framePool[slot];
}

function aheadOf(definition: ActorDefinition, cursor: Pick<ActorCursor, 'distanceM' | 'speedMps'>): number {
  const stopM = (cursor.speedMps * cursor.speedMps) / (2 * decelOf(definition));
  return cursor.distanceM + stopM + LOOKAHEAD_MARGIN_M[definition.kind];
}

/**
 * The path an actor looks ahead along (same distances as `path` up to where it is): its own, except
 * that a passing car which can still stay out looks along the other lane. What stands beside the way
 * back in must not stop it there; decideWayBack looks at the way back before the car takes it.
 */
function lookPathOf(definition: ActorDefinition, cursor: ActorCursor, path: PathGeometry): PathGeometry {
  const aside = cursor.stepAside ? path.aside : undefined;
  if (aside?.stayOut === undefined || cursor.distanceM > aside.toM) return path;
  const stopM = (cursor.speedMps * cursor.speedMps) / (2 * decelOf(definition));
  return cursor.stayOutS !== null || cursor.distanceM + stopM <= aside.stayOut.lastM
    ? aside.stayOut.path : path;
}

function pushBox(frame: ActorFrame, count: number, distanceM: number, turnRad = 0): number {
  if (frame.boxes.length < 8 * (count + 1)) {
    const grown = new Float64Array(frame.boxes.length * 2);
    grown.set(frame.boxes);
    frame.boxes = grown;
    const bounds = new Float64Array(frame.boxBounds.length * 2);
    bounds.set(frame.boxBounds);
    frame.boxBounds = bounds;
    const heights = new Float64Array(frame.boxY.length * 2);
    heights.set(frame.boxY);
    frame.boxY = heights;
  }
  writeBox(frame.boxes, 8 * count, frame.definition, frame.lookPath, distanceM, 0, 0, turnRad);
  if (frame.stacked) frame.boxY[count] = floorYHere(frame.definition);
  writeBounds(frame.boxBounds, frame.boxes, 8 * count, 4, 4 * count);
  return count + 1;
}

/** Frames of the visible actors, by schedule index (empty unless 2 or more are visible). */
function actorFrames(state: ActorWorldState): readonly (ActorFrame | undefined)[] {
  const frames: (ActorFrame | undefined)[] = [];
  let visible = 0;
  for (const cursor of state.cursors) if (isVisible(cursor)) visible += 1;
  if (visible < 2) return frames;
  let slot = 0;
  state.cursors.forEach((cursor, index) => {
    if (!isVisible(cursor)) return;
    const frame = frameAt(slot);
    slot += 1;
    frame.index = index;
    frame.stacked = state.stacked;
    frame.definition = definitionOf(state.schedule, index);
    frame.path = pathOf(state, index, cursor);
    frame.distanceM = cursor.distanceM;
    frame.speedMps = cursor.speedMps;
    frame.turnRad = cursor.turnRad;
    frame.aheadM = aheadOf(frame.definition, cursor);
    frame.lookPath = lookPathOf(frame.definition, cursor, frame.path);
    // A walker past its step-aside's rejoin is back on its route: no longer detouring.
    const aside = cursor.stepAside ? cursor.detour?.aside : undefined;
    frame.onDetour = cursor.detour !== null
      && !(aside !== undefined && cursor.distanceM > aside.backM);
    // A car that has passed stays committed: a car that has begun to yield to it on its way back in
    // must not take the road again the moment it is back in lane.
    frame.committed = cursor.learnerHeld || frame.onDetour || aside?.kind === 'pass';
    frame.corridorBuilt = false;
    frame.boxesBuilt = false;
    const { lookPath: path, distanceM: fromM } = frame;
    writeCorridorBounds(frame.reachBounds, frame.definition, path, fromM, Math.max(fromM,
      path.reversed === true ? path.lengthM : reachOn(path, projectedM(frame) + OTHER_PATH_MARGIN_M),
      reachOn(path, frame.aheadM)), 0);
    frames[index] = frame;
  });
  return frames;
}

/** Where the frame's actor is OTHER_HORIZON_S from now at its current speed. */
function projectedM({ lookPath, distanceM, speedMps }: ActorFrame): number {
  return reachOn(lookPath, distanceM + speedMps * OTHER_HORIZON_S);
}

/** Builds the frame's boxes once per step. */
function ensureBoxes(frame: ActorFrame): void {
  if (frame.boxesBuilt) return;
  const { lookPath: path, distanceM: fromM } = frame;
  const reachM = projectedM(frame);
  let count = pushBox(frame, 0, fromM, frame.turnRad);
  for (let at = fromM + OTHER_SAMPLE_M; at < reachM; at += OTHER_SAMPLE_M) {
    count = pushBox(frame, count, at);
  }
  frame.reachBox = -1;
  if (reachM > fromM) { frame.reachBox = count; count = pushBox(frame, count, reachM); }
  frame.projectionEnd = count;
  // Path ahead: the projection boxes, then on to OTHER_PATH_MARGIN_M past it.
  const pathEndM = reachOn(path, reachM + OTHER_PATH_MARGIN_M);
  let at = fromM + OTHER_SAMPLE_M;
  while (at < reachM) at += OTHER_SAMPLE_M;
  for (; at < pathEndM; at += OTHER_SAMPLE_M) count = pushBox(frame, count, at);
  count = pushBox(frame, count, pathEndM);
  frame.pathEnd = count;
  if (path.reversed === true) {
    for (at = pathEndM + OTHER_SAMPLE_M; at < path.lengthM; at += OTHER_SAMPLE_M) {
      count = pushBox(frame, count, at);
    }
    count = pushBox(frame, count, path.lengthM);
  }
  frame.wayEnd = count;
  writeBounds(frame.sweepBounds, frame.boxes, 0, 4 * count);
  frame.boxesBuilt = true;
}

/**
 * Builds the frame's own Rule 1 corridor boxes, SWEEP_STEP_M apart, once per step. A walker may turn far
 * within less than that: its boxes half way round each bend and at the end of it are there too.
 */
function ensureCorridor(frame: ActorFrame): void {
  if (frame.corridorBuilt) return;
  const { definition, lookPath: path, distanceM: fromM } = frame;
  const end = reachOn(path, frame.aheadM);
  let count = 0;
  const add = (distanceM: number) => {
    if (frame.corridor.length < 8 * (count + 1)) {
      const grown = new Float64Array(frame.corridor.length * 2);
      grown.set(frame.corridor);
      frame.corridor = grown;
      const heights = new Float64Array(frame.corridorY.length * 2);
      heights.set(frame.corridorY);
      frame.corridorY = heights;
    }
    writeBox(frame.corridor, 8 * count, definition, path, distanceM, 0);
    if (frame.stacked) frame.corridorY[count] = floorYHere(definition);
    count += 1;
  };
  for (let distanceM = fromM; distanceM < end; distanceM += SWEEP_STEP_M) add(distanceM);
  add(Math.max(end, fromM));
  if (definition.kind === 'pedestrian') {
    for (let i = 1; i < path.points.length - 1; i += 1) {
      const atM = path.cumulativeM[i], bendM = path.reachM[i];
      if (atM >= fromM && atM < end) add(atM);
      if (bendM > 0 && atM + bendM >= fromM && atM + bendM < end) add(atM + bendM);
    }
  }
  frame.corridorCount = count;
  writeBounds(frame.corridorBounds, frame.corridor, 0, 4 * count);
  frame.corridorBuilt = true;
}

/** The frame's corridor meets the other frame's box k. */
function corridorMeets(frame: ActorFrame, other: ActorFrame, k: number): boolean {
  if (boundsApart(frame.corridorBounds, 0, other.boxBounds, 4 * k)) return false;
  const heights = byHeight(frame.definition, other.definition);
  for (let c = 0; c < frame.corridorCount; c += 1) {
    if (heights && !level(frame.corridorY[c], other.boxY[k])) continue;
    if (flatOverlap(frame.corridor, 8 * c, 4, other.boxes, 8 * k, 4)) return true;
  }
  return false;
}

/** The stretches the two frames look ahead over meet. */
function corridorsMeet(a: ActorFrame, b: ActorFrame): boolean {
  ensureCorridor(a);
  ensureCorridor(b);
  if (boundsApart(a.corridorBounds, 0, b.corridorBounds, 0)) return false;
  const heights = byHeight(a.definition, b.definition);
  for (let i = 0; i < a.corridorCount; i += 1) {
    for (let j = 0; j < b.corridorCount; j += 1) {
      if (heights && !level(a.corridorY[i], b.corridorY[j])) continue;
      if (flatOverlap(a.corridor, 8 * i, 4, b.corridor, 8 * j, 4)) return true;
    }
  }
  return false;
}

/** The two frames head the same way: one beside or behind the other, not across it. */
function goSameWay(a: ActorFrame, b: ActorFrame): boolean {
  return Math.cos(pointAlong(a.path, a.distanceM).yawRad - pointAlong(b.path, b.distanceM).yawRad)
    > SAME_WAY_COS;
}

/** The frame's present box is on the other's path ahead: it keeps going to clear it, not stopping there. */
function isClearing(frame: ActorFrame, other: ActorFrame): boolean {
  const end = frame.definition.kind === 'car' ? other.wayEnd : other.pathEnd;
  const heights = byHeight(frame.definition, other.definition);
  for (let k = 0; k < end; k += 1) {
    if (heights && !level(frame.boxY[0], other.boxY[k])) continue;
    if (k !== other.reachBox && !boundsApart(frame.boxBounds, 0, other.boxBounds, 4 * k)
      && flatOverlap(frame.boxes, 0, 4, other.boxes, 8 * k, 4)) return true;
  }
  return false;
}

/** The frame's way takes it away from where the other stands. */
function leadsAway(frame: ActorFrame, other: ActorFrame): boolean {
  locate(other.path, other.distanceM);
  const otherX = atX, otherZ = atZ;
  locate(frame.path, frame.distanceM);
  const nowM = Math.hypot(atX - otherX, atZ - otherZ);
  locate(frame.path, frame.distanceM + SWEEP_STEP_M);
  return Math.hypot(atX - otherX, atZ - otherZ) > nowM;
}

/**
 * The two frames' present boxes overlap and the frame is one to walk on out of the other: its way leads
 * away. Where both do, going the same way side by side they would stay in each other: the earlier entry
 * goes first. Going different ways, both at once come apart faster. A car stays: it stops for the walker.
 */
function walksOutOf(frame: ActorFrame, other: ActorFrame): boolean {
  if (byHeight(frame.definition, other.definition) && !level(frame.boxY[0], other.boxY[0])) return false;
  return flatOverlap(frame.boxes, 0, 4, other.boxes, 0, 4) && leadsAway(frame, other)
    && (other.definition.kind === 'car' || frame.index < other.index || !goSameWay(frame, other) || !leadsAway(other, frame));
}

const turnedBox = new Float64Array(8);

/**
 * The box, the first of its list, on a floor at boxY, meets the stretch another frame looks ahead over,
 * its present box included.
 */
function inCorridorOf(other: ActorFrame, box: Float64Array, boxY: number): boolean {
  ensureCorridor(other);
  for (let c = 0; c < other.corridorCount; c += 1) {
    if (!level(other.corridorY[c], boxY)) continue;
    if (flatOverlap(other.corridor, 8 * c, 4, box, 0, 4)) return true;
  }
  return false;
}

/** Turning on the spot, a walker's box is looked at this often: its corners reach furthest half way. */
const TURN_LOOK_RAD = Math.PI / 8;

/**
 * Turning on the spot on to `path` at distanceM, the frame's box would reach into the way of this other
 * actor, which is clear of it as it stands: one going by could not stop for it any more. Beside one that
 * stands only the box once turned counts: with no room to turn in, it first steps on as it faces (turnWalker).
 */
function turnsIntoAnother(frame: ActorFrame, frames: readonly (ActorFrame | undefined)[],
  path: PathGeometry, distanceM: number): ActorFrame | undefined {
  ensureBoxes(frame);
  locate(frame.path, frame.distanceM);
  const facesRad = yawHere() + frame.turnRad;
  locate(path, distanceM);
  const byRad = wrapAngle(facesRad - yawHere());
  // It turns where it stands: its floor is the same before and after.
  const turnedY = floorYHere(frame.definition);
  const looks = Math.ceil(Math.abs(byRad) / TURN_LOOK_RAD);
  return frames.find((other) => {
    if (other === undefined || other === frame || !sameActorFloor(frame.definition, other.definition)) return false;
    const y = byHeight(frame.definition, other.definition) ? turnedY : ANY_HEIGHT;
    if (inCorridorOf(other, frame.boxes, y)) return false;
    const goesBy = other.speedMps >= STOPPED_SPEED_MPS;
    for (let k = 0; k < (goesBy ? Math.max(looks, 1) : 1); k += 1) {
      writeBox(turnedBox, 0, frame.definition, path, distanceM, 0, 0, k === 0 ? 0 : byRad * k / looks);
      if (inCorridorOf(other, turnedBox, y)) return true;
    }
    return false;
  });
}

/** How far another actor may come nearer while a walker turns: a step of each. */
const TURN_SPARE_M = 0.02;

/** Turned by turnRad from its path, the walker's box touches the learner, or another actor within spareM. */
function touchesTurned(frames: readonly (ActorFrame | undefined)[], index: number, definition: ActorDefinition,
  path: PathGeometry, distanceM: number, turnRad: number, spareM: number): boolean {
  if (overlapsLearner(definition, path, distanceM, 0, turnRad)) return true;
  writeBox(turnedBox, 0, definition, path, distanceM, spareM, 0, turnRad);
  const x = atX, z = atZ, y = floorYHere(definition);
  return frames.some((other, k) => {
    if (other === undefined || k === index || !sameActorFloor(definition, other.definition)) return false;
    const { definition: { halfExtentsM: [halfWidthM, , halfLengthM] } } = other;
    const reachM = Math.hypot(halfWidthM, halfLengthM) + 1;
    writeBox(giveWayOther, 0, other.definition, other.path, other.distanceM, 0, 0, other.turnRad);
    return Math.abs(atX - x) < reachM && Math.abs(atZ - z) < reachM
      && level(heightAgainst(other.definition, definition), byHeight(definition, other.definition) ? y : ANY_HEIGHT)
      && flatOverlap(turnedBox, 0, 4, giveWayOther, 0, 4);
  });
}

/** Turned further than this from its way a walker stands and turns on the spot; from there on it walks as it turns. */
const TURN_STANDING_RAD = Math.PI / 3;
/** A walker this near its path's direction turns with the path, which its look ahead has already swept. */
const TURN_WITH_PATH_RAD = 0.03;

/**
 * Turns a walker by at most WALKER_TURN_RAD_S: along its path, or towards the way it stepped out of while it
 * waits there for a car. It never turns a corner of its box into the learner or another actor: with no room
 * it stays as it faces and steps on (turnStuck). `before` is the walker at the start of the step.
 */
function turnWalker(state: ActorWorldState, index: number, before: ActorCursor, after: ActorCursor,
  frames: readonly (ActorFrame | undefined)[], dtS: number): ActorCursor {
  const definition = definitionOf(state.schedule, index);
  if (before.turnRad === 0 && !after.facesWay && before.distanceM === after.distanceM
    && before.detour === after.detour) return after;
  const path = pathOf(state, index, after);
  locate(path, after.distanceM);
  // Walking on along a straight piece.
  if (before.turnRad === 0 && !after.facesWay && before.detour === after.detour && atTurnPerM === 0
    && path.legs === undefined && Math.abs(after.distanceM - before.distanceM) < SWEEP_STEP_M / 2) return after;
  const pathRad = yawHere();
  locate(pathOf(state, index, before), before.distanceM);
  const fromRad = wrapAngle(yawHere() + before.turnRad - pathRad);
  // The way lies on the side opposite the step; left is +.
  const aside = after.facesWay && before.detour === after.detour ? path.aside : undefined;
  const towardsRad = aside === undefined ? 0 : -Math.sign(aside.lateralM) * Math.PI / 2;
  const leftRad = wrapAngle(towardsRad - fromRad);
  const mostRad = WALKER_TURN_RAD_S * dtS;
  const turnRad = Math.abs(leftRad) <= mostRad ? towardsRad : fromRad + Math.sign(leftRad) * mostRad;
  let turnStuck = false;
  if (Math.abs(fromRad) > TURN_WITH_PATH_RAD) {
    const touches = (atRad: number, spareM: number) =>
      touchesTurned(frames, index, definition, path, after.distanceM, atRad, spareM);
    // The whole turn has room, or it does not begin.
    const looks = Math.ceil(Math.abs(leftRad) / TURN_LOOK_RAD);
    turnStuck = touches(turnRad, TURN_SPARE_M);
    for (let k = 1; k <= looks && !turnStuck; k += 1) turnStuck = touches(fromRad + leftRad * k / looks, TURN_SPARE_M);
    turnStuck &&= !touches(fromRad, 0);
  }
  const turnedRad = turnStuck ? fromRad : turnRad;
  // Those that turn after it in this step see it as it now faces.
  const own = frames[index];
  if (own !== undefined) own.turnRad = turnedRad;
  return { ...after, turnRad: turnedRad, turnStuck };
}

/** In a bend pathsApart looks at the box in pieces of at most this much turn, and this part of its half width long. */
const PATHS_APART_TURN_RAD = Math.PI / 90;
const PATHS_APART_PIECE = 0.2;

/** What an actor may cover somewhere along its way, with its bounds. */
interface Slab { readonly corners: readonly Vec3Data[]; readonly bounds: Float64Array }
const slabOf = (corners: readonly Vec3Data[]): Slab => {
  const bounds = new Float64Array(4);
  writeBounds(bounds, Float64Array.from(corners.flatMap(([x, , z]) => [x, z])), 0, corners.length);
  return { corners, bounds };
};

/** All that an actor's box covers on its scheduled path, and a little more: one box for each straight piece, and some for each bend. */
function sweptSlabs(definition: ActorDefinition, path: PathGeometry): readonly Slab[] {
  const { points, cumulativeM, reachM } = path;
  const { halfExtentsM: [halfWidthM, , halfLengthM] } = definition;
  const slabs: Slab[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, z0] = points[i - 1], [x1, z1] = points[i];
    slabs.push(slabOf(orientedRectangle([(x0 + x1) / 2, 0, (z0 + z1) / 2], halfWidthM + PATHS_APART_SLACK_M,
      (cumulativeM[i] - cumulativeM[i - 1]) / 2 + halfLengthM + PATHS_APART_SLACK_M, Math.atan2(x0 - x1, z0 - z1))));
  }
  const box = new Float64Array(8);
  for (let i = 0; i < points.length; i += 1) {
    if (reachM[i] === 0) continue;
    locate(path, cumulativeM[i]);
    const pieces = Math.ceil(2 * reachM[i]
      * Math.max(atTurnPerM / PATHS_APART_TURN_RAD, 1 / (PATHS_APART_PIECE * halfWidthM)));
    const halfM = reachM[i] / pieces;
    for (let k = 0; k < pieces; k += 1) {
      writeBox(box, 0, definition, path, cumulativeM[i] - reachM[i] + (2 * k + 1) * halfM, PATHS_APART_BEND_SLACK_M, halfM);
      slabs.push(slabOf([0, 1, 2, 3].map((corner): Vec3Data => [box[2 * corner], 0, box[2 * corner + 1]])));
    }
  }
  return slabs;
}

/** Static: the two scheduled paths' swept boxes can never touch (computed once per world). */
function pathsApart(a: ActorDefinition, aPath: PathGeometry, b: ActorDefinition, bPath: PathGeometry): boolean {
  const bSlabs = sweptSlabs(b, bPath);
  return sweptSlabs(a, aPath).every((slab) => bSlabs.every((other) =>
    boundsApart(slab.bounds, 0, other.bounds, 0) || !polygonsOverlap(slab.corners, other.corners)));
}

const PATHS_APART_SLACK_M = 0.05;
/** Less in a bend: aslant it reaches further, and the boxes there already cover more than the actor does. */
const PATHS_APART_BEND_SLACK_M = 0.01;

function decelOf(definition: ActorDefinition): number {
  return definition.kind === 'car'
    ? CAR_DECEL_MPS2
    : (definition.cruiseMps * definition.cruiseMps) / (2 * PEDESTRIAN_STOP_DISTANCE_M);
}

/** The pieces of the way back from a place on a path to the path's start. */
function legsBack({ path, distanceM }: PathPlace): readonly Omit<PathLeg, 'startM'>[] {
  if (path.legs === undefined) return [{ path, fromM: distanceM, sign: -1 }];
  const legs: Omit<PathLeg, 'startM'>[] = [];
  for (let k = path.legs.length - 1; k >= 0; k -= 1) {
    const { startM, fromM, sign, path: on } = path.legs[k];
    const endM = Math.min(distanceM, path.legs[k + 1]?.startM ?? path.lengthM);
    if (endM > startM || (k === 0 && legs.length === 0)) {
      legs.push({ path: on, fromM: fromM + sign * (endM - startM), sign: sign > 0 ? -1 : 1 });
    }
  }
  return legs;
}

/**
 * The way back from the first place to its path's start, on from the second place to its path's start, and
 * so on: over the very places the actor came by. It turns round, or, `reversed`, backs out tail first.
 */
function wayBack(places: readonly PathPlace[], reversed = false): PathGeometry {
  const points: GroundPoint[] = [], cumulativeM: number[] = [], reachM: number[] = [], heightsM: number[] = [];
  const add = (atM: number, x: number, z: number, y: number, bendM: number) => {
    points.push([x, z]);
    cumulativeM.push(atM);
    reachM.push(bendM);
    heightsM.push(y);
  };
  const legs: PathLeg[] = [];
  let startM = 0;
  for (const place of places) {
    const back = legsBack(place);
    back.forEach((leg, k) => {
      const { path, fromM, sign } = leg;
      // A leg ends where the next begins on what it came by, the last at the start of its path.
      const cameBy = place.path.legs;
      const toM = cameBy === undefined ? 0 : cameBy[back.length - 1 - k].fromM;
      legs.push({ ...leg, startM });
      if (points.length === 0) {
        locate(path, fromM);
        add(0, atX, atZ, atY, 0);
      }
      const count = path.points.length;
      for (let n = 0; n < count; n += 1) {
        const i = sign < 0 ? count - 1 - n : n;
        const alongM = sign * (path.cumulativeM[i] - fromM);
        if (alongM <= 1e-9 || alongM >= sign * (toM - fromM) - 1e-9) continue;
        add(startM + alongM, path.points[i][0], path.points[i][1], path.heightsM?.[i] ?? 0, path.reachM[i]);
      }
      startM += Math.abs(toM - fromM);
      locate(path, toM);
      if (startM > cumulativeM[cumulativeM.length - 1] || points.length === 1) add(startM, atX, atZ, atY, 0);
    });
  }
  return {
    points, cumulativeM, lengthM: startM, reachM: Float64Array.from(reachM), legs,
    ...(places[0].path.heightsM === undefined ? {} : { heightsM }),
    ...(reversed ? { reversed: true as const } : {}),
  };
}

/**
 * A walker's turn-back, from where it is all the way to its route's start: back along the route
 * when on it, else back along the step-aside to where it left the route and on along the route.
 * Off the route with no known route distance, just the current path reversed.
 */
function routeTurnBackPath(scheduled: PathGeometry, path: PathGeometry, cursor: ActorCursor,
  distanceM: number, routeOffsetM: number | null): PathGeometry {
  if (routeOffsetM !== null) return wayBack([{ path: scheduled, distanceM: distanceM + routeOffsetM }]);
  const startRouteM = cursor.stepAside ? path.aside?.startRouteM ?? null : null;
  const here = { path, distanceM };
  return wayBack(startRouteM === null ? [here] : [here, { path: scheduled, distanceM: startRouteM }]);
}

/** The actor leaves only at an end of its route (see `heldAgain` of ActorDetour). */
function turnsRound(definition: ActorDefinition): boolean {
  return definition.detour.kind === 'turn-back' && definition.detour.heldAgain === 'turn-round';
}

/** A walker that turns round is on its way back to its route's start. */
function onWayBack(definition: ActorDefinition, cursor: ActorCursor): boolean {
  return turnsRound(definition) && cursor.detour !== null && !cursor.stepAside;
}

/**
 * A held walker that turns round. On its way out it sets off back to its route's start: along the route
 * when on it, else the way it came, step-asides and all. On its way back it takes up the way it was on
 * where it stands. `cursor` is the walker's before this step, distanceM where it is on `path` now.
 */
function turnedRound(definition: ActorDefinition, scheduled: PathGeometry, path: PathGeometry,
  cursor: ActorCursor, distanceM: number): Pick<ActorCursor, 'detour' | 'distanceM' | 'stepAside'> {
  if (onWayBack(definition, cursor)) {
    let on = path.leftFrom!;
    let backM = distanceM;
    while (backM > on.distanceM && on.path.leftFrom !== undefined) {
      backM -= on.distanceM;
      on = on.path.leftFrom;
    }
    const onRoute = on.path === scheduled;
    return {
      detour: onRoute ? null : on.path, distanceM: Math.max(0, on.distanceM - backM), stepAside: !onRoute,
    };
  }
  const routeOffsetM = routeOffsetOf(cursor, path);
  const leftFrom: PathPlace = routeOffsetM === null ? { path, distanceM }
    : { path: scheduled, distanceM: distanceM + routeOffsetM };
  const places: PathPlace[] = [];
  for (let on: PathPlace | undefined = leftFrom; on !== undefined; on = on.path.leftFrom) places.push(on);
  return { detour: { ...wayBack(places), leftFrom }, distanceM: 0, stepAside: false };
}

/** Where distanceM is on the straight lines between the path's points, bends left out, moved lateralM to the left. */
function besideLine({ points, cumulativeM, heightsM }: PathGeometry, distanceM: number, lateralM: number,
): { readonly point: GroundPoint; readonly heightM: number } {
  let i = 0;
  while (i < points.length - 2 && distanceM > cumulativeM[i + 1]) i += 1;
  const [x0, z0] = points[i], [x1, z1] = points[i + 1];
  const lengthM = cumulativeM[i + 1] - cumulativeM[i];
  const t = lengthM > 0 ? (distanceM - cumulativeM[i]) / lengthM : 0;
  const straightM = Math.hypot(x1 - x0, z1 - z0) || 1;
  // Heading (dx, dz); left of travel is (dz, -dx).
  return {
    point: [x0 + (x1 - x0) * t + (z1 - z0) / straightM * lateralM, z0 + (z1 - z0) * t - (x1 - x0) / straightM * lateralM],
    heightM: heightsM === undefined ? 0 : heightsM[i] + (heightsM[i + 1] - heightsM[i]) * t,
  };
}

/** The shortest a car's or walker's move to the side is, along its path. */
function detourTransitionM(kind: ActorKind, lateralM: number): number {
  const gentleM = Math.max(DETOUR_MIN_TRANSITION_M, Math.abs(lateralM) / Math.tan(DETOUR_MAX_YAW_RAD));
  return kind === 'car' ? Math.max(gentleM, shortestLaneChangeM(lateralM)) : gentleM;
}

/** Collects the points of a detour, with their heights and, for a car's lane change, how far their bends reach. */
class DetourPoints {
  readonly points: GroundPoint[] = [];
  readonly #heightsM: number[] = [];
  readonly #reachM: (number | undefined)[] = [];
  readonly #path: PathGeometry;
  readonly #kind: ActorKind;
  /** Up to this point corners are tight. */
  #tightTo = Infinity;

  /** From where the actor is on `path`, as it faces there: a car first goes on that way for joinM. */
  constructor(kind: ActorKind, path: PathGeometry, distanceM: number, joinM: number) {
    this.#path = path;
    this.#kind = kind;
    locate(path, distanceM);
    this.#add([atX, atZ], atY);
    if (joinM > 0) {
      this.#add([atX - atSin * joinM, atZ - atCos * joinM],
        path.heightsM === undefined ? 0 : besideLine(path, distanceM + joinM, 0).heightM, joinM);
    }
  }

  get last(): number { return this.points.length - 1; }

  #add(point: GroundPoint, heightM: number, reachM?: number): void {
    this.points.push(point);
    this.#heightsM.push(heightM);
    this.#reachM.push(reachM);
  }

  /** Beside distanceM of the path. */
  beside(distanceM: number, lateralM: number, reachM?: number): void {
    const { point, heightM } = besideLine(this.#path, distanceM, lateralM);
    this.#add(point, heightM, reachM);
  }

  /** The path's own points past distanceM, from here on with its own corners. */
  restOf(distanceM: number): void {
    this.#tightTo = this.last;
    for (let i = 0; i < this.#path.points.length; i += 1) {
      if (this.#path.cumulativeM[i] > distanceM + 1e-9) this.#add(this.#path.points[i], this.#path.heightsM?.[i] ?? 0);
    }
  }

  build(): PathGeometry {
    return buildPath(this.points, (turnRad, i) => this.#reachM[i] ?? jointReachM(this.#kind, turnRad, i <= this.#tightTo),
      this.#path.heightsM === undefined ? undefined : this.#heightsM);
  }
}

/**
 * The remaining path shifted to the left of travel, after a short transition; as high as the path beside it.
 * A car changes over in two turns with the wheels to one side and then the other.
 */
function offsetPath(kind: ActorKind, path: PathGeometry, distanceM: number, lateralM: number,
  transitionM = detourTransitionM(kind, lateralM)): PathGeometry {
  const joinM = Math.min(distanceM + transitionM, path.lengthM);
  const jointM = kind === 'car' ? laneChangeJointM(lateralM, joinM - distanceM) : 0;
  const detour = new DetourPoints(kind, path, distanceM, jointM);
  detour.beside(joinM - jointM, lateralM, jointM > 0 ? jointM : undefined);
  for (const atM of path.cumulativeM) if (atM > joinM + 1e-9) detour.beside(atM, lateralM);
  return detour.build();
}

/** Beside a standing learner a car moves out over the shortest of these that keeps OFFSET_CLEAR_M away. */
const OFFSET_TRANSITIONS_M = [5, 7, 9, 12, 16];
const OFFSET_CLEAR_M = 0.1;

/**
 * An actor's 'offset' detour. Turning out, a car's tail swings the other way: with the loaded learner
 * right beside it, it moves out more gently. In its way there is no such path, and it stops again for it.
 */
function clearOffsetPath(definition: ActorDefinition, path: PathGeometry, distanceM: number, lateralM: number): PathGeometry {
  const { kind, halfExtentsM: [halfWidthM, halfHeightM, halfLengthM] } = definition;
  const usual = offsetPath(kind, path, distanceM, lateralM);
  if (kind !== 'car' || !learnerOnFloorOf(definition)) return usual;
  const grown: ActorDefinition = { ...definition,
    halfExtentsM: [halfWidthM + OFFSET_CLEAR_M, halfHeightM, halfLengthM + OFFSET_CLEAR_M] };
  const isClear = (way: PathGeometry) => !corridorBlocked(grown, way, 0, way.lengthM, learnerScratch.points, 0,
    learnerScratch.count, learnerScratch.bounds, learnerYFor(definition));
  if (isClear(usual)) return usual;
  for (const transitionM of OFFSET_TRANSITIONS_M) {
    if (transitionM <= detourTransitionM(kind, lateralM)) continue;
    const gentler = offsetPath(kind, path, distanceM, lateralM, transitionM);
    if (isClear(gentler)) return gentler;
  }
  return usual;
}

type PassDetour = Extract<ActorDetour, { readonly kind: 'pass' }>;

interface StepAsideOptions {
  readonly kind: StepAside['kind'];
  readonly sideLateralM: number;
  /** Route distance = source distance + this, from the step-aside's start on (null: unknown). */
  readonly routeOffsetM: number | null;
  /** Length of the step out; offsetPath's transition rule when absent. */
  readonly outM?: number;
  /** Still offset where the path ends, go across to that end. */
  readonly toEnd?: boolean;
}

/**
 * A step to the edge and back: shifts lateralM (left of travel is +) over offsetPath's transition
 * (or options.outM), stays offset for holdM, shifts back over offsetPath's transition, then
 * follows the path to its end. It is as high as the path beside it. From a step-aside that ends by going
 * across to its route's end (acrossFromM) it stays offset no further than that leg, and then goes there.
 */
function stepAsidePath(actor: ActorKind, path: PathGeometry, distanceM: number, lateralM: number,
  holdM: number, options: StepAsideOptions): PathGeometry {
  const transitionM = detourTransitionM(actor, lateralM);
  const straightM = path.aside?.acrossFromM ?? path.lengthM;
  const outM = Math.min(distanceM + (options.outM ?? transitionM), straightM);
  const holdEndM = Math.min(outM + holdM, straightM);
  const across = holdEndM + transitionM > straightM;
  const backM = across ? path.lengthM : holdEndM + transitionM;
  // A car turns twice on the way out and twice on the way in, this far from where each begins and ends.
  const outJointM = actor === 'car' ? laneChangeJointM(lateralM, outM - distanceM) : 0;
  const backJointM = actor === 'car' && !across ? laneChangeJointM(lateralM, transitionM) : 0;
  const reach = (jointM: number) => (jointM > 0 ? jointM : undefined);
  const detour = new DetourPoints(actor, path, distanceM, outJointM);
  detour.beside(outM - outJointM, lateralM, reach(outJointM));
  const out = detour.last;
  for (let i = 1; i < path.points.length - 1; i += 1) {
    const atM = path.cumulativeM[i];
    if (atM > outM + 1e-9 && atM < holdEndM - 1e-9) detour.beside(atM, lateralM);
  }
  if (holdEndM + backJointM > outM - outJointM + 1e-9) detour.beside(holdEndM + backJointM, lateralM, reach(backJointM));
  const holdEnd = detour.last;
  if (backM > holdEndM + 1e-9 || options.toEnd === true) detour.beside(backM - backJointM, 0, reach(backJointM));
  const back = detour.last;
  detour.restOf(backM);
  const built = detour.build();
  const backOnPathM = built.cumulativeM[back] + backJointM;
  const acrossFromM = across ? built.cumulativeM[holdEnd]
    : straightM < path.lengthM ? backOnPathM + straightM - backM : null;
  return {
    ...built,
    leftFrom: { path, distanceM },
    aside: {
      kind: options.kind,
      fromM: built.cumulativeM[out] + outJointM,
      toM: built.cumulativeM[holdEnd] - backJointM,
      backM: backOnPathM,
      sideLateralM: options.sideLateralM,
      lateralM,
      acrossFromM,
      startRouteM: options.routeOffsetM === null ? null : distanceM + options.routeOffsetM,
      routeOffsetM: options.routeOffsetM === null ? null
        : backM + options.routeOffsetM - backOnPathM,
    },
  };
}

/** On the leg across to the route's end (acrossFromM), which has no sides to step to. */
function isGoingAcross(path: PathGeometry, distanceM: number): boolean {
  const fromM = path.aside?.acrossFromM ?? null;
  return fromM !== null && distanceM >= fromM;
}

/** Room (left, right) off the line over the next spanM of route, from where the walker is. */
type RoomAhead = (spanM: number) => readonly [number, number];

/**
 * Walk round the (stopped) learner: step out steeply, far enough that the walker's box clears the
 * footprint by WALK_ROUND_MARGIN_M, and stay out until past the footprint's far end. It goes to
 * the authored step-aside side when that clears within the room there over the whole walk-round,
 * else to the other side when that does; null when neither does (the walker turns back instead).
 * One that turns round when held, and stands so close to the learner that turning steeply would take a
 * corner of its box into it, walks straight out to the side: a quarter turn takes no more room. It does
 * not go to a side where the learner is in the way of that. On the last leg across to its route's end
 * there is no way round.
 */
function walkRoundPath(definition: ActorDefinition, path: PathGeometry, distanceM: number,
  sideLateralM: number, roomAhead: RoomAhead, routeOffsetM: number | null,
): PathGeometry | null {
  if (isGoingAcross(path, distanceM)) return null;
  locate(path, distanceM);
  const x0 = atX, z0 = atZ;
  const leftX = -atCos, leftZ = atSin;
  const aheadX = -atSin, aheadZ = -atCos;
  const authored = sideLateralM < 0 ? -1 : 1;
  let leftM = 0, rightM = 0, aheadM = 0;
  for (let i = 0; i < learnerScratch.count; i += 1) {
    const dx = learnerScratch.points[2 * i] - x0, dz = learnerScratch.points[2 * i + 1] - z0;
    const across = dx * leftX + dz * leftZ;
    leftM = Math.max(leftM, across);
    rightM = Math.max(rightM, -across);
    aheadM = Math.max(aheadM, dx * aheadX + dz * aheadZ);
  }
  const [halfWidthM, , halfLengthM] = definition.halfExtentsM;
  const clearM = (sign: number) => (sign > 0 ? leftM : rightM) + halfWidthM + WALK_ROUND_MARGIN_M;
  for (const sign of [authored, -authored]) {
    const lateralM = sign * Math.max(clearM(sign), sign === authored ? Math.abs(sideLateralM) : 0);
    const goingOut = (outM: number): PathGeometry | null => {
      const holdM = Math.max(STEP_ASIDE_HOLD_M, aheadM + halfLengthM + WALK_ROUND_MARGIN_M - outM);
      const room = roomAhead(outM + holdM + detourTransitionM(definition.kind, lateralM));
      if (Math.abs(lateralM) > (sign > 0 ? room[0] : room[1]) + 1e-9) return null;
      return stepAsidePath(definition.kind, path, distanceM, lateralM, holdM,
        { kind: 'round', sideLateralM, routeOffsetM, outM, toEnd: turnsRound(definition) });
    };
    const steep = goingOut(Math.abs(lateralM) / Math.tan(WALK_ROUND_OUT_YAW_RAD));
    if (steep === null) continue;
    if (!turnsRound(definition) || !overlapsLearner(definition, steep, 0, 0)) return steep;
    const square = goingOut(0);
    if (square !== null && !corridorBlocked(definition, square, 0, square.aside!.fromM, learnerScratch.points, 0,
      learnerScratch.count, learnerScratch.bounds, learnerYFor(definition))) return square;
  }
  return null;
}

/**
 * Extra distance the learner is kept at: PASS_STANDOFF_M for a 'pass' car on its route inside its
 * stretch, 0 for any other actor and part-way through a pass.
 */
function passStandoffM(definition: ActorDefinition, cursor: ActorCursor, path: PathGeometry): number {
  if (definition.detour.kind !== 'pass') return 0;
  const offsetM = routeOffsetOf(cursor, path);
  if (offsetM === null) return 0;
  const [fromM, toM] = definition.detour.betweenM;
  const routeM = cursor.distanceM + offsetM;
  return routeM >= fromM && routeM <= toM ? PASS_STANDOFF_M : 0;
}

/** Time to drive the path from fromM to toM, from startMps on at the speeds the car would choose. */
function driveTimeS(state: ActorWorldState, definition: ActorDefinition, path: PathGeometry,
  fromM: number, toM: number, startMps: number): number {
  let speedMps = startMps;
  let timeS = 0;
  for (let at = fromM; at < toM; at += OTHER_SAMPLE_M) {
    const next = Math.min(targetSpeed(state, definition, path, at),
      Math.sqrt(speedMps * speedMps + 2 * ACCEL_MPS2[definition.kind] * OTHER_SAMPLE_M));
    timeS += 2 * OTHER_SAMPLE_M / (speedMps + next);
    speedMps = next;
  }
  return timeS;
}

/**
 * The longest hold of a pass from startRouteM that is back in lane by the end of the car's stretch
 * (and of its route).
 */
function longestHoldM(scheduled: PathGeometry, startRouteM: number, lateralM: number,
  betweenEndM: number): number {
  return Math.min(betweenEndM, scheduled.lengthM) - startRouteM - 2 * detourTransitionM('car', lateralM);
}

/** The pass that leaves the route at startRouteM and stays out over holdM of it. */
function passPath(definition: ActorDefinition, detour: PassDetour, scheduled: PathGeometry,
  startRouteM: number, holdM: number): PathGeometry {
  const { lateralM, betweenM } = detour;
  const options = { kind: 'pass', sideLateralM: lateralM, routeOffsetM: 0 } as const;
  const pass = stepAsidePath('car', scheduled, startRouteM, lateralM, holdM, options);
  const longestM = longestHoldM(scheduled, startRouteM, lateralM, betweenM[1]);
  const lookM = (definition.cruiseMps * definition.cruiseMps) / (2 * decelOf(definition))
    + LOOKAHEAD_MARGIN_M[definition.kind];
  const aside = pass.aside!;
  return {
    ...pass,
    aside: {
      ...aside,
      stayOut: {
        path: stepAsidePath('car', scheduled, startRouteM, lateralM, longestM + lookM, options),
        lastM: aside.fromM + longestM,
      },
    },
  };
}

const passOwn = new Float64Array(8);
const passOwnBounds = new Float64Array(4);
const passOther = new Float64Array(8);
const passOtherBounds = new Float64Array(4);

/**
 * The way round the stopped learner through the other lane for a 'pass' car standing at distanceM,
 * or null while there is none: off its route or outside its stretch, not back in lane by the
 * stretch's end, or not clear. Clear: the car's box, swept along the whole pass, meets neither the
 * learner nor the box of any other visible actor on its floor, from now until PASS_SPARE_S after
 * the pass, each driven at its cruise speed along its present path (even if it is standing now).
 * An actor that comes up to this car's present box first does not count beyond it (othersClear), so
 * a queue behind the car cannot keep it there.
 */
function clearPassPath(state: ActorWorldState, index: number, cursor: ActorCursor,
  path: PathGeometry, distanceM: number): PathGeometry | null {
  const definition = definitionOf(state.schedule, index);
  if (definition.detour.kind !== 'pass') return null;
  const { lateralM, betweenM } = definition.detour;
  const routeOffsetM = routeOffsetOf(cursor, path);
  if (routeOffsetM === null || distanceM + routeOffsetM < betweenM[0]) return null;
  const scheduled = state.paths[index];
  const startM = distanceM + routeOffsetM;
  locate(scheduled, startM);
  let farM = 0;
  for (let i = 0; i < learnerScratch.count; i += 1) {
    farM = Math.max(farM, (learnerScratch.points[2 * i] - atX) * -atSin
      + (learnerScratch.points[2 * i + 1] - atZ) * -atCos);
  }
  const holdM = Math.max(0,
    farM + definition.halfExtentsM[2] + PASS_CLEAR_M - detourTransitionM('car', lateralM));
  if (holdM >= longestHoldM(scheduled, startM, lateralM, betweenM[1])) return null;
  const pass = passPath(definition, definition.detour, scheduled, startM, holdM);
  const passM = pass.aside!.backM;
  if (corridorBlocked(definition, pass, 0, passM, learnerScratch.points, 0, learnerScratch.count,
    learnerScratch.bounds, learnerYFor(definition))) return null;
  const untilS = driveTimeS(state, definition, pass, 0, passM, 0) + PASS_SPARE_S;
  return othersClear(state, index, path, distanceM, pass, 0, untilS, false) ? pass : null;
}

/**
 * No other visible actor on the car's floor meets its box swept along the pass from passFromM until
 * it is back in lane, over the next untilS at its cruise speed along its present path (even if it
 * is standing now). An actor is followed only until it stops short of the car's present box (at
 * distanceM on path), as Rule 1b makes it: a queue behind the car does not count.
 * With heldByLearner it goes no further than the learner either.
 */
function othersClear(state: ActorWorldState, index: number, path: PathGeometry, distanceM: number,
  pass: PathGeometry, passFromM: number, untilS: number, heldByLearner: boolean): boolean {
  const definition = definitionOf(state.schedule, index);
  const passM = pass.aside!.backM;
  writeBox(passOwn, 0, definition, path, distanceM, 0);
  const passOwnY = state.stacked ? floorYHere(definition) : ANY_HEIGHT;
  writeBounds(passOwnBounds, passOwn, 0, 4);
  for (let j = 0; j < state.cursors.length; j += 1) {
    const other = state.cursors[j];
    const otherDefinition = definitionOf(state.schedule, j);
    if (j === index || !isVisible(other) || !sameActorFloor(definition, otherDefinition)) continue;
    const otherPath = pathOf(state, j, other);
    const ownY = byHeight(definition, otherDefinition) ? passOwnY : ANY_HEIGHT;
    const reachM = reachOn(otherPath, other.distanceM + otherDefinition.cruiseMps * untilS);
    for (let at = other.distanceM; ; at += OTHER_SAMPLE_M) {
      writeBox(passOther, 0, otherDefinition, otherPath, Math.min(at, reachM), 0);
      writeBounds(passOtherBounds, passOther, 0, 4);
      if (corridorBlocked(definition, pass, passFromM, passM, passOther, 0, 4, passOtherBounds,
        heightAgainst(otherDefinition, definition))) {
        return false;
      }
      if (at >= reachM || corridorBlocked(otherDefinition, otherPath, at,
        at + LOOKAHEAD_MARGIN_M[otherDefinition.kind], passOwn, 0, 4, passOwnBounds, ownY) || (heldByLearner
        && overlapsLearner(otherDefinition, otherPath, at, OTHER_SAMPLE_M))) break;
    }
  }
  return true;
}

let learnerOn = new Float64Array(8);
const learnerOnBounds = new Float64Array(4);

/**
 * The rest of the passing path from distanceM stays clear until the car is back in lane: of the
 * other actors (othersClear), and of the learner, now and driving on at its present velocity, with
 * PASS_CLEAR_M to spare ahead of it.
 */
function wayBackClear(state: ActorWorldState, index: number, pass: PathGeometry,
  distanceM: number, speedMps: number, learner: LearnerState): boolean {
  const definition = definitionOf(state.schedule, index);
  const { backM } = pass.aside!;
  const backS = driveTimeS(state, definition, pass, distanceM, backM, speedMps);
  if (!othersClear(state, index, pass, distanceM, pass, distanceM, backS, true)) return false;
  if (!learnerOnFloorOf(definition)) return true;
  const movedM = learner.signedSpeedMps * backS;
  const { points, count } = learnerScratch;
  if (learnerOn.length < points.length) learnerOn = new Float64Array(points.length);
  const fromM = Math.min(0, movedM);
  const spanM = Math.max(0, movedM) + PASS_CLEAR_M - fromM;
  const samples = Math.ceil(spanM / OTHER_SAMPLE_M);
  for (let k = 0; k <= samples; k += 1) {
    const atM = fromM + spanM * k / samples;
    for (let i = 0; i < count; i += 1) {
      learnerOn[2 * i] = points[2 * i] - Math.sin(learner.headingRad) * atM;
      learnerOn[2 * i + 1] = points[2 * i + 1] - Math.cos(learner.headingRad) * atM;
    }
    writeBounds(learnerOnBounds, learnerOn, 0, count);
    if (corridorBlocked(definition, pass, distanceM, backM, learnerOn, 0, count,
      learnerOnBounds, learnerYFor(definition))) return false;
  }
  return true;
}

/** Room kept, on top of the braking distance, to stop at the last point a pass can return from. */
const LAST_RETURN_MARGIN_M = 0.1;

/**
 * A passing car in the other lane decides at the end of its hold (or as late as it can still stop
 * at the last point it could be back in lane from) whether to go back in. While the way back is not
 * clear its hold runs on to that last point, and it looks again every PASS_RETRY_S. The path walked
 * so far is the same whatever the hold, so distanceM stays valid.
 */
function decideWayBack(state: ActorWorldState, index: number, cursor: ActorCursor,
  learner: LearnerState, dtS: number): ActorCursor {
  const definition = definitionOf(state.schedule, index);
  const pass = cursor.detour;
  const aside = pass?.aside;
  if (definition.detour.kind !== 'pass' || !pass || aside === undefined
    || aside.startRouteM === null || aside.stayOut === undefined
    || cursor.distanceM > aside.toM) return cursor;
  const { distanceM, speedMps } = cursor;
  const { startRouteM, stayOut: { lastM } } = aside;
  const { detour } = definition;
  const scheduled = state.paths[index];
  const holdUntil = (toM: number) =>
    passPath(definition, detour, scheduled, startRouteM, toM - aside.fromM);
  if (cursor.stayOutS !== null) {
    const stayOutS = cursor.stayOutS + dtS;
    if (stayOutS < PASS_RETRY_S - TIME_EPSILON_S || distanceM < aside.fromM) {
      return { ...cursor, stayOutS };
    }
    const fromHere = holdUntil(distanceM);
    return wayBackClear(state, index, fromHere, distanceM, speedMps, learner)
      ? { ...cursor, detour: fromHere, stayOutS: null } : { ...cursor, stayOutS: 0 };
  }
  const stopM = (speedMps * speedMps) / (2 * decelOf(definition));
  const nextM = distanceM + (speedMps + ACCEL_MPS2[definition.kind] * dtS) * dtS;
  if (nextM < Math.min(aside.toM, lastM - stopM - LAST_RETURN_MARGIN_M)) return cursor;
  // Too late to stop out there: go back in, and brake for the learner like any other car.
  if (distanceM + stopM > lastM
    || wayBackClear(state, index, pass, distanceM, speedMps, learner)) return cursor;
  return { ...cursor, detour: holdUntil(lastM), stayOutS: 0 };
}

/** Plan corners of the actor's box at distanceM. */
function planBox(definition: ActorDefinition, path: PathGeometry, distanceM: number): Point[] {
  writeBox(boxScratch, 0, definition, path, distanceM, 0);
  return [0, 2, 4, 6].map((k) => [boxScratch[k], boxScratch[k + 1]] as const);
}

const toVec3 = ([x, z]: Point): Vec3Data => [x, 0, z];

const DECISION_RANK: Readonly<Record<GapDecision, number>> = {
  go: 0, blocked: 1, yield: 2, committed: 3,
};

const walkerReachBounds = new Float64Array(4);
const learnerSweepBounds = new Float64Array(4);

/**
 * Nothing gapDecision looks at between fromM and toM can meet: neither the walker's boxes nor its way
 * grown by YIELD_CLOSE_M comes near the loaded learner, there or driving on for YIELD_GAP_S.
 */
function farFromLearner(definition: ActorDefinition, path: PathGeometry, fromM: number, toM: number,
  { headingRad, signedSpeedMps }: LearnerState): boolean {
  // The way is a hull of boxes, so no corner of it is sharper than a right angle: grown, its corners go
  // out by at most sqrt(2) times as much as its sides.
  writeCorridorBounds(walkerReachBounds, definition, path, fromM, toM, Math.SQRT2 * YIELD_CLOSE_M);
  const reachM = signedSpeedMps * YIELD_GAP_S;
  const dx = -Math.sin(headingRad) * reachM, dz = -Math.cos(headingRad) * reachM;
  const { bounds } = learnerScratch;
  learnerSweepBounds[0] = bounds[0] + Math.min(dx, 0);
  learnerSweepBounds[1] = bounds[1] + Math.min(dz, 0);
  learnerSweepBounds[2] = bounds[2] + Math.max(dx, 0);
  learnerSweepBounds[3] = bounds[3] + Math.max(dz, 0);
  return boundsApart(walkerReachBounds, 0, learnerSweepBounds, 0);
}

/**
 * gapDecision for a walker at distanceM: its box, and its next GAP_LOOKAHEAD_M in pieces, each the hull of
 * the boxes at its ends. The pieces end where each bend within it begins, half way round it, and where it
 * ends (one hull over the corner would cut it), and the strongest decision wins.
 */
function walkerGap(definition: ActorDefinition, path: PathGeometry, distanceM: number,
  learner: LearnerState): GapDecision {
  const endM = Math.min(distanceM + GAP_LOOKAHEAD_M, path.lengthM);
  if (farFromLearner(definition, path, distanceM, endM, learner)) return 'go';
  const own = planBox(definition, path, distanceM);
  const ownBox = own.map(toVec3);
  const floorY = floorYAtLearner(definition);
  let decision: GapDecision = 'go';
  let from = own;
  const piece = (to: Point[]) => {
    const next = gapDecision(ownBox, convexHull([...from, ...to]).map(toVec3), floorY, learner);
    if (DECISION_RANK[next] > DECISION_RANK[decision]) decision = next;
    from = to;
  };
  for (let i = 1; i < path.points.length - 1; i += 1) {
    const bendM = path.reachM[i];
    if (path.cumulativeM[i] + bendM <= distanceM || path.cumulativeM[i] - bendM >= endM) continue;
    for (let side = bendM > 0 ? -1 : 1; side <= 1; side += 1) {
      const atM = path.cumulativeM[i] + side * bendM;
      if (atM > distanceM && atM < endM) piece(planBox(definition, path, atM));
    }
  }
  piece(planBox(definition, path, endM));
  return decision;
}

/** Route distance = path distance + this, or null off the scheduled route (or not yet back). */
function routeOffsetOf(cursor: ActorCursor, path: PathGeometry): number | null {
  if (cursor.detour === null) return 0;
  const aside = path.aside;
  return cursor.stepAside && aside !== undefined && aside.routeOffsetM !== null
    && cursor.distanceM >= aside.backM ? aside.routeOffsetM : null;
}

/**
 * The route segment's yield rule where the walker is: 'aside' inside a step-aside (it keeps that
 * step's side and room), null on any other detour (off the route).
 */
function yieldRuleAt(yields: readonly PedestrianYield[], scheduled: PathGeometry,
  cursor: ActorCursor, path: PathGeometry): PedestrianYield | 'aside' | null {
  const offset = routeOffsetOf(cursor, path);
  if (offset === null) return cursor.stepAside && path.aside !== undefined ? 'aside' : null;
  const routeM = cursor.distanceM + offset;
  let segment = 0;
  while (segment < scheduled.points.length - 2
    && routeM > scheduled.cumulativeM[segment + 1]) segment += 1;
  return yields[Math.min(segment, yields.length - 1)] ?? null;
}

/**
 * Signed authored step-aside offset (left of travel +) where the walker is, or null on a crossing.
 * Inside a step-aside it keeps that step's side; back on the route it reads the route segment;
 * on any other detour it treats the ground as a crossing.
 */
function stepAsideLateral(yields: readonly PedestrianYield[], scheduled: PathGeometry,
  cursor: ActorCursor, path: PathGeometry): number | null {
  const rule = yieldRuleAt(yields, scheduled, cursor, path);
  if (rule === 'aside') return path.aside!.sideLateralM;
  if (rule === null || rule.kind === 'crossing') return null;
  return rule.side === 'left' ? rule.lateralM : -rule.lateralM;
}

const ROUTE_SLACK_M = 0.5;

/**
 * Room (left, right) the walker has off its line over the route from where it is to spanM on:
 * the least of the segments' authored roomM there (by default the step-aside offset on the
 * step-aside side, unbounded on the other). Inside a step-aside the walker's route distance is
 * known only to lie between the step-aside's start and that plus the distance walked, so the
 * whole of it counts, and the room on its side shrinks by the offset already taken. Off the
 * route (a turn-back) there is no room: a walker blocked there leaves.
 */
function roomAheadOf(yields: readonly PedestrianYield[], scheduled: PathGeometry,
  cursor: ActorCursor, path: PathGeometry): RoomAhead {
  const offset = routeOffsetOf(cursor, path);
  const aside = cursor.stepAside ? path.aside : undefined;
  const fromM = offset !== null ? cursor.distanceM + offset : aside?.startRouteM ?? null;
  const reachedM = offset !== null ? fromM : fromM === null ? null : fromM + cursor.distanceM;
  const takenM = offset === null && aside !== undefined ? aside.lateralM : 0;
  return (spanM) => {
    if (fromM === null || reachedM === null) return [0, 0];
    let left = Infinity, right = Infinity;
    for (let segment = 0; segment < scheduled.points.length - 1; segment += 1) {
      if (scheduled.cumulativeM[segment + 1] < fromM - ROUTE_SLACK_M) continue;
      if (scheduled.cumulativeM[segment] > reachedM + spanM + ROUTE_SLACK_M) break;
      const rule = yields[Math.min(segment, yields.length - 1)];
      const room: readonly [number, number] = rule.roomM
        ?? (rule.kind === 'crossing' ? [Infinity, Infinity]
          : rule.side === 'left' ? [rule.lateralM, Infinity] : [Infinity, rule.lateralM]);
      left = Math.min(left, room[0]);
      right = Math.min(right, room[1]);
    }
    return [left - Math.max(0, takenM), right - Math.max(0, -takenM)];
  };
}

interface ActorAdvance {
  readonly cursor: ActorCursor;
  readonly nearMiss: boolean;
  readonly contact: boolean;
}

function advanceActor(
  state: ActorWorldState,
  index: number,
  stepStart: ActorCursor,
  learner: LearnerState,
  timeS: number,
  dtS: number,
  frames: readonly (ActorFrame | undefined)[],
): ActorAdvance {
  const definition = definitionOf(state.schedule, index);
  let cursor = stepStart;
  let path = pathOf(state, index, cursor);
  const learnerSpeed = Math.abs(learner.signedSpeedMps);
  const decel = decelOf(definition);

  // Ambient walkers with yields: Rule 1's learner check is the yield-or-go gap decision.
  const yields = state.schedule.kind === 'ambient' && definition.kind === 'pedestrian'
    ? definition.yields : undefined;
  const decision = yields === undefined ? null
    : walkerGap(definition, path, cursor.distanceM, learner);
  // Back on its line (never stepped aside, or past the last step-aside's rejoin), a walker on an
  // along segment steps to the edge now and stops there.
  const backOnLine = !cursor.stepAside
    || (path.aside !== undefined && cursor.distanceM > path.aside.backM);
  if (yields !== undefined && decision === 'yield' && backOnLine && !isGoingAcross(path, cursor.distanceM)) {
    const lateralM = stepAsideLateral(yields, state.paths[index], cursor, path);
    if (lateralM !== null) {
      const detour = stepAsidePath(definition.kind, path, cursor.distanceM, lateralM, STEP_ASIDE_HOLD_M,
        { kind: 'yield', sideLateralM: lateralM, routeOffsetM: routeOffsetOf(cursor, path),
          toEnd: turnsRound(definition) });
      cursor = {
        ...cursor, distanceM: 0, blockedS: 0, yieldS: 0, detour, stepAside: true, walkOnAtEdge: false,
        strideBaseM: cursor.strideBaseM + cursor.distanceM,
      };
      path = detour;
    }
  }
  if (cursor.stepAside && path.aside?.kind === 'pass') {
    cursor = decideWayBack(state, index, cursor, learner, dtS);
    path = pathOf(state, index, cursor);
  }
  // A stepped-aside walker yielding is walking out to, waiting at, or (once that wait has timed
  // out) walking on along the edge. Only a 'yield' step-aside walks out to the edge for a moving
  // car; on a walk-round the walker waits where it is until it is fully out.
  const aside = cursor.stepAside ? path.aside : undefined;
  const yieldingAside = decision === 'yield' && aside !== undefined
    && cursor.distanceM <= aside.toM && (aside.kind === 'yield' || cursor.distanceM >= aside.fromM);
  const approachingEdge = yieldingAside && cursor.distanceM < aside!.fromM;
  const walkingOn = yieldingAside && cursor.walkOnAtEdge;

  // Rule 1: corridor ahead.
  const aheadM = aheadOf(definition, cursor);
  const learnerAhead = decision !== null
    ? decision === 'yield' || decision === 'blocked'
    : learnerOnFloorOf(definition) && corridorBlocked(definition,
      lookPathOf(definition, cursor, path), cursor.distanceM,
      aheadM + passStandoffM(definition, cursor, path), learnerScratch.points, 0,
      learnerScratch.count, learnerScratch.bounds, learnerYFor(definition));
  // Rule 1b: other actors in the corridor (never near misses or contacts). Deadlock-free:
  // - another actor's CURRENT box is always yielded to, whatever the schedule order, except that of two
  //   walkers that turn round (turnsRound) and stand in each other, one whose way leads out walks on, as
  //   does such a walker standing in a car;
  // - its projected boxes (next OTHER_HORIZON_S) only when it is an earlier schedule entry or is
  //   committed (held by the learner, or leaving on a detour), and only while this actor's own box
  //   is not already on the other's path ahead (then stopping would leave it there; keep clearing);
  // - a detouring actor yields only to other actors' current boxes (never to projections), but for the
  //   exceptions below, and a detourer held BLOCKED_WAIT_S simply finishes. One that turns round
  //   (turnsRound) turns instead, on its way back after BLOCKED_ON_WAY_BACK_WAIT_S: turned round, it no
  //   longer faces what held it, or, if they stand in each other, its way leads out. It waits for the
  //   room to turn in, but of two standing side by side the earlier entry goes back without it;
  // - except that a passing car also yields to the projection of an actor clearing its path, which
  //   will not stop for it;
  // - a car keeps off the whole way back of a reversing car (a detourer), not only its projection:
  //   stopped on it, nose to its tail, the two would wait for each other for good;
  // - two walkers face to face, each on the other's path ahead, both stop while there is room for both
  //   to: neither can clear, and each alone allows only for its own way to a stop;
  // - a walker that turns round when held yields to a car's projection on its detours too, unless it
  //   is already in the car's way: a car cannot stop for one that steps out right in front of it;
  // - where the ways of two walkers on a detour cross, the later entry yields to the earlier one's
  //   projection too: each looking out for the other's box alone, both would step into the crossing;
  // - of two walkers that turn round, one with the other on its path ahead, but not on the other's own,
  //   yields to the other's projection whatever the order: the other is clearing that path, towards it,
  //   and does not stop.
  // A mutual hold (both boxes in each other's corridors) ends via the Rule 5 detour timer, which
  // 'wait' and 'pass' cars do not have: their routes must not let one arise.
  const own = frames[index];
  const passing = cursor.stepAside && path.aside?.kind === 'pass';
  const yieldsTo = (other: ActorFrame | undefined): boolean => {
    if (own === undefined || other === undefined || other === own) return false;
    if (!sameActorFloor(own.definition, other.definition)) return false;
    if (!own.onDetour && !other.onDetour
      && state.apart[index * state.cursors.length + other.index]) return false;
    if (boundsApart(own.reachBounds, 0, other.reachBounds, 0)) return false;
    ensureCorridor(own);
    ensureBoxes(other);
    if (boundsApart(own.corridorBounds, 0, other.sweepBounds, 0)) return false;
    ensureBoxes(own);
    const walkers = own.definition.kind === 'pedestrian' && other.definition.kind === 'pedestrian';
    const bothTurnRound = walkers && turnsRound(own.definition) && turnsRound(other.definition);
    // It stays here to turn round and walk back over a road, so it looks for cars coming, as on its way out.
    const crossesCar = turnsRound(own.definition) && other.definition.kind === 'car';
    if (corridorMeets(own, other, 0)) return !((bothTurnRound || crossesCar) && walksOutOf(own, other));
    if (walkers && isClearing(own, other) && isClearing(other, own) && corridorsMeet(own, other)) return true;
    const laterAcross = walkers && other.onDetour && other.index < index && !goSameWay(own, other);
    const comesAtIt = bothTurnRound && !goSameWay(own, other) && isClearing(other, own);
    if (own.onDetour && !laterAcross && !comesAtIt && !crossesCar && (!passing || !isClearing(other, own))) return false;
    if (!own.onDetour && !(other.index < index || other.committed || comesAtIt)) return false;
    // A yield-or-go walker also yields to the other's path just ahead of its projection: an
    // actor pulling away from a stop projects almost nothing at first, and a walker brakes late.
    const projectionEnd = yields !== undefined && !own.onDetour ? other.pathEnd
      : definition.kind === 'car' && other.path.reversed === true ? other.wayEnd
        : other.projectionEnd;
    let projected = false;
    for (let k = 1; k < projectionEnd && !projected; k += 1) {
      projected = corridorMeets(own, other, k);
    }
    return projected && ((own.onDetour && passing) || !isClearing(own, other));
  };
  // A yield-or-go walker still yields to other actors while it waits for the learner.
  const actorAhead = (decision !== null || !learnerAhead) && frames.some(yieldsTo);
  const wayOpen = !learnerAhead && !actorAhead;
  const givesWayAt = (forLearner: boolean): boolean =>
    definition.furtherGiveWays?.some(({ stretchM, currentOnly, learnerOnly }) =>
      (learnerOnly === true) === forLearner
      && giveWayHeld(state, index, cursor, definition, path, stretchM, currentOnly, forLearner, learner)) === true;
  const givesWayToLearner = wayOpen && givesWayAt(true);
  const giveWay = givesWayToLearner || (wayOpen
    && (giveWayHeld(state, index, cursor, definition, path, definition.giveWayM,
      definition.giveWayCurrentOnly === true, false, learner) || givesWayAt(false)));
  const braking = learnerAhead;
  const slowing = (learnerAhead && !approachingEdge && !walkingOn) || actorAhead || giveWay;
  // Rule 3: near miss on entering the corridor while the learner is moving.
  // Latched per encounter; re-armed only after the corridor has been clear for NEAR_MISS_REARM_S.
  const nearMiss = braking && !cursor.encounterLatched && learnerSpeed > MOVING_SPEED_MPS;
  const clearS = braking ? 0 : cursor.clearS + dtS;
  const encounterLatched = braking
    || (cursor.encounterLatched && clearS < NEAR_MISS_REARM_S - TIME_EPSILON_S);
  // Rule 1/1b and give-way brake hard; otherwise ease towards the target speed (above it only
  // for an ambient car capped by a corner or the weather, which slows at the comfort rate).
  // A walker walking out to the edge brakes to stop there; a committed walker hurries across.
  // A passing car staying out stops where it could last return.
  const stayingOut = cursor.stayOutS !== null;
  const targetMps = slowing ? 0
    : approachingEdge && !walkingOn ? Math.min(definition.cruiseMps,
      Math.sqrt(2 * decel * (aside!.fromM - cursor.distanceM)))
      : decision === 'committed' ? definition.cruiseMps * COMMITTED_PACE
        : stayingOut ? Math.min(targetSpeed(state, definition, path, cursor.distanceM),
          Math.sqrt(2 * decel * (aside!.toM - cursor.distanceM)))
          : targetSpeed(state, definition, path, cursor.distanceM);
  let speedMps = slowing
    ? Math.max(0, cursor.speedMps - decel * dtS)
    : cursor.speedMps > targetMps
      ? Math.max(targetMps, cursor.speedMps - (stayingOut ? decel : COMFORT_DECEL_MPS2) * dtS)
      : Math.min(targetMps, cursor.speedMps + ACCEL_MPS2[definition.kind] * dtS);
  let distanceM = cursor.distanceM + speedMps * dtS;
  if (stayingOut && distanceM >= aside!.toM) { distanceM = aside!.toM; speedMps = 0; }
  // A walker facing another way turns first; and as it faces, it does not walk a corner of its box into anyone.
  if (cursor.turnRad !== 0 && ((Math.abs(cursor.turnRad) > TURN_STANDING_RAD && !cursor.turnStuck)
    || (touchesTurned(frames, index, definition, path, distanceM, cursor.turnRad, 0)
      && !touchesTurned(frames, index, definition, path, cursor.distanceM, cursor.turnRad, 0)))) {
    distanceM = cursor.distanceM;
    speedMps = 0;
  }

  // Rule 2: coach guard. A reversing car draws away from the learner at its nose: only one on its
  // way back holds it. A car that moves out round a learner who stands has looked for a way that is clear
  // (clearOffsetPath) and may go as near.
  const coachGapM = definition.kind === 'car' && definition.detour.kind === 'offset' && cursor.detour !== null
    && learnerSpeed < MOVING_SPEED_MPS ? OFFSET_CLEAR_M / 2 : COACH_GAP_M;
  const coachHeld = state.rules === 'coach' && (path.reversed !== true || learnerAhead)
    && overlapsLearner(definition, path, distanceM, coachGapM);
  if (coachHeld) {
    if (overlapsLearner(definition, path, cursor.distanceM, coachGapM)) {
      distanceM = cursor.distanceM;
    } else {
      let low = cursor.distanceM;
      let high = distanceM;
      for (let i = 0; i < 16; i += 1) {
        const mid = (low + high) / 2;
        if (overlapsLearner(definition, path, mid, coachGapM)) high = mid;
        else low = mid;
      }
      distanceM = low;
    }
    speedMps = 0;
  }

  let finished = path.laps === undefined && distanceM >= path.lengthM;
  if (finished) { distanceM = path.lengthM; speedMps = 0; }
  const entry = state.schedule.kind === 'lesson' ? state.schedule.entries[index] : null;
  const triggeredAtS = cursor.triggeredAtS;
  if (entry !== null && triggeredAtS !== null
    && timeS - triggeredAtS >= LESSON_LIFETIME_S - TIME_EPSILON_S) finished = true;

  // Rule 4: contact after the move.
  const contact = !finished && overlapsLearner(definition, path, distanceM, 0, cursor.turnRad);
  // Over the seam of a circuit: on from its start, the stride running on.
  let { strideBaseM } = cursor;
  if (path.laps !== undefined && distanceM >= path.lengthM) {
    distanceM -= path.lengthM;
    strideBaseM += path.lengthM;
  }

  // Rule 5: held. blockedS counts while the actor is stopped by the learner (its corridor, or the
  // coach guard) or by another actor; while the learner stays in the corridor but the actor is not
  // stopped it pauses; it resets only once neither holds the actor. Detour after BLOCKED_WAIT_S
  // when the learner is truly stopped (or another actor holds it), or after HELD_BY_LEARNER_MAX_S
  // whatever the learner does (a creeping or rocking learner cannot hold an actor for ever).
  // A give-way hold counts apart, in giveWayS: it grows while stopped for the give-way, is kept
  // while the car stays stopped for any cause, and resets once the car moves (so an actor crossing
  // ahead of a car waiting at a pinch starts its own BLOCKED_WAIT_S, and alternating causes
  // cannot hold the car for ever).
  // A yield-or-go walker's 'yield' waits count in yieldS, not blockedS: its walk-round round a
  // stopped learner needs HELD_BY_LEARNER_MAX_S of genuine 'blocked' (a learner rocking through
  // zero pauses it, never resets it), while its edge wait times out on the two together.
  const stopped = speedMps < STOPPED_SPEED_MPS;
  const learnerHolds = learnerAhead || coachHeld;
  const yielding = decision === 'yield';
  const blockedS = stopped && ((learnerHolds && !yielding) || actorAhead)
    ? cursor.blockedS + dtS
    : learnerHolds ? cursor.blockedS : 0;
  const yieldS = stopped && yielding ? cursor.yieldS + dtS
    : learnerHolds ? cursor.yieldS : 0;
  const giveWayS = !stopped ? 0 : giveWay ? cursor.giveWayS + dtS : cursor.giveWayS;
  const headOn = learnerAhead && definition.detour.kind === 'wait'
    && definition.detour.headOn === 'reverse' && cursor.detour === null
    && noseToNose(definition, path, cursor.distanceM, aheadM, learner);
  const headOnS = !headOn ? 0 : stopped ? cursor.headOnS + dtS : cursor.headOnS;
  const passHeldS = (headOn || (definition.detour.kind === 'pass' && learnerHolds)) && stopped
    && learnerSpeed < MOVING_SPEED_MPS ? cursor.passHeldS + dtS : 0;
  const moved: ActorCursor = {
    ...cursor, distanceM, strideBaseM, speedMps, finished,
    // Slowing for Rule 1/1b or give-way, or easing for a corner or the weather (or the coach
    // guard's stop); reaching the path end zeroes the speed without braking.
    braking: slowing || (!finished && speedMps < cursor.speedMps),
    encounterLatched, clearS, blockedS, yieldS, giveWayS, passHeldS,
    waitsForLearner: givesWayToLearner && stopped,
    headOnS,
    learnerHeld: learnerAhead,
    facesWay: slowing && stopped && aside?.kind === 'yield'
      && distanceM >= aside.fromM - 1e-9 && distanceM <= aside.toM + 1e-9,
  };
  if (headOn && !finished && (passHeldS >= BLOCKED_WAIT_S - TIME_EPSILON_S
    || headOnS >= HELD_BY_LEARNER_MAX_S - TIME_EPSILON_S)) {
    const back = freeWayBack(state, index, path, distanceM);
    return {
      cursor: back === null ? {
        ...moved,
        passHeldS: Math.min(passHeldS, BLOCKED_WAIT_S - PASS_RETRY_S),
        headOnS: Math.min(headOnS, HELD_BY_LEARNER_MAX_S - PASS_RETRY_S),
      } : {
        ...moved, distanceM: 0, speedMps: 0, blockedS: 0, passHeldS: 0, headOnS: 0, detour: back,
        strideBaseM: cursor.strideBaseM + distanceM,
      },
      nearMiss,
      contact,
    };
  }
  // Held 'wait' and 'pass' cars leave only at their path's end (or a lesson's lifetime), or
  // reversing out as above.
  if (definition.detour.kind === 'wait' || definition.detour.kind === 'pass') {
    if (finished || passHeldS < BLOCKED_WAIT_S - TIME_EPSILON_S) {
      return { cursor: moved, nearMiss, contact };
    }
    const pass = clearPassPath(state, index, cursor, path, distanceM);
    return {
      cursor: pass === null ? { ...moved, passHeldS: BLOCKED_WAIT_S - PASS_RETRY_S } : {
        ...moved, distanceM: 0, speedMps: 0, blockedS: 0, passHeldS: 0, detour: pass,
        stepAside: true,
        strideBaseM: cursor.strideBaseM + distanceM,
      },
      nearMiss,
      contact,
    };
  }
  // A give-way hold is not cut short at BLOCKED_WAIT_S: it waits for a whole car to cross a pinch.
  // Yield-or-go walkers wait out the learner for HELD_BY_LEARNER_MAX_S, not BLOCKED_WAIT_S.
  const waitS = onWayBack(definition, cursor) ? BLOCKED_ON_WAY_BACK_WAIT_S : BLOCKED_WAIT_S;
  const waited = blockedS >= waitS - TIME_EPSILON_S
    && (actorAhead || (decision === null && learnerSpeed < MOVING_SPEED_MPS));
  const heldS = yielding ? blockedS + yieldS : blockedS;
  const timedOut = heldS >= HELD_BY_LEARNER_MAX_S - TIME_EPSILON_S
    || (giveWay && giveWayS >= GIVE_WAY_MAX_S - TIME_EPSILON_S);
  if (!finished && (waited || timedOut)) {
    // A walker that turns round when held lets one going by pass first, and turns the moment it can.
    const inWayOfTurn = (onto: PathGeometry, atM: number) => own !== undefined && turnsRound(definition)
      ? turnsIntoAnother(own, frames, onto, atM) : undefined;
    const turnRound = (): ActorAdvance => {
      const turned = turnedRound(definition, state.paths[index], path, cursor, distanceM);
      const onto = turned.detour ?? state.paths[index];
      // At a bend its box turns by less than half a turn, and may not have the room for it.
      if (inWayOfTurn(onto, turned.distanceM) !== undefined
        || (!contact && overlapsLearner(definition, onto, turned.distanceM, 0))) return { cursor: moved, nearMiss, contact };
      return {
        cursor: {
          ...moved, ...turned, speedMps: 0, blockedS: 0, yieldS: 0, giveWayS: 0, walkOnAtEdge: false,
          strideBaseM: cursor.strideBaseM + distanceM - turned.distanceM,
        },
        nearMiss,
        contact,
      };
    };
    if (yields !== undefined && !waited) {
      if (decision !== 'yield') {
        // Blocked by a stopped learner too long: walk round it, to the authored side (crossings
        // to the left) or else the other, within the room there. With no room either side (a
        // car stopped across a narrow lane) turn back, as a person would. A stepped-aside walker
        // is never finished by it.
        const sideLateralM = stepAsideLateral(yields, state.paths[index], cursor, path)
          ?? CROSSING_STEP_ASIDE_M;
        const round = walkRoundPath(definition, path, distanceM, sideLateralM,
          roomAheadOf(yields, state.paths[index], cursor, path), routeOffsetOf(cursor, path));
        if (round === null && turnsRound(definition)) return turnRound();
        const inWay = round === null ? undefined : inWayOfTurn(round, 0);
        if (inWay !== undefined) {
          // One that stands there too may be waiting for this one: the earlier entry goes back, which takes no
          // room beside it, and the later goes round once it has. A car may stand as long as the learner does.
          const standsThere = state.cursors[inWay.index].speedMps < STOPPED_SPEED_MPS;
          return standsThere && (inWay.definition.kind === 'car' || index < inWay.index)
            ? turnRound() : { cursor: moved, nearMiss, contact };
        }
        // Blocked again after turning back: leave, as any other twice-blocked actor does.
        if (round === null && cursor.detour !== null && !cursor.stepAside) {
          return { cursor: { ...moved, finished: true }, nearMiss, contact };
        }
        return {
          cursor: {
            ...moved, distanceM: 0, speedMps: 0, blockedS: 0, yieldS: 0, giveWayS: 0,
            walkOnAtEdge: false,
            stepAside: round !== null,
            detour: round ?? routeTurnBackPath(state.paths[index], path, cursor, distanceM,
              routeOffsetOf(cursor, path)),
            strideBaseM: cursor.strideBaseM + distanceM,
          },
          nearMiss,
          contact,
        };
      }
      // Yielding to a moving learner too long. At the edge, walk on along it (out of the lane);
      // anywhere else (at a kerb, or in the lane) keep waiting: walking on there would step into
      // a moving car's sweep. That wait lasts only while the learner moves within reach.
      return {
        cursor: yieldingAside ? { ...moved, blockedS: 0, yieldS: 0, walkOnAtEdge: true } : moved,
        nearMiss,
        contact,
      };
    }
    if (turnsRound(definition)) return turnRound();
    if (cursor.detour !== null) {
      return { cursor: { ...moved, finished: true }, nearMiss, contact };
    }
    const detour = definition.detour.kind === 'offset'
      ? clearOffsetPath(definition, path, distanceM, definition.detour.lateralM)
      : wayBack([{ path, distanceM }], definition.kind === 'car');
    return {
      cursor: {
        ...moved, distanceM: 0, speedMps: 0, blockedS: 0, yieldS: 0, giveWayS: 0, detour,
        stepAside: false,
        strideBaseM: cursor.strideBaseM + distanceM,
      },
      nearMiss,
      contact,
    };
  }
  return { cursor: moved, nearMiss, contact };
}

export function stepActors(
  state: ActorWorldState,
  learner: LearnerState,
  dtS: number,
): ActorStepResult {
  const stepCount = state.stepCount + 1;
  const timeS = stepCount * dtS;
  const moving = Math.abs(learner.signedSpeedMps) > MOVING_SPEED_MPS;
  const slowSteps = moving ? 0 : state.slowSteps + 1;
  const hasMoved = state.hasMoved || moving;
  const firstStop = hasMoved && !moving
    && slowSteps * dtS >= FIRST_STOP_DWELL_S - TIME_EPSILON_S;

  const nearMissIds: string[] = [];
  let contactId: string | null = null;
  loadLearner(learner);
  const frames = actorFrames(state);
  const cursors: ActorCursor[] = state.cursors.map((cursor, index) => {
    if (cursor.activeSinceS === null || cursor.finished) return cursor;
    const result = advanceActor(state, index, cursor, learner, timeS, dtS, frames);
    const { id, kind } = definitionOf(state.schedule, index);
    if (result.nearMiss) nearMissIds.push(id);
    if (result.contact && contactId === null) contactId = id;
    return kind === 'pedestrian' ? turnWalker(state, index, cursor, result.cursor, frames, dtS) : result.cursor;
  });

  const next: ActorWorldState = {
    ...state,
    stepCount,
    timeS,
    cursors,
    previous: learner,
    hasMoved,
    slowSteps,
  };

  if (state.schedule.kind === 'lesson') {
    state.schedule.entries.forEach((entry, index) => {
      const cursor = cursors[index];
      if (cursor.triggeredAtS !== null) return;
      if (triggerFired(entry.trigger, learner, state.previous, firstStop)) {
        cursors[index] = { ...cursor, triggeredAtS: timeS };
      }
    });
  }
  startDueActors(next, cursors, state.cursors);

  return { state: freezeState(next), contactId, nearMissIds };
}

/**
 * The learner blocking a car at distanceM, which looks ahead to aheadM, faces up the car's route: its
 * heading is within 45 degrees of opposite to the route's at the place nearest the learner's middle.
 * Round a corner that is not the car's own heading. Only the route the learner can be touching
 * counts, not a later stretch that comes by: its middle is at most the car's look, half the car and
 * half the learner away in a straight line, and round a square corner sqrt(2) times that.
 */
function noseToNose(definition: ActorDefinition, path: PathGeometry, distanceM: number, aheadM: number,
  learner: LearnerState): boolean {
  const { points, count, x, z } = learnerScratch;
  let halfLearnerM = 0;
  for (let i = 0; i < count; i += 1) {
    halfLearnerM = Math.max(halfLearnerM, Math.hypot(points[2 * i] - x, points[2 * i + 1] - z));
  }
  const endM = Math.min(path.lengthM, distanceM
    + Math.SQRT2 * (aheadM - distanceM + definition.halfExtentsM[2] + halfLearnerM));
  let nearestM = Infinity;
  let cosine = 1;
  for (let i = 1; i < path.points.length && path.cumulativeM[i - 1] < endM; i += 1) {
    const lengthM = path.cumulativeM[i] - path.cumulativeM[i - 1];
    if (lengthM === 0 || path.cumulativeM[i] <= distanceM) continue;
    const [x0, z0] = path.points[i - 1];
    const ux = (path.points[i][0] - x0) / lengthM, uz = (path.points[i][1] - z0) / lengthM;
    const alongM = Math.min(lengthM, endM - path.cumulativeM[i - 1],
      Math.max(0, distanceM - path.cumulativeM[i - 1], (x - x0) * ux + (z - z0) * uz));
    const awayM = Math.hypot(x - x0 - ux * alongM, z - z0 - uz * alongM);
    if (awayM >= nearestM || (path.heightsM !== undefined
      && !level(learnerScratch.y, heightOnSegment(path.heightsM, i, alongM / lengthM)))) continue;
    nearestM = awayM;
    cosine = -Math.sin(learner.headingRad) * ux - Math.cos(learner.headingRad) * uz;
  }
  return cosine <= -NOSE_TO_NOSE_COS;
}

function isVisible(cursor: ActorCursor): boolean {
  return cursor.activeSinceS !== null && !cursor.finished;
}

function pointAlong(path: PathGeometry, distanceM: number): {
  readonly x: number; readonly z: number; readonly yawRad: number;
} {
  locate(path, distanceM);
  return { x: atX, z: atZ, yawRad: yawHere() };
}

/**
 * Front-wheel steer of a car at distanceM: atan(wheelbase * curvature), the curvature eased with a
 * triangular weight per turning vertex, half as wide as its bend (at least STEER_WINDOW_M), so
 * the wheels turn in and out smoothly and a lane change's opposite turns soften each other.
 */
function steerOf(definition: ActorDefinition, path: PathGeometry, distanceM: number): number {
  if (definition.kind !== 'car') return 0;
  let curvature = 0;
  const { points, cumulativeM } = path.laps ?? path;
  const onM = bendDistance(path, distanceM);
  for (const bend of pathBends(points, cumulativeM)) {
    const halfM = Math.max(STEER_WINDOW_M, (bend.endM - bend.startM) / 2);
    if (onM < bend.startM - halfM || onM > bend.endM + halfM) continue;
    for (const { index, turnRad } of bend.vertices) {
      const offM = Math.abs(onM - cumulativeM[index]);
      if (offM < halfM) curvature += turnRad * (halfM - offM) / (halfM * halfM);
    }
  }
  // Setting off on a detour, from a stand, the wheels turn as the car begins to roll.
  if (path.leftFrom !== undefined || definition.detour.kind === 'offset') curvature *= Math.min(1, distanceM);
  if (curvature === 0) return 0;
  const wheelbaseM = profiles[definition.model ?? 'sedan'].wheelbaseM;
  const steer = Math.atan(wheelbaseM * curvature);
  return Math.min(STEER_MAX_RAD, Math.max(-STEER_MAX_RAD, steer));
}

/** A lane change shifting less than this is not signalled. */
const INDICATE_LATERAL_M = 0.5;

/**
 * A car indicates through an offset detour's side-step and a pass's two lane changes, and from
 * INDICATE_AHEAD_M before a bend of its path until the bend's last vertex: to the side of its net
 * turn when that exceeds INDICATE_YAW_RAD (a corner), else to the side it moves across (a lane
 * change).
 */
function indicatorOf(definition: ActorDefinition, cursor: ActorCursor, path: PathGeometry): Indicator {
  if (definition.kind !== 'car' || path.reversed === true) return 'off';
  if (cursor.detour !== null && definition.detour.kind === 'offset'
    && cursor.distanceM < path.cumulativeM[2]) {
    const { lateralM } = definition.detour;
    return lateralM > 0 ? 'left' : lateralM < 0 ? 'right' : 'off';
  }
  const aside = cursor.stepAside ? path.aside : undefined;
  if (aside !== undefined && cursor.distanceM < aside.backM) {
    const [out, back] = aside.lateralM > 0 ? ['left', 'right'] as const : ['right', 'left'] as const;
    if (cursor.distanceM < aside.fromM) return out;
    return cursor.stayOutS !== null || cursor.distanceM > aside.toM - INDICATE_AHEAD_M ? back : 'off';
  }
  const { points, cumulativeM } = path.laps ?? path;
  const onM = bendDistance(path, cursor.distanceM);
  for (const bend of pathBends(points, cumulativeM)) {
    if (bend.endM <= onM) continue;
    if (bend.startM > onM + INDICATE_AHEAD_M) break;
    const side = Math.abs(bend.netTurnRad) > INDICATE_YAW_RAD ? bend.netTurnRad
      : Math.abs(bend.lateralM) >= INDICATE_LATERAL_M ? bend.lateralM : 0;
    if (side !== 0) return side > 0 ? 'left' : 'right';
  }
  return 'off';
}

/** standOn results (avoids an object per actor on a flat floor). */
let standY = 0;
let standPitch = 0;

/**
 * Centre height and pitch of the actor standing at (x, z), distanceM along `path`: a car on its two
 * axles, a walker upright. On a path with heights the axles stand on the path ahead and behind; backing
 * out, on the way in, `scheduled`, at the same place.
 */
function standOn(definition: ActorDefinition, scheduled: PathGeometry, path: PathGeometry, distanceM: number,
  x: number, z: number, yawRad: number): void {
  standPitch = 0;
  if (definition.pathY === undefined && (definition.floor === undefined || definition.kind !== 'car')) {
    standY = actorFloorY(definition, x, z) + definition.halfExtentsM[1];
    return;
  }
  const { wheelbaseM } = profiles[definition.model ?? 'sedan'];
  if (definition.floor === undefined) {
    const on = path.reversed === true ? scheduled : path;
    const atM = path.reversed === true ? path.lengthM - distanceM : distanceM;
    const front = heightAlong(on, atM + wheelbaseM / 2);
    const rear = heightAlong(on, atM - wheelbaseM / 2);
    standY = (front + rear) / 2 + definition.halfExtentsM[1];
    standPitch = Math.atan((front - rear) / wheelbaseM);
    return;
  }
  const { y, pitchRad } = floorPoseAt(definition.floor, x, z, yawRad, wheelbaseM / 2);
  standY = y + definition.halfExtentsM[1];
  standPitch = pitchRad;
}

export function actorPoses(state: ActorWorldState): readonly ActorPose[] {
  return state.cursors.map((cursor, index) => {
    const definition = definitionOf(state.schedule, index);
    const path = pathOf(state, index, cursor);
    const reversing = path.reversed === true;
    // Backing out, the wheels stand as they did on the way in at the same place on the route.
    const cameBy = reversing ? path.legs![0] : undefined;
    const steerRad = cameBy !== undefined ? steerOf(definition, cameBy.path, cameBy.fromM - cursor.distanceM)
      : steerOf(definition, path, cursor.distanceM);
    const indicator = indicatorOf(definition, cursor, path);
    const at = pointAlong(path, cursor.distanceM);
    standOn(definition, state.paths[index], path, cursor.distanceM, at.x, at.z, at.yawRad);
    const pose: ActorPose = {
      id: definition.id,
      kind: definition.kind,
      visible: isVisible(cursor),
      positionM: [at.x, standY, at.z] as const,
      yawRad: wrapAngle(at.yawRad + cursor.turnRad),
      pitchRad: standPitch,
      braking: cursor.braking,
      strideM: cursor.strideBaseM + (reversing ? -cursor.distanceM : cursor.distanceM),
      steerRad,
      indicator,
      reversing,
    };
    return definition.pathY === undefined ? pose : { ...pose, ownHeights: true };
  });
}

export function actorBoxes(state: ActorWorldState): readonly ActorBox[] {
  const boxes: ActorBox[] = [];
  state.cursors.forEach((cursor, index) => {
    if (!isVisible(cursor)) return;
    const definition = definitionOf(state.schedule, index);
    const path = pathOf(state, index, cursor);
    const at = pointAlong(path, cursor.distanceM);
    standOn(definition, state.paths[index], path, cursor.distanceM, at.x, at.z, at.yawRad);
    const box: ActorBox = {
      id: definition.id,
      centerM: [at.x, standY, at.z],
      halfExtentsM: definition.halfExtentsM,
      yawRad: wrapAngle(at.yawRad + cursor.turnRad),
    };
    if (standPitch === 0) {
      boxes.push(box);
      return;
    }
    const halfHeightM = definition.halfExtentsM[1];
    const onFloor = {
      ...box, centerM: [at.x, standY - halfHeightM, at.z] as const, pitchRad: standPitch,
    };
    boxes.push({ ...onFloor, centerM: toBoxWorld(onFloor, [0, halfHeightM, 0]) });
  });
  return boxes;
}

export function activeActorCount(state: ActorWorldState): number {
  return state.cursors.filter(isVisible).length;
}

export function actorTimeS(state: ActorWorldState): number {
  return state.timeS;
}

const SENSOR_PARALLEL_RAD = Math.PI / 9;
const SENSOR_LATERAL_MARGIN_M = 1.0;

/**
 * The boxes the parking sensors may report: every active actor except those moving parallel to
 * the learner (heading within 20 degrees, either direction) whose centre lies more than 1.0 m
 * laterally outside the learner's mirror-width footprint.
 */
export function sensorBoxes(state: ActorWorldState, learner: LearnerState): readonly ActorBox[] {
  const rightX = Math.cos(learner.headingRad), rightZ = -Math.sin(learner.headingRad);
  const lateral = learner.footprint.map(([x, , z]) => x * rightX + z * rightZ);
  const minM = Math.min(...lateral), maxM = Math.max(...lateral);
  return actorBoxes(state).filter((box) => {
    const diff = Math.abs(box.yawRad - learner.headingRad) % Math.PI;
    const parallel = Math.min(diff, Math.PI - diff) <= SENSOR_PARALLEL_RAD;
    if (!parallel) return true;
    const centre = box.centerM[0] * rightX + box.centerM[2] * rightZ;
    const outsideM = Math.max(minM - centre, centre - maxM, 0);
    return outsideM <= SENSOR_LATERAL_MARGIN_M;
  });
}
