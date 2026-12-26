import type { MessageKey, ScenarioDefinition, VehicleProfile, VehicleTelemetry } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { rearAxleCenter } from '../vehicle/geometry';
import { LINEAR_SPEED_LIMIT_MPS, updateParking, type ParkingUpdate } from './parking';
import { toRegion } from './region';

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
  | 'whole-car' | 'back-to-start'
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

type Gear = 'D' | 'R';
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
  /** A car this close to its line only needs turning parallel. */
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
  /** The nose stays to the left of this. */
  readonly noseLimitX: number;
  readonly watch: {
    readonly roll: CueWatch; readonly slant: CueWatch; readonly cross: CueWatch; readonly parallel: CueWatch;
  };
}

const deg = Math.PI / 180;
const NO_KERB_M = 9;
const STRAIGHT_WATCH = { cross: 'cross-short', slant: 'angle-slight', parallel: 'parallel-bay' } as const;
const S_WATCH = { roll: 'whole-car', cross: 'cross-lane', slant: 'angle-lane', parallel: 'parallel-bay' } as const;

type Course = Omit<SteeringLesson, 'profile' | 'target' | 'curb' | 'insideZ'>;

const COURSES: Readonly<Partial<Record<ScenarioDefinition['stageId'], Course>>> = {
  1: {
    gear: 'D', straight: true, lineX: 0, shortM: 0, slantRad: 15 * deg, lineToleranceM: 0.25, overshootM: 0.4,
    roomZ: [-3, 14.5], start: { x: 0, z: 11 }, gapZ: 2.3, noseLimitX: NO_KERB_M, watch: { ...STRAIGHT_WATCH, roll: 'gaps-ahead' },
  },
  2: {
    gear: 'R', straight: true, lineX: 0, shortM: 0, slantRad: 15 * deg, lineToleranceM: 0.25, overshootM: 0.4,
    roomZ: [-17, 3], start: { x: 0, z: -12 }, gapZ: -2.3, noseLimitX: NO_KERB_M, watch: { ...STRAIGHT_WATCH, roll: 'gaps-mirrors' },
  },
  3: {
    gear: 'D', straight: false, lineX: 0, shortM: 0, slantRad: 28 * deg, lineToleranceM: 0.15, overshootM: 0.6,
    roomZ: [-5, 6.6], start: { x: -2.75, z: 5.8 }, gapZ: null, noseLimitX: NO_KERB_M, watch: S_WATCH,
  },
  4: {
    gear: 'R', straight: false, lineX: 0.02, shortM: 0.08, slantRad: 33 * deg, lineToleranceM: 0.06, overshootM: 0.25,
    roomZ: [-4.8, 4.2], start: { x: -2.9, z: -6.6 }, gapZ: null, noseLimitX: 1.2,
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
  return { ...course, profile, target, curb, gapZ, insideZ: [front - half, half - back] };
}

type Phase =
  /** Full lock towards the line. */
  | 'in'
  /** Wheel straight, heading for the line at an angle. */
  | 'across'
  /** Full lock back, until parallel on the line. */
  | 'out'
  /** Full lock until parallel; the car is on its line. */
  | 'square'
  /** Wheel straight, along the line. */
  | 'roll'
  /** Light steering while rolling. */
  | 'trim'
  | 'stop'
  /** The car stands in place. */
  | 'done';

interface Move {
  readonly phase: Phase;
  readonly gear: Gear;
  /** The side the line is on, or the way the car is turning; 0 when it does not matter. */
  readonly side: Side | 0;
  readonly action: CueAction;
  readonly watch: CueWatch;
}

interface Plan extends Move {
  /** A correction: small, and from a standstill before every turn of the wheel. */
  readonly careful: boolean;
  /** Along the bay, or back along the way to the start. */
  readonly line: 'bay' | 'start';
  /** The car has to stop before this move. */
  readonly halt: boolean;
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
  /** How long this learner takes to act on a cue, learnt from their braking: a cue comes this much early. */
  readonly reactionS: number;
  /** How long a stop has been asked for without an answer, or null. */
  readonly unansweredS: number | null;
}

/** Simulated time a new cue must hold before it shows: the car rocks for a moment as it stops. */
const STEADY_S = 0.2;
/** From a cue to the learner acting on it, until this learner's own time is known. */
const USUAL_REACTION_S = 0.5;
const REACTION_RANGE_S = [0.2, 1.4] as const;
const REST_S = 0.3;
/** Creep starts at once, so a car that stands this long with nothing holding it is against something. */
const HELD_UP_S = 1.5;
/**
 * A car that has gone this much further since it was told to stop, without braking, is told again. Further
 * than a slow learner takes to brake: it creeps faster forwards.
 */
const PASSED_M = { D: 1.25, R: 0.7 } as const;
const BRAKING = 0.1;
const SPARE_M = 0.25;
/** Steering lightly turns the car about this fast compared with full lock; it takes this long to stop turning. */
const LIGHT_SETTLE_S = 0.6;

const wrap = (rad: number) => Math.atan2(Math.sin(rad), Math.cos(rad));
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const other = (gear: Gear): Gear => gear === 'D' ? 'R' : 'D';
const sideOf = (value: number): Side => value < 0 ? -1 : 1;
const lock = (side: Side): CueAction => side === 1 ? 'full-right' : 'full-left';
const light = (side: Side): CueAction => side === 1 ? 'light-right' : 'light-left';

/** The next plan for a car at this place. */
function nextPlan(
  before: Plan | null, lesson: SteeringLesson, car: VehicleTelemetry, parking: ParkingUpdate, reactionS: number,
  deltaS: number,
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
    careful: false, line: 'bay', halt: false, stopFrom: null, passed: false, fromRest: still, stoodS, heldUpS: 0,
  };
  const heldUp = !plan.halt && plan.phase !== 'stop' && still && car.gear === plan.gear && car.ignition
    && !car.parkingBrake && car.brake < 0.02;
  const heldUpS = heldUp ? plan.heldUpS + deltaS : 0;
  // Told to stop, the learner is told nothing else until the car stands, unless it drives on.
  if (plan.stopFrom && !still) {
    const { stopFrom } = plan;
    const droveOn = car.brake < BRAKING
      && Math.hypot(x - stopFrom.x, z - stopFrom.z) > PASSED_M[car.gear === 'R' ? 'R' : 'D'];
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

  const go = (move: Move, careful = plan.careful, line = plan.line): Plan => {
    const same = move.phase === plan.phase && move.gear === plan.gear && move.side === plan.side && before !== null
      && line === plan.line;
    if (same) {
      return { ...plan, careful, halt: false, stopFrom: null, passed: false, fromRest: plan.fromRest || plan.halt, stoodS, heldUpS };
    }
    const halt = !still && (careful || move.gear !== plan.gear) && move.phase !== 'stop';
    const stopFrom = halt || (move.phase === 'stop' && !still) ? { x, z } : null;
    return { ...move, careful, line, halt, stopFrom, passed: false, fromRest: still, stoodS, heldUpS: 0 };
  };
  const stop = (watch: CueWatch): Plan => {
    return go({ phase: 'stop', gear: plan.gear, side: plan.side, action: 'stop', watch }, true);
  };

  if (parking.reasons.length === 0) {
    if (still && stoodS >= REST_S) {
      return { ...go({ phase: 'done', gear: plan.gear, side: 0, action: 'stop', watch: 'in-place' }, true), line: 'bay' };
    }
    if (plan.phase === 'done' || (plan.phase === 'stop' && before)) return { ...plan, stoodS };
    return stop('in-place');
  }

  /** The car seen along its line when it travels in `gear`, measured towards `side`. */
  const along = (gear: Gear, side: Side | 0 = 0, line = plan.line, careful = plan.careful) => {
    const offM = (line === 'bay' ? lesson.lineX - (careful ? 0 : lesson.shortM) : lesson.start.x) - rearX;
    const slantRad = gear === 'D' ? -leftRad : leftRad;
    const to: Side = side || (Math.abs(offM) > 0.02 ? sideOf(offM) : sideOf(-slantRad));
    return { to, offM: to * offM, slantRad: to * slantRad, wheel: to * wheelRight };
  };
  /** Metres to the side while turning back to parallel from this slant, begun `waitS` from now. */
  const landM = (slantRad: number, wheel: number, waitS: number, careful: boolean) => {
    const turned = Math.max(wheel, 0);
    const from = Math.max(0, slantRad + speed / radiusM * (turned * waitS + turned * turned / 3));
    const ramp = wheel < 0 ? 0.5 * (1 + wheel) ** 2 : turned / 1.5 + 0.5;
    return radiusM * (1 - Math.cos(from)) + speed * (waitS + (careful ? 0 : ramp)) * Math.sin(from);
  };
  /** The slant at which to straighten the wheel, this far from the line. */
  const slantFor = (offM: number, careful: boolean) => {
    const full = Math.acos(clamp(1 - Math.max(offM, 0) / (2 * radiusM), -1, 1));
    return careful ? clamp(0.6 * full, 3 * deg, 25 * deg) : Math.min(lesson.slantRad, 0.75 * full);
  };
  /** Metres along the bay to get onto the line and parallel; Infinity when the car would end up past it. */
  const needM = (offM: number, slantRad: number, careful: boolean) => {
    const now = Math.max(slantRad, 0);
    if (offM - radiusM * (1 - Math.cos(now)) < -0.12) return Infinity;
    const peak = Math.max(slantRad, slantFor(offM, careful));
    const arcs = radiusM * (Math.cos(now) - Math.cos(peak)) + radiusM * (1 - Math.cos(peak));
    const across = Math.max(0, offM - arcs) / Math.tan(Math.max(peak, 2 * deg));
    return radiusM * (2 * Math.sin(peak) - Math.sin(slantRad)) + across + (careful ? 0.2 : 0.8);
  };
  /** Would the car be in place if it rolled straight on along the bay to `toZ`? */
  const fitsAt = (toZ: number) => {
    const aheadM = toZ - z, asideM = Math.tan(leftRad) * aheadM;
    const cos = Math.cos(region.headingRad), sin = Math.sin(region.headingRad);
    const [px, py, pz] = car.pose.positionM;
    const pose = { ...car.pose, positionM: [px + cos * asideM + sin * aheadM, py, pz - sin * asideM + cos * aheadM] as const };
    return updateParking({ ...car, pose }, profile, lesson.target, lesson.curb, 0, 0).reasons.length === 0;
  };
/** Would it be, if it rolled straight on in this gear? */
  const fitsAhead = (gear: Gear) => [clamp(z, insideZ[0] + 0.15, insideZ[1] - 0.15), midZ, gear === 'D' ? insideZ[0] + 0.3 : insideZ[1] - 0.3]
    .some((toZ) => (gear === 'D' ? toZ <= z : toZ >= z) && fitsAt(toZ));

  const enter = (gear: Gear, side: Side, careful = plan.careful, line = plan.line) => go({
    phase: 'in', gear, side, action: lock(side), watch: careful ? 'angle-slight' : lesson.watch.slant,
  }, careful, line);
  const across = (side: Side) => go({
    phase: 'across', gear: plan.gear, side, action: 'straighten', watch: plan.careful ? 'cross-short' : lesson.watch.cross,
  });
  const out = (gear: Gear, side: Side, careful = plan.careful, line = plan.line) => go({
    phase: 'out', gear, side, action: lock(side === 1 ? -1 : 1), watch: lesson.watch.parallel,
  }, careful, line);
  const roll = (gear: Gear, careful = plan.careful, line = plan.line) => go({
    phase: 'roll', gear, side: 0, action: straight(), watch: line === 'start' ? 'back-to-start' : lesson.watch.roll,
  }, careful, line);

  const square = (gear: Gear, line: Plan['line']) => {
    const side = sideOf(gear === 'D' ? leftRad : -leftRad);
    return go({ phase: 'square', gear, side, action: lock(side), watch: lesson.watch.parallel }, true, line);
  };

  /** A new move from where the car stands. */
  const choose = (prefer: Gear, careful: boolean): Plan => {
    for (const gear of [prefer, other(prefer)]) if (fitsAhead(gear)) return roll(gear, careful, 'bay');
    const here = along(prefer, 0, 'bay', careful);
    if (careful && here.offM <= lesson.lineToleranceM + 0.03 * Math.abs(z - midZ) && Math.abs(leftRad) < 20 * deg) {
      const roomy: Gear = roomIn('D') > roomIn('R') ? 'D' : 'R';
      // Straightening up on the way into the bay ends in place; on the way out it has to come back.
      const gear = Math.abs(z - midZ) > 1 ? (z > midZ ? 'D' : 'R') : roomIn(prefer) > 2 ? prefer : roomy;
      if (Math.abs(leftRad) <= 5 * deg) return roll(gear, true, 'bay');
      // Turn it parallel in the gear that carries the car towards its line.
      const nearer: Gear = here.to * -leftRad >= 0 ? 'D' : 'R';
      const turnIn = roomIn(nearer) > 1.2 && here.offM > 0.03 ? nearer : gear;
      return square(turnIn, 'bay');
    }
    let best: { gear: Gear; side: Side; costM: number } | null = null;
    for (const gear of [prefer, other(prefer)]) {
      const car = along(gear, 0, 'bay', careful);
      const costM = needM(car.offM, car.slantRad, careful) + (gear === prefer ? 0 : 0.5);
      if (costM > Math.min(roomIn(gear), toGapM(gear))) continue;
      // Only small corrections are made the other way round.
      if (gear !== lesson.gear && car.offM > 0.8) continue;
      // Turning back to parallel, the nose is at its furthest over: never let that be the kerb.
      const peak = Math.max(car.slantRad, slantFor(car.offM, careful));
      const noseX = lesson.lineX - car.to * radiusM * (1 - Math.cos(peak))
        + car.to * (gear === 'D' ? 1 : -1) * (profile.wheelbaseM + profile.frontOverhangM) * Math.sin(peak)
        + profile.bodySizeM[0] / 2 * Math.cos(peak);
      if (noseX > lesson.noseLimitX) continue;
      if (!best || costM < best.costM) best = { gear, side: car.to, costM };
    }
    if (best) {
      const car = along(best.gear, best.side, 'bay', careful);
      const parallelNext = car.slantRad > deg && car.offM <= landM(car.slantRad, 0, 0, true) + 0.02;
      return (parallelNext ? out : enter)(best.gear, best.side, careful, 'bay');
    }
    const away = other(lesson.gear);
    const back = along(away, 0, 'start', true);
    if (back.offM < 0.5) return Math.abs(leftRad) < 4 * deg ? roll(away, true, 'start') : square(away, 'start');
    return (back.slantRad > deg && back.offM <= landM(back.slantRad, 0, 0, true) ? out : enter)(away, back.to, true, 'start');
  };

  // The cues came on beside the bay, not where the lesson starts.
  if (!before && still && !lesson.straight && Math.hypot(rearX - lesson.start.x, z - lesson.start.z) > 1.5) return choose(lesson.gear, true);

  const { gear, careful, line } = plan;
  const now = along(gear, plan.side);
  const leadM = speed * reactionS;

  if (plan.phase === 'stop' || plan.phase === 'done') {
    if (still) return plan.watch === 'at-start' ? choose(lesson.gear, false) : choose(gear, true);
    // A car that rolled off its place again.
    return stop('not-parallel');
  }
  if (heldUpS > HELD_UP_S) return choose(other(gear), true);
  const backAtStart = line === 'start' && (gear === 'D' ? z - leadM <= lesson.start.z : z + leadM >= lesson.start.z);
  // A car that gets back there askew is turned parallel first, as far as there is room.
  const outOfRoom = line === 'bay' ? roomIn(gear) - leadM < 0.1
    : backAtStart && (Math.abs(leftRad) < 6 * deg || roomIn(gear) - leadM < 0.1);
  if (outOfRoom) {
    if (!still) return stop(line === 'start' ? 'at-start' : 'no-room');
    return line === 'start' ? choose(lesson.gear, false) : choose(other(gear), true);
  }
  const turnsByRad = leadM / radiusM;
  switch (plan.phase) {
    case 'square':
      return now.slantRad + turnsByRad >= 0 ? stop('is-parallel') : go(plan);
    case 'in': {
      if (!careful && line === 'bay' && now.slantRad < 8 * deg
        && needM(now.offM, now.slantRad, false) > roomIn(gear)) return stop('too-late');
      if (now.slantRad > 0 && now.offM <= landM(now.slantRad, now.wheel, reactionS, careful)) return out(gear, now.to);
      const offWhenStraight = now.offM + radiusM * (1 - Math.cos(Math.max(now.slantRad, 0)));
      if (now.slantRad + turnsByRad >= slantFor(offWhenStraight, careful)) return across(now.to);
      return enter(gear, now.to);
    }
    case 'across':
      if (now.offM <= landM(now.slantRad, now.wheel, reactionS, careful)) return out(gear, now.to);
      return now.slantRad < 1.5 * deg ? enter(gear, now.to) : across(now.to);
    case 'out': {
      const spareM = now.offM - landM(now.slantRad, now.wheel, 0, careful);
      if (spareM < -lesson.overshootM && now.slantRad > 10 * deg) return stop('too-late');
      if (!careful && now.wheel < -0.5 && spareM > 0.35 && now.slantRad > 8 * deg) return across(now.to);
      return now.slantRad - turnsByRad <= 0 ? stop('is-parallel') : out(gear, now.to);
    }
    case 'roll': case 'trim': {
      if (line === 'start') return roll(gear);
      const aheadM = gear === 'D' ? z - (insideZ[0] + 0.2) : insideZ[1] - 0.2 - z;
      if (fitsAhead(gear)) {
        // The place may be short: a slow reader is told before they are in it.
        const soonZ = z + (gear === 'D' ? -leadM : leadM);
        return plan.fromRest && fitsAt(soonZ) ? stop('in-place') : roll(gear);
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
      const enough = Math.abs(turnRad) < (plan.phase === 'trim' ? 0.4 : 0.8) * deg;
      const side = sideOf(turnRad);
      if (enough || (plan.phase === 'trim' && side !== plan.side)) return roll(gear);
      const aim: CueWatch = gear === 'D' ? 'aim-front' : 'aim-rear';
      return go({ phase: 'trim', gear, side, action: light(side), watch: Math.abs(wantRad) > 1.2 * deg ? aim : lesson.watch.parallel }, false);
    }
  }
}

/** The one thing to do now, for this plan and what the car is set to. */
function cueOf(plan: Plan, car: VehicleTelemetry): SteeringCue | null {
  if (plan.phase === 'done') return null;
  if (plan.passed) return { action: 'stop-now', go: null, watch: 'passed' };
  if (plan.phase === 'stop') return { action: 'stop', go: null, watch: plan.watch };
  if (plan.halt || (car.gear !== plan.gear && car.totalSpeedMps >= LINEAR_SPEED_LIMIT_MPS)) {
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

/** Follows the car: call it every physics step of the lesson's last step, with null to begin. */
export function nextSteering(
  state: SteeringState | null, lesson: SteeringLesson, car: VehicleTelemetry, parking: ParkingUpdate, deltaS: number,
): SteeringState {
  let reactionS = state?.reactionS ?? USUAL_REACTION_S;
  let unansweredS = state?.unansweredS ?? null;
  if (unansweredS !== null) {
    unansweredS += deltaS;
    if (car.brake > BRAKING) {
      reactionS = (reactionS + clamp(unansweredS, ...REACTION_RANGE_S)) / 2;
      unansweredS = null;
    } else if (state?.shown?.action !== 'stop') unansweredS = null;
  }
  const plan = nextPlan(state?.plan ?? null, lesson, car, parking, STEADY_S + reactionS, deltaS);
  const cue = cueOf(plan, car);
  const learnt = { plan, reactionS, unansweredS };
  if (!state) return { ...learnt, shown: cue, next: cue, heldS: 0 };
  if (sameCue(cue, state.shown)) return { ...learnt, shown: state.shown, next: state.shown, heldS: 0 };
  const heldS = sameCue(cue, state.next) ? state.heldS + deltaS : deltaS;
  if (heldS < STEADY_S) return { ...learnt, shown: state.shown, next: cue, heldS };
  if (cue?.action === 'stop' && car.brake < BRAKING && car.totalSpeedMps >= LINEAR_SPEED_LIMIT_MPS) learnt.unansweredS = 0;
  return { ...learnt, shown: cue, next: cue, heldS: 0 };
}
