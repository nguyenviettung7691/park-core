// SPDX-License-Identifier: CC-BY-NC-4.0
import { boxGeometry, facesGeometry, transformGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { topSurfaceY } from '../../src/world/oriented-box.ts';
import { templatesFor } from '../../src/world/props.ts';
import {
  CARPARK_FLOORS_Y, carparkBay, carparkBayRows, carparkBaySlots, carparkCrossings, carparkDownRamps, carparkLayout,
  carparkRamps, carparkStartBays,
} from '../../src/world/maps/carpark.ts';
import { damp, drain, tyreMarks } from './basement-paint.mjs';
import {
  beams, cabinet, carparkSigns, core, DECKS, fittings, inLesson, mirror, parapetBand, pillarMarks, rampWall,
} from './carpark-fittings.mjs';
import { house, streetFront, streetPaint } from './carpark-street.mjs';
import {
  exactBox, faceBox, laneArrow, mergeChecked, parapetParts, pillarParts, rampParts, sideFaces, slabParts,
} from './layout-art.mjs';
import { addShining } from './lamp-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';
import { ground, lettering } from './wall-art.mjs';

// Original low-poly multi-storey car park in a Vietnamese street (issues #53, #117), drawn from its layout:
// this file has the floors' paint and the structure, `carpark-fittings.mjs` what is fixed to it and
// `carpark-street.mjs` the street and the houses round it. Few meshes in all, so that the parked cars, the
// traffic and every lamp fit the draw calls a frame may take.

export { carparkSigns };

const [L0, L1, L2] = CARPARK_FLOORS_Y;
const PAINT_Y = 0.005;
const LINE_M = 0.1;
/** Heights over the floor of what lies on it; the bay lines reach to 0.008. */
const LAYER = { damp: 0.003, tyre: 0.0045, coat: 0.006, joint: 0.0035, sign: 0.012, over: 0.016 };

/** A flat painted box on a deck at height `y`, centred at (x, z), turned by `yaw`. */
const paint = (x, y, z, [sx, sz], color, yaw = 0) =>
  transformGeometry(boxGeometry([sx, 0.006, sz], color), [x, y + PAINT_Y, z], [0, yaw, 0]);

/** Bay side lines on every deck: the shared long sides of each row's 60-degree bays, and of the start bays. */
function bayLines() {
  const parts = [];
  for (const y of CARPARK_FLOORS_Y) {
    for (const row of carparkBayRows) {
      const slots = carparkBaySlots(row, y);
      slots.forEach((slot, i) => {
        const bay = carparkBay(row.id, slot, y);
        const { centerM: [cx, , cz], halfWidthM, halfLengthM, headingRad } = bay;
        const right = [Math.cos(headingRad), -Math.sin(headingRad)];
        const sides = slots[i - 1] === slot - 1 ? [1] : [-1, 1];
        for (const side of sides) {
          parts.push(paint(cx + side * halfWidthM * right[0], y, cz + side * halfWidthM * right[1],
            [LINE_M, 2 * halfLengthM + LINE_M], palette.roadWhite, headingRad));
        }
      });
    }
  }
  carparkStartBays.forEach(({ centerM: [x, y, z], halfWidthM, halfLengthM }, i) => {
    for (const side of i === 0 ? [-1, 1] : [1]) {
      parts.push(paint(x, y, z + side * halfWidthM, [2 * halfLengthM + LINE_M, LINE_M], palette.roadWhite));
    }
  });
  return parts;
}

const [NORTH, SOUTH, EAST, WEST] = [0, Math.PI, -Math.PI / 2, Math.PI / 2];
const upX = -15.7, downX = 20.15;
const [upMiddle, downMiddle] = [carparkRamps, carparkDownRamps].map(({ laneX: [a, b] }) => (a + b) / 2);
/** Lane arrows along the one-way circuit, each naming the ways on at the junction ahead of it. */
export const carparkArrows = [
  // Down aisle A, and on at its end: up the ramp, round the deck or, on the roof, back along aisle B.
  ...CARPARK_FLOORS_Y.map((y) => ({ x: -5.9, y, z: -12.6, yawRad: SOUTH, turn: 'ahead' })),
  { x: -5.9, y: L1, z: -2.6, yawRad: SOUTH, turn: 'ahead' }, { x: -5.9, y: L2, z: -3, yawRad: SOUTH, turn: 'ahead' },
  { x: -5.9, y: L0, z: 11.6, yawRad: SOUTH, turn: 'right' },
  { x: -5.9, y: L1, z: 11.6, yawRad: SOUTH, turn: 'left-right' },
  { x: -5.9, y: L2, z: 11.6, yawRad: SOUTH, turn: 'left' },
  // Up aisle B.
  { x: 9.7, y: L0, z: 12, yawRad: NORTH, turn: 'ahead' }, { x: 9.7, y: L0, z: -0.6, yawRad: NORTH, turn: 'ahead' },
  { x: 9.7, y: L0, z: -11.4, yawRad: NORTH, turn: 'left' },
  ...[L1, L2].flatMap((y) => [{ x: 9.7, y, z: 11.4, yawRad: NORTH, turn: 'ahead' }, { x: 9.7, y, z: 1.4, yawRad: NORTH, turn: 'ahead' }]),
  { x: 9.7, y: L1, z: -11.4, yawRad: NORTH, turn: 'left-right' }, { x: 9.7, y: L2, z: -11.4, yawRad: NORTH, turn: 'right' },
  // The cross aisles.
  { x: 1.6, y: L0, z: -19.7, yawRad: WEST, turn: 'left' }, { x: 1.6, y: L1, z: -19.7, yawRad: WEST, turn: 'left' },
  { x: 1.8, y: L1, z: 19.6, yawRad: EAST, turn: 'left' }, { x: 1.8, y: L2, z: 19.5, yawRad: EAST, turn: 'left' },
  // Up the west ramps and down the east ones.
  ...[L0, L1].flatMap((y) => [{ x: upX, y: y + 1.4, z: 0, yawRad: NORTH, turn: 'ahead' },
    { x: downX, y: y + 1.4, z: 0, yawRad: SOUTH, turn: 'ahead' }]),
  { x: downX, y: L0, z: 14.4, yawRad: SOUTH, turn: 'ahead-right' },
];
/** The arrow lesson 7 has always had in its aisle: a shaft and two bars, 2.6 m long. */
function lessonArrow([x, z], color) {
  const bar = 0.65;
  return [paint(x, L0, z + 0.3, [0.22, 2], color), ...[-1, 1].map((side) => {
    const yaw = side * bar;
    return paint(x + Math.sin(yaw) * 0.38, L0, z - 1 + Math.cos(yaw) * 0.38, [0.22, 0.8], color, yaw);
  })];
}

/** Text on a floor for a driver heading `yaw`, stretched along the lane as road paint is. */
function floorText(text, [x, z], heightAt, yaw, capM, color, stretch = 1.7) {
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const frame = { at: (s, up, w) => {
    const v = up * stretch, [px, pz] = [x + s * cos - v * sin, z - s * sin - v * cos];
    return [px, heightAt(px, pz) + w, pz];
  } };
  return lettering(frame, text, [0, -capM / 2], capM, 9, LAYER.sign, color);
}

/** The row letter and number at the mouth of each bay, those near lesson 7 apart. */
function bayNames(road, free) {
  for (const y of CARPARK_FLOORS_Y) {
    carparkBayRows.forEach((row, r) => carparkBaySlots(row, y).forEach((slot) => {
      const { centerM: [cx, , cz], halfLengthM, headingRad } = carparkBay(row.id, slot, y);
      const back = halfLengthM - 0.45, at = [cx + Math.sin(headingRad) * back, cz + Math.cos(headingRad) * back];
      (inLesson(at[0], at[1], y) || inLesson(cx, cz, y) ? free : road).push(...floorText(`${'ABCD'[r]}${slot + 1}`, at, () => y, headingRad, 0.4, palette.roadWhite, 1));
    }));
  }
}

/** Slanted red bars across a lane that must not be driven into, from `z` on towards `sign`. */
function wrongWay([x0, x1], z, sign, y) {
  const bars = 6, step = (x1 - x0 - 0.4) / bars;
  return Array.from({ length: bars }, (_, i) => {
    const a = x0 + 0.2 + i * step;
    const points = [[a, z], [a + step * 0.5, z], [a + step, z + sign * 0.9], [a + step * 0.5, z + sign * 0.9]]
      .map(([x, pz]) => [x, y + LAYER.sign, pz]);
    return { color: palette.trafficRed, points: sign > 0 ? points.reverse() : points };
  });
}

/** Every floor's paint. `road` always shows; `free` is near lesson 7 and shows in free drive alone. */
function floorPaint(layout) {
  const free = [], road = streetPaint();
  const grounds = layout.solids.filter(({ kind }) => kind === 'ground');
  /** The deck or ramp nearest the height `y` at a point. */
  const surface = (y) => (x, z) => [0, ...grounds.map((solid) => topSurfaceY(solid, x, z)).filter((top) => top !== null)]
    .reduce((best, top) => (Math.abs(top - y) < Math.abs(best - y) ? top : best));
  for (const arrow of carparkArrows) {
    const floor = surface(arrow.y);
    (inLesson(arrow.x, arrow.z, arrow.y) ? free : road).push(...laneArrow(arrow, (x, z) => floor(x, z) + LAYER.sign, palette.roadYellow));
  }
  const raise = (faces, y) => faces.map((face) => ({ ...face, points: face.points.map(([x, h, z]) => [x, h + y, z]) }));
  for (const { y, name, color } of DECKS) {
    const at = (layer) => y + LAYER[layer];
    // The deck's name where a car arrives on it, and the way on at each ramp.
    if (y > L0) road.push(...floorText(name, [upMiddle, -14.4], () => y, NORTH, 1.1, palette.roadYellow));
    if (y < L2) {
      if (y > L0) road.push(...floorText(name, [downMiddle, 14.6], () => y, SOUTH, 1.1, palette.roadYellow));
      road.push(...floorText('LÊN', [upMiddle, 14.8], () => y, NORTH, 1, palette.roadWhite),
        ...wrongWay(carparkDownRamps.laneX, 11.5, 1, y));
    }
    if (y > L0) road.push(...floorText('XUỐNG', [downMiddle, -14.6], () => y, SOUTH, 0.95, palette.roadWhite), ...wrongWay(carparkRamps.laneX, -11.5, -1, y));
    // The walkers' way from the core's doors to the first crossing, along the ends of the bays.
    const flat = (points, layer, paintColor) => ({ color: paintColor, points: points.map(([x, z]) => [x, at(layer), z]) });
    road.push(ground([-9.8, -8.1], [-16.9, -9.6], at('coat'), palette.epoxyRed),
      flat([[-9.45, -9.6], [-8.6, -8.15], [-8.1, -8.15], [-8.1, -9.6]], 'coat', palette.epoxyRed),
      ground([-9.8, -8.1], [-16.95, -16.85], at('sign'), palette.roadYellow), ground([-8.15, -8.05], [-16.85, -9.4], at('sign'), palette.roadYellow));
    // Where the motorbikes stand; those at the south end of the island on L0 are there in free drive alone.
    for (const [x0, x1, z0, z1] of [[-13.68, -10.3, -13.15, -11.1], [-2.1, 1.3, -17.3, -15.1], [2.5, 5.9, 15.1, 17.3]]) {
      if (x0 === -2.1 && y === L2) continue;
      (x0 === 2.5 && y === L0 ? free : road).push(ground([x0, x1], [z0, z1], at('coat'), color),
        ...[[x0, x0 + 0.08], [x1 - 0.08, x1]].map((xs) => ground(xs, [z0, z1], at('sign'), palette.roadWhite)),
        ...[[z0, z0 + 0.08], [z1 - 0.08, z1]].map((zs) => ground([x0 + 0.08, x1 - 0.08], zs, at('sign'), palette.roadWhite)));
    }
    // Casting joints across aisle A and the cross aisles, gullies, and what tyres and rain leave.
    road.push(...[-14.6, -5.1, 3.4, 9.2].map((z) => ground([-8.05, -3.75], [z - 0.015, z + 0.015], at('joint'), palette.floorJoint)),
      ...[-11.5, -2.4, 6.6, 13.2].flatMap((x) => [[-21.7, -17.5], [y === L0 ? 19.5 : 17.5, 21.7]].map((zs) =>
        ground([x - 0.015, x + 0.015], zs, at('joint'), palette.floorJoint))),
      ...raise([...drain([-0.6, -0.2], [-21.5, -21.1], 4), ...drain([-0.6, -0.2], [21.1, 21.5], 4), ...drain([-12.4, -12], [21.1, 21.5], 4)], y),
      ...raise([...tyreMarks(-10, 15.5, 0, [3.4, 4.95]), ...tyreMarks(-10, -15.5, -Math.PI / 2, [3.4, 4.95])], y - 0.0055),
      ...raise([...y === L2 ? [] : tyreMarks(-11.6, 15.6, Math.PI / 2, [3.3, 4.85]), ...y === L0 ? [] : tyreMarks(-11.6, -15.6, Math.PI, [3.3, 4.85])], y - 0.0055),
      ...raise([damp(-1, -21, 0.9, 0.4, palette.concreteDamp), damp(-11.6, 21.1, 1.1, 0.4, palette.concreteDamp)], y - 0.004));
  }
  for (const { y, z, widthM, x: [x0, x1] } of carparkCrossings) {
    const bars = 6, step = (x1 - x0) / bars;
    for (let i = 0; i < bars; i++) {
      road.push(ground([x0 + (i + 0.22) * step, x0 + (i + 0.78) * step], [z - widthM / 2, z + widthM / 2], y + LAYER.over, palette.roadWhite));
    }
  }
  bayNames(road, free);
  return { road, free };
}

/** Ticket-barrier housing: a yellow box with a black band and a ticket slot (its arm is the boom). */
function barrier(solid) {
  const [, hy] = solid.halfExtentsM;
  const bottom = solid.centerM[1] - hy, top = solid.centerM[1] + hy;
  const parts = [exactBox(solid, palette.kerbPaint)];
  for (const face of sideFaces(solid)) {
    parts.push(faceBox(solid, face, [0, top - 0.12, 0.01], [2 * face.halfU, 0.1, 0.02], palette.trim));
  }
  const east = sideFaces(solid).find(({ axis, sign }) => axis === 0 && sign === 1);
  parts.push(faceBox(solid, east, [0, bottom + 0.85, 0.015], [0.24, 0.16, 0.03], palette.glass));
  return parts;
}

const BOOM_M = 0.1;
const BOOM_STRIPE_M = 0.5;
/**
 * The barrier's lowered arm along the solid's x extent: a 0.1 m red-and-white striped boom at the
 * collider's top, resting on a slim post at its free (east) end. The collider below it reaches the
 * deck; nothing is drawn there.
 */
function boom(solid) {
  const [cx, cy, cz] = solid.centerM;
  const [hx, hy, hz] = solid.halfExtentsM;
  const x0 = cx - hx, x1 = cx + hx, top = cy + hy, bottom = cy - hy;
  const y = top - BOOM_M / 2;
  const parts = [];
  const stripes = Math.max(1, Math.round((x1 - x0) / BOOM_STRIPE_M));
  const stripe = (x1 - x0) / stripes;
  for (let i = 0; i < stripes; i += 1) {
    parts.push(transformGeometry(boxGeometry([stripe, BOOM_M, 2 * hz], i % 2 === 0 ? palette.signRed : palette.roadWhite),
      [x0 + stripe * (i + 0.5), y, cz]));
  }
  const postM = 0.06, restY = top - BOOM_M;
  parts.push(transformGeometry(boxGeometry([postM, restY - bottom, postM], palette.trim),
    [x1 - 0.15, (bottom + restY) / 2, cz]));
  return parts;
}

/**
 * The arm in free drive: up on a post on its housing, level under the deck. Its underside stays over
 * the 2.2 m that nothing on a driving line may hang below.
 */
function raisedArm(housing) {
  const { centerM: [cx, cy, cz], halfExtentsM: [hx, hy, hz] } = housing;
  const top = cy + hy, y = 2.35, x0 = cx - 0.05, x1 = cx + hx + 4.6;
  const count = Math.round((x1 - x0) / BOOM_STRIPE_M), stripe = (x1 - x0) / count;
  return [
    transformGeometry(boxGeometry([0.1, y - BOOM_M / 2 - top, 0.1], palette.trim), [cx, (top + y - BOOM_M / 2) / 2, cz + hz / 2]),
    ...Array.from({ length: count }, (_, i) =>
      transformGeometry(boxGeometry([stripe, BOOM_M, BOOM_M], i % 2 === 0 ? palette.signRed : palette.roadWhite),
        [x0 + stripe * (i + 0.5), y, cz + hz / 2])),
  ];
}

/**
 * Authors the car park under `root`: Ground (the L0 slab), ParkingMarkings (all paint on the floors), WallsAndCurbs
 * (every solid as one mesh, Overhead with all that hangs or stands over heads, SignsLit, then LessonOnly and
 * FreeDriveOnly, which the app shows in that mode alone, and PropTemplates) and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean, mapLamps?: boolean }} [options]
 */
export function authorCarpark({ root, addNode, addMesh, box }, layout, { pedestrians = true, mapLamps = false } = {}) {
  const dims = environmentDimensions[layout.id];
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.laneConcrete);
  const add = (name, parent, parts, color) => addMesh(name, parent, mergeChecked(name, parts), color);
  const { structure, overhead, lit, lamps, free, lesson, road } = draw(layout);
  add('FloorPaint', addNode('ParkingMarkings', root), [...bayLines(), facesGeometry(road)], palette.roadWhite);
  const walls = addNode('WallsAndCurbs', root);
  add('StructureSolids', walls, structure, palette.concrete);
  const hung = mergeChecked('Overhead', overhead);
  // From inside a beam or a duct the chase camera looks out through it.
  hung.singleSided = true;
  addMesh('Overhead', walls, hung, palette.yardConcrete);
  addShining({ addNode, addMesh }, 'SignsLit', walls, { lit, lamps }, 'always', mapLamps);
  add('LessonSolids', addNode('LessonOnly', walls), lesson, palette.concrete);
  add('FreeDriveArt', addNode('FreeDriveOnly', walls), free, palette.signRed);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}

/** What each mesh of the car park is made of, and the `words` on its walls. */
function draw(layout) {
  const out = { lit: [], lamps: [], hung: [], standing: [], free: [], over: [], words: [], boards: [], openings: [] };
  const faces = (list) => [facesGeometry(list)];
  const building = (solid) => {
    if (solid.id === 'carpark-core') return faces(core(solid, out));
    return faces(solid.id.startsWith('carpark-front-') ? streetFront(solid, out) : house(solid, out));
  };
  const drawn = {
    slab: (solid) => slabParts(solid, palette.yardConcrete),
    ramp: (solid) => rampParts(solid, { color: palette.yardConcrete, groove: palette.gutter, edge: palette.roadYellow }),
    pillar: (solid) => [...pillarParts(solid, { color: palette.edgeStone, bandA: palette.kerbPaint, bandB: palette.trim }, [L0, L1]),
      facesGeometry(pillarMarks(solid))],
    parapet: (solid) => [...parapetParts(solid, { color: palette.yardConcrete, coping: palette.coping }), facesGeometry(parapetBand(solid))],
    wall: (solid) => (/-ramp-(down-)?wall$/.test(solid.id) ? faces(rampWall(solid, out)) : [exactBox(solid, palette.yardConcrete)]),
    building, bollard: barrier, boom,
    cabinet: (solid) => faces(cabinet(solid)), mirror: (solid) => faces(mirror(solid)),
  };
  const solidParts = (only) => layout.solids.filter((solid) => solid.only === only).flatMap((solid) => {
    if (!drawn[solid.art]) throw new RangeError(`carpark: no drawing for art class ${solid.art}`);
    return drawn[solid.art](solid);
  });
  const structure = solidParts(undefined);
  fittings(layout, out);
  structure.push(facesGeometry(out.standing));
  const paints = floorPaint(layout);
  return {
    structure, road: paints.road, words: out.words, boards: out.boards, lit: out.lit, lamps: out.lamps,
    overhead: [...beams(layout), facesGeometry([...out.hung, ...out.over])],
    lesson: [...solidParts('lesson'), ...lessonArrow([10.7, 1.77], palette.roadYellow)],
    free: [...raisedArm(layout.solids.find(({ id }) => id === 'carpark-barrier')), facesGeometry([...out.free, ...paints.free])],
  };
}

const { words, boards } = draw(carparkLayout);
/** Every word written on the car park's walls, and where; the tests check that each can be read. */
export const carparkWords = words;
/** The boards on the street front's inner side, some with an arrow. */
export const carparkBoards = boards;
