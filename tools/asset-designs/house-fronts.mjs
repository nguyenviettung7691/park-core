// SPDX-License-Identifier: CC-BY-NC-4.0
import { DECOR_MAX_M, openStretches } from './layout-art.mjs';
import { addLamp } from './lamp-art.mjs';
import { palette } from './palette.mjs';
import {
  airConditioner, awning, barredWindow, behindGlass, doorCanopy, doubleDoor, downPipe, flag, flowerPot, foldingGate,
  hangingBalcony, leafTuft, letterBox, meterBoxes, numberPlate, posters, ribbon, rollerShutter, roofTank, shopInside,
  shutteredWindow, wallLamp, windowCage,
} from './street-details.mjs';
import {
  block, boardFrame, boxFaces, frameOf, ground, lettering, letteringWidth, rangesOf, recess, rect, wallAround,
} from './wall-art.mjs';

// House fronts from lists of what stands on them (issue #117), shared by the alley and the two-way
// street. An item is [kind, where, options], `where` being the world x or z along the front; `KINDS`
// draws each kind. `out` collects what belongs to other meshes and what the tests check: `over` (parts
// over head height), `lit` (parts that shine at night), `words` and `openings`.

const W = DECOR_MAX_M;
/** Bottom of the shop signs' lettering and of the cable bundles along the walls. */
const SIGN_Y = 3.06;
export const CABLE_Y = 3.66;

/** Reach of the small roofs over doors: short, as the chase camera looks along the walls. */
const CANOPY_M = 0.42;

export const PLASTER = [palette.plasterYellow, palette.plasterMint, palette.plasterRose, palette.plasterSky,
  palette.plasterCream, palette.plasterOchre];
export const ROOFS = [palette.roofRed, palette.roofTin, palette.roofGrey, palette.roofRed, palette.roofTin];
/** Board and letter colours of the shop signs. */
export const SIGNS = {
  red: [palette.signRed, palette.flagYellow], blue: [palette.signBlue, palette.trafficWhite],
  green: [palette.signGreen, palette.trafficWhite], yellow: [palette.signYellow, palette.signRed],
  white: [palette.signWhite, palette.signRed], cream: [palette.signWhite, palette.signBlue],
  orange: [palette.signOrange, palette.trafficWhite],
};
export const SHOP_WALLS = [palette.shopWall, palette.shopWallGreen, palette.shopWallBlue];
const CLOTHES = [['shirt', palette.awningWhite], ['trousers', palette.signBlue], ['towel', palette.flowerPink],
  ['shirt', palette.signRed], ['shirt', palette.plasterSky], ['trousers', palette.trim], ['towel', palette.signYellow],
  ['shirt', palette.canopyBright]];
/** `count` garments, starting at a different one on each line. */
export const clothes = (count, from) => Array.from({ length: count }, (_, i) => CLOTHES[(from + i * 3) % CLOTHES.length]);

export const SIDES = { e: [0, 1], w: [0, -1], s: [2, 1], n: [2, -1] };
export const sideName = (axis, sign) => Object.keys(SIDES).find((name) => SIDES[name][0] === axis && SIDES[name][1] === sign);

/** The frame of one side of a solid; `sOf` turns a world x or z along it into its `s`. */
export function wallFrame(solid, axis, sign) {
  const [cx, , cz] = solid.centerM;
  return { ...frameOf(solid, axis, sign), axis, sign, topM: 2 * solid.halfExtentsM[1],
    sOf: (world) => (axis === 0 ? sign * (cz - world) : sign * (world - cx)) };
}

/** An upright plane across world x (`axis` 0) or z at `plane`, with `sOf` like a `wallFrame`. */
export const planeFrame = (axis, sign, plane) => ({ ...boardFrame(axis === 0 ? plane : 0, axis === 0 ? 0 : plane, axis, sign), axis, sign,
  sOf: (world) => (axis === 0 ? -sign * world : sign * world) });

/** Writes on a wall and keeps a note of it, so that the tests can check where every word is. */
export function write(out, frame, text, [s, y], capM, maxWidthM, w, color, board = false) {
  const widthM = Math.min(letteringWidth(text) * capM, maxWidthM);
  out.words.push({ text, at: frame.at(s, y, 0), axis: frame.axis, sign: frame.sign, widthM, capM, board });
  return lettering(frame, text, [s, y], capM, maxWidthM, w, color);
}

export const noteOpening = (out, frame, name, s, [y0, y1], widthM) =>
  out.openings.push({ name, at: frame.at(s, y0, 0), axis: frame.axis, sign: frame.sign, widthM, heightM: y1 - y0 });

/** What closes the lanes: the fronts behind the furniture are drawn too. */
export const wallsOf = (solids) => solids.filter(({ art }) => art === 'building' || art === 'wall');

/** The stretches of a side that a lane runs past, in the `s` of its frame; a side on the edge of the map has none. */
export function laneStretches(solid, face, walls, dims) {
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
export const KINDS = {
  /** A door that walkers come out of, so its size is fixed. */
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
    if (behindGlass(kind)) {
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
    addLamp(out, lit, { kind: 'wall', at: frame.at(s, 2.82, 0.26), outM: 0.26,
      dir: frame.axis === 0 ? [frame.sign, 0] : [0, frame.sign] });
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
export const OPENINGS = {
  shop: ({ width }) => ({ width, y: [0.12, 2.6] }),
  loggia: ({ width }) => ({ width, y: [3.98, 5.85] }),
};

/** A pot of leaves standing `wM` out from a wall. */
export function potted(frame, s, y, wM, variant) {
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
export function wornFront(frame, [s0, s1], variant) {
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
export function front(frame, stretches, items, variant, out, kinds = KINDS, gaps = OPENINGS) {
  const openings = items.filter(([kind]) => gaps[kind]).map(([kind, where, options]) => {
    const { width, y } = gaps[kind](options), s = frame.sOf(where);
    return { s: [s - width / 2, s + width / 2], y };
  }).sort((a, b) => a.y[0] - b.y[0]);
  return [
    ...wallAround(frame, [-frame.half, frame.half], [0, frame.topM], openings, frame.plaster),
    ...stretches.flatMap((stretch, i) => wornFront(frame, stretch, variant + i)),
    ...stretches.flatMap((stretch, i) => [false, true].flatMap((upstairs) => bareBricks(frame, stretch, items, upstairs,
      variant + i))),
    ...items.flatMap(([kind, where, options = {}], i) => kinds[kind](frame, frame.sOf(where), options, out, variant + i)),
  ];
}

/** The long wall of a block out of the way, as a row of houses with one of `fronts` each. */
export function hiddenRow(frame, [s0, s1], variant, out, fronts, kinds = KINDS) {
  const count = Math.max(1, Math.round((s1 - s0) / 4.2)), step = (s1 - s0) / count;
  return Array.from({ length: count }, (_, i) => {
    const [a, b] = [s0 + i * step, s0 + (i + 1) * step], middle = (a + b) / 2;
    const plaster = PLASTER[(variant + i * 2) % PLASTER.length], house = { ...frame, plaster };
    const items = step < 2.6 ? [['pipe', 0]] : fronts[(variant + i) % fronts.length];
    return [rect(frame, [a, b], [0, frame.topM], 0, plaster), ...wornFront(house, [a, b], variant + i),
      ...items.flatMap(([kind, where, options = {}], k) => kinds[kind](house, middle + where, options, out, variant + i + k))];
  }).flat();
}

// --- Houses and roofs --------------------------------------------------------------------------

/** Ribs across a tin roof, or the parapet, tank and plants of a flat one. */
export function roofTop([[x0, x1], [, topM], [z0, z1]], [axis, sign], variant, maxY, bare) {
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
export function blockRoofs([[x0, x1], [, topM], [z0, z1]], variant, maxY) {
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

/** A green wheeled bin with a darker lid. */
export function bin(solid) {
  const [xs, [, topM], zs] = rangesOf(solid);
  return [...boxFaces([xs[0] + 0.03, xs[1] - 0.03], [0.07, topM - 0.12], [zs[0] + 0.03, zs[1] - 0.03], palette.binGreen),
    ...boxFaces(xs, [topM - 0.12, topM], zs, palette.gateMetal),
    ...[zs[0] + 0.02, zs[1] - 0.12].flatMap((z) => boxFaces([xs[0] + 0.02, xs[0] + 0.12], [0, 0.12], [z, z + 0.1], palette.tire))];
}
