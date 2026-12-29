// SPDX-License-Identifier: CC-BY-NC-4.0
import { basement, basementLayout } from '../../src/world/maps/basement.ts';
import { palette } from './palette.mjs';
import { boardFrame, boxFaces, disc, lettering, rect } from './wall-art.mjs';

// Everything under the basement's ceilings (issue #117): beams, pipes, ducts, cable trays, lamps,
// signs and round mirrors, all 2.2 m or more over the floor below. The chase camera swings through
// here at up to 2.85 m, so over the aisles only the beams, thin pipes and lamps hang lower than the
// ceiling's joints; ducts and thicker pipes run over the bays. The mesh is drawn from outside only: a
// camera inside a beam or a duct looks out through it.

const { topLineZ, upLineX, downLineX, southLineZ, topY } = basement;
const LOW_Y = 3, HIGH_Y = 6;

/** Faces of a box by the side they look to; the top, against the ceiling, is left out. */
export const under = (xs, ys, zs, color) => boxFaces(xs, ys, zs, color).filter((_, i) => i !== 1);

/** A six-sided pipe along x (`axis` 0) or z (2) round (y, across). */
export function pipe(axis, [from, to], across, y, r, color) {
  const at = (along, i) => {
    const [side, up] = [across + Math.sin(i * Math.PI / 3) * r, y + Math.cos(i * Math.PI / 3) * r];
    return axis === 0 ? [along, up, side] : [side, up, along];
  };
  return Array.from({ length: 6 }, (_, i) => {
    const points = [at(from, i), at(to, i), at(to, i + 1), at(from, i + 1)];
    return { color, points: axis === 0 ? points.reverse() : points };
  });
}

/** Rings that hold a run of pipes to the ceiling. */
const brackets = (zs, [x0, x1], y) => zs.flatMap((z) => under([x0, x1], [y, y + 0.03], [z, z + 0.05], palette.metal)
  .concat(...[x0, x1 - 0.03].map((x) => under([x, x + 0.03], [y + 0.03, LOW_Y], [z, z + 0.05], palette.metal)
    .filter((face, i) => i !== 1))));

/** A tin duct with a seam round it every 2.4 m and a grille on the side air comes out of. */
export function duct(axis, [from, to], [a0, a1], [y0, y1], grille) {
  const box = (along, across, ys, color) => (axis === 0
    ? under(along, ys, across, color) : under(across, ys, along, color));
  const faces = box([from, to], [a0, a1], [y0, y1], palette.ductMetal);
  const seams = Math.floor((to - from) / 2.4);
  for (let i = 1; i <= seams; i++) {
    const at = from + i * (to - from) / (seams + 1);
    faces.push(...box([at, at + 0.05], [a0 - 0.02, a1 + 0.02], [y0 - 0.02, y1], palette.ductSeam));
    if (i % 2) continue;
    const mid = at - (to - from) / (seams + 1) / 2;
    // The boards face the aisle: `grille` is the side the air comes out of.
    const [x, z] = axis === 0 ? [mid, grille > 0 ? a1 : a0] : [grille > 0 ? a1 : a0, mid];
    const frame = boardFrame(x, z, axis === 0 ? 2 : 0, grille);
    faces.push(rect(frame, [-0.45, 0.45], [y0 + 0.08, y1 - 0.08], 0.006, palette.trim));
    for (const y of [0.13, 0.2, 0.27]) {
      faces.push(rect(frame, [-0.42, 0.42], [y0 + y, y0 + y + 0.03], 0.012, palette.ductMetal));
    }
  }
  return faces;
}

/** Concrete beams over the pillar lines. */
function beams() {
  const beam = (xs, zs) => under(xs, [LOW_Y - 0.28, LOW_Y], zs, palette.edgeStone);
  return [
    ...[-16.3, -9, 9, 16.3].flatMap((x) => beam([x - 0.17, x + 0.17], [-25.6, 20.6])),
    ...beam([-20.75, 20.75], [-21.47, -21.13]),
    // Over the ways in from the ramps, on the ends of their walls.
    ...[[-25.6, -21], [21, 25.6]].flatMap((xs) => beam(xs, [13.7, 14])),
  ];
}

/** Marks of the boards the ceiling was cast on. */
const castJoints = () => {
  const flat = ([x0, x1], [z0, z1]) => ({ color: palette.ceilingJoint,
    points: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [x, LOW_Y - 0.004, z]) });
  return [
    ...[-17.4, -11, -4.6, 1.8, 11].map((z) => flat([-20.75, 20.75], [z - 0.02, z + 0.02])),
    ...[-3, 3].map((x) => flat([x - 0.02, x + 0.02], [-25.6, 20.6])),
  ];
};

/** Fire pipes with a sprinkler head every 3.4 m; the thin branches lie close under the ceiling. */
function sprinklers() {
  const y = LOW_Y - 0.06, faces = [];
  for (const z of [-17, -10.4, -2.2, 5.9, 16.2]) {
    faces.push(...pipe(0, [-16.95, 16.95], z, y, 0.025, palette.signRed));
    for (let x = -15.3; x < 16; x += 3.4) {
      faces.push(...under([x - 0.04, x + 0.04], [y - 0.09, y - 0.025], [z - 0.04, z + 0.04], palette.waterTank));
    }
  }
  return faces;
}

/** A pipe from the north to the south wall: low over the bays, up against the ceiling over the aisles. */
function steppedPipe(x, r, color) {
  const [low, high] = [2.62, LOW_Y - r - 0.01];
  const [n0, n1, s0] = [-20.6, -14.2, 13.8];
  return [
    ...pipe(2, [-25.6, n0], x, low, r, color), ...pipe(2, [n0, n1], x, high, r, color),
    ...pipe(2, [n1, s0], x, low, r, color), ...pipe(2, [s0, 20.6], x, high, r, color),
    ...[n0, n1, s0].flatMap((z) => boxFaces([x - r, x + r], [low - r, high + r], [z - r, z + r], color)),
  ];
}

/** Pipes, trays and ducts over the outer bays, the north bays and the ramps. */
function services() {
  const faces = [];
  for (const side of [-1, 1]) {
    const across = (a, b) => [side * a, side * b].sort((p, q) => p - q);
    faces.push(
      ...steppedPipe(side * 16.95, 0.065, palette.signRed),
      ...steppedPipe(side * 17.2, 0.055, palette.pipeBlue),
      ...steppedPipe(side * 17.4, 0.055, palette.pipeGreen),
      ...brackets([-23.4, -9.9, -3.2, 3.6, 10.2], across(16.82, 17.52), 2.5),
      // Cable tray.
      ...under(across(17.9, 18.3), [2.6, 2.66], [-14, 13.7], palette.shutter),
      ...[17.97, 18.06, 18.17].flatMap((x) => pipe(2, [-14, 13.7], side * x, 2.69, 0.03, palette.cable)),
      ...duct(2, [-14, 13], across(20.05, 20.6), [2.3, 2.72], -side),
      // Along the ramps, under the high ceiling.
      ...pipe(2, [-32, -4], side * 25.3, 5.75, 0.07, palette.signRed),
      ...pipe(2, [-32, -4], side * 25.3, 5.5, 0.05, palette.pipeBlue),
    );
  }
  return [...faces,
    ...duct(0, [-19.4, 8.2], [-25.45, -24.9], [2.3, 2.72], 1),
    ...duct(0, [-18, 17], [-31.95, -31.4], [5.45, 5.9], 1),
    ...pipe(0, [-20.5, 20.5], -26.25, 5.75, 0.07, palette.signRed),
    ...pipe(0, [-20.5, 20.5], -26.45, 5.78, 0.05, palette.pipeGreen),
    ...jetFan(-4.6, -22.6), ...jetFan(11.9, -22.6),
  ];
}

/** A round fan that pushes the air along the north aisle. */
function jetFan(x, z) {
  const y = 2.58, half = 0.8, ends = [[x - half, -1], [x + half, 1]];
  return [
    ...pipe(0, [x - half, x + half], z, y, 0.3, palette.bandBlue),
    ...ends.flatMap(([at, sign]) => [
      disc(boardFrame(at, z, 0, sign), y, 0.3, 0, palette.bandBlue, 6),
      disc(boardFrame(at, z, 0, sign), y, 0.24, 0.006, palette.trim, 10),
      disc(boardFrame(at, z, 0, sign), y, 0.08, 0.012, palette.metal, 6),
    ]),
    ...[-0.5, 0.5].flatMap((dx) => under([x + dx - 0.02, x + dx + 0.02], [y + 0.2, LOW_Y], [z - 0.02, z + 0.02],
      palette.metal)),
  ];
}

/** Tube lamps, [x, z, ceiling, long side]; each a lit tube under a white tray. */
function lamps(out) {
  const at = [];
  for (const z of [-11.5, -6, -0.6, 4.2, 9.4]) at.push([-12.4, z, LOW_Y, 2], [12.4, z, LOW_Y, 2]);
  for (const x of [-18.6, -12.4, -6, 0, 6, 12.4, 18.6]) at.push([x, -18.2, LOW_Y, 0], [x, 17.6, LOW_Y, 0]);
  for (const x of [-6, 0, 6]) for (const z of [-9.2, -1.2, 8]) at.push([x, z, LOW_Y, 0]);
  for (const x of [-14.6, -6.2, 3.4]) at.push([x, 24, LOW_Y, 0]);
  for (const x of [upLineX, downLineX]) {
    for (const z of [11, 4.5]) at.push([x, z, LOW_Y, 2]);
    for (const z of [-7.5, -13, -18.5, -29]) at.push([x, z, HIGH_Y, 2]);
  }
  for (const x of [-15, -9, -3, 3, 9, 15]) at.push([x, topLineZ, HIGH_Y, 0]);
  for (const [x, z, y, axis] of at) {
    const range = (across, along) => (axis === 0 ? [[x - along, x + along], [z - across, z + across]]
      : [[x - across, x + across], [z - along, z + along]]);
    const [tx, tz] = range(0.11, 0.68), [lx, lz] = range(0.05, 0.62);
    out.hung.push(...under(tx, [y - 0.045, y], tz, palette.windowFrame));
    out.lit.push(...under(lx, [y - 0.085, y - 0.045], lz, palette.tubeLight));
    out.lamps.push({ kind: 'tube', at: [x, y - 0.085, z], dir: axis === 0 ? [1, 0] : [0, 1] });
  }
}

const GREEN = [palette.signGreen, palette.trafficWhite], BLUE = [palette.trafficBlue, palette.trafficWhite];
/**
 * Signs over the lanes, by whom they are for: `lane` names the traffic, `axis` and `sign` the side
 * they are read from, `y` their foot over the floor of the map.
 */
export const basementSigns = [
  { shows: 'LỐI RA', arrow: 'right', lane: 'south', x: -18.3, z: southLineZ + 1.9, y: 2.27, axis: 0, sign: 1, widthM: 2, colors: GREEN },
  { shows: 'LỐI VÀO', arrow: 'right', lane: 'top', x: 14.4, z: topLineZ - 1.3, y: 5.35, axis: 0, sign: -1, widthM: 2.3, colors: BLUE },
  // The boards and discs in each gateway hang side by side, clear of the raised arm: neither shows behind the other.
  { shows: 'LỐI RA', arrow: 'ahead', lane: 'out', x: -24.1, z: -35.86, y: 5.4, axis: 2, sign: 1, widthM: 2, colors: GREEN },
  { shows: 'no-entry', lane: 'out', x: -21.6, z: -35.94, y: 5.3, axis: 2, sign: -1 },
  { shows: 'HẦM GỬI XE', lane: 'in', x: 22.6, z: -35.94, y: 5.4, axis: 2, sign: -1, widthM: 3.4, colors: BLUE },
  { shows: 'no-entry', lane: 'in', x: 25.1, z: -35.86, y: 5.3, axis: 2, sign: 1 },
  { shows: 'HẦM GỬI XE', lane: 'ramp-down', x: downLineX + 0.4, z: -24.9, y: 5.52, axis: 2, sign: -1, widthM: 3.4, heightM: 0.44, colors: BLUE },
  { shows: '2,2 m', lane: 'ramp-down', x: downLineX + 0.4, z: -24.9, y: 5.22, axis: 2, sign: -1, widthM: 4.2 },
  { shows: 'no-entry', lane: 'ramp-down', x: downLineX + 1.2, z: 13.6, y: 2.24, axis: 2, sign: 1 },
  { shows: 'no-entry', lane: 'ramp-up', x: upLineX - 1.2, z: -24.6, y: 5.24, axis: 2, sign: -1 },
  { shows: 'give-way', lane: 'top', x: 19.4, z: topLineZ - 1.6, y: 5.24, axis: 0, sign: -1 },
];

/** A block arrow on a sign, pointing up (`ahead`) or to the reader's `right` or `left`, `m` across. */
export function signArrow(frame, turn, s, y, m, w, color) {
  const turned = { right: ([a, b]) => [b, -a], left: ([a, b]) => [-b, a] }[turn] ?? ((point) => point);
  const shape = (...points) => ({ color, points: points.map(turned).map(([a, b]) => frame.at(s + a * m, y + b * m, w)) });
  return [shape([-0.1, -0.5], [0.1, -0.5], [0.1, 0.02], [-0.1, 0.02]), shape([-0.36, 0], [0.36, 0], [0, 0.5])];
}

/** A lit box with one line of text for whoever faces it, on two rods; without a ceiling, on something else. */
export function litBoard(out, { shows, arrow, x, z, y, axis, sign, widthM, heightM = 0.42, colors: [board, ink],
  shiftM = arrow ? -0.25 : 0 }, ceilingY) {
  const half = widthM / 2, depth = 0.03;
  const frame = boardFrame(x, z, axis, sign);
  const ranges = axis === 0 ? [[x - depth, x + depth], [y, y + heightM], [z - half, z + half]]
    : [[x - half, x + half], [y, y + heightM], [z - depth, z + depth]];
  const cap = heightM * 0.5, room = widthM - 0.3 - 2 * Math.abs(shiftM);
  out.lit.push(...boxFaces(...ranges, board),
    ...lettering(frame, shows, [shiftM, y + heightM * 0.23], cap, room, depth + 0.004, ink),
    ...arrow ? signArrow(frame, arrow, half - 0.32, y + heightM / 2, heightM * 0.75, depth + 0.004, ink) : []);
  for (const s of ceilingY === undefined ? [] : [-half + 0.2, half - 0.2]) {
    const [px, , pz] = frame.at(s, 0, 0);
    out.hung.push(...under([px - 0.015, px + 0.015], [y + heightM, ceilingY], [pz - 0.015, pz + 0.015], palette.metal));
  }
}

/** The bar that shows how high a car may be, striped, with the height in its middle. */
function heightBar(out, { shows, x, z, y, axis, sign, widthM }) {
  const frame = boardFrame(x, z, axis, sign), half = widthM / 2, heightM = 0.26, stripes = 14;
  out.hung.push(...boxFaces([x - half, x + half], [y, y + heightM], [z - 0.03, z + 0.03], palette.trafficWhite));
  for (let i = 0; i < stripes; i += 2) {
    const s = -half + i * widthM / stripes, step = widthM / stripes, lean = 0.12;
    for (const face of [frame, boardFrame(x, z, axis, -sign)]) {
      out.hung.push({ color: palette.trafficRed, points: [face.at(s, y, 0.034), face.at(s + step - lean, y, 0.034),
        face.at(s + step, y + heightM, 0.034), face.at(s + lean, y + heightM, 0.034)] });
    }
  }
  out.lit.push(rect(frame, [-0.62, 0.62], [y + 0.005, y + heightM - 0.005], 0.038, palette.flagYellow),
    ...lettering(frame, shows, [0, y + 0.05], 0.16, 1, 0.042, palette.trim));
}

/** A round no-entry sign, or a give-way triangle, on a rod; plain behind. */
export function trafficSign(out, { shows, x, z, y, axis, sign }, ceilingY) {
  const r = 0.33, middle = y + r;
  const front = boardFrame(x, z, axis, sign), back = boardFrame(x, z, axis, -sign);
  if (shows === 'no-entry') {
    out.hung.push(disc(back, middle, r, 0.01, palette.metal));
    out.lit.push(disc(front, middle, r, 0.01, palette.trafficWhite),
      disc(front, middle, r - 0.025, 0.014, palette.trafficRed),
      rect(front, [-0.23, 0.23], [middle - 0.055, middle + 0.055], 0.018, palette.trafficWhite));
  } else {
    const triangle = (frame, size, w, color) => ({ color, points: [[0, -size], [size * 0.9, size * 0.6],
      [-size * 0.9, size * 0.6]].map(([s, up]) => frame.at(s, middle + up, w)) });
    out.hung.push(triangle(back, 0.33, 0.01, palette.metal));
    out.lit.push(triangle(front, 0.33, 0.01, palette.trafficRed), triangle(front, 0.21, 0.014, palette.flagYellow));
  }
  if (ceilingY === undefined) return;
  out.hung.push(...under([x - 0.015, x + 0.015], [middle + r * 0.6, ceilingY], [z - 0.008, z + 0.008], palette.metal));
}

/** Round mirrors where a wall hides the next lane: [x, middle y, z] and the way each looks. */
export const basementMirrors = [
  { at: [-25.2, 2.6, 20.2], look: [1, -1.4] }, { at: [25.2, 2.6, 20.2], look: [-1, -1.4] },
  { at: [-20.2, 5.6, -31.75], look: [-1, 1.4] },
  // In front of the pipes along the wall.
  { at: [24.85, 5.6, -26.6], look: [-1, -0.6] },
];
/** A round mirror that looks along [x, z], with a bent picture of the lane: ceiling, walls and floor as three bands. */
export function roundMirror([x, y, z], look, { rimM = 0.36, glassM = 0.29, floorColor = palette.epoxyGreen } = {}) {
  const length = Math.hypot(...look), [nx, nz] = look.map((value) => value / length);
  const frame = (side) => ({ at: (s, up, w) => [x + side * (s * nz + w * nx), up, z + side * (-s * nx + w * nz)] });
  const glass = [];
  const bands = [[-1, -0.25, floorColor], [-0.25, 0.3, palette.mirrorGlass], [0.3, 1, palette.lobbyWall]];
  for (const [low, high, color] of bands) {
    // Between two angles of the rim, up its right side and down its left.
    const rim = [0, 1, 2, 3].map((n) => Math.asin(low) + (Math.asin(high) - Math.asin(low)) * n / 3);
    glass.push({ color, points: [...rim, ...rim.map((angle) => Math.PI - angle).reverse()]
      .map((angle) => frame(1).at(Math.cos(angle) * glassM, y + Math.sin(angle) * glassM, 0.024)) });
  }
  return [disc(frame(1), y, rimM, 0.018, palette.signOrange), disc(frame(-1), y, rimM, 0, palette.trim), ...glass];
}
const roundMirrors = () => basementMirrors.flatMap(({ at, look }) => {
  const [x, y, z] = at;
  return [...roundMirror(at, look),
    ...under([x - 0.02, x + 0.02], [y + 0.3, y > LOW_Y ? HIGH_Y : LOW_Y], [z - 0.02, z + 0.02], palette.metal)];
});

/** Boards that name a place rather than a lane. */
const PLACES = [{ shows: 'XE MÁY', x: -10, z: 20.5, y: 2.27, axis: 2, sign: -1, widthM: 2, colors: BLUE }];

/** `hung` hangs under the ceilings and takes the light of the place; `lit` shines. */
export function basementHung() {
  const out = { hung: [], lit: [], lamps: [] };
  for (const solid of basementLayout.solids.filter(({ art }) => art === 'ceiling')) {
    const [xs, ys, zs] = solid.centerM.map((center, axis) =>
      [center - solid.halfExtentsM[axis], center + solid.halfExtentsM[axis]]);
    out.hung.push(...under(xs, ys, zs, palette.basementCeiling));
  }
  out.hung.push(...castJoints(), ...beams(), ...sprinklers(), ...services(), ...roundMirrors());
  lamps(out);
  for (const sign of [...basementSigns, ...PLACES]) {
    const ceilingY = sign.y > topY ? HIGH_Y : LOW_Y;
    if (sign.shows === '2,2 m') heightBar(out, sign);
    else if (sign.colors) litBoard(out, sign, ceilingY);
    else trafficSign(out, sign, ceilingY);
  }
  return out;
}
