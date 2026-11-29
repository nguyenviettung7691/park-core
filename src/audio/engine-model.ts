import type { Gear } from '../contracts';
import type { WheelEdgeContact } from '../runtime-types';
import { ENGINE_IDLE_GAIN, ENGINE_PEAK_GAIN } from './mix';

/** A sound-only rev model: it is never read by the physics. */
export interface EngineInput {
  readonly throttle: number;
  /** |signedSpeedMps| */
  readonly speedMps: number;
  readonly gear: Gear;
  readonly parkingBrake: boolean;
}

export interface EngineState {
  readonly rpm: number;
  /** 0 when silent (held), 1 when running. */
  readonly level: number;
  readonly load: number;
}

export const ENGINE_IDLE_RPM = 800;
export const ENGINE_MAX_RPM = 4000;

const RPM_RISE_S = 0.25;
const RPM_FALL_S = 0.5;
const LOAD_S = 0.15;
const LEVEL_DOWN_S = 0.2;
const LEVEL_UP_S = 0.15;
const HELD_SPEED_MPS = 0.05;
const HELD_THROTTLE = 0.02;
const SCRUB_MIN_SPEED_MPS = 0.05;

export function initialEngineState(): EngineState {
  return { rpm: ENGINE_IDLE_RPM, level: 0, load: 0 };
}

export function engineHeld(input: EngineInput): boolean {
  return input.speedMps < HELD_SPEED_MPS && input.throttle < HELD_THROTTLE &&
    (input.gear === 'P' || input.parkingBrake);
}

function approach(value: number, target: number, dtS: number, tauS: number): number {
  return value + (target - value) * (1 - Math.exp(-dtS / tauS));
}

function targetRpm({ throttle, speedMps, gear }: EngineInput): number {
  let rpm: number;
  if (gear === 'D') rpm = ENGINE_IDLE_RPM + 400 * speedMps + 2000 * throttle;
  else if (gear === 'R') rpm = ENGINE_IDLE_RPM + 650 * speedMps + 1400 * throttle;
  else rpm = ENGINE_IDLE_RPM + 3200 * throttle;
  return Math.min(ENGINE_MAX_RPM, rpm);
}

export function stepEngine(state: EngineState, input: EngineInput, dtS: number): EngineState {
  if (![input.throttle, input.speedMps, dtS, state.rpm, state.level, state.load]
    .every(Number.isFinite) || dtS < 0) {
    throw new RangeError('Engine sound input must be finite');
  }
  const throttle = Math.min(1, Math.max(0, input.throttle));
  const target = targetRpm({ ...input, throttle, speedMps: Math.abs(input.speedMps) });
  const levelTarget = engineHeld(input) ? 0 : 1;
  return {
    rpm: approach(state.rpm, target, dtS, target > state.rpm ? RPM_RISE_S : RPM_FALL_S),
    load: approach(state.load, throttle, dtS, LOAD_S),
    level: approach(state.level, levelTarget, dtS,
      levelTarget < state.level ? LEVEL_DOWN_S : LEVEL_UP_S),
  };
}

export function engineTargets(state: EngineState):
{ frequencyHz: number; cutoffHz: number; gain: number } {
  const load = Math.min(1, Math.max(0, state.load));
  return {
    // Four-cylinder firing frequency: two pulses per revolution.
    frequencyHz: state.rpm / 60 * 2,
    cutoffHz: 300 + 1500 * load,
    gain: state.level * (ENGINE_IDLE_GAIN + (ENGINE_PEAK_GAIN - ENGINE_IDLE_GAIN) * load),
  };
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
