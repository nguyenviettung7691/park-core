// SPDX-License-Identifier: CC-BY-NC-4.0
import { boxGeometry, transformGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import {
  CARPARK_FLOORS_Y, carparkBay, carparkBayRows, carparkBaySlots, carparkBuilding, carparkDownRamps, carparkStartBays,
} from '../../src/world/maps/carpark.ts';
import {
  DECOR_MAX_M, exactBox, faceBox, mergeChecked, parapetParts, pillarParts, rampParts, sideFaces,
  slabParts, solidsMeshName,
} from './layout-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';

// Original low-poly multi-storey car park (issue #53): bare concrete decks and ramps with grip
// grooves, pillars with yellow-and-black hazard bands at their feet, parapets with a pale coping,
// a plastered stair and lift core with a door on every deck, a ticket-barrier housing at the street
// entrance with its striped arm (lowered in lessons, up under the deck in free drive), painted bays,
// floor numbers ("L1", "L2") at the ramp landings and flow arrows in the aisles. Ceiling beams under the covered decks stay well above any car's roof.

const W = DECOR_MAX_M;
const PAINT_Y = 0.005;
const LINE_M = 0.1;
/** Beams hang this far under a deck's underside; their bottom stays >= CUV height + 0.15 m. */
export const BEAM_DEPTH_M = 0.3;
const BEAM_WIDTH_M = 0.3;
const SLAB_M = 0.25;

/** A flat painted box on a deck at height `y`, centred at (x, z), turned by `yaw`. */
const paint = (x, y, z, [sx, sz], color, yaw = 0) =>
  transformGeometry(boxGeometry([sx, 0.006, sz], color), [x, y + PAINT_Y, z], [0, yaw, 0]);

/**
 * Paint in a frame facing `yaw` (yaw 0 faces -Z): u to the right, v ahead, from `anchor` [x, z].
 * Each stroke is [u, v, width (u), length (v)].
 */
function strokes(anchor, y, yaw, list, color) {
  const right = [Math.cos(yaw), -Math.sin(yaw)], ahead = [-Math.sin(yaw), -Math.cos(yaw)];
  return list.map(([u, v, su, sv]) => paint(anchor[0] + u * right[0] + v * ahead[0], y,
    anchor[1] + u * right[1] + v * ahead[1], [su, sv], color, yaw));
}

// Block glyphs 1.0 x 1.6 m, stroke 0.18 m, in the frame above (v up the glyph).
const S = 0.18;
const GLYPHS = {
  L: [[-0.41, 0, S, 1.6], [0, -0.71, 1, S]],
  1: [[0.1, 0, S, 1.6], [-0.12, 0.62, 0.4, S]],
  2: [[0, 0.71, 1, S], [0.41, 0.36, S, 0.7], [0, 0, 1, S], [-0.41, -0.36, S, 0.7], [0, -0.71, 1, S]],
};

/** A floor number such as "L1", read by a driver heading `yaw`, centred at `anchor`. */
function floorNumber(text, anchor, y, yaw, color) {
  const advance = 1.4;
  return [...text].flatMap((char, i) => strokes(anchor, y, yaw,
    GLYPHS[char].map(([u, v, su, sv]) => [u + (i - (text.length - 1) / 2) * advance, v, su, sv]), color));
}

/** A flow arrow 2.6 m long pointing along `yaw`, centred at `anchor`. */
function arrow(anchor, y, yaw, color) {
  const parts = strokes(anchor, y, yaw, [[0, -0.3, 0.22, 2.0]], color);
  const tip = [anchor[0] - Math.sin(yaw) * 1.0, anchor[1] - Math.cos(yaw) * 1.0];
  for (const side of [-1, 1]) {
    const barYaw = yaw + side * 0.65;
    parts.push(...strokes([tip[0] + Math.sin(barYaw) * 0.38, tip[1] + Math.cos(barYaw) * 0.38], y,
      barYaw, [[0, 0, 0.22, 0.8]], color));
  }
  return parts;
}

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

/** Flow arrows on the long flat straights of the route (1 m right of the line), and floor numbers. */
function floorSigns(layout) {
  const parts = [];
  const { route } = layout;
  for (let i = 1; i < route.length; i++) {
    const [from, to] = [route[i - 1], route[i]];
    const [fromY, toY] = [from[2] ?? 0, to[2] ?? 0];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (fromY !== toY || length < 6) continue;
    const yaw = Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));
    const mid = [(from[0] + to[0]) / 2 + Math.cos(yaw) * 1, (from[1] + to[1]) / 2 - Math.sin(yaw) * 1];
    parts.push(...arrow(mid, fromY, yaw, palette.roadYellow));
  }
  // Floor numbers on the ramp landings: read on arrival from below (heading north) in the west and
  // from above (heading south) in the east.
  const downX = (carparkDownRamps.laneX[0] + carparkDownRamps.laneX[1]) / 2;
  const [, l1, l2] = CARPARK_FLOORS_Y;
  parts.push(...floorNumber('L1', [-15.75, -14.6], l1, 0, palette.roadYellow));
  parts.push(...floorNumber('L1', [downX, 14.6], l1, Math.PI, palette.roadYellow));
  parts.push(...floorNumber('L2', [-15.75, -14.6], l2, 0, palette.roadYellow));
  return parts;
}

/** The core, or a plain mass along the street. */
const building = (solid) => (solid.id === 'carpark-core' ? core(solid) : [exactBox(solid, palette.plasterCream)]);

/** Stair and lift core: plastered mass, a stair door and a lift door on every deck, a sign above. */
function core(solid) {
  const parts = [exactBox(solid, palette.plasterCream)];
  const east = sideFaces(solid).find(({ axis, sign }) => axis === 0 && sign === 1);
  // Face heights are absolute for flat solids.
  for (const y of CARPARK_FLOORS_Y) {
    parts.push(faceBox(solid, east, [-0.9, y + 1.05, 0.015], [0.95, 2.1, 0.03], palette.doorWood));
    parts.push(faceBox(solid, east, [0.8, y + 1.05, 0.015], [1.1, 2.1, 0.03], palette.metal));
    parts.push(faceBox(solid, east, [0, y + 2.3, 0.02], [2.6, 0.3, 0.04], palette.signBlue));
    parts.push(faceBox(solid, east, [0, y + 0.1, W / 2], [3.6, 0.2, W], palette.grime));
  }
  return parts;
}

/** A plain concrete wall with a dark skirting at every deck on its east face, and at L0 elsewhere. */
function wall(solid) {
  const parts = [exactBox(solid, palette.yardConcrete)];
  const bottom = solid.centerM[1] - solid.halfExtentsM[1], top = solid.centerM[1] + solid.halfExtentsM[1];
  for (const face of sideFaces(solid).filter(({ halfU }) => halfU > 1)) {
    const decks = face.axis === 0 && face.sign === 1 ? CARPARK_FLOORS_Y : [bottom];
    for (const floorY of decks) {
      if (floorY < bottom - 1e-9 || floorY + 0.3 > top) continue;
      parts.push(faceBox(solid, face, [0, floorY + 0.15, 0.01], [2 * face.halfU, 0.3, 0.02], palette.grime));
    }
  }
  return parts;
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

/** Ceiling beams under each covered deck, over the pillar lines; never over a ramp strip. */
function beams(layout) {
  const parts = [];
  const pillars = layout.solids.filter(({ art }) => art === 'pillar');
  const zs = [...new Set(pillars.map(({ centerM }) => Math.round(centerM[2] * 100) / 100))].sort((a, b) => a - b);
  const xs = [...new Set(pillars.filter(({ id }) => id.includes('back') || id.includes('spine'))
    .map(({ centerM }) => Math.round(centerM[0] * 100) / 100))].sort((a, b) => a - b);
  const west = Math.min(...xs) - 0.2, east = carparkBuilding.halfX - 0.25, south = carparkBuilding.halfZ - 0.25, north = -south;
  for (const deckY of CARPARK_FLOORS_Y.slice(1)) {
    const y = deckY - SLAB_M - BEAM_DEPTH_M / 2;
    for (const z of zs) {
      parts.push(transformGeometry(boxGeometry([east - west, BEAM_DEPTH_M, BEAM_WIDTH_M], palette.yardConcrete),
        [(east + west) / 2, y, z]));
    }
    for (const x of xs) {
      parts.push(transformGeometry(boxGeometry([BEAM_WIDTH_M, BEAM_DEPTH_M, south - north], palette.yardConcrete),
        [x, y, (north + south) / 2]));
    }
  }
  return parts;
}

/**
 * Authors the car park under `root`: Ground (the L0 slab), ParkingMarkings (bay lines, floor
 * numbers and arrows), WallsAndCurbs (one merged mesh per art class, the ceiling beams, then
 * LessonOnly and FreeDriveOnly, which the app shows in that mode alone, and PropTemplates) and the
 * hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean }} [options]
 */
export function authorCarpark({ root, addNode, addMesh, box }, layout, { pedestrians = true } = {}) {
  const dims = environmentDimensions[layout.id];
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.laneConcrete);
  const markings = addNode('ParkingMarkings', root);
  addMesh('BayLines', markings, mergeChecked('BayLines', bayLines()), palette.roadWhite);
  addMesh('FloorSigns', markings, mergeChecked('FloorSigns', floorSigns(layout)), palette.roadYellow);
  const walls = addNode('WallsAndCurbs', root);
  const [l0, l1] = CARPARK_FLOORS_Y;
  const draw = {
    slab: (solid) => slabParts(solid, palette.yardConcrete),
    ramp: (solid) => rampParts(solid, { color: palette.yardConcrete, groove: palette.gutter, edge: palette.roadYellow }),
    pillar: (solid) => pillarParts(solid, { color: palette.edgeStone, bandA: palette.kerbPaint, bandB: palette.trim },
      [l0, l1]),
    parapet: (solid) => parapetParts(solid, { color: palette.yardConcrete, coping: palette.coping }),
    wall,
    building,
    bollard: barrier,
    boom,
  };
  const always = layout.solids.filter(({ only }) => !only);
  const arts = [...new Set(always.map(({ art }) => art))].sort();
  for (const art of arts) {
    if (!draw[art]) throw new RangeError(`carpark: no drawing for art class ${art}`);
    const parts = always.filter((solid) => solid.art === art).flatMap((solid) => draw[art](solid));
    addMesh(solidsMeshName(art), walls, mergeChecked(solidsMeshName(art), parts), palette.concrete);
  }
  addMesh('Beams', walls, mergeChecked('Beams', beams(layout)), palette.yardConcrete);
  const lesson = layout.solids.filter(({ only }) => only === 'lesson').flatMap((solid) => draw[solid.art](solid));
  addMesh('LessonSolids', addNode('LessonOnly', walls), mergeChecked('LessonSolids', lesson), palette.concrete);
  const housing = layout.solids.find(({ id }) => id === 'carpark-barrier');
  addMesh('RaisedArm', addNode('FreeDriveOnly', walls), mergeChecked('RaisedArm', raisedArm(housing)), palette.signRed);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
