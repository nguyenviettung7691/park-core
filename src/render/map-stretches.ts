import { Box3, BufferAttribute, InstancedMesh, Mesh, type BufferGeometry, type Object3D } from 'three';
import type { Fit } from './picture-fit';

/*
 * Draws of each large part of a street only the stretch that can show in a picture (#229).
 *
 * A map has one mesh for all of its walls, one for all of its signs and so on, each as long as the whole map, so that
 * few draw calls are needed. Most of it is beside or behind the camera. Here each is cut into slices from one end of
 * its longer side to the other. A picture then draws some slices that follow each other: still one draw call, with
 * nothing new for the graphics card during a drive.
 *
 * The slices are there forwards and backwards, so that the nearest always comes first. What is hidden behind it then
 * costs a weak graphics card little. The other way round every wall is coloured in and painted over again, and that
 * took twice as long in the alley as drawing the whole map.
 *
 * In a slice the triangles stay in the order of the model. Where two of them lie in the same place, such as a pane on
 * a wall, the last one shows.
 */

/** With fewer triangles than this there is little to save, and the order that the model has costs less to colour in. */
const LEAST_TRIANGLES = 4000;
/** A shorter mesh is seldom partly in the picture. */
const LEAST_LENGTH_M = 10;
/** So many times as long as wide, such as a street. In the car park and the alley it took no time off a frame. */
const LEAST_RATIO = 1.5;
/** Thick enough that what belongs together is nearly always in one slice. */
const SLICE_M = 4;

interface LongMesh {
  readonly mesh: Mesh;
  /** The side that it is cut along: 0 for x, 2 for z. */
  readonly axis: 0 | 2;
  /** Round each slice, in the frame of the mesh. Nothing is in an empty one. */
  readonly boxes: readonly Box3[];
  /** Where each slice starts in the index, with the slices one after the other; and where the last one ends. */
  readonly forwards: readonly number[];
  /** Where each slice ends in it, with the last one first; and where the last one starts. */
  readonly backwards: readonly number[];
}

function isLong(mesh: Mesh): boolean {
  const { geometry, material } = mesh;
  if (mesh instanceof InstancedMesh || mesh.children.length > 0) return false;
  if (Array.isArray(material) || material.transparent || (geometry.index?.count ?? 0) < LEAST_TRIANGLES * 3) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const [width, length] = [max.x - min.x, max.z - min.z].sort((a, b) => a - b) as [number, number];
  return length >= Math.max(LEAST_LENGTH_M, width * LEAST_RATIO);
}

/** In plain loops: the learner waits for it. */
function slice(mesh: Mesh<BufferGeometry>): LongMesh {
  const { geometry } = mesh, { min, max } = geometry.boundingBox!;
  const { array: index, count } = geometry.index!, triangles = count / 3;
  const axis = max.x - min.x > max.z - min.z ? 0 : 2, from = min.getComponent(axis);
  const slices = Math.floor((max.getComponent(axis) - from) / SLICE_M) + 1;
  const position = geometry.getAttribute('position');
  const at = new Float32Array(position.count * 3);
  for (let i = 0, to = 0; i < position.count; i++) {
    at[to++] = position.getX(i); at[to++] = position.getY(i); at[to++] = position.getZ(i);
  }
  // Each triangle is in the slice where its middle is.
  const sliceOf = new Uint16Array(triangles), lengths = new Uint32Array(slices);
  for (let t = 0; t < triangles; t++) {
    const middle = (at[index[t * 3]! * 3 + axis]! + at[index[t * 3 + 1]! * 3 + axis]!
      + at[index[t * 3 + 2]! * 3 + axis]!) / 3;
    const slice = Math.min(slices - 1, Math.max(0, Math.floor((middle - from) / SLICE_M)));
    sliceOf[t] = slice;
    lengths[slice]! += 3;
  }
  const forwards = [0], backwards = [2 * count];
  for (let n = 0; n < slices; n++) {
    forwards.push(forwards[n]! + lengths[n]!);
    backwards.push(backwards[n]! - lengths[n]!);
  }
  const both = new (index.constructor as Uint16ArrayConstructor)(count * 2);
  const next = Uint32Array.from(forwards), boxes = Array.from(lengths, () => new Box3());
  for (let t = 0, i = 0; t < triangles; t++) {
    const slice = sliceOf[t]!, { min: low, max: high } = boxes[slice]!;
    for (const end = i + 3; i < end; i++) {
      const corner = index[i]!, x = at[corner * 3]!, y = at[corner * 3 + 1]!, z = at[corner * 3 + 2]!;
      both[next[slice]!++] = corner;
      if (x < low.x) low.x = x;
      if (x > high.x) high.x = x;
      if (y < low.y) low.y = y;
      if (y > high.y) high.y = y;
      if (z < low.z) low.z = z;
      if (z > high.z) high.z = z;
    }
  }
  for (let n = 0; n < slices; n++) both.copyWithin(backwards[n + 1]!, forwards[n]!, forwards[n + 1]!);
  geometry.setIndex(new BufferAttribute(both, 1)).setDrawRange(0, count);
  return { mesh, axis, boxes, forwards, backwards };
}

/**
 * For a map, which always shows and never changes its shape. Call it once, after whatever else reads its triangles:
 * they are in there twice from then on.
 */
export function createMapStretches(map: Object3D): Fit {
  const long: LongMesh[] = [];
  map.traverse((node) => { if (node instanceof Mesh && node.visible && isLong(node)) long.push(slice(node)); });
  return ({ edges, camera: { matrixWorldInverse: { elements: turn } } }) => {
    for (const { mesh, axis, boxes, forwards, backwards } of long) {
      const view = edges(mesh.matrixWorld), { elements: place } = mesh.matrixWorld;
      let first = 0, end = boxes.length;
      while (first < end && !view.intersectsBox(boxes[first]!)) first++;
      while (end > first && !view.intersectsBox(boxes[end - 1]!)) end--;
      // Above 0 the slices come nearer one by one, going by where the camera looks.
      const nearer = turn[2]! * place[axis * 4]! + turn[6]! * place[axis * 4 + 1]! + turn[10]! * place[axis * 4 + 2]!;
      mesh.visible = end > first;
      mesh.geometry.setDrawRange(nearer > 0 ? backwards[end]! : forwards[first]!, forwards[end]! - forwards[first]!);
    }
  };
}
