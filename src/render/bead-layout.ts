import { Matrix4, Mesh, Vector3, type Object3D } from 'three';
import type { Vec3Data } from '../contracts';
import type { WindshieldSpec } from '../vehicle/asset-contract';
import type { Drop } from './windshield-drops';

/** One raindrop on a car, in its `Exterior` frame. */
export interface Bead {
  readonly position: Vec3Data;
  /** Unit normal out of the surface. */
  readonly normal: Vec3Data;
  readonly radiusM: number;
  /** On a window, through which its underside shows. */
  readonly onGlass: boolean;
}

/** No drop is larger than this from side to side. */
export const LARGEST_BEAD_M = 0.012;

const GLASS_MESH = 'StaticWindowFaces';
const PAINTED = ['Body', 'Hood'];
const SURFACES = [...PAINTED, 'Cabin', 'Windshield', 'RearWindow', GLASS_MESH];
/** Wheel wells are the only surfaces this dark in every channel (besides trim). */
const DARK = 0.15;
/** Steeper overhangs than this stay dry. */
const MIN_NORMAL_Y = -0.3;
const WINDSHIELD_TOLERANCE_M = 0.01;
/** The car's lengthwise centre line: outward is away from it (faces are double-sided). */
const CENTRE_Y_M = 0.6;
const CENTRE_HALF_LENGTH_M = 1.2;

/** Repeatable random numbers in [0, 1) (mulberry32). */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Face {
  readonly a: Vector3; readonly b: Vector3; readonly c: Vector3; readonly normal: Vector3; readonly area: number;
  readonly onGlass: boolean;
}

function onWindshieldPlane(points: readonly Vector3[], glass: WindshieldSpec): boolean {
  const s = Math.sin(glass.slopeRad), c = Math.cos(glass.slopeRad);
  return points.every(({ y, z }) =>
    Math.abs((y - glass.footM[1]) * c - (z - glass.footM[2]) * s) < WINDSHIELD_TOLERANCE_M);
}

/** The outward faces rain can land on, in the ground-relative `Body` frame. */
function wettableFaces(body: Object3D, glass: WindshieldSpec): Face[] {
  const toBody = body.matrixWorld.clone().invert();
  const faces: Face[] = [];
  const matrix = new Matrix4();
  body.traverse((node) => {
    if (!(node instanceof Mesh) || !SURFACES.includes(node.name)) return;
    const position = node.geometry.getAttribute('position');
    const color = node.name === GLASS_MESH ? null : node.geometry.getAttribute('color');
    const index = node.geometry.getIndex();
    matrix.multiplyMatrices(toBody, node.matrixWorld);
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const corners = [0, 1, 2].map((k) => index ? index.getX(i + k) : i + k);
      if (color && corners.every((k) => Math.max(color.getX(k), color.getY(k), color.getZ(k)) < DARK)) continue;
      const [a, b, c] = corners.map((k) =>
        new Vector3().fromBufferAttribute(position, k).applyMatrix4(matrix)) as [Vector3, Vector3, Vector3];
      if (node.name === GLASS_MESH && onWindshieldPlane([a, b, c], glass)) continue;
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      const area = normal.length() / 2;
      if (area < 1e-9) continue;
      normal.normalize();
      const outward = a.clone().add(b).add(c).divideScalar(3);
      outward.z -= Math.max(-CENTRE_HALF_LENGTH_M, Math.min(CENTRE_HALF_LENGTH_M, outward.z));
      outward.y -= CENTRE_Y_M;
      if (normal.dot(outward) < 0) normal.negate();
      if (normal.y < MIN_NORMAL_Y) continue;
      faces.push({ a, b, c, normal, area, onGlass: !PAINTED.includes(node.name) });
    }
  });
  return faces;
}

/**
 * Bead spots spread evenly by area over the paint and the side and rear glass. The windshield has
 * its own simulated drops. Repeatable for a seed; any leading part of the list also covers the
 * whole car. Empty for a model without a `Body`.
 */
export function sampleBeads(vehicle: Object3D, glass: WindshieldSpec, count: number, seed: number): readonly Bead[] {
  const exterior = vehicle.name === 'Exterior' ? vehicle : vehicle.getObjectByName('Exterior');
  const body = exterior?.getObjectByName('Body');
  if (!exterior || !body) return [];
  exterior.updateWorldMatrix(true, true);
  const faces = wettableFaces(body, glass);
  if (faces.length === 0) return [];
  const toExterior = exterior.matrixWorld.clone().invert().multiply(body.matrixWorld);
  let total = 0;
  const cumulative = faces.map(({ area }) => (total += area));
  const random = seededRandom(seed);
  return Array.from({ length: count }, () => {
    const pick = random() * total;
    // The first face whose sum is above it, by halving.
    let low = 0, high = faces.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (cumulative[middle]! > pick) high = middle;
      else low = middle + 1;
    }
    const { a, b, c, normal, onGlass } = faces[low]!;
    let u = random(), v = random();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const position = a.clone().multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v)
      .applyMatrix4(toExterior);
    const out = normal.clone().transformDirection(toExterior);
    return { position: position.toArray(), normal: out.toArray(), radiusM: 0.002 + random() * 0.004, onGlass };
  });
}

/** A windshield drop in the `Exterior` frame, whose origin is `comHeightM` above the ground. */
export function windshieldBead(drop: Drop, glass: WindshieldSpec, comHeightM: number): Bead {
  const s = Math.sin(glass.slopeRad), c = Math.cos(glass.slopeRad);
  return {
    position: [glass.footM[0] + drop.xM, glass.footM[1] - comHeightM + drop.yM * s, glass.footM[2] + drop.yM * c],
    normal: [0, c, -s],
    radiusM: drop.radiusM,
    onGlass: true,
  };
}
