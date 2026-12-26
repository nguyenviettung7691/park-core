// SPDX-License-Identifier: CC-BY-NC-4.0
import { basement, basementDoors } from '../../src/world/maps/basement.ts';
import { floorAt } from './basement-paint.mjs';
import { palette } from './palette.mjs';
import {
  block, boardFrame, boxFaces, disc, frameOf, lettering, rangesOf, rect, solidFaces,
} from './wall-art.mjs';

// What stands on the basement's parking floor (issue #117): walls with their painted foot, numbered
// pillars, doors, fire cabinets, the motorbike rail and the lift lobby. Each drawing stays within
// DECOR_MAX_M of its solid, but for the room behind the lobby's glass, where nobody goes.

/** A whole wall seen along `axis` from its `sign` side, and where a world coordinate lies on it. */
function wallAt(axis, sign, at) {
  const frame = axis === 0 ? boardFrame(at, 0, 0, sign) : boardFrame(0, at, 2, sign);
  const turn = axis === 0 ? -sign : sign;
  const along = (from, to) => [turn * from, turn * to].sort((a, b) => a - b);
  return { frame, turn, along };
}

const DADO_M = 1, STRIPE_M = 0.08;
/** The painted foot of a wall over a stretch of it, following the ramps. */
function dado(axis, sign, at, [from, to]) {
  const { frame, turn, along } = wallAt(axis, sign, at);
  const cuts = axis === 0 ? basement.rampZ.filter((z) => z > from && z < to) : [];
  const stops = [from, ...cuts, to];
  return stops.slice(1).flatMap((end, i) => {
    const [s0, s1] = along(stops[i], end);
    const floor = (s) => (axis === 0 ? floorAt(at + sign * 0.1, turn * s) : floorAt(turn * s, at + sign * 0.1));
    const band = (y0, y1, color) => ({ color, points: [frame.at(s0, floor(s0) + y0, 0.01),
      frame.at(s1, floor(s1) + y0, 0.01), frame.at(s1, floor(s1) + y1, 0.01), frame.at(s0, floor(s0) + y1, 0.01)] });
    return [band(0, DADO_M, palette.ductMetal), band(DADO_M, DADO_M + STRIPE_M, palette.roadYellow)];
  });
}

/** Black and yellow bands round the end of a wall or the foot of a pillar. */
export const hazard = ([x0, x1], y0, [z0, z1], bands, bandM = 0.2, w = 0.012) => Array.from({ length: bands }, (_, i) =>
  boxFaces([x0 - w, x1 + w], [y0 + i * bandM, y0 + (i + 1) * bandM], [z0 - w, z1 + w],
    i % 2 ? palette.trim : palette.kerbPaint).filter((_face, side) => side !== 1)).flat();

/** Wall sides people see: the axis they look along, the side, where it stands and from where to where. */
const SEEN = [
  ...[-1, 1].flatMap((side) => [
    [0, -side, side * 25.6, [-36, 20.6]],
    [0, side, side * 21, [-25.9, 14]],
    [0, -side, side * 20.75, [-25.6, 14]],
  ]),
  [2, 1, -25.6, [-20.75, 20.75]],
  [2, -1, -25.9, [-20.75, 20.75]],
  [2, 1, -32, basement.frontX],
  [2, -1, 20.6, [-25.6, -20]],
  [2, -1, 20.6, [0, 3]],
  [2, -1, 20.6, [11, 25.6]],
  [2, -1, 26.8, [-20, 0]],
  [0, 1, -20, [20.85, 26.8]],
  [0, -1, 0, [20.85, 26.8]],
];

/** Words on the walls: [text, axis, sign, wall, world place along it, foot, letter height, width, colour]. */
export const basementWords = [
  ['B1', 2, 1, -25.6, -12.6, 1.12, 1.05, 3, palette.bandBlue],
  ['B1', 2, 1, -25.6, 14.95, 1.12, 1.05, 3, palette.bandBlue],
  // Over the way down, for whoever comes in.
  ['B1', 2, -1, -4, basement.downLineX, 4.1, 1.2, 3, palette.bandBlue],
  ['B1', 0, 1, -25.6, 6.4, 1.25, 0.95, 3, palette.bandBlue],
  ['CẦU THANG', 2, -1, 20.6, 19.4, 1.5, 0.34, 3, palette.bandBlue],
  ['XE MÁY', 2, -1, 26.8, -15.5, 1.7, 0.4, 3, palette.bandBlue],
  ['ĐI CHẬM', 0, -1, -21, -12, 3.1, 0.5, 4, palette.signRed],
  ['ĐI CHẬM', 0, -1, 25.6, -12, 3.1, 0.5, 4, palette.signRed],
];

export function wallDetails() {
  const [low, high] = [[-21, -20.75], [20.75, 21]];
  return [
    ...SEEN.flatMap((side) => dado(...side)),
    ...basementWords.flatMap(([text, axis, sign, at, place, y, cap, room, color]) => {
      const { frame, turn } = wallAt(axis, sign, at);
      return lettering(frame, text, [turn * place, y], cap, room, 0.016, color);
    }),
    // The ends of the walls that part the ramps from the floor.
    ...[low, high].flatMap((xs) => hazard(xs, 0, [13.7, 14], 6, 0.2, 0.02)),
  ];
}

const steelDoor = (axis, sign, at, place, out) => {
  const { frame, turn } = wallAt(axis, sign, at), s = turn * place;
  out.lit.push(rect(frame, [s - 0.48, s + 0.48], [2.24, 2.5], 0.03, palette.signGreen),
    ...lettering(frame, 'LỐI THOÁT', [s, 2.3], 0.1, 0.85, 0.035, palette.trafficWhite));
  return [
    ...block(frame, [s - 0.58, s + 0.58], [0, 2.18], [0, 0.02], palette.windowFrame),
    rect(frame, [s - 0.5, s + 0.5], [0.01, 2.1], 0.03, palette.gateMetal),
    rect(frame, [s - 0.12, s + 0.12], [1.35, 1.85], 0.035, palette.glass),
    rect(frame, [s - 0.42, s + 0.3], [0.98, 1.05], 0.04, palette.metal),
  ];
};

/** Every door walkers use but the lobby's, which is part of its glass. */
export const doors = (out) => basementDoors.filter(({ id }) => id !== 'lobby')
  .flatMap(({ x, z, facing }) => steelDoor(2, facing, z, x, out));

const PILLAR_ZONES = [
  { has: /^w\d$/, letter: 'A', color: palette.bandBlue },
  { has: /^e\d$/, letter: 'G', color: palette.bandOrange },
  { has: /^n\d$/, letter: 'C', color: palette.bandGreen },
  // The lesson pillars: front (north) and back.
  { has: /^[lr]f$/, letter: 'D', color: palette.bandPurple },
  { has: /^[lr]b$/, letter: 'E', color: palette.bandPurple },
];

/** Each side of a pillar bears the letter of its row alone: letters with numbers name bays. */
export function pillar(solid) {
  const id = solid.id.slice('garage-pillar-'.length);
  const zone = PILLAR_ZONES.find(({ has }) => has.test(id));
  if (!zone) throw new RangeError(`basement: no row for ${solid.id}`);
  const [xs, , zs] = rangesOf(solid);
  const faces = [...solidFaces(solid, palette.edgeStone), ...hazard(xs, 0, zs, 5)];
  for (const [axis, sign] of [[0, 1], [0, -1], [2, 1], [2, -1]]) {
    const frame = frameOf(solid, axis, sign);
    faces.push(rect(frame, [-frame.half, frame.half], [1.35, 2.05], 0.012, zone.color),
      ...lettering(frame, zone.letter, [0, 1.49], 0.42, frame.half * 1.5, 0.018, palette.trafficWhite));
  }
  return faces;
}

/** Which way each cabinet's door looks. */
const CABINETS = { 'north-west': [2, 1], 'north-east': [2, 1], west: [0, 1], east: [0, -1], service: [2, -1] };

/** A red fire cabinet: a hose reel behind glass over two extinguishers. */
export const cabinet = (solid) => fireCabinet(solid, CABINETS[solid.id.slice('garage-cabinet-'.length)]);

/** The same, standing on any floor: `axis` and `sign` say which way its door looks. */
export function fireCabinet(solid, [axis, sign], floorY = 0) {
  const wall = frameOf(solid, axis, sign), frame = { at: (s, y, w) => wall.at(s, floorY + y, w) };
  return [
    ...solidFaces(solid, palette.signRed),
    rect(frame, [-0.27, 0.27], [0.72, 1.28], 0.01, palette.trim),
    disc(frame, 1, 0.23, 0.016, palette.trafficWhite, 12), disc(frame, 1, 0.13, 0.022, palette.signRed, 10),
    disc(frame, 1, 0.05, 0.028, palette.metal, 6),
    rect(frame, [-0.27, 0.27], [0.08, 0.64], 0.01, palette.trim),
    ...[-0.12, 0.12].flatMap((s) => [rect(frame, [s - 0.07, s + 0.07], [0.12, 0.48], 0.016, palette.trafficRed),
      rect(frame, [s - 0.03, s + 0.03], [0.48, 0.57], 0.016, palette.cable),
      rect(frame, [s - 0.05, s + 0.05], [0.24, 0.36], 0.022, palette.trafficWhite)]),
    ...lettering(frame, 'CỨU HỎA', [0, 1.38], 0.09, 0.56, 0.012, palette.trafficWhite),
  ];
}

/** A low tube rail on posts, its outline the solid's. */
export function rail(solid) {
  const [[x0, x1], [y0, y1], [z0, z1]] = rangesOf(solid);
  const posts = Math.round((x1 - x0) / 1.7), step = (x1 - x0 - 0.08) / posts;
  return [
    ...boxFaces([x0, x1], [y1 - 0.08, y1], [z0, z1], palette.roadYellow),
    ...boxFaces([x0, x1], [0.42, 0.48], [z0 + 0.02, z1 - 0.02], palette.roadYellow),
    ...Array.from({ length: posts + 1 }, (_, i) => boxFaces([x0 + i * step, x0 + i * step + 0.08], [y0, y1 - 0.08],
      [z0 + 0.01, z1 - 0.01], i % 2 ? palette.roadYellow : palette.trim)).flat(),
  ];
}

const LOBBY_BACK_Z = 24.4, LOBBY_TOP_Y = 2.9;
const LIFTS_X = [5.1, 7.3];
/** The lobby's glass front with its sliding door, and the lit room with two lifts behind it. */
export function lobby(solid, out) {
  const [[x0, x1], [, top], [z0, z1]] = rangesOf(solid);
  const front = wallAt(2, -1, z0), back = wallAt(2, -1, LOBBY_BACK_Z);
  const door = basementDoors.find(({ id }) => id === 'lobby');
  const doorX = [door.x - 1.2, x1];
  const bar = (xs, ys, color = palette.metal) => boxFaces(xs, ys, [z0, z1], color);
  const faces = [
    // Head and posts give the solid its outline; the panes between them are open to the eye.
    ...bar([x0, x1], [2.45, top], palette.lobbyWall),
    ...[x0, 4.7, 6.55, doorX[0] - 0.08, x1 - 0.08].flatMap((x) => bar([x, x + 0.08], [0, 2.45])),
    ...bar([x0 + 0.08, doorX[0] - 0.08], [0, 0.12]),
    // The two leaves of the door meet in its middle.
    ...bar([door.x - 0.03, door.x + 0.03], [0, 2.35], palette.shutter),
    ...bar([doorX[0], x1 - 0.08], [2.35, 2.45], palette.shutter),
    ...[-0.1, 0.07].map((dx) => rect(front.frame, front.along(door.x + dx, door.x + dx + 0.03), [0.85, 1.35], 0.02,
      palette.trim)),
    // Bands across the glass at eye height, so that nobody walks into it.
    ...[[x0 + 0.08, 4.7], [4.78, 6.55], [6.63, doorX[0] - 0.08], [doorX[0], door.x - 0.03], [door.x + 0.03, x1 - 0.08]]
      .flatMap(([a, b]) => [1.05, 1.5].map((y) => rect(front.frame, front.along(a, b), [y, y + 0.06], -0.05,
        palette.windowFrame))),
    // The room.
    rect(back.frame, back.along(x0, x1), [0, LOBBY_TOP_Y], 0, palette.lobbyWall),
    rect(wallAt(0, 1, x0).frame, wallAt(0, 1, x0).along(z1, LOBBY_BACK_Z), [0, LOBBY_TOP_Y], 0, palette.lobbyWall),
    rect(wallAt(0, -1, x1).frame, wallAt(0, -1, x1).along(z1, LOBBY_BACK_Z), [0, LOBBY_TOP_Y], 0, palette.lobbyWall),
    ...[[0.01, palette.lobbyFloor], [LOBBY_TOP_Y, palette.trafficWhite]].map(([y, color]) =>
      ({ color, points: [[x0, z1], [x1, z1], [x1, LOBBY_BACK_Z], [x0, LOBBY_BACK_Z]].map(([x, z]) => [x, y, z]) })),
    // A bench and a pot plant by the far wall.
    ...boxFaces([8.6, 10.2], [0.38, 0.46], [23.8, 24.25], palette.woodRail),
    ...[8.75, 9.95].flatMap((x) => boxFaces([x, x + 0.1], [0, 0.38], [23.85, 24.2], palette.trim)),
    ...boxFaces([10.4, 10.8], [0, 0.45], [23.8, 24.2], palette.pot),
    ...[[0, 0.5], [0.12, 0.35], [-0.12, 0.4]].flatMap(([dx, h]) =>
      boxFaces([10.5 + dx, 10.7 + dx], [0.45, 0.6 + h], [23.9, 24.1], palette.leaf)),
  ];
  for (const x of LIFTS_X) {
    faces.push(...block(back.frame, back.along(x - 0.68, x + 0.68), [0, 2.3], [0, 0.06], palette.ductSeam),
      ...[[x - 0.55, x - 0.01], [x + 0.01, x + 0.55]].map((xs) =>
        rect(back.frame, back.along(...xs), [0.02, 2.15], 0.07, palette.waterTank)),
      rect(back.frame, back.along(x + 0.85, x + 0.97), [1, 1.35], 0.02, palette.metal));
    out.lit.push(rect(back.frame, back.along(x - 0.2, x + 0.2), [2.36, 2.54], 0.02, palette.trim),
      ...lettering(back.frame, 'B1', [-x, 2.39], 0.12, 0.3, 0.025, palette.trafficRed),
      disc({ at: (s, y, w) => back.frame.at(s - x - 0.91, y, w) }, 1.22, 0.035, 0.03, palette.tubeLight, 8));
  }
  for (const x of [4.6, 7, 9.4]) {
    out.lit.push({ color: palette.tubeLight, points: [[x - 0.6, 22.2], [x + 0.6, 22.2], [x + 0.6, 22.5], [x - 0.6, 22.5]]
      .map(([px, z]) => [px, LOBBY_TOP_Y - 0.01, z]) });
  }
  const sign = [door.x - 5.6, door.x - 2.2], middle = -(sign[0] + sign[1]) / 2;
  out.lit.push(rect(front.frame, front.along(...sign), [2.5, 2.94], 0.03, palette.trafficBlue),
    ...lettering(front.frame, 'THANG MÁY', [middle, 2.59], 0.22, 3, 0.036, palette.trafficWhite));
  return faces;
}
