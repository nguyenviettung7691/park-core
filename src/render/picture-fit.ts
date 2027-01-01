import { Vector3, Vector4, type Box3, type Camera, type Frustum, type Matrix4, type Scene } from 'three';
import { edgesIn } from '../views/in-picture';

/*
 * A frame has several pictures: the main view, the mirrors, the cameras of the car, the round mirrors of the map. What
 * is far away in one fills another, so each thing that can be drawn with less work is asked anew before every picture
 * (#229).
 */

/** A picture of the scene that is about to be drawn. */
export interface Picture {
  readonly camera: Camera;
  /** False only when nothing in this box can show. `place` says how the box stands in the world. */
  shows(box: Box3, place: Matrix4): boolean;
  /** Its edges, for asking about many boxes that stand in the same `place`. Good until the next question. */
  edges(place: Matrix4): Frustum;
  /** How many pixels long a metre is at the nearest point of the box: infinite when it reaches the camera. */
  pxPerM(box: Box3, place: Matrix4): number;
}

export type Fit = (picture: Picture) => void;

const middle = new Vector3(), half = new Vector3(), toCamera = new Vector3();

export function pictureOf(camera: Camera, heightPx: number): Picture {
  const { projectionMatrix: { elements: projection }, matrixWorldInverse: { elements: view } } = camera;
  /** At a metre from the camera, or at any distance when things get no smaller. */
  const scale = projection[5]! * heightPx / 2;
  const flat = projection[15] === 1;
  return {
    camera,
    shows: (box, place) => edgesIn(place, camera).intersectsBox(box),
    edges: (place) => edgesIn(place, camera),
    pxPerM(box, place) {
      if (flat) return scale;
      box.getCenter(middle).applyMatrix4(place);
      box.getSize(half).multiplyScalar(0.5);
      toCamera.set(view[2]!, view[6]!, view[10]!);
      const { elements: at } = place;
      // How far the box reaches towards the camera from its middle.
      const reach = [half.x, half.y, half.z].reduce((sum, size, axis) => sum + size * Math.abs(
        toCamera.x * at[axis * 4]! + toCamera.y * at[axis * 4 + 1]! + toCamera.z * at[axis * 4 + 2]!), 0);
      const nearest = -(toCamera.dot(middle) + view[14]!) - reach;
      return nearest > 0 ? scale / nearest : Infinity;
    },
  };
}

const viewport = new Vector4();

/** Calls these before every picture of the scene, with everything in it where it is drawn. */
export function fitEveryPicture(scene: Scene, fits: readonly Fit[]): void {
  scene.onBeforeRender = (renderer, _scene, camera) => {
    const picture = pictureOf(camera, renderer.getCurrentViewport(viewport).w);
    for (const fit of fits) fit(picture);
  };
}
