import type { InputAction, StageId, VehicleId } from '../contracts';
import { createLessonSim, STEP_S, type LessonSim, type StartOffset } from './lesson-sim-test-utils';
import { toRegion } from './region';
import { nextSteering, steeringLesson, type CueAction, type SteeringCue, type SteeringState } from './steering-cues';

/** A learner who knows nothing but the cue on the card. */
export interface Learner {
  /** Seconds from seeing a cue to acting on it, asked for each cue. */
  readonly delayS: (cue: SteeringCue | null) => number;
  /** Brakes this many seconds after any new cue, to read it standing still, and acts `delayS` after the car stands. */
  readonly brakesToReadS?: number;
  readonly source: 'keyboard' | 'gamepad';
  /** How fast the learner turns the wheel of a gamepad, in full locks per second. */
  readonly turnRate?: number;
  /** What this learner takes for "full lock" and for "lightly", as a part of full lock. */
  readonly fullLock?: number;
  readonly lightly?: number;
  readonly start?: StartOffset;
  /** The cue this learner does not see, counted from 0. They read the card again only once the car stands. */
  readonly missedCue?: number;
  /** Before reading any cue the learner drives like this for so long: -1 to 1 steering, then they look at the card. */
  readonly wander?: readonly { readonly steering: number; readonly forS: number }[];
}

export interface Drive {
  readonly outcome: 'finished' | 'too slow' | string;
  readonly seconds: number;
  /** With where the car was seen from the bay: metres to its right and back, degrees to the left, metres per second. */
  readonly cues: readonly { readonly atS: number; readonly cue: SteeringCue | null; readonly place: readonly number[] }[];
}

const REREAD_S = 2.5;
const STEERS: ReadonlySet<CueAction> = new Set(['full-right', 'full-left', 'light-right', 'light-left', 'straighten', 'keep-straight']);
const MOVES: Partial<Record<CueAction, number>> = { straighten: 0, 'keep-straight': 0 };

/** Everything the earlier steps ask for, up to the gear and the parking brake, then waits for the way to clear. */
function reachLastStep(sim: LessonSim, source: Learner['source'], gear: 'D' | 'R'): void {
  const hold = (steps: number, actions: readonly InputAction[] = []) => {
    for (let i = 0; i < steps; i++) sim.step({ source, steering: 0, throttle: 0, brake: 1 }, i ? [] : actions);
  };
  hold(60, [{ type: 'toggle-seatbelt' }, { type: 'set-indicator', indicator: 'right' }]);
  hold(120, [{ type: 'acknowledge-step' }]);
  hold(120, [{ type: 'request-gear', gear }, { type: 'toggle-parking-brake' }]);
  hold(150);
  while (sim.actorsActive > 0 && !sim.failure && sim.timeS < 60) hold(12);
}

/** Drives lesson 1, 2, 3 or 4 to its end, or for `limitS` of simulated time, on the cues alone. */
export function followCues(stageId: StageId, vehicleId: VehicleId, learner: Learner, limitS = 120): Drive {
  const sim = createLessonSim(stageId, vehicleId, learner.start);
  try {
    const lesson = steeringLesson(sim.scenario, sim.profile, sim.curb);
    if (!lesson) throw new Error(`Lesson ${stageId} has no steering cues`);
    const { source, turnRate = 0.8, lightly = 0.25 } = learner;
    // A key is always full lock.
    const fullLock = source === 'keyboard' ? 1 : learner.fullLock ?? 1;
    reachLastStep(sim, source, lesson.gear);
    const startS = sim.timeS;
    const cues: { atS: number; cue: SteeringCue | null; place: readonly number[] }[] = [];
    const seen: { atS: number; cue: SteeringCue | null }[] = [];
    let state: SteeringState | null = null;
    let missed: { atS: number; cue: SteeringCue | null } | null = null;
    let wheel = 0; // What the learner holds, 1 to the left.
    let braking = false;
    let stoodS = 0;
    let shiftedS = -9;
    let securing = false;
    let steering = 0;
    let reading: { atS: number; cue: SteeringCue | null } | null = null;
    /** The card at this moment, and whether it changed. */
    const lookAt = () => {
      const car = sim.telemetry, last: SteeringState | null = state;
      const now = nextSteering(last, lesson, car, sim.parking, STEP_S);
      state = now;
      if (last && now.shown === last.shown) return { shown: now.shown, isNew: false };
      const { region } = sim.scenario.target;
      const leftRad = car.headingRad - region.headingRad;
      cues.push({ atS: sim.timeS - startS, cue: now.shown, place: [...toRegion(car.pose.positionM, region), Math.atan2(Math.sin(leftRad), Math.cos(leftRad)) * 180 / Math.PI, car.signedSpeedMps] });
      return { shown: now.shown, isNew: true };
    };
    let wanderS = 0;
    const wander = [...learner.wander ?? []];
    while (wander.length > 0 && !sim.failure) {
      // The card goes on without them, as it does in the app.
      lookAt();
      sim.step({ source, steering: wander[0].steering, throttle: 0, brake: 0 });
      wanderS += STEP_S;
      if (wanderS >= wander[0].forS) { wander.shift(); wanderS = 0; }
    }
    let looksUp = learner.wander !== undefined;
    while (!sim.failure && !sim.success && sim.timeS - startS < limitS) {
      const car = sim.telemetry;
      const nowS = sim.timeS - startS;
      const { shown, isNew } = lookAt();
      if (isNew || looksUp) {
        looksUp = false;
        const cue = { atS: nowS, cue: shown };
        if (cues.length - 1 === learner.missedCue) {
          missed = cue;
          // Someone who missed the very first cue still drives off.
          if (cues.length === 1) seen.push({ atS: nowS, cue: { action: 'keep-straight', go: lesson.gear, watch: 'whole-car' } });
        } else {
          missed = null;
          if (learner.brakesToReadS === undefined) seen.push({ atS: nowS + learner.delayS(shown), cue: shown });
          else reading = { atS: nowS + learner.brakesToReadS, cue: shown };
        }
      }
      stoodS = car.totalSpeedMps < 0.05 ? stoodS + STEP_S : 0;
      if (missed && stoodS > REREAD_S && nowS - missed.atS > REREAD_S) { seen.push(missed); missed = null; }

      if (reading && nowS >= reading.atS) {
        braking = true;
        if (stoodS > learner.delayS(reading.cue)) { seen.push({ atS: nowS, cue: reading.cue }); reading = null; }
      }

      const actions: InputAction[] = [];
      while (seen.length > 0 && seen[0].atS <= nowS) {
        const { cue } = seen.shift()!;
        securing = cue === null;
        const steer = cue && ({ 'full-right': -fullLock, 'full-left': fullLock, 'light-right': -lightly, 'light-left': lightly, ...MOVES } as Partial<Record<CueAction, number>>)[cue.action];
        if (typeof steer === 'number') {
          wheel = steer;
          // From a standstill the wheel is turned first; the brake comes off below.
          braking = stoodS > 0 && (cue?.go != null || learner.brakesToReadS !== undefined);
        } else braking = true;
        if (cue?.action === 'gear-d' || cue?.action === 'gear-r') actions.push({ type: 'request-gear', gear: cue.action === 'gear-d' ? 'D' : 'R' });
        if (cue?.action === 'parking-brake-off') actions.push({ type: 'toggle-parking-brake' });
        if (cue?.action === 'engine-on') actions.push({ type: 'toggle-ignition' });
      }
      const shownWheel = car.steeringWheelRad / sim.profile.steeringWheelLockRad;
      // Who stopped only to read goes on; anyone else waits to be told.
      const drivesOff = learner.brakesToReadS === undefined ? shown?.go === car.gear
        : shown !== null && STEERS.has(shown.action);
      if (braking && drivesOff && stoodS > 0.3 && Math.abs(shownWheel - wheel) < 0.06
        && seen.length === 0 && !missed && !reading) braking = false;
      if (securing && stoodS > 0.5 && nowS - shiftedS > 1) {
        shiftedS = nowS;
        if (car.gear !== 'P') actions.push({ type: 'request-gear', gear: 'P' });
        else if (!car.parkingBrake) actions.push({ type: 'toggle-parking-brake' });
        else if (car.ignition) actions.push({ type: 'toggle-ignition' });
      }
      // A key is down or up; a stick or wheel is moved at the learner's own speed.
      if (source === 'keyboard') {
        const full = Math.abs(wheel) > 0.5;
        steering = wheel !== 0 && (full || Math.abs(shownWheel) < Math.abs(wheel)) ? Math.sign(wheel) : 0;
      } else steering += Math.max(-turnRate * STEP_S, Math.min(turnRate * STEP_S, wheel - steering));
      sim.step({ source, steering, throttle: 0, brake: braking || securing ? 1 : 0 }, actions);
    }
    return {
      outcome: sim.success ? 'finished' : sim.failure?.reason ?? 'too slow', seconds: sim.timeS - startS, cues,
    };
  } finally {
    sim.dispose();
  }
}
