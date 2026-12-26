import type { FloorProfile } from '../contracts';

/** Floor height at (x, z): patch bounds are inclusive and the first patch containing the point wins. */
export function floorHeightAt(profile: FloorProfile, x: number, z: number): number {
  // By index: every actor asks this several times a step.
  for (let i = 0; i < profile.length; i += 1) {
    const { x: spanX, z: spanZ, y: heights } = profile[i];
    if (x >= spanX[0] && x <= spanX[1] && z >= spanZ[0] && z <= spanZ[1]) {
      return heights[0] + (heights[1] - heights[0]) * ((z - spanZ[0]) / (spanZ[1] - spanZ[0]));
    }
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
