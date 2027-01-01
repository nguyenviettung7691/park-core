import { Box3, BufferAttribute, InstancedMesh, Mesh, type BufferGeometry, type Object3D } from 'three';
import type { Fit } from './picture-fit';

/*
 * Draws of each large part of a map only the stretch that can show in a picture (#229).
 *
 * A map has one mesh for all of its walls, one for all of its signs and so on, each as long as the whole map, so that
 * few draw calls are needed. Most of it is beside or behind the camera. Here its triangles are put in order from one
 * end of the map to the other, once in each direction. A picture then draws one piece out of the middle of one of these
 * orders: still one draw call, with nothing new for the graphics card during a drive.
 */

/** With fewer triangles than this there is too little to save. */
const LEAST_TRIANGLES = 256;
/** A shorter mesh is seldom partly in the picture. */
const LEAST_LENGTH_M = 10;
/** Pieces that an order is looked through in. */
const PIECES = 32;

interface Order {
  /** Where it starts in the index. */
  readonly start: number;
  /** Round each piece of it, in the frame of the mesh. */
  readonly boxes: readonly Box3[];
}

interface LongMesh { readonly mesh: Mesh; readonly orders: readonly Order[]; readonly pieceLength: number; readonly count: number }

function isLong(mesh: Mesh): boolean {
  const { geometry, material } = mesh;
  if (mesh instanceof InstancedMesh || mesh.children.length > 0 || Array.isArray(material) || material.transparent) return false;
  if ((geometry.index?.count ?? 0) < LEAST_TRIANGLES * 3) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  return Math.max(max.x - min.x, max.z - min.z) >= LEAST_LENGTH_M;
}

/** Steps that the length of a mesh is divided into for the sorting. */
const STEPS = 1 << 16;

/** Puts the triangles of a mesh in order along x and, after that, along z. */
function putInOrder(mesh: Mesh<BufferGeometry>): LongMesh {
  const { geometry } = mesh, { min, max } = geometry.boundingBox!;
  const { array: index, count } = geometry.index!, triangles = count / 3;
  const position = geometry.getAttribute('position');
  const x = Float32Array.from({ length: position.count }, (_, i) => position.getX(i));
  const y = Float32Array.from({ length: position.count }, (_, i) => position.getY(i));
  const z = Float32Array.from({ length: position.count }, (_, i) => position.getZ(i));
  const pieceLength = Math.ceil(triangles / PIECES) * 3;
  const both = new (index.constructor as Uint16ArrayConstructor)(count * 2);
  const orders = ([[x, min.x, max.x], [z, min.z, max.z]] as const).map(([along, from, to], n): Order => {
    // The step where its middle is, and behind it its number: numbers alone sort far quicker than with a comparison.
    const perStep = (STEPS - 1) / Math.max(to - from, 1e-6) / 3;
    const keys = new Float64Array(triangles);
    for (let t = 0; t < triangles; t++) {
      const sum = along[index[t * 3]!]! + along[index[t * 3 + 1]!]! + along[index[t * 3 + 2]!]!;
      keys[t] = Math.round((sum - 3 * from) * perStep) * triangles + t;
    }
    keys.sort();
    const start = n * count, boxes: Box3[] = [];
    for (let t = 0; t < triangles; t++) {
      if (t * 3 % pieceLength === 0) boxes.push(new Box3());
      const box = boxes.at(-1)!, triangle = keys[t]! % triangles;
      for (let k = 0; k < 3; k++) {
        const corner = both[start + t * 3 + k] = index[triangle * 3 + k]!;
        box.min.x = Math.min(box.min.x, x[corner]!); box.max.x = Math.max(box.max.x, x[corner]!);
        box.min.y = Math.min(box.min.y, y[corner]!); box.max.y = Math.max(box.max.y, y[corner]!);
        box.min.z = Math.min(box.min.z, z[corner]!); box.max.z = Math.max(box.max.z, z[corner]!);
      }
    }
    return { start, boxes };
  });
  geometry.setIndex(new BufferAttribute(both, 1)).setDrawRange(0, count);
  return { mesh, orders, pieceLength, count };
}

/**
 * For everything in `roots` that always shows and never changes its shape. Call it once for a map, after whatever else
 * reads its triangles: they are in there twice from then on.
 */
export function createMapStretches(roots: readonly Object3D[]): Fit {
  const long: LongMesh[] = [];
  for (const root of roots) {
    root.traverse((node) => { if (node instanceof Mesh && node.visible && isLong(node)) long.push(putInOrder(node)); });
  }
  return ({ edges }) => {
    for (const { mesh, orders, pieceLength, count } of long) {
      const view = edges(mesh.matrixWorld);
      let start = 0, length = 0;
      for (const order of orders) {
        let first = 0, end = order.boxes.length;
        while (first < end && !view.intersectsBox(order.boxes[first]!)) first++;
        while (end > first && !view.intersectsBox(order.boxes[end - 1]!)) end--;
        const from = first * pieceLength, corners = Math.min(count, end * pieceLength) - from;
        if (length > 0 && corners >= length) continue;
        start = order.start + from;
        length = corners;
        // Not in the picture at all, whichever way it is looked at.
        if (first === end) break;
      }
      mesh.visible = length > 0;
      mesh.geometry.setDrawRange(start, length);
    }
  };
}
