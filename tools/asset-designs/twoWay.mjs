// SPDX-License-Identifier: CC-BY-NC-4.0
import { boxGeometry, transformGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import { twoWayCrossings } from '../../src/world/maps/twoWay.ts';
import {
  DECOR_MAX_M, faceBox, hashOf, localBox, massParts, mergeChecked, openStretches, regionOutline,
  sideFaces, solidsMeshName,
} from './layout-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';

// Original low-poly small Vietnamese street (issue #52): narrow shop-houses with open shop
// fronts, rolled awnings, big shop signs and balconies above; a school behind a green railing;
// tiled sidewalks flush with the road behind concrete curbs; a yellow dashed centre line and a
// zebra crossing. Everything drawn on a solid stays inside its collider box + DECOR_MAX_M.

const PLASTER = [palette.plasterYellow, palette.plasterMint, palette.plasterRose, palette.plasterSky,
  palette.plasterCream, palette.plasterOchre];
const SIGNS = [palette.signRed, palette.signBlue, palette.signYellow, palette.signGreen];
const AWNINGS = [palette.awningRed, palette.awningBlue];
const W = DECOR_MAX_M;
const SIDEWALK = { inner: 3.3, outer: 6.5 };

/** A flat patch on the ground, `lift` metres up (paint and tiles are not collided). */
const flat = (x, z, sx, sz, color, lift = 0.002) =>
  transformGeometry(boxGeometry([sx, 0.004, sz], color), [x, lift, z], [0, 0, 0]);

/** The side face of a solid that looks onto the road (z = 0). */
const streetFace = (solid) =>
  sideFaces(solid).find(({ axis, sign }) => axis === 2 && sign === (solid.centerM[2] > 0 ? -1 : 1));

// Shop-house front, bottom to top: tiled step 0-0.15 m, open shop 0.15-2.75 m, rolled awning
// 2.75-2.97 m, sign 3.05-3.75 m, cables, then the upper floor from 4.05 m to the coping.
const UPPER_Y = 4.05;

/** Ground-floor shop: tiled step, open front with crates of goods, a rolled striped awning. */
function shopFront(solid, face, width, variant) {
  const inner = width - 0.5;
  const parts = [
    faceBox(solid, face, [0, 0.075, W / 2], [width, 0.15, W], palette.tile),
    faceBox(solid, face, [0, 1.45, 0.01], [inner, 2.6, 0.02], palette.shopInterior),
  ];
  for (let u = -inner / 2 + 0.45; u < inner / 2 - 0.3; u += 0.8) {
    parts.push(faceBox(solid, face, [u, 0.45, 0.022], [0.6, 0.6, 0.006], palette.goods));
  }
  const awning = AWNINGS[variant % AWNINGS.length];
  const stripes = Math.max(4, Math.round(inner / 0.5));
  for (let i = 0; i < stripes; i++) {
    parts.push(faceBox(solid, face, [-inner / 2 + (i + 0.5) * inner / stripes, 2.86, W / 2],
      [inner / stripes, 0.22, W], i % 2 === 0 ? awning : palette.awningWhite));
  }
  return parts;
}

/** A shop sign across the front: a coloured board with two bars of lettering, cables above. */
function shopSign(solid, face, width, variant) {
  const board = width - 0.3;
  return [
    faceBox(solid, face, [0, 3.4, 0.02], [board, 0.7, 0.04], SIGNS[variant % SIGNS.length]),
    faceBox(solid, face, [0, 3.5, 0.042], [board * 0.7, 0.16, 0.006], palette.signText),
    faceBox(solid, face, [0, 3.27, 0.042], [board * 0.45, 0.09, 0.006], palette.signText),
    faceBox(solid, face, [0, 3.85, 0.03], [width, 0.05, 0.03], palette.cable),
    faceBox(solid, face, [0, 3.94, 0.03], [width, 0.035, 0.03], palette.cable),
  ];
}

/** Upper floor of a tall house: balcony door, window, an air-conditioner and a flush railing. */
function balcony(solid, face, width, topY, variant) {
  const doorH = topY - UPPER_Y, mid = (UPPER_Y + topY) / 2;
  const parts = [
    faceBox(solid, face, [-width / 4, mid, 0.01], [0.9, doorH, 0.02], palette.windowFrame),
    faceBox(solid, face, [-width / 4, mid, 0.02], [0.75, doorH - 0.12, 0.02], palette.glass),
    faceBox(solid, face, [width / 4, mid + 0.1, 0.01], [1, 0.8, 0.02], palette.windowFrame),
    faceBox(solid, face, [width / 4, mid + 0.1, 0.02], [0.85, 0.66, 0.02], palette.glass),
    faceBox(solid, face, [0, UPPER_Y + 0.9, 0.035], [width - 0.3, 0.05, 0.02], palette.metal),
  ];
  for (let u = -width / 2 + 0.3; u <= width / 2 - 0.25; u += 0.3) {
    parts.push(faceBox(solid, face, [u, UPPER_Y + 0.45, 0.035], [0.03, 0.9, 0.02], palette.metal));
  }
  if (variant % 3 === 0) {
    parts.push(faceBox(solid, face, [0, UPPER_Y + 0.35, W / 2], [0.5, 0.35, W], palette.windowFrame));
  }
  return parts;
}

/** A narrow shop-house: shop on the street, sign, upper floor, coping round every open face. */
function shopHouse(solid, solids, dims) {
  const hash = hashOf(solid.id);
  const heightM = solid.halfExtentsM[1] * 2;
  const parts = massParts(solid, PLASTER[hash % PLASTER.length]);
  for (const face of sideFaces(solid)) {
    for (const [u0, u1] of openStretches(solid, face, solids, dims)) {
      const width = u1 - u0, mid = (u0 + u1) / 2;
      parts.push(faceBox(solid, face, [mid, heightM - 0.15, W / 2], [width, 0.3, W], palette.coping));
      parts.push(faceBox(solid, face, [mid, 0.2, 0.012], [width, 0.4, 0.024], palette.grime));
    }
  }
  const front = streetFace(solid);
  const width = 2 * front.halfU, topY = heightM - 0.35;
  parts.push(...shopFront(solid, front, width, hash), ...shopSign(solid, front, width, hash >> 2));
  if (topY - UPPER_Y >= 1) parts.push(...balcony(solid, front, width, topY, hash >> 4));
  else if (topY - UPPER_Y >= 0.6) {
    const y = (UPPER_Y + topY) / 2;
    parts.push(faceBox(solid, front, [0, y, 0.01], [1.2, 0.6, 0.02], palette.windowFrame));
    parts.push(faceBox(solid, front, [0, y, 0.02], [1.05, 0.48, 0.02], palette.glass));
  }
  return parts;
}

/** The school: two rows of classroom windows and a name board facing the yard. */
function school(solid, solids, dims) {
  const heightM = solid.halfExtentsM[1] * 2;
  const parts = massParts(solid, palette.plasterYellow);
  const front = streetFace(solid);
  for (const face of sideFaces(solid)) {
    for (const [u0, u1] of openStretches(solid, face, solids, dims)) {
      parts.push(faceBox(solid, face, [(u0 + u1) / 2, heightM - 0.15, W / 2], [u1 - u0, 0.3, W],
        palette.coping));
    }
  }
  for (const y of [1.6, 4.1]) {
    for (let u = -front.halfU + 1.4; u <= front.halfU - 1.2; u += 2.2) {
      parts.push(faceBox(solid, front, [u, y, 0.01], [1.4, 1.2, 0.02], palette.windowFrame));
      parts.push(faceBox(solid, front, [u, y, 0.02], [1.25, 1.05, 0.02], palette.glass));
    }
  }
  parts.push(faceBox(solid, front, [0, 2.85, 0.03], [2 * front.halfU - 0.4, 0.12, 0.03], palette.coping));
  parts.push(faceBox(solid, front, [0, 5.15, 0.02], [5, 0.5, 0.04], palette.signRed));
  parts.push(faceBox(solid, front, [0, 5.15, 0.042], [3.6, 0.16, 0.006], palette.signText));
  return parts;
}

const building = (solid, solids, dims) =>
  (solid.id.includes('school') ? school : shopHouse)(solid, solids, dims);

/** Concrete curb, painted yellow and black for 3 m either side of the zebra crossing. */
function curb(solid) {
  const parts = massParts(solid, palette.kerb);
  const face = streetFace(solid);
  const heightM = solid.halfExtentsM[1] * 2;
  const from = twoWayCrossings.zebraX - twoWayCrossings.zebraHalfWidthM - 3 - solid.centerM[0];
  const count = Math.round((2 * twoWayCrossings.zebraHalfWidthM + 6) / 0.5);
  for (let i = 0; i < count; i++) {
    parts.push(faceBox(solid, face, [from + (i + 0.5) * 0.5, heightM / 2, 0.004], [0.5, heightM, 0.008],
      i % 2 === 0 ? palette.kerbPaint : palette.trim));
  }
  return parts;
}

/** Green steel railing: plastered plinth, posts at both ends and about every 2.5 m, rails, bars. */
function fence(solid) {
  const [hx, hy, hz] = solid.halfExtentsM;
  const heightM = 2 * hy, plinth = 0.5;
  const parts = [localBox(solid, [0, plinth / 2, 0], [2 * hx, plinth, 2 * hz], palette.plasterCream)];
  const posts = Math.max(1, Math.round(2 * hx / 2.5));
  for (let i = 0; i <= posts; i++) {
    parts.push(localBox(solid, [-hx + 0.1 + i * (2 * hx - 0.2) / posts, (plinth + heightM) / 2, 0],
      [0.2, heightM - plinth, 2 * hz], palette.plasterCream));
  }
  parts.push(localBox(solid, [0, heightM - 0.04, 0], [2 * hx, 0.08, 0.08], palette.fenceGreen));
  parts.push(localBox(solid, [0, plinth + 0.12, 0], [2 * hx, 0.05, 0.05], palette.fenceGreen));
  for (let x = -hx + 0.3; x < hx - 0.2; x += 0.16) {
    parts.push(localBox(solid, [x, (plinth + heightM) / 2, 0], [0.025, heightM - plinth, 0.025],
      palette.fenceGreen));
  }
  return parts;
}

/** Tiled sidewalks, tactile strips at the crossings, the school yard and asphalt patches. */
function streetSurface(dims) {
  const [dimX] = dims;
  const parts = [];
  const width = SIDEWALK.outer - SIDEWALK.inner;
  for (const side of [-1, 1]) {
    const z = side * (SIDEWALK.inner + SIDEWALK.outer) / 2;
    parts.push(flat(0, z, dimX, width, palette.sidewalkTile));
    for (let x = -dimX / 2 + 0.6; x < dimX / 2; x += 0.6) {
      parts.push(flat(x, z, 0.03, width, palette.tileJoint, 0.003));
    }
    for (let i = 1; i < 5; i++) {
      parts.push(flat(0, side * (SIDEWALK.inner + i * width / 5), dimX, 0.03, palette.tileJoint, 0.003));
    }
    // Tactile paving where pedestrians step off at both crossings.
    for (const x of [twoWayCrossings.zebraX, twoWayCrossings.midBlockX]) {
      parts.push(flat(x, side * (SIDEWALK.inner + 0.35), 2.4, 0.6, palette.tactile, 0.004));
    }
  }
  // The school yard behind the railing.
  parts.push(flat(16.75, -8.85, 25.5, 4.3, palette.yardConcrete));
  // Asphalt repairs and two manhole covers.
  for (const [x, z, sx, sz] of [[-20, -1.2, 2.4, 1.1], [3, 1.1, 1.6, 0.9], [24, -0.8, 1.8, 1.4]]) {
    parts.push(flat(x, z, sx, sz, palette.asphaltPatch));
  }
  for (const [x, z] of [[-8, -1.6], [12, 1.5]]) {
    parts.push(flat(x, z, 0.7, 0.7, palette.metal, 0.003));
  }
  return parts;
}

/** Yellow dashed centre line (broken at the zebra), the zebra and the two parking gaps. */
function roadMarkings(layout, dims) {
  const [dimX] = dims;
  const { zebraX, zebraHalfWidthM } = twoWayCrossings;
  const parts = [];
  for (let x = -dimX / 2 + 1.5; x + 2 <= dimX / 2 - 0.5; x += 5) {
    if (x + 2 > zebraX - zebraHalfWidthM - 1 && x < zebraX + zebraHalfWidthM + 1) continue;
    parts.push(flat(x + 1, 0, 2, 0.15, palette.roadYellow, 0.006));
  }
  for (let z = -2.5; z <= 2.5; z += 1) {
    parts.push(flat(zebraX, z, 2 * zebraHalfWidthM, 0.5, palette.roadWhite, 0.006));
  }
  for (const spot of layout.parkingSpots) parts.push(...regionOutline(spot, palette.roadWhite));
  return parts;
}

/**
 * Authors the two-way street under `root`: Ground, StreetSurface, ParkingMarkings, WallsAndCurbs
 * (one merged mesh per art class, then PropTemplates) and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean }} [options]
 */
export function authorTwoWay({ root, addNode, addMesh, box }, layout, { pedestrians = true } = {}) {
  const dims = environmentDimensions[layout.id];
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.asphalt);
  addMesh('StreetSurface', root, mergeChecked('StreetSurface', streetSurface(dims)),
    palette.sidewalkTile);
  const markings = addNode('ParkingMarkings', root);
  addMesh('RoadMarkings', markings, mergeChecked('RoadMarkings', roadMarkings(layout, dims)),
    palette.roadWhite);
  const walls = addNode('WallsAndCurbs', root);
  const draw = { building, curb, fence };
  const arts = [...new Set(layout.solids.map(({ art }) => art))].sort();
  for (const art of arts) {
    if (!draw[art]) throw new RangeError(`two-way: no drawing for art class ${art}`);
    const parts = layout.solids.filter((solid) => solid.art === art)
      .flatMap((solid) => draw[art](solid, layout.solids, dims));
    addMesh(solidsMeshName(art), walls, mergeChecked(solidsMeshName(art), parts), palette.concrete);
  }
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
