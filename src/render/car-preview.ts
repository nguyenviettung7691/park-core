import { WebGLRenderer, type Camera, type Group, type Scene } from 'three';
import type { VehicleId } from '../contracts';
import { vi } from '../messages';
import { disposeTree, loadVehicle } from '../world/assets';
import {
  createCarStage, MAX_TILT_RAD, MIN_TILT_RAD, START_ANGLE_RAD, START_TILT_RAD, type CarStage,
} from './car-stage';

/*
 * The main menu's turning car (#133). The menu is built anew after every choice, so the canvas
 * lives here and moves into each new menu. Nothing depends on it: until its first frame, and
 * whenever it cannot run, the menu's own still picture shows.
 *
 * The learner can turn the car by hand (#231). The canvas itself is what they drag and focus, so the
 * still picture never looks as if it could be turned. A frame is drawn only when the car has moved.
 */

const TURN_RAD_PER_S = 0.24;
/** After a pause the car goes on from where it stood instead of jumping. */
const MAX_STEP_S = 0.05;
/** How long the car stands after it was turned by hand, before it goes on turning by itself. */
export const REST_MS = 3000;
/** A drag as long as the picture is high turns the car by this much, so its front stays under the pointer. */
const DRAG_TURN_RAD = 2.2;
const DRAG_TILT_RAD = 0.6;
/** What one press of an arrow key does, as [turn, tilt]. Each works like a drag that way. */
const KEY_TURNS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [0.1, 0], ArrowRight: [-0.1, 0], ArrowUp: [0, -0.04], ArrowDown: [0, 0.04],
};
/** The last car stays this long for the chosen one to load. Then the chosen one's picture shows. */
export const LAST_CAR_MS = 500;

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
  let tiltRad = START_TILT_RAD;
  /** Turned by hand since the last frame. */
  let moved = false;
  /** The pointer that holds the car, and where it was last. */
  let hold: { readonly pointerId: number; x: number; y: number; dragged: boolean } | null = null;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let lastCar: ReturnType<typeof setTimeout> | undefined;
  /** After a failure the still picture stays until `release`. */
  let failed = false;

  const turning = () => !hold && rest === undefined && !deps.reducedMotion();
  const missing = () => car?.id !== wanted && !loading;

  function schedule() {
    if (frame === null && host && visible && !failed && (moved || turning() || missing())) {
      frame = deps.requestFrame(run);
    }
  }

  function turnBy(turnRad: number, byTiltRad: number) {
    angleRad += turnRad;
    tiltRad = Math.min(MAX_TILT_RAD, Math.max(MIN_TILT_RAD, tiltRad + byTiltRad));
    moved = true;
    schedule();
  }

  function startRest() {
    clearTimeout(rest);
    rest = setTimeout(() => {
      rest = undefined;
      schedule();
    }, REST_MS);
  }

  function endRest() {
    clearTimeout(rest);
    rest = undefined;
  }

  function letGo() {
    if (!hold) return;
    const { dragged } = hold;
    hold = null;
    // A press that did not move, such as the start of a swipe up the page, does not stop the car.
    if (dragged) startRest();
    else schedule();
  }

  function turnByHand(canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointerdown', (event) => {
      if (hold || event.button !== 0) return;
      hold = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, dragged: false };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!host || hold?.pointerId !== event.pointerId) return;
      const perPixel = 1 / host.clientHeight;
      turnBy((hold.x - event.clientX) * perPixel * DRAG_TURN_RAD, (event.clientY - hold.y) * perPixel * DRAG_TILT_RAD);
      hold.x = event.clientX;
      hold.y = event.clientY;
      hold.dragged = true;
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(end, (event) => { if (hold?.pointerId === event.pointerId) letGo(); });
    }
    canvas.addEventListener('keydown', (event) => {
      const way = KEY_TURNS[event.key];
      if (!way || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      turnBy(...way);
      startRest();
    });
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
    endRest();
    clearTimeout(lastCar);
    hold = null;
    moved = false;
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
    tiltRad = START_TILT_RAD;
  }

  function fail() {
    free();
    failed = true;
  }

  function openStudio(): Studio | null {
    const canvas = document.createElement('canvas');
    // The id keeps the focus on it when the menu is drawn anew around it (app.ts).
    canvas.id = 'menu-car';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    let renderer: CarRenderer | null;
    try {
      renderer = deps.createRenderer(canvas);
    } catch {
      renderer = null;
    }
    if (!renderer) return null;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    canvas.addEventListener('webglcontextlost', fail);
    turnByHand(canvas);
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
      clearTimeout(lastCar);
      dropCar();
      car = { id, root };
      studio.stage.setCar(root);
      studio.canvas.setAttribute('aria-label', `${vi[id]}. ${vi.turnCarHint}`);
      lastMs = null;
      moved = true;
      schedule();
    }, () => { if (!controller.signal.aborted) fail(); });
  }

  /** Without a time the car is drawn where it stands. */
  function draw(nowMs: number | null) {
    if (!studio || !host) return;
    const { clientWidth, clientHeight } = host;
    if (clientWidth === 0 || clientHeight === 0) return;
    if (lastMs !== null && nowMs !== null && turning()) {
      angleRad += TURN_RAD_PER_S * Math.min((nowMs - lastMs) / 1000, MAX_STEP_S);
    }
    lastMs = turning() ? nowMs : null;
    if (size !== `${clientWidth}x${clientHeight}`) {
      size = `${clientWidth}x${clientHeight}`;
      studio.renderer.setSize(clientWidth, clientHeight, false);
      studio.stage.resize(clientWidth, clientHeight);
    }
    studio.stage.turn(angleRad, tiltRad);
    studio.renderer.render(studio.stage.scene, studio.stage.camera);
    host.dataset.live = '';
    moved = false;
    schedule();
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
    if (missing()) load(wanted);
    if (car) draw(nowMs);
  }

  return {
    show(nextHost, vehicleId) {
      stopWatching?.();
      pause();
      // The canvas is about to move, which ends the capture of the pointer.
      letGo();
      clearTimeout(lastCar);
      host = nextHost;
      wanted = vehicleId;
      if (failed) return;
      if (car && car.id !== vehicleId) {
        lastCar = setTimeout(() => {
          dropCar();
          delete nextHost.dataset.live;
        }, LAST_CAR_MS);
      }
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
      letGo();
      endRest();
      clearTimeout(lastCar);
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
