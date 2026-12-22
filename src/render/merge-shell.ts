import { BufferGeometry, Material, Mesh, type MeshLambertMaterial, type Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Materials that draw the same way, whatever their names. */
export function looksAlike(a: Material, b: Material): boolean {
  return a.type === b.type && a.side === b.side && a.vertexColors === b.vertexColors &&
    !a.transparent && !b.transparent &&
    (a as MeshLambertMaterial).color.equals((b as MeshLambertMaterial).color);
}

/**
 * Joins the visible parts of a cloned car or walker under `shape` that never move into its mesh
 * named `into`, so they are one draw call. Meshes named in `moving`, hidden parts and other
 * materials stay as they are. The clone must own its geometries.
 */
export function mergeShell(shape: Object3D, moving: readonly string[] = [], into = 'Body') {
  const body = shape.getObjectByName(into);
  if (!(body instanceof Mesh)) return;
  shape.updateMatrixWorld(true);
  const toBody = body.matrixWorld.clone().invert();
  const parts: Mesh<BufferGeometry, Material>[] = [];
  shape.traverseVisible((node) => {
    if (node !== body && node instanceof Mesh && node.children.length === 0 && !moving.includes(node.name) &&
      !Array.isArray(node.material) && looksAlike(body.material as Material, node.material as Material)) {
      parts.push(node as Mesh<BufferGeometry, Material>);
    }
  });
  if (parts.length === 0) return;
  const merged = mergeGeometries([body.geometry as BufferGeometry, ...parts.map((part) =>
    // Cloned: parts may share a geometry.
    part.geometry.clone().applyMatrix4(toBody.clone().multiply(part.matrixWorld)))]) as BufferGeometry | null;
  if (!merged) throw new Error(`Parts do not match the ${into} mesh`);
  for (const part of parts) part.removeFromParent();
  body.geometry = merged;
}
