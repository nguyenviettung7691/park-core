// SPDX-License-Identifier: CC-BY-NC-4.0
import { facesGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import { oneWayStreet } from '../../src/world/maps/oneWay.ts';
import {
  DECOR_MAX_M, blob, hashOf, mergeChecked, panelBox, sideFaces, solidsMeshName,
} from './layout-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';
import { balcony, shopFront, shopSign, UPPER_Y } from './shop-houses.mjs';
import {
  block, boardFrame, frameOf, lettering, rect, recess, stackedLettering, wallAround,
} from './wall-art.mjs';

// Original low-poly one-way Vietnamese shopping street (issue #117). Shop-houses with open, lit
// shops, painted signs, awnings and balconies line the main street; the streets round the block
// have plain house walls. Every shop name is a plain trade word ("tap hoa", "pho bo"), made up for
// this map. What stands on a solid stays inside its collider box + DECOR_MAX_M; awnings, balconies,
// hanging signs, sign plates, lamps and cables leave theirs only above HEADROOM_M, over every car.
//
// Every mesh costs a draw call wherever the driver looks, and five actors in a storm leave room for
// few: street furniture of every art class is one mesh, parts over head height join what they hang
// from, the roofs and the school out of reach behind the houses join StreetSurface, and
// `LampsAndShopsLit` holds the unlit parts (lamp faces, hanging signs, shop insides), which look lit
// at night and add no light.

const W = DECOR_MAX_M;
/** The art classes drawn together as `FurnitureSolids`. */
const FURNITURE = ['bin', 'cafe', 'pole', 'sign', 'stall', 'wall'];
/** Nothing that leaves its solid hangs lower than this. */
const HEADROOM_M = 2.2;

const PLASTER = [palette.plasterYellow, palette.plasterCream, palette.plasterMint, palette.plasterRose,
  palette.plasterSky, palette.plasterCream, palette.plasterOchre];
const ROOFS = [palette.roofRed, palette.roofGrey, palette.roofTin, palette.roofGrey, palette.roofRed];
const AWNINGS = [palette.awningRed, palette.awningGreen, palette.awningBlue, palette.awningOrange];
const SHOP_WALLS = [palette.shopWall, palette.shopWallGreen, palette.shopWallBlue];
const DOORS = [palette.doorWood, palette.gateMetal, palette.shutter, palette.signBlue];
const GOODS = [palette.signRed, palette.signYellow, palette.can, palette.leaf, palette.paper,
  palette.awningOrange, palette.flowerPink];
/** Board and letter colours of the shop signs. */
const SIGNS = {
  red: [palette.signRed, palette.flagYellow],
  blue: [palette.signBlue, palette.trafficWhite],
  green: [palette.signGreen, palette.trafficWhite],
  yellow: [palette.signYellow, palette.signRed],
  white: [palette.signWhite, palette.signRed],
  cream: [palette.signWhite, palette.signBlue],
  orange: [palette.signOrange, palette.trafficWhite],
};
/** Shops: the name on the board, the short word on the hanging sign, colours and kind of front. */
const SHOPS = [
  ['TẠP HÓA', null, 'red', 'goods'], ['THỜI TRANG', 'ÁO', 'white', 'window'],
  ['SỬA XE MÁY', null, 'blue', 'goods'], ['NHÀ THUỐC', 'THUỐC', 'green', 'window'],
  ['HOA TƯƠI', 'HOA', 'cream', 'goods'], ['GIÀY DÉP', 'GIÀY', 'orange', 'goods'],
  [null, null, 'white', 'shutter'], ['VẢI LỤA', 'VẢI', 'red', 'goods'],
  ['CẮT TÓC', null, 'blue', 'window'], ['ĐIỆN NƯỚC', null, 'yellow', 'goods'],
  ['SÁCH CŨ', 'SÁCH', 'green', 'goods'], ['MAY ĐO', null, 'white', 'window'],
  ['TRÁI CÂY', null, 'orange', 'goods'], ['KÍNH MẮT', 'KÍNH', 'cream', 'window'],
  [null, null, 'white', 'shutter'], ['ĐỒ GỖ', null, 'yellow', 'goods'],
  ['GIẶT LÀ', null, 'blue', 'window'], ['BÁNH KẸO', 'BÁNH', 'red', 'goods'],
];
/** Behind the pavement tables. */
const EATERIES = [
  ['PHỞ BÒ', 'PHỞ', 'red', 'food'], ['CÀ PHÊ', 'CÀ PHÊ', 'green', 'food'],
  ['BÚN CHẢ', 'BÚN', 'yellow', 'food'], ['TRÀ ĐÁ', 'TRÀ', 'cream', 'food'],
  ['CƠM TẤM', 'CƠM', 'orange', 'food'], ['BÁNH MÌ', 'BÁNH MÌ', 'red', 'food'],
];

/** A flat patch on the ground over x0..x1, z0..z1. */
const ground = ([x0, x1], [z0, z1], y, color) =>
  ({ color, points: [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]] });

/** The top and all four sides of a box over x0..x1, z0..z1. */
const boxFaces = ([x0, x1], [y0, y1], [z0, z1], color, topColor = color) => [
  ...block(boardFrame((x0 + x1) / 2, z0, 2, 1), [(x0 - x1) / 2, (x1 - x0) / 2], [y0, y1], [0, z1 - z0], color)
    .map((face, i) => (i === 1 ? { ...face, color: topColor } : face)),
  rect(boardFrame((x0 + x1) / 2, z0, 2, -1), [(x0 - x1) / 2, (x1 - x0) / 2], [y0, y1], 0, color),
];

/** A solid's x, y and z ranges. */
const rangesOf = ({ centerM, halfExtentsM }) =>
  centerM.map((center, axis) => [center - halfExtentsM[axis], center + halfExtentsM[axis]]);
const solidFaces = (solid, color, topColor) => boxFaces(...rangesOf(solid), color, topColor);

/** The street side of a solid beside the main street. */
const streetFrame = (solid) => frameOf(solid, 0, solid.centerM[0] > 0 ? -1 : 1);

// --- Ground, pavements and paint -------------------------------------------------------------

const Y = { patch: 0.006, tile: 0.01, joint: 0.014, paint: 0.014 };
const TILE_M = 1.2;

/** Pavements as x and z ranges; the kerbs lie between them and the road. */
function pavements([dimX, , dimZ]) {
  const { exitStreetZ, returnStreetZ } = oneWayStreet;
  const [endX, endZ] = [Math.min(31, dimX / 2), dimZ / 2];
  const [north, south] = [exitStreetZ[0] - 0.3, returnStreetZ[1] + 0.3];
  return [
    [[-8, -4.35], [-endZ, endZ]],
    [[4.35, 8], [-endZ, north]], [[8, 29.3], [-42, north]],
    [[4.35, 8], [exitStreetZ[1] + 0.3, returnStreetZ[0] - 0.3]],
    [[8, 23.7], [exitStreetZ[1] + 0.3, -33]], [[8, 23.7], [34, returnStreetZ[0] - 0.3]],
    [[22, 23.7], [-33, 34]],
    [[29.3, endX], [-42, 43]],
    [[4.35, 8], [south, endZ]], [[8, 29.3], [south, 43]],
  ];
}

/** A round cover in the road. */
const manhole = (x, z, r, y, color) => ({ color, points: Array.from({ length: 10 }, (_, i) =>
  [x + Math.cos(i * Math.PI / 5) * r, y, z - Math.sin(i * Math.PI / 5) * r]) });

/** Tiled pavements, tree beds, concrete gutters, drain covers and asphalt repairs. */
function streetSurface(layout, dims) {
  const { kerbX, zebraZ, exitStreetZ, returnStreetZ, backLaneX } = oneWayStreet;
  const faces = [];
  for (const [[x0, x1], [z0, z1]] of pavements(dims)) {
    faces.push(ground([x0, x1], [z0, z1], Y.tile, palette.sidewalkTile));
    for (let x = x0 + TILE_M; x < x1 - 0.1; x += TILE_M) {
      faces.push(ground([x - 0.015, x + 0.015], [z0, z1], Y.joint, palette.tileJoint));
    }
    for (let z = z0 + TILE_M; z < z1 - 0.1; z += TILE_M) {
      faces.push(ground([x0, x1], [z - 0.015, z + 0.015], Y.joint, palette.tileJoint));
    }
  }
  // Tactile paving where the zebra meets the pavements.
  for (const side of [-1, 1]) {
    const xs = [side * 4.4, side * 5].sort((a, b) => a - b);
    faces.push(ground(xs, [zebraZ - 1.5, zebraZ + 1.5], Y.joint + 0.003, palette.tactile));
  }
  for (const { centerM: [x, , z] } of layout.solids.filter(({ art }) => art === 'tree-trunk')) {
    faces.push(ground([x - 0.32, x + 0.55], [z - 0.55, z + 0.55], Y.joint + 0.003, palette.edgeStone));
    faces.push(ground([x - 0.24, x + 0.47], [z - 0.47, z + 0.47], Y.joint + 0.007, palette.soil));
  }
  // Concrete gutters along the main street, open at the side-street mouths.
  const endZ = dims[2] / 2;
  faces.push(ground([-kerbX, -kerbX + 0.3], [-endZ, endZ], Y.patch, palette.gutter));
  for (const zs of [[-endZ, exitStreetZ[0]], [exitStreetZ[1], returnStreetZ[0]], [returnStreetZ[1], endZ]]) {
    faces.push(ground([kerbX - 0.3, kerbX], zs, Y.patch, palette.gutter));
  }
  const drain = (x, z, alongX) => {
    const [hx, hz] = alongX ? [0.35, 0.2] : [0.2, 0.35];
    faces.push(ground([x - hx, x + hx], [z - hz, z + hz], Y.tile, palette.trim));
    for (const t of [-0.6, -0.2, 0.2, 0.6]) {
      faces.push(alongX
        ? ground([x + t * hx - 0.03, x + t * hx + 0.03], [z - hz, z + hz], Y.joint, palette.metal)
        : ground([x - hx, x + hx], [z + t * hz - 0.03, z + t * hz + 0.03], Y.joint, palette.metal));
    }
  };
  for (const z of [-46, -22, 4.6, 14, 31, 48]) {
    drain(-kerbX + 0.22, z, false);
    drain(kerbX - 0.22, z, false);
  }
  for (const z of [-20, 5, 30]) drain(backLaneX[0] + 0.22, z, false);
  drain(14, exitStreetZ[1] - 0.22, true);
  drain(14, returnStreetZ[0] + 0.22, true);
  for (const [x, z, sx, sz] of [[-2.4, -12, 1.6, 3], [0.6, 12, 1.3, 2.2], [-3, 26, 1.1, 2.6], [0.9, -48, 1.5, 2.4],
    [27.4, -12, 1.4, 3.2], [25.4, 14, 1.2, 2.4], [18, -38.6, 2.6, 1.2], [9, 39.4, 2.8, 1.3]]) {
    faces.push(ground([x - sx / 2, x + sx / 2], [z - sz / 2, z + sz / 2], Y.patch, palette.asphaltPatch));
  }
  for (const [x, z] of [[-2, 1.5], [-1.9, 37], [0.9, -20.5], [26.9, 3]]) {
    faces.push(manhole(x, z, 0.36, Y.tile, palette.cable), manhole(x, z, 0.31, Y.joint, palette.gutter));
  }
  return faces;
}

const { leftLaneX, rightLaneX, exitStreetZ, returnStreetZ, backLaneX } = oneWayStreet;
const middle = ([from, to]) => (from + to) / 2;
/**
 * Painted arrows, one every 25 m in each lane. Yaw 0 points along -Z and turns left as it grows,
 * like a car's. `turn`: straight on, with a branch to the right for the exit side street, or right
 * only at the last arrow before each corner of the loop.
 */
export const oneWayArrows = [
  ...[leftLaneX, rightLaneX].flatMap((x) => [56, 31, 6, -19, -44].map((z) =>
    ({ x, z, yawRad: 0, turn: x === rightLaneX && z === -19 ? 'ahead-right' : 'ahead' }))),
  { x: 14, z: middle(exitStreetZ), yawRad: -Math.PI / 2, turn: 'right' },
  ...[-25, 0, 25].map((z) => ({ x: middle(backLaneX), z, yawRad: Math.PI, turn: z === 25 ? 'right' : 'ahead' })),
  { x: 14, z: middle(returnStreetZ), yawRad: Math.PI / 2, turn: 'right' },
];

/** An arrow 4 m long, centred on its point. */
function arrow({ x, z, yawRad, turn }) {
  const [cos, sin] = [Math.cos(yawRad), Math.sin(yawRad)];
  // (r, f): metres right of and ahead of the middle, as the driver sees it.
  const at = ([r, f]) => [x + r * cos - f * sin, Y.paint, z - r * sin - f * cos];
  const shape = (...points) => ({ color: palette.roadWhite, points: points.map(at) });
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

/** Painted outline of a bay, open where the kerb closes it. */
function bay({ centerM: [x, , z], halfWidthM: hw, halfLengthM: hl }) {
  const line = 0.05;
  return [
    ground([x - hw - line, x - hw + line], [z - hl - line, z + hl + line], Y.paint, palette.roadWhite),
    ...[-hl, hl].map((end) =>
      ground([x - hw + line, x + hw], [z + end - line, z + end + line], Y.paint, palette.roadWhite)),
  ];
}

const inLessonArea = ({ centerM: [, , z] }) => z > oneWayStreet.lessonZ[0] && z < oneWayStreet.lessonZ[1];

/** The dashed lane line (broken at the zebra), the lane arrows, the zebra and the outer bays. */
function roadMarkings(layout, [, , dimZ]) {
  const { laneLineX, zebraZ, zebraHalfWidthM, kerbX } = oneWayStreet;
  const faces = oneWayArrows.flatMap(arrow);
  for (let z = -dimZ / 2 + 1; z + 2 < dimZ / 2; z += 5) {
    if (z + 2 > zebraZ - zebraHalfWidthM - 1 && z < zebraZ + zebraHalfWidthM + 1) continue;
    faces.push(ground([laneLineX - 0.075, laneLineX + 0.075], [z, z + 2], Y.paint, palette.roadWhite));
  }
  for (let x = -kerbX + 0.45; x + 0.45 < kerbX; x += 0.9) {
    faces.push(ground([x, x + 0.45], [zebraZ - zebraHalfWidthM, zebraZ + zebraHalfWidthM], Y.paint,
      palette.roadWhite));
  }
  return [...faces, ...layout.parkingSpots.filter((spot) => !inLessonArea(spot)).flatMap(bay)];
}

/** Concrete kerb, painted yellow and black for 3 m either side of the zebra. */
function curb(solid) {
  const [[x0, x1], [y0, y1], [z0, z1]] = rangesOf(solid);
  const faces = solidFaces(solid, palette.kerb);
  const { zebraZ, zebraHalfWidthM, kerbX } = oneWayStreet;
  const reach = zebraHalfWidthM + 3;
  if (Math.min(Math.abs(x0), Math.abs(x1)) > kerbX || z0 > zebraZ - reach || z1 < zebraZ + reach) return faces;
  const front = streetFrame(solid);
  for (let i = 0; i < 2 * reach; i++) {
    const z = zebraZ - reach + i;
    const color = i % 2 === 0 ? palette.kerbPaint : palette.trim;
    const s = [front.at(0, 0, 0)[2] - z, front.at(0, 0, 0)[2] - z - 1].map((d) => (x0 > 0 ? -d : d));
    faces.push(rect(front, s.sort((a, b) => a - b), [y0, y1], 0.008, color),
      ground([x0, x1], [z, z + 1], y1 + 0.008, color));
  }
  return faces;
}

// --- Houses ----------------------------------------------------------------------------------

/** A window with a sill: dark panes, or lit ones when `lit` is there to collect them. */
function windowAt(frame, s, [y0, y1], widthM, solidParts, lit) {
  const h = widthM / 2;
  solidParts.push(rect(frame, [s - h, s + h], [y0, y1], 0.015, palette.windowFrame));
  for (const side of [-1, 1]) {
    const pane = [s + side * (h / 2) - h / 2 + 0.05, s + side * (h / 2) + h / 2 - 0.05];
    (lit ?? solidParts).push(rect(frame, pane, [y0 + 0.07, y1 - 0.07], 0.03,
      lit ? palette.windowWarm : palette.glass));
  }
  solidParts.push(...block(frame, [s - h - 0.06, s + h + 0.06], [y0 - 0.08, y0], [0, W], palette.coping));
}

/** What stands in an open shop: shelves of goods, a food counter and tables, or a dressed window. */
function shopInside(frame, kind, [s0, s1], depthM, variant) {
  const faces = [];
  const width = s1 - s0, mid = (s0 + s1) / 2, back = -depthM;
  const pick = (i) => GOODS[(variant + i * 3 + (i >> 2)) % GOODS.length];
  // A tube lamp under the ceiling.
  faces.push(...block(frame, [mid - width * 0.3, mid + width * 0.3], [2.5, 2.6], [back + 0.45, back + 0.6],
    palette.trafficWhite));
  if (kind === 'goods') {
    const items = Math.max(4, Math.round(width / 0.62));
    for (const [row, y] of [0.45, 1.05, 1.65].entries()) {
      faces.push(rect(frame, [s0 + 0.08, s1 - 0.08], [y - 0.06, y], back + 0.32, palette.shelf));
      for (let i = 0; i < items; i++) {
        const step = (width - 0.2) / items, s = s0 + 0.1 + i * step;
        const tall = 0.24 + ((variant + i * 5 + row * 3) % 4) * 0.06;
        faces.push(rect(frame, [s + 0.03, s + step - 0.03], [y, y + tall], back + 0.3, pick(i + row * 5)));
      }
    }
    // Crates by the door.
    for (const [i, side] of [-1, 1].entries()) {
      const at = mid + side * (width / 2 - 0.5);
      faces.push(...block(frame, [at - 0.4, at + 0.4], [0.13, 0.62], [-0.6, -0.08], palette.goods),
        rect(frame, [at - 0.33, at + 0.33], [0.4, 0.74], -0.3, pick(i + 11)));
    }
  } else if (kind === 'food') {
    faces.push(
      ...block(frame, [s0 + 0.15, mid + 0.1], [0.13, 1.05], [-0.75, -0.2], palette.signRed),
      ...block(frame, [s0 + 0.2, mid], [1.05, 1.5], [-0.7, -0.3], palette.glass),
      rect(frame, [s0 + 0.28, mid - 0.08], [1.1, 1.3], -0.29, palette.awningOrange),
      rect(frame, [mid + 0.2, s1 - 0.2], [1.45, 2.15], back + 0.03, palette.gateMetal),
    );
    for (const y of [1.6, 1.78, 1.96]) {
      faces.push(rect(frame, [mid + 0.32, s1 - 0.45], [y, y + 0.06], back + 0.05, palette.signText));
    }
    const table = (mid + 0.2 + s1) / 2;
    faces.push(...block(frame, [table - 0.35, table + 0.35], [0.66, 0.74], [-1, -0.4], palette.metal));
    for (const side of [-1, 1]) {
      faces.push(...block(frame, [table + side * 0.5 - 0.13, table + side * 0.5 + 0.13], [0.13, 0.45],
        [-0.85, -0.6], palette.stoolBlue));
    }
  } else {
    // Clothes on stands behind the glazing bars, on a plinth.
    faces.push(...block(frame, [s0, s1], [0.13, 0.5], [back, -0.12], palette.shelf));
    const shown = 4;
    for (let i = 0; i < shown; i++) {
      const s = s0 + (i + 0.5) * width / shown, w = -0.3, color = pick(i * 2);
      const at = (r, y) => frame.at(s + r, y, w);
      faces.push({ color, points: [at(-0.26, 0.65), at(0.26, 0.65), at(0.14, 1.3), at(-0.14, 1.3)] },
        { color, points: [at(-0.14, 1.3), at(0.14, 1.3), at(0.2, 1.75), at(-0.2, 1.75)] },
        rect(frame, [s - 0.07, s + 0.07], [1.79, 1.99], w, palette.plasterOchre));
    }
  }
  return faces;
}

/** A sloped striped awning over a shop, from the wall out to 1.1 m. */
function awning(frame, [s0, s1], color) {
  const { at } = frame, out = 1.1;
  const stripes = Math.max(4, Math.round((s1 - s0) / 0.55)), step = (s1 - s0) / stripes;
  const faces = [];
  for (let i = 0; i < stripes; i++) {
    const [a, b] = [s0 + i * step, s0 + (i + 1) * step];
    const stripe = i % 2 === 0 ? color : palette.awningWhite;
    faces.push({ color: stripe, points: [at(a, 2.52, out), at(b, 2.52, out), at(b, 2.98, 0), at(a, 2.98, 0)] },
      rect(frame, [a, b], [2.34, 2.52], out, stripe));
  }
  for (const s of [s0, s1]) {
    const points = [at(s, 2.52, 0), at(s, 2.52, out), at(s, 2.98, 0)];
    faces.push({ color, points: s === s0 ? points : points.reverse() });
  }
  return faces;
}

/** A balcony 0.8 m over the pavement with a barred railing and pot plants. */
function hangingBalcony(frame, [s0, s1], variant) {
  const out = 0.8, floor = 3.98, top = floor + 0.95;
  const color = [palette.gateMetal, palette.metal, palette.trafficWhite][variant % 3];
  const faces = block(frame, [s0, s1], [floor - 0.14, floor], [0, out], palette.coping);
  for (const y of [top, floor + 0.12]) {
    faces.push(rect(frame, [s0, s1], [y - 0.05, y], out - 0.03, color));
    for (const [s, sign] of [[s0, -1], [s1, 1]]) faces.push(sideRect(frame, s, sign, [0, out - 0.03], [y - 0.05, y], color));
  }
  const bars = Math.round((s1 - s0) / 0.32);
  for (let i = 0; i <= bars; i++) {
    const s = s0 + 0.015 + i * (s1 - s0 - 0.03) / bars;
    faces.push(rect(frame, [s - 0.015, s + 0.015], [floor, top], out - 0.035, color));
  }
  for (const [s, sign] of [[s0, -1], [s1, 1]]) {
    for (const w of [0.2, 0.42]) faces.push(sideRect(frame, s, sign, [w - 0.015, w + 0.015], [floor, top], color));
  }
  for (const t of variant % 2 ? [0.2, 0.36] : [0.72]) {
    const s = s0 + t * (s1 - s0);
    faces.push(...block(frame, [s - 0.13, s + 0.13], [floor, floor + 0.28], [0.4, 0.66], palette.pot),
      ...block(frame, [s - 0.24, s + 0.24], [floor + 0.28, floor + 0.75], [0.3, 0.74], palette.leaf));
  }
  return faces;
}

/** An upright rectangle square to the wall at `s`, facing along it (`sign` +1: to the right). */
function sideRect({ at }, s, sign, [w0, w1], [y0, y1], color) {
  const points = [at(s, y0, w1), at(s, y0, w0), at(s, y1, w0), at(s, y1, w1)];
  return { color, points: sign > 0 ? points : points.reverse() };
}

/** A lit box sign standing out from the wall, read by drivers coming up the street and going away. */
function hangingSign(frame, s, text, [board, ink], lit, overhead) {
  const word = text.replace(' ', '');
  const step = 0.36, bottom = 3.9, top = bottom + word.length * step + 0.16;
  lit.push(...block(frame, [s - 0.05, s + 0.05], [bottom, top], [0.14, 0.74], board),
    backOfSign(frame, s, [bottom, top], 0.14, board));
  const [x, , z] = frame.at(s, 0, 0.44);
  for (const sign of [1, -1]) {
    lit.push(...stackedLettering(boardFrame(x, z, 2, sign), word, 0, top - 0.06, step, 0.22, 0.056, ink));
  }
  for (const y of [bottom + 0.2, top - 0.2]) {
    overhead.push(...block(frame, [s - 0.02, s + 0.02], [y - 0.02, y + 0.02], [0, 0.14], palette.metal));
  }
}

/** The side of a hanging sign towards the wall. */
const backOfSign = ({ at }, s, [y0, y1], w, color) =>
  ({ color, points: [at(s + 0.05, y0, w), at(s - 0.05, y0, w), at(s - 0.05, y1, w), at(s + 0.05, y1, w)] });

/** The national flag on a short pole over a shop front. */
function flag(frame, s) {
  const y = 3.9, faces = [];
  const [x, , z] = frame.at(s, 0, 0);
  const [ox, , oz] = frame.at(s, 0, 1);
  const [dx, dz] = [ox - x, oz - z];
  const tip = [x + dx * 0.95, y + 1.0, z + dz * 0.95];
  faces.push(...ribbon([x, y, z], tip, 0.035, palette.polePale));
  // The cloth hangs from the pole, square to the street, so that drivers see it.
  const at = (u, v) => [x + dx * (0.35 + 0.6 * u), y + 0.33 + 0.66 * u - 0.75 * v, z + dz * (0.35 + 0.6 * u)];
  faces.push({ color: palette.flagRed, points: [at(0, 1), at(1, 1), at(1, 0), at(0, 0)] });
  for (const side of [-0.012, 0.012]) {
    const star = Array.from({ length: 10 }, (_, i) => {
      const angle = Math.PI * i / 5, r = i % 2 === 0 ? 0.17 : 0.07;
      const [px, py, pz] = at(0.5, 0.5);
      return [px + dx * Math.sin(angle) * r, py + Math.cos(angle) * r, pz + dz * Math.sin(angle) * r + side];
    });
    const center = at(0.5, 0.5).map((value, axis) => value + (axis === 2 ? side : 0));
    for (let i = 0; i < 10; i += 2) {
      faces.push({ color: palette.flagYellow, points: [center, star[(i + 9) % 10], star[i], star[i + 1]] });
    }
  }
  return faces;
}

/** Outside walls and roof of a house without the street front, which its caller draws. */
function houseShell(solid, front, color, roof) {
  const [xs, [, topM], zs] = rangesOf(solid);
  const others = sideFaces(solid).filter(({ axis, sign }) => axis !== front.axis || sign !== front.sign);
  return [
    { color: roof, points: [[xs[0], topM, zs[1]], [xs[1], topM, zs[1]], [xs[1], topM, zs[0]], [xs[0], topM, zs[0]]] },
    ...others.map(({ axis, sign, halfU }) => rect(frameOf(solid, axis, sign), [-halfU, halfU], [0, topM], 0, color)),
  ];
}

/** Coping along the top of a wall and grime along its foot. */
const copingAndGrime = (frame, topM, grime = true) => [
  ...block(frame, [-frame.half, frame.half], [topM - 0.28, topM], [0, W], palette.coping),
  ...grime ? [rect(frame, [-frame.half, frame.half], [0, 0.35], 0.01, palette.grime)] : [],
];

/** A small tin roof over a door, a sloped slab 0.08 m thick. */
export function doorCanopy({ at }, s, color) {
  const [s0, s1] = [s - 0.85, s + 0.85];
  const edge = (side) => ({ low: at(side, 2.34, 0.7), front: at(side, 2.42, 0.7), top: at(side, 2.7, 0),
    foot: at(side, 2.62, 0) });
  const [left, right] = [edge(s0), edge(s1)];
  return [
    [left.front, right.front, right.top, left.top],
    [left.low, right.low, right.front, left.front],
    [left.foot, right.foot, right.low, left.low],
    [left.foot, left.low, left.front, left.top],
    [right.low, right.foot, right.top, right.front],
  ].map((points) => ({ color, points }));
}

/** A plain house wall on the quieter streets: coping, one door and two windows. */
function plainWall(solid, axis, sign, variant, out, doorS = null) {
  const frame = frameOf(solid, axis, sign), topM = 2 * solid.halfExtentsM[1];
  const faces = copingAndGrime(frame, topM);
  const door = doorS ?? (variant % 2 ? -1 : 1) * frame.half * 0.45;
  const color = DOORS[variant % DOORS.length];
  faces.push(rect(frame, [door - 0.62, door + 0.62], [0, 2.3], 0.015, palette.windowFrame),
    rect(frame, [door - 0.52, door - 0.02], [0.05, 2.2], 0.03, color),
    rect(frame, [door + 0.02, door + 0.52], [0.05, 2.2], 0.03, color));
  if (variant % 2 === 0) out.overhead.push(...doorCanopy(frame, door, ROOFS[variant % ROOFS.length]));
  const other = door > 0 ? -1 : 1;
  const warm = variant % 3 === 0 ? out.lit : null;
  windowAt(frame, other * frame.half * 0.45, [1, 2.2], Math.min(1.5, frame.half * 0.7), faces, warm);
  windowAt(frame, door, [topM - 1.75, topM - 0.7], Math.min(1.5, frame.half * 0.7), faces, null);
  return faces;
}

/** Gable walls and rows on the side and back streets: [id pattern, axis, sign]. */
const PLAIN_WALLS = [
  [/block-w1$|block-e1$|house-s1$/, 2, -1], [/block-w16$|block-e10$|house-n4$/, 2, 1],
  [/block-e\d+$/, 0, 1], [/house-n[567]$/, 2, 1], [/house-s[567]$/, 2, -1], [/house-e\d+$/, 0, -1],
];
/** Doors the walkers of the back street come out of and go into, by z. */
const DOOR_Z = { 'roadside-block-e5': -3, 'roadside-block-e6': 3 };
const isShop = ({ id }) => /-(house-l\d+|block-w\d+|house-[ns][1-4])$/.test(id);

const hasBalcony = (solid) => 2 * solid.halfExtentsM[1] - UPPER_Y >= 2.3;

/** The shops in order along each side, an eatery wherever there are pavement tables. */
function assignShops(layout) {
  const cafes = layout.solids.filter(({ art }) => art === 'cafe');
  const taken = new Map();
  let eatery = 0;
  for (const side of [-1, 1]) {
    const row = layout.solids.filter((solid) => solid.art === 'building' && isShop(solid)
      && Math.sign(solid.centerM[0]) === side).sort((a, b) => b.centerM[2] - a.centerM[2]);
    row.forEach((solid, i) => {
      const [, , [z0, z1]] = rangesOf(solid);
      const tables = cafes.some(({ centerM: [x, , z] }) => Math.sign(x) === side && z > z0 && z < z1);
      // A driver comes from +Z: a hanging sign shows only past a neighbour without a balcony.
      const hidden = i > 0 && hasBalcony(row[i - 1]);
      taken.set(solid.id, { index: i, hidden, shop: tables
        ? EATERIES[eatery++ % EATERIES.length] : SHOPS[(i + (side > 0 ? 8 : 0)) % SHOPS.length] });
    });
  }
  return taken;
}

/** A shop-house on the main street. Past the south end of the drive its front is flat. */
function shopHouse(solid, { index, hidden, shop: [name, word, colors, kind] }, out) {
  const sign = solid.centerM[0] > 0 ? -1 : 1;
  const frame = frameOf(solid, 0, sign), face = sideFaces(solid).find((side) => side.axis === 0 && side.sign === sign);
  const width = 2 * frame.half, topM = 2 * solid.halfExtentsM[1], variant = hashOf(solid.id);
  const color = PLASTER[(index * 3 + (sign > 0 ? 0 : 1)) % PLASTER.length];
  const faces = houseShell(solid, { axis: 0, sign }, color, ROOFS[variant % ROOFS.length]);
  const boards = [];
  const [board, ink] = SIGNS[colors];
  const ends = [-frame.half, frame.half];
  const shopS = [-frame.half + 0.25, frame.half - 0.25];
  const flat = solid.centerM[2] > oneWayStreet.playZ[1];
  if (flat) {
    faces.push(...wallAround(frame, ends, [0, topM], [], color));
    boards.push(...shopFront(solid, face, width, variant, { draw: panelBox }));
  } else {
    const closed = kind === 'shutter';
    const depthM = closed ? 0.12 : kind === 'window' ? 0.9 : 1.7;
    const opening = { s: shopS, y: [0.12, 2.75] };
    faces.push(...wallAround(frame, ends, [0, topM], [opening], color),
      ...block(frame, ends, [0, 0.12], [0, W], palette.tile));
    if (closed) {
      faces.push(...recess(frame, opening, depthM, palette.shutter));
      for (let y = 0.3; y < 2.7; y += 0.2) {
        faces.push(rect(frame, shopS, [y, y + 0.04], -depthM + 0.01, palette.shutterSlat));
      }
    } else {
      out.lit.push(...recess(frame, opening, depthM, SHOP_WALLS[index % SHOP_WALLS.length], palette.shopFloor),
        ...shopInside(frame, kind, shopS, depthM, variant));
      if (kind === 'window') {
        const bars = 3;
        for (let i = 0; i <= bars; i++) {
          const s = shopS[0] + 0.04 + i * (shopS[1] - shopS[0] - 0.08) / bars;
          faces.push(rect(frame, [s - 0.04, s + 0.04], opening.y, 0.012, palette.windowFrame));
        }
        faces.push(rect(frame, shopS, [2.2, 2.28], 0.016, palette.windowFrame));
      }
      out.overhead.push(...awning(frame, [-frame.half + 0.12, frame.half - 0.12], AWNINGS[(index + (sign > 0 ? 0 : 2)) % AWNINGS.length]));
    }
  }
  if (name) {
    boards.push(...shopSign(solid, face, width, variant, { draw: (at, side, center, size, paint) =>
      panelBox(at, side, center, size, center[1] === 3.4 ? board : paint),
    lettering: [facesGeometry(lettering(frame, name, [0, 3.24], 0.32, width - 0.9, 0.049, ink))] }));
  }
  // Upper floors: a hanging balcony, a flush one, or a window where there is no height for either.
  const tall = hasBalcony(solid), topY = topM - 0.35;
  if (tall && !flat) {
    const door = { s: [-0.95, 0.95], y: [3.98, 6.1] };
    out.overhead.push(...hangingBalcony(frame, [-frame.half + 0.2, frame.half - 0.2], variant));
    faces.push(rect(frame, door.s, door.y, 0.012, palette.windowFrame));
    for (const side of [-1, 1]) {
      const s = [side * 0.45 - 0.38, side * 0.45 + 0.38];
      faces.push(rect(frame, s, [4.05, 5], 0.024, DOORS[index % DOORS.length]));
      (index % 2 ? out.lit : faces).push(rect(frame, s, [5.06, 6.02], 0.024,
        index % 2 ? palette.windowWarm : palette.glass));
    }
  } else if (topY - UPPER_Y >= 1) {
    boards.push(...balcony(solid, face, width, topY, variant, { draw: panelBox }));
  } else if (topY - UPPER_Y >= 0.6) {
    windowAt(frame, 0, [UPPER_Y + 0.05, topY - 0.05], 1.4, faces, null);
  }
  // Both hang at the end drivers come from; `-sign` is that end seen from the street.
  if (word && !flat && !hidden) {
    hangingSign(frame, -sign * (frame.half - 0.1), word, SIGNS[colors], out.lit, out.overhead);
  } else if (!flat && !hidden && index % 2 === 0) out.overhead.push(...flag(frame, -sign * (frame.half - 0.12)));
  if (index % 3 === 1 && !flat) {
    out.overhead.push(...airConditioner(frame, tall ? 1.5 : -frame.half + 0.7, tall ? 5.3 : 4.1));
  }
  if (index % 5 === 0) out.overhead.push(...waterTank(solid));
  faces.push(...copingAndGrime(frame, topM, flat));
  out.shared.push(...boards);
  return faces;
}

const airConditioner = (frame, s, y) => [
  ...block(frame, [s - 0.4, s + 0.4], [y, y + 0.52], [0.04, 0.36], palette.windowFrame),
  rect(frame, [s - 0.3, s + 0.12], [y + 0.07, y + 0.45], 0.365, palette.shutterSlat),
];

/** A steel water tank lying on a frame at the street end of the roof. */
function waterTank(solid) {
  const [[x0, x1], [, topM], [z0, z1]] = rangesOf(solid);
  const x = x0 > 0 ? x0 + 1.3 : x1 - 1.3, z = (z0 + z1) / 2, r = 0.42, half = 0.75;
  if (topM + 1.15 > environmentDimensions.roadside[1]) return [];
  const y = topM + 0.3 + r;
  const ring = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4) * r, Math.sin(i * Math.PI / 4) * r]);
  const end = (dz) => ring.map(([dx, dy]) => [x + dx, y + dy, z + dz]);
  const [near, far] = [end(half), end(-half)];
  return [
    { color: palette.waterTank, points: near }, { color: palette.waterTank, points: [...far].reverse() },
    ...ring.map((_, i) => {
      const j = (i + 1) % 8;
      return { color: palette.waterTank, points: [near[i], far[i], far[j], near[j]] };
    }),
    ...boxFaces([x - 0.3, x + 0.3], [topM, topM + 0.34], [z - 0.6, z + 0.6], palette.metal),
  ];
}

// --- Street furniture ------------------------------------------------------------------------

/** A thin strip between two points, as an upright and a level ribbon crossing. */
function ribbon(a, b, thickM, color) {
  const h = thickM / 2, length = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  const [nx, nz] = [-(b[2] - a[2]) / length * h, (b[0] - a[0]) / length * h];
  return [
    { color, points: [[a[0], a[1] - h, a[2]], [b[0], b[1] - h, b[2]], [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]]] },
    { color, points: [[a[0] - nx, a[1], a[2] - nz], [a[0] + nx, a[1], a[2] + nz], [b[0] + nx, b[1], b[2] + nz],
      [b[0] - nx, b[1], b[2] - nz]] },
  ];
}

/** A cable drooping between two points in three straight pieces. */
function cable(a, b, droopM, thickM) {
  const at = (t, drop) => a.map((value, axis) => value + (b[axis] - value) * t - (axis === 1 ? drop : 0));
  const points = [a, at(0.3, droopM), at(0.7, droopM), b];
  return points.slice(1).flatMap((to, i) => ribbon(points[i], to, thickM, palette.cable));
}

/**
 * Concrete power pole with a crossarm, meter boxes and a street lamp. The overhead view looks down
 * on all of it, so the arm and its cables stay off the kerb, and on the bay side the lamp hangs over
 * the pavement.
 */
function pole(solid, out) {
  const [x, , z] = solid.centerM;
  const side = x > 25 ? -1 : 1, away = Math.sign(x);
  const faces = solidFaces(solid, palette.polePale);
  const xs = (from, to) => [x + side * from, x + side * to].sort((a, b) => a - b);
  faces.push(
    ...boxFaces([x - away * 0.1, x + away * 1].sort((a, b) => a - b), [6.55, 6.66], [z - 0.05, z + 0.05], palette.metal),
    ...boxFaces([x - 0.24, x + 0.24], [2.5, 3.15], [z + 0.12, z + 0.32], palette.shutterSlat),
    ...ribbon([x, 5.6, z], [x + side * 1.5, 6.1, z], 0.07, palette.metal),
    ...boxFaces(xs(1.35, 2), [6.08, 6.18], [z - 0.14, z + 0.14], palette.shutterSlat),
  );
  out.lit.push(...boxFaces(xs(1.4, 1.95), [6.0, 6.08], [z - 0.11, z + 0.11], palette.light));
  return faces;
}

/** Cable bundles pole to pole along each row, across the street, and down to the houses. */
function cables(layout) {
  const poles = layout.solids.filter(({ art }) => art === 'pole');
  const faces = [];
  const rows = Map.groupBy(poles, ({ centerM: [x] }) => x);
  for (const row of rows.values()) {
    const line = row.toSorted((a, b) => a.centerM[2] - b.centerM[2]);
    line.slice(1).forEach((to, i) => {
      const [ax, , az] = line[i].centerM, [bx, , bz] = to.centerM;
      const span = Math.abs(bz - az), away = Math.sign(ax), sag = 0.25 + span * 0.018;
      for (const [dx, y, extra, thick] of [[0.5, 6.68, 0, 0.035], [0.95, 6.68, 0.08, 0.035],
        [0.14, 6.2, 0.2, 0.09], [0.16, 5.85, 0.45, 0.05], [0.14, 5.6, 0.12, 0.05]]) {
        faces.push(...cable([ax + away * dx, y, az], [bx + away * dx, y, bz], sag + extra, thick));
      }
    });
    // Service drops from the main-street poles to the shops behind them.
    for (const { centerM: [x, , z] } of line.filter(({ centerM }) => Math.abs(centerM[0]) < 6)) {
      for (const dz of [-3.6, 3.1]) {
        faces.push(...ribbon([x, 6.2, z], [Math.sign(x) * 8, 4, z + dz], 0.03, palette.cable));
      }
    }
  }
  // None crosses near the free-drive spawn or the lessons.
  for (const [az, bz] of [[-54, -55], [-18, -19], [54, 55]]) {
    for (const [y, droop] of [[6.45, 0.3], [6.3, 0.5]]) {
      faces.push(...cable([-4.68, y, az], [4.68, y, bz], droop, 0.04));
    }
  }
  return faces;
}

/** Shade tree: the trunk, then foliage kept back from the lanes and over head height. */
function tree(solid, out) {
  const [x, , z] = solid.centerM, variant = hashOf(solid.id);
  const away = Math.sign(x) * 0.45;
  const [main, light] = variant % 2 ? [palette.canopyDeep, palette.canopyBright] : [palette.canopyBright, palette.canopyDeep];
  out.trees.push(
    facesGeometry(boxFaces([x - 0.11, x + 0.11], [2.6, 3.6], [z - 0.11, z + 0.11], palette.bark)),
    blob([x, 0, z], [away, 3.7, 0], [1.65, 1.15, 1.75], main),
    blob([x, 0, z], [away * 0.4, 4.6, variant % 3 ? 0.6 : -0.6], [1.15, 0.85, 1.2], light, 6),
  );
  return solidFaces(solid, palette.bark);
}

/** Green wheeled bin with a darker lid. */
function bin(solid) {
  const [xs, , zs] = rangesOf(solid);
  const front = streetFrame(solid);
  return [
    ...boxFaces([xs[0] + 0.04, xs[1] - 0.04], [0.08, 0.86], [zs[0] + 0.04, zs[1] - 0.04], palette.binGreen),
    ...boxFaces(xs, [0.86, 1], zs, palette.gateMetal),
    rect(front, [-0.12, 0.12], [0.45, 0.65], -0.03, palette.signText),
    ...[zs[0] + 0.02, zs[1] - 0.14].flatMap((z) => boxFaces([xs[0] + 0.02, xs[0] + 0.14], [0, 0.14], [z, z + 0.12], palette.tire)),
  ];
}

/** A disc facing out of a board. */
const disc = ({ at }, y, r, w, color, points = 16) => ({ color, points: Array.from({ length: points }, (_, i) =>
  at(Math.cos(i * 2 * Math.PI / points) * r, y + Math.sin(i * 2 * Math.PI / points) * r, w)) });

/** Which way each traffic sign faces: [axis, sign] of the side a driver reads. */
const SIGN_FACES = {
  'one-way-south': [2, 1], 'one-way-north': [2, 1],
  'no-entry-main': [2, -1], 'no-entry-exit': [0, 1], 'no-entry-return': [0, -1],
};

/** A traffic sign: the post, with its plate over head height. */
function trafficSign(solid) {
  const [x, , z] = solid.centerM, name = solid.id.replace('roadside-sign-', '');
  const [axis, sign] = SIGN_FACES[name];
  const plate = boardFrame(x, z, axis, sign), back = boardFrame(x, z, axis, -sign);
  const faces = solidFaces(solid, palette.trafficWhite);
  if (name.startsWith('one-way')) {
    const [s, y] = [[-0.38, 0.38], [HEADROOM_M + 0.02, 3.2]];
    faces.push(rect(back, s, y, -0.056, palette.metal), rect(plate, s, y, 0.06, palette.trafficWhite),
      rect(plate, [-0.345, 0.345], [y[0] + 0.035, y[1] - 0.035], 0.066, palette.trafficBlue),
      rect(plate, [-0.075, 0.075], [y[0] + 0.12, 2.8], 0.072, palette.trafficWhite),
      { color: palette.trafficWhite, points: [[-0.24, 2.78], [0.24, 2.78], [0, 3.1]].map(([u, v]) => plate.at(u, v, 0.072)) });
  } else {
    const y = HEADROOM_M + 0.44;
    faces.push(disc(back, y, 0.42, -0.056, palette.metal), disc(plate, y, 0.42, 0.06, palette.trafficWhite),
      disc(plate, y, 0.39, 0.066, palette.trafficRed),
      rect(plate, [-0.28, 0.28], [y - 0.07, y + 0.07], 0.072, palette.trafficWhite));
  }
  return faces;
}

/** A market stall against the shops: a counter heaped with fruit under a striped canopy. */
function stall(solid) {
  const frame = streetFrame(solid), variant = hashOf(solid.id);
  const [xs, [, topM], zs] = rangesOf(solid);
  const { half } = frame, depth = xs[1] - xs[0];
  const color = AWNINGS[variant % AWNINGS.length], faces = [];
  const stripes = 6, step = 2 * half / stripes;
  for (let i = 0; i < stripes; i++) {
    const stripe = i % 2 === 0 ? color : palette.awningWhite;
    const s = [-half + i * step, -half + (i + 1) * step];
    const [a, b] = s.map((value) => frame.at(value, topM, 0)[2]);
    faces.push(ground(xs, [Math.min(a, b), Math.max(a, b)], topM, stripe),
      rect(frame, s, [topM - 0.22, topM], 0, stripe));
  }
  for (const [z, sign] of [[zs[0], -1], [zs[1], 1]]) {
    faces.push(rect(boardFrame((xs[0] + xs[1]) / 2, z, 2, sign), [-depth / 2, depth / 2], [topM - 0.22, topM], 0, color));
    for (const x of [xs[0] + 0.03, xs[1] - 0.03]) {
      faces.push(...boxFaces([x - 0.025, x + 0.025], [0, topM - 0.1], [z - (sign > 0 ? 0.05 : 0), z + (sign > 0 ? 0 : 0.05)], palette.metal));
    }
  }
  faces.push(...block(frame, [-half + 0.08, half - 0.08], [0, 0.72], [-depth + 0.05, -0.06], palette.woodRail));
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 4; i++) {
      const s = -half + 0.16 + i * 0.48, w = -0.12 - row * 0.32;
      faces.push(...block(frame, [s, s + 0.42], [0.72, 0.86 + row * 0.16 + (i + variant) % 2 * 0.05], [w - 0.28, w],
        GOODS[(variant + i + row * 3) % GOODS.length]));
    }
  }
  return faces;
}

/** Pavement café: low tables and plastic stools between two plant boxes. */
function cafe(solid) {
  const frame = streetFrame(solid), [, [, topM]] = rangesOf(solid);
  const { half } = frame, depth = 0.8, faces = [];
  for (const end of [[-half, -half + 0.22], [half - 0.22, half]]) {
    faces.push(...block(frame, end, [0, 0.4], [-depth, 0], palette.woodPost),
      ...block(frame, end, [0.4, topM], [-depth, 0], palette.hedgeTop));
  }
  const stool = hashOf(solid.id) % 2 ? palette.stoolRed : palette.stoolBlue;
  for (const s of [-0.48, 0.48]) {
    faces.push(...block(frame, [s - 0.2, s + 0.2], [0.4, 0.45], [-0.6, -0.2], palette.metal),
      ...block(frame, [s - 0.04, s + 0.04], [0, 0.4], [-0.44, -0.36], palette.trim),
      ...block(frame, [s - 0.05, s + 0.03], [0.45, 0.57], [-0.45, -0.38], palette.can));
    for (const [ds, w] of [[-0.33, -0.4], [0.33, -0.4], [0, -0.12]]) {
      faces.push(...block(frame, [s + ds - 0.12, s + ds + 0.12], [0, 0.28], [w - 0.11, w + 0.11], stool));
    }
  }
  return faces;
}

/** The schoolyard wall: yellow plaster between posts under a coping, and the school's name board. */
function wall(solid) {
  const front = frameOf(solid, 0, -1), topM = 2 * solid.halfExtentsM[1];
  const faces = [...solidFaces(solid, palette.plasterYellow),
    rect(front, [-front.half, front.half], [0, 0.45], 0.01, palette.signRed),
    ...block(front, [-front.half, front.half], [topM - 0.12, topM], [0, W], palette.coping)];
  for (let s = -front.half + 0.15; s <= front.half; s += (2 * front.half - 0.3) / 10) {
    faces.push(...block(front, [s - 0.15, s + 0.15], [0, topM - 0.12], [0, W - 0.015], palette.plasterCream));
  }
  faces.push(rect(front, [-4.1, 4.1], [0.85, 1.7], W - 0.005, palette.signBlue),
    ...lettering(front, 'TRƯỜNG TIỂU HỌC', [0, 1.06], 0.38, 7.4, W + 0.003, palette.trafficWhite));
  return faces;
}

// --- Out of reach ----------------------------------------------------------------------------

/** Low roofs behind the shops, the schoolyard and its school. */
function backdrop(yard) {
  const faces = [];
  const roofs = ([x0, x1], [z0, z1], columns, rows) => {
    const [dx, dz] = [(x1 - x0) / columns, (z1 - z0) / rows];
    for (let i = 0; i < columns; i++) {
      for (let j = 0; j < rows; j++) {
        const pick = hashOf(`roof ${x0} ${i} ${j}`);
        const x = [x0 + i * dx, x0 + (i + 1) * dx - 0.25], z = [z0 + j * dz, z0 + (j + 1) * dz - 0.25];
        faces.push(...boxFaces(x, [0, 2.6 + (pick % 5) * 0.25], z, palette.coping, ROOFS[pick % ROOFS.length]));
      }
    }
  };
  roofs([-38, -14.02], [-60, 60.24], 4, 14);
  roofs([31.3, 38], [-60, -42.02], 1, 2);
  roofs([31.3, 38], [43.02, 60], 1, 2);
  roofs([37.05, 38], [-42, -12.02], 1, 3);
  roofs([37.05, 38], [18.02, 43], 1, 3);
  faces.push(ground([31.2, 38], [-12, 18], Y.tile, palette.yardConcrete));
  // The school stands along the back of the yard.
  const school = { centerM: [36.95, 3.2, 3], halfExtentsM: [0.95, 3.2, 13.5] };
  const front = frameOf(school, 0, -1);
  faces.push(...solidFaces(school, palette.plasterYellow, palette.roofRed),
    ...block(front, [-13.5, 13.5], [6.1, 6.4], [0, 0.12], palette.coping),
    ...block(front, [-13.5, 13.5], [3.35, 3.5], [0, 0.5], palette.coping));
  for (let s = -12; s <= 12; s += 3) windowAt(front, s, [3.95, 5.15], 2, faces, null);
  for (const z of [-7, 13]) {
    const x = 33.4;
    faces.push(...boxFaces([x - 0.15, x + 0.15], [0, 3.4], [z - 0.15, z + 0.15], palette.bark));
    yard.push(blob([x, 0, z], [0, 4, 0], [1.9, 1.3, 2], palette.canopyDeep),
      blob([x, 0, z], [0.2, 5, 0.4], [1.3, 0.9, 1.3], palette.canopyBright, 6));
  }
  return faces;
}

/** A cloth banner over the far end of the street, between the first pair of poles. */
function banner() {
  const frame = boardFrame(0, -54.5, 2, 1);
  return [
    rect(frame, [-3.6, 3.6], [5, 5.9], 0, palette.flagRed),
    ...lettering(frame, 'PHỐ MUA SẮM', [0, 5.2], 0.42, 6.4, 0.03, palette.flagYellow),
    ...[-1, 1].flatMap((side) => [5.05, 5.85].flatMap((y) =>
      ribbon([side * 3.6, y, -54.5], [side * 4.68, y + 0.1, side < 0 ? -54 : -55], 0.03, palette.cable))),
  ];
}

/**
 * Authors the one-way street under `root`: Ground, StreetSurface, ParkingMarkings (the bays of the
 * lesson area, which lessons hide), RoadMarkings (all other paint), WallsAndCurbs (houses, kerbs,
 * trees and FurnitureSolids, LampsAndShopsLit, then PropTemplates) and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean }} [options]
 */
export function authorOneWay({ root, addNode, addMesh, box }, layout, { pedestrians = true } = {}) {
  const dims = environmentDimensions[layout.id];
  const add = (name, parent, faces, color, parts = []) =>
    addMesh(name, parent, mergeChecked(name, [facesGeometry(faces), ...parts]), color);
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.asphalt);
  const yard = [];
  add('StreetSurface', root, [...streetSurface(layout, dims), ...backdrop(yard)], palette.sidewalkTile, yard);
  add('BayLines', addNode('ParkingMarkings', root), layout.parkingSpots.filter(inLessonArea).flatMap(bay),
    palette.roadWhite);
  add('RoadMarkings', root, roadMarkings(layout, dims), palette.roadWhite);

  // Drawing a solid may also add unlit parts, and ready-made geometry to its own mesh.
  const out = { overhead: [], lit: [], shared: [], trees: [] };
  const shops = assignShops(layout);
  const building = (solid) => {
    const faces = shops.has(solid.id) ? shopHouse(solid, shops.get(solid.id), out) : [];
    const variant = hashOf(solid.id);
    const plain = PLAIN_WALLS.filter(([id]) => id.test(solid.id));
    if (!faces.length) {
      faces.push(...solidFaces(solid, PLASTER[variant % PLASTER.length], ROOFS[(variant >> 3) % ROOFS.length]));
    }
    for (const [, axis, sign] of plain) {
      const doorZ = axis === 0 ? DOOR_Z[solid.id] : undefined;
      faces.push(...plainWall(solid, axis, sign, variant >> 2, out,
        doorZ === undefined ? null : (solid.centerM[2] - doorZ) * sign));
    }
    return faces;
  };
  const draw = { building, curb, wall, stall, cafe, bin, pole: (solid) => pole(solid, out),
    'tree-trunk': (solid) => tree(solid, out), sign: trafficSign };
  const walls = addNode('WallsAndCurbs', root);
  const meshes = Map.groupBy(layout.solids, ({ art }) => (FURNITURE.includes(art) ? 'furniture' : art));
  for (const [name, solids] of [...meshes].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const faces = solids.flatMap((solid) => {
      if (!draw[solid.art]) throw new RangeError(`one-way: no drawing for art class ${solid.art}`);
      return draw[solid.art](solid);
    });
    if (name === 'building') faces.push(...out.overhead);
    if (name === 'furniture') faces.push(...cables(layout), ...banner());
    add(solidsMeshName(name), walls, faces, palette.concrete,
      name === 'building' ? out.shared : name === 'tree-trunk' ? out.trees : []);
  }
  add('LampsAndShopsLit', walls, out.lit, palette.light);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
