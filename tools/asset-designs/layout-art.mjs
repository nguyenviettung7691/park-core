// SPDX-License-Identifier: CC-BY-NC-4.0
import { toBoxWorld } from '../../src/world/oriented-box.ts';
import { boxGeometry, mergeGeometry, transformGeometry } from '../asset-geometry.mjs';

// Shared drawing helpers for the layout maps (issue #52: alley, two-way, park). A map design draws
// every `LayoutSolid` as its exact box, grouped into one merged mesh per art class, and may add
// face decoration that stays inside the box + DECOR_MAX_M (the runtime collides the bare box).

/** How far decoration may stand proud of a solid's face. */
export const DECOR_MAX_M = 0.045;
/** The generator writes 16-bit indices. */
const MAX_VERTICES = 65_535;

/** `tree-trunk` -> `TreeTrunkSolids`: the mesh holding every solid of one art class. */
export const solidsMeshName = (art) =>
  `${art.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join('')}Solids`;

/**
 * World point of a solid-local (lx, y, lz), rotating about Y by the solid's yaw like the colliders.
 * Flat solids take `y` as an absolute world height. A pitched solid (`pitchRad`) takes `y` as the
 * offset from the centre and applies pitch about local X, then yaw, exactly like `toBoxWorld`.
 */
export function toWorld(solid, [lx, y, lz]) {
  if (solid.pitchRad) {
    const [x, wy, z] = toBoxWorld(solid, [lx, y, lz]);
    return [x, wy, z];
  }
  const cos = Math.cos(solid.yawRad), sin = Math.sin(solid.yawRad);
  return [solid.centerM[0] + lx * cos + lz * sin, y, solid.centerM[2] - lx * sin + lz * cos];
}

/** True when ground point (x, z) is inside the solid's footprint. */
export function containsPoint(solid, x, z) {
  const cos = Math.cos(solid.yawRad), sin = Math.sin(solid.yawRad);
  const [dx, dz] = [x - solid.centerM[0], z - solid.centerM[2]];
  const [lx, lz] = [dx * cos - dz * sin, dx * sin + dz * cos];
  return Math.abs(lx) <= solid.halfExtentsM[0] + 1e-9 && Math.abs(lz) <= solid.halfExtentsM[2] + 1e-9;
}

/** A box in solid-local coordinates (centre, size), placed in the world. */
export function localBox(solid, center, size, color) {
  const rotation = solid.pitchRad ? [solid.pitchRad, solid.yawRad, 0] : [0, solid.yawRad, 0];
  return transformGeometry(boxGeometry(size, color), toWorld(solid, center), rotation);
}

/**
 * The four side faces of a solid. `axis` 0 is local x, 2 local z; `sign` the outward side; `u`
 * runs along the face over [-half, half] of the other horizontal axis.
 */
export function sideFaces(solid) {
  const [hx, , hz] = solid.halfExtentsM;
  return [[0, 1, hz], [0, -1, hz], [2, 1, hx], [2, -1, hx]].map(([axis, sign, halfU]) =>
    ({ axis, sign, halfU, depthHalf: axis === 0 ? hx : hz }));
}

/** Solid-local centre of a point on a face at (u, y), `w` metres outward (negative: inward). */
export function facePoint(solid, face, u, y, w) {
  const out = face.sign * (face.depthHalf + w);
  return face.axis === 0 ? [out, y, u] : [u, y, out];
}

/** A box on a face: centre (u, y, w) and size (along, height, outward thickness), solid-local. */
export function faceBox(solid, face, [u, y, w], [du, dy, dw], color) {
  const size = face.axis === 0 ? [dw, dy, du] : [du, dy, dw];
  return localBox(solid, facePoint(solid, face, u, y, w), size, color);
}

/**
 * Stretches [u0, u1] of a face whose outside is open ground: probe points `probeM` outside the
 * face every `stepM` that fall on the map and inside no solid.
 */
export function openStretches(solid, face, solids, [dimX, , dimZ], stepM = 0.25, probeM = 0.3) {
  const stretches = [];
  let start = null;
  const count = Math.max(1, Math.round(2 * face.halfU / stepM));
  for (let i = 0; i <= count; i++) {
    const u = -face.halfU + (2 * face.halfU) * i / count;
    const [x, , z] = toWorld(solid, facePoint(solid, face, u, 0, probeM));
    const open = Math.abs(x) < dimX / 2 - 0.05 && Math.abs(z) < dimZ / 2 - 0.05
      && !solids.some((other) => containsPoint(other, x, z));
    if (open && start === null) start = u;
    if (!open && start !== null) {
      stretches.push([start, -face.halfU + (2 * face.halfU) * (i - 1) / count]);
      start = null;
    }
  }
  if (start !== null) stretches.push([start, face.halfU]);
  return stretches.filter(([u0, u1]) => u1 - u0 > 0.5);
}

/**
 * A solid's mass as boxes: the exact box, or with a recess (a loggia) cut `depth` into one face
 * over u0..u1, y0..y1. The box's outline and every corner stay exact.
 */
export function massParts(solid, color, recess = null) {
  const [hx, hy, hz] = solid.halfExtentsM;
  const full = (y0, y1) => localBox(solid, [0, (y0 + y1) / 2, 0], [2 * hx, y1 - y0, 2 * hz], color);
  if (!recess) return [full(0, 2 * hy)];
  const { face, u0, u1, y0, y1, depth } = recess;
  const parts = [full(0, y0), full(y1, 2 * hy)];
  const along = (from, to) => {
    if (to - from < 1e-6) return;
    // A pier from the face plane inward by `depth`, spanning u = from..to.
    const center = facePoint(solid, face, (from + to) / 2, (y0 + y1) / 2, -depth / 2);
    const size = face.axis === 0 ? [depth, y1 - y0, to - from] : [to - from, y1 - y0, depth];
    parts.push(localBox(solid, center, size, color));
  };
  along(-face.halfU, u0);
  along(u1, face.halfU);
  // Everything behind the recess, full width.
  const backDepth = 2 * face.depthHalf - depth;
  const backCenter = facePoint(solid, face, 0, (y0 + y1) / 2, -depth - backDepth / 2);
  const backSize = face.axis === 0
    ? [backDepth, y1 - y0, 2 * face.halfU] : [2 * face.halfU, y1 - y0, backDepth];
  parts.push(localBox(solid, backCenter, backSize, color));
  return parts;
}

/** Merges parts into one mesh geometry, refusing more vertices than 16-bit indices address. */
export function mergeChecked(name, parts) {
  const geometry = mergeGeometry(parts);
  if (geometry.positions.length / 3 > MAX_VERTICES) {
    throw new RangeError(`${name}: ${geometry.positions.length / 3} vertices exceed 16-bit indices`);
  }
  return geometry;
}

/** Painted outline of an `OrientedRegion` on the ground, `lineM` wide. */
export function regionOutline(region, color, lineM = 0.08) {
  const { centerM, halfWidthM: hw, halfLengthM: hl, headingRad } = region;
  const solid = { centerM, yawRad: headingRad };
  const y = 0.006;
  return [
    localBox(solid, [-hw, y, 0], [lineM, 0.006, 2 * hl + lineM], color),
    localBox(solid, [hw, y, 0], [lineM, 0.006, 2 * hl + lineM], color),
    localBox(solid, [0, y, -hl], [2 * hw, 0.006, lineM], color),
    localBox(solid, [0, y, hl], [2 * hw, 0.006, lineM], color),
  ];
}

/** Small deterministic hash of a string, for picking colours and facade variants. */
export function hashOf(text) {
  let hash = 7;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_003;
  return hash;
}
