// SPDX-License-Identifier: CC-BY-NC-4.0
import {
  CARPARK_FLOORS_Y, CARPARK_SLAB_M, carparkBuilding, carparkCoreDoors, carparkDownRamps, carparkLayout, carparkRamps,
  carparkStreet,
} from '../../src/world/maps/carpark.ts';
import { boxGeometry, transformGeometry } from '../asset-geometry.mjs';
import { duct, litBoard, pipe, roundMirror, trafficSign, under } from './basement-hung.mjs';
import { fireCabinet, hazard } from './basement-rooms.mjs';
import { wallFrame, write } from './house-fronts.mjs';
import { addLamp } from './lamp-art.mjs';
import { palette } from './palette.mjs';
import { ribbon, roofTank } from './street-details.mjs';
import { boardFrame, boxFaces, disc, lettering, rangesOf, rect, solidFaces } from './wall-art.mjs';

// What is fixed to the decks of the car park (issue #117): beams, pipes, lamps and signs under them, hose
// cabinets, mirrors, the stair core and the marks on walls and pillars. Each deck has its colour. What
// would come within lesson 7's bounds goes to `free`, which free drive alone shows.

const [L0, L1, L2] = CARPARK_FLOORS_Y;
/** Beams hang this far under a deck's underside: 2.25 m over the floor. */
export const BEAM_DEPTH_M = 0.3;
const CEILING_M = L1 - L0 - CARPARK_SLAB_M;
export const DECKS = [
  { y: L0, name: 'L0', color: palette.bandGreen }, { y: L1, name: 'L1', color: palette.bandBlue },
  { y: L2, name: 'L2', color: palette.bandOrange },
];
const deckAt = (y) => DECKS.findLast((deck) => y >= deck.y - 1e-6);

/** Near lesson 7's bounds on L0, with room to spare. */
export const inLesson = (x, z, y) => y < L1 - 0.3 && x > 6.4 && x < 18 && z > -8.2 && z < 19.4;

const GREEN = [palette.signGreen, palette.trafficWhite], BLUE = [palette.trafficBlue, palette.trafficWhite];
const RED = [palette.trafficRed, palette.trafficWhite];
const { footZ, headZ, laneX: UP } = carparkRamps, { laneX: DOWN } = carparkDownRamps;
const middle = ([a, b]) => (a + b) / 2;
const upX = middle(UP), downX = middle(DOWN);
/**
 * Foot of a board that just fits between 2.2 m and the ceiling. The chase camera follows a car right under
 * the ceilings, and over the ramps as high as the signs, so all of them stand beside its way, not across it.
 */
const LOW = 2.21, BOARD_M = 0.33;
const noEntry = (y, xs, z, side) => xs.map((x) => ({ shows: 'no-entry', x, z, y: y + LOW, axis: 2, sign: side, widthM: 1.15, colors: RED }));
/**
 * Signs over the lanes: `y` their foot, `axis` and `sign` the side they are read from. Under a deck, where a
 * round sign has no room, `no-entry` is a board with a small one and the words.
 */
export const carparkSigns = [
  ...[L0, L1].map((y) => ({ shows: 'LỐI LÊN', arrow: 'ahead', x: -16.88, z: footZ + 0.5, y: y + LOW, axis: 2, sign: 1, widthM: 1.3, colors: BLUE })),
  ...noEntry(L0, [18.86, 21.74], footZ + 0.5, 1), ...noEntry(L1, [-16.94], headZ - 0.5, -1),
  { shows: 'LỐI XUỐNG', arrow: 'ahead', x: 21.5, z: headZ - 0.5, y: L1 + LOW, axis: 2, sign: -1, widthM: 1.5, colors: BLUE },
  // In the open, on posts on the walls beside the ramp; here just inside them, clear of the roof's edge
  // on one side and the neighbour's wall on the other.
  ...[[18.36, 18.12], [22.24, 22.48]].map(([x, postX]) => ({ shows: 'no-entry', x, z: footZ + 0.04, y: L1 + LOW, axis: 2, sign: 1, postX })),
  { shows: 'LỐI XUỐNG', arrow: 'ahead', x: 21.84, z: headZ + 0.2, y: L2 + LOW, axis: 2, sign: -1, widthM: 1.5, colors: BLUE, postX: 22.48 },
  ...[-17.65, -13.83].map((x) => ({ shows: 'no-entry', x, z: headZ + 0.2, y: L2 + LOW, axis: 2, sign: -1, postX: x })),
  { shows: 'LỐI RA', arrow: 'ahead', x: downX, z: carparkStreet.gateZ - 0.3, y: L0 + LOW, axis: 2, sign: -1, widthM: 2.2, colors: GREEN },
  // The ways on from the aisles, beside their ends and clear of the pipe along aisle A.
  ...[L0, L1].map((y) => ({ shows: 'LỐI LÊN', arrow: 'right', x: -8.25, z: 16.2, y: y + LOW, axis: 2, sign: -1, widthM: 1.45, colors: BLUE })),
  { shows: 'LỐI RA', arrow: 'right', x: 11.12, z: -16.2, y: L1 + LOW, axis: 2, sign: 1, widthM: 1.45, colors: GREEN },
];

/** Pipes, trays, ducts and lamps under one deck over the floor at `y`; `to` takes a part by where it is. */
function services(y, to, out) {
  const top = y + CEILING_M, faces = (x, z, parts) => to(x, z, y).push(...parts);
  const length = [-21.7, 21.7];
  // Fire pipes over the aisles, a sprinkler head every 3.4 m.
  for (const x of [-7.4, 8.2]) {
    const runs = x > 6 && y === L0 ? [[length[0], -8.2], [-8.2, 19.4], [19.4, length[1]]] : [length];
    for (const run of runs) faces(x, middle(run), pipe(2, run, x, top - 0.05, 0.028, palette.signRed));
    for (let z = -20.4; z < 21; z += 3.4) {
      faces(x, z, under([x - 0.04, x + 0.04], [top - 0.14, top - 0.07], [z - 0.04, z + 0.04], palette.waterTank));
    }
  }
  // Water pipes along the ramp wall, a cable tray and an air duct down the middle of the island.
  faces(-13, 0, [
    ...pipe(2, [-13, 21.7], -13.2, top - 0.2, 0.06, palette.pipeBlue), ...pipe(2, [-13, 21.7], -13.0, top - 0.2, 0.05, palette.pipeGreen),
    ...[-11, -5.8, -2.6, 2.9, 5.9, 12, 17].flatMap((z) => under([-13.32, -12.9], [top - 0.29, top - 0.26], [z, z + 0.05], palette.metal)),
  ]);
  faces(1, 0, [
    ...under([2.5, 2.86], [top - 0.29, top - 0.24], [-16.9, 16.9], palette.shutter),
    ...[2.58, 2.68, 2.77].flatMap((x) => pipe(2, [-16.9, 16.9], x, top - 0.22, 0.03, palette.cable)),
    ...duct(2, [-16.6, 16.6], [0.35, 0.95], [top - 0.33, top], -1),
  ]);
  // Tube lamps clear of the beams, [x, z, long axis].
  const lamps = [
    ...[-13.2, -4.4, 4.4, 13.2].flatMap((z) => [[-5.9, z, 2], [9.7, z, 2], [-10.9, z, 2], [5.2, z, 2], [14.6, z, 2]]
      .filter(([x]) => !(x === -10.9 && z < -10))),
    ...[-0.9, 5.2, 14.4, -10.6].flatMap((x) => [[x, -19.6, 0], [x, 19.6, 0]]), [upX, -16.4, 2], [upX, 16.4, 2],
  ];
  for (const [x, z, axis] of lamps) {
    const range = (across, along) => (axis === 0 ? [[x - along, x + along], [z - across, z + across]]
      : [[x - across, x + across], [z - along, z + along]]);
    const [tx, tz] = range(0.1, 0.64), [lx, lz] = range(0.045, 0.6);
    faces(x, z, under(tx, [top - 0.04, top], tz, palette.windowFrame));
    const tube = under(lx, [top - 0.075, top - 0.04], lz, palette.tubeLight);
    const lamp = { kind: 'tube', at: [x, top - 0.075, z], dir: axis === 0 ? [1, 0] : [0, 1] };
    if (inLesson(x, z, y)) {
      out.free.push(...tube);
      out.lamps.push({ ...lamp, only: 'free-drive' });
    } else {
      out.lit.push(...tube);
      out.lamps.push(lamp);
    }
  }
}

/** Ceiling beams under each covered deck, over the pillar lines; never over a ramp strip. */
export function beams(layout) {
  const parts = [];
  const pillars = layout.solids.filter(({ art }) => art === 'pillar');
  const lines = (list, axis) => [...new Set(list.map(({ centerM }) => Math.round(centerM[axis] * 100) / 100))].sort((a, b) => a - b);
  const zs = lines(pillars, 2), xs = lines(pillars.filter(({ id }) => id.includes('back') || id.includes('spine')), 0);
  const west = Math.min(...xs) - 0.2, east = carparkBuilding.halfX - 0.25, south = carparkBuilding.halfZ - 0.25, north = -south;
  const beam = (size, at) => transformGeometry(boxGeometry(size, palette.yardConcrete), at);
  for (const deckY of [L1, L2]) {
    const y = deckY - CARPARK_SLAB_M - BEAM_DEPTH_M / 2;
    for (const z of zs) parts.push(beam([east - west, BEAM_DEPTH_M, 0.3], [(east + west) / 2, y, z]));
    for (const x of xs) parts.push(beam([0.3, BEAM_DEPTH_M, south - north], [x, y, (north + south) / 2]));
  }
  return parts;
}

/** A sign and what holds it: rods to the deck above, or a post on the wall beside the ramp. */
function sign(it, out) {
  const { shows, x, y, axis, sign: side, widthM, heightM = BOARD_M, colors, postX } = it;
  const topY = postX === undefined ? deckAt(y).y + CEILING_M : undefined;
  if (postX !== undefined) {
    const z = it.z - side * 0.07;
    out.standing.push(...boxFaces([postX - 0.05, postX + 0.05], [deckAt(y).y + 0.95, y + (colors ? heightM : 0.5)], [z - 0.05, z + 0.05], palette.metal));
  }
  if (!colors) {
    trafficSign(out, it, topY);
    return;
  }
  const words = shows === 'no-entry' ? 'CẤM VÀO' : shows;
  litBoard(out, { ...it, shows: words, heightM, shiftM: words === shows ? undefined : -0.16 }, topY);
  if (shows === 'no-entry') {
    // On the board's end, where an arrow would be.
    const frame = boardFrame(x, it.z, axis, side), up = y + heightM / 2;
    const at = { at: (u, v, w) => frame.at(u + widthM / 2 - 0.2, v, w) };
    out.lit.push(disc(at, up, 0.14, 0.035, palette.trafficWhite, 12), disc(at, up, 0.12, 0.039, palette.trafficRed, 12),
      rect(at, [-0.08, 0.08], [up - 0.022, up + 0.022], 0.043, palette.trafficWhite));
    // Those who come the right way see a plain back.
    out.hung.push(rect(boardFrame(x, it.z, axis, -side), [-widthM / 2, widthM / 2], [y, y + heightM], 0.036, palette.metal));
  }
}

/** Everything over the drivers' heads. `hung` takes the light of the place, `lit` shines. */
export function fittings(layout, out) {
  const to = (x, z, y) => (inLesson(x, z, y) ? out.free : out.hung);
  for (const y of [L0, L1]) services(y, to, out);
  for (const it of carparkSigns) sign(it, out);
  // The beams end flush with the outer faces of the pillars at both ramps: one face over both.
  for (const { centerM: [x, , z], halfExtentsM: [hx, , hz] } of layout.solids.filter(({ id }) => /^carpark-pillar-[we]-back-/.test(id))) {
    for (const y of [L0, L1]) out.hung.push(rect(boardFrame(x + Math.sign(x) * hx, z, 0, Math.sign(x)), [-hz, hz], [y + CEILING_M - BEAM_DEPTH_M, y + CEILING_M], 0.004, palette.edgeStone));
  }
  // Lamps on the roof's parapets.
  for (const [x, z, dx, dz] of [[-17.875, -15.5, 1, 0], [-17.875, 15.5, 1, 0], [17.875, -5, -1, 0], [17.875, 12, -1, 0], [2, 21.875, 0, -1], [2, -21.875, 0, 1]]) {
    const foot = L2 + 1.05, top = 8.75, tip = [x + dx * 1.1, z + dz * 1.1];
    const across = (a, b) => [Math.min(a, b) - 0.04, Math.max(a, b) + 0.04];
    out.standing.push(...boxFaces([x - 0.045, x + 0.045], [foot, top], [z - 0.045, z + 0.045], palette.lampIron),
      ...boxFaces(across(x, tip[0]), [top, top + 0.07], across(z, tip[1]), palette.lampIron));
    const [hx, hz] = [x + dx * 0.85, z + dz * 0.85], [rx, rz] = dx ? [0.3, 0.12] : [0.12, 0.3];
    addLamp(out, boxFaces([hx - rx, hx + rx], [top - 0.05, top], [hz - rz, hz + rz], palette.lampGlobe),
      { kind: 'roof', at: [hx, top - 0.05, hz], dir: [dx, dz] });
  }
}

const FACING = { core: [0, 1], north: [2, 1], south: [2, -1] };
export const cabinet = (solid) => fireCabinet(solid, FACING[solid.id.split('-').at(-1)], solid.centerM[1] - solid.halfExtentsM[1]);

/** A round mirror on a post in a corner, under a small square hood, for whoever comes along either lane. */
export function mirror(solid) {
  const [xs, [y0, y1], zs] = rangesOf(solid), [x, , z] = solid.centerM;
  const glass = carparkLayout.roundMirrors.find(({ at }) => at.every((value, axis) =>
    Math.abs(value - solid.centerM[axis]) < solid.halfExtentsM[axis]));
  const back = glass.look.map((d) => -d * 0.1);
  return [...boxFaces(xs, [y0, y0 + 0.14], zs, palette.kerbPaint), ...hazard([x + back[0] - 0.05, x + back[0] + 0.05], y0 + 0.14, [z + back[1] - 0.05, z + back[1] + 0.05], 4, 0.18, 0),
    ...boxFaces([x + back[0] - 0.04, x + back[0] + 0.04], [y0 + 0.86, y1 - 0.04], [z + back[1] - 0.04, z + back[1] + 0.04], palette.metal),
    ...boxFaces(xs, [y1 - 0.04, y1], zs, palette.signOrange),
    ...roundMirror(glass, palette.yardConcrete)];
}

/** A pillar's colour and deck on each side; near lesson 7 they stay as they were. */
export function pillarMarks(solid) {
  const [x, , z] = solid.centerM;
  return [L0, L1].filter((y) => !(y === L0 && x > 6)).flatMap((y) => {
    const { name, color } = deckAt(y);
    return [[0, 1], [0, -1], [2, 1], [2, -1]].flatMap(([axis, sign]) => {
      const frame = wallFrame(solid, axis, sign);
      return [rect(frame, [-frame.half, frame.half], [y + 1.3, y + 1.95], 0.012, color),
        ...lettering(frame, name, [0, y + 1.46], 0.34, 2 * frame.half - 0.1, 0.018, palette.trafficWhite)];
    });
  });
}

/** Where the car park's name stands on its core, and the ways it leads to. */
export function core(solid, out) {
  const east = wallFrame(solid, 0, 1), south = wallFrame(solid, 2, 1);
  const { z } = carparkCoreDoors, doors = east.sOf((z[0] + z[1]) / 2), lift = east.sOf(-13.8);
  const faces = [...solidFaces(solid, palette.plasterCream)];
  for (const { y, name, color } of DECKS) {
    for (const frame of [east, south]) faces.push(rect(frame, [-frame.half, frame.half], [y, y + 1], 0.006, color),
      rect(frame, [-frame.half, frame.half], [y + 1, y + 1.07], 0.008, palette.trafficWhite));
    // The stair door's two leaves, as wide as the way walkers come out by.
    faces.push(rect(east, [doors - 0.7, doors + 0.7], [y, y + 2.14], 0.02, palette.windowFrame),
      ...[-1, 1].flatMap((side) => {
        const leaf = [doors + side * 0.32 - 0.3, doors + side * 0.32 + 0.3];
        return [rect(east, leaf, [y + 0.02, y + 2.06], 0.028, palette.gateMetal),
          rect(east, [leaf[0] + 0.18, leaf[1] - 0.18], [y + 1.2, y + 1.8], 0.034, palette.glass),
          rect(east, [doors + side * 0.1 - 0.03, doors + side * 0.1 + 0.03], [y + 0.95, y + 1.15], 0.036, palette.metal)];
      }),
      rect(east, [lift - 0.52, lift + 0.52], [y, y + 2.14], 0.02, palette.ductSeam),
      ...[[-0.44, -0.01], [0.01, 0.44]].map(([a, b]) => rect(east, [lift + a, lift + b], [y + 0.02, y + 2.06], 0.028, palette.waterTank)));
    out.lit.push(rect(east, [doors - 0.7, doors + 0.7], [y + 2.2, y + 2.46], 0.03, palette.signGreen),
      ...write(out, east, 'CẦU THANG', [doors, y + 2.26], 0.12, 1.2, 0.036, palette.trafficWhite),
      rect(east, [lift - 0.52, lift + 0.52], [y + 2.2, y + 2.46], 0.03, palette.trafficBlue),
      ...write(out, east, 'THANG MÁY', [lift, y + 2.26], 0.12, 0.92, 0.036, palette.trafficWhite));
    // On the roof the name of the place stands there.
    if (y < L2) faces.push(...write(out, south, `XE MÁY ${name}`, [0, y + 1.42], 0.34, 3, 0.012, color));
  }
  // The name on the roof's side, over the motorbikes, then tanks and an aerial on top.
  out.lit.push(rect(south, [-1.75, 1.75], [6.86, 7.7], 0.02, palette.trafficBlue),
    ...write(out, south, 'BÃI ĐỖ XE', [0, 7.02], 0.44, 3.1, 0.026, palette.trafficWhite));
  const [, [, top]] = rangesOf(solid);
  faces.push(...roofTank([-12.6, top, -15.9], true), ...roofTank([-12.6, top, -14.4], true));
  faces.push(...boxFaces([-10.6, -10.56], [top, 8.97], [-15.2, -15.16], palette.metal),
    ...[0.12, 0.3, 0.48].flatMap((down, i) => ribbon([-10.58, 8.95 - down, -15.18 - 0.42 + i * 0.07],
      [-10.58, 8.95 - down, -15.18 + 0.42 - i * 0.07], 0.022, palette.metal)));
  return faces;
}

/** The painted foot of a ramp's inner wall on each deck, the deck's name on it, and chevrons up or down the ramp beside it. */
export function rampWall(solid, out) {
  const west = solid.centerM[0] < 0, inner = wallFrame(solid, 0, west ? 1 : -1), { half } = inner;
  // Its side to the lane stands just before the decks' edges.
  const lane = wallFrame(solid, 0, west ? -1 : 1);
  const faces = [...solidFaces(solid, palette.yardConcrete).filter((_, i) => i !== (west ? 4 : 3)),
    rect(lane, [-half, half], rangesOf(solid)[1], 0.004, palette.yardConcrete)];
  for (const { y, name, color } of west ? DECKS : DECKS.slice(1)) {
    // On the roof it is a parapet, no higher.
    const top = y === L2 ? 0.75 : 1;
    faces.push(rect(inner, [-half, half], [y, y + top], 0.008, color), rect(inner, [-half, half], [y + top, y + top + 0.07], 0.01, palette.roadYellow));
    if (y < L2) {
      for (const z of [-4.4, 4.4]) faces.push(...write(out, inner, name, [inner.sOf(z), y + 1.24], 0.72, 2, 0.012, color));
    }
  }
  const slopeY = (base, z) => base + (footZ - z) / 8;
  for (const base of [L0, L1]) {
    for (let z = -9.6; z <= 10; z += 2.4) {
      // Up the west ramp to the north, down the east one to the south.
      const ahead = west ? -1 : 1;
      const at = (dz, up) => lane.at(lane.sOf(z + ahead * dz), slopeY(base, z + ahead * dz) + up, 0.012);
      const quads = [[[0, 0.75], [0.3, 0.75], [0.62, 1], [0.32, 1]], [[0.32, 1], [0.62, 1], [0.3, 1.25], [0, 1.25]]];
      faces.push(...quads.map((quad) => ({ color: west ? palette.trafficBlue : palette.signOrange,
        points: quad.map(([dz, up]) => at(dz, up)) })).map((face) => facingOut(face, west ? -1 : 1)));
    }
  }
  return faces;
}

/** The face wound so that it looks along x to the side `sign`. */
function facingOut(face, sign) {
  const [a, b, c] = face.points;
  const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
  return nx * sign > 0 ? face : { ...face, points: [...face.points].reverse() };
}

/** A band in the deck's colour along the inner side of a flat parapet of the upper decks. */
export function parapetBand(solid) {
  const [cx, cy, cz] = solid.centerM, [hx, hy, hz] = solid.halfExtentsM, y = cy - hy;
  if (solid.pitchRad || y < L1 - 0.1) return [];
  const alongX = hx > hz, axis = alongX ? 2 : 0;
  const frame = wallFrame(solid, axis, alongX ? -Math.sign(cz) : -Math.sign(cx));
  if (frame.half < 0.6) return [];
  return [rect(frame, [-frame.half, frame.half], [y + 0.3, y + 0.62], 0.008, deckAt(y).color)];
}
