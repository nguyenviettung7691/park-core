// SPDX-License-Identifier: CC-BY-NC-4.0
import { SWITCHES } from '../../src/world/lamps.ts';
import { facesGeometry } from '../asset-geometry.mjs';
import { mergeChecked } from './layout-art.mjs';
import { palette } from './palette.mjs';

// The shining parts of the maps and what they go on and off with (issue #200).

/**
 * A lamp: its shining faces go into `out.lit`, and `lamp` (`src/world/lamps.ts`), if it throws light, into
 * `out.lamps`.
 */
export function addLamp(out, faces, lamp = null) {
  out.lit.push(...faces.map((face) => ({ ...face, with: 'lamps' })));
  if (lamp) out.lamps.push({ ...lamp, at: lamp.at.map((value) => Math.round(value * 1000) / 1000) });
}

const switchOf = (face, others) => face.with ?? (others === 'shops' && face.color === palette.windowWarm ? 'windows' : others);

/** The node that lists a map's lamps and, in `shines`, how the corners of the mesh `shining` are switched. */
export function addLampList({ addNode }, parent, lamps, shining) {
  addNode('Lamps', parent, { extras: { lamps, ...shining } });
}

/**
 * The mesh `name` of all that shines. With `switched` its faces lie in the order of `SWITCHES`, and the list of the
 * lamps says how many corners each switch has. `others` is the switch of faces that name none: 'shops' in the open,
 * 'always' under a roof.
 */
export function addShining({ addNode, addMesh }, name, parent, { lit, lamps }, others, switched) {
  if (!switched) {
    addMesh(name, parent, mergeChecked(name, [facesGeometry(lit)]), palette.light);
    return;
  }
  const parts = SWITCHES.map((id) => facesGeometry(lit.filter((face) => switchOf(face, others) === id)));
  addMesh(name, parent, mergeChecked(name, parts), palette.light);
  addLampList({ addNode }, parent, lamps, { shining: name, shines: parts.map(({ positions }) => positions.length / 3) });
}
