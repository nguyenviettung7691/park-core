/*
 * A wide lens bends straight lines towards the edges of its picture. The graphics card draws straight
 * lines only, so the scene is drawn flat first and bent afterwards (`lens-picture.ts`). The sums are
 * here, so that lines and labels drawn over the picture land where the bent scene shows them.
 */

export interface Lens {
  /** Angle from the left edge of the picture to the right one, through its middle. */
  readonly widthDeg: number;
  /** 1 keeps straight lines straight; towards 0 they bend more. */
  readonly straightness: number;
  /** Width of the picture over its height. */
  readonly aspect: number;
}

/** Half the width and height of a flat or a bent picture, one unit in front of the camera. */
export type HalfSize = readonly [x: number, y: number];

const RAD = Math.PI / 180;

/** How far from the middle a ray shows that leaves the lens `angleRad` off its axis. */
export const bentRadius = (straightness: number, angleRad: number): number =>
  Math.tan(straightness * angleRad) / straightness;

/** The angle off the axis of the ray that shows `radius` from the middle. */
export const bentAngle = (straightness: number, radius: number): number =>
  Math.atan(straightness * radius) / straightness;

export function bentHalfSize({ widthDeg, straightness, aspect }: Lens): HalfSize {
  const x = bentRadius(straightness, widthDeg / 2 * RAD);
  return [x, x / aspect];
}

/** The flat picture that holds everything the bent one shows: its corners see furthest out. */
export function flatHalfSize(lens: Lens): HalfSize {
  const [x, y] = bentHalfSize(lens);
  const radius = Math.hypot(x, y);
  const angleRad = bentAngle(lens.straightness, radius);
  if (angleRad >= 80 * RAD) throw new RangeError('The corners of this lens see too far out to draw flat');
  const flat = Math.tan(angleRad) / radius;
  return [x * flat, y * flat];
}

/**
 * Where a point in the camera's own space (x right, y up, the lens looks along -z) shows, from 0 to 1
 * from the picture's top left. Outside that range it is not in the picture; null is behind the lens.
 */
export function bentSpot(lens: Lens, [x, y, z]: readonly [number, number, number]): HalfSize | null {
  const across = Math.hypot(x, y);
  const angleRad = Math.atan2(across, -z);
  if (lens.straightness * angleRad >= 89 * RAD) return null;
  const [halfX, halfY] = bentHalfSize(lens);
  const scale = across === 0 ? 0 : bentRadius(lens.straightness, angleRad) / across;
  return [0.5 + x * scale / halfX / 2, 0.5 - y * scale / halfY / 2];
}
