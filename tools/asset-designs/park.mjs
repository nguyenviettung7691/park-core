// SPDX-License-Identifier: CC-BY-NC-4.0
import { boxGeometry, facesGeometry, transformGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import { parkBend, parkFootpath, parkRoad, parkThicketPath } from '../../src/world/maps/park.ts';
import {
  DECOR_MAX_M, blob, faceBox, hashOf, localBox, massParts, mergeChecked, sideFaces, solidsMeshName,
} from './layout-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';

// Original low-poly Vietnamese park and country road (issue #52): a worn two-lane road with
// earth shoulders and no curbs, gravel lay-bys edged with whitewashed stones, an earth footpath,
// broadleaf shade trees, flame trees (phượng vĩ) and coconut palms, clipped hedges with flowers,
// post-and-rail fences and concrete park benches (ghế đá). Everything drawn on a solid stays
// inside its collider box + DECOR_MAX_M, except tree canopies, which start above 2.3 m and stay
// within 2.4 m of their trunk (the canopy allowance tested in generate-assets.test.mjs).

const W = DECOR_MAX_M;
/** The park inside its hedges and fences; the road and the footpath go on beyond, out of sight. */
const PARK_X = 60;

/** A flat patch on the ground, `lift` metres up (paint, gravel and earth are not collided). */
const flat = (x, z, sx, sz, color, lift = 0.002) =>
  transformGeometry(boxGeometry([sx, 0.004, sz], color), [x, lift, z], [0, 0, 0]);

/** A slim upper trunk inside the canopy, from the solid's top to `topM`. */
const upperTrunk = (solid, topM, widthM, color) => {
  const base = solid.halfExtentsM[1] * 2;
  return localBox(solid, [0, (base + topM) / 2, 0], [widthM, topM - base, widthM], color);
};

/** Broadleaf shade tree: three overlapping blobs of foliage. */
function broadleaf(solid, variant) {
  const c = solid.centerM;
  const [main, light] = variant % 2 === 0
    ? [palette.canopyDeep, palette.canopyBright] : [palette.canopyBright, palette.canopyDeep];
  const turn = (variant % 7) * 0.9;
  const at = (r, y) => [Math.cos(turn) * r, y, Math.sin(turn) * r];
  return [
    upperTrunk(solid, 3.4, 0.3, palette.bark),
    blob(c, [0, 3.9, 0], [2, 1.2, 1.9], main),
    blob(c, at(0.7, 4.7), [1.3, 0.9, 1.3], light),
    blob(c, at(-0.8, 4.4), [1.2, 0.8, 1.1], main),
  ];
}

/** Flame tree (phượng vĩ): a wide, flat umbrella of red blossom over a green crown. */
function flameTree(solid) {
  const c = solid.centerM;
  return [
    upperTrunk(solid, 3.3, 0.3, palette.bark),
    blob(c, [0, 3.6, 0], [2.3, 0.65, 2.3], palette.canopyFlame, 8),
    blob(c, [0.2, 4.15, -0.1], [1.5, 0.5, 1.5], palette.canopyBright),
  ];
}

/** Coconut palm: a tall slim trunk and a crown of drooping fronds with a cluster of nuts. */
function palm(solid, variant) {
  const [cx, , cz] = solid.centerM;
  const crownY = 5.6, frondM = 2, tilt = 0.45;
  const parts = [upperTrunk(solid, crownY, 0.26, palette.palmTrunk)];
  for (let i = 0; i < 6; i++) {
    const yaw = (i + (variant % 3) * 0.3) * Math.PI / 3;
    const half = frondM / 2;
    parts.push(transformGeometry(boxGeometry([0.38, 0.05, frondM], palette.palmFrond),
      [cx + Math.sin(yaw) * Math.cos(tilt) * half, crownY - Math.sin(tilt) * half,
        cz + Math.cos(yaw) * Math.cos(tilt) * half], [tilt, yaw, 0]));
  }
  parts.push(transformGeometry(boxGeometry([0.4, 0.3, 0.4], palette.bark), [cx, crownY - 0.2, cz]));
  return parts;
}

/** A tree: the trunk solid exactly, then a canopy chosen by the tree's id. */
function treeTrunk(solid) {
  const variant = hashOf(solid.id);
  const kind = variant % 5;
  const canopy = kind === 4 ? palm(solid, variant) : kind === 3 ? flameTree(solid) : broadleaf(solid, variant);
  return [...massParts(solid, palette.bark), ...canopy];
}

/** Clipped hedge: the box, a lighter clipped top and a few flowers on its long faces. Bamboo has none. */
function hedge(solid) {
  const [hx, hy, hz] = solid.halfExtentsM;
  const parts = [
    ...massParts(solid, palette.hedgeGreen),
    localBox(solid, [0, 2 * hy - 0.035, 0], [2 * hx + 0.06, 0.13, 2 * hz + 0.06], palette.hedgeTop),
  ];
  if (solid.id.startsWith('park-bamboo-')) return parts;
  for (const face of sideFaces(solid).filter(({ halfU }) => halfU > 1)) {
    for (let u = -face.halfU + 0.8, i = 0; u < face.halfU - 0.5; u += 1.7, i++) {
      const color = (i + hashOf(solid.id)) % 3 === 0 ? palette.flowerYellow : palette.flowerPink;
      parts.push(faceBox(solid, face, [u, 0.45 + (i % 3) * 0.17, W / 2 - 0.002], [0.14, 0.12, W - 0.004], color));
    }
  }
  return parts;
}

/** Post-and-rail fence: full-height posts at both ends and about every 2 m, two rails between. */
function fence(solid) {
  const [hx, hy, hz] = solid.halfExtentsM;
  const alongX = hx >= hz;
  const length = 2 * (alongX ? hx : hz), thick = 2 * (alongX ? hz : hx);
  const local = (u, y, w) => (alongX ? [u, y, w] : [w, y, u]);
  const size = (du, dy, dw) => (alongX ? [du, dy, dw] : [dw, dy, du]);
  const parts = [];
  const posts = Math.max(1, Math.round(length / 2));
  for (let i = 0; i <= posts; i++) {
    const u = -length / 2 + 0.06 + i * (length - 0.12) / posts;
    parts.push(localBox(solid, local(u, hy, 0), size(0.12, 2 * hy, thick), palette.woodPost));
  }
  for (const y of [0.45, 0.9]) {
    parts.push(localBox(solid, local(0, y, 0), size(length, 0.1, thick * 0.5), palette.woodRail));
  }
  return parts;
}

/** Concrete park bench (ghế đá): a slab seat on two solid supports, filling its box. */
function bench(solid) {
  const [hx, hy, hz] = solid.halfExtentsM;
  const alongX = hx >= hz;
  const length = 2 * (alongX ? hx : hz), depth = 2 * (alongX ? hz : hx);
  const local = (u, y) => (alongX ? [u, y, 0] : [0, y, u]);
  const size = (du, dy, dw) => (alongX ? [du, dy, dw] : [dw, dy, du]);
  return [
    localBox(solid, local(0, 2 * hy - 0.04), size(length, 0.08, depth), palette.benchStone),
    ...[-1, 1].map((side) => localBox(solid, local(side * (length / 2 - 0.25), (2 * hy - 0.08) / 2),
      size(0.14, 2 * hy - 0.08, depth - 0.1), palette.benchLeg)),
  ];
}

/** x-ranges of the road edge not taken by a lay-by. */
function openEdges(spots, side) {
  const taken = spots.filter(({ centerM }) => Math.sign(centerM[2]) === side)
    .map(({ centerM, halfLengthM }) => [centerM[0] - halfLengthM, centerM[0] + halfLengthM])
    .sort((a, b) => a[0] - b[0]);
  const ranges = [];
  let x = -PARK_X / 2;
  for (const [x0, x1] of taken) {
    if (x0 > x) ranges.push([x, x0]);
    x = Math.max(x, x1);
  }
  if (x < PARK_X / 2) ranges.push([x, PARK_X / 2]);
  return ranges;
}

/** The road past the fence at one end: on, round the bend and away towards +Z. */
function roadEnd(side) {
  const { x, z, radiusM, endZ } = parkBend;
  const { halfWidthM } = parkRoad;
  /** Across the road, from the outside of the bend to the inside. */
  const across = [[[PARK_X / 2, -halfWidthM], [PARK_X / 2, halfWidthM]]];
  for (let i = 0; i <= 6; i++) {
    const angle = i * Math.PI / 12;
    across.push([radiusM + halfWidthM, radiusM - halfWidthM]
      .map((r) => [x + r * Math.sin(angle), z - r * Math.cos(angle)]));
  }
  across.push([[x + radiusM + halfWidthM, endZ], [x + radiusM - halfWidthM, endZ]]);
  const at = ([px, pz]) => [side * px, 0.004, pz];
  return facesGeometry(across.slice(1).map((to, i) => {
    const points = [...across[i], to[1], to[0]].map(at);
    return { color: palette.roadWorn, points: side > 0 ? points : points.reverse() };
  }));
}

/** Road, earth shoulders, faded centre dashes, the footpath, grass patches and flower beds. */
function parkSurface(layout) {
  const { halfWidthM, centreZ } = parkRoad;
  const parts = [flat(0, centreZ, PARK_X, 2 * halfWidthM, palette.roadWorn), roadEnd(-1), roadEnd(1)];
  // Patched asphalt and the faded centre line of a country road.
  for (const [x, z, sx, sz] of [[-19, 0.9, 2.2, 1.2], [-2, -1.4, 1.6, 0.9], [17, 1.3, 2.6, 1], [25, -0.7, 1.4, 1.1]]) {
    parts.push(flat(x, z, sx, sz, palette.asphaltPatch, 0.003));
  }
  for (let x = -PARK_X / 2 + 2; x + 1.5 <= PARK_X / 2; x += 6) {
    parts.push(flat(x + 0.75, centreZ, 1.5, 0.12, palette.edgeStone, 0.004));
  }
  // Worn earth shoulders where there is no lay-by.
  for (const side of [-1, 1]) {
    for (const [x0, x1] of openEdges(layout.parkingSpots, side)) {
      parts.push(flat((x0 + x1) / 2, centreZ + side * (halfWidthM + 0.3), x1 - x0, 0.6, palette.shoulder));
    }
    // The footpath, from the road edge through the hedge gap, then along the thicket to both nooks.
    const { x: pathX, halfWidthM: halfPathM } = parkFootpath;
    const { z: thicketZ, nookX, nookZ } = parkThicketPath;
    const from = halfWidthM + 0.6, to = thicketZ - halfPathM;
    parts.push(flat(pathX, side * (from + to) / 2, 2 * halfPathM, to - from, palette.earthPath));
    parts.push(flat(pathX, side * thicketZ, 2 * nookX + 1, 2 * halfPathM, palette.earthPath));
    for (const end of [-1, 1]) {
      parts.push(flat(pathX + end * nookX, side * (nookZ - 0.4 + to) / 2, 1, to - nookZ + 0.4, palette.earthPath));
    }
  }
  // Patches of longer and paler grass across the park.
  const patches = [[-22, 9.5, 5, 2.5, 0], [-6, 11.5, 6, 3, 1], [17, 9.8, 4, 2.6, 0], [-14, -10, 6, 3, 1],
    [1, -9.8, 3.5, 2, 0], [21, -12, 5, 3, 1], [-26, 17, 3, 2.4, 1], [14, 17.5, 6, 2, 0], [-8, -17.5, 7, 2, 0]];
  for (const [x, z, sx, sz, light] of patches) {
    parts.push(flat(x, z, sx, sz, light ? palette.grassLight : palette.grassDark, 0.001));
  }
  // Flower beds beside the benches.
  for (const [x, z] of [[8.9, 11.4], [3.1, -11.4]]) {
    parts.push(flat(x, z, 0.8, 2.2, palette.shoulder, 0.002));
    for (let i = 0; i < 6; i++) {
      parts.push(transformGeometry(boxGeometry([0.16, 0.12, 0.16],
        i % 2 === 0 ? palette.flowerPink : palette.flowerYellow),
      [x + (i % 2 === 0 ? -0.2 : 0.2), 0.06, z - 0.85 + i * 0.34], [0, 0, 0]));
    }
  }
  return parts;
}

/** Gravel lay-bys: the gravel, darker ruts and whitewashed edge stones on the outer sides. */
function layBys(layout) {
  const parts = [];
  for (const spot of layout.parkingSpots) {
    const { centerM, halfWidthM: hw, halfLengthM: hl, headingRad } = spot;
    const region = { centerM, yawRad: headingRad };
    parts.push(localBox(region, [0, 0.003, 0], [2 * hw, 0.004, 2 * hl], palette.gravel));
    // Darker wheel ruts along the lay-by.
    for (const w of [-1.4, -0.2, 0.9, 1.9]) {
      parts.push(localBox(region, [w, 0.005, 0], [0.45, 0.004, 2 * hl - 1.2], palette.gravelDark));
    }
    // Whitewashed edge stones along the far side and across both ends, short of the road. The
    // region's local x runs across the lay-by: towards the grass is local x of the centre's side.
    const towardsGrass = Math.sign(centerM[2]) * -Math.sign(Math.sin(headingRad));
    for (let l = -hl + 0.3; l <= hl - 0.3; l += 0.8) {
      parts.push(localBox(region, [towardsGrass * (hw - 0.12), 0.02, l], [0.18, 0.04, 0.35], palette.edgeStone));
    }
    for (const end of [-hl + 0.12, hl - 0.12]) {
      for (let w = hw - 0.5; w >= -hw + 1.2; w -= 0.8) {
        parts.push(localBox(region, [towardsGrass * w, 0.02, end], [0.35, 0.04, 0.18], palette.edgeStone));
      }
    }
  }
  return parts;
}

/**
 * Authors the park under `root`: Ground (grass), ParkSurface (road, shoulders, footpath),
 * ParkingMarkings (gravel lay-bys), WallsAndCurbs (one merged mesh per art class, then
 * PropTemplates) and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean }} [options]
 */
export function authorPark({ root, addNode, addMesh, box }, layout, { pedestrians = true } = {}) {
  const dims = environmentDimensions[layout.id];
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.grass);
  addMesh('ParkSurface', root, mergeChecked('ParkSurface', parkSurface(layout)), palette.roadWorn);
  const markings = addNode('ParkingMarkings', root);
  addMesh('LayBys', markings, mergeChecked('LayBys', layBys(layout)), palette.gravel);
  const walls = addNode('WallsAndCurbs', root);
  const draw = { bench, fence, hedge, 'tree-trunk': treeTrunk };
  const arts = [...new Set(layout.solids.map(({ art }) => art))].sort();
  for (const art of arts) {
    if (!draw[art]) throw new RangeError(`park: no drawing for art class ${art}`);
    const parts = layout.solids.filter((solid) => solid.art === art).flatMap((solid) => draw[art](solid));
    addMesh(solidsMeshName(art), walls, mergeChecked(solidsMeshName(art), parts), palette.concrete);
  }
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
