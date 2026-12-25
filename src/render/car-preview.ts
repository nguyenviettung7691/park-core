import { WebGLRenderer, type Camera, type Group, type Scene } from 'three';
import type { VehicleId } from '../contracts';
import { disposeTree, loadVehicle } from '../world/assets';
import { createCarStage, START_ANGLE_RAD, type CarStage } from './car-stage';

/*
 * The main menu's turning car (#133). The menu is built anew after every choice, so the canvas
 * lives here and moves into each new menu. Nothing depends on it: until its first frame, and
 * whenever it cannot run, the menu's own still picture shows.
 */

const TURN_RAD_PER_S = 0.24;
/** After a pause the car goes on from where it stood instead of jumping. */
const MAX_STEP_S = 0.05;

export interface CarPreview {
  /** Moves the car into `host` and turns it there. `host[data-live]` says that it is drawn. */
  show(host: HTMLElement, vehicleId: VehicleId): void;
  /** Stops drawing and keeps the car. */
  hide(): void;
  /** Gives up everything, the graphics context included. `show` starts again. */
  release(): void;
}

export interface CarRenderer {
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle: boolean): void;
  render(scene: Scene, camera: Camera): void;
  dispose(): void;
  forceContextLoss(): void;
}

export interface CarPreviewDeps {
  /** Null when this browser has no 3D graphics. */
  createRenderer(canvas: HTMLCanvasElement): CarRenderer | null;
  loadVehicle(id: VehicleId, signal: AbortSignal): Promise<Group>;
  requestFrame(callback: (nowMs: number) => void): number;
  cancelFrame(id: number): void;
  reducedMotion(): boolean;
  /** Reports whether `host` is in view, now and on every change, until the returned call. */
  watchVisible(host: HTMLElement, onChange: (visible: boolean) => void): () => void;
}

const browserDeps: CarPreviewDeps = {
  createRenderer(canvas) {
    // Asked for here, because three.js reports a missing context as an error.
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
    return context && new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  },
  loadVehicle,
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
  reducedMotion: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  watchVisible(host, onChange) {
    const observer = new IntersectionObserver((entries) => onChange(entries.at(-1)!.isIntersecting));
    observer.observe(host);
    return () => observer.disconnect();
  },
};

/** What one graphics context holds. */
interface Studio {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: CarRenderer;
  readonly stage: CarStage;
  readonly onLost: () => void;
}

export function createCarPreview(overrides: Partial<CarPreviewDeps> = {}): CarPreview {
  const deps = { ...browserDeps, ...overrides };
  let studio: Studio | null = null;
  let car: { readonly id: VehicleId; readonly root: Group } | null = null;
  let loading: { readonly id: VehicleId; readonly controller: AbortController } | null = null;
  let host: HTMLElement | null = null;
  let wanted: VehicleId | null = null;
  let stopWatching: (() => void) | null = null;
  let visible = false;
  let frame: number | null = null;
  let lastMs: number | null = null;
  let size = '';
  let angleRad = START_ANGLE_RAD;
  /** After a failure the still picture stays until `release`. */
  let failed = false;

  function schedule() {
    if (frame === null && host && visible && !failed) frame = deps.requestFrame(run);
  }

  function pause() {
    if (frame !== null) deps.cancelFrame(frame);
    frame = null;
    lastMs = null;
  }

  function dropCar() {
    if (!car) return;
    studio?.stage.setCar(null);
    disposeTree(car.root);
    car = null;
  }

  function free() {
    pause();
    loading?.controller.abort();
    loading = null;
    dropCar();
    if (host) delete host.dataset.live;
    if (studio) {
      studio.canvas.removeEventListener('webglcontextlost', studio.onLost);
      studio.canvas.remove();
      studio.stage.dispose();
      studio.renderer.dispose();
      studio.renderer.forceContextLoss();
    }
    studio = null;
    size = '';
    angleRad = START_ANGLE_RAD;
  }

  function fail() {
    free();
    failed = true;
  }

  function openStudio(): Studio | null {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    let renderer: CarRenderer | null;
    try {
      renderer = deps.createRenderer(canvas);
    } catch {
      renderer = null;
    }
    if (!renderer) return null;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    canvas.addEventListener('webglcontextlost', fail);
    return { canvas, renderer, stage: createCarStage(), onLost: fail };
  }

  function load(id: VehicleId) {
    const controller = new AbortController();
    loading = { id, controller };
    deps.loadVehicle(id, controller.signal).then((root) => {
      if (controller.signal.aborted || !studio) {
        disposeTree(root);
        return;
      }
      loading = null;
      car = { id, root };
      studio.stage.setCar(root);
      angleRad = START_ANGLE_RAD;
      lastMs = null;
      schedule();
    }, () => { if (!controller.signal.aborted) fail(); });
  }

  /** Without a time the car is drawn where it stands. */
  function draw(nowMs: number | null) {
    if (!studio || !host) return;
    const { clientWidth, clientHeight } = host;
    if (clientWidth === 0 || clientHeight === 0) return;
    const still = deps.reducedMotion();
    if (lastMs !== null && nowMs !== null && !still) {
      angleRad += TURN_RAD_PER_S * Math.min((nowMs - lastMs) / 1000, MAX_STEP_S);
    }
    lastMs = nowMs;
    if (size !== `${clientWidth}x${clientHeight}`) {
      size = `${clientWidth}x${clientHeight}`;
      studio.renderer.setSize(clientWidth, clientHeight, false);
      studio.stage.resize(clientWidth, clientHeight);
    }
    studio.stage.turn(angleRad);
    studio.renderer.render(studio.stage.scene, studio.stage.camera);
    host.dataset.live = '';
    if (!still) schedule();
  }

  function run(nowMs: number) {
    frame = null;
    if (!host || !wanted) return;
    if (!studio) {
      studio = openStudio();
      if (!studio) {
        fail();
        return;
      }
    }
    if (studio.canvas.parentElement !== host) host.append(studio.canvas);
    if (car) draw(nowMs);
    else if (!loading) load(wanted);
  }

  return {
    show(nextHost, vehicleId) {
      stopWatching?.();
      pause();
      host = nextHost;
      wanted = vehicleId;
      if (failed) return;
      if (car && car.id !== vehicleId) dropCar();
      if (loading && loading.id !== vehicleId) {
        loading.controller.abort();
        loading = null;
      }
      if (studio) {
        host.append(studio.canvas);
        // Drawn at once, so the still picture does not flash up in between.
        if (car) draw(null);
      }
      stopWatching = deps.watchVisible(nextHost, (nowVisible) => {
        if (host !== nextHost) return;
        visible = nowVisible;
        if (visible) schedule();
        else pause();
      });
    },
    hide() {
      stopWatching?.();
      stopWatching = null;
      pause();
      visible = false;
      studio?.canvas.remove();
      host = null;
    },
    release() {
      stopWatching?.();
      stopWatching = null;
      visible = false;
      free();
      host = null;
      failed = false;
    },
  };
}
