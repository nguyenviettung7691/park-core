// SPDX-License-Identifier: CC-BY-NC-4.0
import { facesGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import { alleyFronts, alleyPlaster, hiddenFronts } from './alley-fronts.mjs';
import {
  DECOR_MAX_M, blob, hashOf, mergeChecked, openStretches, regionOutline, sideFaces, solidsMeshName,
} from './layout-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';
import {
  airConditioner, awning, barredWindow, bunting, cable, doorCanopy, doubleDoor, downPipe, flag, flowerPot, foldingGate,
  hangingBalcony, herbBox, leafTuft, letterBox, meterBoxes, numberPlate, plasticStool, posters, ribbon, rollerShutter,
  roofTank, shopInside, shutteredWindow, wallCables, wallLamp, washingLine, windowCage,
} from './street-details.mjs';
import {
  block, boardFrame, boxFaces, frameOf, ground, lettering, letteringWidth, rangesOf, recess, rect, solidFaces, wallAround,
} from './wall-art.mjs';

// Original low-poly Vietnamese residential alley (ngõ), issues #52 and #117. Narrow tube houses in
// faded plaster with roller shutters, folding iron gates, small open shops, meters, painted
// telephone numbers and balconies full of plants; washing, bunting and cable bundles hang over the lanes.
// `alley-fronts.mjs` says what stands on each front. What is drawn on a solid stays inside its
// collider box + DECOR_MAX_M; only over HEADROOM_M does anything reach further out.
//
// Few meshes, as each costs a draw call: the houses with all that is fixed to them, the furniture
// with all that hangs over the lanes, and `LampsAndShopsLit`, unlit parts that shine at night.

const W = DECOR_MAX_M;
/** Nothing that leaves its solid hangs lower than this. */
const HEADROOM_M = 2.2;
/** Bottom of the shop signs' lettering and of the cable bundles along the walls. */
const SIGN_Y = 3.06, CABLE_Y = 3.66;

/** Reach of the small roofs over doors: short, as the chase camera looks along the walls. */
const CANOPY_M = 0.42;

const PLASTER = [palette.plasterYellow, palette.plasterMint, palette.plasterRose, palette.plasterSky,
  palette.plasterCream, palette.plasterOchre];
const ROOFS = [palette.roofRed, palette.roofTin, palette.roofGrey, palette.roofRed, palette.roofTin];
/** Board and letter colours of the shop signs. */
const SIGNS = {
  red: [palette.signRed, palette.flagYellow], blue: [palette.signBlue, palette.trafficWhite],
  green: [palette.signGreen, palette.trafficWhite], yellow: [palette.signYellow, palette.signRed],
  white: [palette.signWhite, palette.signRed], cream: [palette.signWhite, palette.signBlue],
  orange: [palette.signOrange, palette.trafficWhite],
};
const SHOP_WALLS = [palette.shopWall, palette.shopWallGreen, palette.shopWallBlue];
const CLOTHES = [['shirt', palette.awningWhite], ['trousers', palette.signBlue], ['towel', palette.flowerPink],
  ['shirt', palette.signRed], ['shirt', palette.plasterSky], ['trousers', palette.trim], ['towel', palette.signYellow],
  ['shirt', palette.canopyBright]];
/** `count` garments, starting at a different one on each line. */
const clothes = (count, from) => Array.from({ length: count }, (_, i) => CLOTHES[(from + i * 3) % CLOTHES.length]);

const SIDES = { e: [0, 1], w: [0, -1], s: [2, 1], n: [2, -1] };
const sideName = (axis, sign) => Object.keys(SIDES).find((name) => SIDES[name][0] === axis && SIDES[name][1] === sign);

/** The frame of one side of a solid; `sOf` turns a world x or z along it into its `s`. */
function wallFrame(solid, axis, sign) {
  const [cx, , cz] = solid.centerM;
  return { ...frameOf(solid, axis, sign), axis, sign, topM: 2 * solid.halfExtentsM[1],
    sOf: (world) => (axis === 0 ? sign * (cz - world) : sign * (world - cx)) };
}

/** An upright plane across world x (`axis` 0) or z at `plane`, with `sOf` like a `wallFrame`. */
const planeFrame = (axis, sign, plane) => ({ ...boardFrame(axis === 0 ? plane : 0, axis === 0 ? 0 : plane, axis, sign), axis, sign,
  sOf: (world) => (axis === 0 ? -sign * world : sign * world) });

/** Writes on a wall and keeps a note of it, so that the tests can check where every word is. */
function write(out, frame, text, [s, y], capM, maxWidthM, w, color, board = false) {
  const widthM = Math.min(letteringWidth(text) * capM, maxWidthM);
  out.words.push({ text, at: frame.at(s, y, 0), axis: frame.axis, sign: frame.sign, widthM, capM, board });
  return lettering(frame, text, [s, y], capM, maxWidthM, w, color);
}

const noteOpening = (out, frame, name, s, [y0, y1], widthM) =>
  out.openings.push({ name, at: frame.at(s, y0, 0), axis: frame.axis, sign: frame.sign, widthM, heightM: y1 - y0 });

/** What closes the lanes: the fronts behind the furniture are drawn too. */
const wallsOf = (solids) => solids.filter(({ art }) => art === 'building' || art === 'wall');

/** The stretches of a side that a lane runs past, in the `s` of its frame; the blocks' outer sides have none. */
function laneStretches(solid, face, walls, dims) {
  const { axis, sign, depthHalf } = face;
  if (sign * solid.centerM[axis] + depthHalf > dims[axis] / 2 - 0.6) return [];
  // `openStretches` measures along +x or +z; a frame to its viewer's right.
  const flip = axis === 0 ? -sign : sign;
  return openStretches(solid, face, walls, dims).map((ends) => ends.map((u) => u * flip).sort((a, b) => a - b));
}

// --- What stands on a front --------------------------------------------------------------------

/** The heights of an upper window that fits a wall `topM` high. */
const upperY = (topM, level) => (level === 2 ? [6.25, topM - 0.4] : [topM < 5.3 ? 3.98 : 4.12, Math.min(5.1, topM - 0.36)]);

/**
 * How each kind of item is drawn: (frame, s, options, out, variant) => faces for the houses' mesh.
 * A kind that opens the wall has an entry in `OPENINGS` too.
 */
const KINDS = {
  /** One of `alleyDoors`: walkers come out of it, so its size is fixed. */
  door: (frame, s, { canopy = true }, out, variant) => [
    rect(frame, [s - 0.475, s + 0.475], [0.1, 2.2], 0.03, palette.doorWood),
    ...[[0.28, 1], [1.16, 2.02]].map((y) => rect(frame, [s - 0.33, s + 0.33], y, 0.036, palette.doorWood.map((c) => c * 0.75))),
    ...block(frame, [s - 0.65, s + 0.65], [0, 0.14], [0, W], palette.tile),
    ...canopy ? doorCanopy(frame, s, ROOFS[variant % ROOFS.length], CANOPY_M) : [],
  ],
  double: (frame, s, { color, canopy = true }, out, variant) => [
    ...doubleDoor(frame, s, color, variant % 2 ? out.lit : null),
    ...canopy ? doorCanopy(frame, s, ROOFS[variant % ROOFS.length], CANOPY_M) : [],
  ],
  folding: (frame, s, { width, color }) => foldingGate(frame, s, width, color),
  shutter: (frame, s, { width, color, ad, text, colors }, out) => [
    ...rollerShutter(frame, s, width, color),
    ...ad ? KINDS.ad(frame, s, { ...ad, width: width - 0.5, y: 1.15, w: 0.034 }, out) : [],
    ...text ? KINDS.sign(frame, s, { text, colors, width }, out) : [],
  ],
  bars: (frame, s, { width, foot = 0.95 }, out) => {
    noteOpening(out, frame, 'barred window', s, [foot, 2.15], width);
    return barredWindow(frame, s, [foot, 2.15], width);
  },
  /** A shop open to the lane: what is inside shines at night. */
  shop: (frame, s, { width, kind, text, colors, depth = 1.5, awning: color }, out, variant) => {
    const [s0, s1] = [s - width / 2, s + width / 2];
    out.lit.push(...recess(frame, { s: [s0, s1], y: [0.12, 2.6] }, depth, SHOP_WALLS[variant % SHOP_WALLS.length],
      palette.shopFloor),
      ...shopInside(frame, kind, [s0, s1], depth, variant));
    const faces = [...block(frame, [s0 - 0.1, s1 + 0.1], [0, 0.12], [0, W], palette.tile),
      ...KINDS.sign(frame, s, { text, colors, width }, out)];
    if (kind === 'window') {
      for (let i = 0; i <= 3; i++) {
        const at = s0 + 0.04 + i * (width - 0.08) / 3;
        faces.push(rect(frame, [at - 0.035, at + 0.035], [0.12, 2.6], 0.012, palette.windowFrame));
      }
    }
    if (color) out.over.push(...awning(frame, [s0, s1], color, 0.55));
    return faces;
  },
  sign: (frame, s, { text, colors, width }, out) => {
    const [board, ink] = SIGNS[colors];
    return [...block(frame, [s - width / 2, s + width / 2], [2.99, 3.4], [0, 0.035], board),
      ...write(out, frame, text, [s, SIGN_Y], 0.2, width - 0.25, 0.041, ink)];
  },
  up: (frame, s, { width = 0.85, color, level = 1, open = true, cage, out: reachM = 0.4 }, out, variant) => {
    const y = upperY(frame.topM, level);
    noteOpening(out, frame, 'upper window', s, y, width);
    // A concrete ledge keeps the rain off.
    out.over.push(...block(frame, [s - width / 2 - 0.1, s + width / 2 + 0.1], [y[1] + 0.04, y[1] + 0.1],
      [0, 0.19], palette.coping));
    if (!cage) return shutteredWindow(frame, s, y, width, color, open, open && variant % 5 === 0 ? out.lit : null);
    out.over.push(...[-1, 1].flatMap((side) => potted(frame, s + side * width * 0.3, y[0] - 0.12, reachM / 2, variant + side + 1)));
    out.over.push(...windowCage(frame, [s - width / 2 - 0.12, s + width / 2 + 0.12],
      [y[0] - 0.12, y[1] + 0.05], reachM, palette.metal));
    return [rect(frame, [s - width / 2, s + width / 2], y, 0.012, palette.windowFrame),
      ...[-1, 1].map((side) => rect(frame, [s + side * width / 4 - width / 4 + 0.05, s + side * width / 4 + width / 4 - 0.05],
        [y[0] + 0.06, y[1] - 0.06], 0.02, palette.glass))];
  },
  balcony: (frame, s, { width, color, washing, cage }, out, variant) => {
    const [s0, s1] = [s - width / 2, s + width / 2], reachM = 0.55;
    out.over.push(...hangingBalcony(frame, [s0, s1], variant, reachM),
      ...[0.12, 0.5, 0.9].flatMap((t, i) => potted(frame, s0 + t * width, 3.98, reachM - 0.24, variant + i)));
    if (cage) {
      const top = 5.98;
      for (let i = 0; i <= 9; i++) {
        const at = s0 + 0.02 + i * (width - 0.04) / 9;
        out.over.push(rect(frame, [at - 0.012, at + 0.012], [4.93, top], reachM - 0.035, palette.metal));
      }
      out.over.push(...block(frame, [s0, s1], [top, top + 0.05], [0, reachM], palette.roofTin));
    }
    if (washing) {
      clothes(3, variant).forEach(([, paint], i) => {
        const at = s0 + width * (0.3 + i * 0.22);
        out.over.push(rect(frame, [at - 0.2, at + 0.2], [4.3 + (i % 2) * 0.12, 4.94], reachM - 0.01, paint));
      });
    }
    noteOpening(out, frame, 'balcony door', s, [4, 5.9], 1.7);
    const faces = [rect(frame, [s - 0.85, s + 0.85], [3.98, 5.92], 0.012, palette.windowFrame)];
    for (const side of [-1, 1]) {
      const pane = [s + side * 0.4 - 0.36, s + side * 0.4 + 0.36], shining = variant % 2 === 0;
      faces.push(rect(frame, pane, [4, 4.95], 0.022, color));
      (shining ? out.lit : faces).push(rect(frame, pane, [5, 5.84], 0.022, shining ? palette.windowWarm : palette.glass));
    }
    return faces;
  },
  /** A room open to the lane behind a railing, with plants. */
  loggia: (frame, s, { width }, out) => {
    const [s0, s1] = [s - width / 2, s + width / 2], [y0, y1] = OPENINGS.loggia({ width }).y;
    noteOpening(out, frame, 'loggia', s, [y0, y1], width);
    const faces = [...recess(frame, { s: [s0, s1], y: [y0, y1] }, 0.9, palette.plasterCream, palette.tile),
      rect(frame, [s - 0.95, s - 0.1], [y0, y0 + 1.75], -0.88, palette.doorWood),
      rect(frame, [s + 0.25, s + 1.05], [y0 + 0.7, y0 + 1.6], -0.88, palette.glass)];
    for (const y of [y0 + 0.1, y0 + 0.9]) faces.push(rect(frame, [s0, s1], [y, y + 0.05], 0.03, palette.gateMetal));
    const bars = Math.round(width / 0.2);
    for (let i = 1; i < bars; i++) {
      const at = s0 + i * width / bars;
      faces.push(rect(frame, [at - 0.013, at + 0.013], [y0 + 0.1, y0 + 0.9], 0.024, palette.gateMetal));
    }
    for (const [i, t] of [0.12, 0.34, 0.66, 0.88].entries()) {
      const [x, , z] = frame.at(s0 + t * width, 0, -0.3);
      faces.push(...flowerPot([x, y0, z], 0.14, 0.24, palette.pot),
        ...leafTuft([x, y0 + 0.24, z], 0.26, 0.7, i % 2 ? palette.leaf : palette.canopyBright, 7, i));
    }
    return faces;
  },
  /** Pierced blocks that let a stairwell breathe. */
  vents: (frame, s, { y = 4.35 }) => [
    ...block(frame, [s - 0.3, s + 0.3], [y, y + 0.6], [0, 0.03], palette.plasterCream),
    ...[0, 1, 2].flatMap((row) => [0, 1, 2].map((column) => rect(frame, [s - 0.27 + column * 0.19, s - 0.11 + column * 0.19],
      [y + 0.03 + row * 0.19, y + 0.19 + row * 0.19], 0.036, palette.trim))),
  ],
  flag: (frame, s, options, out) => {
    out.over.push(...flag(frame, s));
    return [];
  },
  ac: (frame, s, { y = 2.84 }) => airConditioner(frame, s, y),
  meters: (frame, s, { count = 2 }) => meterBoxes(frame, s, 2.3, count, CABLE_Y - 0.16),
  post: (frame, s) => letterBox(frame, s, 1.15, palette.signBlue),
  number: (frame, s, { text }) => numberPlate(frame, s, 1.8, text),
  posters: (frame, s, { count }, out, variant) => posters(frame, s, 1.05, variant, count),
  pipe: (frame, s) => downPipe(frame, s, [0.05, frame.topM - 0.3], palette.coping),
  lamp: (frame, s, options, out) => {
    const { arm, lit } = wallLamp(frame, s, 2.82);
    out.lit.push(...lit);
    return arm;
  },
  ad: (frame, s, { lines, color, width, y, w = 0.012 }, out) => {
    const step = 0.36;
    return lines.flatMap((line, i) =>
      write(out, frame, line, [s, y + (lines.length - 1 - i) * step], 0.2, width, w, color));
  },
  /** The ward's notice board. */
  notices: (frame, s, options, out) => [
    ...block(frame, [s - 0.72, s + 0.72], [1, 2.12], [0, 0.03], palette.signBlue),
    rect(frame, [s - 0.65, s + 0.65], [1.06, 1.78], 0.034, palette.shopWallGreen),
    ...write(out, frame, 'TỔ DÂN PHỐ 5', [s, 1.87], 0.11, 1.2, 0.036, palette.trafficWhite),
    ...posters(frame, s, 1.12, 0, 3).map(({ color, points }) => ({ color,
      points: points.map((point) => point.map((value, axis) => value + (axis === frame.axis ? frame.sign * 0.026 : 0))) })),
  ],
};
/** Kinds the wall is open behind, by the opening they need. */
const OPENINGS = {
  shop: ({ width }) => ({ width, y: [0.12, 2.6] }),
  loggia: ({ width }) => ({ width, y: [3.98, 5.85] }),
};

/** A pot of leaves standing `wM` out from a wall. */
function potted(frame, s, y, wM, variant) {
  const [x, , z] = frame.at(s, 0, wM), green = [palette.leaf, palette.canopyBright, palette.palmFrond][variant % 3];
  return [...flowerPot([x, y, z], 0.09, 0.16, variant % 2 ? palette.pot : palette.coping),
    ...leafTuft([x, y + 0.16, z], 0.2, 0.4, green, 6, variant)];
}

/** Kinds of item over the ground floor. */
const UPSTAIRS = ['up', 'balcony', 'loggia', 'flag', 'vents'];

/** Bricks showing where the plaster has come off, clear of all that is fixed to it. */
function bareBricks(frame, [s0, s1], items, upstairs, variant) {
  const width = 0.5 + (variant % 3) * 0.14, height = 0.4 + (variant % 4) * 0.1;
  const y = upstairs ? 5.2 : [0.95, 1.6, 2.3][variant % 3];
  if (y + height > frame.topM - 0.3) return [];
  const taken = items.filter(([kind]) => kind === 'pipe' || UPSTAIRS.includes(kind) === upstairs)
    .map(([, where, { width: w = 0.8 } = {}]) => [frame.sOf(where), (w + width) / 2 + 0.3]);
  // The first free place along the wall, if there is one.
  const s = Array.from({ length: 12 }, (_, i) => s0 + 0.35 + (s1 - s0 - 0.7) * ((variant * 0.61 + i * 0.29) % 1))
    .find((at) => taken.every(([middle, reach]) => Math.abs(at - middle) > reach));
  if (s === undefined) return [];
  const rough = [[-1, -0.3], [-0.72, -0.85], [0.2, -1], [0.9, -0.7], [1, 0.15], [0.62, 0.9], [-0.25, 1], [-0.88, 0.5]];
  const at = (u, v, w) => frame.at(s + u * width / 2, y + v * height / 2, w);
  const faces = [{ color: palette.roofRed, points: rough.map(([u, v]) => at(variant % 2 ? u : -u, v, 0.0075)) }];
  for (const v of [-0.45, -0.1, 0.25, 0.58]) {
    const reach = 0.86 - Math.abs(v) * 0.3;
    faces.push(rect(frame, [s - reach * width / 2, s + reach * width / 2],
      [y + v * height / 2, y + v * height / 2 + 0.016], 0.0105, palette.coping));
  }
  return faces;
}

/** Coping along the top of a front, its grimy foot and the odd patch where the plaster has come off. */
function wornFront(frame, [s0, s1], variant) {
  const faces = [...block(frame, [s0, s1], [frame.topM - 0.26, frame.topM], [0, W], palette.coping),
    rect(frame, [s0, s1], [0, 0.42], 0.004, palette.grime)];
  const stains = s1 - s0 > 1.6 ? 2 : 1;
  for (let i = 0; i < stains; i++) {
    const s = s0 + (s1 - s0) * ((variant * 0.37 + i * 0.55) % 1), h = 0.35 + ((variant + i) % 3) * 0.25;
    const [a, b] = [Math.max(s0, s - 0.09), Math.min(s1, s + 0.09)];
    // Rain has run down from the coping.
    faces.push({ color: palette.grime.map((c, k) => (c + frame.plaster[k]) / 2), points: [frame.at(a, frame.topM - 0.26, 0.004),
      frame.at(b, frame.topM - 0.26, 0.004), frame.at((a + b) / 2, frame.topM - 0.26 - h, 0.004)] });
  }
  return faces;
}

/** One side of a house that opens on a lane: its wall round the openings, and all that is on it. */
function front(frame, stretches, items, variant, out) {
  const openings = items.filter(([kind]) => OPENINGS[kind]).map(([kind, where, options]) => {
    const { width, y } = OPENINGS[kind](options), s = frame.sOf(where);
    return { s: [s - width / 2, s + width / 2], y };
  }).sort((a, b) => a.y[0] - b.y[0]);
  return [
    ...wallAround(frame, [-frame.half, frame.half], [0, frame.topM], openings, frame.plaster),
    ...stretches.flatMap((stretch, i) => wornFront(frame, stretch, variant + i)),
    ...stretches.flatMap((stretch, i) => [false, true].flatMap((upstairs) => bareBricks(frame, stretch, items, upstairs,
      variant + i))),
    ...items.flatMap(([kind, where, options = {}], i) => KINDS[kind](frame, frame.sOf(where), options, out, variant + i)),
  ];
}

/** The long wall of a block past a gateway, as a row of houses. */
function hiddenRow(frame, [s0, s1], variant, out) {
  const count = Math.max(1, Math.round((s1 - s0) / 4.2)), step = (s1 - s0) / count;
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [s0 + i * step, s0 + (i + 1) * step], middle = (a + b) / 2;
    const plaster = PLASTER[(variant + i * 2) % PLASTER.length], house = { ...frame, plaster };
    const items = step < 2.6 ? [['pipe', 0]] : hiddenFronts[(variant + i) % hiddenFronts.length];
    return [rect(frame, [a, b], [0, frame.topM], 0, plaster), ...wornFront(house, [a, b], variant + i),
      ...items.flatMap(([kind, where, options = {}], k) => KINDS[kind](house, middle + where, options, out, variant + i + k))];
  }).flat();
}

// --- Houses and roofs --------------------------------------------------------------------------

/** Ribs across a tin roof, or the parapet, tank and plants of a flat one. */
function roofTop([[x0, x1], [, topM], [z0, z1]], [axis, sign], variant, maxY, bare) {
  const faces = [];
  const [w, d] = [x1 - x0, z1 - z0], alongX = w > d;
  if (variant % 5 !== 2 && variant % 5 !== 0) {
    const ribs = Math.min(8, Math.round((alongX ? w : d) / 0.7));
    for (let i = 1; i < ribs; i++) {
      const at = (alongX ? x0 + w * i / ribs : z0 + d * i / ribs);
      const dark = ROOFS[variant % ROOFS.length].map((c) => c * 0.8);
      const across = [at - 0.05, at + 0.05];
      faces.push(alongX ? ground(across, [z0, z1], topM + 0.012, dark) : ground([x0, x1], across, topM + 0.012, dark));
    }
  } else if (topM + 0.75 < maxY) {
    for (const [xs, zs] of [[[x0, x1], [z0, z0 + 0.1]], [[x0, x1], [z1 - 0.1, z1]], [[x0, x0 + 0.1], [z0 + 0.1, z1 - 0.1]],
      [[x1 - 0.1, x1], [z0 + 0.1, z1 - 0.1]]]) faces.push(...boxFaces(xs, [topM, topM + 0.32], zs, palette.coping));
    for (const t of [0.25, 0.45, 0.7]) {
      const at = [x0 + w * t, topM, z0 + 0.4];
      faces.push(...flowerPot(at, 0.15, 0.2, palette.pot),
        ...leafTuft([at[0], topM + 0.2, at[2]], 0.28, 0.5, palette.leaf, 6, t * 10));
    }
  }
  if (bare) return faces;
  // Near the front, where the lane sees them.
  const place = (along, back) => (axis === 0 ? [sign > 0 ? x1 - back : x0 + back, topM, z0 + d * along]
    : [x0 + w * along, topM, sign > 0 ? z1 - back : z0 + back]);
  if (topM + 1.05 < maxY) faces.push(...roofTank(place(0.3, 0.85), axis === 2));
  else if (topM + 0.7 < maxY) {
    const [x, y, z] = place(0.7, 0.4), top = Math.min(maxY - 0.1, y + 1.2);
    faces.push(...boxFaces([x - 0.015, x + 0.015], [y, top], [z - 0.015, z + 0.015], palette.metal));
    for (const [i, up] of [0.05, 0.2, 0.35].entries()) {
      const reach = 0.36 - i * 0.07;
      const end = (side) => (axis === 0 ? [x, top - up, z + side * reach] : [x + side * reach, top - up, z]);
      faces.push(...ribbon(end(-1), end(1), 0.022, palette.metal));
    }
  }
  return faces;
}

/** The roofs of a block behind the fronts: many small ones, each with its own colour. */
function blockRoofs([[x0, x1], [, topM], [z0, z1]], variant, maxY) {
  const [columns, rows] = [Math.max(1, Math.round((x1 - x0) / 4.5)), Math.max(1, Math.round((z1 - z0) / 4.5))];
  return Array.from({ length: columns * rows }, (_, i) => {
    const [c, r] = [i % columns, Math.floor(i / columns)];
    const xs = [x0 + (x1 - x0) * c / columns, x0 + (x1 - x0) * (c + 1) / columns];
    const zs = [z0 + (z1 - z0) * r / rows, z0 + (z1 - z0) * (r + 1) / rows];
    const color = ROOFS[(variant + i * 3 + r) % ROOFS.length];
    const faces = [ground(xs, zs, topM, color)];
    if ((variant + i) % 4 === 0 && xs[1] - xs[0] > 2 && zs[1] - zs[0] > 2 && topM + 1.05 < maxY) {
      faces.push(...roofTank([(xs[0] + xs[1]) / 2, topM, (zs[0] + zs[1]) / 2], i % 2 === 0));
    }
    return faces;
  }).flat();
}

/** The side of a house that its first front is on. */
const frontOf = (id) => SIDES[Object.keys(alleyFronts).find((key) => key.startsWith(`${id} `))?.split(' ')[1] ?? 'e'];

/** No tank there: overhead cables pass low over the roof. */
const BARE_ROOFS = ['house-w4', 'house-s6', 'house-c6'];

/** One house or block: every side, and the roof. */
function building(solid, walls, dims, out) {
  const id = solid.id.replace('alley-', ''), variant = hashOf(solid.id), ranges = rangesOf(solid);
  const plaster = alleyPlaster[id] ?? PLASTER[variant % PLASTER.length];
  const block = id.startsWith('block-');
  const faces = block ? blockRoofs(ranges, variant, dims[1])
    : [ground(ranges[0], ranges[2], ranges[1][1], ROOFS[variant % ROOFS.length]),
      ...roofTop(ranges, frontOf(id), variant, dims[1], BARE_ROOFS.includes(id))];
  for (const face of sideFaces(solid)) {
    const { axis, sign, halfU } = face;
    const frame = { ...wallFrame(solid, axis, sign), plaster };
    const stretches = laneStretches(solid, face, walls, dims);
    const items = alleyFronts[`${id} ${sideName(axis, sign)}`];
    if (items) {
      if (stretches.length === 0) throw new RangeError(`alley: nothing is seen of the ${sideName(axis, sign)} side of ${id}`);
      faces.push(...front(frame, stretches, items, variant, out));
    }
    else if (block && stretches.length > 0) {
      // What no lane reaches stays a plain wall.
      let from = -halfU;
      for (const stretch of stretches.sort((a, b) => a[0] - b[0])) {
        if (stretch[0] > from + 1e-6) faces.push(rect(frame, [from, stretch[0]], [0, frame.topM], 0, plaster));
        faces.push(...hiddenRow(frame, stretch, variant + axis, out));
        from = stretch[1];
      }
      if (from < halfU - 1e-6) faces.push(rect(frame, [from, halfU], [0, frame.topM], 0, plaster));
    } else {
      faces.push(...front(frame, stretches, [], variant, out));
    }
  }
  return faces;
}

// --- Furniture ---------------------------------------------------------------------------------

/** The shut iron gate behind the start, or the brick wall across the cross lane's end. */
function wall(solid, out) {
  const [axis, sign] = solid.id === 'alley-gate-a' ? SIDES.n : SIDES.w;
  const frame = wallFrame(solid, axis, sign), { half, topM } = frame;
  const faces = solidFaces(solid, solid.id === 'alley-gate-a' ? palette.plasterCream : palette.roofRed, palette.coping);
  faces.push(...block(frame, [-half, half], [topM - 0.16, topM], [0, W], palette.coping));
  if (solid.id === 'alley-gate-a') {
    for (const side of [-1, 1]) {
      const [a, b] = [side * 0.67 - 0.64, side * 0.67 + 0.64];
      faces.push(rect(frame, [a, b], [0.08, 2.3], 0.014, palette.gateMetal));
      for (const s of [a + 0.03, b - 0.03]) faces.push(rect(frame, [s - 0.03, s + 0.03], [0.08, 2.3], 0.03, palette.trim));
      for (const y of [0.08, 0.95, 2.24]) faces.push(rect(frame, [a, b], [y, y + 0.06], 0.03, palette.trim));
    }
    faces.push(...write(out, frame, 'CẤM ĐỖ XE', [0, 1.36], 0.3, 2.2, 0.04, palette.trafficWhite));
    // Spikes along the top.
    for (let s = -half + 0.2; s < half - 0.1; s += 0.25) {
      const at = (ds, y) => frame.at(s + ds, y, -0.1);
      faces.push({ color: palette.gateMetal, points: [at(-0.02, topM), at(0.02, topM), at(0, topM + 0.24)] });
    }
  } else {
    for (let row = 0; row < 11; row++) {
      const y = 0.06 + row * 0.22;
      faces.push(rect(frame, [-half, half], [y, y + 0.018], 0.004, palette.tileJoint));
      for (let s = -half + (row % 2 ? 0.45 : 0.24); s < half; s += 0.44) {
        faces.push(rect(frame, [s, s + 0.016], [y + 0.018, Math.min(y + 0.22, topM - 0.16)], 0.004, palette.tileJoint));
      }
    }
    faces.push(rect(frame, [-1.2, 1.2], [1.1, 1.85], 0.008, palette.plasterCream),
      ...write(out, frame, 'CẤM ĐỔ RÁC', [0, 1.3], 0.28, 2.1, 0.014, palette.signRed));
  }
  // Bougainvillea grows over both.
  const [x, , z] = frame.at(0, 0, -0.25);
  for (const [along, rx, y] of [[-1.1, 0.5, 2.78], [-0.65, 0.35, 2.68], [1.15, 0.45, 2.75]]) {
    const at = axis === 2 ? [along, y, 0] : [0, y, along];
    out.leaves.push(blob([x, 0, z], at, axis === 2 ? [rx, 0.3, 0.26] : [0.26, 0.3, rx],
      along < -1 ? palette.canopyDeep : palette.leaf, 6));
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4, across = Math.cos(a) * rx * 0.75, up = Math.sin(a) * 0.17;
      const p = (du, dv) => (axis === 2 ? [x + along + across + du, y + up + dv, z + sign * 0.27]
        : [x + sign * 0.27, y + up + dv, z + along + across + du]);
      faces.push({ color: palette.flowerPink, points: [p(-0.07, 0), p(0, -0.06), p(0.07, 0), p(0, 0.07)] });
    }
  }
  return faces;
}

/** The tea stall ("tra da"): a low table with its kettle, jars and glasses, stools, all under a tarpaulin. */
function teaStall(solid, out) {
  const [[x0, x1], [, topM], [z0, z1]] = rangesOf(solid), faces = [];
  for (const x of [x0 + 0.02, x1 - 0.02]) {
    for (const z of [z0 + 0.02, z1 - 0.02]) faces.push(...boxFaces([x - 0.02, x + 0.02], [0, topM],
      [z - 0.02, z + 0.02], palette.metal));
  }
  // The tarpaulin slopes from the wall behind, over the rear poles, to the front ones.
  const stripes = 6, step = (z1 - z0 + 0.2) / stripes;
  for (let i = 0; i < stripes; i++) {
    const [a, b] = [z0 - 0.1 + i * step, z0 - 0.1 + (i + 1) * step], color = i % 2 ? palette.awningWhite : palette.awningBlue;
    out.over.push({ color, points: [[x1 + 0.12, 2.27, b], [x1 + 0.12, 2.27, a], [-15, 2.86, a], [-15, 2.86, b]] },
      { color, points: [[x1 + 0.12, 2.2, b], [x1 + 0.12, 2.2, a], [x1 + 0.12, 2.27, a], [x1 + 0.12, 2.27, b]] });
  }
  const [tx, tz] = [x0 + 0.42, (z0 + z1) / 2 + 0.05];
  faces.push(...boxFaces([tx - 0.24, tx + 0.24], [0.4, 0.45], [tz - 0.36, tz + 0.36], palette.woodRail));
  for (const dx of [-0.2, 0.2]) for (const dz of [-0.31, 0.31]) {
    faces.push(...boxFaces([tx + dx - 0.02, tx + dx + 0.02], [0, 0.4], [tz + dz - 0.02, tz + dz + 0.02], palette.woodPost));
  }
  const item = (dx, dz, half, h, color, y = 0.45) => faces.push(...boxFaces([tx + dx - half, tx + dx + half], [y, y + h],
    [tz + dz - half, tz + dz + half], color));
  // The padded basket of the teapot, sweet jars, a stack of glasses, a bunch of bananas and a thermos.
  item(-0.1, -0.22, 0.1, 0.2, palette.goods);
  item(-0.1, -0.22, 0.04, 0.05, palette.signRed, 0.65);
  for (const [i, dz] of [0.02, 0.15, 0.28].entries()) {
    item(-0.13, dz, 0.055, 0.17, [palette.flowerPink, palette.signYellow, palette.awningOrange][i]);
    item(-0.13, dz, 0.045, 0.03, palette.signRed, 0.62);
  }
  for (const [dx, dz] of [[0.08, -0.24], [0.16, -0.12], [0.08, 0], [0.15, 0.1]]) item(dx, dz, 0.026, 0.09, palette.plasterOchre);
  item(0.1, 0.25, 0.07, 0.05, palette.flagYellow);
  faces.push(...boxFaces([x0 + 0.06, x0 + 0.3], [0, 0.32], [z0 + 0.1, z0 + 0.36], palette.can, palette.trafficWhite));
  for (const [i, [x, z]] of [[x1 - 0.2, z0 + 0.35], [x1 - 0.18, (z0 + z1) / 2 + 0.05], [x1 - 0.22, z1 - 0.28],
    [tx, z1 - 0.2]].entries()) {
    faces.push(...plasticStool([x, 0, z], 0.27, i % 3 ? palette.stoolBlue : palette.stoolRed));
  }
  return faces;
}

/** Pots and herb boxes along a wall. The outermost leaves reach the corners of the box a car runs into. */
function plants(solid) {
  const [[x0, x1], [, topM], [z0, z1]] = rangesOf(solid), faces = [], variant = hashOf(solid.id);
  const x = (x0 + x1) / 2, half = (x1 - x0) / 2;
  const count = Math.round((z1 - z0) / 0.45), step = (z1 - z0) / count;
  const greens = [palette.leaf, palette.canopyBright, palette.canopyDeep, palette.palmFrond];
  for (let i = 0; i < count; i++) {
    const z = z0 + (i + 0.5) * step, green = greens[(variant + i) % greens.length];
    const inner = i > 0 && i < count - 1;
    if (inner && i % 2 === 1) {
      faces.push(...boxFaces([x - half + 0.05, x + half - 0.05], [0, 0.18],
        [z - step / 2 + 0.03, z + step / 2 - 0.03], palette.kerb),
        ...herbBox([x - half + 0.03, x + half - 0.03], 0.18, [z - step / 2 + 0.02, z + step / 2 - 0.02], palette.grassLight));
      continue;
    }
    const pot = [palette.pot, palette.signBlue, palette.coping][(variant + i) % 3];
    faces.push(...flowerPot([x, 0, z], Math.min(0.16, half - 0.02), 0.3, pot),
      ...leafTuft([x, 0.3, z], half - 0.02, topM - 0.32, green, 9, i));
    if (i % 2 === 0) {
      for (const [dx, dy, dz] of [[-0.06, 0.32, 0.05], [0.07, 0.4, -0.04], [0, 0.48, 0.02]]) {
        const color = variant % 2 ? palette.flowerPink : palette.flowerYellow, r = 0.05;
        faces.push({ color, points: [[x + dx - r, 0.3 + dy, z + dz], [x + dx, 0.3 + dy, z + dz + r],
          [x + dx + r, 0.3 + dy, z + dz], [x + dx, 0.3 + dy, z + dz - r]] },
          { color, points: [[x + dx, 0.3 + dy - r, z + dz], [x + dx, 0.3 + dy, z + dz + r],
            [x + dx, 0.3 + dy + r, z + dz], [x + dx, 0.3 + dy, z + dz - r]] });
      }
    }
  }
  // Two long leaves out of the pots at either end, up to the corners.
  for (const [z, end] of [[z0 + step / 2, z0], [z1 - step / 2, z1]]) {
    for (const side of [x0, x1]) {
      faces.push({ color: greens[variant % greens.length], points: [[x - 0.02, 0.3, z], [x + 0.02, 0.3, z],
        [side, topM, end], [(x + side) / 2 - 0.03, topM * 0.7, (z + end) / 2]] });
    }
  }
  return faces;
}

/** A green wheeled bin with a darker lid. */
function bin(solid) {
  const [xs, [, topM], zs] = rangesOf(solid);
  return [...boxFaces([xs[0] + 0.03, xs[1] - 0.03], [0.07, topM - 0.12], [zs[0] + 0.03, zs[1] - 0.03], palette.binGreen),
    ...boxFaces(xs, [topM - 0.12, topM], zs, palette.gateMetal),
    ...[zs[0] + 0.02, zs[1] - 0.12].flatMap((z) => boxFaces([xs[0] + 0.02, xs[0] + 0.12], [0, 0.12], [z, z + 0.1], palette.tire))];
}

/** A wayside shrine on its column: incense, fruit and a red lamp under a small tiled roof. */
function shrine(solid, out) {
  const [[x0, x1], [, topM], [z0, z1]] = rangesOf(solid);
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2], floor = 0.92, eaves = topM - 0.2;
  const faces = [
    ...boxFaces([x0 + 0.06, x1 - 0.06], [0, 0.1], [z0 + 0.06, z1 - 0.06], palette.benchStone),
    ...boxFaces([x - 0.1, x + 0.1], [0.1, floor - 0.08], [z - 0.1, z + 0.1], palette.benchStone),
    ...boxFaces([x0 + 0.02, x1 - 0.02], [floor - 0.08, floor], [z0 + 0.02, z1 - 0.02], palette.benchStone),
    // Back and side walls, red inside.
    ...boxFaces([x0 + 0.05, x1 - 0.05], [floor, eaves], [z0 + 0.05, z0 + 0.09], palette.signRed),
    ...boxFaces([x0 + 0.05, x0 + 0.09], [floor, eaves], [z0 + 0.09, z1 - 0.1], palette.plasterYellow),
    ...boxFaces([x1 - 0.09, x1 - 0.05], [floor, eaves], [z0 + 0.09, z1 - 0.1], palette.plasterYellow),
    ...boxFaces([x - 0.05, x + 0.05], [floor, floor + 0.09], [z + 0.03, z + 0.13], palette.trafficWhite, palette.soil),
    ...boxFaces([x - 0.15, x - 0.07], [floor, floor + 0.07], [z + 0.02, z + 0.1], palette.awningOrange),
    ...boxFaces([x + 0.07, x + 0.12], [floor, floor + 0.13], [z + 0.04, z + 0.09], palette.signBlue),
    ...leafTuft([x + 0.095, floor + 0.13, z + 0.065], 0.07, 0.13, palette.flowerYellow, 5),
  ];
  for (const dx of [-0.02, 0, 0.02]) faces.push(...ribbon([x + dx, floor + 0.09, z + 0.08],
    [x + dx * 2, floor + 0.27, z + 0.08], 0.008, palette.signRed));
  for (const side of [-1, 1]) {
    out.lit.push(...boxFaces([x + side * 0.12 - 0.02, x + side * 0.12 + 0.02], [floor + 0.17, floor + 0.23],
      [z0 + 0.1, z0 + 0.13], palette.flagRed));
  }
  // Two tiled slopes, whose corners turn up.
  const ridge = topM;
  for (const side of [-1, 1]) {
    const edge = z + side * (z1 - z0) / 2;
    faces.push({ color: palette.roofRed, points: [[x0, eaves, edge], [x1, eaves, edge], [x1 - 0.06, ridge, z],
      [x0 + 0.06, ridge, z]] },
      { color: palette.roofRed.map((c) => c * 0.7),
        points: [[x0, eaves, edge], [x1, eaves, edge], [x1, eaves - 0.04, edge], [x0, eaves - 0.04, edge]] });
    for (const [corner, inward] of [[x0, 1], [x1, -1]]) {
      faces.push({ color: palette.roofRed.map((c) => c * 0.85), points: [[corner, eaves, edge],
        [corner + inward * 0.08, eaves + 0.04, edge - side * 0.04], [corner, topM, edge]] });
    }
  }
  for (const side of [x0 + 0.05, x1 - 0.05]) {
    faces.push({ color: palette.plasterYellow, points: [[side, eaves, z0], [side, eaves, z1], [side, ridge, z]] });
  }
  faces.push(...boxFaces([x0 + 0.04, x1 - 0.04], [eaves - 0.03, eaves - 0.01], [z0 + 0.04, z1 - 0.04], palette.roofRed));
  return faces;
}

/** Which way each pole's lamp hangs over the lane: [dx, dz]. */
const LAMP_SIDE = { 'alley-pole-a': [-1, 0], 'alley-pole-w': [1, 0], 'alley-pole-c': [-1, 0] };

/** A concrete power pole: crossarm, insulators, a cabinet, pasted papers and a street lamp. */
function pole(solid, out) {
  const [x, , z] = solid.centerM, [dx] = LAMP_SIDE[solid.id];
  const faces = [...solidFaces(solid, palette.polePale), ...posters(wallFrame(solid, 0, dx), 0, 1.2, 1, 1).map((face) => ({ ...face,
    points: face.points.map(([px, y, pz]) => [px, y, z + (pz - z) * 0.7]) }))];
  faces.push(...boxFaces([x - 0.6, x + 0.6], [6.6, 6.7], [z - 0.05, z + 0.05], palette.metal),
    ...boxFaces([x - 0.17, x + 0.17], [2.5, 3.1], [z + 0.11, z + 0.29], palette.shutterSlat));
  for (const at of [-0.5, -0.25, 0.25, 0.5]) faces.push(...boxFaces([x + at - 0.03, x + at + 0.03], [6.7, 6.82],
    [z - 0.03, z + 0.03], palette.trafficWhite));
  const head = [x + dx * 0.95, 5.75, z];
  faces.push(...ribbon([x, 5.35, z], head, 0.05, palette.metal),
    ...boxFaces([head[0] - 0.24, head[0] + 0.24], [5.74, 5.82], [z - 0.11, z + 0.11], palette.shutterSlat));
  out.lit.push(...boxFaces([head[0] - 0.2, head[0] + 0.2], [5.68, 5.74], [z - 0.08, z + 0.08], palette.light));
  return faces;
}

// --- Over the lanes ----------------------------------------------------------------------------

/** A painted board across the lane at one of the gateways, with greetings to drivers coming up to it. */
function archBoard([x0, x1], z, text, [board, ink], out) {
  const frame = planeFrame(2, 1, z);
  out.over.push(...boxFaces([x0, x1], [4.05, 4.65], [z - 0.12, z], board),
    ...boxFaces([x0, x1], [3.98, 4.05], [z - 0.14, z + 0.02], palette.flagYellow),
    ...boxFaces([x0, x1], [4.65, 4.72], [z - 0.14, z + 0.02], palette.flagYellow),
    ...write(out, frame, text, [(x0 + x1) / 2 - 0.15, 4.17], 0.27, 2.3, 0.012, ink, true));
}

/** Cables from pole to pole and along the walls, washing and bunting. */
function hangings(layout) {
  const at = (id) => layout.solids.find((solid) => solid.id === `alley-pole-${id}`).centerM;
  const [a, w, c] = ['a', 'w', 'c'].map(at);
  const faces = [];
  const span = (from, to, droopM) => {
    for (const [dx, dy, more, thick] of [[-0.25, 0.1, 0, 0.025], [0.25, 0.1, 0.08, 0.025], [0, -0.15, 0.05, 0.08],
      [0.05, -0.3, 0.15, 0.04]]) {
      faces.push(...cable([from[0] + dx, from[1] + dy, from[2]], [to[0] + (to[3] ?? 1) * dx, to[1] + dy * (to[3] ?? 1),
        to[2]], droopM + more, thick));
    }
  };
  span([a[0], 6.7, a[2]], [w[0], 6.7, w[2]], 0.25);
  // To brackets on the walls the spans gather to a point.
  for (const [from, to] of [[w, [-7.9, 5.45, -5.17]], [c, [10.43, 5.62, -4.1]], [c, [10.43, 6.2, -20.4]]]) {
    span([from[0], 6.7, from[2]], [...to, 0.12], 0.3);
    faces.push(...boxFaces([to[0] - 0.05, to[0] + 0.05], [to[1] - 0.12, to[1] + 0.06],
      [to[2] - 0.05, to[2] + 0.05], palette.metal));
  }
  const along = (axis, sign, plane, stops) => {
    const frame = planeFrame(axis, sign, plane);
    faces.push(...wallCables(frame, stops.map(frame.sOf).sort((p, q) => p - q), CABLE_Y));
  };
  along(0, 1, -13.6, [18.8, 15.4, 11.4, 7.6, 3.7]);
  along(0, 1, -13.6, [-4.9, -9.4]);
  along(0, -1, -10.4, [18.8, 15.8, 12, 8.2, 4, -0.3]);
  along(2, -1, 2.2, [0.12, 4.6, 9.2, 13.48]);
  along(2, 1, -5.2, [-10.3, -7.2, -4.12]);
  along(2, 1, -3.6, [-3.9, 0, 3.6, 7, 10.3]);
  along(0, 1, 10.4, [-3.7, -6.6, -9.6, -13.4, -17, -19.4]);
  along(0, -1, 13.6, [-10.1, -14.6, -19.4]);
  along(2, -1, -0.4, [-10.3, -6, -3, -0.1]);
  along(2, -1, -0.4, [13.7, 16.4, 19]);
  // Washing over the lanes, and bunting for the festival at both gateways.
  const line = ([x0, y0, z0], [x1, y1, z1], count, from) => faces.push(...washingLine([x0, y0, z0],
    [x1, y1, z1], 0.2, clothes(count, from)));
  line([-13.6, 5.32, 11.75], [-10.4, 5.32, 11.75], 4, 0);
  line([-13.6, 5.42, 7.85], [-10.4, 5.42, 7.85], 3, 5);
  line([-3.15, 5.3, -0.4], [-3.15, 5.3, -3.6], 3, 2);
  line([10.4, 5.3, -13.55], [13.6, 5.25, -13.55], 4, 1);
  const flags = [palette.flagRed, palette.flagYellow];
  faces.push(...bunting([-13.6, 5.6, -4.95], [-10.4, 5.45, -5.4], 0.35, 10, flags),
    ...bunting([10.4, 5.6, -7], [14.8, 5.6, -6.9], 0.4, 14, flags),
    ...bunting([10.4, 5.7, -17.9], [13.6, 5.7, -17.9], 0.35, 10, flags));
  return faces;
}

// --- Ground ------------------------------------------------------------------------------------

const Y = { patch: 0.005, joint: 0.008, tile: 0.008, cover: 0.011, bar: 0.015 };

/** Concrete slabs with their joints and mends, tiled yards, gutters along the walls and drain covers. */
function laneSurface(solids, dims) {
  const walls = wallsOf(solids);
  const faces = [];
  const gutterM = 0.2;
  for (const solid of walls) {
    for (const face of sideFaces(solid)) {
      const { axis, sign } = face, frame = wallFrame(solid, axis, sign);
      for (const ends of laneStretches(solid, face, walls, dims)) {
        const [p, q] = ends.map((s) => frame.at(s, 0, 0));
        const [px, , pz] = p, [qx, , qz] = q;
        const outM = [sign * 0.02, sign * (0.02 + gutterM)];
        const range = (from, to) => [Math.min(from, to), Math.max(from, to)];
        faces.push(axis === 0 ? ground(range(px + outM[0], px + outM[1]), range(pz, qz), Y.patch, palette.gutter)
          : ground(range(px, qx), range(pz + outM[0], pz + outM[1]), Y.patch, palette.gutter));
      }
    }
  }
  const joint = [0.4, 0.39, 0.375];
  const across = (xs, zs) => faces.push(ground(xs, zs, Y.joint, joint));
  for (let z = 17.5; z > -26; z -= 2.6) {
    if (z > -13.8) across([-13.38, -10.62], [z, z + 0.025]);
    if (z < -5 && z > -26) across([10.62, 13.38], [z, z + 0.025]);
  }
  for (let x = -9; x < 19; x += 2.6) across([x, x + 0.025], [-3.38, -0.62]);
  // Yards laid with red tiles.
  const tiles = ([x0, x1], [z0, z1]) => {
    faces.push(ground([x0, x1], [z0, z1], Y.patch + 0.001, palette.tile.map((c) => c * 0.9)));
    for (let x = x0 + 0.4; x < x1 - 0.05; x += 0.4) faces.push(ground([x, x + 0.02], [z0, z1], Y.tile, palette.tileJoint));
    for (let z = z0 + 0.4; z < z1 - 0.05; z += 0.4) faces.push(ground([x0, x1], [z, z + 0.02], Y.tile, palette.tileJoint));
  };
  tiles([-14.76, -13.62], [-4.56, 3.36]);
  tiles([-10.16, -4.24], [-4.96, -3.62]);
  tiles([13.64, 14.56], [-9.76, -3.84]);
  for (const [x, z, sx, sz, shade] of [[-12.9, 14.2, 0.9, 1.9, 0.9], [-11.6, 7.4, 1.1, 1.4, 1.08],
    [-12.4, -2.4, 1.6, 1.2, 0.92], [-7.4, -2.6, 2.2, 0.8, 1.07],
    [3.2, -1.5, 1.8, 0.9, 0.9], [9.4, -2.7, 1.2, 1, 1.08], [12.6, -8.2, 1, 2.1, 0.91], [11.7, -15.8, 0.8, 1.7, 1.07],
      [-12.3, -11.5, 1.1, 1.6, 0.9],
    [11.8, -21.8, 1.4, 1.2, 0.92]]) {
    faces.push(ground([x - sx / 2, x + sx / 2], [z - sz / 2, z + sz / 2], Y.patch, palette.laneConcrete.map((c) => c * shade)));
  }
  for (const [x, z] of [[-12, 12], [-12, 2], [-2, -2], [8, -2.4], [12, -12], [-12, -7]]) {
    faces.push(ground([x - 0.31, x + 0.31], [z - 0.31, z + 0.31], Y.cover, palette.trim));
    for (let i = -2; i <= 2; i++) faces.push(ground([x + i * 0.11 - 0.02, x + i * 0.11 + 0.02],
      [z - 0.25, z + 0.25], Y.bar, palette.metal));
  }
  return faces;
}

// --- The map -----------------------------------------------------------------------------------

/**
 * Everything drawn on the alley's solids and over its lanes, by mesh, with what the tests check: the
 * `words` on the walls, the windows and other `openings`, and what is `hung` between the houses.
 */
export function alleyArt(layout) {
  const dims = environmentDimensions[layout.id];
  // Drawing one thing may add faces to another mesh: over-head parts to the houses, lamps to the unlit one.
  const out = { over: [], lit: [], words: [], openings: [], leaves: [] };
  const buildings = layout.solids.filter(({ art }) => art === 'building')
    .flatMap((solid) => building(solid, wallsOf(layout.solids), dims, out));
  const draw = { bin, plants, pole, shrine, stall: teaStall, wall };
  const furniture = layout.solids.filter(({ art }) => art !== 'building').flatMap((solid) => {
    if (!draw[solid.art]) throw new RangeError(`alley: no drawing for art class ${solid.art}`);
    return draw[solid.art](solid, out);
  });
  archBoard([-13.6, -10.4], -9.3, 'NGÕ 36', [palette.signBlue, palette.trafficWhite], out);
  archBoard([10.4, 13.6], -19.2, 'HẸN GẶP LẠI', [palette.signRed, palette.flagYellow], out);
  const hung = hangings(layout);
  return { buildings: [...buildings, ...out.over], furniture: [...furniture, ...hung], hung, leaves: out.leaves, lit: out.lit,
    words: out.words, openings: out.openings };
}

/**
 * Authors the alley under `root`: Ground, LaneSurface, ParkingMarkings, WallsAndCurbs (BuildingSolids,
 * FurnitureSolids and LampsAndShopsLit, then PropTemplates) and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean }} [options]
 */
export function authorAlley({ root, addNode, addMesh, box }, layout, { pedestrians = true } = {}) {
  const dims = environmentDimensions[layout.id];
  const add = (name, parent, faces, color, parts = []) =>
    addMesh(name, parent, mergeChecked(name, [facesGeometry(faces), ...parts]), color);
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.laneConcrete);
  add('LaneSurface', root, laneSurface(layout.solids, dims), palette.gutter);
  const markings = addNode('ParkingMarkings', root);
  addMesh('SpotLines', markings, mergeChecked('SpotLines',
    layout.parkingSpots.flatMap((spot) => regionOutline(spot, palette.marking))), palette.marking);
  const art = alleyArt(layout), walls = addNode('WallsAndCurbs', root);
  add(solidsMeshName('building'), walls, art.buildings, palette.concrete);
  add(solidsMeshName('furniture'), walls, art.furniture, palette.concrete, art.leaves);
  add('LampsAndShopsLit', walls, art.lit, palette.light);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
