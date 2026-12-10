// SPDX-License-Identifier: CC-BY-NC-4.0
import {
  boxGeometry, cylinderXGeometry, facesGeometry, mergeGeometry, transformGeometry,
} from '../asset-geometry.mjs';
import { palette } from './palette.mjs';

// Original low-poly map props (issue #52). Each template is one vertex-coloured mesh with its
// origin at the ground centre, facing -Z, sized to `PROP_SPECS` in src/world/props.ts; the
// runtime instances it per placement.

const part = (center, size, color, yaw = 0) =>
  transformGeometry(boxGeometry(size, color), center, [0, yaw, 0]);

/**
 * Faceted lump from stacked elliptical rings ({ y, rx, rz }), each point jittered inward by a
 * fixed pattern; the 0/90/180/270 degree points keep full radius so the bounds stay exact.
 */
function lump(rings, color, segments = 8) {
  const jitter = [1, 0.84, 1, 0.9, 1, 0.8, 1, 0.88];
  const ring = ({ y, rx, rz }, offset) => Array.from({ length: segments }, (_, i) => {
    const angle = Math.PI * 2 * i / segments;
    const scale = i % 2 === 0 ? 1 : jitter[(i + offset) % jitter.length];
    return [Math.cos(angle) * rx * scale, y, Math.sin(angle) * rz * scale];
  });
  const points = rings.map(ring);
  const faces = [];
  for (let r = 0; r + 1 < points.length; r++) {
    const [low, high] = [points[r], points[r + 1]];
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      faces.push({ color, points: [low[i], high[i], high[j]] });
      faces.push({ color, points: [low[i], high[j], low[j]] });
    }
  }
  faces.push({ color, points: [...points.at(-1)] });
  faces.push({ color, points: [...points[0]].reverse() });
  return facesGeometry(faces);
}

/** Step-through scooter, 0.7 x 1.1 x 1.9 m: wheels, leg shield, seat, handlebar and mirrors. */
function motorbike() {
  const wheel = (z) => transformGeometry(cylinderXGeometry(0.27, 0.1, palette.tire, 12), [0, 0.27, z]);
  const [body, trim, metal] = [palette.scooter, palette.trim, palette.metal];
  return mergeGeometry([
    wheel(-0.65), wheel(0.65),
    part([0, 0.25, 0], [0.3, 0.12, 0.7], trim),               // floorboard
    part([0, 0.5, 0.45], [0.32, 0.3, 0.8], body),             // rear body over the engine
    part([0, 0.7, 0.4], [0.3, 0.1, 0.7], trim),               // seat
    part([0, 0.55, -0.45], [0.36, 0.55, 0.12], body),         // leg shield
    part([0, 0.55, -0.8], [0.12, 0.06, 0.3], body),           // front mudguard, front tip at -0.95
    part([0, 0.85, -0.55], [0.08, 0.4, 0.08], metal),         // steering column
    part([0, 1, -0.55], [0.7, 0.05, 0.06], trim),             // handlebar, full width
    part([0, 0.92, -0.62], [0.18, 0.12, 0.06], palette.light), // headlamp
    part([-0.27, 1.05, -0.55], [0.06, 0.1, 0.02], metal),     // mirrors, the tallest point
    part([0.27, 1.05, -0.55], [0.06, 0.1, 0.02], metal),
    part([0, 0.55, 0.9], [0.2, 0.1, 0.1], palette.target),    // tail lamp, rear tip at 0.95
  ]);
}

/** Verge boulder, 0.7 x 0.5 x 0.6 m. */
function rock() {
  return lump([{ y: 0, rx: 0.3, rz: 0.25 }, { y: 0.28, rx: 0.35, rz: 0.3 },
    { y: 0.5, rx: 0.18, rz: 0.15 }], palette.rock);
}

/** Loose stone, 0.16 x 0.1 x 0.14 m. */
function stone() {
  return lump([{ y: 0, rx: 0.06, rz: 0.05 }, { y: 0.05, rx: 0.08, rz: 0.07 },
    { y: 0.1, rx: 0.04, rz: 0.035 }], palette.concrete, 6);
}

/** Fallen branch, 1.2 x 0.1 x 0.16 m: a stick with a knot and two side twigs. */
function branch() {
  return mergeGeometry([
    part([0, 0.04, 0], [1.2, 0.08, 0.06], palette.bark),
    part([-0.3, 0.05, 0], [0.08, 0.1, 0.08], palette.bark),
    part([0.2, 0.05, 0.01], [0.3, 0.04, 0.04], palette.bark, 0.35),
    part([-0.1, 0.05, -0.01], [0.3, 0.04, 0.04], palette.bark, -0.35),
  ]);
}

/** Roadside litter, 0.24 x 0.06 x 0.2 m: a flattened paper bag and a drinks can. */
function litter() {
  return mergeGeometry([
    part([-0.04, 0.015, 0], [0.16, 0.03, 0.2], palette.paper),
    transformGeometry(cylinderXGeometry(0.03, 0.1, palette.can, 8), [0.07, 0.03, 0.03]),
  ]);
}

const designs = {
  MotorbikeTemplate: [motorbike, palette.scooter],
  RockTemplate: [rock, palette.rock],
  StoneTemplate: [stone, palette.concrete],
  BranchTemplate: [branch, palette.bark],
  LitterTemplate: [litter, palette.paper],
};

/**
 * Authors a `PropTemplates` group under `parent` holding one mesh per requested template name
 * (pass `templatesFor(layout.props)`); the runtime hides the group and instances the meshes.
 * @returns {number} the `PropTemplates` node
 */
export function authorPropTemplates({ addNode, addMesh }, parent, templateNames) {
  const group = addNode('PropTemplates', parent);
  for (const name of templateNames) {
    const design = designs[name];
    if (!design) throw new RangeError(`Unknown prop template: ${name}`);
    addMesh(name, group, design[0](), design[1]);
  }
  return group;
}
