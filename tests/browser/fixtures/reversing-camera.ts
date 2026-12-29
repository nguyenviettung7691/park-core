import {
  BoxGeometry, Mesh, MeshBasicMaterial, Quaternion, Vector3, WebGLRenderer, type Camera, type Scene,
} from 'three';
import '../../../src/ui/theme.css';
import '../../../src/style.css';
import '../../../src/views/picture-frames.css';
import type { EnvironmentId, Gear, InputAction, VehicleId, VehicleTelemetry } from '../../../src/contracts';
import { createPreview, type PreviewDeps } from '../../../src/render/preview';
import type { SettingsSaveV1 } from '../../../src/runtime-types';
import { deriveVehicleAssetContract } from '../../../src/vehicle/asset-contract';
import { profiles } from '../../../src/vehicle/profiles';
import {
  createDefaultGraphicsSettings, DEFAULT_GRAPHICS_CAPABILITIES,
} from '../../../src/views/graphics-settings';
import { npcCarModels, scheduleForMode } from '../../../src/world/actor-schedules';
import { loadSceneAssets } from '../../../src/world/assets';
import type { Conditions } from '../../../src/world/weather/conditions';
import type { WorldElements } from '../../../src/world/world-elements';

// The app's own preview, standing in R at a place of the test's choosing, on a clock of its own (#164, #165).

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

/** A part of the canvas, in page pixels. */
export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

/** A painted block round the car: where its middle is, right of and behind the car's, and how wide and high it is. */
export interface Block { readonly rightM: number; readonly backM: number; readonly widthM: number; readonly heightM: number }

/** Draw calls of one frame, by the camera that drew it. */
export type DrawCalls = Readonly<Record<string, number>>;

interface Drive {
  /** Lets this much time pass, in frames of 1/60 s. Returns the most draw calls each camera had in one frame. */
  run(seconds: number): DrawCalls;
  /** Stands one pole behind the car, by its rear end and its middle line, and takes the last one away. */
  pole(rightM: number, behindM: number, heightM: number): void;
  /** Stands these blocks on the ground the tyres stand on, and takes the last ones away. */
  blocks(blocks: readonly Block[]): void;
  /** The middle and the edges of what shows painted in each box, in page pixels. All NaN where nothing does. */
  painted(boxes: readonly Box[]): { x: number; y: number; left: number; top: number; right: number; bottom: number }[];
  /** The edges of what changes in the box with these settings, in page pixels. The settings stay. */
  changed(box: Box, change: Partial<SettingsSaveV1>): { left: number; top: number; right: number; bottom: number };
  /** Where the pole shows on the canvas: the middle of its painted pixels, in canvas pixels, and how many. */
  findPole(box: { x: number; y: number; width: number; height: number }): { x: number; top: number; bottom: number; pixels: number };
  /** How bright that part of the canvas is on average, from 0 to 255. */
  brightness(box: { x: number; y: number; width: number; height: number }): number;
  /** Where the window shows these spots of the camera screen in the car, from 0 to 1 from its top left, in page pixels. */
  onScreen(spots: readonly (readonly [x: number, y: number])[]): { x: number; y: number }[];
  /** The colour of the canvas there, in page pixels: the average of 3 by 3 pixels, red, green and blue from 0 to 255. */
  colors(spots: readonly { readonly x: number; readonly y: number }[]): [number, number, number][];
  /** Moves the driver's seat from where it was built in: back and up are positive. */
  seat(foreAftM: number, heightM: number): void;
  /** What the learner can switch while driving. */
  act(action: InputAction): void;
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
  const stage = document.querySelector<HTMLElement>('#stage')!;
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  stage.replaceChildren(canvas);
  // First of all: the browser gives the lock only within 5 s of a gesture, and on a slow runner software GL needs
  // longer than that to build a drive.
  await canvas.requestPointerLock();
  const worldElements = plan.worldElements ?? { cars: false, pedestrians: false, obstacles: false };
  const { schedule } = scheduleForMode({ kind: 'sandbox', environmentId: plan.environmentId, worldElements });
  const sceneAssets = await loadSceneAssets(plan.environmentId, plan.vehicleId, new AbortController().signal,
    () => undefined, { npcModels: npcCarModels(schedule) });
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
  let blocks: Mesh[] = [];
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
  const read = (box: Box) => {
    // The canvas holds what was drawn only until the browser shows it.
    run(1 / 60);
    return readDrawn(box);
  };
  /** Reads the frame that `run` has just drawn: software GL takes a third of a second for one more. */
  const readDrawn = (box: Box) => {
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
    blocks(wanted) {
      for (const block of blocks) block.removeFromParent();
      const { positionM, rotation } = telemetry.pose;
      const turned = new Quaternion(...rotation);
      blocks = wanted.map(({ rightM, backM, widthM, heightM }) => {
        const block = new Mesh(geometry, paint);
        block.scale.set(widthM, heightM, widthM);
        block.quaternion.copy(turned);
        block.position.set(rightM, heightM / 2 - profile.centerOfMassHeightM, backM).applyQuaternion(turned)
          .add(new Vector3(...positionM));
        scene!.add(block);
        return block;
      });
    },
    painted(boxes) {
      run(1 / 60);
      return boxes.map((box) => {
        const { data, width, height, ratio } = readDrawn(box);
        let sumX = 0, sumY = 0, sum = 0;
        const edges = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
        for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
          const at = 4 * (row * width + column);
          // How much of the pixel is painted, more or less: the paint has no green and all else has.
          const weight = Math.min(data[at]!, data[at + 2]!) - data[at + 1]!;
          if (weight < 40) continue;
          const [x, y] = [box.x + column / ratio, box.y + box.height - (row + 1) / ratio];
          sumX += weight * (x + 0.5 / ratio);
          sumY += weight * (y + 0.5 / ratio);
          sum += weight;
          if (weight < 128) continue;
          edges.left = Math.min(edges.left, x); edges.right = Math.max(edges.right, x + 1 / ratio);
          edges.top = Math.min(edges.top, y); edges.bottom = Math.max(edges.bottom, y + 1 / ratio);
        }
        return { x: sumX / sum, y: sumY / sum, ...edges };
      });
    },
    changed(box, change) {
      const before = read(box).data;
      window.reversing!.settings(change);
      run(0.2);
      const { data, width, height, ratio } = read(box);
      const edges = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
        const at = 4 * (row * width + column);
        if ([0, 1, 2].every((i) => Math.abs(data[at + i]! - before[at + i]!) < 24)) continue;
        const [x, y] = [box.x + column / ratio, box.y + box.height - (row + 1) / ratio];
        edges.left = Math.min(edges.left, x); edges.right = Math.max(edges.right, x + 1 / ratio);
        edges.top = Math.min(edges.top, y); edges.bottom = Math.max(edges.bottom, y + 1 / ratio);
      }
      return edges;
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
    onScreen(spots) {
      const glass = scene!.getObjectByName('CameraScreen')!;
      const [halfW, halfH] = deriveVehicleAssetContract(profile).cameraScreen.halfSizeM;
      glass.updateWorldMatrix(true, false);
      return spots.map(([x, y]) => {
        const at = new Vector3((2 * x - 1) * halfW, (1 - 2 * y) * halfH, 0).applyMatrix4(glass.matrixWorld)
          .project(cameras.get('driver-camera')!);
        return { x: (at.x + 1) / 2 * canvas.clientWidth, y: (1 - at.y) / 2 * canvas.clientHeight };
      });
    },
    colors(spots) {
      run(1 / 60);
      const ratio = canvas.width / canvas.clientWidth;
      return spots.map(({ x, y }) => {
        const { data } = readDrawn({ x: x - 1.5 / ratio, y: y - 1.5 / ratio, width: 3 / ratio, height: 3 / ratio });
        const average = (channel: number) => {
          let sum = 0;
          for (let at = channel; at < data.length; at += 4) sum += data[at]!;
          return sum / (data.length / 4);
        };
        return [average(0), average(1), average(2)];
      });
    },
    seat(foreAftM, heightM) { preview.setSeatOffset({ foreAftM, heightM }); },
    act(action) { preview.enqueue(action); },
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
