// SPDX-License-Identifier: CC-BY-NC-4.0
import { facesGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import { alleyFronts, alleyPlaster, hiddenFronts } from './alley-fronts.mjs';
import {
  bin, blockRoofs, CABLE_Y, clothes, front, hiddenRow, laneStretches, planeFrame, PLASTER, ROOFS, roofTop, sideName,
  SIDES, wallFrame, wallsOf, write,
} from './house-fronts.mjs';
import { blob, DECOR_MAX_M, hashOf, mergeChecked, regionOutline, sideFaces, solidsMeshName } from './layout-art.mjs';
import { addLamp, addShining } from './lamp-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';
import {
  bunting, cable, flowerPot, herbBox, leafTuft, plasticStool, posters, ribbon, wallCables, washingLine,
} from './street-details.mjs';
import { block, boxFaces, ground, rangesOf, rect, solidFaces } from './wall-art.mjs';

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
        faces.push(...hiddenRow(frame, stretch, variant + axis, out, hiddenFronts));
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
  // What stands on the table shines at night, as if under a lamp.
  const item = (dx, dz, half, h, color, y = 0.45) => out.lit.push(...boxFaces([tx + dx - half, tx + dx + half], [y, y + h],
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
    addLamp(out, boxFaces([x + side * 0.12 - 0.02, x + side * 0.12 + 0.02], [floor + 0.17, floor + 0.23],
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
  addLamp(out, boxFaces([head[0] - 0.2, head[0] + 0.2], [5.68, 5.74], [z - 0.08, z + 0.08], palette.light),
    { kind: 'street', at: [head[0], 5.68, z], dir: [0, 1] });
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
  const out = { over: [], lit: [], lamps: [], words: [], openings: [], leaves: [] };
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
  return { buildings: [...buildings, ...out.over], furniture: [...furniture, ...hung], hung, leaves: out.leaves, lit: out.lit, lamps: out.lamps,
    words: out.words, openings: out.openings };
}

/**
 * Authors the alley under `root`: Ground, LaneSurface, ParkingMarkings, WallsAndCurbs (BuildingSolids,
 * FurnitureSolids and LampsAndShopsLit, then PropTemplates) and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean, mapLamps?: boolean }} [options]
 */
export function authorAlley({ root, addNode, addMesh, box }, layout, { pedestrians = true, mapLamps = false } = {}) {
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
  addShining({ addNode, addMesh }, 'LampsAndShopsLit', walls, art, 'shops', mapLamps);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
