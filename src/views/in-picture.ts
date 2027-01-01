import { Frustum, InstancedMesh, LOD, Matrix4, Mesh, type Box3, type Camera, type Object3D } from 'three';

/*
 * Tells what can show in a picture before it is drawn (#228).
 *
 * three.js leaves out a mesh when a ball round it is out of the picture. A long thin part, such as a hood, a windshield
 * or a mirror glass, has a ball far larger than itself. Here its box counts, in the direction in which it stands.
 */

const picture = new Frustum(), toPicture = new Matrix4();

/** False only when nothing in this box can show. `place` says how the box stands in the world. */
export function boxCanShow(box: Box3, place: Matrix4, camera: Camera): boolean {
  // The picture's edges as planes in the space of the box, where it is upright.
  toPicture.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(place);
  return picture.setFromProjectionMatrix(toPicture).intersectsBox(box);
}

/** False only when nothing of the mesh can show, where it and the camera stood when their matrices were last updated. */
export function canShow(mesh: Mesh, camera: Camera): boolean {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return boxCanShow(mesh.geometry.boundingBox!, mesh.matrixWorld, camera);
}

/** The meshes of a car that stand within their boxes: not its raindrops, nor its lamps, whose glow is drawn past them. */
export function plainParts(car: Object3D): readonly Mesh[] {
  const parts: Mesh[] = [];
  car.traverse((node) => {
    if (node instanceof Mesh && !(node instanceof InstancedMesh) && !(node.parent instanceof LOD)) parts.push(node);
  });
  return parts;
}
