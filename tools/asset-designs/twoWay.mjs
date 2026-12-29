// SPDX-License-Identifier: CC-BY-NC-4.0
import { facesGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import { twoWayCrossings, twoWayDoors, twoWayKerbs } from '../../src/world/maps/twoWay.ts';
import {
  bin, blockRoofs, front, hiddenRow, KINDS, laneStretches, noteOpening, OPENINGS, planeFrame, PLASTER, potted, ROOFS,
  roofTop, SHOP_WALLS, sideName, SIGNS, wallFrame, wallsOf, write,
} from './house-fronts.mjs';
import {
  blob, DECOR_MAX_M, hashOf, mergeChecked, regionOutline, sideFaces, solidsMeshName, toWorld,
} from './layout-art.mjs';
import { addLamp, addShining } from './lamp-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';
import {
  awning, behindGlass, bunting, cable, doorCanopy, hangingBalcony, leafTuft, plasticStool, posters, ribbon, shopInside,
  shutteredWindow, sideRect, standing,
} from './street-details.mjs';
import { crossFronts, twoWayFronts, twoWayPlaster } from './twoWay-fronts.mjs';
import {
  block, boardFrame, boxFaces, disc, ground, lettering, rangesOf, recess, rect, solidFaces, stackedLettering,
  wallAround,
} from './wall-art.mjs';

// Original low-poly two-way Vietnamese street by a primary school, issues #52 and #117. Wide shops
// with awnings and big boards stand along both pavements; stalls, food carts and a bus stop serve the
// school behind its railing. `twoWay-fronts.mjs` says what stands on each front. What is drawn on a
// solid stays inside its collider box + DECOR_MAX_M; only over HEADROOM_M does anything reach out.
//
// Few meshes, as each costs a draw call: the houses with all that is fixed to them, everything else
// that stands or hangs on the street, and `LampsAndShopsLit`, unlit parts that shine at night.

const W = DECOR_MAX_M;
/** Nothing that leaves its solid hangs lower than this. */
const HEADROOM_M = 2.2;
/** Foot of the shop boards, over the awnings. */
const BOARD_Y = 2.98;
/** Height of the cables, over every roof. */
const MAST_TOP_M = 7;
const { zebraX, zebraHalfWidthM, midBlockX } = twoWayCrossings;
const { straightX, cornerM, kerbZ, widthM: kerbM, houseZ, crossX, edgeZ } = twoWayKerbs;
/** Where the pavement begins, behind the kerb. */
const PAVEMENT_Z = kerbZ + kerbM;

const dim = (color, by = 0.8) => color.map((c) => c * by);
/** The side of a solid that looks on to the road. */
const roadSide = ({ centerM: [, , z] }) => (z > 0 ? -1 : 1);
const roadFrame = (solid) => wallFrame(solid, 2, roadSide(solid));

// --- What stands on a front --------------------------------------------------------------------

/** The kinds of `house-fronts.mjs`, with this street's bigger shops, boards and balconies. */
const STREET_KINDS = {
  ...KINDS,
  /** A shop open to the pavement under its board; what is inside shines at night. */
  shop: (frame, s, { width, kind, awning: color, ...sign }, out, variant) => {
    const [s0, s1] = [s - width / 2, s + width / 2], y = STREET_OPENINGS.shop({ width }).y;
    const depthM = behindGlass(kind) ? 0.9 : 1.6;
    noteOpening(out, frame, 'shop', s, y, width);
    out.lit.push(...recess(frame, { s: [s0, s1], y }, depthM, SHOP_WALLS[variant % SHOP_WALLS.length], palette.shopFloor),
      ...shopInside(frame, kind, [s0, s1], depthM, variant));
    const faces = [...block(frame, [s0 - 0.06, s1 + 0.06], [0, 0.12], [0, W], palette.tile),
      ...STREET_KINDS.board(frame, s, { width: width + 0.1, ...sign }, out)];
    if (behindGlass(kind)) {
      for (let i = 0; i <= 3; i++) {
        const at = s0 + 0.04 + i * (width - 0.08) / 3;
        faces.push(rect(frame, [at - 0.035, at + 0.035], y, 0.012, palette.windowFrame));
      }
      faces.push(rect(frame, [s0, s1], [2.18, 2.25], 0.016, palette.windowFrame));
    } else {
      // The shutter rolled up under the lintel, and its rails.
      faces.push(...block(frame, [s0, s1], [y[1] - 0.02, y[1] + 0.2], [0, W - 0.005], palette.shutterSlat));
    }
    if (color) out.over.push(...awning(frame, [s0 - 0.05, s1 + 0.05], color, 1.05));
    return faces;
  },
  /** The board over a shop: its trade, and in smaller letters what else it does. Some are lit boxes. */
  board: (frame, s, { text, sub, colors, width, height = 0.8, lit = false }, out) => {
    const [paint, ink] = SIGNS[colors], y0 = BOARD_Y, to = lit ? out.lit : [];
    to.push(...block(frame, [s - width / 2, s + width / 2], [y0, y0 + height], [0, 0.036], paint),
      ...write(out, frame, text, [s, y0 + height * (sub ? 0.43 : 0.2)], height * (sub ? 0.35 : 0.48), width - 0.4, 0.041, ink));
    if (sub) to.push(...write(out, frame, sub, [s, y0 + height * 0.12], height * 0.16, width - 0.5, 0.041, ink));
    return lit ? [] : to;
  },
  /** A lit sign standing out from the wall, read by drivers coming either way. */
  blade: (frame, s, { text, colors }, out) => {
    const [paint, ink] = SIGNS[colors], step = 0.34, y0 = 4, top = y0 + text.length * step + 0.14;
    const [x, , z] = frame.at(s, 0, 0.44);
    out.lit.push(...block(frame, [s - 0.05, s + 0.05], [y0, top], [0.16, 0.72], paint),
      sideRect(frame, s, 1, [0.16, 0.16], [y0, top], paint));
    for (const sign of [1, -1]) {
      const side = { ...boardFrame(x, z, 0, sign), axis: 0, sign };
      out.lit.push(...stackedLettering(side, text, 0, top - 0.05, step, 0.2, 0.056, ink));
      out.words.push({ text, at: side.at(0, y0 + 0.1, 0.05), axis: 0, sign, widthM: 0.2, capM: top - y0 - 0.2, board: true });
    }
    for (const y of [y0 + 0.2, top - 0.2]) {
      out.over.push(...block(frame, [s - 0.02, s + 0.02], [y - 0.02, y + 0.02], [0, 0.17], palette.metal));
    }
    return [];
  },
  /** A balcony over the pavement, its door as tall as the wall lets it be. */
  balcony: (frame, s, { width, color }, out, variant) => {
    const [s0, s1] = [s - width / 2, s + width / 2], reachM = 0.8, y = [4, frame.topM - 0.34];
    out.over.push(...hangingBalcony(frame, [s0, s1], variant, reachM),
      ...[0.1, 0.5, 0.92].flatMap((t, i) => potted(frame, s0 + t * width, 3.98, reachM - 0.24, variant + i)));
    noteOpening(out, frame, 'balcony door', s, y, 1.8);
    const faces = [rect(frame, [s - 0.9, s + 0.9], [3.98, y[1]], 0.012, palette.windowFrame)];
    for (const side of [-1, 1]) {
      const pane = [s + side * 0.43 - 0.38, s + side * 0.43 + 0.38], shining = variant % 2 === 0;
      faces.push(rect(frame, pane, [4, 4.8], 0.022, color));
      (shining ? out.lit : faces).push(rect(frame, pane, [4.86, y[1] - 0.07], 0.022, shining ? palette.windowWarm : palette.glass));
    }
    return faces;
  },
  /** Words painted large on a wall for the children. */
  slogan: (frame, s, { lines, width }, out) => [
    rect(frame, [s - width / 2 - 0.2, s + width / 2 + 0.2], [1.05, 2.75], 0.008, palette.plasterCream),
    ...lines.flatMap((line, i) => write(out, frame, line, [s, 1.98 - i * 0.7], 0.36, width, 0.014,
      i % 2 ? palette.signBlue : palette.signRed)),
  ],
  /** Painted by the children: hills under a rainbow, the sun, flowers and a row of friends. */
  mural: (frame, s) => {
    const at = (u, y, w) => frame.at(s + u, y, w);
    const faces = [rect(frame, [s - 2, s + 2], [0.5, 2.9], 0.006, palette.plasterSky)];
    const arc = (cu, cy, r, from, to, w, color, inner = 0) => {
      const n = 10, ring = (radius) => Array.from({ length: n + 1 }, (_, i) => {
        const a = from + (to - from) * i / n;
        return at(cu + Math.cos(a) * radius, cy + Math.sin(a) * radius, w);
      });
      const [outer, inside] = [ring(r), ring(inner)];
      for (let i = 0; i < n; i++) {
        faces.push({ color, points: inner ? [inside[i], outer[i], outer[i + 1], inside[i + 1]] : [at(cu, cy, w), outer[i], outer[i + 1]] });
      }
    };
    [palette.signRed, palette.awningOrange, palette.flagYellow, palette.leaf, palette.trafficBlue]
      .forEach((color, i) => arc(0.2, 0.9, 1.6 - i * 0.13, 0, Math.PI, 0.014, color, 1.47 - i * 0.13));
    arc(-1.45, 2.4, 0.28, 0, 2 * Math.PI, 0.022, palette.flagYellow);
    arc(-0.9, 0.5, 1.05, 0, Math.PI, 0.022, palette.grassLight);
    arc(1.1, 0.5, 0.88, 0, Math.PI, 0.03, palette.leaf);
    for (const [i, u] of [-1.6, -0.95, -0.3, 0.35, 1, 1.6].entries()) {
      const shirt = [palette.signRed, palette.trafficWhite, palette.signYellow, palette.flowerPink][i % 4];
      faces.push(rect(frame, [s + u - 0.12, s + u + 0.12], [0.62, 0.9], 0.038, palette.signBlue),
        rect(frame, [s + u - 0.15, s + u + 0.15], [0.9, 1.2], 0.038, shirt));
      arc(u, 1.32, 0.12, 0, 2 * Math.PI, 0.038, palette.plasterOchre);
    }
    return faces;
  },
};
const STREET_OPENINGS = { ...OPENINGS, shop: ({ width }) => ({ width, y: [0.12, 2.68] }) };

/** How far from the street the houses along the cross streets are drawn in detail. */
const CROSS_DETAIL_M = 15;

/** A row of houses seen from afar, or over lower ones: a change of colour at each, copings, doors and windows. */
function backRow(frame, [s0, s1], variant) {
  const count = Math.max(1, Math.round((s1 - s0) / 5)), step = (s1 - s0) / count;
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [s0 + i * step, s0 + (i + 1) * step], middle = (a + b) / 2;
    return [rect(frame, [a, b], [0, frame.topM], 0, PLASTER[(variant + i * 2) % PLASTER.length]),
      rect(frame, [a, b], [frame.topM - 0.2, frame.topM], 0.02, palette.coping),
      rect(frame, [middle - 1.2, middle + 1.2], [0.1, 2.6], 0.012, i % 2 ? palette.shutter : palette.gateMetal),
      ...[-0.9, 0.9].map((ds) => rect(frame, [middle + ds - 0.4, middle + ds + 0.4], [3.9, frame.topM - 0.5], 0.012, palette.glass))];
  }).flat();
}

/** One house or block: every side, and the roof. */
function house(solid, walls, dims, out) {
  const id = solid.id.replace('two-way-', ''), variant = hashOf(solid.id), ranges = rangesOf(solid);
  const plaster = twoWayPlaster[id] ?? PLASTER[variant % PLASTER.length], inBlock = id.startsWith('block-');
  const faces = inBlock ? blockRoofs(ranges, variant, dims[1])
    : [ground(ranges[0], ranges[2], ranges[1][1], ROOFS[variant % ROOFS.length]),
      ...roofTop(ranges, [2, roadSide(solid)], variant, dims[1], false)];
  for (const face of sideFaces(solid)) {
    const { axis, sign } = face, frame = { ...wallFrame(solid, axis, sign), plaster };
    const stretches = laneStretches(solid, face, walls, dims), items = twoWayFronts[`${id} ${sideName(axis, sign)}`];
    if (items) faces.push(...front(frame, stretches, items, variant, out, STREET_KINDS, STREET_OPENINGS));
    else if (/^block-[we]/.test(id) && axis === 0 && stretches.length > 0) {
      // The far ends of the cross streets are only ever seen at a glancing angle.
      const [a, b] = [-CROSS_DETAIL_M, CROSS_DETAIL_M].map(frame.sOf).sort((p, q) => p - q)
        .map((s) => Math.max(-frame.half, Math.min(frame.half, s)));
      // Neighbouring blocks start at different fronts, so that no two alike stand side by side.
      faces.push(...hiddenRow(frame, [a, b], 2 * id.at(-1) + (id.includes('-e') ? 3 : 0), out, crossFronts));
      for (const ends of [[-frame.half, a], [b, frame.half]]) if (ends[1] - ends[0] > 0.1) faces.push(...backRow(frame, ends, variant));
    } else if (inBlock && axis === 2 && sign === -Math.sign(solid.centerM[2]) && /^block-[ns]$/.test(id)) {
      faces.push(...backRow(frame, [-frame.half, frame.half], variant));
    } else faces.push(...front(frame, [], [], variant, out));
  }
  return faces;
}

// --- The school --------------------------------------------------------------------------------

/** Two floors of classrooms: shuttered windows below, an open corridor behind a railing above. */
function school(solid, out) {
  const front = { ...wallFrame(solid, 2, 1), plaster: twoWayPlaster.school }, { half, topM } = front;
  const ranges = rangesOf(solid), corridor = { s: [-half + 0.35, half - 0.35], y: [2.95, 5.02] }, depthM = 1.2;
  const faces = [ground(ranges[0], ranges[2], topM, palette.roofRed),
    ...[[0, 1], [0, -1], [2, -1]].map(([axis, sign]) => {
      const side = wallFrame(solid, axis, sign);
      return rect(side, [-side.half, side.half], [0, topM], 0, front.plaster);
    }),
    ...wallAround(front, [-half, half], [0, topM], [corridor], front.plaster),
    ...recess(front, corridor, depthM, palette.plasterCream, palette.tile),
    ...block(front, [-half, half], [topM - 0.24, topM], [0, W], palette.coping),
    ...block(front, [-half, half], [2.8, 2.95], [0, W], palette.coping),
    rect(front, [-half, half], [0, 0.55], 0.005, palette.roofRed)];
  // Ribs down the tiled roof.
  for (let x = ranges[0][0] + 0.9; x < ranges[0][1]; x += 1.1) {
    faces.push(ground([x, x + 0.08], ranges[2], topM + 0.012, dim(palette.roofRed)));
  }
  const door = front.sOf(twoWayDoors.school.at[0]), bays = 8, bayM = (2 * half - 0.7) / bays, shutters = [0.24, 0.44, 0.6];
  for (let i = 0; i < bays; i++) {
    const middle = corridor.s[0] + (i + 0.5) * bayM;
    faces.push(rect(front, [middle - 1.1, middle - 0.25], [2.95, 4.75], -depthM + 0.02, palette.gateMetal),
      rect(front, [middle + 0.05, middle + 1.1], [3.7, 4.65], -depthM + 0.02, palette.windowFrame),
      rect(front, [middle + 0.12, middle + 1.03], [3.77, 4.58], -depthM + 0.03, palette.glass));
    if (Math.abs(middle - door) > 1.9) {
      const y = [0.95, 2.2];
      noteOpening(out, front, 'classroom window', middle, y, 1.2);
      faces.push(...shutteredWindow(front, middle, y, 1.2, shutters),
        rect(front, [middle - 0.42, middle + 0.42], [2.36, 2.62], 0.02, palette.signBlue),
        ...write(out, front, `LỚP ${1 + (i % 5)}${'AB'[i % 2]}`, [middle, 2.42], 0.11, 0.7, 0.026, palette.trafficWhite));
    }
  }
  // Pillars and railing of the corridor.
  for (let i = 0; i <= bays; i++) {
    const s = corridor.s[0] + i * bayM;
    faces.push(...block(front, [s - 0.13, s + 0.13], [2.95, 5.02], [-0.26, 0.03], palette.plasterCream),
      rect(front, [s - 0.13, s + 0.13], [0.55, 2.8], 0.03, palette.plasterCream));
  }
  for (const y of [3.05, 3.4, 3.82]) faces.push(rect(front, corridor.s, [y, y + 0.05], 0.012, palette.fenceGreen));
  for (let s = corridor.s[0] + 0.2; s < corridor.s[1]; s += 0.22) {
    faces.push(rect(front, [s - 0.012, s + 0.012], [2.95, 3.85], 0.008, palette.fenceGreen));
  }
  // The banner on the railing and the board over the roof.
  faces.push(rect(front, [door - 4.6, door + 4.6], [3, 3.78], 0.036, palette.flagRed),
    ...write(out, front, 'TIÊN HỌC LỄ HẬU HỌC VĂN', [door, 3.17], 0.36, 8.6, 0.043, palette.flagYellow));
  const board = [door - 3.3, door + 3.3];
  faces.push(...block(front, board, [topM, topM + 0.95], [-0.3, 0.02], palette.signBlue),
    rect(boardFrame(...[0, 2].map((axis) => front.at(door, 0, -0.3)[axis]), 2, -1), [-3.3, 3.3], [topM, topM + 0.95], 0, palette.signBlue),
    ...write(out, front, 'DẠY TỐT HỌC TỐT', [door, topM + 0.2], 0.46, 5.9, 0.028, palette.trafficWhite, true));
  // The door walkers go in at: its corners stand proudest, the leaves a little behind.
  const wide = 0.8, leaf = (a, b, y, w, color) => rect(front, [door + a, door + b], y, w, color);
  faces.push(leaf(-wide, wide, [0, 2.3], 0.034, palette.doorWood));
  for (const [a, b, y] of [[-wide, -wide + 0.08, [0, 2.3]], [wide - 0.08, wide, [0, 2.3]], [-wide + 0.08, wide - 0.08, [2.2, 2.3]],
    [-0.03, 0.03, [0, 2.2]]]) faces.push(leaf(a, b, y, W, dim(palette.doorWood, 0.7)));
  for (const side of [-1, 1]) {
    faces.push(leaf(side * 0.38 - 0.24, side * 0.38 + 0.24, [1.1, 2.05], 0.039, palette.glass),
      leaf(side * 0.38 - 0.24, side * 0.38 + 0.24, [0.25, 0.95], 0.039, dim(palette.doorWood)));
  }
  out.over.push(...doorCanopy(front, door, palette.roofRed, 0.9));
  // Lamps along the corridor stay on at night.
  for (const s of [-8, -1, 6]) {
    addLamp(out, block(front, [s - 0.5, s + 0.5], [4.94, 5.02], [-0.7, -0.6], palette.light));
  }
  // Notices between the windows.
  faces.push(...posters(front, door - 1.3, 1.2, 1, 2));
  return faces;
}

/** The school's railing: a plinth, posts painted like colouring pencils, rails and bars. */
function fence(solid, out) {
  const front = wallFrame(solid, 2, 1), back = wallFrame(solid, 2, -1), { half, topM } = front;
  const [xs, , zs] = rangesOf(solid), plinthM = 0.5, posts = Math.round(2 * half / 2.4), step = (2 * half - 0.22) / posts;
  const faces = boxFaces(xs, [0, plinthM], zs, palette.plasterCream, palette.coping);
  const pencils = [palette.signRed, palette.signYellow, palette.trafficBlue, palette.leaf, palette.signOrange];
  for (let i = 0; i <= posts; i++) {
    const x = xs[0] + 0.11 + i * step;
    faces.push(...boxFaces([x - 0.11, x + 0.11], [plinthM, topM], zs, pencils[i % pencils.length], palette.plasterCream));
    for (const side of [front, back]) {
      const s = side.sOf(x);
      faces.push(rect(side, [s - 0.11, s + 0.11], [topM - 0.3, topM - 0.1], 0.006, palette.plasterCream));
    }
  }
  for (const [y0, y1] of [[topM - 0.12, topM - 0.05], [plinthM + 0.12, plinthM + 0.17]]) {
    faces.push(rect(front, [-half, half], [y0, y1], -0.09, palette.fenceGreen));
  }
  for (let s = -half + 0.3; s < half - 0.2; s += 0.18) {
    faces.push(rect(front, [s - 0.013, s + 0.013], [plinthM, topM - 0.02], -0.1, palette.fenceGreen));
  }
  if (solid.id.endsWith('east')) {
    // A banner tied to the rails, and the gate slid back behind them.
    const s = front.sOf(25.2 - 4);
    faces.push(rect(front, [s - 2.05, s + 2.05], [0.78, 1.56], 0.03, palette.signBlue),
      ...write(out, front, 'CỔNG TRƯỜNG AN TOÀN', [s, 1], 0.27, 3.8, 0.038, palette.trafficWhite));
    const [a, b] = [back.sOf(18.6), back.sOf(22.4)].sort((p, q) => p - q);
    for (const y of [0.1, 0.9, 1.7]) faces.push(rect(back, [a, b], [y, y + 0.07], 0.03, palette.signBlue));
    for (let i = 0; i <= 19; i++) {
      const at = a + 0.02 + i * (b - a - 0.04) / 19;
      faces.push(rect(back, [at - 0.018, at + 0.018], [0.1, 1.77], 0.025, palette.signBlue));
    }
  }
  // Its end at the gate is flush with the gate post it stands in, which shows there.
  const gateX = solid.id.endsWith('east') ? xs[0] : xs[1];
  return faces.filter(({ points }) => !points.every(([x]) => Math.abs(x - gateX) < 1e-6));
}

/** A gate post, and from the western one the board and banner over the way in. */
function gate(solid, out) {
  const front = roadFrame(solid), [xs, [, topM], zs] = rangesOf(solid);
  const faces = [...solidFaces(solid, palette.plasterYellow, palette.roofRed),
    ...block(front, [-front.half, front.half], [0, 0.55], [0, W - 0.02], palette.roofRed),
    ...block(front, [-front.half, front.half], [topM - 0.14, topM], [0, W], palette.coping)];
  if (!solid.id.endsWith('west')) return faces;
  const [x0, x1] = [xs[0], 18.5], middle = (x0 + x1) / 2, z = (zs[0] + zs[1]) / 2;
  const board = planeFrame(2, 1, zs[1]);
  out.over.push(...boxFaces([x0 - 0.1, x1 + 0.1], [topM, topM + 0.86], [zs[0] + 0.04, zs[1]], palette.signBlue),
    ...write(out, board, 'TRƯỜNG TIỂU HỌC', [middle, topM + 0.18], 0.42, 4.6, 0.008, palette.trafficWhite, true));
  // A small tiled roof along the top.
  const [low, high] = [topM + 0.84, topM + 1.14], [ra, rb] = [x0 - 0.3, x1 + 0.3];
  for (const side of [-1, 1]) {
    const eaves = z + side * 0.42;
    out.over.push({ color: palette.roofRed, points: [[ra, low, eaves], [rb, low, eaves], [rb, high, z], [ra, high, z]] },
      { color: dim(palette.roofRed, 0.7), points: [[ra, low - 0.05, eaves], [rb, low - 0.05, eaves], [rb, low, eaves], [ra, low, eaves]] });
  }
  for (const x of [ra, rb]) out.over.push({ color: palette.plasterCream, points: [[x, low, z - 0.42], [x, low, z + 0.42], [x, high, z]] });
  const cloth = planeFrame(2, 1, z);
  out.over.push(rect(cloth, [xs[1], 18], [2.5, 3.16], 0, palette.flagRed),
    ...write(out, cloth, 'CHÀO MỪNG NĂM HỌC MỚI', [16, 2.66], 0.26, 3.6, 0.008, palette.flagYellow, true));
  return faces;
}

/** The flag in the school yard. */
function flagpole(solid) {
  const [x, , z] = solid.centerM, topM = 2 * solid.halfExtentsM[1];
  const cloth = planeFrame(2, 1, z), [u, y] = [[x + 0.05, x + 1.55], [topM - 1.15, topM - 0.15]];
  const star = [-0.012, 0.012].flatMap((w) => {
    const ring = Array.from({ length: 10 }, (_, i) => {
      const angle = Math.PI * i / 5, r = i % 2 ? 0.11 : 0.28;
      return cloth.at((u[0] + u[1]) / 2 + Math.sin(angle) * r, (y[0] + y[1]) / 2 + Math.cos(angle) * r, w);
    });
    const centre = cloth.at((u[0] + u[1]) / 2, (y[0] + y[1]) / 2, w);
    return [0, 2, 4, 6, 8].map((i) => ({ color: palette.flagYellow, points: [centre, ring[(i + 9) % 10], ring[i], ring[i + 1]] }));
  });
  return [...solidFaces(solid, palette.polePale), rect(cloth, u, y, 0, palette.flagRed), ...star];
}

/** A concrete bench. */
function bench(solid) {
  const [xs, [, topM], zs] = rangesOf(solid);
  return [...boxFaces(xs, [topM - 0.09, topM], zs, palette.benchStone),
    ...[xs[0] + 0.15, xs[1] - 0.35].flatMap((x) => boxFaces([x, x + 0.2], [0, topM - 0.09], [zs[0] + 0.05, zs[1] - 0.05], palette.benchLeg))];
}

// --- On the pavement ---------------------------------------------------------------------------

/** Posts at the corners of a stall or cart and a lamp under its striped roof, which fills the top of its box. */
function stripedRoof(solid, color, fringeM, out) {
  const frame = roadFrame(solid), { half, topM } = frame, depth = 2 * solid.halfExtentsM[2], faces = [];
  const stripes = Math.max(4, Math.round(2 * half / 0.3)), step = 2 * half / stripes;
  for (let i = 0; i < stripes; i++) {
    const s = [-half + i * step, -half + (i + 1) * step], paint = i % 2 ? palette.awningWhite : color;
    faces.push({ color: paint, points: [frame.at(s[0], topM, 0), frame.at(s[1], topM, 0), frame.at(s[1], topM, -depth), frame.at(s[0], topM, -depth)] },
      rect(frame, s, [topM - fringeM, topM], 0, paint));
  }
  for (const [s, sign] of [[-half, -1], [half, 1]]) {
    faces.push(sideRect(frame, s, sign, [-depth, 0], [topM - fringeM, topM], color));
    for (const w of [-depth + 0.01, -0.06]) {
      const at = s - sign * 0.035;
      faces.push(...block(frame, [at - 0.025, at + 0.025], [0, topM - 0.05], [w, w + 0.05], palette.metal));
    }
  }
  addLamp(out, block(frame, [-0.3, 0.3], [topM - 0.1, topM - 0.05], [-depth / 2 - 0.03, -depth / 2 + 0.03], palette.light),
    { kind: 'stall', at: frame.at(0, topM - 0.1, -depth / 2), dir: [1, 0] });
  return faces;
}

/** What each stall sells, from the counter up: [colours of the heaps, colour of its roof]. */
const STALLS = {
  fruit: [[palette.signRed, palette.awningOrange, palette.leaf, palette.flagYellow, palette.flowerPink], palette.awningGreen],
  veg: [[palette.leaf, palette.canopyBright, palette.signRed, palette.grassLight, palette.awningOrange], palette.awningBlue],
  toys: [[palette.flowerPink, palette.trafficBlue, palette.flagYellow, palette.signRed, palette.leaf], palette.awningRed],
  shoes: [[palette.trafficWhite, palette.signRed, palette.trim, palette.trafficBlue, palette.flowerPink], palette.awningOrange],
};

/** A stall against the shops, its goods sloping up to the back. They shine at night, as if under its lamp. */
function stall(solid, out) {
  const kind = solid.id.split('-').at(-1), [colors, roof] = STALLS[kind];
  const frame = roadFrame(solid), { half } = frame, depth = 2 * solid.halfExtentsM[2];
  const faces = stripedRoof(solid, roof, 0.2, out);
  for (let row = 0; row < 3; row++) {
    const [y, w] = [0.34 + row * 0.24, -0.06 - row * 0.26];
    faces.push(...standing(frame, [-half + 0.07, half - 0.07], [0, y], [w - 0.26, w], row % 2 ? dim(palette.woodRail) : palette.woodRail));
    const count = Math.round((2 * half - 0.2) / (kind === 'shoes' ? 0.37 : 0.36)), step = (2 * half - 0.2) / count;
    for (let i = 0; i < count; i++) {
      const s = -half + 0.1 + (i + 0.5) * step, color = colors[(i + row * 2) % colors.length];
      if (kind === 'shoes') {
        for (const ds of [-0.05, 0.05]) out.lit.push(...standing(frame, [s + ds - 0.035, s + ds + 0.035], [y, y + 0.07], [w - 0.24, w - 0.04], color));
      } else if (kind === 'toys') {
        out.lit.push(...standing(frame, [s - 0.12, s + 0.12], [y, y + 0.14 + ((i + row) % 3) * 0.05], [w - 0.22, w - 0.06], color));
      } else {
        // A basket heaped to a point.
        const [a, b, top] = [s - step * 0.44, s + step * 0.44, frame.at(s, y + 0.24, w - 0.13)];
        const ring = [[a, w - 0.01], [b, w - 0.01], [b, w - 0.25], [a, w - 0.25]].map(([u, v]) => frame.at(u, y + 0.07, v));
        faces.push(rect(frame, [a, b], [y, y + 0.07], w - 0.01, palette.goods));
        out.lit.push(...ring.map((point, k) => ({ color: k % 2 ? dim(color, 0.86) : color, points: [point, ring[(k + 1) % 4], top] })));
      }
    }
  }
  // Goods hung along the back, and paper prices.
  for (let i = 0; i < 5; i++) {
    const s = -half + 0.25 + i * (2 * half - 0.5) / 4, color = colors[(i * 2 + 1) % colors.length];
    out.lit.push(rect(frame, [s - 0.13, s + 0.13], [1.4, 1.85], -depth + 0.1, color));
    faces.push(rect(frame, [s - 0.012, s + 0.012], [1.85, 2.13], -depth + 0.1, palette.cable));
    if (i % 2 === 0 && i < 4) faces.push(rect(frame, [s + 0.2, s + 0.36], [0.2, 0.32], -0.052, palette.paper));
  }
  return faces;
}

/** The carts: what is painted on them, its colours, the roof, and the pans or trays in the glass case. */
const CARTS = {
  xoi: ['XÔI NÓNG', 'red', palette.awningRed, [palette.flagYellow, palette.trafficWhite, palette.signOrange]],
  banhmi: ['BÁNH MÌ', 'yellow', palette.awningOrange, [palette.plasterOchre, palette.goods, palette.plasterOchre]],
  kem: ['KEM MÁT LẠNH', 'blue', palette.awningBlue, [palette.flowerPink, palette.trafficWhite, palette.canopyBright]],
};

/** A glass-cased food cart on bicycle wheels, with a stool or two beside it. Its sign and its food shine at night. */
function cart(solid, out) {
  const [text, colors, roof, food] = CARTS[solid.id.split('-').at(-1)], [paint, ink] = SIGNS[colors];
  const frame = roadFrame(solid), { half, topM } = frame, depth = 2 * solid.halfExtentsM[2];
  const faces = stripedRoof(solid, roof, 0.14, out), body = [-half + 0.05, half - 0.42];
  faces.push(...block(frame, body, [0.34, 0.92], [-depth + 0.06, 0], paint).slice(1),
    ...block(frame, body, [0.92, 0.96], [-depth + 0.05, 0.02], palette.metal));
  out.lit.push(rect(frame, body, [0.34, 0.92], 0, paint),
    ...write(out, frame, text, [(body[0] + body[1]) / 2, 0.58], 0.2, body[1] - body[0] - 0.15, 0.008, ink));
  // The case: a back, a top and a frame round open glass, food on its shelf.
  const [a, b] = [body[0] + 0.05, body[1] - 0.3], step = (b - a) / food.length;
  out.lit.push(rect(frame, [a, b], [0.96, 1.46], -depth + 0.12, palette.mirrorGlass));
  faces.push(...block(frame, [a, b], [1.46, 1.5], [-depth + 0.12, -0.1], palette.metal));
  for (const s of [a, b]) faces.push(rect(frame, [s - 0.015, s + 0.015], [0.96, 1.46], -0.1, palette.metal));
  food.forEach((color, i) => out.lit.push(...standing(frame, [a + i * step + 0.04, a + (i + 1) * step - 0.04], [0.96, 1.1 + (i % 2) * 0.08],
    [-depth + 0.2, -0.16], color)));
  // The pot beside it.
  faces.push(...block(frame, [b + 0.05, body[1] - 0.03], [0.96, 1.2], [-0.46, -0.18], palette.shutter));
  for (const s of [body[0] + 0.24, body[1] - 0.24]) {
    const wheel = { at: (u, y, w) => frame.at(s + u, y, w) };
    faces.push(disc(wheel, 0.21, 0.21, 0.012, palette.tire, 12), disc(wheel, 0.21, 0.155, 0.018, palette.metal, 10),
      disc(wheel, 0.21, 0.04, 0.024, palette.trim, 6));
  }
  for (const [i, w] of [-0.2, -0.56].entries()) {
    const [x, , z] = frame.at(half - 0.2, 0, w);
    faces.push(...plasticStool([x, 0, z], 0.28, i ? palette.stoolRed : palette.stoolBlue));
  }
  return faces;
}

/** Low tables and plastic stools between boxes of plants. */
function cafe(solid) {
  const frame = roadFrame(solid), { half, topM } = frame, depth = 2 * solid.halfExtentsM[2], faces = [];
  for (const end of [[-half, -half + 0.2], [half - 0.2, half]]) {
    faces.push(...block(frame, end, [0, 0.36], [-depth, 0], palette.woodPost), ...block(frame, end, [0.36, topM], [-depth, 0], palette.hedgeTop));
  }
  for (const [i, s] of [-0.72, 0.05, 0.8].entries()) {
    const w = -0.52;
    faces.push(...block(frame, [s - 0.2, s + 0.2], [0.42, 0.46], [w - 0.2, w + 0.2], [palette.signRed, palette.trafficBlue, palette.signYellow][i]),
      ...block(frame, [s - 0.03, s + 0.03], [0, 0.42], [w - 0.03, w + 0.03], palette.trim));
    for (const [ds, dw, color] of [[-0.08, 0.05, palette.flowerPink], [0.09, -0.06, palette.goods]]) {
      faces.push(...standing(frame, [s + ds - 0.035, s + ds + 0.035], [0.46, 0.6], [w + dw - 0.035, w + dw + 0.035], color));
    }
    for (const [ds, dw] of [[-0.02, 0.36], [0.02, -0.36], [0.31, 0]]) {
      const [x, , z] = frame.at(s + ds, 0, w + dw);
      faces.push(...plasticStool([x, 0, z], 0.28, i % 2 ? palette.stoolRed : palette.stoolBlue));
    }
  }
  return faces;
}

/** The bus stop: a roof on four posts, a back panel with the route map, a bench and its name in front. */
function shelter(solid, out) {
  const frame = roadFrame(solid), { half, topM } = frame, depth = 2 * solid.halfExtentsM[2], [xs, , zs] = rangesOf(solid);
  const faces = [...boxFaces(xs, [topM - 0.1, topM], zs, palette.signBlue, palette.roofTin),
    ...block(frame, [-half, half], [topM - 0.36, topM - 0.02], [-0.04, 0.02], palette.signBlue)];
  out.lit.push(...write(out, frame, 'ĐIỂM DỪNG XE BUÝT', [0, topM - 0.29], 0.16, 2.6, 0.028, palette.trafficWhite));
  for (const s of [-half + 0.06, half - 0.06]) {
    for (const w of [-depth, -0.08]) faces.push(...block(frame, [s - 0.04, s + 0.04], [0, topM - 0.1], [w, w + 0.08], palette.metal));
  }
  const back = -depth + 0.05;
  faces.push(rect(frame, [-half + 0.1, half - 0.1], [0.35, 2.05], back, palette.mirrorGlass),
    rect(frame, [-1.35, -0.45], [0.75, 1.95], back + 0.02, palette.paper),
    ...['signRed', 'trafficBlue', 'leaf'].map((color, i) =>
      rect(frame, [-1.25, -0.55], [1.05 + i * 0.25, 1.1 + i * 0.25], back + 0.028, palette[color])),
    ...block(frame, [-1.2, 1.2], [0.42, 0.48], [-depth + 0.25, -depth + 0.65], palette.woodRail));
  // The advertisement is a lit box.
  out.lit.push(rect(frame, [0.35, 1.35], [0.7, 1.95], back + 0.02, palette.awningOrange),
    disc({ at: (u, y, w) => frame.at(0.85 + u, y, w) }, 1.4, 0.32, back + 0.028, palette.flagYellow, 12),
    rect(frame, [0.45, 1.25], [0.82, 0.95], back + 0.028, palette.trafficWhite));
  for (const s of [-1, 1]) faces.push(...block(frame, [s - 0.04, s + 0.04], [0, 0.42], [-depth + 0.35, -depth + 0.55], palette.metal));
  return faces;
}

/** A tree: its trunk, the boughs, and leaves kept over the pavement. The two in the yard are flame trees in flower. */
function tree(solid, out) {
  const [x, , z] = solid.centerM, topM = 2 * solid.halfExtentsM[1], variant = hashOf(solid.id), inYard = solid.id.includes('yard');
  const away = inYard ? 0 : Math.sign(z) * 0.35, spread = inYard ? 1.2 : 1;
  const [main, light] = inYard ? [palette.canopyBright, palette.canopyFlame]
    : variant % 2 ? [palette.canopyDeep, palette.canopyBright] : [palette.canopyBright, palette.canopyDeep];
  out.leaves.push(blob([x, 0, z], [0, topM + 0.95, away], [1.5 * spread, 1.05, 1.25 * spread], main),
    blob([x, 0, z], [variant % 3 ? 0.35 : -0.35, topM + 1.75, away * 1.2], [1.1 * spread, 0.8, 0.95 * spread], light, 6));
  if (inYard) {
    for (const [dx, dy, dz] of [[-1.05, 1.15, 0.7], [0.95, 1.2, 0.75], [0.1, 0.85, 1.15], [0.9, 1.1, -0.8], [-0.9, 1.25, -0.75]]) {
      out.leaves.push(blob([x, 0, z], [dx, topM + dy, dz], [0.62, 0.36, 0.55], palette.canopyFlame, 5));
    }
  }
  return [...solidFaces(solid, palette.bark), ...boxFaces([x - 0.08, x + 0.08], [topM, topM + 0.7], [z - 0.08, z + 0.08], palette.bark)];
}

/** The brick planter round a street tree, with earth and flowers. */
function plants(solid) {
  const [xs, [, topM], zs] = rangesOf(solid), [x, , z] = solid.centerM, rim = 0.09;
  const inner = (range) => [range[0] + rim, range[1] - rim];
  const faces = [...solidFaces(solid, palette.tile, palette.coping), ground(inner(xs), inner(zs), topM + 0.004, palette.soil)];
  for (const side of [2, 0]) {
    for (const sign of [-1, 1]) {
      const frame = wallFrame(solid, side, sign);
      for (const y of [0.13, 0.28]) faces.push(rect(frame, [-frame.half, frame.half], [y, y + 0.018], 0.004, palette.tileJoint));
    }
  }
  for (const [i, [dx, dz]] of [[-0.24, -0.24], [0.24, -0.22], [0.23, 0.24], [-0.22, 0.23]].entries()) {
    faces.push(...leafTuft([x + dx, topM - 0.05, z + dz], 0.12, 0.09, i % 2 ? palette.leaf : palette.flowerPink, 5, i));
  }
  return faces;
}

/** Which poles carry a transformer rather than just a cabinet. */
const TRANSFORMERS = ['two-way-pole-n', 'two-way-pole-se'];

/** A concrete power pole: crossarms, insulators, pasted papers, a cabinet and a lamp over the road. */
function pole(solid, out) {
  const [x, , z] = solid.centerM, side = roadSide(solid), away = -side;
  const faces = [...solidFaces(solid, palette.polePale), ...posters(roadFrame(solid), 0, 1.2, hashOf(solid.id), 1).map((face) => ({ ...face,
    points: face.points.map(([px, y, pz]) => [x + (px - x) * 0.8, y, pz]) }))];
  for (const y of [6.62, 6.05]) {
    faces.push(...boxFaces([x - 0.05, x + 0.05], [y, y + 0.1], [z - 0.62, z + 0.62], palette.metal));
    for (const dz of [-0.55, 0.55]) faces.push(...boxFaces([x - 0.03, x + 0.03], [y + 0.1, y + 0.22], [z + dz - 0.03, z + dz + 0.03], palette.trafficWhite));
  }
  if (TRANSFORMERS.includes(solid.id)) {
    const at = z + away * 0.42;
    faces.push(...boxFaces([x - 0.36, x + 0.36], [4.6, 5.5], [at - 0.27, at + 0.27], palette.shutterSlat));
    for (const dx of [-0.24, -0.08, 0.08, 0.24]) {
      faces.push(rect(planeFrame(2, side, at + side * 0.275), [side * (x + dx) - 0.02, side * (x + dx) + 0.02], [4.66, 5.4], 0.005, palette.shutter));
    }
    faces.push(...boxFaces([x - 0.4, x + 0.4], [4.5, 4.6], [Math.min(z, at) - 0.2, Math.max(z, at) + 0.2], palette.metal));
  } else {
    const at = z + away * 0.24;
    faces.push(...boxFaces([x - 0.18, x + 0.18], [2.5, 3.1], [at - 0.12, at + 0.12], palette.shutterSlat));
  }
  const head = [x, 5.95, z + side * 1.35];
  faces.push(...ribbon([x, 5.5, z], head, 0.06, palette.metal),
    ...boxFaces([x - 0.13, x + 0.13], [5.93, 6.02], [head[2] - 0.3, head[2] + 0.3], palette.shutterSlat));
  addLamp(out, boxFaces([x - 0.1, x + 0.1], [5.87, 5.93], [head[2] - 0.26, head[2] + 0.26], palette.light),
    { kind: 'street', at: [x, 5.87, head[2]], dir: [1, 0] });
  // A coil of spare cable.
  const ring = (r) => Array.from({ length: 8 }, (_, i) => [x + Math.cos(i * Math.PI / 4) * r, 5.6 + Math.sin(i * Math.PI / 4) * r, z + away * 0.165]);
  const [outer, inner] = [ring(0.3), ring(0.21)];
  outer.forEach((point, i) => faces.push({ color: palette.cable, points: [point, outer[(i + 1) % 8], inner[(i + 1) % 8], inner[i]] }));
  return faces;
}

/** A warning triangle with two children, for drivers heading +X, or the zebra's blue square for those heading -X. */
function sign(solid) {
  const [x, , z] = solid.centerM, children = solid.id.endsWith('children');
  const [plate, back] = [children ? -1 : 1, children ? 1 : -1].map((to) => boardFrame(x, z, 0, to));
  const faces = solidFaces(solid, palette.trafficWhite), y0 = HEADROOM_M + 0.04;
  const shape = (frame, points, w, color) => faces.push({ color, points: points.map(([s, y]) => frame.at(s, y0 + y, w)) });
  const person = (s, y, h, w, color) => {
    faces.push(disc({ at: (u, v, out) => plate.at(s + u, v, out) }, y0 + y + h * 0.88, h * 0.12, w, color, 8));
    shape(plate, [[s - h * 0.13, y + h * 0.36], [s + h * 0.13, y + h * 0.36], [s + h * 0.1, y + h * 0.74], [s - h * 0.1, y + h * 0.74]], w, color);
    for (const side of [-1, 1]) {
      shape(plate, [[s + side * h * 0.17, y], [s + side * h * 0.27, y], [s + side * h * 0.1, y + h * 0.38], [s + side * h * 0.01, y + h * 0.38]], w, color);
    }
  };
  if (children) {
    const triangle = (inset) => [[-0.46 + inset * 1.7, inset], [0.46 - inset * 1.7, inset], [0, 0.8 - inset * 2]];
    shape(back, triangle(0), -0.046, palette.metal);
    shape(plate, triangle(0), 0.052, palette.trafficRed);
    shape(plate, triangle(0.055), 0.058, palette.flagYellow);
    person(-0.09, 0.1, 0.34, 0.064, palette.trim);
    person(0.12, 0.1, 0.27, 0.064, palette.trim);
  } else {
    const square = (half, y) => [[-half, y], [half, y], [half, 0.76 - y], [-half, 0.76 - y]];
    shape(back, square(0.38, 0), -0.046, palette.metal);
    shape(plate, square(0.38, 0), 0.052, palette.trafficBlue);
    shape(plate, [[-0.3, 0.07], [0.3, 0.07], [0, 0.68]], 0.058, palette.trafficWhite);
    person(0, 0.14, 0.36, 0.064, palette.trim);
    for (const s of [-0.16, -0.05, 0.06, 0.17]) shape(plate, [[s - 0.03, 0.085], [s + 0.03, 0.085], [s + 0.03, 0.13], [s - 0.03, 0.13]], 0.064, palette.trim);
  }
  return faces;
}

/** Concrete kerb, painted yellow and black for 3 m either side of the zebra. */
function curb(solid) {
  const [xs, ys, zs] = rangesOf(solid);
  if (solid.yawRad !== 0) {
    // A piece of a rounded corner: its top and the two long sides.
    const [hx, , hz] = solid.halfExtentsM, at = (lx, y, lz) => toWorld(solid, [lx, y, lz]);
    return [{ color: palette.kerb, points: [at(-hx, ys[1], hz), at(hx, ys[1], hz), at(hx, ys[1], -hz), at(-hx, ys[1], -hz)] },
      ...[-hz, hz].map((lz) => ({ color: palette.kerb, points: [at(-hx, 0, lz), at(hx, 0, lz), at(hx, ys[1], lz), at(-hx, ys[1], lz)] }))];
  }
  const front = roadFrame(solid), faces = solidFaces(solid, palette.kerb), reach = zebraHalfWidthM + 3;
  for (let i = 0; i < 2 * reach; i++) {
    const [a, b] = [zebraX - reach + i, zebraX - reach + i + 1], color = i % 2 ? palette.trim : palette.kerbPaint;
    faces.push(rect(front, [front.sOf(a), front.sOf(b)].sort((p, q) => p - q), ys, 0.006, color), ground([a, b], zs, ys[1] + 0.006, color));
  }
  return faces;
}

// --- Over the street ---------------------------------------------------------------------------

/** Steel masts on the roofs that carry the cables between the poles: [x, side of the street, foot]. */
const MASTS = [['n5', -10.5], ['n8', 1.2], ['n10', 11], ['nw', -33.6], ['ne', 33.6], ['sw', -33.6], ['s2', -22.4], ['s4', -12.8],
  ['s6', -5], ['s8', 3.5], ['se', 33.6]];

/** Cable bundles from pole to mast to pole over the pavements, flags and a banner across the road. */
function hangings(layout, out) {
  const find = (id) => layout.solids.find((solid) => solid.id === `two-way-${id}`), faces = [];
  const poleAt = (id) => {
    const [x, , z] = find(`pole-${id}`).centerM;
    return [x, z, 0.5];
  };
  const mast = (id) => {
    const house = find(`house-${id}`), x = MASTS.find(([name]) => name === id)[1], z = -roadSide(house) * (houseZ + 0.28);
    const roofY = 2 * house.halfExtentsM[1];
    return [x, z, 0.3, roofY];
  };
  for (const [id] of MASTS) {
    const [x, z, , roofY] = mast(id);
    faces.push(...boxFaces([x - 0.04, x + 0.04], [roofY, MAST_TOP_M], [z - 0.04, z + 0.04], palette.metal),
      ...boxFaces([x - 0.03, x + 0.03], [6.62, 6.7], [z - 0.34, z + 0.34], palette.metal));
  }
  const span = (from, to) => {
    const droop = 0.12 + Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.02;
    for (const [side, y, more, thick] of [[-1, 6.76, 0, 0.03], [1, 6.76, 0.06, 0.03], [0, 6.5, 0.08, 0.08], [0.3, 6.4, 0.2, 0.045], [-0.3, 6.45, 0.28, 0.03]]) {
      faces.push(...cable([from[0], y, from[1] + side * from[2]], [to[0], y, to[1] + side * to[2]], droop + more, thick));
    }
  };
  const run = (stops) => stops.slice(1).forEach((to, i) => span(stops[i], to));
  run([mast('nw'), poleAt('nw'), poleAt('n'), mast('n5'), mast('n8'), mast('n10'), poleAt('ne'), mast('ne')]);
  run([mast('sw'), mast('s2'), mast('s4'), mast('s6'), mast('s8'), poleAt('s'), poleAt('se'), mast('se')]);
  // Across the road, well away from the parked row.
  faces.push(...cable([poleAt('n')[0], 6.5, poleAt('n')[1]], [mast('s2')[0], 6.5, mast('s2')[1]], 0.35, 0.05),
    ...cable([poleAt('ne')[0], 6.5, poleAt('ne')[1]], [poleAt('se')[0], 6.5, poleAt('se')[1]], 0.2, 0.05));
  const flags = [palette.flagRed, palette.flagYellow];
  faces.push(...bunting([poleAt('ne')[0], 5.4, poleAt('ne')[1]], [poleAt('se')[0], 5.4, poleAt('se')[1]], 0.45, 14, flags));
  const colours = [palette.signRed, palette.flagYellow, palette.trafficBlue, palette.canopyBright, palette.flowerPink];
  faces.push(...bunting([13.6, 4.2, -6.7], [8.4, 5.45, -11], 0.5, 14, colours), ...bunting([18.4, 4.2, -6.7], [23.6, 5.45, -11], 0.5, 14, colours));
  // The banner from the pole by the school gate to the house across: SLOW for drivers coming to the school,
  // SAFETY for the others. East of lesson 8, so that a learner reads it all the way from the start.
  const [x, , poleZ] = find('pole-s').centerM, cloth = [3.8, 4.85], [z0, z1] = [poleZ + 0.35, poleZ + 8.75];
  for (const sign of [-1, 1]) {
    const frame = planeFrame(0, sign, x), middle = frame.sOf((z0 + z1) / 2);
    if (sign < 0) faces.push(rect(frame, [frame.sOf(z0), frame.sOf(z1)].sort((p, q) => p - q), cloth, 0, palette.flagRed));
    faces.push(...write(out, frame, sign < 0 ? 'TRƯỜNG HỌC ĐI CHẬM' : 'AN TOÀN GIAO THÔNG', [middle, 4.02], 0.5, 8, 0.01, palette.flagYellow, true));
  }
  for (const y of cloth) {
    faces.push(...ribbon([x, y, z0], [x, y, poleZ + 0.13], 0.022, palette.cable),
      ...ribbon([x, y, z1], [x, y + 0.04, houseZ], 0.022, palette.cable));
  }
  return faces;
}

// --- Ground ------------------------------------------------------------------------------------

const Y = { tile: 0.004, joint: 0.007, tactile: 0.009, line: 0.006 };

/** The pavement behind a rounded kerb corner, as far as the house on the corner. */
function pavementCorner(sideX, sideZ) {
  const r = cornerM - kerbM, centreZ = kerbZ + cornerM, fromRad = Math.asin((centreZ - houseZ) / r);
  const at = (x, z) => [sideX * x, Y.tile, sideZ * z];
  const arc = Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI / 2 - i * (Math.PI / 2 - fromRad) / 5;
    return at(straightX + r * Math.cos(angle), centreZ - r * Math.sin(angle));
  });
  const points = [at(straightX, houseZ), ...arc];
  return { color: palette.sidewalkTile, points: sideX * sideZ > 0 ? points.reverse() : points };
}

/** Tiled pavements, the doorsteps of the houses, the school yard, drains and mends in the asphalt. */
function streetSurface(layout) {
  const faces = [], widthM = houseZ - PAVEMENT_Z;
  const range = (side, a, b) => [side * a, side * b].sort((p, q) => p - q);
  for (const side of [-1, 1]) {
    faces.push(ground([-straightX, straightX], range(side, PAVEMENT_Z, houseZ), Y.tile, palette.sidewalkTile));
    // Every third row of slabs is darker.
    for (const i of [1, 4]) {
      const z = PAVEMENT_Z + i * widthM / 6;
      faces.push(ground([-straightX, straightX], range(side, z, z + widthM / 6), Y.tile + 0.0015, dim(palette.sidewalkTile, 0.9)));
    }
    for (let x = -straightX + 0.6; x < straightX; x += 0.6) {
      faces.push(ground([x - 0.012, x + 0.012], range(side, PAVEMENT_Z, houseZ), Y.joint, palette.tileJoint));
    }
    for (let i = 1; i < 6; i++) {
      const z = PAVEMENT_Z + i * widthM / 6;
      faces.push(ground([-straightX, straightX], range(side, z - 0.012, z + 0.012), Y.joint, palette.tileJoint));
    }
    // Yellow paving with raised dots where people step off at both crossings.
    for (const x of [zebraX, midBlockX]) {
      faces.push(ground([x - 1.2, x + 1.2], range(side, PAVEMENT_Z + 0.05, PAVEMENT_Z + 0.65), Y.tactile, palette.tactile));
      for (let i = 0; i < 6; i++) for (const j of [0.2, 0.5]) {
        const [cx, cz] = [x - 1 + i * 0.4, PAVEMENT_Z + j];
        faces.push(ground([cx - 0.05, cx + 0.05], range(side, cz - 0.05, cz + 0.05), Y.tactile + 0.003, dim(palette.tactile, 0.82)));
      }
    }
    for (const end of [-1, 1]) faces.push(pavementCorner(end, side));
    // Drains along the kerb.
    for (const x of [-26, -10.5, 5.6, 17.2, 27.4]) {
      faces.push(ground([x - 0.35, x + 0.35], range(side, kerbZ - 0.42, kerbZ - 0.06), 0.004, palette.trim));
      for (let i = -3; i <= 3; i++) faces.push(ground([x + i * 0.09 - 0.018, x + i * 0.09 + 0.018], range(side, kerbZ - 0.39, kerbZ - 0.09), 0.009, palette.metal));
    }
  }
  // Tiled doorsteps, each house its own.
  const steps = [palette.tile, palette.benchStone, palette.roofGrey, palette.plasterOchre];
  for (const solid of layout.solids) {
    if (!/house-[ns]\d/.test(solid.id)) continue;
    const [[x0, x1]] = rangesOf(solid), side = Math.sign(solid.centerM[2]);
    faces.push(ground([x0 + 0.1, x1 - 0.1], range(side, houseZ - 0.6, houseZ), Y.tactile, steps[hashOf(solid.id) % steps.length]));
  }
  // The school yard: concrete slabs, a ring to line up round and a hopscotch.
  faces.push(ground([4, 29.5], [-11, -houseZ - 0.2], Y.tile, palette.yardConcrete), ground([14, 18], [-houseZ - 0.2, -houseZ], Y.tile, palette.yardConcrete));
  for (let x = 6.5; x < 29; x += 2.5) faces.push(ground([x, x + 0.02], [-11, -6.7], Y.joint, dim(palette.yardConcrete)));
  faces.push(ground([4, 29.5], [-8.86, -8.84], Y.joint, dim(palette.yardConcrete)));
  for (let i = 0; i < 24; i++) {
    const p = (k, r) => [20.6 + Math.cos(k * Math.PI / 12) * r, Y.tactile, -8.85 + Math.sin(k * Math.PI / 12) * r];
    faces.push({ color: palette.roadWhite, points: [p(i, 1.5), p(i + 1, 1.5), p(i + 1, 1.42), p(i, 1.42)] });
  }
  for (const [i, [dx, dz]] of [[0, 0], [0.45, 0], [0.9, -0.23], [0.9, 0.23], [1.35, 0], [1.8, -0.23], [1.8, 0.23]].entries()) {
    const color = [palette.signYellow, palette.flowerPink, palette.can, palette.grassLight][i % 4];
    faces.push(ground([10 + dx - 0.2, 10 + dx + 0.2], [-9.4 + dz - 0.2, -9.4 + dz + 0.2], Y.tactile, color));
  }
  // Asphalt repairs and manhole covers.
  for (const [x, z, sx, sz, shade] of [[-20, -1.2, 2.4, 1.1, 1], [3, 1.1, 1.6, 0.9, 1], [24, -0.8, 1.8, 1.4, 1], [-27, 0.9, 1.5, 2, 1.12],
    [-10, -2.2, 3.4, 0.7, 1.1], [13.4, -1.2, 1.3, 1.8, 0.94], [27.6, 2, 2, 0.8, 1.1]]) {
    faces.push(ground([x - sx / 2, x + sx / 2], [z - sz / 2, z + sz / 2], 0.003, dim(palette.asphaltPatch, shade)));
  }
  for (const [x, z] of [[-8, -1.6], [5.5, -1.4], [-22, 1.5], [22.5, 1.4]]) {
    const ring = (r, y, color) => faces.push({ color, points: Array.from({ length: 12 }, (_, i) =>
      [x + Math.cos(i * Math.PI / 6) * r, y, z - Math.sin(i * Math.PI / 6) * r]) });
    ring(0.4, 0.005, palette.trim);
    ring(0.33, 0.008, palette.metal);
  }
  return faces;
}

/** SLOW, in each lane, for drivers still coming to the school and its zebra. */
const ROAD_WORDS = [{ text: 'CHẬM', x: -20.6, z: 1.5, heading: 1 }, { text: 'CHẬM', x: 27.6, z: -1.5, heading: -1 }];

/** Yellow dashes, the zebra with its stop lines, words on the road, the cross streets and both parking gaps. */
function roadMarkings(layout) {
  const faces = [], line = (xs, zs, color = palette.roadWhite) => faces.push(ground(xs, zs, Y.line, color));
  for (let x = -straightX + 1.5; x + 2 <= straightX - 0.5; x += 5) {
    if (x + 2 > zebraX - zebraHalfWidthM - 1 && x < zebraX + zebraHalfWidthM + 1) continue;
    line([x, x + 2], [-0.075, 0.075], palette.roadYellow);
  }
  for (let z = -2.5; z <= 2.5; z += 1) line([zebraX - zebraHalfWidthM, zebraX + zebraHalfWidthM], [z - 0.25, z + 0.25]);
  // Each stops drivers on their own side of the road.
  const stop = zebraHalfWidthM + 1;
  line([zebraX - stop - 0.3, zebraX - stop], [0.2, 2.8]);
  line([zebraX + stop, zebraX + stop + 0.3], [-2.8, -0.2]);
  // Stretched along the road, as drivers see it.
  for (const { text, x, z, heading } of ROAD_WORDS) {
    const at = (s, y, w) => [x + heading * y * 1.9, w, z + heading * s];
    faces.push(...lettering({ at }, text, [0, 0], 0.8, 2.2, Y.line, palette.roadWhite));
  }
  // The cross streets: dashes down the middle, and a flush pavement along the far houses.
  const [near, far] = crossX;
  for (const side of [-1, 1]) {
    const across = (a, b) => [side * a, side * b].sort((p, q) => p - q), middle = (near + far) / 2;
    for (let z = -edgeZ + 1; z + 2 < edgeZ; z += 5) line(across(middle - 0.075, middle + 0.075), [z, z + 2], palette.roadYellow);
    line(across(far - 1.2, far), [-edgeZ, edgeZ], palette.sidewalkTile);
    faces.push(ground(across(far - 1.32, far - 1.2), [-edgeZ, edgeZ], Y.line + 0.002, palette.kerb));
    for (let z = -14; z <= 14; z += 1.2) faces.push(ground(across(far - 1.2, far), [z - 0.015, z + 0.015], Y.line + 0.002, palette.tileJoint));
  }
  return [facesGeometry(faces), ...layout.parkingSpots.flatMap((spot) => regionOutline(spot, palette.roadWhite))];
}

// --- The map -----------------------------------------------------------------------------------

/**
 * Everything drawn on the street's solids and over them, by mesh, with what the tests check: the
 * `words` on the walls, the windows and other `openings`, and what is `hung` between the houses.
 */
export function twoWayArt(layout) {
  const dims = environmentDimensions[layout.id];
  // Drawing one thing may add faces to another mesh: over-head parts to the houses, lamps to the unlit one.
  const out = { over: [], lit: [], lamps: [], words: [], openings: [], leaves: [] };
  const walls = wallsOf(layout.solids);
  const buildings = walls.flatMap((solid) => (solid.id === 'two-way-school' ? school(solid, out) : house(solid, walls, dims, out)));
  const draw = { bench, bin, cafe, cart, curb, fence, flagpole, gate, plants, pole, shelter, sign, stall, 'tree-trunk': tree };
  const furniture = layout.solids.filter(({ art }) => art !== 'building').flatMap((solid) => {
    if (!draw[solid.art]) throw new RangeError(`two-way: no drawing for art class ${solid.art}`);
    return draw[solid.art](solid, out);
  });
  const hung = hangings(layout, out);
  // What lies on the ground face down is never seen.
  const seen = (faces) => faces.filter(({ points }) => points.some(([, y]) => y > 0.001));
  return { buildings: seen([...buildings, ...out.over]), furniture: seen([...furniture, ...hung]), hung, leaves: out.leaves, lit: out.lit, lamps: out.lamps,
    words: out.words, roadWords: ROAD_WORDS, openings: out.openings };
}

/**
 * Authors the two-way street under `root`: Ground, StreetSurface, ParkingMarkings, WallsAndCurbs
 * (BuildingSolids, FurnitureSolids and LampsAndShopsLit, then PropTemplates) and the hidden
 * PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean, mapLamps?: boolean }} [options]
 */
export function authorTwoWay({ root, addNode, addMesh, box }, layout, { pedestrians = true, mapLamps = false } = {}) {
  const dims = environmentDimensions[layout.id];
  const add = (name, parent, faces, color, parts = []) =>
    addMesh(name, parent, mergeChecked(name, [facesGeometry(faces), ...parts]), color);
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.asphalt);
  add('StreetSurface', root, streetSurface(layout), palette.sidewalkTile);
  addMesh('RoadMarkings', addNode('ParkingMarkings', root), mergeChecked('RoadMarkings', roadMarkings(layout)), palette.roadWhite);
  const art = twoWayArt(layout), walls = addNode('WallsAndCurbs', root);
  add(solidsMeshName('building'), walls, art.buildings, palette.concrete);
  add(solidsMeshName('furniture'), walls, art.furniture, palette.concrete, art.leaves);
  addShining({ addNode, addMesh }, 'LampsAndShopsLit', walls, art, 'shops', mapLamps);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
