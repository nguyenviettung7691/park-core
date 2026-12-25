import type { FloorProfile } from '../contracts';

/** Floor height at (x, z): patch bounds are inclusive and the first patch containing the point wins. */
export function floorHeightAt(profile: FloorProfile, x: number, z: number): number {
  for (const { x: [x0, x1], z: [z0, z1], y: [y0, y1] } of profile) {
    if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return y0 + (y1 - y0) * ((z - z0) / (z1 - z0));
  }
  return 0;
}

/**
 * Centre height and pitch of a body whose axles stand halfBaseM ahead of and behind (x, z).
 * Yaw 0 faces -Z; positive pitch raises the front.
 */
export function floorPoseAt(profile: FloorProfile, x: number, z: number, yawRad: number,
  halfBaseM: number): { readonly y: number; readonly pitchRad: number } {
  const dx = -Math.sin(yawRad) * halfBaseM, dz = -Math.cos(yawRad) * halfBaseM;
  const front = floorHeightAt(profile, x + dx, z + dz);
  const rear = floorHeightAt(profile, x - dx, z - dz);
  return { y: (front + rear) / 2, pitchRad: Math.atan((front - rear) / (2 * halfBaseM)) };
}
