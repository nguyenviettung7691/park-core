import {
  Color, Group, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, SRGBColorSpace,
  WebGLRenderTarget, type Camera,
} from 'three';
import type { VehicleProfile, VehicleTelemetry } from '../contracts';
import { renderAuxiliaryPass, type RendererPort } from './auxiliary';
import { createGuideLines } from './guide-lines';
import { CAMERA_SCREEN_PX } from './layout';
import type { PathGuides } from './reversing-camera';
import type { ScreenArt } from './screen-art';

/*
 * The camera screen in the middle of the dashboard (#201). From the driver's seat it takes the place of the two
 * cards over the main view, and shows one thing at a time. That is put together in a picture of its own, which the
 * glass (`CameraScreen` in the car models) shows like a mirror shows its picture.
 */

export const SCREEN_SHOWS = ['off', 'none', 'overhead', 'reversing'] as const;
/** `none` says that no camera is on; `off` is a dark screen. */
export type ScreenShows = typeof SCREEN_SHOWS[number];

/** In R the reversing camera goes first. Like the gauges, the screen is dark while the engine is off. */
export function screenShows(
  { ignition, gear }: Pick<VehicleTelemetry, 'ignition' | 'gear'>,
  on: { readonly overhead: boolean; readonly reversing: boolean },
): ScreenShows {
  if (!ignition) return 'off';
  if (on.reversing && gear === 'R') return 'reversing';
  return on.overhead ? 'overhead' : 'none';
}

/** A camera picture ready to be shown: it fills any viewport. */
export interface ShownPicture {
  readonly scene: Scene;
  readonly camera: Camera;
}

export interface DashScreenOptions {
  readonly reversing: ShownPicture;
  /** A square picture. */
  readonly overhead: ShownPicture;
  /** Without it there are no words on the screen. */
  readonly art?: ScreenArt;
}

export interface DashScreen {
  readonly target: WebGLRenderTarget;
  /** Puts this on the screen, if it is not there yet or `renewed` says that the reversing camera has a new picture. */
  draw(shows: ScreenShows, renewed: boolean): void;
  /** Where the car will go, for the lines over the reversing camera's picture. */
  path(guides: PathGuides): void;
  /** How brightly the screen shines, from 0 to 1. */
  setLight(light: number): void;
  dispose(): void;
}

const { width: WIDTH, height: HEIGHT } = CAMERA_SCREEN_PX;
const WHOLE = [0, 0, WIDTH, HEIGHT] as const;
/** The 360° picture is square, with its name to the left. */
const SQUARE = [WIDTH - HEIGHT, 0, HEIGHT, HEIGHT] as const;
/** The screen is seen from half a metre to the left, so its pixels are not square for the eye. */
const ANISOTROPY = 4;
const GUIDE_WIDTH_PX = 11;

export function createDashScreen(
  renderer: RendererPort, glass: Mesh, profile: VehicleProfile, { reversing, overhead, art }: DashScreenOptions,
): DashScreen {
  // Without samples, which would take a third of a millisecond in every frame: the pictures and words on it are smooth
  // already, and the lines smooth their own edges.
  const target = new WebGLRenderTarget(WIDTH, HEIGHT, {
    colorSpace: SRGBColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, anisotropy: ANISOTROPY,
  });
  // It shines by itself: neither the light nor the fog of the place counts, nor the dark colour the model gives it.
  const shine = new MeshBasicMaterial({ map: target.texture, fog: false });
  const without = glass.material;
  glass.material = shine;

  const face = new PlaneGeometry(2, 2);
  const still = new Mesh(face, new MeshBasicMaterial({ map: art?.none ?? null, depthTest: false, depthWrite: false }));
  still.name = 'camera-screen-still';
  still.frustumCulled = false;
  const stillScene = new Scene();
  stillScene.background = new Color('#121419');
  stillScene.add(still);
  const stillCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  stillCamera.name = 'camera-screen';
  stillCamera.position.z = 1;

  const lines = createGuideLines(profile, { width: WIDTH, height: HEIGHT, widthPx: GUIDE_WIDTH_PX });
  const labels = new Mesh(face, new MeshBasicMaterial({
    map: art?.reversing ?? null, transparent: true, depthTest: false, depthWrite: false,
  }));
  labels.visible = art !== undefined;
  labels.frustumCulled = false;
  lines.mesh.renderOrder = 1;
  labels.renderOrder = 2;
  // Over the reversing camera's picture, but only here: the card has them from the page.
  const guides = new Group();
  guides.name = 'camera-screen-guides';
  guides.visible = false;
  guides.add(lines.mesh, labels);
  reversing.scene.add(guides);

  let shown: ScreenShows | null = null;
  /** Counts the times that the words in use were written: they are written again when their font has come. */
  let written = -1;

  function pass({ scene, camera }: ShownPicture, viewport: typeof WHOLE | typeof SQUARE) {
    renderAuxiliaryPass(renderer, { scene, camera, target, viewport, scissor: viewport, scissorTest: true, layerMask: 1 });
  }

  return {
    target,
    draw(shows, renewed) {
      const words = shows === 'none' ? art?.none : shows === 'overhead' ? art?.overhead : undefined;
      const changed = shows !== shown || (words !== undefined && words.version !== written);
      if (shows === 'reversing') {
        if (!changed && !renewed) return;
        guides.visible = true;
        try {
          pass(reversing, WHOLE);
        } finally {
          guides.visible = false;
        }
      } else {
        if (changed) {
          still.visible = words !== undefined;
          if (words) still.material.map = words;
          pass({ scene: stillScene, camera: stillCamera }, WHOLE);
        }
        // Always: the ground moves with the car between two pictures.
        if (shows === 'overhead') pass(overhead, SQUARE);
      }
      shown = shows;
      written = words?.version ?? -1;
    },
    path(guide) { lines.path(guide); },
    setLight(light) { shine.color.setScalar(light); },
    dispose() {
      glass.material = without;
      guides.removeFromParent();
      lines.dispose();
      face.dispose();
      for (const { material } of [still, labels]) material.dispose();
      shine.dispose();
      target.dispose();
    },
  };
}
