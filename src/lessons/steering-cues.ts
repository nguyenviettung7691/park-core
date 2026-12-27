import type { MessageKey, ScenarioDefinition, VehicleProfile, VehicleTelemetry } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { rearAxleCenter } from '../vehicle/geometry';
import { LINEAR_SPEED_LIMIT_MPS, updateParking, type ParkingUpdate } from './parking';
import { toRegion } from './region';
import { rectIn, roomAhead, wayOut, wayTo, type Gear, type Goal, type Hands, type Move, type Place, type Surroundings, type Tried } from './steering-way';

/** What the learner should do now (#140). */
export type CueAction =
  | 'full-right' | 'full-left' | 'light-right' | 'light-left' | 'straighten' | 'keep-straight'
  | 'stop'
  /** The car drove on past a stop. */
  | 'stop-now'
  | 'engine-on' | 'gear-d' | 'gear-r' | 'parking-brake-off';

/** What to watch for meanwhile: usually the moment the next cue comes. */
export type CueWatch =
  | 'gaps-ahead' | 'gaps-mirrors' | 'aim-front' | 'aim-rear'
  | 'angle-lane' | 'angle-kerb' | 'angle-slight'
  | 'cross-lane' | 'cross-kerb' | 'cross-short'
  | 'parallel-bay' | 'parallel-kerb'
  | 'whole-car' | 'back-to-start' | 'until-told'
  // Why to stop.
  | 'in-place' | 'at-start' | 'is-parallel' | 'not-parallel' | 'too-late' | 'no-room' | 'before-turning' | 'passed'
  // Standing still.
  | 'not-in-place' | 'look-four' | 'look-ahead' | 'hold-brake';

export interface SteeringCue {
  readonly action: CueAction;
  /** Set when the move starts from a standstill: the gear to drive off in, once it is clear. */
  readonly go: 'D' | 'R' | null;
  readonly watch: CueWatch;
}

/** The words of a cue. Where a check item asks for the same thing, the same words. */
export const CUE_ACTION_MESSAGES = {
  'full-right': 'cueFullRight',
  'full-left': 'cueFullLeft',
  'light-right': 'cueLightRight',
  'light-left': 'cueLightLeft',
  straighten: 'cueStraighten',
  'keep-straight': 'cueKeepStraight',
  stop: 'cueStop',
  'stop-now': 'cueStopNow',
  'engine-on': 'cueEngineOn',
  'gear-d': 'checkItemGearD',
  'gear-r': 'checkItemGearR',
  'parking-brake-off': 'checkItemBrakeOff',
} as const satisfies Record<CueAction, MessageKey>;

/** Follows the action. */
export const CUE_GO_MESSAGES = { D: 'cueThenAhead', R: 'cueThenBack' } as const satisfies Record<'D' | 'R', MessageKey>;

export const CUE_WATCH_MESSAGES = {
  'gaps-ahead': 'cueWatchGapsAhead',
  'gaps-mirrors': 'cueWatchGapsMirrors',
  'aim-front': 'cueWatchAimFront',
  'aim-rear': 'cueWatchAimRear',
  'angle-lane': 'cueWatchAngleLane',
  'angle-kerb': 'cueWatchAngleKerb',
  'angle-slight': 'cueWatchAngleSlight',
  'cross-lane': 'cueWatchCrossLane',
  'cross-kerb': 'cueWatchCrossKerb',
  'cross-short': 'cueWatchCrossShort',
  'parallel-bay': 'cueWatchParallelBay',
  'parallel-kerb': 'cueWatchParallelKerb',
  'whole-car': 'cueWatchWholeCar',
  'back-to-start': 'cueWatchBackToStart',
  'until-told': 'cueWatchUntilTold',
  'in-place': 'cueWatchInPlace',
  'at-start': 'cueWatchAtStart',
  'is-parallel': 'cueWatchIsParallel',
  'not-parallel': 'cueWatchNotParallel',
  'too-late': 'cueWatchTooLate',
  'no-room': 'cueWatchNoRoom',
  'before-turning': 'cueWatchBeforeTurning',
  passed: 'cueWatchPassed',
  'not-in-place': 'cueWatchNotInPlace',
  'look-four': 'cueWatchLookFour',
  'look-ahead': 'cueWatchLookAhead',
  'hold-brake': 'cueWatchHoldBrake',
} as const satisfies Record<CueWatch, MessageKey>;

/** 1 is to the right as seen from the bay's heading, -1 to the left. */
type Side = 1 | -1;

/** How one lesson is driven. Distances are from the middle of the bay: x to its right, z to its back. */
export interface SteeringLesson {
  readonly profile: VehicleProfile;
  readonly target: ScenarioDefinition['target'];
  readonly curb: ColliderBox | null;
  /** The gear that goes into the bay. */
  readonly gear: Gear;
  /** The way in is straight, not an S. */
  readonly straight: boolean;
  /** Where the rear axle should end up. */
  readonly lineX: number;
  /** The first try aims this much short of it: too far from the kerb is easier to put right than too near. */
  readonly shortM: number;
  /** On the way in the wheel is straightened at this angle. */
  readonly slantRad: number;
  /** A correction may end this far from it. */
  readonly lineToleranceM: number;
  /** How far past its line a late car may head before it is stopped. */
  readonly overshootM: number;
  /** Where the middle of the car may stand with the whole car in the bay, front then back. */
  readonly insideZ: readonly [front: number, back: number];
  /** How far the middle of the car may go. */
  readonly roomZ: readonly [front: number, back: number];
  /** Where to go back to for another try. */
  readonly start: { readonly x: number; readonly z: number };
  /** Between the parked cars, from here on: the car has to be lined up before its leading end gets there. */
  readonly gapZ: number | null;
  /** What a correction keeps clear of. */
  readonly around: Surroundings;
  readonly watch: {
    readonly roll: CueWatch; readonly slant: CueWatch; readonly cross: CueWatch; readonly parallel: CueWatch;
  };
}

const deg = Math.PI / 180;
const NO_KERB_M = 9;
const STRAIGHT_WATCH = { cross: 'cross-short', slant: 'angle-slight', parallel: 'parallel-bay' } as const;
const S_WATCH = { roll: 'whole-car', cross: 'cross-lane', slant: 'angle-lane', parallel: 'parallel-bay' } as const;

type Course = Omit<SteeringLesson, 'profile' | 'target' | 'curb' | 'insideZ' | 'around'> & { readonly kerbX: number };

const COURSES: Readonly<Partial<Record<ScenarioDefinition['stageId'], Course>>> = {
  1: {
    gear: 'D', straight: true, lineX: 0, shortM: 0, slantRad: 15 * deg, lineToleranceM: 0.2, overshootM: 0.4,
    roomZ: [-3, 14.5], start: { x: 0, z: 11 }, gapZ: 2.3, kerbX: NO_KERB_M, watch: { ...STRAIGHT_WATCH, roll: 'gaps-ahead' },
  },
  2: {
    gear: 'R', straight: true, lineX: 0, shortM: 0, slantRad: 15 * deg, lineToleranceM: 0.2, overshootM: 0.4,
    roomZ: [-17, 3], start: { x: 0, z: -12 }, gapZ: -2.3, kerbX: NO_KERB_M, watch: { ...STRAIGHT_WATCH, roll: 'gaps-mirrors' },
  },
  3: {
    gear: 'D', straight: false, lineX: 0, shortM: 0, slantRad: 28 * deg, lineToleranceM: 0.12, overshootM: 0.6,
    roomZ: [-5, 6.6], start: { x: -2.75, z: 5.8 }, gapZ: null, kerbX: NO_KERB_M, watch: S_WATCH,
  },
  4: {
    gear: 'R', straight: false, lineX: 0.02, shortM: 0.08, slantRad: 33 * deg, lineToleranceM: 0.05, overshootM: 0.25,
    roomZ: [-4.8, 4.2], start: { x: -2.9, z: -6.6 }, gapZ: null, kerbX: 1.2,
    watch: { roll: 'whole-car', cross: 'cross-kerb', slant: 'angle-kerb', parallel: 'parallel-kerb' },
  },
};

/** The cues of a lesson, or null: lessons 5 to 9 leave the steering to the learner. */
export function steeringLesson(
  scenario: ScenarioDefinition, profile: VehicleProfile, curb: ColliderBox | null,
): SteeringLesson | null {
  const course = COURSES[scenario.stageId];
  if (!course) return null;
  const { target } = scenario;
  const half = target.region.halfLengthM - target.insetM;
  const front = (1 - profile.frontWeightFraction) * profile.wheelbaseM + profile.frontOverhangM;
  const back = profile.frontWeightFraction * profile.wheelbaseM + profile.rearOverhangM;
  const gapZ = course.gapZ === null ? null : course.gapZ + (course.gear === 'D' ? front : -back);
  const insideZ = [front - half, half - back] as const;
  const { roomZ, kerbX } = course;
  const { centerM: [x, y, z], halfWidthM, halfLengthM, headingRad } = scenario.drivingBounds;
  const around: Surroundings = {
    blocks: scenario.obstacles.filter(({ kind }) => kind === 'obstacle').map((box) => rectIn(target.region, box)),
    bounds: rectIn(target.region, { centerM: [x, y, z], halfExtentsM: [halfWidthM, 0, halfLengthM], yawRad: headingRad }),
    kerbX,
    // At one end the lesson's start, and a little more; at the other what is behind the bay, for a straight one the wheel stop.
    roomZ: course.gear === 'D' ? [course.straight ? insideZ[0] : roomZ[0], Math.max(roomZ[1], course.start.z + 1.4)]
      : [Math.min(roomZ[0], course.start.z - 0.8), course.straight ? insideZ[1] : roomZ[1]],
  };
  return { ...course, profile, target, curb, gapZ, insideZ, around };
}

type Phase =
  /** Full lock towards the line. */
  | 'in'
  /** Wheel straight, heading for the line at an angle. */
  | 'across'
  /** Full lock back, until parallel on the line. */
  | 'out'
  /** One move of a correction, from a standstill and to one. */
  | 'leg'
  /** Wheel straight, along the line. */
  | 'roll'
  /** Light steering while rolling. */
  | 'trim'
  | 'stop'
  /** The car stands in place. */
  | 'done';

interface Task {
  readonly phase: Phase;
  readonly gear: Gear;
  /** The side the line is on, or the way the car is turning; 0 when it does not matter. */
  readonly side: Side | 0;
  readonly action: CueAction;
  readonly watch: CueWatch;
}

interface Plan extends Task {
  /** Along the bay, or back along the way to the start. */
  readonly line: 'bay' | 'start';
  /** While correcting: the move, and where it began. */
  readonly leg: Tried | null;
  /** The last moves of the correction. */
  readonly tried: readonly Tried[];
  /** Where the car was when it was told to stop, while it has not. */
  readonly stopFrom: { readonly x: number; readonly z: number } | null;
  /** The move began at a standstill. */
  readonly fromRest: boolean;
  /** It drove on well past there. */
  readonly passed: boolean;
  readonly stoodS: number;
  /** How long the car has not moved although nothing holds it. */
  readonly heldUpS: number;
}

export interface SteeringState {
  /** What the card shows. The same object for as long as it does not change. */
  readonly shown: SteeringCue | null;
  readonly next: SteeringCue | null;
  readonly heldS: number;
  readonly plan: Plan;
  /** How long this learner takes to brake and to turn the wheel after a cue: the next one comes this much early. */
  readonly brakes: Reaction;
  readonly steers: Reaction;
  /** How far this learner turns the wheel for "all the way" and for "lightly", as parts of full lock. */
  readonly turns: { readonly full: number; readonly light: number };
  /** Where the wheel was a step ago. */
  readonly wheelRad: number;
}

interface Reaction {
  readonly takesS: number;
  /** How long it has been asked for without an answer, or null. */
  readonly waitedS: number | null;
  /** What was known before it was asked for. */
  readonly beforeS: number;
  /** The last one was not seen. */
  readonly unseen: boolean;
  /** This learner has answered before. */
  readonly known: boolean;
  /** The wheel when it was asked for, and the way it should turn. */
  readonly wheelRad: number;
  readonly turnsTo: number;
}

/** Simulated time a new cue must hold before it shows: the car rocks for a moment as it stops. */
const STEADY_S = 0.2;
/** From a cue to the learner acting on it, until this learner's own time is known. */
const USUAL_REACTION_S = 0.5;
const REACTION_RANGE_S = [0.2, 3.2] as const;
/** Who takes longer than this to turn the wheel is stopped before every turn of it. */
const SLOW_S = 1.2;
/** What coming in again from the start costs, as a `Way` counts it: in one go, or one move at a time. */
const COME_IN_AGAIN = { rolling: 2.5, slow: 8 } as const;
/** How the car creeps with nothing held: this fast in the end, gaining speed at most so quickly. */
const CREEP_MPS = { D: 0.83, R: 0.56 } as const;
const CREEP_MPS2 = 0.36;
const REST_S = 0.3;
/** Creep starts at once, so a car that stands this long with nothing holding it is against something. */
const HELD_UP_S = 1.5;
/**
 * A car that has gone this much further since it was told to stop, without braking, is told again. Further
 * than a slow learner takes to brake: it creeps faster forwards.
 */
const PASSED_M = { D: 1.1, R: 0.7 } as const;
const BRAKING = 0.1;
const SPARE_M = 0.25;
/** Steering lightly turns the car about this fast compared with full lock; it takes this long to stop turning. */
const LIGHT_SETTLE_S = 0.6;

const wrap = (rad: number) => Math.atan2(Math.sin(rad), Math.cos(rad));
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const other = (gear: Gear): Gear => gear === 'D' ? 'R' : 'D';
const sideOf = (value: number): Side => value < 0 ? -1 : 1;
/** Metres a car rolls in the next seconds with the brake off. */
const creepM = (gear: Gear, speedMps: number, seconds: number) => {
  let v = speedMps, metres = 0;
  for (let left = seconds; left > 0; left -= 0.1) {
    const dt = Math.min(0.1, left);
    v += clamp(CREEP_MPS[gear] - v, -CREEP_MPS2, CREEP_MPS2) * dt;
    metres += v * dt;
  }
  return metres;
};
const lock = (side: Side): CueAction => side === 1 ? 'full-right' : 'full-left';
const light = (side: Side): CueAction => side === 1 ? 'light-right' : 'light-left';

/** What is known of this learner so far. */
interface Pace {
  /** From the moment a cue is due to the learner braking, or turning the wheel. */
  readonly brakeS: number;
  readonly steerS: number;
  /** Too slow to turn the wheel while the car rolls. */
  readonly slow: boolean;
  readonly turns: SteeringState['turns'];
}

/** The next plan for a car at this place. */
function nextPlan(
  before: Plan | null, lesson: SteeringLesson, car: VehicleTelemetry, parking: ParkingUpdate,
  { brakeS, steerS, slow, turns }: Pace, deltaS: number,
): Plan {
  const { profile, target: { region }, insideZ, roomZ } = lesson;
  const speed = car.totalSpeedMps;
  const still = speed < LINEAR_SPEED_LIMIT_MPS;
  const stoodS = still ? (before?.stoodS ?? REST_S) + deltaS : 0;
  const radiusM = profile.wheelbaseM / Math.tan(profile.steeringWheelLockRad / profile.steeringRatio);
  const wheelRight = -car.steeringWheelRad / profile.steeringWheelLockRad;
  const [rearX] = toRegion(rearAxleCenter(car.pose, profile), region);
  const [x, z] = toRegion(car.pose.positionM, region);
  const leftRad = wrap(car.headingRad - region.headingRad);
  const plan: Plan = before ?? {
    phase: lesson.straight ? 'roll' : 'in', gear: lesson.gear, side: 0, action: 'stop', watch: 'not-in-place',
    line: 'bay', leg: null, tried: [], stopFrom: null, passed: false, fromRest: still, stoodS, heldUpS: 0,
  };
  const heldUp = plan.phase !== 'stop' && still && car.gear === plan.gear && car.ignition && !car.parkingBrake && car.brake < 0.02;
  const heldUpS = heldUp ? plan.heldUpS + deltaS : 0;
  // Told to stop, the learner is told nothing else until the car is at rest, unless it drives on.
  if (plan.stopFrom && stoodS < REST_S) {
    const { stopFrom } = plan;
    const inGear: Gear = car.gear === 'R' ? 'R' : 'D';
    // A learner known to brake late was told early: they have not driven on until they are later than that.
    const droveOn = car.brake < BRAKING && Math.hypot(x - stopFrom.x, z - stopFrom.z)
      > Math.max(PASSED_M[inGear], CREEP_MPS[inGear] * brakeS + 0.3);
    return { ...plan, passed: plan.passed || droveOn, stoodS, heldUpS: 0 };
  }

  const wheelIsStraight = Math.abs(wheelRight) < 0.1;
  const straight = (): CueAction => wheelIsStraight ? 'keep-straight' : 'straighten';
  const roomIn = (gear: Gear) => gear === 'D' ? z - roomZ[0] : roomZ[1] - z;
  /** Metres until the car is between the parked cars; Infinity when it is, or is going the other way. */
  const toGapM = (gear: Gear) => {
    if (lesson.gapZ === null || gear !== lesson.gear) return Infinity;
    const aheadM = gear === 'D' ? z - lesson.gapZ : lesson.gapZ - z;
    return aheadM > 0 ? aheadM : Infinity;
  };
  const midZ = (insideZ[0] + insideZ[1]) / 2;

  const go = (task: Task, line = plan.line, leg: Plan['leg'] = null): Plan => {
    const same = task.phase === plan.phase && task.gear === plan.gear && task.side === plan.side && before !== null
      && line === plan.line && leg === plan.leg;
    if (same) return { ...plan, stopFrom: null, passed: false, stoodS, heldUpS };
    const stopFrom = task.phase === 'stop' && !still ? { x, z } : null;
    return { ...task, line, leg, tried: leg ? [...plan.tried.slice(-7), leg] : plan.tried, stopFrom, passed: false, fromRest: still, stoodS, heldUpS: 0 };
  };
  const stop = (watch: CueWatch): Plan => go({ phase: 'stop', gear: plan.gear, side: plan.side, action: 'stop', watch });

  if (parking.reasons.length === 0) {
    if (still && stoodS >= REST_S) {
      return go({ phase: 'done', gear: plan.gear, side: 0, action: 'stop', watch: 'in-place' }, 'bay');
    }
    if (plan.phase === 'done' || (plan.phase === 'stop' && before)) return { ...plan, stoodS };
    return stop('in-place');
  }

  /** The car seen along its line when it travels in `gear`, measured towards `side`. */
  const along = (gear: Gear, side: Side | 0 = 0) => {
    const offM = lesson.lineX - (lesson.straight ? 0 : lesson.shortM) - rearX;
    const slantRad = gear === 'D' ? -leftRad : leftRad;
    const to: Side = side || (Math.abs(offM) > 0.02 ? sideOf(offM) : sideOf(-slantRad));
    return { to, offM: to * offM, slantRad: to * slantRad, wheel: to * wheelRight };
  };
  /**
   * Metres to the side while turning back to parallel from this slant, begun `waitM` from now. The wheel stays
   * where it is for `heldM` of them.
   */
  const landM = (slantRad: number, wheel: number, waitM: number, heldM = waitM) => {
    const turned = Math.max(wheel, 0);
    const from = Math.max(0, slantRad + (turned * heldM + speed * turned * turned / 3) / radiusM);
    const ramp = wheel < 0 ? 0.5 * (1 + wheel) ** 2 : turned / 1.5 + 0.5;
    return radiusM * (1 - Math.cos(from)) + (waitM + speed * ramp) * Math.sin(from);
  };
  /** The slant at which to straighten the wheel, this far from the line. */
  const slantFor = (offM: number) =>
    Math.min(lesson.slantRad, 0.75 * Math.acos(clamp(1 - Math.max(offM, 0) / (2 * radiusM), -1, 1)));
  /** Metres along the bay to get onto the line and parallel; Infinity when the car would end up past it. */
  const needM = (offM: number, slantRad: number) => {
    const now = Math.max(slantRad, 0);
    if (offM - radiusM * (1 - Math.cos(now)) < -0.12) return Infinity;
    const peak = Math.max(slantRad, slantFor(offM));
    const arcs = radiusM * (Math.cos(now) - Math.cos(peak)) + radiusM * (1 - Math.cos(peak));
    const across = Math.max(0, offM - arcs) / Math.tan(Math.max(peak, 2 * deg));
    return radiusM * (2 * Math.sin(peak) - Math.sin(slantRad)) + across + 0.8;
  };
  const place: Place = { x: rearX, z: toRegion(rearAxleCenter(car.pose, profile), region)[1], leftRad };
  const comToAxleM = profile.frontWeightFraction * profile.wheelbaseM;
  /** Would the car be in place if it rolled straight on along the bay to `toZ`, from here or from there? */
  const fitsAt = (toZ: number, from = place) => {
    const fromZ = from.z - Math.cos(from.leftRad) * comToAxleM;
    const toX = from.x - Math.sin(from.leftRad) * comToAxleM + Math.tan(from.leftRad) * (toZ - fromZ);
    const cos = Math.cos(region.headingRad), sin = Math.sin(region.headingRad), headingRad = region.headingRad + from.leftRad;
    const pose = {
      positionM: [region.centerM[0] + cos * toX + sin * toZ, car.pose.positionM[1], region.centerM[2] - sin * toX + cos * toZ] as const,
      rotation: [0, Math.sin(headingRad / 2), 0, Math.cos(headingRad / 2)] as const,
    };
    return updateParking({ ...car, pose, headingRad }, profile, lesson.target, lesson.curb, 0, 0).reasons.length === 0;
  };
  /** The least this learner rolls before they stand on the brake. */
  const leastM = { D: creepM('D', 0, brakeS) + 0.05, R: creepM('R', 0, brakeS) + 0.05 };
  /** How much further it may be: a third of the time they usually take. */
  const lateM = { D: CREEP_MPS.D * brakeS / 3, R: CREEP_MPS.R * brakeS / 3 };
  /** Is it in place there, even if this learner stops a little sooner or later? */
  const fitsAround = (toZ: number, gear: Gear, from = place) =>
    [0, -0.4 * lateM[gear], 0.4 * lateM[gear]].every((byM) => fitsAt(clamp(toZ + byM, insideZ[0] + 0.02, insideZ[1] - 0.02), from));
  /** Would it be in place, if it rolled straight on in this gear, and stopped in time? */
  const rollsIn = (gear: Gear) => {
    const firstM = still ? leastM[gear] : 0;
    return [insideZ[0] + 0.15, insideZ[0] + 0.3, midZ, insideZ[1] - 0.3, insideZ[1] - 0.15, gear === 'D' ? z - firstM : z + firstM]
      .some((toZ) => (gear === 'D' ? z - toZ : toZ - z) >= firstM - 1e-9 && toZ > insideZ[0] && toZ < insideZ[1] && fitsAround(toZ, gear));
  };

  const enter = (side: Side) => go({ phase: 'in', gear: lesson.gear, side, action: lock(side), watch: lesson.watch.slant });
  const across = (side: Side) => go({ phase: 'across', gear: lesson.gear, side, action: 'straighten', watch: lesson.watch.cross });
  const out = (side: Side) =>
    go({ phase: 'out', gear: lesson.gear, side, action: lock(side === 1 ? -1 : 1), watch: lesson.watch.parallel });
  const roll = (gear: Gear, line = plan.line) => go({
    phase: 'roll', gear, side: 0, action: straight(), watch: line === 'start' ? 'back-to-start' : gear === lesson.gear ? lesson.watch.roll : 'whole-car',
  }, line);

  /** One move of a way: turn the wheel first, roll, stop. */
  const leg = (move: Move, line: Plan['line']): Plan => {
    const side = move.lock === 0 ? 0 : sideOf(move.lock);
    const action = side === 0 ? straight() : move.lightly ? light(side) : lock(side);
    const nowRad = Math.abs(leftRad), endRad = Math.abs(move.leftRad);
    // What the learner will see at its end; where that is nothing in particular, the cue to stop tells them.
    const watch: CueWatch = side === 0 ? (move.metres < 1.2 ? 'cross-short' : 'until-told')
      : line === 'start' ? 'until-told'
      : endRad < 2.1 * deg ? lesson.watch.parallel
      : nowRad < 4 * deg && endRad > 7 * deg && endRad < 21 * deg ? 'angle-slight' : 'until-told';
    return go({ phase: 'leg', gear: move.gear, side, action, watch }, line, { move, from: place });
  };

  /** What to do from where the car stands. */
  const choose = (prefer: Gear): Plan => {
    const hands: Hands = { leastM, lateM, ...turns };
    for (const gear of [prefer, other(prefer)]) if (rollsIn(gear)) return roll(gear, 'bay');
    const bay: Goal = {
      x: lesson.lineX, toleranceM: lesson.lineToleranceM, atZ: midZ, straightRad: 2 * deg,
      // Before a straight bay the car only has to be lined up.
      z: [lesson.straight && lesson.gear === 'R' ? lesson.around.roomZ[0] : insideZ[0] + 0.1,
        lesson.straight && lesson.gear === 'D' ? lesson.around.roomZ[1] : insideZ[1] - 0.1],
      fits: (from) => fitsAround(midZ, 'D', from),
    };
    const start: Goal = {
      x: lesson.start.x, toleranceM: 0.4, atZ: lesson.start.z, straightRad: 5 * deg,
      // Half a metre short of it will do.
      z: lesson.gear === 'D' ? [lesson.start.z - 0.5, lesson.around.roomZ[1]] : [lesson.around.roomZ[0], lesson.start.z + 0.5],
      fits: () => true,
    };
    const ways = ([[bay, 'bay', 0], [start, 'start', COME_IN_AGAIN[slow ? 'slow' : 'rolling']]] as const).flatMap(([goal, line, more]) => {
      const way = wayTo(profile, lesson.around, place, goal, hands, prefer, plan.tried);
      return way ? [{ line, moves: way.moves, cost: way.cost + more }] : [];
    });
    // Back to the start and in again is often simpler than a long way of small moves. Who is there comes in in one go,
    // as the price says: with small moves instead, going back would soon look cheaper once more.
    const best = ways.length > 1 && (ways[1].moves.length > 0 || !slow) && ways[1].cost < ways[0].cost ? ways[1] : ways[0];
    if (best) {
      const { moves, line } = best, [first] = moves;
      if (first) return first.lock === 0 && moves.length === 1 ? roll(first.gear, line) : leg(first, line);
      return line === 'bay' ? roll(z > midZ ? 'D' : 'R', 'bay') : lesson.straight ? roll(lesson.gear, 'bay') : { ...enter(along(lesson.gear).to), line: 'bay' };
    }
    const move = wayOut(profile, lesson.around, place, [bay, start], hands, prefer, plan.tried);
    return move ? leg(move, 'bay') : roll(roomIn('D') > roomIn('R') ? 'D' : 'R', 'bay');
  };

  // The cues came on beside the bay, not where the lesson starts.
  if (!before && still && !lesson.straight && Math.hypot(rearX - lesson.start.x, z - lesson.start.z) > 1.5) return choose(lesson.gear);

  const { gear, line } = plan;
  const now = along(gear, plan.side);
  // The car stands: it goes on from here with what it has been told, however long that takes to read.
  if (still && before && plan.phase !== 'stop' && plan.phase !== 'done') {
    return heldUpS > HELD_UP_S ? choose(other(gear)) : { ...plan, stoodS, heldUpS };
  }
  /** How far it rolls before the learner stands on the brake, and before the wheel turns. */
  const leadM = still ? 0 : creepM(gear, speed, brakeS);
  const turnLeadM = still ? 0 : creepM(gear, speed, steerS);

  if (plan.phase === 'stop' || plan.phase === 'done') {
    if (still) {
      // Another try, like the first one; who turns the wheel late goes in one move at a time.
      if (plan.watch === 'at-start' && !slow) return lesson.straight ? roll(lesson.gear, 'bay') : { ...enter(along(lesson.gear).to), line: 'bay' };
      return choose(plan.watch === 'at-start' ? lesson.gear : gear);
    }
    // A car that rolled off its place again.
    return stop('not-parallel');
  }
  const backAtStart = line === 'start' && (gear === 'D' ? z - leadM <= lesson.start.z : z + leadM >= lesson.start.z);
  if (backAtStart && plan.phase === 'roll') return stop('at-start');
  if (line === 'bay' && plan.phase !== 'leg' && roomIn(gear) - leadM < 0.1) return stop('no-room');
  if (slow && !plan.fromRest && (plan.phase === 'in' || plan.phase === 'across' || plan.phase === 'out' || plan.phase === 'trim')) {
    return stop('before-turning');
  }
  const turnsByRad = leadM / radiusM, straightensByRad = turnLeadM / radiusM;
  switch (plan.phase) {
    case 'leg': {
      const { move, from } = plan.leg!;
      const goneM = Math.hypot(place.x - from.x, place.z - from.z) + leadM;
      // Hands are not exact: the car may be on another way than the planned one.
      if (!still && !roomAhead(profile, lesson.around, place, gear, wheelRight, leadM + 0.1)) return stop('no-room');
      // A wheel turned less than expected takes the car further before it is round.
      if (goneM >= move.metres + (move.lock === 0 ? 0 : 0.3)) return stop('before-turning');
      if (move.lock === 0) return plan;
      const way = Math.sign(move.leftRad - from.leftRad);
      const byRad = -wheelRight * (gear === 'D' ? 1 : -1) * leadM / radiusM;
      if ((leftRad - from.leftRad) * way < -4 * deg) return stop('before-turning');
      const there = (leftRad + byRad - move.leftRad) * way >= 0;
      return there ? stop(Math.abs(move.leftRad) < 2.1 * deg ? 'is-parallel' : 'before-turning') : plan;
    }
    case 'in': {
      if (now.slantRad < 8 * deg && needM(now.offM, now.slantRad) > roomIn(gear)) return stop('too-late');
      if (now.slantRad > 0 && now.offM <= landM(now.slantRad, now.wheel, turnLeadM)) return out(now.to);
      const offWhenStraight = now.offM + radiusM * (1 - Math.cos(Math.max(now.slantRad, 0)));
      if (now.slantRad + straightensByRad >= slantFor(offWhenStraight)) return across(now.to);
      return enter(now.to);
    }
    case 'across':
      // The wheel is on its way back, or soon will be.
      if (now.offM <= landM(now.slantRad, now.wheel, turnLeadM, 0)) return out(now.to);
      // Nearly parallel already, it would never get there.
      return now.slantRad < 4 * deg && wheelIsStraight ? stop('is-parallel') : across(now.to);
    case 'out': {
      const spareM = now.offM - landM(now.slantRad, now.wheel, 0);
      if (spareM < -lesson.overshootM && now.slantRad > 10 * deg) return stop('too-late');
      if (now.wheel < -0.5 && spareM > 0.15 + turnLeadM * Math.sin(now.slantRad) && now.slantRad > 12 * deg) return across(now.to);
      return now.slantRad - turnsByRad <= 0 ? stop('is-parallel') : out(now.to);
    }
    case 'roll': case 'trim': {
      if (line === 'start') return roll(gear);
      const aheadM = gear === 'D' ? z - (insideZ[0] + 0.2) : insideZ[1] - 0.2 - z;
      if (rollsIn(gear)) {
        // The place may be short: a slow reader is told before they are in it.
        const soonZ = z + (gear === 'D' ? -leadM : leadM);
        return plan.fromRest && fitsAt(soonZ) && fitsAt(soonZ + (gear === 'D' ? 0.08 : -0.08)) ? stop('in-place') : roll(gear);
      }
      const askew = now.offM > 0.35 || Math.abs(leftRad) > 8 * deg;
      const lost = now.offM > 1 || Math.abs(leftRad) > 14 * deg;
      if (lesson.straight && (lost || (askew && toGapM(gear) < leadM + 0.4))) return stop('not-parallel');
      const leftM = lesson.straight ? aheadM : roomIn(gear) - 0.5;
      if (leftM < (lesson.straight ? 1.2 : 0.3)) return stop('not-parallel');
      const right = along(gear, 1);
      const toBayM = gear === 'D' ? z - midZ : midZ - z;
      const wantRad = clamp(right.offM / Math.max(2, 0.6 * (toBayM > 1 ? toBayM : leftM)), -7 * deg, 7 * deg);
      const turnRad = wantRad - right.slantRad - right.wheel * speed * LIGHT_SETTLE_S / radiusM;
      const enough = slow || Math.abs(turnRad) < (plan.phase === 'trim' ? 0.4 : 0.8) * deg;
      const side = sideOf(turnRad);
      if (enough || (plan.phase === 'trim' && side !== plan.side)) return roll(gear);
      const aim: CueWatch = gear === 'D' ? 'aim-front' : 'aim-rear';
      return go({ phase: 'trim', gear, side, action: light(side), watch: Math.abs(wantRad) > 1.2 * deg ? aim : lesson.watch.parallel });
    }
  }
}

/** The one thing to do now, for this plan and what the car is set to. */
function cueOf(plan: Plan, car: VehicleTelemetry): SteeringCue | null {
  if (plan.phase === 'done') return null;
  if (plan.passed) return { action: 'stop-now', go: null, watch: 'passed' };
  if (plan.phase === 'stop') return { action: 'stop', go: null, watch: plan.watch };
  if (car.gear !== plan.gear && car.totalSpeedMps >= LINEAR_SPEED_LIMIT_MPS) {
    return { action: 'stop', go: null, watch: 'before-turning' };
  }
  if (!car.ignition) return { action: 'engine-on', go: null, watch: 'not-in-place' };
  if (car.gear !== plan.gear) {
    return plan.gear === 'R' ? { action: 'gear-r', go: null, watch: 'look-four' }
      : { action: 'gear-d', go: null, watch: 'look-ahead' };
  }
  if (car.parkingBrake) return { action: 'parking-brake-off', go: null, watch: 'hold-brake' };
  return { action: plan.action, go: plan.fromRest ? plan.gear : null, watch: plan.watch };
}

const sameCue = (a: SteeringCue | null, b: SteeringCue | null) =>
  a === b || (a !== null && b !== null && a.action === b.action && a.go === b.go && a.watch === b.watch);

const UNKNOWN: Reaction = {
  takesS: USUAL_REACTION_S, waitedS: null, beforeS: USUAL_REACTION_S, unseen: false, known: false, wheelRad: 0, turnsTo: 0,
};
const ask = (known: Reaction): Reaction => ({ ...known, waitedS: 0, beforeS: known.takesS });

/**
 * One more step of waiting for the learner's answer. Being late for a cue is worse than being early, but one quick
 * answer shows that the last one was no habit. After `unseenS` they did not look at the card, which says nothing
 * about their pace; twice running, it does.
 */
function learn(known: Reaction, answered: boolean, rolls: boolean, unseenS: number, deltaS: number): Reaction {
  if (known.waitedS === null) return known;
  const waitedS = known.waitedS + deltaS;
  const takesS = clamp(waitedS, ...REACTION_RANGE_S);
  const unseen = waitedS > unseenS;
  if (unseen && !known.unseen && (answered || !rolls)) return { ...known, takesS: known.beforeS, waitedS: null, unseen };
  if (answered) return { ...known, takesS: Math.max(takesS, Math.min((known.takesS + takesS) / 2, 2 * takesS)), waitedS: null, unseen, known: true };
  // A car that came to stand no longer asks for anything.
  return rolls ? { ...known, takesS: Math.max(known.takesS, takesS), waitedS } : { ...known, waitedS: null };
}

/** Follows the car: call it every physics step of the lesson's last step, with null to begin. */
export function nextSteering(
  state: SteeringState | null, lesson: SteeringLesson, car: VehicleTelemetry, parking: ParkingUpdate, deltaS: number,
): SteeringState {
  const lockRad = lesson.profile.steeringWheelLockRad;
  const rolls = car.totalSpeedMps >= LINEAR_SPEED_LIMIT_MPS;
  let brakes = learn(state?.brakes ?? UNKNOWN, car.brake > BRAKING, rolls, REACTION_RANGE_S[1], deltaS);
  let steers = state?.steers ?? UNKNOWN;
  // Who turns the wheel that late is safer stopped before every turn, whatever the reason.
  steers = learn(steers, (car.steeringWheelRad - steers.wheelRad) * steers.turnsTo > 0.05 * lockRad, rolls, Infinity, deltaS);
  // Held steady while the car rolls, the wheel shows how far this learner turns it.
  let turns = state?.turns ?? { full: 1, light: 0.25 };
  const held = Math.abs(car.steeringWheelRad) / lockRad, asked = state?.shown?.action;
  if (rolls && state && Math.abs(car.steeringWheelRad - state.wheelRad) < 0.2 * lockRad * deltaS) {
    if (asked?.startsWith('light-') && held > 0.08 && held < 0.6) turns = { ...turns, light: held };
    if (asked?.startsWith('full-') && held > 0.7) turns = { ...turns, full: held };
  }
  const slow = steers.takesS > SLOW_S;
  // Until they have braked once, who is slow to turn the wheel is taken to be slow to brake.
  const brakesS = slow && !brakes.known ? Math.max(brakes.takesS, steers.takesS) : brakes.takesS;
  const pace: Pace = { brakeS: STEADY_S + brakesS, steerS: STEADY_S + steers.takesS, slow, turns };
  const plan = nextPlan(state?.plan ?? null, lesson, car, parking, pace, deltaS);
  const cue = cueOf(plan, car);
  const learnt = { plan, brakes, steers, turns, wheelRad: car.steeringWheelRad };
  if (!state) return { ...learnt, shown: cue, next: cue, heldS: 0 };
  if (sameCue(cue, state.shown)) return { ...learnt, shown: state.shown, next: state.shown, heldS: 0 };
  const heldS = sameCue(cue, state.next) ? state.heldS + deltaS : deltaS;
  if (heldS < STEADY_S) return { ...learnt, shown: state.shown, next: cue, heldS };
  // From here on this learner is asked for the brake, or for another place of the wheel.
  if (rolls && brakes.waitedS === null && cue?.action === 'stop' && car.brake < BRAKING) brakes = ask(brakes);
  const wheelTo = cue ? { 'full-left': 1, 'full-right': -1, 'light-left': 0.25, 'light-right': -0.25, straighten: 0 }[cue.action as string] : undefined;
  if (rolls && steers.waitedS === null && wheelTo !== undefined) {
    const byRad = wheelTo * lockRad - car.steeringWheelRad;
    if (Math.abs(byRad) > 0.15 * lockRad) steers = { ...ask(steers), wheelRad: car.steeringWheelRad, turnsTo: Math.sign(byRad) };
  }
  return { ...learnt, brakes, steers, shown: cue, next: cue, heldS: 0 };
}
