import type {
  CheckMoment,
  Gear,
  Indicator,
  ObservationRecord,
  ObservationTarget,
} from '../contracts';
import type { MirrorCentres } from '../views/look-targets';
import type { FailureEvent } from './failure';
import type { StrictnessRules } from './strictness';
import {
  createLookTargets,
  lastCompletedS,
  stepLookTargets,
  type LookSample,
  type LookTargetState,
} from './observation-looks';

/** Same threshold as the actor triggers: above this the car is moving. */
export const MOVING_SPEED_MPS = 0.2;
/** Fully at rest (checkpoint "stopped" threshold). */
export const REST_SPEED_MPS = 0.1;
/** Consecutive rest after which the next rearward start is a new reverse. */
export const REVERSE_REST_S = 1.5;
/** A signal given while moving commits this long after switching on. */
export const SIGNAL_GRACE_S = 3;
export { WINDOW_S } from './strictness';

/** Float slack in favour of the driver on accumulated-time comparisons. */
const TIME_EPSILON_S = 1e-9;

type Side = 'left' | 'right';

export interface ObservationSample extends LookSample {
  readonly timeS: number;
  readonly signedSpeedMps: number;
  readonly gear: Gear;
  readonly indicator: Indicator;
}

export interface ObservationPrompt {
  readonly moment: CheckMoment;
  readonly side: Side | null;
  readonly required: readonly ObservationTarget[];
  readonly done: readonly ObservationTarget[];
}

interface PendingSignal {
  readonly side: Side;
  readonly onS: number;
  readonly moving: boolean;
  /** Start-commit floor as it stood when the indicator went on (moving signals only use it). */
  readonly floorS: number;
}

/** The tier rules observation judging reads. */
export type ObservationRules = Pick<StrictnessRules, 'lookWindowS' | 'failOnMissedReverse'>;

export interface ObservationState {
  readonly rules: ObservationRules;
  /** The lesson's side: moving-off checks use it while no indicator is on. */
  readonly defaultSide: Side;
  readonly looks: LookTargetState;
  readonly previousSpeedMps: number;
  readonly previousIndicator: Indicator;
  /** True until the attempt's first start (forward or rearward). */
  readonly moveOffOpen: boolean;
  /** Latched: the next rearward start is a new reverse. */
  readonly reverseDue: boolean;
  readonly restS: number;
  readonly signal: PendingSignal | null;
  /** Time of the last record committed at a motion start; the look window floor. */
  readonly lastCommitS: number;
  readonly prompt: ObservationPrompt | null;
}

export interface ObservationStep {
  readonly state: ObservationState;
  readonly record: ObservationRecord | null;
  readonly failure: FailureEvent | null;
  readonly prompt: ObservationPrompt | null;
  readonly promptChanged: boolean;
}

const REVERSE_TARGETS: readonly ObservationTarget[] = ['mirror-rear', 'mirror-left', 'mirror-right', 'rear-window'];
const SIDE_TARGETS: Readonly<Record<Side, readonly ObservationTarget[]>> = {
  left: ['mirror-rear', 'mirror-left', 'shoulder-left'],
  right: ['mirror-rear', 'mirror-right', 'shoulder-right'],
};

/** Reverse ignores `side`; moving-off and signal moments use it (left when null). */
export function requiredTargets(moment: CheckMoment, side: Side | null): readonly ObservationTarget[] {
  return moment === 'reverse' ? REVERSE_TARGETS : SIDE_TARGETS[side ?? 'left'];
}

export function createObservationState(
  rules: ObservationRules, mirrors: MirrorCentres, defaultSide: Side = 'left',
): ObservationState {
  return {
    rules,
    defaultSide,
    looks: createLookTargets(mirrors),
    previousSpeedMps: 0,
    previousIndicator: 'off',
    moveOffOpen: true,
    reverseDue: true,
    restS: 0,
    signal: null,
    lastCommitS: Number.NEGATIVE_INFINITY,
    prompt: null,
  };
}

interface Moment {
  readonly moment: CheckMoment;
  readonly side: Side | null;
  readonly windowStartS: number;
}

/** Looks count from here: the tier window before `commitS`, never before `floorS`; no window = since `floorS`. */
function windowStart(rules: ObservationRules, commitS: number, floorS: number): number {
  return rules.lookWindowS === null ? floorS : Math.max(commitS - rules.lookWindowS, floorS);
}

function performedTargets(
  looks: LookTargetState, required: readonly ObservationTarget[], windowStartS: number, commitS: number,
): ObservationTarget[] {
  return required.filter((t) => {
    const at = lastCompletedS(looks, t);
    return at !== null && at >= windowStartS - TIME_EPSILON_S && at <= commitS + TIME_EPSILON_S;
  });
}

function signalMoment(side: Side): CheckMoment {
  return side === 'left' ? 'signal-left' : 'signal-right';
}

function samePrompt(a: ObservationPrompt | null, b: ObservationPrompt | null): boolean {
  if (a === null || b === null) return a === b;
  return a.moment === b.moment && a.side === b.side
    && a.required.length === b.required.length && a.required.every((t, i) => b.required[i] === t)
    && a.done.length === b.done.length && a.done.every((t, i) => b.done[i] === t);
}

export function stepObservation(state: ObservationState, sample: ObservationSample, dtS: number): ObservationStep {
  const looks = stepLookTargets(state.looks, sample, sample.timeS, dtS);
  const v = sample.signedSpeedMps;
  const nowS = sample.timeS;
  const moving = Math.abs(v) > MOVING_SPEED_MPS;
  const lastCommitS = state.lastCommitS;

  // Reverse-due latch: forward motion or a long enough full stop since the last reverse record.
  // Forward motion counts only out of R: a rebound while still in reverse gear is the same reverse.
  const restS = Math.abs(v) < REST_SPEED_MPS ? state.restS + dtS : 0;
  const forwardManoeuvre = v > MOVING_SPEED_MPS && sample.gear !== 'R';
  let reverseDue = state.reverseDue || forwardManoeuvre || restS >= REVERSE_REST_S - TIME_EPSILON_S;

  // Indicator: a change to left/right replaces any pending signal; off drops it. The signal is a
  // moving one only if the car was moving on the step before, so switching on while crossing
  // 0.2 m/s merges into that start.
  let signal = state.signal;
  if (sample.indicator !== state.previousIndicator) {
    signal = sample.indicator === 'off'
      ? null
      : {
        side: sample.indicator,
        onS: nowS,
        moving: Math.abs(state.previousSpeedMps) > MOVING_SPEED_MPS,
        floorS: lastCommitS,
      };
  }

  const forwardStart = state.previousSpeedMps <= MOVING_SPEED_MPS && v > MOVING_SPEED_MPS;
  const rearwardStart = state.previousSpeedMps >= -MOVING_SPEED_MPS && v < -MOVING_SPEED_MPS;
  const firstStart = state.moveOffOpen && (forwardStart || rearwardStart);
  const moveOffOpen = state.moveOffOpen && !firstStart;

  let due: Moment | null = null;
  const atRestSignal = signal !== null && !signal.moving ? signal : null;
  if (forwardStart) {
    const window = windowStart(state.rules, nowS, lastCommitS);
    if (atRestSignal !== null) {
      due = { moment: firstStart ? 'moving-off' : signalMoment(atRestSignal.side), side: atRestSignal.side, windowStartS: window };
      signal = null;
    } else if (firstStart) {
      const side = sample.indicator === 'off' ? state.defaultSide : sample.indicator;
      due = { moment: 'moving-off', side, windowStartS: window };
    }
  } else if (rearwardStart) {
    const window = windowStart(state.rules, nowS, lastCommitS);
    if (reverseDue) {
      due = { moment: 'reverse', side: null, windowStartS: window };
      if (atRestSignal !== null) signal = null;
    } else if (atRestSignal !== null) {
      due = { moment: signalMoment(atRestSignal.side), side: atRestSignal.side, windowStartS: window };
      signal = null;
    }
  }
  // Records made at a motion start raise the window floor; a moving signal's timed commit does not.
  const startCommitted = due !== null;
  // A moving signal commits after its grace time; if a start committed this step it waits one step.
  if (due === null && signal !== null && signal.moving && nowS >= signal.onS + SIGNAL_GRACE_S - TIME_EPSILON_S) {
    due = {
      moment: signalMoment(signal.side),
      side: signal.side,
      windowStartS: windowStart(state.rules, signal.onS, signal.floorS),
    };
    signal = null;
  }

  let record: ObservationRecord | null = null;
  let failure: FailureEvent | null = null;
  if (due !== null) {
    const required = requiredTargets(due.moment, due.side);
    const performed = performedTargets(looks, required, due.windowStartS, nowS);
    const missed = required.filter((t) => !performed.includes(t));
    record = { moment: due.moment, atS: nowS, side: due.side, performed, missed };
    if (due.moment === 'reverse') reverseDue = false;
    if (due.moment === 'reverse' && state.rules.failOnMissedReverse && missed.length > 0) {
      failure = { reason: 'missed-observation', obstacleId: null };
    }
  }
  const commitS = startCommitted ? nowS : lastCommitS;
  const nextRestS = record !== null && record.moment === 'reverse' ? 0 : restS;

  // Coach prompt: what would be judged if the pending moment committed now.
  let pending: Moment | null = null;
  if (sample.gear === 'R' && reverseDue && !moving) {
    pending = { moment: 'reverse', side: null, windowStartS: windowStart(state.rules, nowS, commitS) };
  } else if (signal !== null) {
    pending = signal.moving
      ? { moment: signalMoment(signal.side), side: signal.side, windowStartS: windowStart(state.rules, signal.onS, signal.floorS) }
      : {
        moment: moveOffOpen ? 'moving-off' : signalMoment(signal.side),
        side: signal.side,
        windowStartS: windowStart(state.rules, nowS, commitS),
      };
  } else if (moveOffOpen && !moving) {
    pending = { moment: 'moving-off', side: state.defaultSide, windowStartS: windowStart(state.rules, nowS, commitS) };
  }
  let prompt: ObservationPrompt | null = null;
  if (pending !== null) {
    const required = requiredTargets(pending.moment, pending.side);
    prompt = {
      moment: pending.moment,
      side: pending.side,
      required,
      done: performedTargets(looks, required, pending.windowStartS, nowS),
    };
  }
  const promptChanged = !samePrompt(state.prompt, prompt);
  if (!promptChanged) prompt = state.prompt;

  return {
    state: {
      rules: state.rules,
      defaultSide: state.defaultSide,
      looks,
      previousSpeedMps: v,
      previousIndicator: sample.indicator,
      moveOffOpen,
      reverseDue,
      restS: nextRestS,
      signal,
      lastCommitS: commitS,
      prompt,
    },
    record,
    failure,
    prompt,
    promptChanged,
  };
}
