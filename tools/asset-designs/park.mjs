// SPDX-License-Identifier: CC-BY-NC-4.0
import { facesGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import {
  parkBend, parkFootpath, parkPond, parkRoad, parkSize, parkTemplePath, parkThicketPath,
} from '../../src/world/maps/park.ts';
import { mergeChecked, solidsMeshName } from './layout-art.mjs';
import { withoutHidden } from './hidden-faces.mjs';
import { addShining } from './lamp-art.mjs';
import { palette } from './palette.mjs';
import {
  bench, binPair, board, exercise, fence, juiceCart, juiceTables, lamp, pavilion, platform, pondEdge, temple,
} from './park-furniture.mjs';
import {
  bamboo, banyan, between, dim, flowerBed, grove, hedge, lotus, mix, parkTree, randomOf, shrub,
} from './park-plants.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';
import { boxFaces, ground } from './wall-art.mjs';

// Original low-poly Vietnamese city park, issues #52 and #117: a worn two-lane road under shade and
// flowering trees, gravel lay-bys, paved paths, a lotus pond, a pavilion with upturned eaves, a juice
// cart under a banyan and an exercise corner, closed in by hedges, bamboo and tall trees. What is drawn
// on a solid stays inside its collider box + DECOR_MAX_M; only crowns, roofs and leaves over head height
// reach out. `park-plants.mjs` draws what grows there and `park-furniture.mjs` what was built.
//
// Few meshes, as each costs a draw call: all that grows, all that was built, and `LampsLit`, unlit parts
// that shine at night.

/**
 * Heights of what lies on the ground, far enough apart not to flicker from across the park, and all under
 * lesson 3's coloured areas, which are drawn at 0.015.
 */
const Y = { grass: 0.003, dirt: 0.0052, side: 0.006, path: 0.0086, road: 0.0086, joint: 0.0101, patch: 0.0114, line: 0.0128,
  petal: 0.0136 };

/** x-ranges of the road edge not taken by a lay-by. */
function openEdges(spots, side) {
  const taken = spots.filter(({ centerM }) => Math.sign(centerM[2]) === side)
    .map(({ centerM, halfLengthM }) => [centerM[0] - halfLengthM, centerM[0] + halfLengthM])
    .sort((a, b) => a[0] - b[0]);
  const ranges = [];
  let x = -parkSize.halfX;
  for (const [x0, x1] of taken) {
    if (x0 > x) ranges.push([x, x0]);
    x = Math.max(x, x1);
  }
  if (x < parkSize.halfX) ranges.push([x, parkSize.halfX]);
  return ranges;
}

/** The road past the fence at one end: on, round the bend and away towards +Z. */
function roadEnd(side) {
  const { x, z, radiusM, endZ } = parkBend;
  const { halfWidthM } = parkRoad;
  /** Across the road, from the outside of the bend to the inside. */
  const across = [[[parkSize.halfX, -halfWidthM], [parkSize.halfX, halfWidthM]]];
  for (let i = 0; i <= 6; i++) {
    const angle = i * Math.PI / 12;
    across.push([radiusM + halfWidthM, radiusM - halfWidthM]
      .map((r) => [x + r * Math.sin(angle), z - r * Math.cos(angle)]));
  }
  across.push([[x + radiusM + halfWidthM, endZ], [x + radiusM - halfWidthM, endZ]]);
  const at = ([px, pz]) => [side * px, Y.road, pz];
  return across.slice(1).map((to, i) => {
    const points = [...across[i], to[1], to[0]].map(at);
    return { color: palette.roadWorn, points: side > 0 ? points : points.reverse() };
  });
}

/** An uneven patch on the ground, `sides` points about (x, z). */
function blot([x, z], [rx, rz], y, color, random, sides = 9) {
  const turn = random() * 6;
  return { color, points: Array.from({ length: sides }, (_, i) => {
    // The second corner sticks out furthest: the first three decide which way the face looks.
    const angle = turn - i * 2 * Math.PI / sides, r = i === 1 ? 1.05 : between(random, 0.74, 1);
    return [x + Math.cos(angle) * rx * r, y, z + Math.sin(angle) * rz * r];
  }) };
}

/** A paved path along `points`, `widthM` wide, with a pale edge and a joint every `stepM`; `y` high. */
function pavedPath(points, widthM, color, y = Y.side, stepM = 0.8) {
  const faces = [], half = widthM / 2;
  // Square to the path at each point, on the line that halves the bend.
  const sides = points.map((point, i) => {
    const before = points[Math.max(0, i - 1)], after = points[Math.min(points.length - 1, i + 1)];
    const unit = ([ax, az], [bx, bz]) => { const l = Math.hypot(bx - ax, bz - az) || 1; return [(bx - ax) / l,
      (bz - az) / l]; };
    const [a, b] = [i ? unit(before, point) : unit(point, after), i < points.length - 1 ? unit(point, after) : unit(before,
      point)];
    const [mx, mz] = [a[0] + b[0], a[1] + b[1]], l = Math.hypot(mx, mz), scale = 1 / Math.max(0.5, (mx * a[0] + mz * a[1]) / l);
    return [-mz / l * scale, mx / l * scale];
  });
  const at = (i, across, y) => [points[i][0] + sides[i][0] * across, y, points[i][1] + sides[i][1] * across];
  for (let i = 1; i < points.length; i++) {
    const strip = (a, b, y, paint) => faces.push({ color: paint, points: [at(i - 1, a, y), at(i - 1, b, y), at(i, b, y),
      at(i, a, y)] });
    strip(-half - 0.1, half + 0.1, y, palette.edgeStone);
    strip(-half, half, y + 0.0015, color);
    const lengthM = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]),
      count = Math.round(lengthM / stepM);
    for (let k = 1; k < count; k++) {
      const t = k / count, mid = (across, d) => { const [p, q] = [at(i - 1, across, 0), at(i, across, 0)],
        s = t + d / lengthM; return [p[0] + (q[0] - p[0]) * s, y + 0.003, p[2] + (q[2] - p[2]) * s]; };
      faces.push({ color: dim(color, 0.78), points: [mid(-half, -0.015), mid(half, -0.015), mid(half, 0.015),
        mid(-half, 0.015)] });
    }
  }
  return faces;
}

/** The water inside the pond's edge, lighter where the sky shows in it, with lily pads. */
function water(random) {
  const { x, z, halfX, halfZ, cutM } = parkPond;
  const corners = [[halfX, halfZ - cutM], [halfX - cutM, halfZ], [cutM - halfX, halfZ], [-halfX, halfZ - cutM],
    [-halfX, cutM - halfZ], [cutM - halfX, -halfZ], [halfX - cutM, -halfZ], [halfX, cutM - halfZ]];
  const faces = [{ color: palette.water, points: corners.map(([dx, dz]) => [x + dx, Y.path, z + dz]) }];
  for (const [dx, dz, rx, rz] of [[-0.6, -1.7, 1.5, 0.4], [0.4, 0.6, 1.1, 0.32], [1.5, 1.3, 0.8, 0.25], [-1.6, -0.4, 0.8, 0.26],
    [0.9, -2.5, 0.9, 0.2]]) {
    faces.push(blot([x + dx, z + dz], [rx, rz], Y.joint, palette.waterLight, random, 8));
  }
  for (let i = 0; i < 26; i++) {
    const angle = i * 2.4, r = Math.sqrt((i + 0.5) / 26), [px, pz] = [x + Math.cos(angle) * r * (halfX - 0.5),
      z + Math.sin(angle) * r * (halfZ - 0.5)];
    if (Math.abs(px - x) + Math.abs(pz - z) > halfX + halfZ - cutM - 0.4) continue;
    // A round pad with a notch.
    const size = between(random, 0.13, 0.26), turn = random() * 6;
    faces.push({ color: dim(palette.lotusLeaf, between(random, 0.8, 1.2)),
      points: [[px, Y.line, pz], ...Array.from({ length: 8 }, (_, k) => [px + Math.cos(turn - k * 0.82) * size, Y.line,
        pz + Math.sin(turn - k * 0.82) * size])] });
  }
  return faces;
}

/** Road, earth shoulders, faded centre dashes, paved paths, the pond's water, lawns and fallen petals. */
function parkSurface(layout) {
  const { halfWidthM } = parkRoad, { halfX } = parkSize, random = randomOf('park-surface');
  const strip = (xs, side, [z0, z1], y, color) => ground(xs, side > 0 ? [z0, z1] : [-z1, -z0], y, color);
  const faces = [ground([-halfX, halfX], [-halfWidthM, halfWidthM], Y.road, palette.roadWorn), ...roadEnd(-1), ...roadEnd(1)];
  // Wheel tracks, repairs, cracks and the faded centre line of a park road.
  for (const z of [-2.02, -0.55, 0.55, 2.02]) faces.push(ground([-halfX, halfX], [z - 0.2, z + 0.2], Y.joint,
    dim(palette.roadWorn, 0.93)));
  for (const [x, z, sx, sz] of [[-19, 0.9, 2.2, 1.2], [-2, -1.4, 1.6, 0.9], [17, 1.3, 2.6, 1], [25, -0.7, 1.4, 1.1],
    [-27, -1.5, 1.8, 0.9], [10, -0.9, 1.2, 1.5]]) {
    faces.push(ground([x - sx / 2, x + sx / 2], [z - sz / 2, z + sz / 2], Y.patch, palette.asphaltPatch));
  }
  for (const [x, z] of [[-15, -0.7], [-8, 1.5], [4, 0.6], [13, -1.9], [21, 1.9], [28, 0.5]]) {
    let from = [x, z];
    for (let i = 0; i < 4; i++) {
      const to = [from[0] + between(random, 0.25, 0.5), from[1] + between(random, -0.3, 0.3)];
      faces.push({ color: palette.asphaltPatch, points: [[from[0], Y.patch, from[1] - 0.012],
        [from[0], Y.patch, from[1] + 0.012], [to[0], Y.patch, to[1] + 0.012], [to[0], Y.patch, to[1] - 0.012]] });
      from = to;
    }
  }
  for (let x = -halfX + 2; x + 1.5 <= halfX; x += 6) faces.push(ground([x, x + 1.5], [-0.06, 0.06], Y.line, palette.edgeStone));
  const { x: pathX, halfWidthM: halfPathM } = parkFootpath, { z: thicketZ, nookX, nookZ } = parkThicketPath;
  for (const side of [-1, 1]) {
    // Worn earth shoulders where there is no lay-by, ragged towards the grass.
    for (const [x0, x1] of openEdges(layout.parkingSpots, side)) {
      const steps = Math.max(1, Math.round((x1 - x0) / 1.6));
      let reach = 0.55;
      for (let i = 0; i < steps; i++) {
        const [a, b] = [x0 + (x1 - x0) * i / steps, x0 + (x1 - x0) * (i + 1) / steps], next = between(random, 0.35, 0.85);
        faces.push({ color: dim(palette.shoulder, between(random, 0.93, 1.05)),
          points: [[a, Y.side, side * halfWidthM], [b, Y.side, side * halfWidthM], [b, Y.side, side * (halfWidthM + next)],
            [a, Y.side, side * (halfWidthM + reach)]] });
        reach = next;
      }
    }
    // The footpath, from the road edge through the hedge gap, then along the thicket to both nooks.
    faces.push(...pavedPath([[pathX, side * halfWidthM], [pathX, side * (thicketZ - halfPathM)]], 2 * halfPathM - 0.2,
      palette.pavingRed, Y.path));
    faces.push(strip([pathX - nookX - 0.5, pathX + nookX + 0.5], side, [thicketZ - halfPathM, thicketZ + halfPathM], Y.path,
      palette.pavingRed));
    for (const end of [-1, 1]) faces.push(strip([pathX + end * nookX - 0.5, pathX + end * nookX + 0.5], side,
      [nookZ - 0.4, thicketZ - halfPathM], Y.path, palette.pavingRed));
  }
  // Broad white bars where the footpath crosses the road.
  for (let z = -2; z <= 2; z += 1) faces.push(ground([pathX - 0.75, pathX + 0.75], [z - 0.25, z + 0.25], Y.line,
    dim(palette.edgeStone, 1.1)));
  // Paths to the pavilion, the pond and the temple, the banyan and the exercise corner.
  const grey = palette.gravel, edge = pathX + halfPathM - 0.1;
  faces.push(...pavedPath([[edge, 8], [12, 8.4], [16.5, 10.2], [21.3, 10.4]], 1.2, palette.pavingRed),
    ...pavedPath([[pathX - halfPathM + 0.1, 16.8], [-1, 17.4], [-8, 16.6], [-13.4, 16.2], [-16, 14.6], [-19.7, 14.5]], 1.1,
      grey),
    // The temple's path stops at the gate in the hedge, and goes on past it.
    ...[[16.7, 19], [19.5, 22]].flatMap(([from, to]) =>
      pavedPath([[parkTemplePath.x, from], [parkTemplePath.x, to]], 2 * parkTemplePath.halfWidthM, grey)),
    ...pavedPath([[pathX - halfPathM + 0.1, -15.8], [-1, -16.8], [-9, -14.6], [-14.5, -9.6], [-16.2, -8.9]], 1.1, grey),
    ...pavedPath([[edge, -16.2], [11, -15.6], [14.4, -14.4]], 1.1, palette.pavingRed));
  // The exercise corner's rubber floor and the ground in front of the cart and under the banyan.
  faces.push(ground([13.1, 22.6], [-14.7, -10.2], Y.joint, palette.edgeStone),
    ground([13.2, 22.5], [-14.6, -10.3], Y.patch + 0.0002, palette.epoxyGreen),
      ground([15.5, 17.7], [-13.3, -11.1], Y.line, palette.epoxyRed));
  faces.push(blot([-19.2, -8.2], [3.4, 1.9], Y.dirt, palette.shoulder, random, 12),
    blot([-20.8, -10.8], [1.7, 1.5], Y.side + 0.0008, palette.earthPath, random, 10));
  // Lawns: uneven patches of longer, paler and drier grass, before the hedges and past them.
  const tones = [mix(palette.grass, palette.grassLight, 0.6), mix(palette.grass, palette.grassDark, 0.3),
    dim(palette.grass, 1.07), mix(palette.grass, palette.shoulder, 0.16)];
  for (let i = 0; i < 46; i++) {
    const side = i % 2 ? 1 : -1, x = -28 + (i * 0.618034 % 1) * 56, z = between(random, 5.4, 18), r = between(random, 1.2, 3.2);
    const rx = Math.min(r, 29 - Math.abs(x)), rz = Math.min(r * between(random, 0.4, 0.75), z - 3.4);
    if (rx > 0.6) faces.push(blot([x, side * z], [rx, rz], Y.grass - 0.0015 + (i % 4) * 0.001, tones[i % 4], random));
  }
  for (let x = -26; x <= 27; x += 7.6) for (const side of [-1,
    1]) if (Math.abs(x - pathX) > 9) faces.push(blot([x + between(random, -2, 2), side * 21.4],
      [between(random, 1.6, 2.8), 1.1], Y.grass, tones[Math.floor(random() * 4)], random));
  // Petals under the trees in flower, and yellow leaves under the others.
  for (const { id, centerM: [x, , z] } of layout.solids.filter(({ art }) => art === 'tree-trunk')) {
    const paint = /-(n2|n6|s3|s6|p14)$/.test(id) ? palette.canopyFlame : /-(n5|s1|s4|p5|p11)$/.test(id) ? palette.flowerPurple : palette.flowerYellow;
    for (let i = 0; i < 6; i++) {
      const angle = random() * 6.28, r = between(random, 0.5, 2), [px, pz] = [x + Math.cos(angle) * r, z + Math.sin(angle) * r],
        s = between(random, 0.04, 0.08);
      if (Math.abs(px) < 29) faces.push({ color: paint, points: [[px - s, Y.petal, pz], [px + s * 0.3, Y.petal, pz + s],
        [px + s, Y.petal, pz - s * 0.4]] });
    }
  }
  return [...faces, ...water(random)];
}

/** Gravel lay-bys, which lie along x: the gravel, darker ruts and whitewashed edge stones on the grass sides. */
function layBys(layout) {
  const stoneY = [0.004, 0.03];
  const random = randomOf('park-lay-bys');
  return layout.parkingSpots.flatMap(({ centerM: [x, , z], halfWidthM, halfLengthM }) => {
    const side = Math.sign(z), xs = [x - halfLengthM, x + halfLengthM], far = z + side * (halfWidthM - 0.12), faces = [];
    faces.push(ground(xs, [z - halfWidthM, z + halfWidthM], Y.road, palette.gravel));
    // Wheel ruts, and patches where the gravel is thin or fresh.
    for (const w of [-1.5, 0.05, 1.45]) faces.push(ground([xs[0] + 0.7, xs[1] - 0.7], [z + w - 0.17, z + w + 0.17], Y.joint,
      dim(palette.gravel, 0.9)));
    for (let i = 0; i < 16; i++) {
      const size = between(random, 0.25, 0.8), at = [xs[0] + 1 + (i * 0.618034 % 1) * (2 * halfLengthM - 2),
        z + between(random, -2, 2)];
      faces.push(blot(at, [size, size * 0.6], Y.patch + (i % 3) * 0.0008,
        [dim(palette.gravel, 0.95), palette.gravelDark, dim(palette.gravel, 1.05)][i % 3], random, 6));
    }
    for (let at = xs[0] + 0.4; at < xs[1] - 0.2; at += 1.32) faces.push(...boxFaces([at - 0.2, at + 0.2], stoneY,
      [far - 0.09, far + 0.09], palette.whitewash));
    for (const end of [xs[0] + 0.12, xs[1] - 0.12]) {
      for (let w = halfWidthM - 0.9; w > 1.2 - halfWidthM; w -= 1.2) {
        faces.push(...boxFaces([end - 0.09, end + 0.09], stoneY, [z + side * w - 0.2, z + side * w + 0.2], palette.whitewash));
      }
    }
    return faces;
  });
}

/** What draws the solids of each art class, by the mesh that holds them. */
const GREENERY = { bamboo, banyan, grove, hedge, lotus, shrub, 'tree-trunk': parkTree,
  plants: (solid) => withoutHidden(solid, flowerBed(solid)) };
const FURNITURE = { bench, bin: binPair, cafe: juiceTables, cart: juiceCart, exercise, fence, lamp, pavilion, platform,
  pond: pondEdge,
  sign: board, temple };

/**
 * Everything drawn on the park's solids and over them, by mesh, with what the tests check: the `words`
 * on the boards, the `plan` on the map board, what is `hung`, how many `stems` of bamboo there are and at what
 * heights the `hems` of its leaves start. The park has no windows.
 */
export function parkArt(layout) {
  const dims = environmentDimensions[layout.id], out = { lit: [], lamps: [], words: [], hung: [], plan: [], hems: [], stems: 0 };
  const greenery = [], furniture = [];
  for (const solid of layout.solids) {
    if (solid.art === 'bamboo') greenery.push(...bamboo(solid, layout.solids.filter(({ art }) => art === 'bamboo'), dims, out));
    else if (GREENERY[solid.art]) greenery.push(...GREENERY[solid.art](solid, out));
    else if (FURNITURE[solid.art]) furniture.push(...withoutHidden(solid, FURNITURE[solid.art](solid, out)));
    else throw new RangeError(`park: no drawing for art class ${solid.art}`);
  }
  // What lies on the ground face down is never seen.
  const seen = (faces) => faces.filter(({ points }) => points.some(([, y]) => y > 0.001));
  return { greenery: seen(greenery), furniture: seen(furniture), lit: out.lit, lamps: out.lamps, words: out.words, openings: [],
    hung: out.hung, plan: out.plan, hems: out.hems, stems: out.stems };
}

/**
 * Authors the park under `root`: Ground (grass), ParkSurface (road, paths, water), ParkingMarkings
 * (gravel lay-bys), WallsAndCurbs (GreenerySolids, FurnitureSolids and LampsLit, then PropTemplates)
 * and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean, mapLamps?: boolean }} [options]
 */
export function authorPark({ root, addNode, addMesh, box }, layout, { pedestrians = true, mapLamps = false } = {}) {
  const dims = environmentDimensions[layout.id];
  // In pieces, as a mesh of this size is too long for one call to join.
  const pieces = (faces) => Array.from({ length: Math.ceil(faces.length / 4000) },
    (_, i) => facesGeometry(faces.slice(i * 4000, (i + 1) * 4000)));
  const add = (name, parent, faces, color) => addMesh(name, parent, mergeChecked(name, pieces(faces)), color);
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.grass);
  add('ParkSurface', root, parkSurface(layout), palette.roadWorn);
  add('LayBys', addNode('ParkingMarkings', root), layBys(layout), palette.gravel);
  const art = parkArt(layout), walls = addNode('WallsAndCurbs', root);
  add(solidsMeshName('greenery'), walls, art.greenery, palette.leafMid);
  add(solidsMeshName('furniture'), walls, art.furniture, palette.benchStone);
  addShining({ addNode, addMesh }, 'LampsLit', walls, art, 'shops', mapLamps);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
