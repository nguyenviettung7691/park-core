import {
  WebGLRenderer, type BufferGeometry, type Camera, type Material, type Mesh, type Object3D, type Scene,
  type WebGLRenderTarget,
} from 'three';
import type { EnvironmentId, InputAction, StageId, VehicleId } from '../../../src/contracts';
import { scenarios } from '../../../src/lessons/scenarios';
import { createPreview, type PreviewDeps, type PreviewSessionMode } from '../../../src/render/preview';
import type { SettingsSaveV1 } from '../../../src/runtime-types';
import {
  createDefaultGraphicsSettings, DEFAULT_GRAPHICS_CAPABILITIES, type GraphicsQuality,
} from '../../../src/views/graphics-settings';
import { npcCarModels, scheduleForMode } from '../../../src/world/actor-schedules';
import { loadSceneAssets } from '../../../src/world/assets';
import type { Conditions } from '../../../src/world/weather/conditions';
import { DEFAULT_WORLD_ELEMENTS } from '../../../src/world/world-elements';

// The app's own preview on a clock of its own, so a minute of traffic takes as long as its frames do.
// It lists what the graphics card first got to do after loading (#171, #195).

export interface FirstDrawsPlan {
  readonly environmentId: EnvironmentId;
  readonly vehicleId: VehicleId;
  readonly conditions: Conditions;
  /** Free drive without it. */
  readonly lesson?: StageId;
  /** Of the mirrors, the reversing camera and the 360° picture: `high` smooths the edges of the last two. */
  readonly pictures: GraphicsQuality;
  /** Simulated seconds. */
  readonly seconds: number;
}

export interface FirstDrawsReport {
  /** What the drive made the graphics card do for the first time: when, what, and for which object. */
  readonly late: readonly string[];
  /** Kinds of target that something was drawn into while loading, each with its number of programs. */
  readonly prepared: Readonly<Record<string, number>>;
  /** The most cars and walkers in the drive at once. */
  readonly mostActors: number;
  /** A bay to practise in was outlined (#204), which only happens in free drive. */
  readonly outlined: boolean;
  /** Every number of lights that lit the scene. */
  readonly lightCounts: readonly number[];
  /** Why the drive ended early, or null. */
  readonly stopped: string | null;
}

/** The longest frame the clock takes whole. */
const FRAME_S = 1 / 15;
/** Only every third is drawn: often enough to catch a blinking lamp, and software GL is slow (CI). */
const DRAWN_PER_S = 5;
/** What a learner can switch, one a second, over and over. The car stands still, in R. */
const SWITCHES: readonly InputAction[] = [
  { type: 'toggle-headlights' }, { type: 'toggle-hazard' }, { type: 'toggle-wipers' },
  { type: 'toggle-hazard' }, { type: 'set-indicator', indicator: 'left' }, { type: 'toggle-seatbelt' },
  { type: 'set-indicator', indicator: 'right' }, { type: 'set-indicator', indicator: 'off' },
  { type: 'toggle-seatbelt' }, { type: 'toggle-ignition' }, { type: 'toggle-ignition' },
];
/** In free drive the last marks a bay to practise in, then the next one (#204). */
const FREE_DRIVE_SWITCHES: readonly InputAction[] = [...SWITCHES, { type: 'acknowledge-step' }];
/** Starts with every extra view off, so that each first shows during the drive. */
const VIEWS: readonly Partial<SettingsSaveV1>[] = [
  { cameraMode: 'driver', overhead: false, reversingCamera: false, trajectory: false },
  { cameraMode: 'driver', overhead: true, reversingCamera: true, trajectory: false },
  { cameraMode: 'driver', overhead: true, reversingCamera: false, trajectory: true },
  { cameraMode: 'chase', overhead: true, reversingCamera: false, trajectory: true },
  { cameraMode: 'chase', overhead: false, reversingCamera: true, trajectory: true },
];

function pathOf(object: Object3D): string {
  const names: string[] = [];
  for (let node: Object3D | null = object; node?.parent; node = node.parent) names.unshift(node.name || node.type);
  return names.join('/');
}

/** Drivers may finish a program once for each of these: how a pixel is stored, and how many samples it has. */
function kindOf(target: WebGLRenderTarget | null): string {
  return target ? `${target.texture.colorSpace || 'linear'} picture, ${target.samples} samples` : 'the canvas';
}

async function run(plan: FirstDrawsPlan): Promise<FirstDrawsReport> {
  const stage = document.querySelector<HTMLElement>('#stage')!;
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  stage.replaceChildren(canvas);
  // First of all: the browser gives the lock only within 5 s of a gesture, and on a slow runner software GL needs
  // longer than that to build a drive.
  await canvas.requestPointerLock();
  const scenario = plan.lesson === undefined ? null : scenarios[plan.lesson];
  const environmentId = scenario?.environmentId ?? plan.environmentId;
  const switches = scenario ? SWITCHES : FREE_DRIVE_SWITCHES;
  const mode: PreviewSessionMode = scenario ? { kind: 'lesson', scenario } : { kind: 'sandbox' };
  const { schedule } = scheduleForMode(scenario
    ? { kind: 'lesson', scenario } : { kind: 'sandbox', environmentId, worldElements: DEFAULT_WORLD_ELEMENTS });
  const sceneAssets = await loadSceneAssets(environmentId, plan.vehicleId, new AbortController().signal,
    () => undefined, { npcModels: npcCarModels(schedule) });

  let timeMs = 0;
  let next: ((time: number) => void) | null = null;
  let stopped: string | null = null;
  let mostActors = 0;
  let outlined = false;
  let renderer!: WebGLRenderer;
  let scene: Scene | null = null;
  let loading = true;
  const late: string[] = [];
  const drawn = new Map<string, Set<number>>();
  const lightCounts = new Set<number>();
  const note = (what: string) => { if (!loading) late.push(`${(timeMs / 1000).toFixed(2)} s: ${what}`); };
  const deps: Partial<PreviewDeps> = {
    now: () => timeMs,
    requestFrame: (cb) => { next = cb; return 1; },
    cancelFrame: () => { next = null; },
    createRenderer: (element, antialias) => {
      renderer = new WebGLRenderer({ canvas: element, antialias });
      const draw = renderer.renderBufferDirect;
      renderer.renderBufferDirect = (camera: Camera, of: Scene, geometry: BufferGeometry, material: Material,
        object: Object3D, group: never) => {
        draw(camera, of, geometry, material, object, group);
        // An empty instanced mesh binds its program without drawing, which prepares nothing.
        if ((object as Mesh & { count?: number }).count === 0) return;
        // A program finishes in the driver when it first draws, long after `info.programs` counts it.
        const { currentProgram } = (renderer.properties.get(material) as { currentProgram: { id: number } });
        const kind = kindOf(renderer.getRenderTarget());
        const programs = drawn.get(kind) ?? new Set();
        drawn.set(kind, programs);
        if (programs.has(currentProgram.id)) return;
        programs.add(currentProgram.id);
        note(`program ${currentProgram.id} first draws into ${kind}, for ${pathOf(object)}`);
      };
      const render = renderer.render;
      renderer.render = (of: Scene, camera: Camera) => {
        // The first scene drawn is the drive; the others belong to the pictures over it.
        scene ??= of;
        render.call(renderer, of, camera);
      };
      return renderer;
    },
  };
  const settings: SettingsSaveV1 = {
    ...createDefaultGraphicsSettings(DEFAULT_GRAPHICS_CAPABILITIES), version: 1, volume: 0, muted: true,
    driverFovDeg: 60, inputSource: 'keyboard', cameraMode: 'driver', overhead: false, trajectory: false,
    mirrorQuality: plan.pictures, overheadQuality: plan.pictures, ...VIEWS[0],
    // Not a choice in the app, hence the cast. A little more, so that rounding never skips a frame.
    frameRateCap: (DRAWN_PER_S + 0.1) as SettingsSaveV1['frameRateCap'],
  };
  const preview = createPreview(canvas, stage, {
    onPaused: (reason) => { stopped = `paused: ${reason}`; },
    onFault: (kind, error) => { stopped = `${kind}: ${String(error)}`; },
    onTelemetry: () => undefined, onSensors: () => undefined, onNotice: () => undefined,
    onActors: (count) => { mostActors = Math.max(mostActors, count); },
    onLessonUpdate: () => undefined, onAttemptOutcome: ({ outcome }) => { stopped = `lesson ended: ${outcome}`; },
  }, {
    environmentId, vehicleId: plan.vehicleId, sceneAssets, conditions: plan.conditions,
    worldElements: DEFAULT_WORLD_ELEMENTS, startGear: 'R', source: 'keyboard', gamepadIndex: null, calibration: null,
    getGamepads: () => [], settings,
  }, deps, mode);
  try {
    canvas.focus();
    if (!await preview.requestPointerLock() || !preview.resume()) throw new Error('the drive did not start');
    loading = false;
    const prepared = Object.fromEntries([...drawn].map(([kind, programs]) => [kind, programs.size]));
    const counts = () => ({ programs: renderer.info.programs?.length ?? 0, ...renderer.info.memory });
    let before = counts();
    const frames = Math.ceil(plan.seconds / FRAME_S);
    const perSecond = Math.round(1 / FRAME_S);
    for (let frame = 0; frame < frames && next && stopped === null; frame++) {
      if (frame % perSecond === 0) {
        const second = frame / perSecond;
        preview.enqueue(switches[second % switches.length]!);
        preview.updateSettings({ ...settings, ...VIEWS[(second + 1) % VIEWS.length] });
        // Lets the page breathe, and the driver report a lost context.
        await new Promise((resolve) => { setTimeout(resolve); });
      }
      timeMs += FRAME_S * 1000;
      const tick: (time: number) => void = next;
      next = null;
      tick(timeMs);
      let lights = 0;
      (scene as Scene | null)?.traverseVisible((object) => {
        if ('isLight' in object) lights++;
        if (object.name === 'practice-target') outlined = true;
      });
      lightCounts.add(lights);
      const after = counts();
      for (const kind of ['programs', 'textures', 'geometries'] as const) {
        if (after[kind] > before[kind]) note(`${after[kind] - before[kind]} new ${kind}`);
      }
      before = after;
    }
    return { late, prepared, mostActors, outlined, lightCounts: [...lightCounts].sort((a, b) => a - b), stopped };
  } finally {
    preview.dispose();
  }
}

declare global {
  interface Window { firstDraws?: typeof run }
}
window.firstDraws = run;
