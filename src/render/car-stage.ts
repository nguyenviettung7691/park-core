import {
  AmbientLight, Box3, CircleGeometry, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial,
  PerspectiveCamera, PlaneGeometry, RingGeometry, Scene, Vector3,
  type BufferGeometry, type Group,
} from 'three';
import { MIRROR_EXCLUDED_LAYER } from '../runtime-types';
import { makeLit } from './lit-materials';

/* The main menu's car on a turntable with a painted parking bay (#133). */

/** The still pictures are taken from here, so the turning car takes over without a jump. */
export const START_ANGLE_RAD = 0.75;

// Far enough back for the whole turntable.
const CAMERA_DISTANCE_M = 10.4;
const CAMERA_HEIGHT_M = 3.9;
/** The height that the camera looks at, in the middle of the car. */
const LOOK_AT_M = 0.35;
const CAMERA_RADIUS_M = Math.hypot(CAMERA_DISTANCE_M, CAMERA_HEIGHT_M - LOOK_AT_M);

/** How far the camera looks down on the car in the still pictures, and at least and at most (#231). */
export const START_TILT_RAD = Math.atan2(CAMERA_HEIGHT_M - LOOK_AT_M, CAMERA_DISTANCE_M);
/** Just above the ground. */
export const MIN_TILT_RAD = 0.06;
/** From higher up, the picture would cut off much of the turntable in front of the car. */
export const MAX_TILT_RAD = 0.45;

export interface CarStage {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** Puts a freshly loaded car in the bay in place of the last one, which stays the caller's to free. */
  setCar(root: Group | null): void;
  /** Looks at the car from `angleRad` around it, and from `tiltRad` above. */
  turn(angleRad: number, tiltRad?: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export function createCarStage(): CarStage {
  const scene = new Scene();
  const key = new DirectionalLight('#ffffff', 2.4);
  key.position.set(4, 7, 5);
  const rim = new DirectionalLight('#a855f7', 2.2);
  rim.position.set(-6, 3, -5);
  scene.add(new HemisphereLight('#efe9ff', '#3b2c63', 2.2), new AmbientLight('#ffffff', 0.5), key, rim);

  const floor: Mesh<BufferGeometry, MeshBasicMaterial>[] = [];
  const paint = (geometry: BufferGeometry, color: string, opacity: number, y: number, x = 0, z = 0) => {
    const mesh = new Mesh(geometry, new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    scene.add(mesh);
    floor.push(mesh);
  };
  paint(new CircleGeometry(3.9, 72), '#1b162b', 1, -0.03);
  paint(new RingGeometry(3.84, 3.92, 96), '#a855f7', 0.7, -0.02);
  paint(new PlaneGeometry(0.09, 5.4), '#e9d5ff', 0.75, -0.01, -1.3);
  paint(new PlaneGeometry(0.09, 5.4), '#e9d5ff', 0.75, -0.01, 1.3);
  paint(new PlaneGeometry(2.69, 0.09), '#e9d5ff', 0.75, -0.01, 0, -2.7);

  const camera = new PerspectiveCamera(26, 16 / 9, 0.1, 100);
  // The windows are on the layer that the mirrors leave out.
  camera.layers.enable(MIRROR_EXCLUDED_LAYER);
  let car: Group | null = null;
  const stage: CarStage = {
    scene,
    camera,
    setCar(root) {
      car?.removeFromParent();
      car = root;
      if (!root) return;
      makeLit(root);
      // A parked car: no lamp is on.
      root.traverse((node) => { if (/Lit$|^GearLamp|Lamp$/.test(node.name)) node.visible = false; });
      root.position.set(0, 0, 0);
      // Reversed into the bay, so the first view is of its front.
      root.rotation.y = Math.PI;
      root.updateMatrixWorld(true);
      const box = new Box3().setFromObject(root);
      const centre = box.getCenter(new Vector3());
      root.position.set(-centre.x, -box.min.y, -centre.z);
      scene.add(root);
    },
    turn(angleRad, tiltRad = START_TILT_RAD) {
      const across = Math.cos(tiltRad) * CAMERA_RADIUS_M;
      camera.position.set(Math.sin(angleRad) * across,
        LOOK_AT_M + Math.sin(tiltRad) * CAMERA_RADIUS_M, Math.cos(angleRad) * across);
      camera.lookAt(0, LOOK_AT_M, 0);
    },
    resize(width, height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    dispose() {
      for (const { geometry, material } of floor) {
        geometry.dispose();
        material.dispose();
      }
    },
  };
  stage.turn(START_ANGLE_RAD);
  return stage;
}
