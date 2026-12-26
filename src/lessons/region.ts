import type { OrientedRegion } from '../contracts';

const REGION_EPSILON_M = 1e-8;

/** The point in the region's own axes: x to its right, z to its back. */
export function toRegion(
  pointM: readonly number[], region: OrientedRegion,
): readonly [x: number, z: number] {
  const dx = pointM[0] - region.centerM[0];
  const dz = pointM[2] - region.centerM[2];
  const cos = Math.cos(region.headingRad);
  const sin = Math.sin(region.headingRad);
  return [cos * dx - sin * dz, sin * dx + cos * dz];
}

export function containsPoint(pointM: readonly number[], region: OrientedRegion): boolean {
  const [x, z] = toRegion(pointM, region);
  return Math.abs(x) <= region.halfWidthM + REGION_EPSILON_M
    && Math.abs(z) <= region.halfLengthM + REGION_EPSILON_M;
}
