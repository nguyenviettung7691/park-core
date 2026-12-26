import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';

// Shared by the `generate-assets*.test.mjs` files: they run side by side, each within 20 s.

export const projectRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const generator = join(projectRoot, 'tools', 'generate-assets.mjs');
export const assetIds = ['sedan', 'cuv', 'roadside', 'garage', 'alley', 'two-way', 'park', 'carpark'];
export const temporaryRoots = [];

/** For `afterEach`: deletes the folders a test pushed to `temporaryRoots`. */
export function removeTemporaryRoots() {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
}

export function generate(root) {
  const result = spawnSync(process.execPath, [generator, root], { encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
}

let sharedRoot;
/** A folder with every model, generated once for the tests of a file that only read it. */
export function generatedRoot() {
  if (sharedRoot === undefined) {
    const root = mkdtempSync(join(tmpdir(), 'park-core-generated-'));
    generate(root);
    sharedRoot = root;
  }
  return sharedRoot;
}

/** For `afterAll`, in a file that calls `generatedRoot`. */
export function removeGeneratedRoot() {
  if (sharedRoot !== undefined) rmSync(sharedRoot, { recursive: true, force: true });
  sharedRoot = undefined;
}

const built = new Map();
/** The model as `buildGlb(assetId)` makes it, built once for the tests of a file: do not write to it. */
export function builtGlb(assetId) {
  if (!built.has(assetId)) built.set(assetId, buildGlb(assetId));
  return built.get(assetId);
}

/** `toEqual` for whole models: that compares megabytes one element at a time. */
export function expectSameBytes(actual, expected) {
  expect(actual.length).toBe(expected.length);
  expect(actual.equals(expected)).toBe(true);
}

export function readGlb(path) {
  const bytes = readFileSync(path);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(bytes.toString('ascii', 0, 4)).toBe('glTF');
  expect(view.getUint32(4, true)).toBe(2);
  expect(view.getUint32(8, true)).toBe(bytes.byteLength);

  const jsonLength = view.getUint32(12, true);
  expect(view.getUint32(16, true)).toBe(0x4e4f534a);
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
  const binaryHeader = 20 + jsonLength;
  const binaryLength = view.getUint32(binaryHeader, true);
  expect(view.getUint32(binaryHeader + 4, true)).toBe(0x004e4942);
  expect(binaryHeader + 8 + binaryLength).toBe(bytes.byteLength);
  return json;
}

export function readGlbBytes(bytes) {
  const buffer = Buffer.from(bytes);
  return JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)));
}

export function assetPath(root, assetId) {
  const kind = assetId === 'sedan' || assetId === 'cuv' ? 'vehicles' : 'environments';
  return join(root, 'public', 'assets', kind, `${assetId}.glb`);
}

export const triangleCount = (json) => json.meshes.reduce((sum, mesh) => sum + mesh.primitives.reduce(
  (part, primitive) => part + json.accessors[primitive.indices].count / 3, 0), 0);

/** Over every car's roof: nothing hangs lower. */
export const CANOPY_BASE_M = 2.2;

export const childNames = (json, name) => {
  const node = json.nodes.find((item) => item.name === name);
  return (node?.children ?? []).map((index) => json.nodes[index].name);
};
/** World-space positions of one mesh node (translations only; the generator never rotates them). */
export const meshPositions = (json, bytes, name) => {
  const index = json.nodes.findIndex((node) => node.name === name);
  const node = json.nodes[index];
  const accessor = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
  const view = json.bufferViews[accessor.bufferView];
  const buffer = Buffer.from(bytes);
  const binaryStart = 20 + buffer.readUInt32LE(12) + 8;
  const offset = node.translation ?? [0, 0, 0];
  return Array.from({ length: accessor.count }, (_, i) => [0, 1, 2].map((axis) =>
    buffer.readFloatLE(binaryStart + view.byteOffset + (i * 3 + axis) * 4) + offset[axis]));
};

/** The triangles of one mesh, as three points each. */
export const meshTriangles = (json, bytes, name) => {
  const at = meshPositions(json, bytes, name);
  const node = json.nodes.find((item) => item.name === name);
  const accessor = json.accessors[json.meshes[node.mesh].primitives[0].indices];
  const buffer = Buffer.from(bytes);
  const start = 20 + buffer.readUInt32LE(12) + 8 + json.bufferViews[accessor.bufferView].byteOffset;
  return Array.from({ length: accessor.count / 3 }, (_, i) =>
    [0, 1, 2].map((corner) => at[buffer.readUInt16LE(start + (i * 3 + corner) * 2)]));
};
/** Names of the meshes drawn whatever the map's props: all but the hidden templates. */
export const drawnMeshes = (json) => {
  const hidden = new Set();
  const hide = (index) => {
    hidden.add(index);
    (json.nodes[index].children ?? []).forEach(hide);
  };
  json.nodes.forEach((node, index) => {
    if (/Template/.test(node.name)) hide(index);
  });
  return json.nodes.filter((node, index) => node.mesh !== undefined && !hidden.has(index)).map(({ name }) => name);
};
/** What hangs lowest over each point of a 0.2 m grid, and how high over the floor; paint does not count. */
export const lowestOver = (triangles, floorAt) => {
  const lowest = new Map();
  const step = 0.2;
  for (const { name, points: [a, b, c] } of triangles) {
    const area = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
    if (Math.abs(area) < 1e-9) continue;
    const range = (axis) => [Math.ceil(Math.min(a[axis], b[axis], c[axis]) / step),
      Math.floor(Math.max(a[axis], b[axis], c[axis]) / step)];
    const [i0, i1] = range(0), [j0, j1] = range(2);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const [x, z] = [i * step, j * step];
        const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area;
        const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const over = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]) - floorAt(x, z);
        const key = `${x.toFixed(1)}, ${z.toFixed(1)}`;
        if (over > 0.06 && over < (lowest.get(key)?.over ?? Infinity)) lowest.set(key, { x, z, over, name });
      }
    }
  }
  return [...lowest.values()];
};

/**
 * The middles of drawn parts joined on to no wall, solid or the ground: `upright` are triangles as `{ points }`,
 * `solids` the boxes that hold what touches them.
 */
export const floatingParts = (upright, solids) => {
  // An air conditioner hangs 4 cm off its wall, on brackets too small to draw.
  const JOIN_M = 0.045, CELL_M = 0.5;
  const boxes = upright.map(({ points }) => [0, 1, 2].map((axis) =>
    [Math.min(...points.map((point) => point[axis])), Math.max(...points.map((point) => point[axis]))]));
  const parent = boxes.map((_, i) => i);
  const root = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const cells = new Map();
  const solidBoxes = solids.map(({ centerM, halfExtentsM }) => centerM.map((middle, axis) =>
    [middle - halfExtentsM[axis], middle + halfExtentsM[axis]]));
  const touch = (a, b) => a.every(([low, high], axis) => low <= b[axis][1] + JOIN_M && high >= b[axis][0] - JOIN_M);
  const held = new Set();
  // What is on a building is held by it, and holds nothing: neighbours must not hold each other up in the air.
  boxes.forEach((box, i) => {
    if (box[1][0] < JOIN_M || solidBoxes.some((solid) => touch(box, solid))) held.add(i);
    const [[i0, i1], [j0, j1], [k0, k1]] = box.map(([low, high]) =>
      [Math.floor((low - JOIN_M) / CELL_M), Math.floor((high + JOIN_M) / CELL_M)]);
    for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) for (let c = k0; c <= k1; c++) {
      const key = `${a},${b},${c}`;
      const cell = cells.get(key) ?? cells.set(key, []).get(key);
      for (const other of cell) {
        if (root(other) !== root(i) && touch(boxes[other], box)) parent[root(other)] = root(i);
      }
      cell.push(i);
    }
  });
  const heldRoots = new Set([...held].map(root));
  const floating = boxes.filter((_, i) => !heldRoots.has(root(i)))
    .map((box) => box.map(([low, high]) => ((low + high) / 2).toFixed(2)).join(', '));
  return [...new Set(floating)];
};
