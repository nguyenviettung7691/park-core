import type { QuatData, ScenarioDefinition, Vec3Data } from '../contracts';
import { rearAxleCenter, rotate } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';

/** A heading's rotation and its right-hand and forward axes in world space. */
export interface HeadingFrame {
  readonly rotation: QuatData;
  readonly right: Vec3Data;
  readonly forward: Vec3Data;
}

export function headingFrame(yawRad: number): HeadingFrame {
  const rotation = [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)] as const;
  return { rotation, right: rotate(rotation, [1, 0, 0]), forward: rotate(rotation, [0, 0, -1]) };
}

/** `to - from` in the frame's ground plane: `lateralM` along its right axis, `alongM` along its forward. */
export function frameOffset(frame: HeadingFrame, from: Vec3Data, to: Vec3Data):
{ readonly lateralM: number; readonly alongM: number } {
  const dx = to[0] - from[0], dz = to[2] - from[2];
  return {
    lateralM: dx * frame.right[0] + dz * frame.right[2],
    alongM: dx * frame.forward[0] + dz * frame.forward[2],
  };
}

/**
 * The gear a lesson is driven in: the first D or R gear checkpoint in its steps. A lesson without one
 * (lesson 9 recalls the sequence unprompted) goes by geometry: R when the target's rear axle lies
 * behind the spawn's along the spawn's forward axis, D when ahead.
 */
export function lessonGear(scenario: ScenarioDefinition): 'D' | 'R' {
  for (const step of scenario.steps) {
    for (const checkpoint of step.required) {
      if (checkpoint.kind === 'gear' && (checkpoint.gear === 'D' || checkpoint.gear === 'R')) {
        return checkpoint.gear;
      }
    }
  }
  // Rear axles are measured for the sedan; the direction is the same for every profile.
  const profile = profiles.sedan;
  const spawn = scenario.spawnByVehicle.sedan;
  const frame = headingFrame(spawn.yawRad);
  const region = scenario.target.region;
  const startRear = rearAxleCenter({ positionM: spawn.positionM, rotation: frame.rotation }, profile);
  const targetRear = rearAxleCenter({
    positionM: [region.centerM[0], profile.centerOfMassHeightM, region.centerM[2]],
    rotation: headingFrame(region.headingRad).rotation,
  }, profile);
  const { alongM } = frameOffset(frame, startRear, targetRear);
  if (Math.abs(alongM) < 0.01) {
    throw new Error(`Lesson ${scenario.stageId} has no D/R gear checkpoint and its target is beside the spawn`);
  }
  return alongM < 0 ? 'R' : 'D';
}

/**
 * The side a lesson's look checks default to before an indicator is on: the value of its first
 * left/right indicator checkpoint. A lesson without one (lesson 9) goes by geometry: the side of the
 * spawn's heading the target centre lies on. Null when the target is straight ahead or behind.
 */
export function lessonSide(scenario: ScenarioDefinition): 'left' | 'right' | null {
  for (const step of scenario.steps) {
    for (const checkpoint of step.required) {
      if (checkpoint.kind === 'indicator' && checkpoint.value !== 'off') return checkpoint.value;
    }
  }
  const spawn = scenario.spawnByVehicle.sedan;
  const { lateralM } = frameOffset(headingFrame(spawn.yawRad), spawn.positionM, scenario.target.region.centerM);
  if (Math.abs(lateralM) < 0.01) return null;
  return lateralM > 0 ? 'right' : 'left';
}

/** A rear-axle centre and the car's yaw there. */
export interface RearAxleSample {
  readonly rearM: Vec3Data;
  readonly yawRad: number;
}

export interface RearAxlePathOptions {
  /** Radius of every arc (the routing radius). */
  readonly radiusM: number;
  /** The gear the path is driven in: D moves the rear axle along the forward axis, R backward. */
  readonly gear: 'D' | 'R';
  /** Longest step between samples. */
  readonly spacingM: number;
}

const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * Rear-axle samples from `start` to `end`, both included; every sample keeps the start's height.
 * A target at the start's heading is reached straight when it lies on the heading's axis, otherwise
 * by an S-curve of two equal arcs (it then ends level with the target, not necessarily on it). A
 * target at a different heading is reached by straight - one arc - straight; it throws when the
 * target is too close for the arc (either straight would be negative).
 */
export function rearAxlePath(start: RearAxleSample, end: RearAxleSample, options: RearAxlePathOptions):
RearAxleSample[] {
  const { radiusM, spacingM } = options;
  // Reversing, the rear axle runs along the car's backward axis (sin yaw, cos yaw) and a positive
  // yaw rate swings it right; driving forward both flip.
  const sense = options.gear === 'R' ? 1 : -1;
  const startRear = start.rearM;
  const height = startRear[1];
  const turnRad = wrapAngle(end.yawRad - start.yawRad);

  if (Math.abs(turnRad) <= 1e-6) {
    // Offsets in the start's frame: lateral along its right-hand axis, longitudinal along its forward.
    const { lateralM, alongM } = frameOffset(headingFrame(start.yawRad), startRear, end.rearM);
    if (Math.abs(lateralM) < 0.01) {
      const samples = Math.ceil(Math.abs(alongM) / spacingM);
      return Array.from({ length: samples + 1 }, (_, index) => {
        const fraction = index / samples;
        return { rearM: [startRear[0] + (end.rearM[0] - startRear[0]) * fraction, height,
          startRear[2] + (end.rearM[2] - startRear[2]) * fraction], yawRad: end.yawRad };
      });
    }
    const sTurnRad = Math.acos(1 - Math.abs(lateralM) / (2 * radiusM));
    const arcLengthM = radiusM * sTurnRad;
    const direction = Math.sign(lateralM);
    const path: RearAxleSample[] = [{ rearM: startRear, yawRad: start.yawRad }];
    const rear = [...startRear] as [number, number, number];
    let yaw = start.yawRad;
    for (const curvature of [sense * direction / radiusM, -sense * direction / radiusM]) {
      const count = Math.ceil(arcLengthM / spacingM);
      for (let index = 0; index < count; index += 1) {
        const oldYaw = yaw;
        yaw += curvature * Math.min(spacingM, arcLengthM - index * spacingM);
        rear[0] += sense * (Math.cos(oldYaw) - Math.cos(yaw)) / curvature;
        rear[2] += sense * (Math.sin(yaw) - Math.sin(oldYaw)) / curvature;
        path.push({ rearM: [rear[0], rear[1], rear[2]], yawRad: yaw });
      }
    }
    return path;
  }

  // Straight a along the start's travel direction, the arc, straight b along the end's.
  const travel = (yaw: number) => [sense * Math.sin(yaw), sense * Math.cos(yaw)] as const;
  const curvature = Math.sign(turnRad) / radiusM;
  const endYaw = start.yawRad + turnRad;
  const arcM = [sense * (Math.cos(start.yawRad) - Math.cos(endYaw)) / curvature,
    sense * (Math.sin(endYaw) - Math.sin(start.yawRad)) / curvature];
  const t0 = travel(start.yawRad), t1 = travel(endYaw);
  const restX = end.rearM[0] - startRear[0] - arcM[0];
  const restZ = end.rearM[2] - startRear[2] - arcM[1];
  // Solve a * t0 + b * t1 = rest (Cramer's rule; t0 x t1 = sin(turn) up to sign, non-zero here).
  const det = t0[0] * t1[1] - t0[1] * t1[0];
  const firstM = (restX * t1[1] - restZ * t1[0]) / det;
  const lastM = (t0[0] * restZ - t0[1] * restX) / det;
  if (Math.abs(det) < 1e-6 || firstM < -1e-9 || lastM < -1e-9) {
    throw new Error(`Target too close for a ${radiusM} m arc: straights ${firstM.toFixed(3)} m `
      + `and ${lastM.toFixed(3)} m`);
  }
  const path: RearAxleSample[] = [{ rearM: startRear, yawRad: start.yawRad }];
  const straight = (from: Vec3Data, to: Vec3Data, yawRad: number) => {
    const samples = Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / spacingM);
    for (let index = 1; index <= samples; index += 1) {
      const fraction = index / samples;
      path.push({ rearM: [from[0] + (to[0] - from[0]) * fraction, height,
        from[2] + (to[2] - from[2]) * fraction], yawRad });
    }
  };
  const arcStart: Vec3Data = [startRear[0] + Math.max(firstM, 0) * t0[0], height,
    startRear[2] + Math.max(firstM, 0) * t0[1]];
  straight(startRear, arcStart, start.yawRad);
  const arcLengthM = radiusM * Math.abs(turnRad);
  const count = Math.ceil(arcLengthM / spacingM);
  const rear = [...arcStart] as [number, number, number];
  let yaw = start.yawRad;
  for (let index = 0; index < count; index += 1) {
    const oldYaw = yaw;
    yaw = index === count - 1 ? endYaw : yaw + curvature * spacingM;
    rear[0] += sense * (Math.cos(oldYaw) - Math.cos(yaw)) / curvature;
    rear[2] += sense * (Math.sin(yaw) - Math.sin(oldYaw)) / curvature;
    path.push({ rearM: [rear[0], height, rear[2]], yawRad: yaw });
  }
  straight([rear[0], height, rear[2]], end.rearM, end.yawRad);
  return path;
}
