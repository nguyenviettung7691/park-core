// SPDX-License-Identifier: CC-BY-NC-4.0
import {
  basement, basementCrossings, basementDoors, basementFloor,
} from '../../src/world/maps/basement.ts';
import { floorHeightAt } from '../../src/world/floor-profile.ts';
import { laneArrow } from './layout-art.mjs';
import { palette } from './palette.mjs';
import { lettering } from './wall-art.mjs';

// Everything flat on the basement's floors (issue #117). `bays` is what lessons hide: every bay with
// its number, and the paint of the cross aisle, which runs through the lesson area. `road` stays.

export const floorAt = (x, z) => floorHeightAt(basementFloor, x, z);

/** Heights over the floor, each kind of paint clear of the ones it lies on. */
const LAYER = { coat: 0.003, joint: 0.005, damp: 0.007, tyre: 0.01, drain: 0.013, paint: 0.016, over: 0.02 };

/** A patch on the floor, following it. One that crosses the foot or the head of a ramp would not lie on it. */
const patch = ([x0, x1], [z0, z1], layer, color) => ({ color, points: [[x0, z1], [x1, z1], [x1, z0], [x0, z0]]
  .map(([x, z]) => [x, floorAt(x, z) + layer, z]) });

const {
  westAisleX, eastAisleX, crossAisleZ, northAisleZ, southAisleZ, upLaneX, downLaneX, rampZ, topLaneZ, streetZ,
  upLineX, downLineX, topLineZ, streetLineZ, westLineX, eastLineX, northLineZ, crossLineZ, southLineZ,
} = basement;
const SERVICE_Z = 20.6;
const [NORTH, SOUTH, EAST, WEST] = [0, Math.PI, -Math.PI / 2, Math.PI / 2];

/** Lane arrows, clockwise like the traffic; those of the cross aisle are painted with the bays. */
export const basementArrows = [
  { x: 17, z: southLineZ, yawRad: WEST, turn: 'ahead' },
  { x: 4, z: southLineZ, yawRad: WEST, turn: 'ahead' },
  { x: -5, z: southLineZ, yawRad: WEST, turn: 'ahead-right' },
  { x: -16.4, z: southLineZ, yawRad: WEST, turn: 'right' },
  { x: westLineX, z: 8, yawRad: NORTH, turn: 'ahead-right' },
  { x: westLineX, z: -5, yawRad: NORTH, turn: 'ahead' },
  { x: westLineX, z: -11, yawRad: NORTH, turn: 'right' },
  { x: -4, z: northLineZ, yawRad: EAST, turn: 'ahead' },
  { x: 4, z: northLineZ, yawRad: EAST, turn: 'right' },
  { x: eastLineX, z: -8, yawRad: SOUTH, turn: 'ahead' },
  { x: eastLineX, z: 9.6, yawRad: SOUTH, turn: 'right' },
  { x: -4.4, z: crossLineZ, yawRad: EAST, turn: 'ahead' },
  { x: 2, z: crossLineZ, yawRad: EAST, turn: 'right' },
  { x: upLineX, z: -5, yawRad: NORTH, turn: 'ahead' },
  { x: upLineX, z: -20.5, yawRad: NORTH, turn: 'ahead-right' },
  { x: -13, z: topLineZ, yawRad: EAST, turn: 'ahead' },
  { x: 0, z: topLineZ, yawRad: EAST, turn: 'ahead' },
  { x: 13, z: topLineZ, yawRad: EAST, turn: 'right' },
  { x: downLineX, z: -10, yawRad: SOUTH, turn: 'ahead' },
  { x: downLineX, z: 9, yawRad: SOUTH, turn: 'right' },
  { x: -13, z: streetLineZ, yawRad: EAST, turn: 'ahead' },
  { x: 13, z: streetLineZ, yawRad: EAST, turn: 'ahead-right' },
];
const inCrossAisle = ({ z }) => z === crossLineZ;

/** Paint on the floor drawn like a sign on a wall, for whoever looks along `[dx, dz]`: s right, y ahead. */
const floorFrame = (x, z, [dx, dz]) => ({ at: (s, y, w) => {
  const [px, pz] = [x - s * dz + y * dx, z + s * dx + y * dz];
  return [px, floorAt(px, pz) + w, pz];
} });

/** Rows of bays: their letter, where they are and which way a driver faces to pull in. No row B: B1 is the floor. */
const ROWS = [
  // The north row reaches over the ends of the outer ones.
  { letter: 'C', has: (_x, z) => z < northAisleZ[0], into: [0, -1] },
  { letter: 'A', has: (x) => x < -15, into: [-1, 0] },
  { letter: 'G', has: (x) => x > 15, into: [1, 0] },
  { letter: 'D', has: (_x, z) => z < -9, into: [0, 1] },
  { letter: 'D', has: (_x, z) => z < 0, into: [0, -1] },
  { letter: 'E', has: (_x, z) => z < 8, into: [0, 1] },
  { letter: 'E', has: () => true, into: [0, -1] },
];

const rowOf = ({ centerM: [x, , z] }) => ROWS.find(({ has }) => has(x, z));

/** The name painted at the mouth of each bay: its row's letter and its place in the row. */
export function bayNames(spots) {
  const counts = {};
  return spots.map((spot) => {
    const { letter } = rowOf(spot);
    counts[letter] = (counts[letter] ?? 0) + 1;
    return `${letter}${counts[letter]}`;
  });
}

const LINE_M = 0.1;
/** Lines between the bays of a row and across their mouths, and a number at each mouth. */
function bayPaint(spots) {
  const faces = [], drawn = new Set(), names = bayNames(spots);
  const line = (xs, zs) => {
    const key = [...xs, ...zs].map((value) => value.toFixed(2)).join();
    if (!drawn.has(key)) faces.push(patch(xs, zs, LAYER.paint, palette.roadWhite));
    drawn.add(key);
  };
  for (const [i, spot] of spots.entries()) {
    const { centerM: [x, , z], halfWidthM: hw, halfLengthM: hl } = spot;
    const { into: [dx, dz] } = rowOf(spot);
    const around = (value) => [value - LINE_M / 2, value + LINE_M / 2];
    if (dx) {
      for (const side of [-hw, hw]) line([x - hl, x + hl], around(z + side));
      line(around(x - dx * hl), [z - hw + LINE_M / 2, z + hw - LINE_M / 2]);
    } else {
      for (const side of [-hw, hw]) line(around(x + side), [z - hl, z + hl]);
      line([x - hw + LINE_M / 2, x + hw - LINE_M / 2], around(z - dz * hl));
    }
    faces.push(...lettering(floorFrame(x - dx * (hl - 0.3), z - dz * (hl - 0.3), [dx, dz]),
      names[i], [0, 0], 0.42, 1.4, LAYER.paint, palette.roadWhite));
  }
  return faces;
}

/** White bars along the cars' way over one crossing. */
function crossing({ x, widthM, z: [z0, z1] }) {
  const bars = Math.round((z1 - z0) / 0.9), step = (z1 - z0) / bars;
  return Array.from({ length: bars }, (_, i) => patch([x - widthM / 2, x + widthM / 2],
    [z0 + (i + 0.25) * step, z0 + (i + 0.75) * step], LAYER.over, palette.roadWhite));
}

/** A painted speed bump: yellow and black blocks across a lane. */
function bump([x0, x1], [z0, z1]) {
  const alongX = x1 - x0 > z1 - z0, length = alongX ? x1 - x0 : z1 - z0;
  const blocks = Math.round(length / 0.5), step = length / blocks;
  return Array.from({ length: blocks }, (_, i) => {
    const range = [i * step, (i + 1) * step], color = i % 2 ? palette.trim : palette.roadYellow;
    return alongX ? patch(range.map((d) => x0 + d), [z0, z1], LAYER.paint, color)
      : patch([x0, x1], range.map((d) => z0 + d), LAYER.paint, color);
  });
}

/** A channel with a grating across a lane, or a square gully. */
export function drain([x0, x1], [z0, z1], bars) {
  const step = (x1 - x0) / bars;
  return [patch([x0, x1], [z0, z1], LAYER.drain, palette.cable),
    ...Array.from({ length: bars }, (_, i) => patch([x0 + (i + 0.3) * step, x0 + (i + 0.7) * step],
      [z0 + 0.04, z1 - 0.04], LAYER.paint, palette.metal))];
}

/** Two dark streaks where cars turn right, from `startRad` on round (x, z). */
export function tyreMarks(x, z, startRad, radii = [4.2, 5.75], sweepRad = Math.PI / 2) {
  const steps = 7, at = (r, angle) => {
    const [px, pz] = [x + Math.cos(angle) * r, z + Math.sin(angle) * r];
    return [px, floorAt(px, pz) + LAYER.tyre, pz];
  };
  return radii.flatMap((r) => Array.from({ length: steps }, (_, i) => {
    const [a, b] = [i, i + 1].map((n) => startRad + sweepRad * n / steps);
    // Thin where the tyres begin and stop slipping.
    const [wa, wb] = [i, i + 1].map((n) => 0.03 + 0.08 * Math.sin(Math.PI * n / steps));
    return { color: palette.tyreMark, points: [at(r - wa, a), at(r - wb, b), at(r + wb, b), at(r + wa, a)] };
  }));
}

/** An uneven damp patch. */
export const damp = (x, z, rx, rz, color) => ({ color, points: Array.from({ length: 18 }, (_, i) => {
  const angle = -2 * Math.PI * i / 18, r = 0.85 + 0.1 * Math.sin(2 * angle + x) + 0.07 * Math.sin(3 * angle + z);
  const [px, pz] = [x + Math.cos(angle) * rx * r, z + Math.sin(angle) * rz * r];
  return [px, floorAt(px, pz) + LAYER.damp, pz];
}) });

/** Where the walkers' way along the service rooms begins, past the gap in the motorbike rail, and ends. */
const WALKWAY_X = [-10.8, 17.2];

/** The coloured coats: green where cars drive, red where people walk. */
function coats() {
  const green = [
    [westAisleX, [northAisleZ[1], southAisleZ[0]]], [eastAisleX, [northAisleZ[1], southAisleZ[0]]],
    [[-20.75, 20.75], northAisleZ], [[upLaneX[0], downLaneX[1]], [southAisleZ[0], 19]],
    [[upLaneX[0], WALKWAY_X[0]], [19, SERVICE_Z]], [[WALKWAY_X[1], downLaneX[1]], [19, SERVICE_Z]],
    [upLaneX, [rampZ[1], southAisleZ[0]]], [downLaneX, [rampZ[1], southAisleZ[0]]],
  ].map(([xs, zs]) => patch(xs, zs, LAYER.coat, palette.epoxyGreen));
  const north = basementDoors.find(({ id }) => id === 'north');
  // From the north crossing the way to the door widens over the corner of the last bay before it.
  const crossingX = basementCrossings.north.x - basementCrossings.north.widthM / 2;
  const [pathX, mouthZ, linkZ] = [north.x - 0.9, northAisleZ[0], northAisleZ[0] - 1.8];
  const flat = (points, layer, color) => ({ color, points: points.map(([x, z]) => [x, layer, z]) });
  return [...green,
    patch(WALKWAY_X, [19, SERVICE_Z], LAYER.coat, palette.epoxyRed),
    patch(WALKWAY_X, [18.95, 19.05], LAYER.paint, palette.roadYellow),
    patch([north.x - 0.9, north.x + 0.9], [north.z, northAisleZ[0]], LAYER.coat, palette.epoxyRed),
    flat([[crossingX, mouthZ], [pathX, mouthZ], [pathX, linkZ]], LAYER.coat, palette.epoxyRed),
    patch([pathX - 0.05, pathX + 0.05], [north.z, linkZ], LAYER.paint, palette.roadYellow),
    flat([[crossingX - 0.06, mouthZ], [crossingX + 0.06, mouthZ], [pathX + 0.05, linkZ], [pathX - 0.05, linkZ]],
      LAYER.over, palette.roadYellow),
    patch([north.x + 0.85, north.x + 0.95], [north.z, mouthZ], LAYER.paint, palette.roadYellow),
  ];
}

/** Saw cuts in the floor, across the aisles and the top lane. */
function joints() {
  const cut = (xs, zs) => patch(xs, zs, LAYER.joint, palette.floorJoint);
  return [
    ...[-9.4, -2, 5.6].flatMap((z) => [westAisleX, eastAisleX].map((xs) => cut(xs, [z - 0.015, z + 0.015]))),
    ...[-15.4, -7, 0.5, 9].flatMap((x) => [cut([x - 0.015, x + 0.015], northAisleZ),
      cut([x - 0.015, x + 0.015], [southAisleZ[0], 18.95])]),
    ...[-20, -10, -3, 6, 16].map((x) => cut([x - 0.015, x + 0.015], topLaneZ)),
  ];
}

/** The street past the gateways: asphalt, a gutter and the far pavement. */
const street = () => [
  patch([-25.75, 25.75], [streetZ[0] + 0.9, streetZ[1]], LAYER.coat, palette.asphalt),
  patch([-25.75, 25.75], [streetZ[0], streetZ[0] + 0.75], LAYER.coat, palette.sidewalkTile),
  patch([-25.75, 25.75], [streetZ[0] + 0.75, streetZ[0] + 0.9], LAYER.coat, palette.kerb),
];

/** The line to stop at and a give-way triangle before the lane cars come in by. */
const giveWay = () => {
  const [x, z] = [18.3, topLineZ];
  const triangle = (tip, half, layer, color) => ({ color, points: [[x - tip, z], [x + tip * 0.7, z + half],
    [x + tip * 0.7, z - half]].map(([px, pz]) => [px, floorAt(px, pz) + layer, pz]) });
  return [patch([19.9, 20.3], [topLaneZ[0] + 0.1, topLaneZ[1]], LAYER.paint, palette.roadWhite),
    triangle(1, 0.7, LAYER.paint, palette.roadWhite), triangle(0.6, 0.4, LAYER.over, palette.grime)];
};

export function basementPaint(layout) {
  const paint = (arrow) => laneArrow(arrow, (x, z) => floorAt(x, z) + LAYER.paint, palette.roadWhite);
  const lanes = [upLaneX, downLaneX];
  const bays = [
    ...bayPaint(layout.parkingSpots), ...basementArrows.filter(inCrossAisle).flatMap(paint),
    ...crossing(basementCrossings.cross),
    patch([5.5, 5.85], [crossAisleZ[0] + 0.1, crossAisleZ[1] - 0.1], LAYER.paint, palette.roadWhite),
  ];
  const road = [
    ...coats(), ...joints(), ...street(),
    ...basementArrows.filter((arrow) => !inCrossAisle(arrow)).flatMap(paint),
    ...crossing(basementCrossings.south), ...crossing(basementCrossings.north), ...giveWay(),
    patch([eastAisleX[0] + 0.1, eastAisleX[1] - 0.1], [13.2, 13.55], LAYER.paint, palette.roadWhite),
    ...lanes.flatMap((xs) => [...bump(xs, [1.5, 1.95]), ...drain(xs, [0.3, 0.6], 18),
      ...drain(xs, [rampZ[0] - 0.5, rampZ[0] - 0.2], 18)]),
    ...bump(westAisleX, [11.4, 11.85]), ...bump(eastAisleX, [-12.6, -12.15]),
    ...bump([-0.4, 0.05], [southAisleZ[0] + 0.1, 18.95]),
    // Grip grooves across the ramps.
    ...lanes.flatMap(([x0, x1]) => Array.from({ length: 19 }, (_, i) => patch([x0 + 0.6, x1 - 0.6],
      [-1.1 - i * 1.2, -0.96 - i * 1.2], LAYER.joint, palette.gutter))),
    ...lanes.flatMap(([x0, x1]) => [x0 + 0.35, x1 - 0.45].map((x) =>
      patch([x, x + 0.1], rampZ, LAYER.paint, palette.roadYellow))),
    ...[[-15.1, -20.1], [15.1, -20.1], [15.1, 2.4], [2.6, 18.6], [-15.1, 18.6]].flatMap(([x, z]) => drain([x - 0.2, x + 0.2], [z - 0.2, z + 0.2], 4)),
    ...tyreMarks(-7.6, 12.2, Math.PI / 2), ...tyreMarks(-7.6, -12.6, Math.PI),
    ...tyreMarks(7.6, -12.6, -Math.PI / 2), ...tyreMarks(7.6, 12.2, 0),
    ...tyreMarks(-17.9, 12.2, Math.PI / 2, [4.3, 5.8]), ...tyreMarks(17.9, 12.2, 0, [4.3, 5.8]),
    damp(-24.2, 3.4, 0.9, 1.3, palette.epoxyDamp), damp(24.4, 4.4, 0.8, 1.6, palette.epoxyDamp),
    damp(-3.2, -19.4, 1.5, 0.6, palette.epoxyDamp), damp(14.4, 7.2, 0.7, 1.2, palette.epoxyDamp),
    damp(-14.2, -1.6, 0.8, 1.4, palette.epoxyDamp), damp(-19.6, -1.9, 0.8, 1, palette.floorDamp),
    damp(19.3, 3.4, 1, 0.8, palette.floorDamp), damp(-7, -31.2, 1.8, 0.6, palette.floorDamp),
    damp(8, -26.8, 1.6, 0.6, palette.floorDamp), damp(5.2, -24.6, 0.8, 0.7, palette.floorDamp),
  ];
  return { bays, road };
}
