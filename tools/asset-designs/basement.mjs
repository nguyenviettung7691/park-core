// SPDX-License-Identifier: CC-BY-NC-4.0
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import { basementDoors } from '../../src/world/maps/basement.ts';
import { boxGeometry, transformGeometry } from '../asset-geometry.mjs';
import { wheelStopGeometry } from './environments.mjs';
import {
  exactBox, mergeChecked, pillarParts, rampParts, regionOutline, solidsMeshName,
} from './layout-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';

// Original low-poly basement car park (issue #117), drawn from its layout: every solid as its plain
// box in the colour of what it is, with grooved ramps, banded pillars and flat door panels.

const DOOR_M = { width: 1, height: 2.1, depth: 0.04 };

/** Colour of each art class drawn as a bare box. */
const BOX_COLORS = {
  slab: palette.laneConcrete, ceiling: palette.edgeStone, wall: palette.yardConcrete,
  building: palette.plasterCream, booth: palette.signBlue, bollard: palette.kerbPaint,
  rail: palette.roadYellow, glass: palette.glass, cabinet: palette.signRed,
};

/** The node each art class hangs under; the rest go under WallsAndCurbs. */
const PARENTS = { ceiling: 'Ceiling', pillar: 'Pillars' };

function solidParts(solid) {
  if (solid.art === 'ramp') {
    return rampParts(solid, { color: palette.laneConcrete, groove: palette.gutter, edge: palette.roadYellow });
  }
  if (solid.art === 'pillar') {
    return pillarParts(solid, { color: palette.edgeStone, bandA: palette.kerbPaint, bandB: palette.trim }, [0]);
  }
  const color = BOX_COLORS[solid.art];
  if (!color) throw new RangeError(`basement: no drawing for art class ${solid.art}`);
  return [exactBox(solid, color)];
}

/** A flat panel on the wall for every door walkers use. */
const doorParts = () => basementDoors.map(({ x, z, facing }) =>
  transformGeometry(boxGeometry([DOOR_M.width, DOOR_M.height, DOOR_M.depth], palette.gateMetal),
    [x, DOOR_M.height / 2, z + facing * DOOR_M.depth / 2]));

/**
 * Authors the basement under `root`: Ground, ParkingMarkings (every bay), WallsAndCurbs (one merged
 * mesh per art class, the doors, the hidden WheelStopTemplate and PropTemplates), Pillars, Ceiling
 * (which the loader keeps out of the overhead inset) and the hidden PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean }} [options]
 */
export function authorBasement({ root, addNode, addMesh, box }, layout, { pedestrians = true } = {}) {
  const [width, , length] = environmentDimensions[layout.id];
  box('Ground', root, [0, -0.12, 0], [width, 0.24, length], palette.laneConcrete);
  const markings = addNode('ParkingMarkings', root);
  addMesh('BayLines', markings, mergeChecked('BayLines',
    layout.parkingSpots.flatMap((bay) => regionOutline(bay, palette.roadWhite))), palette.roadWhite);
  const parents = {
    WallsAndCurbs: addNode('WallsAndCurbs', root),
    Pillars: addNode('Pillars', root),
    Ceiling: addNode('Ceiling', root),
  };
  for (const art of [...new Set(layout.solids.map((solid) => solid.art))].sort()) {
    const name = solidsMeshName(art);
    const parts = layout.solids.filter((solid) => solid.art === art).flatMap(solidParts);
    addMesh(name, parents[PARENTS[art] ?? 'WallsAndCurbs'], mergeChecked(name, parts), palette.concrete);
  }
  const walls = parents.WallsAndCurbs;
  addMesh('Doors', walls, mergeChecked('Doors', doorParts()), palette.gateMetal);
  addMesh('WheelStop', addNode('WheelStopTemplate', walls), wheelStopGeometry(), [0.6, 0.58, 0.55]);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
