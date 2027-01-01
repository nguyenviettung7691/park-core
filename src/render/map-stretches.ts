import { Box3, BufferAttribute, InstancedMesh, Mesh, Vector3, type BufferGeometry, type Object3D } from 'three';
import type { Fit } from './picture-fit';

/*
 * Draws of each large part of a map only the stretch that can show in a picture (#229).
 *
 * A map has one mesh for all of its walls, one for all of its signs and so on, each as long as the whole map, so that
 * few draw calls are needed. Most of it is beside or behind the camera. Here its triangles are put in order from one
 * end of the map to the other, along x and along z. A picture then draws one piece out of the middle of one of these
 * orders: still one draw call, with nothing new for the graphics card during a drive.
 *
 * Each order is there forwards and backwards, so that the near end always comes first. What is hidden behind it then
 * costs a weak graphics card little. The other way round every wall is coloured in and painted over again, and that
 * took twice as long in the alley as drawing the whole map.
 */

/** With fewer triangles than this there is little to save, and the order that the model has costs less to colour in. */
const LEAST_TRIANGLES = 4000;
/** A shorter mesh is seldom partly in the picture. */
const LEAST_LENGTH_M = 10;
/** Pieces that an order is looked through in. */
const PIECES = 32;

interface Order {
  /** Where its two directions start in the index. */
  readonly forwards: number; readonly backwards: number;
  /** Round each piece of it, in the frame of the mesh. */
  readonly boxes: readonly Box3[];
}

interface LongMesh {
  readonly mesh: Mesh;
  /** Corners in an order, and in a piece of it. */
  readonly count: number; readonly pieceLength: number;
  readonly orders: readonly Order[];
}

function isLong(mesh: Mesh): boolean {
  const { geometry, material } = mesh;
  if (mesh instanceof InstancedMesh || mesh.children.length > 0) return false;
  if (Array.isArray(material) || material.transparent || (geometry.index?.count ?? 0) < LEAST_TRIANGLES * 3) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  return Math.max(max.x - min.x, max.z - min.z) >= LEAST_LENGTH_M;
}

/** Steps that the length of a mesh is divided into for the sorting. */
const STEPS = 1 << 16;

/** Puts the triangles of a mesh in order along x and, after that, along z. In plain loops: the learner waits for it. */
function putInOrder(mesh: Mesh<BufferGeometry>): LongMesh {
  const { geometry } = mesh, { min, max } = geometry.boundingBox!;
  const { array: index, count } = geometry.index!, triangles = count / 3;
  const position = geometry.getAttribute('position');
  const at = new Float32Array(position.count * 3);
  for (let i = 0, to = 0; i < position.count; i++) {
    at[to++] = position.getX(i); at[to++] = position.getY(i); at[to++] = position.getZ(i);
  }
  const pieceLength = Math.ceil(triangles / PIECES) * 3;
  const all = new (index.constructor as Uint16ArrayConstructor)(count * 4);
  const keys = new Float64Array(triangles);
  const orders = [0, 2].map((axis, n): Order => {
    // The step where its middle is, and behind it its number: numbers alone sort far quicker than with a comparison.
    const from = min.getComponent(axis) * 3, perStep = (STEPS - 1) / Math.max(max.getComponent(axis) * 3 - from, 1e-6);
    for (let t = 0, i = 0; t < triangles; t++) {
      const sum = at[index[i++]! * 3 + axis]! + at[index[i++]! * 3 + axis]! + at[index[i++]! * 3 + axis]!;
      keys[t] = Math.round((sum - from) * perStep) * triangles + t;
    }
    keys.sort();
    const forwards = 2 * n * count, backwards = forwards + count, boxes: Box3[] = [];
    let to = 0;
    for (let first = 0; first < triangles; first += pieceLength / 3) {
      let lowX = Infinity, lowY = Infinity, lowZ = Infinity, highX = -Infinity, highY = -Infinity, highZ = -Infinity;
      for (let t = first; t < Math.min(triangles, first + pieceLength / 3); t++) {
        const triangle = keys[t]! % triangles * 3;
        for (let k = 0; k < 3; k++) {
          const corner = index[triangle + k]!, x = at[corner * 3]!, y = at[corner * 3 + 1]!, z = at[corner * 3 + 2]!;
          // Backwards the triangles change places, not their corners: those say which side is the front.
          all[forwards + to + k] = all[backwards + count - 3 - to + k] = corner;
          if (x < lowX) lowX = x;
          if (x > highX) highX = x;
          if (y < lowY) lowY = y;
          if (y > highY) highY = y;
          if (z < lowZ) lowZ = z;
          if (z > highZ) highZ = z;
        }
        to += 3;
      }
      boxes.push(new Box3(new Vector3(lowX, lowY, lowZ), new Vector3(highX, highY, highZ)));
    }
    return { forwards, backwards, boxes };
  });
  geometry.setIndex(new BufferAttribute(all, 1)).setDrawRange(0, count);
  return { mesh, orders, pieceLength, count };
}

/**
 * For everything in `roots` that always shows and never changes its shape. Call it once for a map, after whatever else
 * reads its triangles: they are in there four times from then on.
 */
export function createMapStretches(roots: readonly Object3D[]): Fit {
  const long: LongMesh[] = [];
  for (const root of roots) {
    root.traverse((node) => { if (node instanceof Mesh && node.visible && isLong(node)) long.push(putInOrder(node)); });
  }
  return ({ edges, camera: { matrixWorldInverse: { elements: turn } } }) => {
    for (const { mesh, orders, pieceLength, count } of long) {
      const view = edges(mesh.matrixWorld), { elements: place } = mesh.matrixWorld;
      // Along each order: above 0 it runs towards the camera, below 0 away from it, going by where the camera looks.
      const towards = orders.map((_, n) => {
        const axis = n * 8;
        return turn[2]! * place[axis]! + turn[6]! * place[axis + 1]! + turn[10]! * place[axis + 2]!;
      });
      let start = 0, length = Infinity;
      for (const [n, { boxes, forwards, backwards }] of orders.entries()) {
        let first = 0, end = boxes.length;
        while (first < end && !view.intersectsBox(boxes[first]!)) first++;
        while (end > first && !view.intersectsBox(boxes[end - 1]!)) end--;
        const from = first * pieceLength, corners = Math.min(count, end * pieceLength) - from;
        if (corners >= length) continue;
        length = corners;
        start = towards[n]! > 0 ? backwards + count - from - corners : forwards + from;
        // Not in the picture at all, whichever way it is looked at.
        if (length === 0) break;
      }
      mesh.visible = length > 0;
      mesh.geometry.setDrawRange(start, length);
    }
  };
}
