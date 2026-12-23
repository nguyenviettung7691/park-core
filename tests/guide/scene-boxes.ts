import { Mesh, Raycaster, Vector3, type Camera, type Object3D, type Scene } from 'three';
import { around, type Box } from './frame';

/* Runs in the page: where parts of the learner's car were on the screen when it was last drawn (#3). */

/** At least this share of a part's corners must have nothing in front of it. */
const CLEAR_SHARE = 0.9;

const isDrawn = (object: Object3D | null): boolean => !object || (object.visible && isDrawn(object.parent));

/** Glass and rain do not hide what is behind them. */
function hides(object: Object3D): boolean {
  if (!(object instanceof Mesh) || !isDrawn(object)) return false;
  return [object.material].flat().every((material) => !material.transparent);
}

/** The corners of `part` in the world, with those of its children. */
function cornersOf(part: Object3D): Vector3[] {
  const corners: Vector3[] = [];
  part.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const positions = object.geometry.getAttribute('position');
    for (let index = 0; index < positions.count; index++) {
      corners.push(new Vector3().fromBufferAttribute(positions, index).applyMatrix4(object.matrixWorld));
    }
  });
  return corners;
}

/** Whether the camera sees `corner` of `part`: nothing else is in front of it. */
function isClear(scene: Scene, camera: Camera, part: Object3D, corner: Vector3): boolean {
  const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
  const ray = new Raycaster(eye, corner.clone().sub(eye).normalize(), 0, eye.distanceTo(corner) - 0.001);
  ray.layers.mask = camera.layers.mask;
  // Sprites are measured against it.
  ray.camera = camera;
  return ray.intersectObject(scene).every(({ object }) => {
    for (let owner: Object3D | null = object; owner; owner = owner.parent) if (owner === part) return true;
    return !hides(object);
  });
}

/**
 * The box on a screen of `width` by `height` around each named part of the learner's car. Throws
 * when a part is missing, is switched off, or has something in front of it.
 */
export function partBoxes(
  scene: Scene, camera: Camera, names: readonly string[], { width, height }: { width: number; height: number },
): Box[] {
  // Other cars have parts of the same names; only the learner's has a cockpit.
  const car = scene.getObjectByName('Cockpit')?.parent;
  return names.map((name) => {
    const part = car?.getObjectByName(name);
    if (!part) throw new Error(`the car has no part "${name}"`);
    if (!isDrawn(part)) throw new Error(`"${name}" is not lit or not shown`);
    const corners = cornersOf(part);
    const every = Math.ceil(corners.length / 60);
    const sample = corners.filter((_, index) => index % every === 0);
    const clear = sample.filter((corner) => isClear(scene, camera, part, corner)).length;
    if (clear < CLEAR_SHARE * sample.length) {
      throw new Error(`"${name}" is hidden: ${clear} of ${sample.length} corners are clear`);
    }
    return around(corners.map((corner) => {
      const { x, y, z } = corner.project(camera);
      if (z > 1) throw new Error(`"${name}" is behind the camera`);
      return { x: (x + 1) / 2 * width, y: (1 - y) / 2 * height, width: 0, height: 0 };
    }));
  });
}
