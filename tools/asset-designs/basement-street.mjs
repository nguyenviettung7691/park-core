// SPDX-License-Identifier: CC-BY-NC-4.0
import { basement } from '../../src/world/maps/basement.ts';
import { palette } from './palette.mjs';
import {
  block, boxFaces, disc, frameOf, lettering, rangesOf, rect, recess, solidFaces, wallAround,
} from './wall-art.mjs';

// Street level of the basement (issue #117): the ticket booth and the raised arms in the gateways,
// the front between them and the houses over the street. The map keeps one indoor light day and
// night, so the street is drawn in middle tones that suit both.

const { topY: FLOOR_Y } = basement;

/** The booth on the way out, its ticket window to the cars and a pane to either end. */
export function booth(solid, out) {
  const [xs, [y0, y1], zs] = rangesOf(solid);
  const color = palette.signBlue, faces = [];
  for (const [axis, sign, open] of [[0, 1, [-0.75, 0.75]], [2, 1, [-0.35, 0.35]], [2, -1, [-0.35, 0.35]]]) {
    const frame = frameOf(solid, axis, sign), half = frame.half;
    const window = { s: open, y: [y0 + 1, y0 + 1.95] };
    faces.push(...wallAround(frame, [-half, half], [y0, y1], [window], color));
    if (axis === 0) {
      const [back, ...sides] = recess(frame, window, 0.45, palette.lobbyWall);
      out.lit.push(back);
      faces.push(...sides,
        // Whoever sits inside sees to the tickets: a head and shoulders, a screen.
        rect(frame, [-0.45, 0.05], [y0 + 1, y0 + 1.38], -0.4, palette.bandBlue),
        disc({ at: (s, y, w) => frame.at(s - 0.2, y, w) }, y0 + 1.53, 0.13, -0.39, palette.bark, 10),
        rect(frame, [0.2, 0.6], [y0 + 1.05, y0 + 1.35], -0.3, palette.trim),
        ...block(frame, [-0.8, 0.8], [y0 + 0.94, y0 + 1], [0, 0.04], palette.waterTank));
      out.lit.push(rect(frame, [-0.7, 0.7], [y0 + 2.02, y0 + 2.3], 0.03, palette.flagYellow),
        ...lettering(frame, 'VÉ XE', [0, y0 + 2.07], 0.16, 1.2, 0.036, palette.trim));
    } else faces.push(rect(frame, open, window.y, 0, palette.mirrorGlass));
    faces.push(rect(frame, [-half, half], [y0, y0 + 0.2], 0.01, palette.trim));
  }
  return [...faces, ...boxFaces([xs[0], xs[1] + 0.04], [y1 - 0.08, y1], [zs[0] - 0.04, zs[1] + 0.04], palette.windowFrame),
    ...boxFaces(xs, [y1 - 0.02, y1], zs, palette.windowFrame)];
}

const ARM_M = { half: 0.05, elbowY: 5.66, reach: 2.3 };
/** A barrier's housing with its arm raised and folded under the ceiling, over the lane. */
export function barrier(solid, out) {
  const [xs, [y0, y1], zs] = rangesOf(solid);
  const [x, , z] = solid.centerM, side = Math.sign(x), { half, elbowY, reach } = ARM_M;
  const faces = [...solidFaces(solid, palette.roadYellow),
    ...boxFaces([xs[0] - 0.01, xs[1] + 0.01], [y0 + 0.3, y0 + 0.5], [zs[0] - 0.01, zs[1] + 0.01], palette.trim)];
  const steps = 6, rise = (elbowY + 2 * half - y1) / steps;
  for (let i = 0; i < steps; i++) {
    faces.push(...boxFaces([x - half, x + half], [y1 + i * rise, y1 + (i + 1) * rise], [z - 0.03, z + 0.03],
      i % 2 ? palette.trafficRed : palette.trafficWhite));
  }
  for (let i = 0; i < 6; i++) {
    const range = [half + i * reach / 6, half + (i + 1) * reach / 6].map((d) => x + side * d).sort((a, b) => a - b);
    const bar = boxFaces(range, [elbowY, elbowY + 2 * half], [z - 0.03, z + 0.03],
      i % 2 ? palette.trafficWhite : palette.trafficRed);
    faces.push(...bar, { ...bar[1], points: bar[1].points.map(([px, , pz]) => [px, elbowY, pz]).reverse() });
  }
  out.lit.push(...boxFaces([x - 0.06, x + 0.06], [y1, y1 + 0.12], [z + 0.06, z + 0.18], palette.signOrange));
  return faces;
}

/** The front between the gateways: chevrons to the top lane, plain windows over a tiled foot to the street. */
export function front(solid) {
  const lane = frameOf(solid, 2, 1), street = frameOf(solid, 2, -1);
  const faces = solidFaces(solid, palette.basementWall);
  // One way: every arrow points along the lane, towards +X.
  for (const s of [-12.5, -4.2, 4.2, 12.5]) {
    faces.push(rect(lane, [s - 1.3, s + 1.3], [FLOOR_Y + 1.3, FLOOR_Y + 1.8], 0.014, palette.trafficBlue));
    for (const d of [-0.9, -0.1, 0.7]) {
      const chevron = (y0, y1) => ({ color: palette.trafficWhite, points: [[d, y0], [d + 0.2, y0], [d + 0.4, y1], [d + 0.2, y1]]
        .map(([ds, y]) => lane.at(s + ds, FLOOR_Y + y, 0.02)) });
      const low = chevron(1.36, 1.55), high = chevron(1.74, 1.55);
      faces.push(low, { ...high, points: high.points.reverse() });
    }
  }
  faces.push(rect(street, [-20.5, 20.5], [FLOOR_Y, FLOOR_Y + 0.7], 0.014, palette.shopWall));
  for (let s = -18; s <= 18; s += 4) {
    faces.push(rect(street, [s - 1.3, s + 1.3], [FLOOR_Y + 1, FLOOR_Y + 2.5], 0.014, palette.windowFrame),
      ...[[s - 1.2, s - 0.04], [s + 0.04, s + 1.2]].map((range) =>
        rect(street, range, [FLOOR_Y + 1.1, FLOOR_Y + 2.4], 0.02, palette.windowWarm)));
  }
  return faces;
}

/** Plain words for what each house over the street sells. */
const TRADES = ['TẠP HÓA', 'CƠM', 'THUỐC', 'CẮT TÓC', 'PHỞ', 'SÁCH', 'BÁNH MÌ', 'HOA', 'TRÀ', 'GIÀY DÉP', 'RAU QUẢ'];
const PLASTER = [palette.shopWall, palette.shopWallBlue, palette.plasterOchre, palette.shopWallGreen, palette.roofGrey];
const SIGNS = [palette.signRed, palette.signGreen, palette.signBlue, palette.signOrange];
const GOODS = [palette.goods, palette.stoolRed, palette.leaf, palette.signYellow, palette.stoolBlue];

/** The front of a shop: an open, lit ground floor under a sign, and windows where the house is tall enough. */
function shop(frame, half, [y0, y1], n, trade, out) {
  const faces = [], open = { s: [-half + 0.35, half - 0.35], y: [y0 + 0.12, y0 + 2.05] };
  faces.push(...wallAround(frame, [-half, half], [y0, y1], [open], PLASTER[n % PLASTER.length]));
  const [back, ...sides] = recess(frame, open, 0.4, palette.shopWall, palette.shopFloor);
  out.lit.push({ ...back, color: palette.windowWarm });
  faces.push(...sides);
  const width = open.s[1] - open.s[0], shelves = Math.max(2, Math.round(width / 0.9));
  for (let i = 0; i < shelves; i++) {
    const s = open.s[0] + (i + 0.5) * width / shelves;
    for (const [y, h] of [[0.12, 0.62], [0.82, 0.34], [1.24, 0.3]]) {
      faces.push(rect(frame, [s - 0.32, s + 0.32], [y0 + y, y0 + y + h * (0.7 + 0.1 * ((i + n) % 4))], -0.36,
        GOODS[(i * 2 + n + Math.round(y * 10)) % GOODS.length]));
    }
  }
  out.lit.push(rect(frame, [-half + 0.2, half - 0.2], [y0 + 2.15, y0 + 2.75], 0.03, SIGNS[n % SIGNS.length]),
    ...lettering(frame, trade, [0, y0 + 2.27], 0.3, 2 * half - 0.9, 0.036, palette.signText));
  if (y1 - y0 > 3.4) {
    for (const s of [-half / 2, half / 2]) faces.push(rect(frame, [s - 0.6, s + 0.6], [y0 + 2.9, y1 - 0.15], 0.012, palette.glass));
  }
  return faces;
}

/** A house over the street, or across one of its ends. */
export function house(solid, out) {
  const id = solid.id.slice('garage-street-house-'.length);
  const [xs, ys, zs] = rangesOf(solid);
  // The top and the sides; the front is the shop's.
  const [axis, sign] = id === 'west' ? [0, 1] : id === 'east' ? [0, -1] : [2, 1];
  const n = id === 'west' ? 3 : id === 'east' ? 1 : Number(id) - 1;
  const frame = frameOf(solid, axis, sign);
  const shell = boxFaces(xs, ys, zs, PLASTER[n % PLASTER.length], palette.roofGrey);
  // boxFaces: +z, top, bottom, two sides, -z. The front is drawn with its openings.
  const front = axis === 2 ? [0] : sign === 1 ? [3] : [4];
  const faces = shell.filter((_, i) => !front.includes(i));
  if (axis === 2) return [...faces, ...shop(frame, frame.half, ys, n, TRADES[n], out)];
  faces.push(rect(frame, [-frame.half, frame.half], ys, 0, PLASTER[n % PLASTER.length]));
  for (const s of [-1.6, 0, 1.6]) {
    faces.push(rect(frame, [s - 0.6, s + 0.6], [ys[0] + 1.9, ys[0] + 3], 0.012, palette.windowFrame),
      rect(frame, [s - 0.52, s + 0.52], [ys[0] + 1.98, ys[0] + 2.92], 0.018, palette.glass));
  }
  faces.push(rect(frame, [-0.6, 0.6], [ys[0], ys[0] + 1.75], 0.012, palette.doorWood));
  return faces;
}

/** Earth beside the outer walls: the overhead inset looks past them from the ramps and gateways. */
export const earth = () => [[-33, -26], [26, 33]].map(([x0, x1]) => ({ color: palette.soil,
  points: [[x0, 28], [x1, 28], [x1, -42], [x0, -42]].map(([x, z]) => [x, 2.9, z]) }));
