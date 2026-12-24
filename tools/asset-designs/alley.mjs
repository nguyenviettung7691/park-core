// SPDX-License-Identifier: CC-BY-NC-4.0
import { boxGeometry, transformGeometry } from '../asset-geometry.mjs';
import { environmentDimensions } from '../../src/world/environments.ts';
import { alleyDoors } from '../../src/world/maps/alley.ts';
import { templatesFor } from '../../src/world/props.ts';
import {
  DECOR_MAX_M, faceBox, hashOf, massParts, mergeChecked, openStretches, regionOutline, sideFaces,
  solidsMeshName,
} from './layout-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';

// Original low-poly Vietnamese residential alley (ngõ), issue #52. Narrow tube houses in faded
// plaster colours with roller shutters, doorsteps, shop signs, barred windows, cable bundles and,
// on some houses, a first-floor loggia with potted plants. Everything drawn on a house stays
// inside its collider box + DECOR_MAX_M; the loggia is cut into the box above head height.

const PLASTER = [palette.plasterYellow, palette.plasterMint, palette.plasterRose, palette.plasterSky,
  palette.plasterCream, palette.plasterOchre];
const W = DECOR_MAX_M;
/** Upper-floor window centres and the height a house needs for each (below its coping). */
const WINDOW_ROWS = [[4.3, 5.2], [6.3, 7.25]];
const LOGGIA = { y0: 3.5, y1: 5.4, depth: 0.8 };

/** Faces of a solid with their open stretches, widest first, and only those worth decorating. */
function openFaces(solid, solids, dims) {
  return sideFaces(solid)
    .map((face) => ({ face, stretches: openStretches(solid, face, solids, dims) }))
    .filter(({ stretches }) => stretches.length > 0);
}

/** Roller shutter, doorstep and maybe a shop sign, centred at u on a ground floor. */
function shopFront(solid, face, u, width, variant) {
  const parts = [
    faceBox(solid, face, [u, 1.4, 0.012], [width, 2.5, 0.024], palette.shutter),
    faceBox(solid, face, [u, 2.78, W / 2], [width + 0.1, 0.26, W], palette.grime),
    faceBox(solid, face, [u, 0.07, W / 2], [width + 0.3, 0.14, W], palette.tile),
  ];
  for (let y = 0.45; y < 2.6; y += 0.42) {
    parts.push(faceBox(solid, face, [u, y, 0.03], [width, 0.03, 0.012], palette.shutterSlat));
  }
  if (variant % 2 === 0) {
    parts.push(faceBox(solid, face, [u, 3.08, 0.02], [width, 0.3, 0.04],
      variant % 4 === 0 ? palette.signRed : palette.signBlue));
  }
  return parts;
}

/** A wooden door with its step and a barred window beside it. */
function houseFront(solid, face, u, width) {
  const door = u - width / 2 + 0.75, window = u + width / 2 - 0.85;
  const parts = [
    ...plainDoor(solid, face, door),
    faceBox(solid, face, [window, 1.6, 0.01], [1.1, 1.2, 0.02], palette.glass),
  ];
  for (let i = -1; i <= 1; i++) {
    parts.push(faceBox(solid, face, [window + i * 0.3, 1.6, 0.03], [0.03, 1.2, 0.02], palette.metal));
  }
  return parts;
}

/** Where along a face the doors stand that walkers use. */
function doorsOn(solid, face) {
  const across = face.axis, along = 2 - across;
  return Object.values(alleyDoors).map(({ at: [x, z], facing: [dx, dz] }) =>
    ({ at: [x, 0, z], facing: [dx, 0, dz] }))
    .filter(({ at, facing }) => facing[across] === face.sign
      && Math.abs(at[across] - solid.centerM[across] - face.sign * face.depthHalf) < 1e-6
      && Math.abs(at[along] - solid.centerM[along]) < face.halfU)
    .map(({ at }) => at[along] - solid.centerM[along]);
}

/** A wooden door with its step. */
const plainDoor = (solid, face, u) => [
  faceBox(solid, face, [u, 1.15, 0.015], [0.95, 2.1, 0.03], palette.doorWood),
  faceBox(solid, face, [u, 0.07, W / 2], [1.3, 0.14, W], palette.tile),
];

/** A framed window with a sill, centred at (u, y). */
function window(solid, face, u, y) {
  return [
    faceBox(solid, face, [u, y, 0.01], [1.15, 1.3, 0.02], palette.windowFrame),
    faceBox(solid, face, [u, y + 0.03, 0.02], [0.95, 1.1, 0.02], palette.glass),
    faceBox(solid, face, [u, y - 0.68, W / 2], [1.3, 0.06, W], palette.coping),
  ];
}

/** Railing across the loggia opening and potted plants on its floor. */
function loggia(solid, face, u0, u1) {
  const parts = [faceBox(solid, face, [(u0 + u1) / 2, LOGGIA.y0 + 0.95, 0.02], [u1 - u0, 0.05, 0.04],
    palette.metal)];
  for (let u = u0 + 0.15; u < u1 - 0.1; u += 0.3) {
    parts.push(faceBox(solid, face, [u, LOGGIA.y0 + 0.47, 0.015], [0.03, 0.95, 0.03], palette.metal));
  }
  for (let u = u0 + 0.4; u < u1 - 0.3; u += 0.75) {
    parts.push(faceBox(solid, face, [u, LOGGIA.y0 + 0.17, -0.4], [0.3, 0.34, 0.3], palette.pot));
    parts.push(faceBox(solid, face, [u, LOGGIA.y0 + 0.58, -0.4], [0.46, 0.5, 0.42], palette.leaf));
  }
  // A door to the room behind, on the loggia's back wall.
  parts.push(faceBox(solid, face, [(u0 + u1) / 2, LOGGIA.y0 + 0.9, -LOGGIA.depth + 0.015],
    [0.9, 1.8, 0.03], palette.doorWood));
  return parts;
}

/** One house: mass (with a loggia on some), then street-front decoration on every open stretch. */
function house(solid, solids, dims) {
  const hash = hashOf(solid.id);
  const color = PLASTER[hash % PLASTER.length];
  const heightM = solid.halfExtentsM[1] * 2;
  const faces = openFaces(solid, solids, dims);
  // The loggia goes on the widest open face of a tall enough, deep enough house.
  const widest = faces.map(({ face, stretches }) => ({ face, stretch: stretches[0] }))
    .sort((a, b) => (b.stretch[1] - b.stretch[0]) - (a.stretch[1] - a.stretch[0]))[0];
  let recess = null;
  if (widest && hash % 3 === 0 && heightM >= 6.4 && widest.face.depthHalf > 1.2) {
    const [s0, s1] = widest.stretch;
    if (s1 - s0 >= 2.6) {
      const half = Math.min(1.3, (s1 - s0) / 2 - 0.5), mid = (s0 + s1) / 2;
      recess = { face: widest.face, u0: mid - half, u1: mid + half, ...LOGGIA };
    }
  }
  const parts = massParts(solid, color, recess);
  faces.forEach(({ face, stretches }, faceIndex) => stretches.forEach(([u0, u1], index) => {
    const width = u1 - u0, mid = (u0 + u1) / 2, variant = hash + faceIndex * 3 + index;
    parts.push(faceBox(solid, face, [mid, heightM - 0.15, W / 2], [width, 0.3, W], palette.coping));
    parts.push(faceBox(solid, face, [mid, 0.2, 0.012], [width, 0.4, 0.024], palette.grime));
    parts.push(faceBox(solid, face, [mid, 3.3, 0.03], [width, 0.05, 0.03], palette.cable));
    parts.push(faceBox(solid, face, [mid, 3.42, 0.03], [width, 0.035, 0.03], palette.cable));
    const doors = doorsOn(solid, face).filter((u) => u > u0 && u < u1);
    if (doors.length > 0) parts.push(...doors.flatMap((u) => plainDoor(solid, face, u)));
    else if (width >= 2.4) {
      parts.push(...(variant % 5 < 3
        ? shopFront(solid, face, mid, Math.min(width - 0.6, 3), variant)
        : houseFront(solid, face, mid, Math.min(width - 0.4, 3.4))));
    }
    const hasLoggia = recess && recess.face === face && recess.u0 >= u0 && recess.u1 <= u1;
    WINDOW_ROWS.forEach(([y, needsM], row) => {
      if (heightM < needsM || (hasLoggia && row === 0)) return;
      const count = width >= 3.4 ? 2 : width >= 1.6 ? 1 : 0;
      for (let i = 0; i < count; i++) {
        parts.push(...window(solid, face, count === 1 ? mid : mid + (i - 0.5) * width / 2, y));
      }
    });
    if (hasLoggia) parts.push(...loggia(solid, face, recess.u0, recess.u1));
  }));
  return parts;
}

/** A gate wall closing a lane: painted metal gate and a coping on every open face. */
function gate(solid, solids, dims) {
  const heightM = solid.halfExtentsM[1] * 2;
  const parts = massParts(solid, palette.plasterCream);
  for (const { face, stretches } of openFaces(solid, solids, dims)) {
    for (const [u0, u1] of stretches) {
      const width = u1 - u0, mid = (u0 + u1) / 2;
      parts.push(faceBox(solid, face, [mid, heightM - 0.1, W / 2], [width, 0.2, W], palette.coping));
      if (width < 2) continue;
      parts.push(faceBox(solid, face, [mid, 1.15, 0.012], [width - 0.5, 2.1, 0.024], palette.gateMetal));
      for (let u = u0 + 0.45; u < u1 - 0.3; u += 0.35) {
        parts.push(faceBox(solid, face, [u, 1.15, 0.032], [0.03, 2.1, 0.02], palette.trim));
      }
    }
  }
  return parts;
}

/** Concrete lane surface: gutters at the foot of every open house front and a few drain covers. */
function laneSurface(solids, dims) {
  const parts = [];
  const flat = (x, z, sx, sz, color, yaw = 0) =>
    transformGeometry(boxGeometry([sx, 0.004, sz], color), [x, 0.002, z], [0, yaw, 0]);
  for (const solid of solids) {
    for (const { face, stretches } of openFaces(solid, solids, dims)) {
      for (const [u0, u1] of stretches) {
        // A strip on the ground just outside the face (LaneSurface is not collided).
        parts.push(faceBox(solid, face, [(u0 + u1) / 2, 0.002, 0.13], [u1 - u0, 0.004, 0.22],
          palette.gutter));
      }
    }
  }
  for (const [x, z] of [[-12, 12], [-12, 2], [-2, -2], [8, -2], [12, -12]]) {
    parts.push(flat(x, z, 0.62, 0.62, palette.trim));
    for (let i = -1; i <= 1; i++) parts.push(flat(x + i * 0.18, z, 0.04, 0.5, palette.metal));
  }
  return parts;
}

/**
 * Authors the alley under `root`: Ground, LaneSurface, ParkingMarkings, WallsAndCurbs (one merged
 * mesh per art class, then PropTemplates) and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean }} [options]
 */
export function authorAlley({ root, addNode, addMesh, box }, layout, { pedestrians = true } = {}) {
  const dims = environmentDimensions[layout.id];
  box('Ground', root, [0, -0.12, 0], [dims[0], 0.24, dims[2]], palette.laneConcrete);
  addMesh('LaneSurface', root, mergeChecked('LaneSurface', laneSurface(layout.solids, dims)),
    palette.gutter);
  const markings = addNode('ParkingMarkings', root);
  addMesh('SpotLines', markings, mergeChecked('SpotLines',
    layout.parkingSpots.flatMap((spot) => regionOutline(spot, palette.marking))), palette.marking);
  const walls = addNode('WallsAndCurbs', root);
  const draw = { building: house, wall: gate };
  const arts = [...new Set(layout.solids.map(({ art }) => art))].sort();
  for (const art of arts) {
    if (!draw[art]) throw new RangeError(`alley: no drawing for art class ${art}`);
    const parts = layout.solids.filter((solid) => solid.art === art)
      .flatMap((solid) => draw[art](solid, layout.solids, dims));
    addMesh(solidsMeshName(art), walls, mergeChecked(solidsMeshName(art), parts), palette.concrete);
  }
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
