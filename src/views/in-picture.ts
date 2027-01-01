import { Frustum, InstancedMesh, LOD, Matrix4, Mesh, type Camera, type Object3D } from 'three';

/*
 * Tells what can show in a picture before it is drawn (#228).
 *
 * three.js leaves out a mesh when a ball round it is out of the picture. A long thin part, such as a hood, a windshield
 * or a mirror glass, has a ball far larger than itself. Here its box counts, in the direction in which it stands.
 */

const picture = new Frustum(), toPicture = new Matrix4();

/**
 * The picture's edges as planes in the space of a thing, where its box is upright. `place` says how the thing stands in
 * the world. Good until the next call.
 */
export function edgesIn(place: Matrix4, camera: Camera): Frustum {
  toPicture.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(place);
  return picture.setFromProjectionMatrix(toPicture);
}

/** False only when nothing of the mesh can show, where it and the camera stood when their matrices were last updated. */
export function canShow(mesh: Mesh, camera: Camera): boolean {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return edgesIn(mesh.matrixWorld, camera).intersectsBox(mesh.geometry.boundingBox!);
}

/** The meshes of a car that stand within their boxes: not its raindrops, nor its lamps, whose glow is drawn past them. */
export function plainParts(car: Object3D): readonly Mesh[] {
  const parts: Mesh[] = [];
  car.traverse((node) => {
    if (node instanceof Mesh && !(node instanceof InstancedMesh) && !(node.parent instanceof LOD)) parts.push(node);
  });
  return parts;
}
