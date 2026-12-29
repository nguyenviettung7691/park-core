// SPDX-License-Identifier: CC-BY-NC-4.0
import { environmentDimensions } from '../../src/world/environments.ts';
import { templatesFor } from '../../src/world/props.ts';
import { facesGeometry } from '../asset-geometry.mjs';
import { basementHung } from './basement-hung.mjs';
import { basementPaint } from './basement-paint.mjs';
import { cabinet, doors, lobby, pillar, rail, wallDetails } from './basement-rooms.mjs';
import { barrier, booth, earth, front, house } from './basement-street.mjs';
import { wheelStopGeometry } from './environments.mjs';
import { addLampList } from './lamp-art.mjs';
import { exactBox, mergeChecked } from './layout-art.mjs';
import { palette } from './palette.mjs';
import { authorPedestrianTemplate } from './pedestrian.mjs';
import { authorPropTemplates } from './props.mjs';
import { solidFaces } from './wall-art.mjs';

// Original low-poly basement car park under an apartment block (issue #117), drawn from its layout.
// Eight meshes in all, so that whatever the learner looks at, with every lamp and all the traffic on,
// stays within the draw calls a frame may take.

export { basementMirrors, basementSigns } from './basement-hung.mjs';
export { basementArrows, bayNames } from './basement-paint.mjs';
export { basementWords } from './basement-rooms.mjs';

/**
 * Authors the basement under `root`: Ground, ParkingMarkings (every bay and the paint of the cross
 * aisle, which lessons hide), RoadMarkings (all other paint), WallsAndCurbs (every standing solid as
 * one mesh, SignsLit, the hidden WheelStopTemplate and PropTemplates), Pillars, Ceiling (with all
 * that hangs under it; the loader keeps it out of the overhead inset) and the hidden
 * PedestrianTemplate.
 * @param {{ root: number, addNode: Function, addMesh: Function, box: Function }} writer
 * @param {import('../../src/world/maps/layout.ts').MapLayout} layout
 * @param {{ pedestrians?: boolean, mapLamps?: boolean }} [options]
 */
export function authorBasement({ root, addNode, addMesh, box }, layout, { pedestrians = true, mapLamps = false } = {}) {
  const [width, , length] = environmentDimensions[layout.id];
  const add = (name, parent, faces, color, parts = []) =>
    addMesh(name, parent, mergeChecked(name, [facesGeometry(faces), ...parts]), color);
  box('Ground', root, [0, -0.12, 0], [width, 0.24, length], palette.laneConcrete);
  const paint = basementPaint(layout);
  add('BayLines', addNode('ParkingMarkings', root), paint.bays, palette.roadWhite);
  add('RoadMarkings', root, paint.road, palette.roadWhite);

  const out = { lit: [] };
  const draw = {
    slab: (solid) => solidFaces(solid, palette.laneConcrete),
    wall: (solid) => solidFaces(solid, palette.basementWall),
    building: (solid) => (solid.id === 'garage-front' ? front(solid) : house(solid, out)),
    booth: (solid) => booth(solid, out), bollard: (solid) => barrier(solid, out),
    glass: (solid) => lobby(solid, out), rail, cabinet,
  };
  const of = (...arts) => layout.solids.filter(({ art }) => arts.includes(art));
  const standing = layout.solids.filter(({ art }) => !['pillar', 'ceiling', 'ramp'].includes(art)).flatMap((solid) => {
    if (!draw[solid.art]) throw new RangeError(`basement: no drawing for art class ${solid.art}`);
    return draw[solid.art](solid);
  });
  const walls = addNode('WallsAndCurbs', root);
  add('StructureSolids', walls, [...standing, ...earth(), ...wallDetails(), ...doors(out)], palette.concrete,
    of('ramp').map((solid) => exactBox(solid, palette.laneConcrete)));
  add('SignsLit', walls, out.lit, palette.light);
  add('PillarSolids', addNode('Pillars', root), of('pillar').flatMap(pillar), palette.edgeStone);

  const ceiling = addNode('Ceiling', root);
  const { hung, lit, lamps } = basementHung();
  const overhead = facesGeometry(hung);
  // From inside a beam or a duct the chase camera looks out through it.
  overhead.singleSided = true;
  addMesh('CeilingSolids', ceiling, overhead, palette.basementCeiling);
  add('CeilingLampsLit', ceiling, lit, palette.light);
  // All of it is under a roof and always shines.
  if (mapLamps) addLampList({ addNode }, root, lamps);

  addMesh('WheelStop', addNode('WheelStopTemplate', walls), wheelStopGeometry(), [0.6, 0.58, 0.55]);
  authorPropTemplates({ addNode, addMesh }, walls, templatesFor(layout.props));
  if (pedestrians) authorPedestrianTemplate({ addNode, addMesh }, root);
}
