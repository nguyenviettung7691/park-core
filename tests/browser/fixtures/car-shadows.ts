import { DataUtils, HalfFloatType, Matrix4, WebGLRenderTarget, type Camera } from 'three';
import './reversing-camera';

// Measures the soft dark patches under the cars (#173), or the faint light under the lamps (#200), in the app's own
// drive, which `openReversing` starts.

/** How far a camera moves between two pictures: too little to see, but enough to upset two surfaces that fight. */
const NUDGE_M = 0.0007;
const PICTURES = 8;
/** Of 255, as the screen shows it. A smaller step in a pixel's shade cannot be seen. */
const STEP = 6;
const SIZE = { width: 640, height: 360 };

/** What is measured: the name of its mesh. */
export type Patches = 'car-shadows' | 'lamp-light';

export interface ShadeReport {
  /** Pixels that a patch darkens, or lightens under a lamp. */
  readonly shaded: number;
  /** The share of the whole picture's light that the patches take away, or add. */
  readonly share: number;
  /**
   * Pixels whose shade jumps up and down again while the scene without the patches stays the same there, and that
   * lie in an area of such pixels, as two surfaces that fight make it. The outline of something dark before a patch
   * is one pixel wide: it can tremble too, in software GL above all, and does not count.
   */
  readonly flickering: number;
}

export interface ShadeOptions {
  /** What happens between two pictures: the camera moves by less than a millimetre, or the app draws on. */
  readonly between: 'nudges' | 'frames';
  /** Moves all patches up or down. */
  readonly raiseM?: number;
  readonly of?: Patches;
}

const total = (values: Float32Array) => values.reduce((sum, value) => sum + value, 0);
/** From 0 to 255: the sRGB curve. */
const onScreen = (light: number) =>
  255 * (light < 0.0031308 ? light * 12.92 : 1.055 * Math.min(1, light) ** 0.41666 - 0.055);

/** How many of these pixels are part of a square of two by two. */
function inAreas(marked: Uint8Array): number {
  const at = (x: number, y: number) => x >= 0 && x < SIZE.width && marked[y * SIZE.width + x] === 1;
  const square = (x: number, y: number, dx: number, dy: number) => at(x + dx, y) && at(x, y + dy) && at(x + dx, y + dy);
  return marked.filter((mark, p) => {
    const x = p % SIZE.width, y = Math.floor(p / SIZE.width);
    return mark === 1 && (square(x, y, 1, 1) || square(x, y, 1, -1) || square(x, y, -1, 1) || square(x, y, -1, -1));
  }).length;
}

/** Measures the picture of each of these cameras. */
function measureShade(cameraNames: readonly string[], { between, raiseM = 0, of = 'car-shadows' }: ShadeOptions): readonly ShadeReport[] {
  const drive = window.reversing!;
  const scene = drive.scene(), renderer = drive.renderer();
  const patches = scene.getObjectByName(of);
  if (!patches) throw new Error(`The drive has no ${of}`);
  const target = new WebGLRenderTarget(SIZE.width, SIZE.height, { samples: 4, type: HalfFloatType });
  const pixels = SIZE.width * SIZE.height;
  const data = new Uint16Array(pixels * 4);
  /** How bright every pixel is, from 0 to 1: the mean of red, green and blue, before the screen's curve. */
  const picture = (camera: Camera, withPatches: boolean): Float32Array => {
    patches.visible = withPatches;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, SIZE.width, SIZE.height, data);
    renderer.setRenderTarget(null);
    patches.visible = true;
    const light = new Float32Array(pixels);
    for (let i = 0; i < data.length; i++) if (i % 4 < 3) light[i >> 2]! += DataUtils.fromHalfFloat(data[i]!) / 3;
    return light;
  };
  const views = cameraNames.map((name) => {
    const camera = drive.cameras().get(name);
    if (!camera) throw new Error(`No picture from ${name}`);
    return {
      camera, start: camera.matrixWorld.clone(), up: new Uint8Array(pixels), down: new Uint8Array(pixels),
      last: null as { plain: Float32Array; shade: Float32Array } | null, shaded: 0, share: 0,
    };
  });

  patches.position.y = raiseM;
  patches.updateMatrixWorld();
  const nudge = new Matrix4();
  for (let i = 0; i < PICTURES; i++) {
    // A frame draws the main view last, so the scene is always left as that one had it.
    if (between === 'frames') drive.run(1 / 15);
    for (const view of views) {
      const { camera, up, down, last } = view;
      const { matrixWorldAutoUpdate } = camera;
      if (between === 'nudges') {
        camera.matrixWorldAutoUpdate = false;
        camera.matrixWorld.copy(view.start)
          .premultiply(nudge.makeTranslation(i * NUDGE_M * 0.61, i * NUDGE_M * 0.37, i * NUDGE_M * 0.7));
        camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      }
      const bare = picture(camera, false), patched = picture(camera, true);
      const plain = bare.map(onScreen), shade = patched.map((light, p) => Math.abs(plain[p]! - onScreen(light)));
      if (last) for (let p = 0; p < pixels; p++) {
        if (Math.abs(plain[p]! - last.plain[p]!) > 2) continue;
        if (shade[p]! - last.shade[p]! > STEP) up[p] = 1;
        if (last.shade[p]! - shade[p]! > STEP) down[p] = 1;
      }
      else {
        view.shaded = shade.filter((s) => s > 2).length;
        view.share = Math.abs(1 - total(patched) / total(bare));
      }
      view.last = { plain, shade };
      if (between === 'nudges') {
        camera.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
        camera.matrixWorld.copy(view.start);
        camera.matrixWorldInverse.copy(view.start).invert();
      }
    }
  }
  patches.position.y = 0;
  patches.updateMatrixWorld();
  target.dispose();
  return views.map(({ shaded, share, up, down }) =>
    ({ shaded, share, flickering: inAreas(up.map((jumped, p) => jumped & down[p]!)) }));
}

/** The most draw calls each camera has in one frame, with the patches or without. */
function countDrawCalls(withPatches: boolean, of: Patches = 'car-shadows'): Readonly<Record<string, number>> {
  const drive = window.reversing!;
  const patches = drive.scene().getObjectByName(of)!;
  patches.visible = withPatches;
  // From outside a mirror is drawn twice a second (#228).
  const calls = drive.run(0.6);
  patches.visible = true;
  return calls;
}

declare global {
  interface Window { carShadows?: { measureShade: typeof measureShade; countDrawCalls: typeof countDrawCalls } }
}
window.carShadows = { measureShade, countDrawCalls };
