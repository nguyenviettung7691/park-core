import { InstancedMesh, Light, PerspectiveCamera, type Scene, type WebGLRenderTarget } from 'three';
import { renderAuxiliaryPass, type RendererPort } from '../views/auxiliary';

/** Runs `draw` with every object shown wherever the camera looks; the lights stay as they are. */
function withAllShown(scene: Scene, draw: () => void): void {
  const restore: (() => void)[] = [];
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
