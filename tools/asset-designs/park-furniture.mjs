// SPDX-License-Identifier: CC-BY-NC-4.0
import {
  parkFootpath, parkLayout, parkPavilion, parkPond, parkRoad, parkSize,
} from '../../src/world/maps/park.ts';
import { bin, planeFrame, wallFrame, write } from './house-fronts.mjs';
import { DECOR_MAX_M, toWorld } from './layout-art.mjs';
import { addLamp } from './lamp-art.mjs';
import { palette } from './palette.mjs';
import { plasticStool } from './street-details.mjs';
import { block, boxFaces, disc, ground, rangesOf, rect, solidFaces } from './wall-art.mjs';

// What people built in the park (issue #117): the pond's edge and fishing platform, the pavilion, the
// juice cart, exercise frames, lamps, boards, benches, fences and the temple gate past the hedge.
// Everything returns `{ points, color }` faces. Below head height each thing stays inside its solid
// + DECOR_MAX_M. `out` collects what shines at night (`lit`), the `words` and what is `hung`.

const W = DECOR_MAX_M;
const dim = (color, by = 0.8) => color.map((c) => Math.min(1, c * by));

/** A bar between two points, square in section; its ends are left open. */
function bar(a, b, thickM, color) {
  const h = thickM / 2, d = b.map((value, axis) => value - a[axis]), length = Math.hypot(...d),
    [ux, uy, uz] = d.map((v) => v / length);
  // One side level, the other square to it and the bar.
  const flat = Math.hypot(ux, uz), side = flat < 1e-6 ? [1, 0, 0] : [-uz / flat, 0, ux / flat];
  const up = [uy * side[2] - uz * side[1], uz * side[0] - ux * side[2], ux * side[1] - uy * side[0]];
  const ring = (p) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => p.map((v,
    k) => v + side[k] * i * h + up[k] * j * h));
  const [from, to] = [ring(a), ring(b)];
  return from.map((point, i) => ({ color, points: [point, to[i], to[(i + 1) % 4], from[(i + 1) % 4]] }));
}

/** A post of a solid's own, x0..x1 by z0..z1. */
const post = (x, z, half, y, color) => boxFaces([x - half, x + half], y, [z - half, z + half], color);

// --- The pond ----------------------------------------------------------------------------------

/** A length of the pond's stone edge, whichever way it is turned: joints down its sides and a paler coping. */
export function pondEdge(solid) {
  const [hx, hy, hz] = solid.halfExtentsM, topM = 2 * hy, at = (x, y, z) => toWorld(solid, [x, y, z]);
  const quad = (color, ...points) => ({ color, points: points.map((point) => at(...point)) });
  const faces = [quad(palette.edgeStone, [-hx, topM, hz], [hx, topM, hz], [hx, topM, -hz], [-hx, topM, -hz])];
  for (const side of [-1, 1]) {
    const z = side * hz, stones = Math.max(1, Math.round(2 * hx / 0.55));
    faces.push(quad(palette.coping, [-hx, topM - 0.1, z], [hx, topM - 0.1, z], [hx, topM, z], [-hx, topM, z]),
      quad(palette.benchLeg, [side * hx, 0, -hz], [side * hx, 0, hz], [side * hx, topM, hz], [side * hx, topM, -hz]));
    for (let i = 0; i < stones; i++) {
      const [a, b] = [-hx + 2 * hx * i / stones, -hx + 2 * hx * (i + 1) / stones];
      faces.push(quad(dim(palette.rock, 0.86 + ((i * 5 + (side > 0 ? 1 : 3)) % 4) * 0.09), [a, 0, z], [b, 0, z],
        [b, topM - 0.1, z], [a, topM - 0.1, z]));
    }
  }
  return faces;
}

/** The fishing platform: a deck of planks on posts in the water, railed on three sides, with tackle left on it. */
export function platform(solid) {
  const [xs, [, topM], zs] = rangesOf(solid), deckY = 0.52, faces = [], planks = 9;
  for (let i = 0; i < planks; i++) {
    const [a, b] = [zs[0] + (zs[1] - zs[0]) * i / planks, zs[0] + (zs[1] - zs[0]) * (i + 1) / planks - 0.025];
    faces.push(...boxFaces([xs[0] + 0.01, xs[1] - 0.01], [deckY - 0.06, deckY], [a + 0.01, b],
      dim(palette.woodRail, 0.88 + (i * 7 % 4) * 0.08)));
  }
  const half = 0.06, middleZ = (zs[0] + zs[1]) / 2, middleX = (xs[0] + xs[1]) / 2;
  const posts = [[xs[0] + half, zs[0] + half], [xs[1] - half, zs[0] + half], [xs[0] + half, zs[1] - half],
    [xs[1] - half, zs[1] - half],
    [xs[0] + half, middleZ], [xs[1] - half, middleZ], [middleX, zs[0] + half]];
  for (const [x, z] of posts) faces.push(...post(x, z, half, [0, topM], palette.woodPost));
  for (const y of [topM - 0.1, 0.84]) {
    faces.push(...boxFaces([xs[0] + 0.12, xs[1] - 0.12], [y - 0.06, y], [zs[0] + 0.03, zs[0] + 0.08], palette.woodRail));
    for (const x of [xs[0] + 0.03, xs[1] - 0.08]) faces.push(...boxFaces([x, x + 0.05], [y - 0.06, y],
      [zs[0] + 0.12, zs[1] - 0.12], palette.woodRail));
  }
  // A rod leaning in the corner, a blue bucket and a stool.
  faces.push(...bar([middleX + 0.7, deckY, zs[0] + 0.75], [middleX + 0.3, topM - 0.02, zs[0] + 0.12], 0.025, palette.bambooDry),
    ...boxFaces([middleX + 0.35, middleX + 0.6], [deckY, deckY + 0.24], [middleZ - 0.12, middleZ + 0.13], palette.stoolBlue,
      palette.water),
    ...plasticStool([middleX - 0.35, deckY, zs[0] + 0.75], 0.3, palette.stoolRed));
  return faces;
}

// --- The pavilion ------------------------------------------------------------------------------

/**
 * One tier of a tiled roof over (x, z): four concave slopes from square eaves `eaveM` out at `eaveY`, turned up by
 * `liftM` at the corners, to a square `topM` out at `ridgeY`. Tiles run down it in stripes; ridges cover the hips.
 */
function tiledRoof([x, z], [eaveM, eaveY], [topM, ridgeY], liftM, columns) {
  const faces = [];
  const turned = (k, a, y, b) => [[x + a, y, z + b], [x + b, y, z - a], [x - a, y, z - b], [x - b, y, z + a]][k];
  // Along the eaves u runs -1..1; t from eaves to ridge.
  const point = (k, u, t) => {
    const corner = Math.abs(u) ** 3 * (1 - t) ** 2, reach = topM + (eaveM - topM) * (1 - t) + corner * 0.16;
    return turned(k, u * reach, eaveY + (ridgeY - eaveY) * t ** 1.45 + corner * liftM, reach);
  };
  const steps = [0, 0.4, 1];
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < columns; i++) {
      const [u0, u1] = [-1 + 2 * i / columns, -1 + 2 * (i + 1) / columns],
        color = i % 2 ? palette.roofTile : palette.roofTileDark;
      for (let r = 0; r < 2; r++) faces.push({ color: dim(color, r ? 0.94 : 1.06),
        points: [point(k, u0, steps[r]), point(k, u1, steps[r]), point(k, u1, steps[r + 1]), point(k, u0, steps[r + 1])] });
      const [a, b] = [point(k, u0, 0), point(k, u1, 0)], down = ([px, py, pz]) => [px, py - 0.1, pz];
      faces.push({ color: i % 2 ? palette.templeYellow : palette.roofTileDark, points: [down(a), down(b), b, a] });
    }
    for (let r = 0; r < 2; r++) faces.push(...bar(point(k, 1, steps[r]).map((v, i) => (i === 1 ? v + 0.03 : v)),
      point(k, 1, steps[r + 1]).map((v, i) => (i === 1 ? v + 0.03 : v)), 0.11, palette.coping));
    // The tip of the hip curls up.
    const tip = point(k, 1, 0), out = [0, 2].map((axis) => Math.sign(tip[axis] - [x, 0, z][axis]));
    faces.push(...bar([tip[0], tip[1] + 0.03, tip[2]], [tip[0] + out[0] * 0.13, tip[1] + 0.24, tip[2] + out[1] * 0.13], 0.07,
      palette.coping));
  }
  return faces;
}

/** A red silk lantern hung by a cord, its body in the unlit mesh. */
function lantern([x, y, z], out) {
  const ring = (r, at) => Array.from({ length: 6 }, (_, i) => [x + Math.cos(i * Math.PI / 3) * r, at,
    z + Math.sin(i * Math.PI / 3) * r]);
  const rings = [ring(0.07, y - 0.36), ring(0.16, y - 0.22), ring(0.07, y - 0.08)], faces = [];
  for (let k = 0; k < 2; k++) rings[k].forEach((point, i) => faces.push({ color: i % 2 ? palette.signRed : palette.awningOrange,
    points: [point, rings[k + 1][i], rings[k + 1][(i + 1) % 6], rings[k][(i + 1) % 6]] }));
  addLamp(out, faces);
  const cord = [...bar([x, y - 0.08, z], [x, y, z], 0.02, palette.lampIron),
    ...bar([x, y - 0.45, z], [x, y - 0.36, z], 0.035, palette.flagYellow)];
  out.hung.push(...faces, ...cord);
  return cord;
}

/** The whole pavilion is drawn with its floor, but for the columns, seats and table, each on its own solid. */
export function pavilion(solid, out) {
  const [xs, [, topM], zs] = rangesOf(solid), [x, , z] = solid.centerM, part = solid.id.replace('park-pavilion-', ''),
    { floorY } = parkPavilion;
  if (part.startsWith('column')) {
    const base = [x, z].map((v) => [v - 0.12, v + 0.12]);
    return [...boxFaces(base[0], [floorY, floorY + 0.22], base[1], palette.benchStone),
      ...post(x, z, 0.1, [floorY + 0.22, topM - 0.16], palette.lacquerRed),
      ...boxFaces(base[0], [topM - 0.16, topM], base[1], palette.lacquerRed)];
  }
  if (part.startsWith('seat')) {
    const alongX = xs[1] - xs[0] > zs[1] - zs[0],
      outward = alongX ? Math.sign(z - parkPavilion.z) : Math.sign(x - parkPavilion.x);
    const frame = wallFrame(solid, alongX ? 2 : 0, outward), { half } = frame, faces = [
      ...block(frame, [-half, half], [floorY + 0.3, floorY + 0.36], [-0.3, 0], palette.woodRail),
      ...block(frame, [-half, half], [topM - 0.06, topM], [-0.06, 0], palette.lacquerRed),
      ...block(frame, [-half, half], [topM - 0.06, topM - 0.02], [-0.3, -0.27], palette.lacquerRed)];
    for (const s of [-half, half]) faces.push({ color: palette.lacquerRed,
      points: [frame.at(s, topM - 0.06, -0.3), frame.at(s, topM - 0.06, 0), frame.at(s, topM, 0), frame.at(s, topM, -0.3)] });
    const bars = Math.round(2 * half / 0.24);
    for (let i = 0; i <= bars; i++) {
      const s = -half + 0.03 + i * (2 * half - 0.06) / bars;
      faces.push(rect(frame, [s - 0.02, s + 0.02], [floorY, topM - 0.06], -0.03, palette.lacquerRed));
    }
    return faces;
  }
  if (part === 'table') {
    const faces = [...boxFaces(xs, [topM - 0.07, topM], zs, palette.benchStone),
      ...post(x, z, 0.13, [floorY, topM - 0.07], palette.benchLeg)];
    // A game of chess left on it.
    faces.push(ground([x - 0.24, x + 0.24], [z - 0.26, z + 0.26], topM + 0.004, palette.plasterOchre));
    for (let i = 0; i < 9; i++) faces.push(...boxFaces([x - 0.2 + (i * 5 % 7) * 0.06, x - 0.16 + (i * 5 % 7) * 0.06],
      [topM + 0.004, topM + 0.03], [z - 0.22 + i * 0.05, z - 0.18 + i * 0.05], i % 2 ? palette.signRed : palette.trim));
    return faces;
  }
  // The floor, its steps cut into the western side, and the roof.
  const west = wallFrame(solid, 0, -1), stepM = 0.8, faces = [];
  faces.push(ground([xs[0] + 0.6, xs[1]], zs, topM, palette.tile), ground([xs[0], xs[0] + 0.6], [z + stepM, zs[1]], topM,
    palette.tile), ground([xs[0], xs[0] + 0.6], [zs[0], z - stepM], topM, palette.tile));
  for (const [axis, sign] of [[0, 1], [2, 1], [2, -1]]) {
    const side = wallFrame(solid, axis, sign);
    faces.push(rect(side, [-side.half, side.half], [0, topM - 0.08], 0, palette.benchStone),
      ...block(side, [-side.half, side.half], [topM - 0.08, topM], [0, 0.03], palette.coping));
  }
  for (const s of [[-west.half, -stepM], [stepM, west.half]]) faces.push(rect(west, s, [0, topM], 0, palette.benchStone));
  for (const [i, back] of [0, 0.2, 0.4].entries()) {
    const y = topM * (i + 1) / 3;
    faces.push(rect(west, [-stepM, stepM], [topM * i / 3, y], -back, palette.benchLeg),
      ground([xs[0] + back, xs[0] + back + 0.2], [z - stepM, z + stepM], y, palette.coping));
  }
  for (const side of [-1, 1]) faces.push({ color: palette.benchStone, points: [[xs[0], 0, z + side * stepM],
    [xs[0] + 0.6, 0, z + side * stepM], [xs[0] + 0.6, topM, z + side * stepM], [xs[0], topM, z + side * stepM]] });
  const joint = dim(palette.tile, 0.75);
  for (let i = 1; i < 6; i++) {
    faces.push(ground([xs[0] + 0.6, xs[1]], [zs[0] + i * 0.633 - 0.01, zs[0] + i * 0.633 + 0.01], topM + 0.004, joint));
    if (i > 1) faces.push(ground([xs[0] + i * 0.633 - 0.01, xs[0] + i * 0.633 + 0.01], zs, topM + 0.004, joint));
  }
  const { columnM } = parkPavilion, beamY = 2.62;
  for (const side of [-1, 1]) {
    faces.push(...boxFaces([x - columnM, x + columnM], [beamY, beamY + 0.18],
      [z + side * columnM - 0.06, z + side * columnM + 0.06], palette.lacquerRed),
      ...boxFaces([x + side * columnM - 0.06, x + side * columnM + 0.06], [beamY, beamY + 0.18], [z - columnM, z + columnM],
        palette.lacquerRed));
  }
  // The ceiling, seen from below, a row of openings, and the smaller roof over them.
  faces.push(ground([x - 2.42, x + 2.42], [z - 2.42, z + 2.42], beamY + 0.19, palette.doorWood),
    ...tiledRoof([x, z], [2.45, 2.86], [1, 3.95], 0.42, 14),
    ...boxFaces([x - 0.92, x + 0.92], [3.85, 4.4], [z - 0.92, z + 0.92], palette.templeYellow));
  for (const [axis, sign] of [[0, 1], [0, -1], [2, 1], [2, -1]]) {
    const wall = planeFrame(axis, sign, (axis ? z : x) + sign * 0.93), middle = wall.sOf(axis ? x : z);
    for (const s of [-0.55, 0, 0.55]) faces.push(rect(wall, [middle + s - 0.17, middle + s + 0.17], [4.02, 4.26], 0,
      palette.lacquerRed));
  }
  faces.push(ground([x - 1.3, x + 1.3], [z - 1.3, z + 1.3], 4.38, palette.doorWood),
    ...tiledRoof([x, z], [1.4, 4.4], [0.1, 5.5], 0.3, 8),
    ...post(x, z, 0.13, [5.45, 5.62], palette.coping), ...post(x, z, 0.08, [5.62, 5.92], palette.templeYellow));
  for (const [dx, dz] of [[-2.1, -0.9], [-2.1, 0.9], [-1, -2.1], [1, -2.1]]) faces.push(...lantern([x + dx, 2.81, z + dz],
    out));
  return faces;
}

// --- The cart under the banyan -----------------------------------------------------------------

/** A parasol of coloured panels, `y` over the ground at its rim. */
function parasol([x, z], y, reachM, colors, footY) {
  const rim = Array.from({ length: 8 }, (_, i) => [x + Math.cos(i * Math.PI / 4) * reachM, y,
    z + Math.sin(i * Math.PI / 4) * reachM]);
  return [...rim.flatMap((point, i) => {
    const next = rim[(i + 1) % 8], color = colors[i % colors.length], down = ([a, b, c]) => [a, b - 0.14, c];
    return [{ color, points: [point, [x, y + 0.55, z], next] }, { color: dim(color, 0.9),
      points: [down(point), point, next, down(next)] }];
  }), ...post(x, z, 0.022, [footY, y + 0.55], palette.metal)];
}

/** A sugar-cane juice cart: the press with its big wheel, canes, glasses, an ice box and a parasol. */
export function juiceCart(solid, out) {
  const front = wallFrame(solid, 2, 1), back = wallFrame(solid, 2, -1), { half, topM } = front,
    depth = 2 * solid.halfExtentsM[2], faces = [];
  const counter = 0.92;
  faces.push(...block(front, [-half + 0.04, half - 0.04], [0.32, counter - 0.04], [-depth + 0.05, -0.03], palette.signGreen),
    ...block(front, [-half, half], [counter - 0.04, counter], [-depth, 0], palette.metal),
    rect(back, [-half + 0.04, half - 0.04], [0.32, counter - 0.04], -0.05, palette.signGreen),
    ...write(out, front, 'NƯỚC MÍA', [0.02, 0.5], 0.25, 1.6, -0.022, palette.flagYellow),
    ...write(out, back, 'TRÀ ĐÁ', [0, 0.5], 0.23, 1.3, -0.042, palette.trafficWhite));
  // The posts of the frame reach the corners; a board joins them along the front.
  for (const s of [-half + 0.025, half - 0.025]) for (const w of [-0.05, -depth]) faces.push(...block(front,
    [s - 0.025, s + 0.025], [counter, topM], [w, w + 0.05], palette.metal));
  faces.push(...block(front, [-half + 0.05, half - 0.05], [topM - 0.3, topM - 0.005], [-0.04, -0.01], palette.awningWhite),
    rect(back, [-half + 0.05, half - 0.05], [topM - 0.3, topM - 0.005], -depth + 0.04, palette.awningWhite),
    ...write(out, front, 'MÁT LẠNH', [0, topM - 0.23], 0.16, 1.5, -0.002, palette.signRed));
  // The press: a box with rollers and its wheel.
  const p = -0.42;
  faces.push(...block(front, [p - 0.26, p + 0.26], [counter, counter + 0.46], [-depth + 0.2, -0.24], palette.shutter));
  const wheel = { at: (u, y, w) => front.at(p + u, y, w) };
  faces.push(disc(wheel, counter + 0.32, 0.27, -0.2, palette.metal, 12),
    disc(wheel, counter + 0.32, 0.2, -0.192, palette.shutterSlat, 12), disc(wheel, counter + 0.32, 0.06, -0.184,
      palette.signRed, 6));
  // Canes standing in a crate at one end, glasses of juice, limes and an ice box.
  for (let i = 0; i < 9; i++) {
    const s = 0.58 + (i % 3) * 0.1, w = -0.26 - Math.floor(i / 3) * 0.13;
    faces.push(...bar(front.at(s, counter, w), front.at(s + ((i % 4) - 1.5) * 0.04, topM - 0.34, w - 0.02), 0.045,
      i % 3 ? palette.bambooStem : palette.lacquerRed));
  }
  for (let i = 0; i < 4; i++) faces.push(...block(front, [-0.02 + i * 0.12, 0.05 + i * 0.12], [counter, counter + 0.14],
    [-0.16, -0.09], i % 2 ? palette.flowerYellow : palette.bambooLeaf));
  faces.push(...block(front, [-half + 0.06, -half + 0.32], [counter, counter + 0.28], [-0.7, -0.3], palette.stoolBlue));
  for (const s of [-half + 0.32, half - 0.32]) for (const side of [front, back]) {
    const hub = { at: (u, y, w) => side.at(s + u, y, w) };
    faces.push(disc(hub, 0.24, 0.24, -0.02, palette.tire, 12), disc(hub, 0.24, 0.17, -0.012, palette.metal, 10),
      disc(hub, 0.24, 0.05, -0.004, palette.signRed, 6));
  }
  const [x, , z] = solid.centerM;
  addLamp(out, boxFaces([x - 0.3, x + 0.3], [topM - 0.08, topM - 0.03], [z - 0.03, z + 0.03], palette.light),
    { kind: 'stall', at: [x, topM - 0.08, z], dir: [1, 0] });
  return [...faces, ...parasol([x, z - 0.1], 2.36, 1.35, [palette.signRed, palette.awningWhite], counter)];
}

/** Two low tables with plastic stools, for the cart's customers. */
export function juiceTables(solid) {
  const [xs, [, topM], zs] = rangesOf(solid), faces = [], z = (zs[0] + zs[1]) / 2;
  for (const [i, x] of [xs[0] + 0.62, xs[1] - 0.62].entries()) {
    faces.push(...boxFaces([x - 0.24, x + 0.24], [0.46, 0.5], [z - 0.24, z + 0.24], i ? palette.trafficBlue : palette.signRed),
      ...post(x, z, 0.035, [0, 0.46], palette.trim));
    for (const [k, [dx, dz]] of [[-0.44, 0], [0.42, 0.06], [0.02, 0.52], [0.04, -0.52]].entries()) if (k < 3 + i) {
      faces.push(...plasticStool([x + dx, 0, z + dz], 0.3, (i + k) % 2 ? palette.stoolRed : palette.stoolBlue));
    }
    for (const [dx, dz, color] of [[-0.1, 0.05, palette.bambooLeaf], [0.1, -0.08,
      palette.flowerYellow]]) faces.push(...boxFaces([x + dx - 0.03, x + dx + 0.03], [0.5, 0.63],
        [z + dz - 0.03, z + dz + 0.03], color));
  }
  // Bamboo poles with a string of paper flags mark the corners.
  for (const x of [xs[0] + 0.02, xs[1] - 0.02]) for (const pz of [zs[0] + 0.02, zs[1] - 0.02]) faces.push(...post(x, pz, 0.02,
    [0, topM], palette.bambooDry));
  for (const pz of [zs[0] + 0.02, zs[1] - 0.02]) faces.push(...boxFaces([xs[0], xs[1]], [topM - 0.05, topM - 0.02],
    [pz - 0.012, pz + 0.012], palette.bambooDry));
  return faces;
}

// --- The exercise corner -----------------------------------------------------------------------

/** Steel exercise frames in the blue and yellow of every city park. */
export function exercise(solid) {
  const [xs, [, topM], zs] = rangesOf(solid), [x, , z] = solid.centerM, kind = solid.id.split('-').at(-1),
    { gymBlue: blue, gymYellow: yellow } = palette;
  const r = 0.04, faces = [];
  const corners = [[xs[0] + r, zs[0] + r], [xs[1] - r, zs[0] + r], [xs[0] + r, zs[1] - r], [xs[1] - r, zs[1] - r]];
  if (kind === 'walker') {
    // Two swinging treads between a pair of A-frames.
    for (const [px, pz] of corners) faces.push(...post(px, pz, r, [0, topM], blue));
    for (const pz of [zs[0] + r, zs[1] - r]) faces.push(...bar([xs[0], topM - r, pz], [xs[1], topM - r, pz], 2 * r, blue));
    for (const px of [xs[0] + r, xs[1] - r]) faces.push(...bar([px, topM - r, zs[0]], [px, topM - r, zs[1]], 2 * r, blue));
    for (const [side, swing] of [[-1, 0.26], [1, -0.26]]) {
      const pz = z + side * 0.16;
      faces.push(...bar([x, topM - 0.12, pz], [x + swing, 0.26, pz], 0.05, yellow),
        ...boxFaces([x + swing - 0.17, x + swing + 0.17], [0.2, 0.26], [pz - 0.07, pz + 0.07], palette.trim),
        ...bar([x, topM - 0.12, pz], [x - swing * 0.35, topM - 0.02, pz], 0.045, yellow));
    }
    faces.push(...bar([x, topM - 0.12, zs[0] + r], [x, topM - 0.12, zs[1] - r], 0.05, blue));
  } else if (kind === 'twister') {
    // Three turning discs round a post, with a rail to hold.
    faces.push(...post(x, z, 0.06, [0, topM - 0.04], blue));
    for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0]]) faces.push(...bar([corners[a][0], topM - r, corners[a][1]],
      [corners[b][0], topM - r, corners[b][1]], 2 * r, yellow));
    for (const [px, pz] of corners) faces.push(...bar([x, topM - 0.3, z], [px, topM - r, pz], 0.05, blue),
      ...post(px, pz, r, [topM - 2 * r, topM], yellow));
    for (const a of [0.5, 2.6, 4.7]) {
      const at = [x + Math.cos(a) * 0.36, z + Math.sin(a) * 0.36], ring = (y) => Array.from({ length: 10 },
        (_, i) => [at[0] + Math.cos(i * Math.PI / 5) * 0.2, y, at[1] - Math.sin(i * Math.PI / 5) * 0.2]);
      const [low, high] = [ring(0.12), ring(0.18)];
      faces.push({ color: yellow, points: high }, ...low.map((point, i) => ({ color: dim(yellow, 0.75),
        points: [point, low[(i + 1) % 10], high[(i + 1) % 10], high[i]] })), ...post(...at, 0.04, [0, 0.12], palette.metal));
    }
  } else if (kind === 'wheels') {
    // Shoulder wheels, one low and one high, each side of a pair of posts.
    for (const px of [xs[0] + 0.05, xs[1] - 0.05]) faces.push(...boxFaces([px - 0.05, px + 0.05], [0, topM],
      [z - 0.05, z + 0.05], blue), ...boxFaces([px - 0.05, px + 0.05], [topM - 0.06, topM], zs, blue));
    faces.push(...bar([xs[0], topM - 0.03, z], [xs[1], topM - 0.03, z], 0.06, blue),
      ...bar([xs[0], 0.7, z], [xs[1], 0.7, z], 0.06, blue));
    for (const [px, y] of [[x - 0.32, 1.12], [x + 0.32, 1.32]]) {
      const ring = (radius) => Array.from({ length: 12 }, (_, i) => [px + Math.cos(i * Math.PI / 6) * radius,
        y + Math.sin(i * Math.PI / 6) * radius, z + 0.12]);
      const [outer, inner] = [ring(0.29), ring(0.23)];
      outer.forEach((point, i) => faces.push({ color: yellow, points: [point, outer[(i + 1) % 12], inner[(i + 1) % 12],
        inner[i]] }));
      for (const i of [0, 4, 8]) faces.push(...bar([px, y, z + 0.115], inner[i], 0.03, yellow));
      faces.push(...bar([px, y, z], [px, y, z + 0.14], 0.07, palette.signRed), ...bar([px, 0.7, z], [px, y, z], 0.05, blue));
    }
  } else {
    // Parallel bars.
    for (const [px, pz] of corners) faces.push(...post(px, pz, r, [0, topM], blue));
    for (const px of [xs[0] + r, xs[1] - r]) faces.push(...bar([px, topM - r, zs[0]], [px, topM - r, zs[1]], 2 * r, yellow));
    for (const pz of [zs[0] + r, zs[1] - r]) faces.push(...bar([xs[0], 0.22, pz], [xs[1], 0.22, pz], 0.05, blue));
  }
  return faces;
}

// --- Lamps, boards, seats and fences -----------------------------------------------------------

/** A cast-iron park lamp with a white globe, which shines at night in the unlit mesh. */
export function lamp(solid, out) {
  const [xs, [, topM], zs] = rangesOf(solid), [x, , z] = solid.centerM, iron = palette.lampIron;
  const sides = 7, turn = 2 * Math.PI / sides;
  const globe = (r, y) => Array.from({ length: sides }, (_, i) => [x + Math.cos(i * turn) * r, y, z + Math.sin(i * turn) * r]);
  const rings = [globe(0.09, topM + 0.03), globe(0.21, topM + 0.16), globe(0.21, topM + 0.32), globe(0.09, topM + 0.45)];
  addLamp(out, [0, 1, 2].flatMap((k) => rings[k].map((point, i) => ({ color: palette.lampGlobe,
    points: [point, rings[k + 1][i], rings[k + 1][(i + 1) % sides], rings[k][(i + 1) % sides]] }))),
    { kind: 'globe', at: [x, topM + 0.24, z], dir: [1, 0] });
  return [...boxFaces(xs, [0, 0.42], zs, iron), ...post(x, z, 0.09, [0.42, 0.62], iron),
    ...post(x, z, 0.045, [0.62, topM - 0.06], dim(iron, 1.15)),
    ...post(x, z, 0.075, [1.5, 1.58], iron), ...boxFaces(xs, [topM - 0.06, topM], zs, iron),
      ...post(x, z, 0.1, [topM, topM + 0.04], iron), ...post(x, z, 0.11, [topM + 0.44, topM + 0.49], iron)];
}

/** What each board says: lines of [text, height of its letters], board and letter colours, and the way it faces. */
const BOARDS = {
  pond: { lines: [['HỒ SEN', 0.17], ['NƯỚC SÂU', 0.12], ['CẤM TẮM', 0.12]], paint: palette.signBlue, ink: palette.trafficWhite,
    face: [2, -1] },
  exercise: { lines: [['KHU TẬP', 0.17], ['THỂ DỤC', 0.17]], paint: palette.signGreen, ink: palette.flagYellow, face: [2, 1] },
  grass: { lines: [['KHÔNG DẪM', 0.12], ['LÊN CỎ', 0.12]], paint: palette.signGreen, ink: palette.trafficWhite, face: [2, 1] },
  flowers: { lines: [['KHÔNG HÁI HOA', 0.12], ['BẺ CÀNH', 0.12]], paint: palette.signYellow, ink: palette.lacquerRed,
    face: [0, 1] },
  map: { lines: [['SƠ ĐỒ CÔNG VIÊN', 0.11]], paint: palette.lacquerRed, ink: palette.flagYellow, face: [0, -1] },
};

/** The park's name in raised letters on a stone wall. */
function nameWall(solid, out) {
  const front = wallFrame(solid, 2, 1), { half, topM } = front;
  const faces = [...solidFaces(solid, palette.benchStone, palette.edgeStone),
    ...block(front, [-half, half], [topM - 0.09, topM], [0, 0.04], palette.edgeStone),
    ...block(front, [-half, half], [0, 0.16], [0, 0.04], palette.rock), ...write(out, front, 'CÔNG VIÊN HỒ SEN', [0, 0.42],
      0.36, 3.5, 0.014, palette.lacquerRed)];
  // Uneven stones round the lettering, and all over the back.
  const back = wallFrame(solid, 2, -1);
  for (let i = 0; i < 16; i++) {
    const s = -half + 0.3 + (i * 0.618034 % 1) * (2 * half - 0.6), y = 0.1 + (i % 4) * 0.25;
    faces.push(rect(back, [s - 0.12 - (i % 3) * 0.05, s + 0.14 + (i % 2) * 0.06], [y, y + 0.13 + (i % 3) * 0.03],
      0.006 + (i % 4) * 0.003, i % 2 ? palette.gravel : palette.edgeStone));
  }
  for (const [s, y, w, h] of [[-1.72, 0.2, 0.3, 0.17], [-1.3, 0.24, 0.24, 0.12], [1.55, 0.2, 0.34, 0.15],
    [0.8, 0.22, 0.3, 0.12], [-0.2, 0.2, 0.36, 0.13], [1.78, 0.9, 0.18, 0.14], [-1.8, 0.92, 0.17, 0.13]]) {
    faces.push(rect(front, [s - w / 2, s + w / 2], [y, y + h], 0.006, palette.gravel));
  }
  return faces;
}

/**
 * The plan on the map board, between two heights: the park from above with +Z up. +X is then on the left:
 * the other way round it would be a mirror image. What a visitor looks for is recorded in `out.plan`.
 */
function parkPlan(front, [y0, y1], out) {
  const { halfX, halfZ } = parkSize, scale = (y1 - y0) / (2 * halfZ), middleY = (y0 + y1) / 2, faces = [];
  const at = ([x, z], w) => front.at(-x * scale, middleY + z * scale, w);
  const mark = (name, points, w, color) => {
    const face = { color, points: points.map((point) => at(point, w)) };
    faces.push(face);
    if (name) out.plan.push({ name, points: face.points });
  };
  const area = (name, [x, z], [halfWide, halfDeep], w, color) => mark(name,
    [[x + halfWide, z - halfDeep], [x - halfWide, z - halfDeep], [x - halfWide, z + halfDeep], [x + halfWide, z + halfDeep]], w, color);
  const round = (name, [x, z], r, w, color) => mark(name, Array.from({ length: 8 }, (_, i) =>
    [x - Math.cos(i * Math.PI / 4) * r, z + Math.sin(i * Math.PI / 4) * r]), w, color);
  const placeOf = (id) => {
    const { centerM: [x, , z] } = parkLayout.solids.find((solid) => solid.id === id);
    return [x, z];
  };
  area(null, [0, 0], [halfX, halfZ], 0.01, palette.grassLight);
  area(null, [parkFootpath.x, 0], [0.9, halfZ], 0.013, palette.earthPath);
  area(null, [0, 0], [halfX, parkRoad.halfWidthM], 0.016, palette.roadWorn);
  for (const { centerM: [x, , z], halfWidthM, halfLengthM } of parkLayout.parkingSpots) {
    area(z > 0 ? 'lay-by-north' : 'lay-by-south', [x, z], [halfLengthM, halfWidthM], 0.016, palette.gravel);
  }
  round('pond', [parkPond.x, parkPond.z], 3.6, 0.016, palette.can);
  area('pavilion', [parkPavilion.x, parkPavilion.z], [2.4, 2.4], 0.016, palette.roofTile);
  round('banyan', placeOf('park-banyan'), 2.8, 0.016, palette.leafDeep);
  area('exercise', placeOf('park-exercise-twister'), [4, 2], 0.016, palette.gymBlue);
  // You are here.
  round('here', placeOf('park-sign-map'), 1.4, 0.02, palette.signRed);
  return faces;
}

/** A board on two posts, or the park's name on its wall. */
export function board(solid, out) {
  const name = solid.id.split('-').at(-1);
  if (name === 'name') return nameWall(solid, out);
  const { lines, paint, ink, face: [axis, sign] } = BOARDS[name], front = wallFrame(solid, axis, sign),
    back = wallFrame(solid, axis, -sign), { half, topM } = front, depth = 2 * solid.halfExtentsM[axis];
  const heightM = name === 'map' ? 1.15 : lines.reduce((sum, [, cap]) => sum + cap * 1.75, 0.14), foot = topM - heightM;
  const faces = [...block(front, [-half, half], [foot, topM], [-depth, 0], paint),
    rect(back, [-half, half], [foot, topM], 0, dim(paint))];
  for (const s of [-half + 0.1, half - 0.1]) faces.push(...block(front, [s - 0.035, s + 0.035], [0, foot],
    [-depth + 0.01, -0.01], palette.woodPost), rect(back, [-s - 0.035, -s + 0.035], [0, foot], -0.01, palette.woodPost));
  let y = topM - 0.09;
  for (const [text, cap] of lines) {
    y -= cap * 1.42;
    faces.push(...write(out, front, text, [0, y], cap, 2 * half - 0.16, 0.012, ink));
    y -= cap * 0.33;
  }
  if (name === 'map') faces.push(...parkPlan(front, [foot + 0.03, foot + 0.86], out));
  return faces;
}

/** A pair of bins side by side, for food and for the rest, or one on its own. */
export function binPair(solid, out) {
  const [xs, [, topM], zs] = rangesOf(solid), alongX = xs[1] - xs[0] > zs[1] - zs[0],
    cut = (range, i) => [range[0] + (range[1] - range[0]) * i / 2, range[0] + (range[1] - range[0]) * (i + 1) / 2];
  const front = alongX ? wallFrame(solid, 2, 1) : wallFrame(solid, 0, Math.sign(6 - solid.centerM[0]));
  return [0, 1].flatMap((i) => {
    const [x, z] = alongX ? [cut(xs, i), zs] : [xs, cut(zs, i)], half = [x, z].map((range) => (range[1] - range[0]) / 2);
    const one = { ...solid, centerM: [(x[0] + x[1]) / 2, topM / 2, (z[0] + z[1]) / 2],
      halfExtentsM: [half[0], topM / 2, half[1]] };
    const s = front.sOf(alongX ? one.centerM[0] : one.centerM[2]);
    return [...bin(one).map((face) => (i && face.color === palette.binGreen ? { ...face, color: palette.signOrange } : face)),
      ...write(out, front, 'RÁC', [s, 0.52], 0.1, 0.26, -0.022, palette.trafficWhite)];
  });
}

/** A granite park bench: a slab on two feet, its colour from its place. */
export function bench(solid) {
  const [xs, [, topM], zs] = rangesOf(solid), alongX = xs[1] - xs[0] > zs[1] - zs[0],
    faces = boxFaces(xs, [topM - 0.09, topM], zs, palette.benchStone, palette.edgeStone);
  const [a, b] = alongX ? xs : zs;
  for (const at of [a + 0.18, b - 0.38]) faces.push(...(alongX ? boxFaces([at, at + 0.2], [0, topM - 0.09],
    [zs[0] + 0.06, zs[1] - 0.06], palette.benchLeg)
    : boxFaces([xs[0] + 0.06, xs[1] - 0.06], [0, topM - 0.09], [at, at + 0.2], palette.benchLeg)));
  return faces;
}

/** A post-and-rail fence of round-topped posts. */
export function fence(solid) {
  const [xs, [, topM], zs] = rangesOf(solid), posts = Math.round((zs[1] - zs[0]) / 1.95), x = (xs[0] + xs[1]) / 2, faces = [];
  for (let i = 0; i <= posts; i++) {
    const z = zs[0] + 0.07 + i * (zs[1] - zs[0] - 0.14) / posts;
    faces.push(...boxFaces(xs, [0, topM], [z - 0.07, z + 0.07], dim(palette.woodPost, 0.9 + (i * 3 % 4) * 0.06),
      palette.woodRail));
  }
  for (const y of [0.42, 0.86]) faces.push(...boxFaces([x - 0.035, x + 0.035], [y, y + 0.12], [zs[0] + 0.02, zs[1] - 0.02],
    palette.woodRail));
  return faces;
}

// --- Past the hedge ----------------------------------------------------------------------------

/** The temple's gate with its three ways in, and the wall to either side. */
export function temple(solid, out) {
  const [xs, [, topM], zs] = rangesOf(solid), front = wallFrame(solid, 2, -1), [x, , z] = solid.centerM, { half } = front;
  if (!solid.id.endsWith('gate')) {
    const faces = [...solidFaces(solid, palette.templeYellow, palette.roofTile),
      ...block(front, [-half, half], [0, 0.3], [0, 0.03], palette.grime),
        ...block(front, [-half, half], [topM - 0.14, topM], [0, W], palette.roofTileDark)];
    for (let s = -half + 0.65; s < half - 0.3; s += 1.3) faces.push(rect(front, [s - 0.42, s + 0.42], [0.5, 1.15], 0.008,
      dim(palette.templeYellow, 0.84)), disc({ at: (u, y, w) => front.at(s + u, y, w) }, 0.83, 0.2, 0.014, palette.lacquerRed,
        8));
    return faces;
  }
  const pillars = [[-half, -half + 0.5], [-1.35, -0.85], [0.85, 1.35], [half - 0.5, half]], depth = zs[1] - zs[0], faces = [];
  for (const [a, b] of pillars) {
    faces.push(...boxFaces([x - b, x - a], [0, topM], zs, palette.templeYellow),
      ...block(front, [a, b], [0, 0.34], [0, 0.03], palette.grime), ...block(front, [a, b], [topM - 0.12, topM], [0, 0.04],
        palette.lacquerRed),
      rect(front, [a + 0.16, b - 0.16], [0.6, 2.1], 0.008, palette.lacquerRed));
  }
  // Side ways in under their lintels, shut doors in the middle one.
  for (const [a, b] of [[-half + 0.5, -1.35], [1.35, half - 0.5]]) faces.push(...block(front, [a, b], [2.05, topM], [-depth, 0],
    palette.templeYellow), rect(front, [a, b], [0, 2.05], -depth + 0.02, palette.leafShade));
  faces.push(rect(front, [-0.85, 0.85], [0, 2.4], -0.35, palette.lacquerRed),
    rect(front, [-0.02, 0.02], [0, 2.4], -0.34, palette.trim), ...block(front, [-0.85, 0.85], [2.4, topM], [-depth, 0],
      palette.templeYellow));
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) faces.push(disc({ at: (u, y,
    w) => front.at(side * (0.25 + (i % 2) * 0.32) + u, y, w) }, 0.6 + Math.floor(i / 2) * 0.6, 0.045, -0.335,
      palette.flagYellow, 6));
  // The raised middle with the temple's name, and three roofs with upturned eaves.
  faces.push(...boxFaces([x - 1.35, x + 1.35], [topM, 3.95], [zs[0] + 0.1, zs[1] - 0.1], palette.templeYellow));
  const upper = planeFrame(2, -1, zs[0] + 0.1), s = upper.sOf(x);
  faces.push(rect(upper, [s - 1.05, s + 1.05], [3.3, 3.85], 0.012, palette.lacquerRed),
    ...write(out, upper, 'ĐỀN LIÊN HOA', [s, 3.44], 0.22, 1.9, 0.02, palette.flagYellow, true));
  const gable = ([a, b], y, rise, reach) => {
    // Curved along its length: the ends turn up.
    const steps = 8, at = (i) => { const u = -1 + 2 * i / steps; return [(a + b) / 2 + u * (b - a) / 2,
      Math.abs(u) ** 3 * 0.3]; };
    for (let i = 0; i < steps; i++) {
      const [[p, up], [q, uq]] = [at(i), at(i + 1)];
      for (const side of [-1, 1]) faces.push({ color: i % 2 ? palette.roofTile : palette.roofTileDark,
        points: [[p, y + up, z + side * reach], [q, y + uq, z + side * reach], [q, y + rise + uq, z], [p, y + rise + up, z]] },
        { color: palette.templeYellow, points: [[p, y + up - 0.09, z + side * reach], [q, y + uq - 0.09, z + side * reach],
          [q, y + uq, z + side * reach], [p, y + up, z + side * reach]] });
      faces.push(...bar([p, y + rise + up + 0.04, z], [q, y + rise + uq + 0.04, z], 0.12, palette.coping));
    }
  };
  gable([xs[0] - 0.35, x - 1.35], topM, 0.42, 0.72);
  gable([x + 1.35, xs[1] + 0.35], topM, 0.42, 0.72);
  gable([x - 1.85, x + 1.85], 3.95, 0.62, 0.85);
  return faces;
}
