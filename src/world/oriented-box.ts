import type { Vec3Data } from '../contracts';
import type { ColliderBox } from '../runtime-types';

// Shared oriented-box maths for colliders, cameras and sensors. No three / cannon-es imports: the
// asset tools import this module by explicit `.ts` path.
//
// Convention: q = yaw(yawRad) * pitch(pitchRad). The box is pitched about its local X first, then
// yawed about world Y. Positive pitch raises the box's local -Z end; yaw 0 faces -Z.

export interface OrientedBox {
  readonly centerM: Vec3Data;
  readonly halfExtentsM: Vec3Data;
  readonly yawRad: number;
  readonly pitchRad?: number;
}

const DIRECTION_EPSILON = 1e-9;
const GROUND_STEP_TOLERANCE_M = 0.05;

/** Quaternion (x, y, z, w) of yaw about world Y composed after pitch about local X. */
export function boxQuaternion(
  yawRad: number, pitchRad = 0,
): readonly [x: number, y: number, z: number, w: number] {
  const a = Math.sin(yawRad / 2), b = Math.cos(yawRad / 2);
  const c = Math.sin(pitchRad / 2), d = Math.cos(pitchRad / 2);
  return [b * c, a * d, 0 - a * c, b * d];
}

function rotateToWorld(box: OrientedBox, [x, y, z]: Vec3Data): Vec3Data {
  const pitch = box.pitchRad ?? 0;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const py = y * cp - z * sp, pz = y * sp + z * cp;
  const cy = Math.cos(box.yawRad), sy = Math.sin(box.yawRad);
  return [x * cy + pz * sy, py, -x * sy + pz * cy];
}

function rotateToLocal(box: OrientedBox, [x, y, z]: Vec3Data): Vec3Data {
  const cy = Math.cos(box.yawRad), sy = Math.sin(box.yawRad);
  const ux = x * cy - z * sy, uz = x * sy + z * cy;
  const pitch = box.pitchRad ?? 0;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  return [ux, y * cp + uz * sp, -y * sp + uz * cp];
}

export function toBoxLocal(box: OrientedBox, point: Vec3Data): Vec3Data {
  return rotateToLocal(box, [
    point[0] - box.centerM[0], point[1] - box.centerM[1], point[2] - box.centerM[2],
  ]);
}

export function toBoxWorld(box: OrientedBox, local: Vec3Data): Vec3Data {
  const [x, y, z] = rotateToWorld(box, local);
  return [box.centerM[0] + x, box.centerM[1] + y, box.centerM[2] + z];
}

/**
 * Distance along `direction` (any non-zero vector, normalised here) from `from` to the box's near
 * surface, or null when there is no hit within `maxM`. A ray starting inside reads 0.
 */
export function rayOrientedBoxDistance(
  from: Vec3Data, direction: Vec3Data, maxM: number, box: OrientedBox,
): number | null {
  const length = Math.hypot(direction[0], direction[1], direction[2]);
  if (length === 0) return null;
  const origin = toBoxLocal(box, from);
  const dir = rotateToLocal(box, [direction[0] / length, direction[1] / length, direction[2] / length]);
  let near = 0, far = maxM;
  for (let axis = 0; axis < 3; axis += 1) {
    const half = box.halfExtentsM[axis];
    if (Math.abs(dir[axis]) < DIRECTION_EPSILON) {
      if (Math.abs(origin[axis]) > half) return null;
      continue;
    }
    const t1 = (-half - origin[axis]) / dir[axis];
    const t2 = (half - origin[axis]) / dir[axis];
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
    if (near > far) return null;
  }
  return near;
}

/** Lowest and highest world y of a box (all eight corners when pitched). */
export function verticalExtent(box: OrientedBox): readonly [low: number, high: number] {
  const [hx, hy, hz] = box.halfExtentsM;
  let low = Infinity, high = -Infinity;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const y = toBoxWorld(box, [sx * hx, sy * hy, sz * hz])[1];
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return [low, high];
}

/** World height of the box's local +Y (sign 1) or -Y (sign -1) face at plan point (x, z). */
function faceY(box: OrientedBox, sign: 1 | -1, x: number, z: number): number | null {
  const [hx, hy, hz] = box.halfExtentsM;
  const cy = Math.cos(box.yawRad), sy = Math.sin(box.yawRad);
  const dx = x - box.centerM[0], dz = z - box.centerM[2];
  const u = dx * cy - dz * sy, v = dx * sy + dz * cy;
  const pitch = box.pitchRad ?? 0;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const ly = sign * hy;
  const lz = (v - ly * sp) / cp;
  if (Math.abs(u) > hx || Math.abs(lz) > hz) return null;
  return box.centerM[1] + ly * cp - lz * sp;
}

export function topSurfaceY(box: OrientedBox, x: number, z: number): number | null {
  return faceY(box, 1, x, z);
}

export function bottomSurfaceY(box: OrientedBox, x: number, z: number): number | null {
  return faceY(box, -1, x, z);
}

/** Highest ground-box top surface at (x, z) that is at most y + 0.05, else null. */
export function groundBelow(
  boxes: readonly ColliderBox[], x: number, y: number, z: number,
): number | null {
  let best: number | null = null;
  for (const box of boxes) {
    if (box.kind !== 'ground') continue;
    const top = topSurfaceY(box, x, z);
    if (top !== null && top <= y + GROUND_STEP_TOLERANCE_M && (best === null || top > best)) best = top;
  }
  return best;
}

/** Lowest ground-box underside at (x, z) above y, else null. */
export function ceilingAbove(
  boxes: readonly ColliderBox[], x: number, y: number, z: number,
): number | null {
  let best: number | null = null;
  for (const box of boxes) {
    if (box.kind !== 'ground') continue;
    const bottom = bottomSurfaceY(box, x, z);
    if (bottom !== null && bottom > y && (best === null || bottom < best)) best = bottom;
  }
  return best;
}

/** A body whose centre is at height `bodyY` shares the floor whose top is `floorY`. */
export function sameFloor(bodyY: number, floorY: number): boolean {
  return bodyY >= floorY - 0.5 && bodyY <= floorY + 1.5;
}
