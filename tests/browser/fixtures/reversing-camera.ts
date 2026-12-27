import {
  BoxGeometry, Mesh, MeshBasicMaterial, Vector3, WebGLRenderer, type Camera, type Scene,
} from 'three';
import '../../../src/ui/theme.css';
import '../../../src/style.css';
import '../../../src/views/picture-frames.css';
import type { EnvironmentId, Gear, InputAction, VehicleId, VehicleTelemetry } from '../../../src/contracts';
import { createPreview, type PreviewDeps } from '../../../src/render/preview';
import type { SettingsSaveV1 } from '../../../src/runtime-types';
import { profiles } from '../../../src/vehicle/profiles';
import {
  createDefaultGraphicsSettings, DEFAULT_GRAPHICS_CAPABILITIES,
} from '../../../src/views/graphics-settings';
import { npcCarModels, scheduleForMode } from '../../../src/world/actor-schedules';
import { loadSceneAssets } from '../../../src/world/assets';
import type { Conditions } from '../../../src/world/weather/conditions';
import type { WorldElements } from '../../../src/world/world-elements';

// The app's own preview, standing in R at a place of the test's choosing, on a clock of its own (#164).

/** Every pole is this wide, and painted in a colour nothing else has. */
const POLE_WIDTH_M = 0.04;

export interface ReversingPlan {
  readonly environmentId: EnvironmentId;
  readonly vehicleId: VehicleId;
  readonly conditions: Conditions;
  readonly startAt?: { readonly x: number; readonly y?: number; readonly z: number; readonly yawRad: number };
  readonly startGear?: Gear;
  readonly settings?: Partial<SettingsSaveV1>;
  /** Without them the place is empty, so nothing but a pole is behind the car. */
  readonly worldElements?: WorldElements;
  readonly switches?: readonly InputAction[];
}

/** Draw calls of one frame, by the camera that drew it. */
export type DrawCalls = Readonly<Record<string, number>>;

interface Drive {
  /** Lets this much time pass, in frames of 1/60 s. Returns the most draw calls each camera had in one frame. */
  run(seconds: number): DrawCalls;
  /** Stands one pole behind the car, by its rear end and its middle line, and takes the last one away. */
  pole(rightM: number, behindM: number, heightM: number): void;
  /** Where the pole shows on the canvas: the middle of its painted pixels, in canvas pixels, and how many. */
  findPole(box: { x: number; y: number; width: number; height: number }): { x: number; top: number; bottom: number; pixels: number };
  /** How bright that part of the canvas is on average, from 0 to 255. */
  brightness(box: { x: number; y: number; width: number; height: number }): number;
  /** Where the dashboard shows the letter of the gear in use, in page pixels. */
  gearLetter(): { left: number; top: number; right: number; bottom: number };
  telemetry(): VehicleTelemetry;
  settings(change: Partial<SettingsSaveV1>): void;
  stopped(): string | null;
  /** What the app draws, and with what, for a fixture that measures something else (car-shadows.ts). */
  scene(): Scene;
  renderer(): WebGLRenderer;
  /** Every camera that has drawn the drive, by name. */
  cameras(): ReadonlyMap<string, Camera>;
}

async function open(plan: ReversingPlan): Promise<void> {
  const worldElements = plan.worldElements ?? { cars: false, pedestrians: false, obstacles: false };
  const { schedule } = scheduleForMode({ kind: 'sandbox', environmentId: plan.environmentId, worldElements });
  const sceneAssets = await loadSceneAssets(plan.environmentId, plan.vehicleId, new AbortController().signal,
    () => undefined, { npcModels: npcCarModels(schedule) });
  const stage = document.querySelector<HTMLElement>('#stage')!;
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  stage.replaceChildren(canvas);
  const profile = profiles[plan.vehicleId];

  let timeMs = 0;
  let next: ((time: number) => void) | null = null;
  let stopped: string | null = null;
  let telemetry!: VehicleTelemetry;
  let scene: Scene | null = null;
  let renderer!: WebGLRenderer;
  const cameras = new Map<string, Camera>();
  let calls: Record<string, number> = {};
  const deps: Partial<PreviewDeps> = {
    now: () => timeMs,
    requestFrame: (cb) => { next = cb; return 1; },
    cancelFrame: () => { next = null; },
    createRenderer: (element, antialias) => {
      renderer = new WebGLRenderer({ canvas: element, antialias });
      const render = renderer.render;
      renderer.render = (of: Scene, camera: Camera) => {
        scene ??= of;
        if (of === scene) cameras.set(camera.name, camera);
        const before = renderer.info.autoReset ? 0 : renderer.info.render.calls;
        render.call(renderer, of, camera);
        calls[camera.name] = renderer.info.render.calls - before;
      };
      return renderer;
    },
  };
  let settings: SettingsSaveV1 = {
    ...createDefaultGraphicsSettings(DEFAULT_GRAPHICS_CAPABILITIES), version: 1, volume: 0, muted: true,
    driverFovDeg: 60, inputSource: 'keyboard', cameraMode: 'driver', overhead: true, trajectory: false,
    reversingCamera: true, ...plan.settings,
  };
  const preview = createPreview(canvas, stage, {
    onPaused: (reason) => { stopped = `paused: ${reason}`; },
    onFault: (kind, error) => { stopped = `${kind}: ${String(error)}`; },
    onTelemetry: (now) => { telemetry = now; }, onSensors: () => undefined, onNotice: () => undefined,
    onLessonUpdate: () => undefined, onAttemptOutcome: () => undefined,
  }, {
    environmentId: plan.environmentId, vehicleId: plan.vehicleId, sceneAssets, conditions: plan.conditions,
    worldElements, startAt: plan.startAt, startGear: plan.startGear ?? 'R', source: 'keyboard', gamepadIndex: null,
    calibration: null, getGamepads: () => [], settings,
  }, deps, { kind: 'sandbox' });
  canvas.focus();
  if (!await preview.requestPointerLock() || !preview.resume()) throw new Error('the drive did not start');
  for (const action of plan.switches ?? []) preview.enqueue(action);

  const geometry = new BoxGeometry(1, 1, 1);
  const paint = new MeshBasicMaterial({ color: '#ff00ff', fog: false, toneMapped: false });
  let standing: Mesh | null = null;
  const run = (seconds: number): DrawCalls => {
    const most: Record<string, number> = {};
    for (let frame = 0; frame < Math.ceil(seconds * 60) && next && stopped === null; frame++) {
      timeMs += 1000 / 60;
      const tick: (time: number) => void = next;
      next = null;
      calls = {};
      tick(timeMs);
      for (const [camera, count] of Object.entries(calls)) most[camera] = Math.max(most[camera] ?? 0, count);
    }
    return most;
  };
  /** A part of the canvas as it is drawn, bottom row first. */
  const read = (box: { x: number; y: number; width: number; height: number }) => {
    // The canvas holds what was drawn only until the browser shows it.
    run(1 / 60);
    const gl = renderer.getContext();
    const ratio = canvas.width / canvas.clientWidth;
    const [width, height] = [Math.round(box.width * ratio), Math.round(box.height * ratio)];
    const data = new Uint8Array(width * height * 4);
    gl.readPixels(Math.round(box.x * ratio), Math.round(canvas.height - (box.y + box.height) * ratio), width, height,
      gl.RGBA, gl.UNSIGNED_BYTE, data);
    return { data, width, height, ratio };
  };
  window.reversing = {
    run,
    pole(rightM, behindM, heightM) {
      standing?.removeFromParent();
      const rear = profile.frontWeightFraction * profile.wheelbaseM + profile.rearOverhangM + behindM + POLE_WIDTH_M / 2;
      const { pose: { positionM: [x, y, z] }, headingRad } = telemetry;
      const cos = Math.cos(headingRad), sin = Math.sin(headingRad);
      standing = new Mesh(geometry, paint);
      standing.scale.set(POLE_WIDTH_M, heightM, POLE_WIDTH_M);
      standing.rotation.y = headingRad;
      standing.position.set(
        x + rightM * cos + rear * sin, y - profile.centerOfMassHeightM + heightM / 2, z - rightM * sin + rear * cos);
      scene!.add(standing);
    },
    findPole(box) {
      const { data, width, height, ratio } = read(box);
      let pixels = 0, lowest = height, highest = -1;
      const columns = new Map<number, { sum: number; count: number }>();
      for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
        const at = 4 * (row * width + column);
        if (data[at]! < 200 || data[at + 1]! > 90 || data[at + 2]! < 200) continue;
        pixels++;
        lowest = Math.min(lowest, row);
        highest = Math.max(highest, row);
        const seen = columns.get(row) ?? { sum: 0, count: 0 };
        columns.set(row, { sum: seen.sum + column + 0.5, count: seen.count + 1 });
      }
      const foot = columns.get(lowest) ?? { sum: Number.NaN, count: 1 };
      return {
        x: box.x + foot.sum / foot.count / ratio,
        bottom: box.y + box.height - lowest / ratio,
        top: box.y + box.height - (highest + 1) / ratio,
        pixels,
      };
    },
    brightness(box) {
      const { data, width, height } = read(box);
      let sum = 0;
      for (let at = 0; at < data.length; at += 4) sum += (data[at]! + data[at + 1]! + data[at + 2]!) / 3;
      return sum / (width * height);
    },
    gearLetter() {
      const letter = scene!.getObjectByName(`GearLamp${telemetry.gear}`)!;
      const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      letter.updateWorldMatrix(true, true);
      letter.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        const corners = (node as Mesh).geometry.getAttribute('position');
        for (let i = 0; i < corners.count; i++) {
          const { x, y } = new Vector3().fromBufferAttribute(corners, i).applyMatrix4(node.matrixWorld).project(cameras.get('driver-camera')!);
          const [left, top] = [(x + 1) / 2 * canvas.clientWidth, (1 - y) / 2 * canvas.clientHeight];
          box.left = Math.min(box.left, left); box.right = Math.max(box.right, left);
          box.top = Math.min(box.top, top); box.bottom = Math.max(box.bottom, top);
        }
      });
      return box;
    },
    telemetry: () => telemetry,
    settings(change) {
      settings = { ...settings, ...change };
      preview.updateSettings(settings);
    },
    stopped: () => stopped,
    scene: () => scene!,
    renderer: () => renderer,
    cameras: () => cameras,
  };
}

declare global {
  interface Window { reversing?: Drive; openReversing?: typeof open }
}
window.openReversing = open;
