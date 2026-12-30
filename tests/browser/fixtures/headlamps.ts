import {
  BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import type { VehicleId } from '../../../src/contracts';
import { addHeadlamps, joinLamps } from '../../../src/render/car-lamps';
import { profiles } from '../../../src/vehicle/profiles';

// The lit headlamps of a car (#213) on a plain dark body before a blue background, without the app round them.

const SIZE = { width: 320, height: 180 };
/** Bluer than a lamp, so that whatever covers it makes it less blue. */
const BACKGROUND = [0.2, 0.2, 0.9] as const;

export interface HeadlampView {
  /** How far the camera stands round the car, in degrees: 0 is straight ahead of it, 180 is behind. */
  readonly roundDeg: number;
  /** A wall across the car's nose, this far ahead of it. */
  readonly wallAheadM?: number;
  /** Leaves out the body, which stands right behind the lamps. */
  readonly bare?: boolean;
}

export interface HeadlampLight {
  /** Pixels that the lit headlamps change. */
  readonly changed: number;
  /** Pixels in which they cover what is behind them, as a halo never does. */
  readonly covered: number;
  /** All the red light they add, as pixels of full red. */
  readonly added: number;
}

const renderer = new WebGLRenderer();
const target = new WebGLRenderTarget(SIZE.width, SIZE.height);

function measure(model: VehicleId, { roundDeg, wallAheadM, bare = false }: HeadlampView): HeadlampLight {
  const { bodySizeM: [widthM, heightM, lengthM], centerOfMassHeightM } = profiles[model];
  const car = new Group();
  const lamps = addHeadlamps(car, model);
  joinLamps(car);
  const scene = new Scene().add(car);
  scene.background = new Color().setRGB(...BACKGROUND);
  const box = (size: readonly [number, number, number], z: number) => {
    const mesh = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial({ color: '#000' }));
    mesh.position.set(0, heightM / 2 - centerOfMassHeightM, z);
    scene.add(mesh);
  };
  // As far ahead as the bumpers of the models, which stand out before the lamps.
  const noseM = { sedan: -2.35, cuv: -2.24 }[model];
  if (!bare) box([widthM, heightM, lengthM - 0.1], noseM + 0.06 + (lengthM - 0.1) / 2);
  if (wallAheadM !== undefined) box([4, 4, 0.02], noseM - wallAheadM - 0.01);
  const camera = new PerspectiveCamera(30, SIZE.width / SIZE.height, 0.1, 100);
  const round = roundDeg * Math.PI / 180;
  camera.position.set(9 * Math.sin(round), 0.6, noseM - 9 * Math.cos(round));
  camera.lookAt(new Vector3(0, 0.1, noseM));
  camera.updateMatrixWorld();
  const picture = (lit: boolean) => {
    lamps.visible = lit;
    const pixels = new Uint8Array(SIZE.width * SIZE.height * 4);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, SIZE.width, SIZE.height, pixels);
    return pixels;
  };
  const dark = picture(false), lit = picture(true);
  let changed = 0, covered = 0, added = 0;
  for (let i = 0; i < lit.length; i += 4) {
    const more = lit[i]! - dark[i]!, moreBlue = lit[i + 2]! - dark[i + 2]!;
    if (Math.abs(more) > 1) changed++;
    if (moreBlue < -1) covered++;
    added += more / 255;
  }
  return { changed, covered, added };
}

declare global {
  interface Window { measureHeadlamps?: typeof measure }
}
window.measureHeadlamps = measure;
