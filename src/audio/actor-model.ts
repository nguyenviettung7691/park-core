/**
 * Pure maths for pedestrian and NPC car sounds: distance, pan, speed, footsteps and engine
 * targets. No Web Audio nodes here. Non-finite input yields silence, never a throw or a NaN.
 */
import type { Vec3Data } from '../contracts';
import type { ActorPose } from '../world/actors';

export interface Listener {
  readonly positionM: Vec3Data;
  readonly headingRad: number;
}

export const CAR_RANGE_M = 25;
export const PEDESTRIAN_RANGE_M = 8;
export const REF_DISTANCE_M = 1.5;
export const MAX_CAR_VOICES = 3;
export const STEP_LENGTH_M = 0.7;
export const MAX_STEPS_PER_FRAME = 2;
export const MAX_STRIDE_JUMP_M = 2;
export const MAX_POSE_JUMP_M = 5;

/**
 * Horizontal (x/z) distance from the listener, or with `inSpace` (an actor with its own path heights,
 * `ActorPose.ownHeights`) the distance in three dimensions; Infinity when any input is non-finite.
 */
export function actorDistanceM(listener: Listener, positionM: Vec3Data, inSpace = false): number {
  const dx = positionM[0] - listener.positionM[0];
  const dz = positionM[2] - listener.positionM[2];
  const d = inSpace ? Math.hypot(dx, positionM[1] - listener.positionM[1], dz) : Math.hypot(dx, dz);
  return Number.isFinite(d) ? d : Infinity;
}

/** The distance an actor is heard from: in plan, or in space for one with its own path heights. */
export function poseDistanceM(listener: Listener, pose: ActorPose): number {
  return actorDistanceM(listener, pose.positionM, pose.ownHeights === true);
}

export function actorGain(distanceM: number, kind: ActorPose['kind']): number {
  if (!Number.isFinite(distanceM)) return 0;
  const range = kind === 'car' ? CAR_RANGE_M : PEDESTRIAN_RANGE_M;
  if (distanceM >= range) return 0;
  if (distanceM <= REF_DISTANCE_M) return 1;
  return ((range - distanceM) / (range - REF_DISTANCE_M)) ** 2;
}

/** -1 (left) to 1 (right), using the learner's right vector (cos h, -sin h); `inSpace` as actorDistanceM. */
export function actorPan(listener: Listener, positionM: Vec3Data, inSpace = false): number {
  const distance = actorDistanceM(listener, positionM, inSpace);
  if (!(distance >= 0.01) || !Number.isFinite(distance)) return 0;
  const h = listener.headingRad;
  const dot = (positionM[0] - listener.positionM[0]) * Math.cos(h) -
    (positionM[2] - listener.positionM[2]) * Math.sin(h);
  const pan = dot / distance;
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-1, Math.min(1, pan));
}

/** Visible in-range cars, nearest first, at most `max`, written into `out` (no allocation). */
export function selectNearestCars(
  poses: readonly ActorPose[], listener: Listener, max: number, out: ActorPose[],
): ActorPose[] {
  out.length = 0;
  if (!(max > 0)) return out;
  for (let i = 0; i < poses.length; i += 1) {
    const pose = poses[i]!;
    if (pose.kind !== 'car' || !pose.visible) continue;
    const d = poseDistanceM(listener, pose);
    if (!(d < CAR_RANGE_M)) continue;
    let at = out.length;
    while (at > 0 && poseDistanceM(listener, out[at - 1]!) > d) at -= 1;
    if (at >= max) continue;
    if (out.length < max) out.push(pose);
    for (let j = out.length - 1; j > at; j -= 1) out[j] = out[j - 1]!;
    out[at] = pose;
  }
  return out;
}

export function actorSpeedMps(previousM: Vec3Data, currentM: Vec3Data, dtS: number): number {
  if (!(dtS > 0) || !Number.isFinite(dtS)) return 0;
  const jump = Math.hypot(
    currentM[0] - previousM[0], currentM[1] - previousM[1], currentM[2] - previousM[2],
  );
  if (!Number.isFinite(jump) || jump > MAX_POSE_JUMP_M) return 0;
  return jump / dtS;
}

/** Step boundaries crossed between two stride readings; 0 on reset, jump or bad input. */
export function stepsDue(previousStrideM: number, strideM: number, stepLengthM = STEP_LENGTH_M): number {
  if (!Number.isFinite(previousStrideM) || !Number.isFinite(strideM)) return 0;
  const delta = strideM - previousStrideM;
  if (delta <= 0 || delta > MAX_STRIDE_JUMP_M) return 0;
  const crossed = Math.floor(strideM / stepLengthM) - Math.floor(previousStrideM / stepLengthM);
  return Math.max(0, Math.min(MAX_STEPS_PER_FRAME, crossed));
}

export interface NpcEngineTargets {
  frequencyHz: number;
  cutoffHz: number;
  gain: number;
  wheelGain: number;
}

export function npcEngineTargets(
  speedMps: number, braking: boolean, out: NpcEngineTargets,
): NpcEngineTargets {
  const speed = Number.isFinite(speedMps) ? Math.max(0, speedMps) : 0;
  const rpm = 800 + 300 * Math.min(speed, 12);
  out.frequencyHz = rpm / 30;
  out.cutoffHz = Math.min(900, 250 + 60 * speed);
  out.gain = (0.4 + 0.6 * Math.min(1, speed / 8)) * (braking ? 0.8 : 1);
  out.wheelGain = Math.min(1, speed / 10) ** 2;
  return out;
}
