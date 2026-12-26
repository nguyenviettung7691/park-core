// SPDX-License-Identifier: CC-BY-NC-4.0
import { toBoxWorld } from '../../src/world/oriented-box.ts';
import { boxGeometry, facesGeometry, mergeGeometry, transformGeometry } from '../asset-geometry.mjs';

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

/** Sides of a `boxGeometry`, in the order it writes them. */
const BOX_SIDES = [[2, 1], [2, -1], [0, 1], [0, -1], [1, 1], [1, -1]];

/**
 * `faceBox` without the sides nobody sees: a thin panel keeps only its outward side, a thicker one
 * all but the side against the wall.
 */
export function panelBox(solid, face, center, size, color) {
  const box = faceBox(solid, face, center, size, color);
  const keep = BOX_SIDES.map(([axis, sign]) => (size[2] <= 0.03
    ? axis === face.axis && sign === face.sign : axis !== face.axis || sign === face.sign));
  const pick = (values, perSide) => values.filter((_, i) => keep[Math.floor(i / perSide)]);
  const kept = keep.filter(Boolean).length;
  return { positions: pick(box.positions, 12), normals: pick(box.normals, 12), colors: pick(box.colors, 12),
    indices: box.indices.slice(0, kept * 6) };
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

/**
 * A faceted foliage blob centred at (x, y, z) relative to `origin`: rings at -0.55, 0 and +0.6 of
 * the vertical radius, closed by a point below and above. Odd ring points are pulled in a little,
 * so the outline stays within the radii.
 */
export function blob([ox, , oz], [x, y, z], [rx, ry, rz], color, segments = 7) {
  const pull = [0.86, 0.94, 0.8, 0.9];
  const ring = (dy, scale, offset) => Array.from({ length: segments }, (_, i) => {
    const angle = Math.PI * 2 * (i + offset) / segments;
    const s = scale * (i % 2 === 0 ? 1 : pull[i % pull.length]);
    return [ox + x + Math.cos(angle) * rx * s, y + dy * ry, oz + z + Math.sin(angle) * rz * s];
  });
  const rings = [ring(-0.55, 0.72, 0), ring(0, 1, 0.5), ring(0.6, 0.66, 0)];
  const bottom = [ox + x, y - ry, oz + z], top = [ox + x, y + ry, oz + z];
  const faces = [];
  for (let r = 0; r + 1 < rings.length; r++) {
    const [low, high] = [rings[r], rings[r + 1]];
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      faces.push({ color, points: [low[i], high[i], high[j]] });
      faces.push({ color, points: [low[i], high[j], low[j]] });
    }
  }
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    faces.push({ color, points: [rings[0][j], bottom, rings[0][i]] });
    faces.push({ color, points: [rings[2][i], top, rings[2][j]] });
  }
  return facesGeometry(faces);
}

/**
 * Faces of a painted lane arrow 4 m long, centred on ground point (x, z). Yaw 0 points along -Z and
 * turns left as it grows, like a car's. `turn` is 'ahead', 'ahead-right', 'right', 'left' or 'left-right';
 * `heightAt(x, z)` is the height of the paint.
 */
export function laneArrow({ x, z, yawRad, turn }, heightAt, color) {
  const [cos, sin] = [Math.cos(yawRad), Math.sin(yawRad)];
  // (r, f): metres right of and ahead of the middle, as the driver sees it.
  const at = ([r, f]) => {
    const [px, pz] = [x + r * cos - f * sin, z - r * sin - f * cos];
    return [px, heightAt(px, pz), pz];
  };
  const shape = (...points) => ({ color, points: points.map(at) });
  if (turn === 'left') {
    const mirrored = (...points) => shape(...points.map(([r, f]) => [-r, f]).reverse());
    return [
      mirrored([-0.34, -2], [-0.16, -2], [-0.16, 1.3], [-0.34, 1.3]),
      mirrored([-0.16, 0.85], [0.2, 0.85], [0.2, 1.3], [-0.16, 1.3]),
      mirrored([0.2, 0.3], [0.8, 1.075], [0.2, 1.85]),
    ];
  }
  if (turn === 'left-right') {
    return [
      shape([-0.09, -2], [0.09, -2], [0.09, 1.3], [-0.09, 1.3]),
      shape([0.09, 0.95], [0.5, 0.95], [0.5, 1.3], [0.09, 1.3]), shape([0.5, 0.45], [1.05, 1.125], [0.5, 1.8]),
      shape([-0.5, 0.95], [-0.09, 0.95], [-0.09, 1.3], [-0.5, 1.3]), shape([-0.5, 1.8], [-1.05, 1.125], [-0.5, 0.45]),
    ];
  }
  if (turn === 'right') {
    return [
      shape([-0.34, -2], [-0.16, -2], [-0.16, 1.3], [-0.34, 1.3]),
      shape([-0.16, 0.85], [0.2, 0.85], [0.2, 1.3], [-0.16, 1.3]),
      shape([0.2, 0.3], [0.8, 1.075], [0.2, 1.85]),
    ];
  }
  const parts = [
    shape([-0.09, -2], [0.09, -2], [0.09, 0.6], [-0.09, 0.6]),
    shape([-0.42, 0.6], [0.42, 0.6], [0, 2]),
  ];
  if (turn === 'ahead-right') {
    parts.push(shape([0.09, -1.1], [0.55, -0.5], [0.55, -0.2], [0.09, -0.75]),
      shape([0.55, -0.95], [1, -0.35], [0.55, 0.25]));
  }
  return parts;
}

/** Small deterministic hash of a string, for picking colours and facade variants. */
export function hashOf(text) {
  let hash = 7;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 1_000_003;
  return hash;
}

// Decks, ramps, pillars and parapets (issue #53, the multi-storey car park). Each draws its solid's
// exact box (pitched ramps and ramp parapets included) plus decoration within DECOR_MAX_M of it.
// Positions here are solid-local offsets from the box centre (lx, ly, lz), flat or pitched alike.

/** A box at solid-local offset `offset` from the centre, `size` in the solid's own axes. */
function boxAt(solid, [lx, ly, lz], size, color) {
  return localBox(solid, [lx, solid.pitchRad ? ly : solid.centerM[1] + ly, lz], size, color);
}

/** The solid's exact box. */
export const exactBox = (solid, color) =>
  boxAt(solid, [0, 0, 0], solid.halfExtentsM.map((half) => 2 * half), color);

/** A deck slab (`slab` art): the exact box. */
export function slabParts(solid, color) {
  return [exactBox(solid, color)];
}

/**
 * A ramp (`ramp` art): the exact box with grip grooves across its top every `stepM` along the
 * slope and painted edge lines `edgeInsetM` in from its long sides.
 */
export function rampParts(solid, { color, groove, edge }, stepM = 1.2, edgeInsetM = 0.35) {
  const [hx, hy, hz] = solid.halfExtentsM;
  const parts = [exactBox(solid, color)];
  for (let lz = -hz + stepM / 2; lz < hz - stepM / 4; lz += stepM) {
    parts.push(boxAt(solid, [0, hy + 0.004, lz], [2 * hx - 2 * edgeInsetM - 0.3, 0.008, 0.14], groove));
  }
  for (const side of [-1, 1]) {
    parts.push(boxAt(solid, [side * (hx - edgeInsetM), hy + 0.004, 0], [0.12, 0.008, 2 * hz], edge));
  }
  return parts;
}

/**
 * A pillar (`pillar` art): the exact box with alternating hazard bands wrapped round its foot on
 * every deck in `floorsY` it stands on (absolute heights).
 */
export function pillarParts(solid, { color, bandA, bandB }, floorsY, bandM = 0.25, bands = 4) {
  const [hx, hy, hz] = solid.halfExtentsM;
  const bottom = solid.centerM[1] - hy, top = solid.centerM[1] + hy;
  const parts = [exactBox(solid, color)];
  for (const floorY of floorsY) {
    if (floorY < bottom - 1e-9 || floorY + bands * bandM > top) continue;
    for (let i = 0; i < bands; i++) {
      const y = floorY + (i + 0.5) * bandM - solid.centerM[1];
      parts.push(boxAt(solid, [0, y, 0], [2 * hx + 0.02, bandM, 2 * hz + 0.02], i % 2 === 0 ? bandA : bandB));
    }
  }
  return parts;
}

/** A parapet (`parapet` art): the exact box under a coping that overhangs it by 2 cm a side. */
export function parapetParts(solid, { color, coping }) {
  const [hx, hy, hz] = solid.halfExtentsM;
  return [
    exactBox(solid, color),
    boxAt(solid, [0, hy - 0.03, 0], [2 * hx + 0.04, 0.08, 2 * hz + 0.04], coping),
  ];
}
