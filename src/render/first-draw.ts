import {
  InstancedMesh, Light, PerspectiveCamera, WebGLRenderTarget, type ColorSpace, type PixelFormat, type Scene,
} from 'three';
import { renderAuxiliaryPass, type RendererPort } from '../views/auxiliary';

/**
 * One pixel of every kind of target among `targets`. Dispose them after use.
 *
 * Many drivers finish a program again for a target that stores its pixels in another way or has more samples.
 * The reversing camera and the 360° picture have more samples than the mirrors (#195).
 */
export function onePixelOfEachKind(targets: readonly WebGLRenderTarget[]): readonly WebGLRenderTarget[] {
  const kinds = new Map<string, WebGLRenderTarget>();
  for (const target of targets) {
    const { texture: { colorSpace, format, type }, samples, depthBuffer, stencilBuffer } = target;
    const options = {
      // three.js types both more widely than a target can have them.
      colorSpace: colorSpace as ColorSpace, format: format as PixelFormat, type, samples, depthBuffer, stencilBuffer,
    };
    const kind = JSON.stringify(options);
    if (!kinds.has(kind)) kinds.set(kind, new WebGLRenderTarget(1, 1, options));
  }
  return [...kinds.values()];
}

/** Runs `draw` with every object shown wherever the camera looks; the lights stay as they are. */
function withAllShown(scene: Scene, draw: () => void): void {
  const restore: (() => void)[] = [];
  // Nothing is left out for being out of the picture or too small in it (`fitEveryPicture`).
  const { onBeforeRender } = scene;
  restore.push(() => { scene.onBeforeRender = onBeforeRender; });
  scene.onBeforeRender = () => {};
  scene.traverse((object) => {
    if (object instanceof Light) return;
    const { visible, frustumCulled } = object;
    restore.push(() => { object.visible = visible; object.frustumCulled = frustumCulled; });
    object.visible = true;
    object.frustumCulled = false;
    // Without a copy there is nothing to draw: the raindrops of a car that is still dry.
    if (object instanceof InstancedMesh && object.count === 0) {
      restore.push(() => { object.count = 0; });
      object.count = 1;
    }
  });
  try {
    draw();
  } finally {
    for (const undo of restore) undo();
  }
}

/**
 * Draws everything in the scene once, hidden or not, into one pixel of each target (null is the canvas).
 *
 * `renderer.compile` only links the programs. The graphics driver finishes a program when it first draws,
 * and three.js uploads a shape and its textures then. Left to the drive, that work held up the frame in
 * which a car first came by, lit its headlights or showed in the overhead view (#171).
 */
export function drawAllOnce(
  renderer: RendererPort, scene: Scene, targets: readonly (WebGLRenderTarget | null)[],
): void {
  const camera = new PerspectiveCamera();
  withAllShown(scene, () => {
    for (const target of targets) {
      renderAuxiliaryPass(renderer, {
        scene, camera, target, viewport: [0, 0, 1, 1], scissor: null, scissorTest: false,
        layerMask: -1, // every layer
      });
    }
  });
}
