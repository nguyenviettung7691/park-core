import type { Gear } from '../contracts';
import type { WheelEdgeContact } from '../runtime-types';
import { ENGINE_IDLE_GAIN, ENGINE_PEAK_GAIN, INTAKE_PEAK_GAIN } from './mix';

/** A sound-only rev model: it is never read by the physics. */
export interface EngineInput {
  readonly throttle: number;
  /** |signedSpeedMps| */
  readonly speedMps: number;
  readonly gear: Gear;
  readonly parkingBrake: boolean;
  /** Engine running; off silences the engine whatever the pedals do. */
  readonly ignition: boolean;
}

export interface EngineState {
  rpm: number;
  /** 0 when silent (held), 1 when running. */
  level: number;
  load: number;
  /** `off` silent, `crank` starter turning (silent engine), `run` normal. */
  phase: 'off' | 'crank' | 'run';
  /** Seconds spent in `crank`. */
  phaseS: number;
  /** Seconds left of the post-crank window in which a held engine may still be heard. */
  settleS: number;
}

export const ENGINE_IDLE_RPM = 800;
export const ENGINE_MAX_RPM = 4000;
/** Starter time before the engine catches. */
export const ENGINE_CRANK_S = 0.8;
/** The engine catches above idle and settles back down. */
export const ENGINE_FLARE_RPM = 1500;

const RPM_RISE_S = 0.25;
const RPM_FALL_S = 0.5;
/** Out of gear the engine is unloaded, so it revs up and down faster. */
const RPM_RISE_FREE_S = 0.12;
const RPM_FALL_FREE_S = 0.25;
const LOAD_S = 0.15;
const LEVEL_DOWN_S = 0.2;
const LEVEL_UP_S = 0.15;
const HELD_SPEED_MPS = 0.05;
const HELD_THROTTLE = 0.02;
const SCRUB_MIN_SPEED_MPS = 0.05;
/** After the crank a held engine is audible until rpm is within 5% of idle, for at most this. */
const SETTLE_MAX_S = 1.5;
const SETTLE_RPM_BAND = 0.05;

export function initialEngineState(): EngineState {
  // A session starts with ignition on, so it never cranks.
  return { rpm: ENGINE_IDLE_RPM, level: 0, load: 0, phase: 'run', phaseS: 0, settleS: 0 };
}

export function engineHeld(input: EngineInput): boolean {
  return input.speedMps < HELD_SPEED_MPS && input.throttle < HELD_THROTTLE &&
    (input.gear === 'P' || input.parkingBrake);
}

function approach(value: number, target: number, dtS: number, tauS: number): number {
  return value + (target - value) * (1 - Math.exp(-dtS / tauS));
}

function targetRpm(throttle: number, speedMps: number, gear: Gear): number {
  let rpm: number;
  if (gear === 'D') rpm = ENGINE_IDLE_RPM + 400 * speedMps + 2000 * throttle;
  else if (gear === 'R') rpm = ENGINE_IDLE_RPM + 650 * speedMps + 1400 * throttle;
  else rpm = ENGINE_IDLE_RPM + 3200 * throttle;
  return Math.min(ENGINE_MAX_RPM, rpm);
}

/**
 * Advances the sound-only engine by `dtS`. Writes into `out` (which may be `state` itself, so
 * the per-frame caller allocates nothing) and returns it.
 */
export function stepEngine(
  state: EngineState, input: EngineInput, dtS: number, out: EngineState = initialEngineState(),
): EngineState {
  if (!Number.isFinite(input.throttle) || !Number.isFinite(input.speedMps) ||
      !Number.isFinite(dtS) || dtS < 0 || !Number.isFinite(state.rpm) ||
      !Number.isFinite(state.level) || !Number.isFinite(state.load)) {
    throw new RangeError('Engine sound input must be finite');
  }
  let phase = state.phase;
  let phaseS = state.phaseS;
  let flared = false;
  let settleS = state.settleS;
  if (!input.ignition) {
    phase = 'off';
    phaseS = 0;
    settleS = 0;
  } else if (phase === 'off') {
    phase = 'crank';
    phaseS = 0;
  }
  if (phase === 'crank') {
    phaseS += dtS;
    if (phaseS >= ENGINE_CRANK_S) {
      phase = 'run';
      phaseS = 0;
      flared = true;
      settleS = SETTLE_MAX_S;
    }
  }
  const throttle = Math.min(1, Math.max(0, input.throttle));
  const target = targetRpm(throttle, Math.abs(input.speedMps), input.gear);
  const inGear = input.gear === 'D' || input.gear === 'R';
  const rising = target > state.rpm;
  const tau = inGear ? (rising ? RPM_RISE_S : RPM_FALL_S)
    : (rising ? RPM_RISE_FREE_S : RPM_FALL_FREE_S);
  const settling = settleS > 0;
  const levelTarget = phase !== 'run' || (engineHeld(input) && !settling) ? 0 : 1;
  const levelTau = levelTarget < state.level ? LEVEL_DOWN_S : LEVEL_UP_S;
  const rpm = flared ? ENGINE_FLARE_RPM : approach(state.rpm, target, dtS, tau);
  const load = approach(state.load, throttle, dtS, LOAD_S);
  const level = approach(state.level, levelTarget, dtS, levelTau);
  out.rpm = rpm;
  out.load = load;
  out.level = level;
  out.phase = phase;
  out.phaseS = phaseS;
  // The window ends when the flare has settled to idle or its time is up.
  const settled = Math.abs(rpm - ENGINE_IDLE_RPM) <= ENGINE_IDLE_RPM * SETTLE_RPM_BAND;
  out.settleS = flared || !settled ? Math.max(0, settleS - (flared ? 0 : dtS)) : 0;
  return out;
}

export interface EngineTargets {
  frequencyHz: number;
  cutoffHz: number;
  gain: number;
  /** Firing-pulse (tremolo) rate: one pulse per cylinder firing group, rpm / 30. */
  pulseHz: number;
  /** Tremolo depth 0-1: 0.15 at idle load rising to 0.35 at full load. */
  pulseDepth: number;
  /** Sub-octave of the firing frequency. */
  subHz: number;
  intakeGain: number;
  intakeCutoffHz: number;
}

/** Maps engine state to oscillator, filter and gain targets; writes into `out` when given. */
export function engineTargets(
  state: Pick<EngineState, 'rpm' | 'level' | 'load'>,
  out: EngineTargets = {
    frequencyHz: 0, cutoffHz: 0, gain: 0, pulseHz: 0, pulseDepth: 0, subHz: 0, intakeGain: 0,
    intakeCutoffHz: 0,
  },
): EngineTargets {
  const load = Math.min(1, Math.max(0, state.load));
  // Four-cylinder firing frequency: two pulses per revolution.
  out.frequencyHz = state.rpm / 60 * 2;
  out.cutoffHz = 300 + 1500 * load;
  out.gain = state.level * (ENGINE_IDLE_GAIN + (ENGINE_PEAK_GAIN - ENGINE_IDLE_GAIN) * load);
  out.pulseHz = state.rpm / 30;
  out.pulseDepth = 0.15 + 0.2 * load;
  out.subHz = out.frequencyHz / 2;
  out.intakeGain = state.level * load * INTAKE_PEAK_GAIN;
  out.intakeCutoffHz = 500 + 0.5 * state.rpm;
  return out;
}

/** 0-1 scrub level: moving tyres touching a curb (wheel stops do not scrub). */
export function scrubLevel(edges: readonly WheelEdgeContact[], speedMps: number): number {
  const speed = Math.abs(speedMps);
  if (!(speed >= SCRUB_MIN_SPEED_MPS)) return 0;
  let count = 0;
  for (const edge of edges) if (edge.kind === 'curb' && edge.state === 'touching') count += 1;
  if (count === 0) return 0;
  return Math.min(1, speed / 2) * Math.min(1, 0.6 + 0.2 * (count - 1));
}
