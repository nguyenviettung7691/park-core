// SPDX-License-Identifier: CC-BY-NC-4.0
import { parkSize, parkTemplePath } from '../../src/world/maps/park.ts';
import { hashOf, openStretches, sideFaces } from './layout-art.mjs';
import { palette } from './palette.mjs';
import { leafTuft } from './street-details.mjs';
import { wallFrame } from './house-fronts.mjs';
import { block, boxFaces, ground, rangesOf, rect } from './wall-art.mjs';

// What grows in the park (issue #117): shade and flowering trees, palms, a willow and a banyan,
// bamboo, the belt of trees that closes the view, hedges, clipped shrubs, flower beds and lotus.
// Everything returns `{ points, color }` faces for `facesGeometry`. Below HEADROOM_M nothing leaves
// its solid; crowns start above it. Shapes and shades vary with a random series seeded by each
// solid's id, so that no two plants are alike and every build is the same.

/** Nothing that leaves its solid hangs lower than this. */
const HEADROOM_M = 2.25;

/** A repeatable series of numbers in [0, 1). */
export function randomOf(text) {
  let seed = (hashOf(text) * 2654435761) >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const between = (random, low, high) => low + (high - low) * random();
const dim = (color, by) => color.map((c) => Math.min(1, c * by));
const mix = (a, b, t) => a.map((c, i) => c + (b[i] - c) * t);

// --- Crowns ------------------------------------------------------------------------------------

/**
 * A lump of foliage about (x, y, z): three uneven rings between a foot and a top, each facet in its own
 * shade, dark below and bright above. An `open` one has no underside: it sits on another.
 */
function lump([x, y, z], [rx, ry, rz], color, random, segments = 7, open = false) {
  const turn = random() * Math.PI;
  const ring = (dy, scale, offset) => Array.from({ length: segments }, (_, i) => {
    const angle = turn + Math.PI * 2 * (i + offset) / segments, s = scale * between(random, 0.8, 1);
    return [x + Math.cos(angle) * rx * s, y + (dy + between(random, -0.09, 0.09)) * ry, z + Math.sin(angle) * rz * s];
  });
  const [low, middle, high] = [ring(-0.58, 0.74, 0), ring(0.02, 1, 0.5), ring(0.62, 0.7, 0)];
  const foot = [x, y - ry, z], top = [x + rx * between(random, -0.2, 0.2), y + ry, z + rz * between(random, -0.2, 0.2)];
  const shade = (by) => dim(color, by * between(random, 0.9, 1.1));
  const faces = [];
  for (let i = 0; i < segments; i++) {
    const j = (i + 1) % segments;
    if (!open) faces.push({ color: shade(0.62), points: [low[j], foot, low[i]] });
    faces.push({ color: shade(0.78), points: [low[i], middle[i], low[j]] },
      { color: shade(0.84), points: [low[j], middle[i], middle[j]] },
      { color: shade(1), points: [middle[i], high[j], middle[j]] }, { color: shade(1.06),
        points: [middle[i], high[i], high[j]] },
      { color: shade(1.2), points: [high[i], top, high[j]] });
  }
  return faces;
}

/** Sprays of leaves standing out of a crown, which break up its outline. */
function sprays(center, [rx, ry, rz], color, random, count) {
  return Array.from({ length: count }, () => {
    const angle = random() * Math.PI * 2, up = between(random, -0.25, 0.85), out = Math.sqrt(1 - up * up);
    const at = (r, side, lift) => [center[0] + Math.cos(angle + side) * rx * out * r, center[1] + up * ry * r + lift,
      center[2] + Math.sin(angle + side) * rz * out * r];
    return { color: dim(color, between(random, 0.85, 1.25)), points: [at(0.6, 0, 0), at(1, 0.16, 0.05), at(1.17, 0, -0.08),
      at(1, -0.16, -0.02)] };
  });
}

/** A crown with whatever hung lower than it may pulled up. */
const lifted = (faces) => faces.map(({ color, points }) =>
  ({ color, points: points.map(([x, y, z]) => [x, Math.max(HEADROOM_M, y), z]) }));

// --- Trunks ------------------------------------------------------------------------------------

/** A round tapering stem through `points`, `radii` thick at each. */
function stem(points, radii, color, sides = 6) {
  const rings = points.map(([x, y, z], k) => Array.from({ length: sides }, (_, i) =>
    [x + Math.cos(i * 2 * Math.PI / sides) * radii[k], y, z + Math.sin(i * 2 * Math.PI / sides) * radii[k]]));
  return rings.slice(1).flatMap((ring, k) => ring.map((point, i) => {
    const j = (i + 1) % sides;
    return { color: dim(color, 0.86 + 0.2 * ((i * 2 + k) % 3) / 2), points: [rings[k][i], point, ring[j], rings[k][j]] };
  }));
}

/**
 * The trunk of a tree that fills its solid: eight-sided, whitewashed up to `whiteM` as city trees are,
 * and spreading to all four corners at the top, where the boughs part.
 */
function trunk(solid, color, whiteM = 0.95) {
  const [cx, , cz] = solid.centerM, [h, hy] = solid.halfExtentsM, topM = 2 * hy;
  const ring = (y, half, cut) => [[1, cut], [cut, 1], [-cut, 1], [-1, cut], [-1, -cut], [-cut, -1], [cut, -1], [1, -cut]]
    .map(([a, b]) => [cx + a * half, y, cz + b * half]);
  const rings = [ring(0, h, 0.5), ring(whiteM, h * 0.78, 0.42), ring(topM - 0.75, h * 0.7, 0.42), ring(topM, h, 1)];
  const paint = [palette.whitewash, color, dim(color, 0.85)];
  return rings.slice(1).flatMap((to, k) => to.map((point, i) => {
    const j = (i + 1) % 8;
    return { color: dim(paint[k], i % 2 ? 1 : 0.88), points: [rings[k][i], point, to[j], rings[k][j]] };
  }));
}

/** Boughs from the top of a trunk into the crown. */
const boughs = ([x, , z], topM, ends, color) => ends.flatMap(([dx, y, dz]) =>
  stem([[x + dx * 0.06, topM - 0.15, z + dz * 0.06], [x + dx, y, z + dz]], [0.12, 0.05], color, 4));

// --- Kinds of tree -----------------------------------------------------------------------------

/** Each kind draws the crown over a trunk: ([x, , z] of the crown's middle, foot of the crown, size, random). */
const KINDS = {
  /** Mahogany (xà cừ): a high, dense, dark crown. */
  shade: ([x, z], y, size, random) => {
    const colors = [palette.leafDeep, palette.leafMid, palette.leafDeep, palette.leafMid];
    const turn = random() * 6;
    return [
      ...lump([x, y + 1.25, z], [1.75 * size, 1.25, 1.7 * size], palette.leafDeep, random, 8),
      ...[0, 1, 2, 3].flatMap((i) => {
        const angle = turn + i * 1.7, r = between(random, 0.75, 1.05) * size;
        return lump([x + Math.cos(angle) * r, y + 1.5 + i * 0.36, z + Math.sin(angle) * r],
          [between(random, 0.85, 1.1) * size, 0.8, between(random, 0.85, 1.1) * size], colors[i], random, 6);
      }),
      ...sprays([x, y + 1.7, z], [1.75 * size, 1.5, 1.75 * size], palette.leafFresh, random, 12),
    ];
  },
  /** Flame tree (phượng vĩ): a wide flat umbrella, red with blossom on top of its feathery green. */
  flame: ([x, z], y, size, random) => {
    const faces = lump([x, y + 0.72, z], [1.95 * size, 0.7, 1.9 * size], palette.leafMid, random, 9), turn = random() * 6;
    for (let i = 0; i < 6; i++) {
      const angle = turn + i * 1.05 + between(random, -0.2, 0.2), r = (i === 5 ? 0.1 : between(random, 1.05, 1.35)) * size;
      faces.push(...lump([x + Math.cos(angle) * r, y + 1.02 + (i === 5 ? 0.38 : between(random, 0, 0.16)),
        z + Math.sin(angle) * r],
        [between(random, 0.6, 0.78) * size, 0.32, between(random, 0.55, 0.75) * size],
          i % 2 ? palette.canopyFlame : palette.flagRed, random, 5, true));
    }
    return [...faces, ...sprays([x, y + 0.85, z], [1.9 * size, 0.8, 1.9 * size], palette.canopyFlame, random, 12)];
  },
  /** Crape myrtle (bằng lăng): rounded and upright, with spikes of purple blossom. */
  myrtle: ([x, z], y, size, random) => {
    const faces = [...lump([x, y + 0.95, z], [1.3 * size, 0.95, 1.25 * size], palette.leafMid, random, 7),
      ...lump([x + 0.2, y + 1.85, z - 0.1], [1 * size, 0.85, 0.95 * size], palette.leafFresh, random, 6)];
    for (let i = 0; i < 11; i++) {
      const angle = i * 2.4 + random(), up = between(random, 0.7, 2.4), r = (up > 1.9 ? 0.5 : 0.92) * size;
      const [px, pz] = [x + Math.cos(angle) * r, z + Math.sin(angle) * r], half = between(random, 0.17, 0.27);
      const tip = [px + Math.cos(angle) * 0.22, y + up + between(random, 0.45, 0.65), pz + Math.sin(angle) * 0.22];
      const foot = [[px - half, y + up, pz - half], [px + half, y + up, pz - half], [px + half, y + up, pz + half],
        [px - half, y + up, pz + half]];
      const paint = i % 3 ? palette.flowerPurple : palette.flowerPink;
      foot.forEach((point, k) => faces.push({ color: dim(paint, 0.85 + k * 0.1), points: [point, tip, foot[(k + 1) % 4]] }));
    }
    return faces;
  },
  /** Sea almond (bàng): flat tiers of big leaves one above another, some of them turned red. */
  tiers: ([x, z], y, size, random) => [[1.9, 0.35], [1.5, 1.35], [0.95, 2.2]].flatMap(([r, up], tier) => [
    ...lump([x + between(random, -0.12, 0.12), y + up, z + between(random, -0.12, 0.12)], [r * size, 0.34, r * 0.95 * size],
      tier % 2 ? palette.leafFresh : palette.leafMid, random, 9),
    ...sprays([x, y + up + 0.05, z], [r * size, 0.35, r * size], tier === 1 ? palette.leafRust : palette.leafFresh, random, 8),
  ]).concat(stem([[x, y, z], [x, y + 2.3, z]], [0.12, 0.05], palette.barkPale, 5)),
  /** Willow (liễu): a loose crown with long strands hanging from it, to over head height. */
  willow: ([x, z], y, size, random) => {
    const faces = [...lump([x, y + 1.6, z], [1.35 * size, 0.9, 1.3 * size], palette.leafWillow, random, 7),
      ...lump([x - 0.4, y + 2.35, z + 0.2], [0.85, 0.6, 0.85], palette.leafFresh, random, 6)];
    for (let i = 0; i < 34; i++) {
      const angle = i * 2.4, r = between(random, 0.75, 1.5) * size, w = between(random, 0.07, 0.13);
      const topY = y + 1.85, footY = between(random, HEADROOM_M, HEADROOM_M + 0.75);
      const at = (reach, side, yy) => [x + Math.cos(angle) * reach - Math.sin(angle) * side, yy,
        z + Math.sin(angle) * reach + Math.cos(angle) * side];
      const color = dim(palette.leafWillow, between(random, 0.75, 1.2)), out = r + 0.28;
      faces.push({ color, points: [at(0.8, -w, topY), at(0.8, w, topY), at(out, w, topY - 0.55), at(out, -w, topY - 0.55)] },
        { color: dim(color, 1.12), points: [at(out, -w, topY - 0.55), at(out, w, topY - 0.55), at(out + 0.06, 0, footY)] });
    }
    return faces;
  },
};

/** A palm's crown of drooping feathery fronds, each folded along its rib. */
function fronds([x, y, z], count, reachM, droopM, color, random) {
  const faces = [], turn = random() * 6;
  for (let i = 0; i < count; i++) {
    const angle = turn + i * 2 * Math.PI / count + between(random, -0.15, 0.15), low = i % 3 === 0;
    const reach = reachM * between(random, 0.88, 1), rise = low ? 0.1 : between(random, 0.35, 0.6),
      fall = droopM * (low ? 1.25 : 1);
    const rib = [[0, 0], [0.38, rise], [0.72, rise - fall * 0.35], [1, rise - fall]];
    const wide = [0.05, 0.3, 0.27, 0.03], paint = dim(i % 5 === 4 ? palette.bambooDry : color, between(random, 0.85, 1.15));
    const at = (k, side) => [x + Math.cos(angle) * reach * rib[k][0] - Math.sin(angle) * side * wide[k],
      y + rib[k][1] - (side ? 0.13 : 0), z + Math.sin(angle) * reach * rib[k][0] + Math.cos(angle) * side * wide[k]];
    for (let k = 0; k < 3; k++) {
      for (const side of [-1, 1]) faces.push({ color: dim(paint, side > 0 ? 1.08 : 0.86),
        points: [at(k, 0), at(k + 1, 0), at(k + 1, side), at(k, side)] });
    }
  }
  return faces;
}

/** A palm: a slim leaning stem and its crown. A creeper climbs the lower stem out to the solid's corners. */
function palm(solid, { lean: [dx, dz], topM = 5.6, reachM = 2, areca = false }, random) {
  const [cx, , cz] = solid.centerM, [h, hy] = solid.halfExtentsM, top = 2 * hy,
    color = areca ? palette.barkPale : palette.palmTrunk;
  const crown = [cx + dx, topM, cz + dz], bend = (t) => [cx + dx * t ** 3.5, topM * t, cz + dz * t ** 3.5];
  const faces = [...stem([0, 0.16, top / topM, 0.76, 1].map(bend), areca ? [0.13, 0.11, 0.1, 0.09, 0.09] : [0.2, 0.15, 0.12,
    0.1, 0.1], color, 6),
    ...fronds(crown, areca ? 9 : 10, reachM, areca ? 0.9 : 1.45, areca ? palette.leafMid : palette.palmFrond, random)];
  if (areca) faces.push(...stem([crown, [crown[0], topM + 0.45, crown[2]]], [0.12, 0.05], palette.leafFresh, 5));
  else for (const angle of [0.4, 2.5, 4.6]) {
    faces.push(...lump([crown[0] + Math.cos(angle) * 0.17, topM - 0.17, crown[2] + Math.sin(angle) * 0.17], [0.15, 0.17, 0.15],
      palette.leafOlive, random, 5));
  }
  // The creeper's leaves: a ring of them low down, and one out to each upper corner.
  for (const [i, [sx, sz]] of [[1, 1], [-1, 1], [-1, -1], [1, -1]].entries()) {
    const tip = [cx + sx * h, top, cz + sz * h];
    faces.push({ color: i % 2 ? palette.leaf : palette.leafFresh, points: [[cx + sx * 0.05, top - 0.42, cz + sz * 0.05],
      [cx + sx * h, top - 0.24, cz + sz * 0.02], tip, [cx + sx * 0.02, top - 0.18, cz + sz * h]] },
      { color: palette.leafMid, points: [[cx + sx * 0.05, top - 0.95, cz], [cx + sx * 0.17, top - 0.8, cz + sz * 0.12],
        [cx + sx * 0.18, top - 0.55, cz + sz * 0.02], [cx + sx * 0.06, top - 0.62, cz - sz * 0.06]] });
  }
  return faces;
}

/** What stands on each trunk: kind, crown size and how far the crown leans off it, away from the road and lesson 3. */
const TREES = {
  n1: ['areca', { lean: [-0.1, 0.4], topM: 6.1, reachM: 1.7 }], n2: ['flame', 0.95, [0.1, 0.6]],
  n3: ['palm', { lean: [-1.95, 0.9], topM: 5.7 }], n4: ['shade', 0.85, [0.2, 0.7]], n5: ['myrtle', 1, [0, 0.4]],
  n6: ['flame', 0.95, [-0.2, 0.6]], n7: ['areca', { lean: [0.15, 0.5], topM: 5.9, reachM: 1.7 }],
  s1: ['myrtle', 1, [0, -0.4]], s2: ['shade', 0.85, [0, -0.7]], s3: ['flame', 0.85, [-0.7, -0.6]],
    s4: ['myrtle', 0.95, [0, -0.45]],
  s5: ['tiers', 0.85, [0, -0.5]], s6: ['flame', 0.85, [0.2, -0.6]], s7: ['shade', 0.8, [0.1, -0.6]],
  p1: ['willow', 1, [0.2, 0]], p2: ['shade', 1, [0.3, 0.3]], p3: ['tiers', 1, [0, 0.3]], p4: ['shade', 1.05, [0, 0.4]],
  p5: ['myrtle', 1.1, [0, 0]], p6: ['palm', { lean: [-0.5, 0.3], topM: 6 }], p7: ['shade', 1.1, [0.3, 0.3]],
  p8: ['tiers', 1, [0, -0.2]], p9: ['palm', { lean: [0.7, -0.4], topM: 5.9 }], p10: ['shade', 1, [0.2, -0.3]],
  p11: ['myrtle', 1.15, [0, 0]], p12: ['tiers', 0.95, [-0.1, 0]], p13: ['shade', 1.1, [0, -0.2]], p14: ['flame', 1.05, [0, 0]],
};

/** A tree in the park, its kind by its place. */
export function parkTree(solid) {
  const id = solid.id.replace('park-tree-', ''), [kind, size, lean] = TREES[id], random = randomOf(solid.id);
  if (kind === 'palm' || kind === 'areca') return palm(solid, { ...size, areca: kind === 'areca' }, random);
  const [cx, , cz] = solid.centerM, topM = 2 * solid.halfExtentsM[1], [x, z] = [cx + lean[0], cz + lean[1]];
  const crownY = kind === 'willow' ? topM - 0.2 : topM + between(random, 0, 0.3),
    bark = kind === 'myrtle' ? palette.barkPale : palette.bark;
  const turn = random() * 6;
  return [...trunk(solid, bark),
    ...boughs(solid.centerM, topM, [0, 2.1, 4.2].map((a) => [lean[0] + Math.cos(turn + a) * 0.75, crownY + 0.85,
      lean[1] + Math.sin(turn + a) * 0.75]), bark),
    ...lifted(KINDS[kind]([x, z], crownY, size, random))];
}

/** The old banyan: a trunk of many fused stems, a broad crown and roots hanging from its boughs. */
export function banyan(solid) {
  const [cx, , cz] = solid.centerM, [h, hy] = solid.halfExtentsM, topM = 2 * hy, random = randomOf(solid.id);
  const sides = 16, faces = [];
  // Every other point is a groove between two stems.
  const ring = (y, scale) => Array.from({ length: sides }, (_, i) => {
    const angle = i * 2 * Math.PI / sides + Math.PI / 4, r = h * scale * (i % 2 ? between(random, 0.6, 0.7) : between(random,
      0.88, 1));
    return [cx + Math.cos(angle) * r, y, cz + Math.sin(angle) * r];
  });
  const rings = [ring(0, 1), ring(0.45, 0.82), ring(1.5, 0.68), ring(topM, 0.95)];
  // The stems spread to the solid's corners at the top.
  for (const i of [0, 4, 8, 12]) {
    const angle = i * 2 * Math.PI / sides + Math.PI / 4;
    rings[3][i] = [cx + Math.sign(Math.cos(angle)) * h, topM, cz + Math.sign(Math.sin(angle)) * h];
  }
  for (let k = 0; k < 3; k++) for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    faces.push({ color: dim(palette.barkPale, between(random, 0.72, 0.98)),
      points: [rings[k][i], rings[k + 1][i], rings[k + 1][j], rings[k][j]] });
  }
  const crown = [...lump([cx, topM + 1.35, cz], [2.3, 1.2, 2.2], palette.leafDeep, random, 9)];
  for (let i = 0; i < 8; i++) {
    const angle = i * 0.785 + between(random, -0.2, 0.2), r = between(random, 1.75, 2.2),
      y = topM + between(random, 0.75, 1.35);
    const at = [cx + Math.cos(angle) * r, y, cz + Math.sin(angle) * r];
    crown.push(...lump(at, [between(random, 1, 1.25), 0.78, between(random, 1, 1.25)],
      i % 3 ? palette.leafDeep : palette.leafMid, random, 6));
    if (i % 2 === 0) faces.push(...stem([[cx + Math.cos(angle) * 0.3, topM - 0.1, cz + Math.sin(angle) * 0.3], at], [0.2, 0.08],
      palette.barkPale, 5));
  }
  for (const [dx, dz] of [[0.6, 0.5], [-0.8, -0.2], [0.2, -0.9]]) {
    crown.push(...lump([cx + dx, topM + 2.45, cz + dz], [1.35, 0.8, 1.3], palette.leafMid, random, 7));
  }
  crown.push(...sprays([cx, topM + 1.6, cz], [2.9, 1.7, 2.9], palette.leafFresh, random, 22));
  // Hanging roots, to over head height; those near the trunk go down beside it.
  for (let i = 0; i < 20; i++) {
    const angle = i * 2.4, near = i % 4 === 0, r = near ? h * 0.93 : between(random, 0.9, 2.3),
      w = between(random, 0.015, 0.035);
    const [x, z] = [cx + Math.cos(angle) * r, cz + Math.sin(angle) * r],
      foot = near ? 0 : between(random, HEADROOM_M, HEADROOM_M + 0.45);
    faces.push({ color: dim(palette.barkPale, between(random, 0.7, 1.05)),
      points: [[x - w, topM + 1, z + w], [x + w, topM + 1, z - w], [x + w * 0.5, foot, z - w * 0.5],
        [x - w * 0.5, foot, z + w * 0.5]] });
  }
  return [...faces, ...lifted(crown)];
}

// --- Walls of leaves ---------------------------------------------------------------------------

/** How far a wall of leaves runs on past its ends. */
const PAST_END_M = 0.35;

/**
 * A wall of foliage on a frame from `from` to `to`, starting unevenly between `low` and `y0`, up to a
 * ragged top about `y1`, standing out by up to `depthM`, with a slope back down to the solid behind it at `backY`.
 * It has no gaps, and runs on past both ends, always as high there: no sky shows between it and the next.
 */
function leafWall({ at }, [from, to], [[low, y0], y1], { depthM, raggedM, stepM, rows, colors, backY, backM = 0.7 }, random) {
  const s0 = from - PAST_END_M, s1 = to + PAST_END_M;
  const columns = Math.max(1, Math.round((s1 - s0) / stepM)), faces = [];
  const grid = Array.from({ length: rows + 1 }, (_, row) => Array.from({ length: columns + 1 }, (_, i) => {
    const end = i === 0 || i === columns, foot = row === 0;
    const s = foot && end ? (i ? to : from) : s0 + (s1 - s0) * i / columns + (end ? 0 : between(random, -0.22, 0.22) * stepM);
    const y = foot ? (end ? y0 : between(random, low, y0)) : row === rows ? y1 + (end ? raggedM * 0.6 : between(random, 0, raggedM))
      : y0 + (y1 - y0) * (row + between(random, -0.25, 0.25)) / rows;
    return at(s, y, foot ? 0.01 : depthM * between(random, 0.15, 1) * (row === rows ? 0.4 : 1));
  }));
  const hue = Array.from({ length: columns }, (_, i) => colors[Math.floor((i * stepM) / 3.4 + random() * 0.8) % colors.length]);
  for (let row = 0; row < rows; row++) for (let i = 0; i < columns; i++) {
    const [a, b, c, d] = [grid[row][i], grid[row][i + 1], grid[row + 1][i + 1], grid[row + 1][i]];
    const light = 0.62 + 0.5 * (row + 0.5) / rows, shade = () => dim(hue[i], light * between(random, 0.84, 1.16));
    if ((row + i) % 2) faces.push({ color: shade(), points: [a, b, c] }, { color: shade(), points: [a, c, d] });
    else faces.push({ color: shade(), points: [a, b, d] }, { color: shade(), points: [b, c, d] });
  }
  for (let i = 0; i < columns; i++) {
    faces.push({ color: dim(hue[i], 1.12), points: [grid[rows][i], grid[rows][i + 1],
      at(s0 + (s1 - s0) * (i + 1) / columns, backY, -backM), at(s0 + (s1 - s0) * i / columns, backY, -backM)] });
  }
  return faces;
}

/**
 * The hem of a wall of leaves from `s0` to `s1`: overlapping clumps of many sizes about the heights `ys`, which
 * droop over its edge so that it shows no line. `out` is how far their feet, rims and middles stand out. Returns
 * the clumps with the height at which each starts, never lower than `lowest`.
 */
function leafHem({ at }, [s0, s1], ys, { lowest, stepM, out: [footOut, rimOut, middleOut], colors }, random) {
  const faces = [], heights = [];
  let part = random();
  for (let s = s0 + between(random, 0.1, 0.5) * stepM; s < s1 - 0.1; s += between(random, 0.55, 1.4) * stepM) {
    const wide = between(random, 0.45, 0.85) * stepM, high = between(random, 0.35, 0.95);
    // Never level with the clump before it.
    part = (part + between(random, 0.25, 0.75)) % 1;
    const y = ys[0] + part * (ys[1] - ys[0]);
    const color = colors[Math.floor(random() * colors.length)], turn = between(random, -0.35, 0.35), rim = [];
    for (let i = 0; i < 6; i++) {
      const angle = turn + i * Math.PI / 3 - Math.PI / 2, r = between(random, 0.78, 1.12), up = Math.sin(angle);
      rim.push([Math.max(s0, Math.min(s1, s + Math.cos(angle) * wide * r)), Math.max(lowest, y + up * high * r),
        up < 0 ? footOut : rimOut]);
    }
    const middle = at(s + between(random, -0.15, 0.15), Math.max(lowest + 0.2, y + between(random, -0.05, 0.25)),
      middleOut * between(random, 0.75, 1));
    heights.push(Math.min(...rim.map(([, height]) => height)));
    rim.forEach((point, i) => {
      const next = rim[(i + 1) % 6], light = 0.92 + 0.24 * ((point[1] + next[1]) / 2 - y) / high;
      faces.push({ color: dim(color, light * between(random, 0.9, 1.1)), points: [at(...point), at(...next), middle] });
    });
  }
  return { faces, heights };
}

/** The narrow end of a side that the next box along the bend leaves open, which `openStretches` passes over. */
function narrowStep({ centerM, halfExtentsM: [, , half] }, { axis, sign, depthHalf }, solids) {
  if (axis !== 0) return [];
  const x = centerM[0] + sign * (depthHalf + 0.3), z = centerM[2] - half;
  const next = solids.filter(({ centerM: [cx, , cz], halfExtentsM: [hx, , hz] }) => Math.abs(x - cx) < hx && cz + hz > z)
    .map(({ centerM: [, , cz], halfExtentsM: [, , hz] }) => cz - hz - z);
  const open = Math.min(...next);
  return open > 0.3 && open <= 0.5 ? [[-half, open - half]] : [];
}

/** The open stretches of a side as its viewer sees them, left to right. */
function stretchesOf(solid, face, solids, dims, farZ) {
  const flip = face.axis === 0 ? -face.sign : face.sign,
    farU = face.axis === 0 && Math.abs(solid.centerM[0]) > parkSize.halfX ? farZ - solid.centerM[2] : Infinity;
  return [...openStretches(solid, face, solids, dims), ...narrowStep(solid, face, solids)].filter(([from]) => from < farU)
    .map(([from, to]) => [from, Math.min(to, farU)].map((u) => u * flip).sort((a, b) => a - b));
}

/**
 * How far along z anyone in the park sees the bamboo beyond its ends: round the bends of the road, and behind the
 * fences, up to the belt of trees past the hedge.
 */
const SEEN_Z = { bend: 15, fence: 23.9 };

/**
 * Whether anyone in the park sees a side of a bamboo box: beyond the ends of the road only what faces back to
 * the park or lies along the road before the bend, and of the thickets hardly their backs.
 */
function inSight({ centerM: [x, , z], halfExtentsM: [, , hz] }, { axis, sign }) {
  // The one box with a side to the road where the bend begins.
  if (axis === 0 && z > 0 && Math.abs(x) > parkSize.halfX && Math.abs(x) < parkSize.halfX + 1) return true;
  if (Math.abs(x) > parkSize.halfX - 0.5) return axis === 0 ? sign * x < 0 : Math.abs(z + sign * hz) < 5;
  // Of their backs only that beside the hedge gap, before the nook.
  const endZ = Math.abs(z) + hz;
  return axis === 0 || sign * z < 0 || (endZ > 20 && endZ < 23);
}

/**
 * Bamboo: the whole box in dark green, so that nothing shows through it, and on every open side in sight clumps
 * of stems fanning out from the ground, leaves hanging over them and tips arching over the top.
 */
export function bamboo(solid, solids, dims, counted) {
  const random = randomOf(solid.id), topM = 2 * solid.halfExtentsM[1], ranges = rangesOf(solid);
  const faces = [ground(ranges[0], ranges[2], topM, palette.bambooDeep)], hems = [];
  for (const face of sideFaces(solid)) {
    const frame = wallFrame(solid, face.axis, face.sign), { half } = frame;
    const edge = Math.abs(face.sign * solid.centerM[face.axis] + face.depthHalf) > dims[face.axis] / 2 - 0.05;
    if (edge) continue;
    faces.push(rect(frame, [-half, half], [0, topM], 0, palette.bambooDeep));
    if (!inSight(solid, face)) continue;
    const byFence = Math.abs(solid.centerM[0]) - solid.halfExtentsM[0] < parkSize.halfX;
    for (const [s0, s1] of stretchesOf(solid, face, solids, dims, byFence ? SEEN_Z.fence : SEEN_Z.bend)) {
      // The dark at the foot of the stems, uneven along the ground.
      const lengthM = s1 - s0, dips = Math.max(1, Math.round(lengthM / 1.3)),
        foot = Array.from({ length: dips + 1 }, () => between(random, 0.45, 1.5));
      for (let i = 0; i < dips; i++) {
        const [a, b] = [s0 + lengthM * i / dips, s0 + lengthM * (i + 1) / dips];
        faces.push({ color: dim(palette.bambooDeep, 0.72), points: [frame.at(a, 0, 0.004), frame.at(b, 0, 0.004),
          frame.at(b, foot[i + 1], 0.004), frame.at(a, foot[i], 0.004)] });
      }
      const clumps = Math.max(1, Math.round(lengthM / 1.9));
      const greens = [palette.leafMid, palette.bambooLeaf, palette.leafOlive, palette.leafDeep];
      const hem = leafHem(frame, [s0, s1], [2.85, 4.3], {
        lowest: HEADROOM_M + 0.02, stepM: 1.6, out: [0.03, 0.3, 0.55], colors: greens }, random);
      hems.push(...hem.heights);
      faces.push(...hem.faces, ...leafWall(frame, [s0, s1], [[2.6, 3.7], topM], {
        depthM: 0.55, raggedM: 0.75, stepM: 1.15, rows: 2,
        colors: [palette.leafMid, palette.bambooLeaf, palette.leafOlive], backY: topM - 0.05,
          backM: Math.min(0.6, face.depthHalf) }, random));
      for (let c = 0; c < clumps; c++) {
        const middle = s0 + (c + 0.5 + between(random, -0.15, 0.15)) * lengthM / clumps, reach = lengthM / clumps / 2;
        const clamp = (s) => Math.max(s0 + 0.06, Math.min(s1 - 0.06, s));
        const stems = Math.min(6, Math.max(3, Math.round(reach * 6)));
        for (let i = 0; i < stems; i++) {
          const t = (i + 0.5) / stems * 2 - 1, joint = between(random, 1.2, 2.3),
            low = clamp(middle + t * reach * 0.62 + between(random, -0.05, 0.05));
          const head = clamp(middle + t * reach * 1.25 + between(random, -0.12, 0.12)), w = between(random, 0.026, 0.045),
            out = 0.01 + (counted.stems % 9) * 0.0038;
          const color = dim(random() < 0.18 ? palette.bambooDry : i % 3 ? palette.bambooStem : palette.bambooLeaf,
            between(random, 0.8, 1.12));
          const at = (y) => low + (head - low) * (y / 4) ** 1.4;
          // Most stems show a joint between two lengths; the leaves hide their tops.
          for (const [a, b, by] of i % 2 ? [[0, 4, 0.96]] : [[0, joint, 0.88], [joint + 0.05, 4, 1.05]]) {
            faces.push({ color: dim(color, by), points: [frame.at(at(a) - w, a, out), frame.at(at(a) + w, a, out),
              frame.at(at(b) + w * 0.85, b, out), frame.at(at(b) - w * 0.85, b, out)] });
          }
          counted.stems++;
        }
        // Sprays of long leaves: hanging before the stems, and arching up over the top.
        for (let i = 0; i < 5; i++) {
          const high = i >= 3, s = clamp(middle + between(random, -1, 1) * reach),
            y = high ? topM + between(random, -0.25, 0.04) : between(random, 2.75, 3.7);
          const color = dim(i % 2 ? palette.bambooLeaf : palette.leafFresh, between(random, 0.8, 1.15)),
            side = between(random, -0.45, 0.45);
          const tip = high ? [y + between(random, 0.75, 1.3), between(random, 0.35, 0.9)] : [Math.max(HEADROOM_M,
            y - between(random, 0.5, 1)), between(random, 0.3, 0.65)];
          const w = high ? 0.16 : 0.1, from = high ? 0 : 0.03;
          faces.push({ color, points: [frame.at(s, y, from), frame.at(s + side * 0.5 - w, (y + tip[0]) / 2 + 0.08,
            (from + tip[1]) / 2),
            frame.at(s + side, tip[0], tip[1]), frame.at(s + side * 0.5 + w, (y + tip[0]) / 2 + 0.08, (from + tip[1]) / 2)] });
        }
      }
    }
  }
  if (hems.length) counted.hems.push({ id: solid.id, heights: hems });
  return faces;
}

/** The belt of trees that closes the view: trunks and bushes before a dark ground, and crowns of many greens over them. */
export function grove(solid, out) {
  const random = randomOf(solid.id), sign = -Math.sign(solid.centerM[2]), ranges = rangesOf(solid),
    topM = 2 * solid.halfExtentsM[1];
  const front = wallFrame(solid, 2, sign), depth = 2 * solid.halfExtentsM[2], { half } = front;
  const colors = [palette.leafMid, palette.leafDeep, palette.leafOlive, palette.leafDeep, palette.leafFresh, palette.leafMid];
  // The lowest boughs hang among the trunks, no further out than the belt itself.
  const hem = leafHem(front, [-half, half], [2.1, 3.4], {
    lowest: 1.45, stepM: 1.9, out: [-0.35, -0.1, 0.04], colors }, random);
  out.hems.push({ id: solid.id, heights: hem.heights });
  const faces = [ground(ranges[0], ranges[2], topM, palette.leafShade), rect(front, [-half, half], [0, topM], 0.2 - depth,
    palette.leafShade),
    ...[1, -1].map((side) => rect(wallFrame(solid, 0, side), [-depth / 2, depth / 2], [0, topM], 0, palette.leafShade)),
    ...hem.faces, ...leafWall(front, [-half, half], [[HEADROOM_M + 0.02, 3.4], topM], {
      depthM: 1.25, raggedM: 1.5, stepM: 1.35, rows: 3, colors, backY: topM, backM: 1 }, random)];
  for (let s = -half + 0.7; s < half - 0.5; s += between(random, 1.9, 3.1)) {
    const w = between(random, 0.1, 0.19), back = -between(random, 0.25, 0.9),
      color = dim(random() < 0.3 ? palette.barkPale : palette.bark, between(random, 0.8, 1.1));
    faces.push({ color, points: [front.at(s - w * 1.2, 0, back), front.at(s + w * 1.2, 0, back), front.at(s + w, 3.6, back),
      front.at(s - w, 3.6, back)] });
    // A bush beside every other trunk.
    if (random() < 0.62) {
      const x = s + between(random, 0.6, 1), high = between(random, 0.5, 1);
      const [px, , pz] = front.at(Math.min(half - 0.75, x), 0, -0.72);
      faces.push(...lump([px, high * 0.8, pz], [between(random, 0.5, 0.7), high, 0.6],
        random() < 0.3 ? palette.leafOlive : palette.leafMid, random, 5)
        .map(({ color: paint, points }) => ({ color: paint, points: points.map(([a, y, b]) => [a, Math.max(0, y), b]) })));
    }
  }
  return faces;
}

// --- Clipped and planted -----------------------------------------------------------------------

/** One face of a clipped plant: its flat outline and patches of leaves a touch before it. */
function clipped(frame, [s0, s1], [y0, y1], color, random, stepM) {
  const columns = Math.max(1, Math.round((s1 - s0) / stepM)), rows = Math.max(1, Math.round((y1 - y0) / 0.5)), faces = [];
  const point = (i, row) => [s0 + (s1 - s0) * (i + (i > 0 && i < columns ? between(random, -0.25, 0.25) : 0)) / columns,
    y0 + (y1 - y0) * (row + (row > 0 && row < rows ? between(random, -0.2, 0.2) : 0)) / rows,
    i > 0 && i < columns ? between(random, 0, 0.04) : 0];
  const grid = Array.from({ length: rows + 1 }, (_, row) => Array.from({ length: columns + 1 },
    (_, i) => frame.at(...point(i, row))));
  for (let row = 0; row < rows; row++) for (let i = 0; i < columns; i++) {
    const light = 0.78 + 0.3 * (row + 1) / rows, [a, b, c, d] = [grid[row][i], grid[row][i + 1], grid[row + 1][i + 1],
      grid[row + 1][i]];
    faces.push({ color: dim(color, light * between(random, 0.86, 1.12)), points: [a, b, c] },
      { color: dim(color, light * between(random, 0.86, 1.12)), points: [a, c, d] });
  }
  return faces;
}

/** The clipped top of a plant, in patches along its length. */
function clippedTop(solid, color, random, stepM) {
  const [xs, [, topM], zs] = rangesOf(solid), alongX = xs[1] - xs[0] >= zs[1] - zs[0], [from, to] = alongX ? xs : zs;
  const count = Math.max(1, Math.round((to - from) / stepM));
  return Array.from({ length: count }, (_, i) => {
    const ends = [from + (to - from) * i / count, from + (to - from) * (i + 1) / count],
      paint = dim(color, between(random, 0.98, 1.26));
    return alongX ? ground(ends, zs, topM, paint) : ground(xs, ends, topM, paint);
  });
}

const sidesOf = (solid) => sideFaces(solid).map(({ axis, sign }) => wallFrame(solid, axis, sign));

/** The closed garden gate where the temple's path meets the hedge: boarded on both sides and capped, between posts. */
function hedgeGate(solid) {
  const { x, halfWidthM } = parkTemplePath, [, [, topM], zs] = rangesOf(solid), out = 0.045, faces = [];
  if (Math.abs(x - solid.centerM[0]) > solid.halfExtentsM[0] || solid.centerM[2] < 0) return faces;
  for (const sign of [-1, 1]) {
    const frame = wallFrame(solid, 2, sign), middle = frame.sOf(x), boards = 8, post = 0.14, inner = halfWidthM - post;
    for (const side of [-1, 1]) {
      const [a, b] = [middle + side * halfWidthM, middle + side * inner].sort((p, q) => p - q);
      faces.push(...block(frame, [a, b], [0, topM + out], [0, out], palette.woodPost));
    }
    for (let i = 0; i < boards; i++) {
      const s = middle - inner + 2 * inner * i / boards, gap = i === boards / 2 ? 0.025 : 0.008;
      for (const [y0, y1, by] of [[0.06, 0.2, 1], [0.2, 0.28, 0.72], [0.28, 0.74, 1], [0.74, 0.82, 0.72], [0.82, 0.95, 1]]) {
        faces.push(rect(frame, [s + gap, s + 2 * inner / boards], [y0, y1], out - 0.005,
          dim(palette.woodRail, by * (i % 2 ? 0.94 : 1.06))));
      }
    }
    faces.push(rect(frame, [middle - inner, middle + inner], [0, topM], out - 0.01, palette.doorWood),
      ...block(frame, [middle - 0.05, middle + 0.05], [0.5, 0.58], [out - 0.006, out], palette.lampIron));
  }
  return [...faces,
    ...boxFaces([x - halfWidthM, x + halfWidthM], [topM, topM + out], zs, palette.woodPost, palette.woodRail)];
}

/** A hibiscus hedge, clipped square, in flower on both sides. */
export function hedge(solid) {
  const random = randomOf(solid.id), topM = 2 * solid.halfExtentsM[1];
  const gate = hedgeGate(solid), faces = [...clippedTop(solid, palette.hedgeTop, random, 1.3), ...gate];
  for (const frame of sidesOf(solid)) {
    faces.push(...clipped(frame, [-frame.half, frame.half], [0, topM], palette.hedgeGreen, random, 1.35));
    if (frame.half < 1) continue;
    for (let s = -frame.half + 0.4; s < frame.half - 0.2; s += between(random, 0.35, 1.3)) {
      const y = between(random, 0.3, topM - 0.1), r = between(random, 0.045, 0.075);
      if (gate.length && Math.abs(s - frame.sOf(parkTemplePath.x)) < parkTemplePath.halfWidthM + r) continue;
      faces.push({ color: random() < 0.7 ? palette.flagRed : palette.flowerPink,
        points: [frame.at(s - r, y, 0.043), frame.at(s, y - r, 0.043), frame.at(s + r, y, 0.043), frame.at(s, y + r, 0.043)] });
    }
  }
  return faces;
}

/** A clipped shrub: golden, green or dark red by its place, on a skirt of another colour. */
export function shrub(solid) {
  const random = randomOf(solid.id), variant = hashOf(solid.id), topM = 2 * solid.halfExtentsM[1];
  const color = [palette.leafFresh, palette.bambooLeaf, palette.leafMid][variant % 3],
    skirt = [palette.leafRust, palette.leafDeep][variant % 2];
  return [...clippedTop(solid, color, random, 0.45), ...sidesOf(solid).flatMap((frame) => [
    ...clipped(frame, [-frame.half, frame.half], [0, 0.26], skirt, random, 0.45),
    ...clipped(frame, [-frame.half, frame.half], [0.26, topM], color, random, 0.45)])];
}

/** A flower bed inside a low brick edge with a pier at each corner: rows of blossom, taller in the middle. */
export function flowerBed(solid) {
  const [xs, [, topM], zs] = rangesOf(solid), random = randomOf(solid.id), variant = hashOf(solid.id), rimM = 0.12, edgeM = 0.2;
  const faces = [ground([xs[0] + rimM, xs[1] - rimM], [zs[0] + rimM, zs[1] - rimM], edgeM - 0.05, palette.soil)];
  for (const z of [zs[0], zs[1] - rimM]) faces.push(...boxFaces([xs[0] + rimM, xs[1] - rimM], [0, edgeM], [z, z + rimM],
    palette.tile, palette.coping));
  for (const x of [xs[0], xs[1] - rimM]) faces.push(...boxFaces([x, x + rimM], [0, edgeM], [zs[0] + rimM, zs[1] - rimM],
    palette.tile, palette.coping));
  for (const x of [xs[0], xs[1] - rimM]) for (const z of [zs[0], zs[1] - rimM]) faces.push(...boxFaces([x, x + rimM], [0, topM],
    [z, z + rimM], palette.tile, palette.coping));
  const blooms = [[palette.flowerYellow, palette.flagRed], [palette.flowerPink, palette.flowerWhite],
    [palette.signOrange, palette.flowerPurple]][variant % 3];
  const inX = [xs[0] + rimM + 0.15, xs[1] - rimM - 0.15], inZ = [zs[0] + rimM + 0.15, zs[1] - rimM - 0.15];
  const [nx, nz] = [inX, inZ].map(([a, b]) => Math.max(2, Math.round((b - a) / 0.25)));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const x = inX[0] + (inX[1] - inX[0]) * i / nx + between(random, -0.03, 0.03),
      z = inZ[0] + (inZ[1] - inZ[0]) * j / nz + between(random, -0.03, 0.03);
    const rim = i === 0 || j === 0 || i === nx || j === nz, r = between(random, 0.12, 0.16),
      y = (rim ? topM - 0.09 : topM) + between(random, -0.03, 0.03);
    const paint = dim(blooms[rim ? 1 : 0], between(random, 0.85, 1.1)), foot = edgeM - 0.05, turn = random() * 2;
    const ring = [0, 1, 2].map((k) => [x + Math.cos(turn + k * 2.09) * r, y - 0.07, z + Math.sin(turn + k * 2.09) * r]);
    faces.push(...ring.map((point, k) => ({ color: dim(paint, 0.85 + k * 0.1),
      points: [point, [x, y, z], ring[(k + 1) % 3]] })),
      { color: palette.leafMid, points: [ring[0], [x, foot, z], ring[1]] },
        { color: palette.leafDeep, points: [ring[1], [x, foot, z], ring[2]] });
  }
  return faces;
}

/** Lotus: round leaves held over the water, flowers and buds, and a rolled young leaf in each corner. */
export function lotus(solid) {
  const [xs, [, topM], zs] = rangesOf(solid), random = randomOf(solid.id), faces = [];
  const stalk = (x, z, y) => ({ color: palette.leafMid, points: [[x - 0.012, 0, z], [x + 0.012, 0, z], [x + 0.01, y, z],
    [x - 0.01, y, z]] });
  for (const x of xs) for (const z of zs) {
    const [ix, iz] = [x === xs[0] ? 1 : -1, z === zs[0] ? 1 : -1], w = 0.05;
    faces.push({ color: palette.leafFresh, points: [[x + ix * w, 0, z + iz * w], [x + ix * 2 * w, topM - 0.22, z + iz * 0.01],
      [x, topM, z], [x + ix * 0.01, topM - 0.22, z + iz * 2 * w]] });
  }
  const area = (xs[1] - xs[0]) * (zs[1] - zs[0]), leaves = Math.round(area * 3.4);
  for (let i = 0; i < leaves; i++) {
    const r = between(random, 0.2, 0.33), x = between(random, xs[0] + r, xs[1] - r), z = between(random, zs[0] + r, zs[1] - r);
    const y = between(random, 0.22, topM - 0.24), turn = random() * 6, tilt = between(random, -0.05, 0.05),
      color = dim(palette.lotusLeaf, between(random, 0.82, 1.18));
    const ring = Array.from({ length: 7 }, (_, k) => [x + Math.cos(turn + k * 0.898) * r,
      y + 0.05 + (k % 2) * 0.03 + Math.cos(k * 0.898) * tilt, z + Math.sin(turn + k * 0.898) * r]);
    faces.push(stalk(x, z, y), ...ring.map((point, k) => ({ color: dim(color, k % 2 ? 1.08 : 0.94),
      points: [point, [x, y, z], ring[(k + 1) % 7]] })));
  }
  for (let i = 0; i < Math.round(area * 1.5); i++) {
    const x = between(random, xs[0] + 0.2, xs[1] - 0.2), z = between(random, zs[0] + 0.2, zs[1] - 0.2),
      y = topM - between(random, 0.18, 0.24), open = random() < 0.7;
    faces.push(stalk(x, z, y), ...Array.from({ length: open ? 7 : 4 }, (_, k) => {
      const angle = k * (open ? 0.898 : 1.571), out = open ? (k % 2 ? 0.16 : 0.1) : 0.045,
        up = open ? (k % 2 ? 0.1 : 0.17) : 0.18;
      const side = open ? 0.35 : 0.8, at = (a, d, h) => [x + Math.cos(a) * d, y + h, z + Math.sin(a) * d];
      return { color: k % 2 ? palette.lotusPink : palette.lotusPale, points: [[x, y, z], at(angle - side, out * 0.75, up * 0.5),
        at(angle, open ? out : 0.01, up), at(angle + side, out * 0.75, up * 0.5)] };
    }));
    if (open) faces.push(...leafTuft([x, y + 0.02, z], 0.04, 0.08, palette.flowerYellow, 3, i));
  }
  return faces;
}

export { between, dim, mix };
