// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as CANNON from 'cannon-es';
import {
  Box3, BoxGeometry, BufferGeometry, Color, Group, InstancedMesh, Light, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PerspectiveCamera, SpotLight, Vector3, Vector4,
  Matrix4,
} from 'three';
import * as ambienceModel from '../audio/ambience-model';
import * as clockModule from '../clock';
import { DEFAULT_WORLD_ELEMENTS, type WorldElements } from '../world/world-elements';
import { basement } from '../world/maps/basement';
import { CARPARK_FLOORS_Y } from '../world/maps/carpark';
import { mapLayouts } from '../world/maps/index';
import type { MapLayout } from '../world/maps/layout';
import { PROP_SPECS, propColliders } from '../world/props';
import * as actorsModule from '../world/actors';
import { emptyBays } from '../world/practice-bays';
import * as rigModule from '../vehicle/rig';
import * as actorsSceneModule from './actors-scene';
import * as rainSceneModule from './rain-scene';
import * as weatherSceneModule from './weather-scene';
import { collidersForEnvironment, collidersForScenario, createWorld } from '../world/colliders';
import { profiles } from '../vehicle/profiles';
import { calibrationForProfile } from '../input/profiles';
import { deriveGeometry } from '../vehicle/geometry';
import { SHIFT_STEP_S } from '../vehicle/rig';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import type { LookPose } from '../views/look';
import { lookPoseToward, mirrorCentres } from '../views/look-targets';
import { roundMirrorsInView } from '../world/round-mirror-sight';
import { buildPrototypeScene } from './prototype';
import { testGamepad } from '../test/gamepad';
import * as rumbleModule from '../haptics/rumble';
import { wheelStopTemplate } from '../test/vehicle-template';
import type { AttemptSummary, BodyPose, EnvironmentId, SensorReading } from '../contracts';
import { readPath } from '../lessons/attempt-path';
import { scenarios } from '../lessons/scenarios';
import type { SettingsSaveV1 } from '../runtime-types';
import { drivingNodes, RecordingContext } from '../test/fake-audio';
import { pedestrian, turnBackDetour } from '../world/actor-schedules';
import {
  createPreview as startPreview,
  PreviewStartError,
  type PrototypeOptions,
  type PreviewDeps,
  type PreviewEvents,
  type PreviewRenderer,
  type PreviewSessionMode,
} from './preview';

vi.mock('../haptics/rumble', async (importOriginal) => {
  const real = await importOriginal<typeof import('../haptics/rumble')>();
  return { ...real, createRumble: vi.fn(real.createRumble) };
});

const pointerLockDescriptor = Object.getOwnPropertyDescriptor(document, 'pointerLockElement');
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  if (pointerLockDescriptor) Object.defineProperty(document, 'pointerLockElement', pointerLockDescriptor);
  else Reflect.deleteProperty(document, 'pointerLockElement');
});

const CURB_TOUCH_X = 3.2;

const settings = {
  version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
  cameraMode: 'driver', overhead: false, trajectory: false,
  inputSource: 'keyboard', preset: 'high', resolutionScale: 1,
  frameRateCap: 'display', antialias: true,
  mirrorQuality: 'high', overheadQuality: 'high',
} as const;

function options(settingsOverride: PrototypeOptions['settings'] = settings) {
  const sceneAssets = buildPrototypeScene(
    profiles.sedan, collidersForEnvironment('garage'),
  ).assets;
  sceneAssets.vehicle.getObjectByName('chassis')!.name = 'Exterior';
  const markings = new Group();
  markings.name = 'ParkingMarkings';
  sceneAssets.environment.add(markings);
  sceneAssets.environment.add(wheelStopTemplate());
  // An empty stand-in for every prop template a map may place.
  for (const { template } of Object.values(PROP_SPECS)) {
    if (!template) continue;
    const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
    mesh.name = template;
    sceneAssets.environment.add(mesh);
  }
  sceneAssets.wheelNodes.forEach((wheel, index) => {
    wheel.name = ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'][index]!;
    sceneAssets.vehicle.add(wheel);
  });
  return {
    environmentId: 'garage' as const, vehicleId: 'sedan' as const,
    sceneAssets, source: 'keyboard' as const, gamepadIndex: null,
    calibration: null, getGamepads: () => [], settings: settingsOverride,
    conditions: { timeOfDay: 'noon', weather: 'clear' } as const,
    worldElements: DEFAULT_WORLD_ELEMENTS,
  };
}

function mapOptions<Id extends EnvironmentId>(environmentId: Id) {
  return { ...options(), environmentId };
}

/** Just short of the garage's north wall, square to it and 15 km/h towards it. */
function driveIntoWall(body: CANNON.Body) {
  body.position.x = -0.55;
  body.position.z = -23.415;
  body.quaternion.set(0, 0, 0, 1);
  body.velocity.set(0, 0, -15 / 3.6);
}

/** A low box half a metre ahead of a sedan at the garage's spawn, which faces +X. */
function obstacleAheadOfSpawn() {
  const obstacle = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC });
  obstacle.addShape(new CANNON.Box(new CANNON.Vec3(0.05, 0.2, 0.3)));
  obstacle.position.set(-15.135, 0.45, 7.5);
  return obstacle;
}

function gamepadOptions() {
  const pad = testGamepad();
  return {
    pad,
    options: {
      ...options(), source: 'gamepad' as const, gamepadIndex: 0, getGamepads: () => [pad],
      calibration: {
        version: 3, deviceId: 'wheel', steeringAxis: 0, steeringLeft: -1,
        steeringCenter: 0, steeringRight: 1,
        throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
        brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
        reverseButton: 4, driveButton: 5,
      } as const,
    },
  };
}

function createPreview(
  canvas: HTMLCanvasElement, container: HTMLElement,
  events: Parameters<typeof startPreview>[2], deps: Partial<PreviewDeps>, prototype: PrototypeOptions = options(),
) {
  const preview = startPreview(canvas, container, events, prototype, deps);
  canvas.focus();
  void preview.requestPointerLock();
  preview.resume();
  return preview;
}

/**
 * 60 fps frames from `start` ms with the current keys held, long enough for the stick to travel
 * any gear request (at most five gate moves). Returns the time of the last frame.
 */
function travelGate(f: { frame(t: number): void }, start: number): number {
  const n = Math.ceil(5 * SHIFT_STEP_S * 60);
  for (let i = 1; i <= n; i++) f.frame(start + i * 1000 / 60);
  return start + n * 1000 / 60;
}

/** Arrow presses that walk the gated stick from P, one keydown/keyup pair per gate move. */
const GATE_KEYS = {
  R: ['ArrowRight', 'ArrowDown', 'ArrowLeft'],
  D: ['ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowLeft'],
} as const;
function shiftTo(f: { key(code: string, type?: string): void }, gear: keyof typeof GATE_KEYS): void {
  for (const code of GATE_KEYS[gear]) { f.key(code); f.key(code, 'keyup'); }
}

function fixture() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const canvas = document.createElement('canvas');
  const container = document.createElement('div');
  canvas.tabIndex = 0;
  container.append(canvas);
  document.body.append(container);
  const world = createWorld();
  let width = 1280;
  let height = 720;
  let time = 0;
  let nextId = 0;
  let lockedElement: Element | null = null;
  const frames = new Map<number, (t: number) => void>();
  const renderTarget = { value: null as Parameters<PreviewRenderer['setRenderTarget']>[0] };
  const viewport = new Vector4(0, 0, width, height);
  const scissor = new Vector4(0, 0, width, height);
  const clearColor = new Color('#000000');
  let clearAlpha = 1;
  let scissorTest = false;
  const renderer = {
    render: vi.fn<PreviewRenderer['render']>(),
    compile: vi.fn(),
    setSize: vi.fn(),
    dispose: vi.fn(),
    forceContextLoss: vi.fn(),
    setRenderTarget: vi.fn((target: typeof renderTarget.value) => { renderTarget.value = target; }),
    getRenderTarget: vi.fn(() => renderTarget.value),
    setViewport: vi.fn((x: number, y: number, w: number, h: number) => viewport.set(x, y, w, h)),
    getViewport: vi.fn((target: Vector4) => target.copy(viewport)),
    setScissor: vi.fn((x: number, y: number, w: number, h: number) => scissor.set(x, y, w, h)),
    getScissor: vi.fn((target: Vector4) => target.copy(scissor)),
    setScissorTest: vi.fn((enabled: boolean) => { scissorTest = enabled; }),
    getScissorTest: vi.fn(() => scissorTest),
    setClearColor: vi.fn((color: string | number | Color, alpha = 1) => {
      clearColor.set(color); clearAlpha = alpha;
    }),
    getClearColor: vi.fn((target: Color) => target.copy(clearColor)),
    getClearAlpha: vi.fn(() => clearAlpha),
    clear: vi.fn(),
  };
  const events = {
    onPaused: vi.fn(), onFault: vi.fn(), onTelemetry: vi.fn(), onNotice: vi.fn(),
    onSensors: vi.fn(), onLessonUpdate: vi.fn(), onAttemptOutcome: vi.fn(),
    onMirrorOffsets: vi.fn(), onActors: vi.fn(), onViewSwitch: vi.fn(),
    onBayPractice: vi.fn<NonNullable<PreviewEvents['onBayPractice']>>(),
    onBayParked: vi.fn<NonNullable<PreviewEvents['onBayParked']>>(),
  };
  vi.spyOn(container, 'getBoundingClientRect').mockImplementation(() =>
    new DOMRect(0, 0, width, height));
  const deps: PreviewDeps = {
    now: () => time,
    requestFrame: (cb) => { frames.set(++nextId, cb); return nextId; },
    cancelFrame: (id) => { frames.delete(id); },
    createRenderer: vi.fn(() => renderer),
    createContext: vi.fn(() => ({ getExtension: () => null })),
    createWorld: () => world,
    requestPointerLock: vi.fn(() => {
      lockedElement = canvas;
      document.dispatchEvent(new Event('pointerlockchange'));
    }),
    exitPointerLock: vi.fn(() => { lockedElement = null; }),
  };
  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true, get: () => lockedElement,
  });
  return {
    canvas, container, renderer, events, deps, frames, world,
    setPointerLock(element: Element | null) {
      lockedElement = element;
      document.dispatchEvent(new Event('pointerlockchange'));
    },
    mouseMove(x: number, y: number) {
      const event = new MouseEvent('mousemove');
      Object.defineProperties(event, {
        movementX: { value: x }, movementY: { value: y },
      });
      document.dispatchEvent(event);
    },
    key(code: string, type = 'keydown') {
      canvas.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
    },
    setSize(w: number, h: number) { width = w; height = h; },
    setTime(t: number) { time = t; },
    frame(t = time + 8) {
      time = t;
      const entry = frames.entries().next().value;
      if (!entry) throw new Error('No frame scheduled');
      frames.delete(entry[0]);
      entry[1](t);
    },
  };
}

/** Stubs AudioContext with a recording fake whose master gain shows whether a proximity beep sounds. */
function stubCatchupAudio() {
  class CatchupAudioContext {
    state = 'suspended';
    currentTime = 0;
    destination = {};
    gain = {
      value: 0,
      setValueAtTime: vi.fn((value: number) => { this.gain.value = value; }),
      cancelScheduledValues: vi.fn(),
    };
    gainNode = { gain: this.gain, connect: vi.fn(), disconnect: vi.fn() };
    oscillator = {
      frequency: { value: 0, setValueAtTime: vi.fn() },
      type: 'sine',
      connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(),
    };
    nodes = drivingNodes(this);
    sampleRate = this.nodes.sampleRate;
    createGain = vi.fn(this.nodes.createGain);
    createOscillator = vi.fn(this.nodes.createOscillator);
    createBiquadFilter = this.nodes.createBiquadFilter;
    createBuffer = this.nodes.createBuffer;
    createBufferSource = this.nodes.createBufferSource;
    resume = vi.fn(async () => { this.state = 'running'; });
    suspend = vi.fn(async () => { this.state = 'suspended'; });
    close = vi.fn(async () => { this.state = 'closed'; });
    constructor() { contexts.push(this); }
  }
  const contexts: CatchupAudioContext[] = [];
  vi.stubGlobal('AudioContext', CatchupAudioContext);
  return contexts;
}

describe('driving soundscape in the preview', () => {
  const contexts: RecordingContext[] = [];
  class SoundscapeContext extends RecordingContext {
    constructor() { super(); contexts.push(this); }
  }
  afterEach(() => {
    contexts.length = 0;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function unlock(p: { unlockAudio(): void }) {
    vi.stubGlobal('AudioContext', SoundscapeContext);
    p.unlockAudio();
    await vi.waitFor(() => expect(contexts[0]?.state).toBe('running'));
    return contexts[0]!;
  }

  it('plays driving sounds once audio is unlocked', async () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    const context = await unlock(p);
    // Beep: first gain and oscillator. Driving: bus, engine, scrub gains and two engine oscillators.
    expect(context.oscillators.length).toBeGreaterThanOrEqual(3);
    f.key('KeyS'); shiftTo(f, 'D'); f.key('Space');
    f.frame(20);
    const t0 = travelGate(f, 20);
    f.key('KeyS', 'keyup'); f.key('KeyW');
    for (let i = 1; i <= 60; i++) f.frame(t0 + i * 1000 / 60);
    expect(context.gains[1]!.gain.value).toBeGreaterThan(0);
    expect(context.gains[2]!.gain.value).toBeGreaterThan(0);
    p.dispose();
  });

  it.each(['sedan', 'cuv'] as const)(
    'opens the car park\'s street sound up for a %s near an edge, on the ramp up and on the roof', async (vehicleId) => {
      const f = fixture();
      const { options: gamepad } = gamepadOptions();
      const p = startPreview(f.canvas, f.container, f.events, {
        ...gamepad, vehicleId, environmentId: 'carpark',
        worldElements: { pedestrians: false, cars: false, obstacles: false },
        conditions: { timeOfDay: 'noon', weather: 'clear' },
      }, f.deps);
      await unlock(p);
      // What the sound model is asked, and answers, inside the running soundscape.
      const heard: { nearOutside: number | undefined; covered: boolean; traffic: number; fans: number }[] = [];
      const real = ambienceModel.ambienceLevels;
      vi.spyOn(ambienceModel, 'ambienceLevels').mockImplementation((frame, out) => {
        const { traffic, fans } = real(frame, out);
        heard.push({ nearOutside: frame.nearOutside, covered: frame.covered, traffic, fans });
        return out;
      });
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
      let time = 0;
      const standAt = (x: number, floorY: number, z: number) => {
        body.position.set(x, floorY + profiles[vehicleId].centerOfMassHeightM, z);
        body.quaternion.set(0, 0, 0, 1);
        body.velocity.setZero();
        body.angularVelocity.setZero();
        heard.length = 0;
        f.frame(time += 20);
        f.frame(time += 20);
        return heard.at(-1)!;
      };
      const [ground, first, roof] = CARPARK_FLOORS_Y;
      const middle = standAt(9.7, ground, 0);
      expect(middle).toMatchObject({ covered: true, fans: 0 });
      expect(middle.nearOutside).toBeCloseTo(0, 2);
      expect(middle.traffic).toBeCloseTo(0.08, 2);
      const byTheEdge = standAt(-5.9, ground, 17.75);
      expect(byTheEdge.covered).toBe(true);
      expect(byTheEdge.nearOutside).toBeCloseTo(0.5, 2);
      expect(byTheEdge.traffic).toBeCloseTo(0.8 * 0.35, 2);
      const atTheRamp = standAt(-15.45, first, 13.2);
      expect(atTheRamp.covered).toBe(true);
      expect(atTheRamp.nearOutside).toBeCloseTo(0.75, 2);
      expect(standAt(9.7, roof, 0)).toEqual({ covered: false, nearOutside: 1, traffic: 0.8, fans: 0 });
      p.dispose();
    });

  it('applies the driving volume setting without touching the beep', async () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    const context = await unlock(p);
    expect(context.gains[1]!.gain.value).toBeCloseTo(0.5 * 0.6);
    const beep = context.gains[0]!.gain.value;
    p.updateSettings({ ...settings, drivingVolume: 0 } as Parameters<typeof p.updateSettings>[0]);
    expect(context.gains[1]!.gain.value).toBe(0);
    expect(context.gains[0]!.gain.value).toBe(beep);
    p.dispose();
  });

  it('plays an impact before a contact pause', async () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    const context = await unlock(p);
    vi.useFakeTimers();
    const sources = context.sources.length;
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    driveIntoWall(body);
    f.frame(100);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    expect(context.sources.length).toBeGreaterThan(sources);
    expect(context.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700);
    expect(context.suspend).toHaveBeenCalledOnce();
    p.dispose();
  });
});

describe('preview lifecycle', () => {
  it('uses the selected anti-aliasing setting for context and renderer creation', () => {
    const f = fixture();
    const previewOptions = options({ ...settings, antialias: false });
    const p = startPreview(f.canvas, f.container, f.events, previewOptions, f.deps);

    expect(f.deps.createContext).toHaveBeenCalledWith(f.canvas, false);
    expect(f.deps.createRenderer).toHaveBeenCalledWith(f.canvas, false);
    p.dispose();
  });

  it('drive start pre-compiles light variants before the first frame', () => {
    const f = fixture();
    const targetsAtCompile: unknown[] = [];
    f.renderer.compile.mockImplementation(() => {
      targetsAtCompile.push(f.renderer.getRenderTarget());
    });
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    expect(f.renderer.compile.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(targetsAtCompile.some((t) => t === null)).toBe(true);
    expect(targetsAtCompile.some((t) => t !== null)).toBe(true);
    expect(f.renderer.getRenderTarget()).toBeNull();
    const firstRender = f.renderer.render.mock.invocationCallOrder[0] ?? Infinity;
    expect(f.renderer.compile.mock.invocationCallOrder[0]).toBeLessThan(firstRender);
    p.dispose();
  });

  it('drive start draws everything once for every number of lights, on the canvas and in a target (#171)', () => {
    const f = fixture();
    const drawn = new Set<string>();
    const pictures: string[] = [];
    f.renderer.render.mockImplementation((scene, camera) => {
      if (camera.name.endsWith('-composite')) pictures.push(camera.name);
      if (camera.name) return;
      let lights = 0;
      let hidden = 0;
      scene.traverse((object) => {
        if (object instanceof SpotLight) lights += Number(object.visible);
        else if (!(object instanceof Light)) hidden += Number(!object.visible);
      });
      expect(hidden).toBe(0);
      drawn.add(`${lights} ${f.renderer.getRenderTarget() ? 'target' : 'canvas'}`);
    });
    const p = startPreview(f.canvas, f.container, f.events, options({ ...settings, overhead: false }), f.deps);
    // The learner's two headlights and the garage's three cars.
    expect([...drawn].sort()).toEqual([0, 1, 2, 3, 4, 5].flatMap((n) => [`${n} canvas`, `${n} target`]));
    // On the camera screen in the car, then as cards over the main view.
    expect(pictures).toEqual(['overhead-composite', 'reversing-composite', 'reversing-composite', 'overhead-composite']);
    expect(f.renderer.getRenderTarget()).toBeNull();
    p.dispose();
  });

  it('dev stats hook counts rendered frames and simulated seconds', () => {
    type Stats = { programs: number; npcBeams: number; frames: number; simulationS: number };
    const hook = () => (window as unknown as { __parkCoreRenderStats?: () => Stats }).__parkCoreRenderStats;
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    const start = hook()!();
    f.frame(20);
    f.frame(520);
    const after = hook()!();
    expect(after.frames - start.frames).toBeGreaterThanOrEqual(2);
    expect(after.simulationS).toBeGreaterThan(start.simulationS);
    p.dispose();
    expect(hook()).toBeUndefined();
  });

  it.each(['sandbox', 'lesson'] as const)('gives the traffic\'s beams the learner\'s car in free drive only: %s', (kind) => {
    const f = fixture();
    const config = options();
    const updates: unknown[][] = [];
    const createScene = actorsSceneModule.createActorsScene;
    vi.spyOn(actorsSceneModule, 'createActorsScene').mockImplementation((...args) => {
      const scene = createScene(...args);
      return { ...scene, update: (...given) => { updates.push(given); scene.update(...given); } };
    });
    const p = kind === 'sandbox'
      ? startPreview(f.canvas, f.container, f.events, config, f.deps, { kind })
      : startPreview(f.canvas, f.container, f.events, config, f.deps, { kind, scenario: scenarios[1] });
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(20);
    f.frame(520);
    expect(updates.length).toBeGreaterThan(1);
    expect(updates.at(-1)![4]).toEqual(kind === 'sandbox'
      ? { root: config.sceneAssets.vehicle, lengthM: profiles.sedan.bodySizeM[2] } : undefined);
    p.dispose();
  });

  it('disposes the loaded visual assets exactly once when the preview closes', () => {
    const f = fixture();
    const previewOptions = options();
    const disposeAssets = vi.spyOn(previewOptions.sceneAssets, 'dispose');
    const p = startPreview(f.canvas, f.container, f.events, previewOptions, f.deps);

    p.dispose();
    p.dispose();

    expect(disposeAssets).toHaveBeenCalledOnce();
  });

  it('coalesces audio warnings during a catch-up frame so a beep is not cancelled immediately', async () => {
    const contexts = stubCatchupAudio();
    const f = fixture();
    f.world.addBody(obstacleAheadOfSpawn());
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    p.unlockAudio();
    await vi.waitFor(() => expect(contexts[0]?.state).toBe('running'));
    f.frame(100);

    expect(f.events.onSensors.mock.calls.at(-1)?.[0].readings
      .some((reading: SensorReading) => reading.band === 'red')).toBe(true);
    expect(contexts[0]!.gain.value).toBeGreaterThan(0);
    p.dispose();
  });

  it('silences proximity tones while sensors are off and resumes them when back on', async () => {
    const contexts = stubCatchupAudio();
    const f = fixture();
    f.world.addBody(obstacleAheadOfSpawn());
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    p.unlockAudio();
    await vi.waitFor(() => expect(contexts[0]?.state).toBe('running'));
    f.frame(100);
    expect(f.events.onSensors.mock.calls.at(-1)?.[0].readings
      .some((reading: SensorReading) => reading.band === 'red')).toBe(true);
    expect(contexts[0]!.gain.value).toBeGreaterThan(0);
    // Turning sensors off mid-warning must stop a tone already sounding, not freeze it on.
    p.updateSettings({ ...settings, sensors: false });
    f.frame(200);
    expect(contexts[0]!.gain.value).toBe(0);
    f.frame(300);
    expect(contexts[0]!.gain.value).toBe(0);
    p.updateSettings({ ...settings, sensors: true });
    f.frame(400);
    expect(contexts[0]!.gain.value).toBeGreaterThan(0);
    p.dispose();
  });

  it('creates a settled paused preview and only runs after a successful explicit resume', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    expect(f.frames.size).toBe(0);
    expect(f.renderer.render.mock.calls.some(([, camera]) => camera.name === 'driver-camera')).toBe(true);
    f.canvas.focus();
    expect(p.resume()).toBe(false);
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    expect(p.resume()).toBe(false);
    p.pause();
    expect(f.frames.size).toBe(0);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    expect(p.resume()).toBe(false);
    p.dispose();
  });

  it('moves the real rig only from focused input and publishes actual telemetry', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.key('KeyS'); shiftTo(f, 'D'); f.key('Space');
    f.frame(20);
    const t0 = travelGate(f, 20);
    const published = f.events.onTelemetry.mock.calls.length;
    f.key('KeyS', 'keyup'); f.key('KeyW');
    for (let i = 1; i <= 120; i++) f.frame(t0 + i * 1000 / 60);
    const telemetry = f.events.onTelemetry.mock.lastCall?.[0];
    expect(telemetry.gear).toBe('D');
    expect(telemetry.parkingBrake).toBe(false);
    expect(telemetry.signedSpeedMps).toBeGreaterThan(0.1);
    expect(telemetry.pose.positionM[0]).toBeGreaterThan(-17.7);
    expect(f.events.onTelemetry.mock.calls.length - published).toBeLessThanOrEqual(41);
    p.dispose();
  });

  it('publishes real sensor snapshots at no more than 20 Hz of simulation time', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    for (let i = 1; i <= 120; i++) f.frame(i * 1000 / 60);
    const snapshots = f.events.onSensors.mock.calls.map(([value]) => value);

    expect(snapshots.length).toBeGreaterThan(0);
    expect(snapshots.length).toBeLessThanOrEqual(41);
    expect(snapshots.every(({ readings }) => readings.length === 10)).toBe(true);
    for (let i = 1; i < snapshots.length; i++) {
      expect(snapshots[i]!.sampledAtS - snapshots[i - 1]!.sampledAtS)
        .toBeGreaterThanOrEqual(0.05 - 1e-9);
    }
    p.dispose();
  });

  it('starts audio only when explicitly unlocked and suspends and disposes with the preview', async () => {
    const contexts: {
      state: string;
      gain: { value: number; setValueAtTime(value: number): void; cancelScheduledValues(): void };
      oscillator: {
        frequency: { setValueAtTime(value: number): void };
        connect(): void; start(): void; stop(): void; disconnect(): void;
      };
      suspend: ReturnType<typeof vi.fn>;
      close: ReturnType<typeof vi.fn>;
    }[] = [];
    class TestAudioContext {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      gain = {
        value: 0,
        setValueAtTime: vi.fn((value: number) => { this.gain.value = value; }),
        cancelScheduledValues: vi.fn(),
      };
      oscillator = {
        frequency: { setValueAtTime: vi.fn() },
        connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(),
      };
      gainNode = { gain: this.gain, connect: vi.fn(), disconnect: vi.fn() };
      suspend = vi.fn(async () => { this.state = 'suspended'; });
      close = vi.fn(async () => { this.state = 'closed'; });
      constructor() { contexts.push(this); }
      nodes = drivingNodes(this);
      sampleRate = this.nodes.sampleRate;
      createOscillator = this.nodes.createOscillator;
      createGain = this.nodes.createGain;
      createBiquadFilter = this.nodes.createBiquadFilter;
      createBuffer = this.nodes.createBuffer;
      createBufferSource = this.nodes.createBufferSource;
      resume = vi.fn(async () => { this.state = 'running'; });
    }
    vi.stubGlobal('AudioContext', TestAudioContext);
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    expect(contexts).toHaveLength(0);
    p.unlockAudio();
    await Promise.resolve();
    expect(contexts).toHaveLength(1);
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    p.pause();
    // Driving sounds fade for a few tens of milliseconds before the context suspends.
    await vi.waitFor(() => expect(contexts[0]!.suspend).toHaveBeenCalledOnce());
    p.dispose();
    expect(contexts[0]!.close).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('keeps sensor warnings available when audio is unavailable', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    p.unlockAudio();
    await vi.waitFor(() => expect(f.events.onNotice).toHaveBeenCalledWith('audioUnavailable'));
    expect(f.events.onFault).not.toHaveBeenCalled();
    p.dispose();
  });

  it('routes unexpected audio unlock failures through the preview fault path', async () => {
    const failure = new Error('Audio initialization failed');
    class FailedAudioContext {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      private readonly driving = new RecordingContext();
      sampleRate = this.driving.sampleRate;
      createBiquadFilter() { return this.driving.createBiquadFilter(); }
      createBuffer(channels: number, length: number, sampleRate: number) {
        return this.driving.createBuffer(channels, length, sampleRate);
      }
      createBufferSource() { return this.driving.createBufferSource(); }
      createOscillator() {
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(),
        };
      }
      createGain() {
        return this.driving.createGain();
      }
      resume() { return Promise.reject(failure); }
      suspend() { return Promise.resolve(); }
      close() { return Promise.resolve(); }
    }
    vi.stubGlobal('AudioContext', FailedAudioContext);
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    p.unlockAudio();
    await vi.waitFor(() => expect(f.events.onFault)
      .toHaveBeenCalledWith('runtime-error', failure));
    p.dispose();
  });

  it('retains gear actions through a zero-step frame and consumes them once', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.key('KeyS'); shiftTo(f, 'R');
    f.frame(1);
    f.frame(20);
    const t0 = travelGate(f, 20);
    f.key('KeyS', 'keyup');
    f.frame(t0 + 50);
    expect(f.events.onTelemetry.mock.lastCall?.[0].gear).toBe('R');
    expect(f.events.onNotice).not.toHaveBeenCalledWith('gearRejected');
    p.dispose();
  });

  it('cancels gear travel on pause so resuming does not reject a stale step', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.key('KeyS');
    p.enqueue({ type: 'request-gear', gear: 'D' });
    f.frame(20);
    const reached = f.events.onTelemetry.mock.lastCall?.[0].shifter;
    expect(reached).toEqual({ row: 0, seated: false });
    p.pause();
    f.key('KeyS', 'keyup');
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const t0 = travelGate(f, 40);
    f.frame(t0 + 50);
    expect(f.events.onNotice).not.toHaveBeenCalledWith('gearRejected');
    expect(f.events.onTelemetry.mock.lastCall?.[0].shifter).toEqual(reached);
    p.dispose();
  });

  it('clears pending actions and blocks held keyboard controls on resume', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.key('KeyS'); shiftTo(f, 'R'); f.frame(1);
    p.pause();
    f.setPointerLock(f.canvas);
    expect(p.resume()).toBe(false);
    expect(f.events.onNotice).toHaveBeenLastCalledWith('keysNotReleased');
    expect(f.deps.exitPointerLock).toHaveBeenCalledTimes(2);
    expect(document.pointerLockElement).toBe(null);
    f.key('KeyS', 'keyup');
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(60);
    expect(f.events.onTelemetry.mock.lastCall?.[0].gear).toBe('P');
    expect(() => p.selectSource('gamepad', 0)).toThrow();
    p.dispose();
  });

  it('stops at a real chassis contact and never resumes through the barrier', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    driveIntoWall(body);
    f.frame(100);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    expect(f.events.onNotice).toHaveBeenCalledWith('contactStop');
    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
    expect(f.frames.size).toBe(0);
    expect(p.resume()).toBe(false);
    p.dispose();
    expect(f.world.bodies).toHaveLength(0);
  });

  describe('curb tyre touch', () => {
    function touchCurb(f: ReturnType<typeof fixture>, mode: Parameters<typeof startPreview>[5]) {
      const p = startPreview(
        f.canvas, f.container, f.events, mapOptions('roadside'),
        f.deps, mode,
      );
      f.canvas.focus();
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
      body.position.x = CURB_TOUCH_X;
      body.position.z = 0;
      body.velocity.setZero();
      f.frame(100);
      return p;
    }

    it('warns without pausing in sandbox mode', () => {
      const f = fixture();
      const p = touchCurb(f, { kind: 'sandbox' });
      expect(f.events.onNotice).toHaveBeenCalledWith('curbTouchWarning');
      expect(f.events.onNotice).not.toHaveBeenCalledWith('contactStop');
      expect(f.events.onPaused).not.toHaveBeenCalled();
      p.dispose();
    });

    /** Car square to the right curb with the front tyres already up its face (none -> climbing). */
    function mountCurb(f: ReturnType<typeof fixture>, mode: Parameters<typeof startPreview>[5]) {
      const p = startPreview(
        f.canvas, f.container, f.events, mapOptions('roadside'),
        f.deps, mode,
      );
      f.canvas.focus();
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
      const front = -deriveGeometry(profiles.sedan).frontAxleZ;
      body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), -Math.PI / 2);
      body.position.x = 4.05 - 0.1 - front;
      body.position.z = 0;
      body.velocity.setZero();
      body.angularVelocity.setZero();
      f.frame(20);
      return p;
    }

    it('warns in sandbox mode when a tyre goes straight to climbing', () => {
      const f = fixture();
      const p = mountCurb(f, { kind: 'sandbox' });
      expect(f.events.onNotice).toHaveBeenCalledWith('curbTouchWarning');
      p.dispose();
    });

    it('fails the lesson without a curb warning when a tyre goes straight to climbing', () => {
      const f = fixture();
      const p = mountCurb(f, { kind: 'lesson', scenario: scenarios[4]! });
      expect(f.events.onAttemptOutcome).toHaveBeenCalled();
      expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({
        outcome: 'fail', failureReason: 'curb-contact', obstacleId: 'roadside-curb-right',
        curbTouches: 1,
      });
      expect(f.events.onNotice).not.toHaveBeenCalledWith('curbTouchWarning');
      p.dispose();
    });

    it('warns without failing the lesson', () => {
      const f = fixture();
      const p = touchCurb(f, { kind: 'lesson', scenario: scenarios[4]! });
      expect(f.events.onNotice).toHaveBeenCalledWith('curbTouchWarning');
      expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
      p.dispose();
    });

    it('plays the impact that ends a lesson attempt before audio suspends', async () => {
      const contexts: RecordingContext[] = [];
      vi.stubGlobal('AudioContext', class extends RecordingContext {
        constructor() { super(); contexts.push(this); }
      });
      try {
        const f = fixture();
        const p = startPreview(
          f.canvas, f.container, f.events, options(), f.deps,
          { kind: 'lesson', scenario: scenarios[1]! },
        );
        p.unlockAudio();
        await vi.waitFor(() => expect(contexts[0]?.state).toBe('running'));
        const context = contexts[0]!;
        f.canvas.focus();
        void p.requestPointerLock();
        expect(p.resume()).toBe(true);
        vi.useFakeTimers();
        const sources = context.sources.length;
        const filters = context.filters.length;
        // Drive into the stage 1 parked car (front face at z = -2.8): a collision ends the attempt.
        const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
        body.position.set(-3.4, body.position.y, -0.5);
        body.quaternion.set(0, 0, 0, 1);
        body.velocity.set(0, 0, -4);
        for (let i = 0; i < 60 && !f.events.onAttemptOutcome.mock.calls.length; i++) f.frame();
        expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({
          outcome: 'fail', failureReason: 'collision',
        });
        expect(context.sources.length).toBeGreaterThan(sources);
        // The impact burst is the only lowpass one-shot with a cutoff of 400 Hz or more.
        expect(context.filters.slice(filters).some((filter) => filter.type === 'lowpass' &&
          filter.frequency.setValueAtTime.mock.calls.some(([hz]) => hz >= 400))).toBe(true);
        expect(context.suspend).not.toHaveBeenCalled();
        vi.advanceTimersByTime(700);
        expect(context.suspend).toHaveBeenCalledOnce();
        p.dispose();
      } finally {
        vi.useRealTimers();
        vi.unstubAllGlobals();
      }
    });

    it('reports the curb touch in the attempt summary', () => {
      const f = fixture();
      const p = touchCurb(f, { kind: 'lesson', scenario: scenarios[4]! });
      expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
      // End the attempt: put the car into a shop front at x = 8 (a chassis collision).
      const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
      body.position.x = 7.4;
      body.position.z = -4;
      body.velocity.setZero();
      for (let i = 0; i < 60 && !f.events.onAttemptOutcome.mock.calls.length; i++) f.frame();
      expect(f.events.onAttemptOutcome).toHaveBeenCalledOnce();
      expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({
        outcome: 'fail', failureReason: 'collision', curbTouches: 1,
        obstacleId: expect.stringMatching(/^roadside-block-w/),
      });
      p.dispose();
    });
  });

  it('starts each lesson at its authored vehicle spawn', () => {
    const f = fixture();
    const scenario = scenarios[1]!;
    const p = startPreview(
      f.canvas, f.container, f.events, { ...options(), environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;

    expect(body.position.x).toBeCloseTo(scenario.spawnByVehicle.sedan.positionM[0], 5);
    expect(body.position.z).toBeCloseTo(scenario.spawnByVehicle.sedan.positionM[2], 5);

    p.dispose();
  });

  it.each(['sandbox', 'lesson'] as const)('keeps only appropriate bay markings in %s', (kind) => {
    const f = fixture();
    const config = options();
    const p = startPreview(f.canvas, f.container, f.events, config, f.deps,
      kind === 'lesson' ? { kind, scenario: scenarios[1] } : { kind });
    expect(config.sceneAssets.environment.getObjectByName('ParkingMarkings')!.visible).toBe(kind === 'sandbox');
    const scene = config.sceneAssets.vehicle.parent!;
    if (kind === 'lesson') {
      expect(scene.getObjectByName('lesson-target')!.visible).toBe(true);
      expect(scene.getObjectByName('lesson-current-step')!.visible).toBe(true);
    }
    p.dispose();
  });

  it('shows what stands only in lessons, or only in free drive, in that mode alone', () => {
    const f = fixture();
    const config = options();
    const only = ['LessonOnly', 'FreeDriveOnly'].map((name) => {
      const node = new Group();
      node.name = name;
      config.sceneAssets.environment.add(node);
      return node;
    });
    // The same scene goes from one mode to the other and back.
    for (const mode of [{ kind: 'sandbox' }, { kind: 'lesson', scenario: scenarios[1]! }, { kind: 'sandbox' }] as const) {
      const p = startPreview(f.canvas, f.container, f.events, config, f.deps, mode);
      expect(only.map(({ visible }) => visible), mode.kind).toEqual([mode.kind === 'lesson', mode.kind === 'sandbox']);
      p.dispose();
    }
  });

  it.each([3, 5] as const)('keeps the map markings for lesson %i on a map environment', (stageId) => {
    const f = fixture();
    const scenario = scenarios[stageId]!;
    const config = mapOptions(scenario.environmentId);
    const p = startPreview(f.canvas, f.container, f.events, config, f.deps, { kind: 'lesson', scenario });
    expect(config.sceneAssets.environment.getObjectByName('ParkingMarkings')!.visible).toBe(true);
    p.dispose();
  });

  /** Stands a hand-built layout in for the garage while `run` builds and drives a preview. */
  function withGarageLayout(layout: Partial<MapLayout>, run: () => void) {
    const layouts = mapLayouts as Record<'garage', MapLayout>;
    const basement = layouts.garage;
    layouts.garage = {
      id: 'garage', solids: [], props: [], spawn: { x: 0, z: 4, yawRad: 0 }, route: [],
      parkingSpots: [], ...layout,
    };
    try { run(); } finally { layouts.garage = basement; }
  }

  it('hides own-bay maps\' markings and free-drive-only props in a lesson', () => {
    const config = options();
    // Without its template, drawing this motorbike would fail to start.
    config.sceneAssets.environment.getObjectByName(PROP_SPECS.motorbike.template!)!.removeFromParent();
    withGarageLayout({
      ownLessonBays: true,
      props: [{ id: 'garage-prop-m1', kind: 'motorbike', x: 6, z: 6, yawRad: 0, freeDriveOnly: true }],
    }, () => {
      const f = fixture();
      const p = startPreview(f.canvas, f.container, f.events, config, f.deps,
        { kind: 'lesson', scenario: scenarios[1]! });
      expect(config.sceneAssets.environment.getObjectByName('ParkingMarkings')!.visible).toBe(false);
      p.dispose();
    });
  });

  // The boundary ends the street on the left half, an ordinary wall on the right half.
  it.each([
    [-7, ['contact', 'map-end'], 'contactStopMapEnd'],
    [7, ['contact'], 'contactStop'],
  ] as const)('names what a free drive hit at x = %i', (x, paused, notice) => {
    withGarageLayout({
      solids: [{ id: 'garage-wall', kind: 'obstacle', art: 'wall', centerM: [7.5, 2.8, -14.8],
        halfExtentsM: [7.5, 2.8, 0.2], yawRad: 0 }],
      boundaries: [{ id: 'garage-map-end', centerM: [-7.5, 2.8, -14.8],
        halfExtentsM: [7.5, 2.8, 0.2] }],
    }, () => {
      const f = fixture();
      const p = createPreview(f.canvas, f.container, f.events, f.deps);
      const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
      body.position.x = x;
      body.position.z = -12.415;
      body.velocity.z = -15 / 3.6;
      f.frame(100);
      expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith(...paused);
      expect(f.events.onNotice).toHaveBeenCalledWith(notice);
      expect(p.resume()).toBe(false);
      p.dispose();
    });
  });

  it('fails a lesson on mapped chassis contact before advancing its checkpoint', () => {
    const f = fixture();
    const scenario = scenarios[1]!;
    const p = startPreview(
      f.canvas, f.container, f.events, { ...options(), environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    body.position.set(-3.4, body.position.y, -5);
    body.velocity.setZero();

    f.frame(100);

    expect(f.events.onAttemptOutcome).toHaveBeenCalledOnce();
    expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({
      stageId: 1,
      outcome: 'fail',
      failureReason: 'collision',
      obstacleId: 'stage1-parked-left',
    });
    expect(f.events.onLessonUpdate).not.toHaveBeenCalled();
    expect(f.frames.size).toBe(0);
    p.dispose();
    expect(f.world.bodies).toHaveLength(0);
  });

  it('hands over where the car went in a lesson, and where it failed (#205)', () => {
    const f = fixture();
    const scenario = scenarios[1]!;
    const p = startPreview(
      f.canvas, f.container, f.events, { ...options(), environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    // Level with the parked car on the left, whose front is at z = -2.8: rolling at it for about two metres.
    body.position.set(-3.4, body.position.y, 1.3);
    for (let i = 0; i < 180 && !f.events.onAttemptOutcome.mock.calls.length; i++) {
      body.velocity.z = -2;
      f.frame();
    }
    const summary = f.events.onAttemptOutcome.mock.lastCall![0] as AttemptSummary;
    expect(summary).toMatchObject({ outcome: 'fail', failureReason: 'collision', obstacleId: 'stage1-parked-left' });

    const { bay, moments, ways, place } = readPath(summary.path!);
    expect(bay).toMatchObject({ centerM: [0, 0, -5], halfWidthM: 1.5, halfLengthM: 3 });
    expect(moments[0]!.zM).toBeCloseTo(1.3, 0);
    expect(moments.at(-1)!.zM).toBeCloseTo(-2.8 + 2.115, 1);
    expect(moments.at(-1)!.atS).toBeCloseTo(summary.elapsedSimulationS, 1);
    expect(moments.length).toBeGreaterThan(4);
    expect(new Set(ways.slice(1))).toEqual(new Set(['forward']));
    expect(place!.xM).toBeCloseTo(-3.4, 1);
    expect(place!.zM).toBeCloseTo(-2.8, 1);
    p.dispose();
  });

  it('gives a same-step collision precedence over completed parking dwell', () => {
    const f = fixture();
    const base = scenarios[1]!;
    const scenario = {
      ...base,
      obstacles: [
        ...base.obstacles,
        {
          id: 'target-contact',
          kind: 'obstacle' as const,
          centerM: [0, 3.5, -5] as const,
          halfExtentsM: [1, 0.3, 2] as const,
          yawRad: 0,
        },
      ],
    };
    const p = startPreview(
      f.canvas, f.container, f.events, { ...options(), environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const vehicle = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    vehicle.position.set(0, vehicle.position.y, -5);
    vehicle.velocity.setZero();
    vehicle.angularVelocity.setZero();
    for (let step = 1; step <= 239; step++) {
      f.frame(step * 1000 / 120);
    }
    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();

    const obstacle = f.world.bodies.find((candidate) =>
      candidate.type === CANNON.Body.STATIC
      && candidate.position.x === 0
      && candidate.position.y === 3.5
      && candidate.position.z === -5);
    expect(obstacle).toBeDefined();
    if (!obstacle) {
      p.dispose();
      return;
    }
    obstacle.position.y = 0.8;
    obstacle.aabbNeedsUpdate = true;
    f.frame(2000);

    expect(f.events.onAttemptOutcome).toHaveBeenCalledOnce();
    expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({
      outcome: 'fail',
      failureReason: 'collision',
      obstacleId: 'target-contact',
    });
    expect(f.frames.size).toBe(0);
    p.dispose();
  });

  it('updates lesson visuals in the shared renderer loop only when the visible step changes', () => {
    const f = fixture();
    const base = scenarios[1]!;
    const scenario = {
      ...base,
      steps: [{
        ...base.steps[0]!,
        id: 'confirm-stop',
        required: [{ kind: 'acknowledgement' as const }],
        alternativeRegionId: null,
      }],
    };
    const p = startPreview(
      f.canvas, f.container, f.events, { ...options(), environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    f.canvas.focus();
    void p.requestPointerLock();
    f.renderer.render.mockClear();
    expect(p.resume()).toBe(true);
    p.enqueue({ type: 'acknowledge-step' });

    f.frame(20);
    f.frame(40);

    expect(f.events.onLessonUpdate).toHaveBeenCalledOnce();
    expect(f.events.onLessonUpdate.mock.lastCall?.[0]).toMatchObject({
      stageId: 1,
      stepIndex: 1,
      acknowledgedStepIds: ['confirm-stop'],
    });
    expect(f.deps.createRenderer).toHaveBeenCalledOnce();
    expect(f.frames.size).toBe(1);
    const scene = f.renderer.render.mock.calls[0]![0];
    expect(f.renderer.render.mock.calls.every(([rendered]) => rendered === scene)).toBe(true);
    p.dispose();
  });

  it('does not count focus-loss wall time toward lesson parking dwell', () => {
    const f = fixture();
    const scenario = { ...scenarios[1]!, steps: [] };
    const p = startPreview(
      f.canvas, f.container, f.events, { ...options(), environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    p.enqueue({ type: 'toggle-ignition' });
    const vehicle = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    vehicle.position.set(0, vehicle.position.y, -5);
    vehicle.velocity.setZero();
    vehicle.angularVelocity.setZero();
    for (let step = 1; step <= 120; step++) f.frame(step * 1000 / 120);
    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();

    f.key('KeyS');
    f.frame(1010);
    window.dispatchEvent(new Event('blur'));
    expect(f.events.onPaused).toHaveBeenLastCalledWith('focus');
    f.setTime(60_000);
    window.dispatchEvent(new Event('focus'));
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.canvas.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyS', repeat: true, bubbles: true,
    }));
    f.frame(60_010);

    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
    expect(f.events.onTelemetry.mock.lastCall?.[0].brake).toBe(0);
    expect(f.frames.size).toBe(1);
    for (let step = 1; step <= 120 && !f.events.onAttemptOutcome.mock.calls.length; step++) {
      f.frame(60_010 + step * 1000 / 120);
    }
    expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({
      outcome: 'success',
      failureReason: null,
    });
    p.dispose();
  });

  it('parks only with the engine off and every lesson step done (#100 review)', () => {
    const f = fixture();
    const base = scenarios[1]!;
    const scenario = {
      ...base,
      steps: [{
        ...base.steps[0]!,
        id: 'buckle-up',
        required: [{ kind: 'seatbelt' as const, buckled: true }],
        alternativeRegionId: null,
      }],
    };
    const p = startPreview(
      f.canvas, f.container, f.events, { ...options(), environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const vehicle = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    vehicle.position.set(0, vehicle.position.y, -5);
    vehicle.velocity.setZero();
    vehicle.angularVelocity.setZero();
    // Engine still running: the two seconds never start, however long the car sits parked.
    for (let step = 1; step <= 360; step++) f.frame(step * 1000 / 120);
    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
    // Engine off but the belt step is not done: still no success.
    p.enqueue({ type: 'toggle-ignition' });
    for (let step = 361; step <= 720; step++) f.frame(step * 1000 / 120);
    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
    // Finishing the last step lets the parked car pass.
    p.enqueue({ type: 'toggle-seatbelt' });
    for (let step = 721; step <= 960 && !f.events.onAttemptOutcome.mock.calls.length; step++) {
      f.frame(step * 1000 / 120);
    }
    expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({ outcome: 'success' });
    p.dispose();
  });

  it('tells what stops a parked car from finishing, once per change (#139)', () => {
    const f = fixture();
    const onParkingHints = vi.fn();
    const scenario = { ...scenarios[1]!, steps: [] };
    const p = startPreview(
      f.canvas, f.container, { ...f.events, onParkingHints },
      { ...options(), settings: { ...options().settings, steeringCues: false }, environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    p.enqueue({ type: 'toggle-ignition' });
    const vehicle = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    const put = (z: number) => {
      vehicle.position.set(0, vehicle.position.y, z);
      vehicle.velocity.setZero();
      vehicle.angularVelocity.setZero();
    };
    let step = 0;
    const run = (steps: number) => { for (const end = step + steps; step < end;) f.frame(++step * 1000 / 120); };
    // The tail stands out of the bay (its rear line is at z = -2).
    put(-3);
    run(120);
    expect(onParkingHints.mock.calls).toEqual([[['rear-outside']]]);
    put(-5);
    run(120);
    expect(onParkingHints.mock.calls.slice(1)).toEqual([[['hold']]]);
    // The attempt ends: nothing is left on the card.
    while (!f.events.onAttemptOutcome.mock.calls.length && step < 600) run(1);
    expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({ outcome: 'success' });
    expect(onParkingHints.mock.calls.slice(2)).toEqual([[[]]]);
    p.dispose();
  });

  describe('steering cues (#140)', () => {
    function lesson(stageId: 1 | 5, settings: Partial<SettingsSaveV1> = {}) {
      const f = fixture();
      const onParkingHints = vi.fn();
      const onSteeringCue = vi.fn();
      const scenario = { ...scenarios[stageId]!, steps: [] };
      const base = options();
      const p = startPreview(
        f.canvas, f.container, { ...f.events, onParkingHints, onSteeringCue },
        { ...base, settings: { ...base.settings, ...settings }, environmentId: scenario.environmentId },
        f.deps, { kind: 'lesson', scenario },
      );
      f.canvas.focus();
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      const vehicle = f.world.bodies.find((candidate) => candidate.mass > 0)!;
      let step = 0;
      return {
        f, p, onParkingHints, onSteeringCue,
        put(z: number) {
          vehicle.position.set(0, vehicle.position.y, z);
          vehicle.velocity.setZero();
          vehicle.angularVelocity.setZero();
        },
        run(steps: number) { for (const end = step + steps; step < end;) f.frame(++step * 1000 / 120); },
        actions: () => onSteeringCue.mock.calls.map(([cue]) => cue?.action ?? null),
      };
    }

    it('are sent once per change, and lead a car out of place before the messages ask for P', () => {
      const one = lesson(1);
      one.put(-3);
      one.run(120);
      // In P with the engine running and the tail out of the bay: into D first, not "change to P".
      expect(one.actions()).toEqual(['gear-d']);
      expect(one.onParkingHints.mock.calls).toEqual([[['rear-outside']]]);
      one.put(-5);
      one.run(120);
      expect(one.actions()).toEqual(['gear-d', null]);
      expect(one.onParkingHints.mock.lastCall).toEqual([['engine-off']]);
      one.p.dispose();
    });

    it('are not sent when switched off, and stop when switched off on the way', () => {
      const off = lesson(1, { steeringCues: false });
      off.put(-3);
      off.run(120);
      expect(off.onSteeringCue).not.toHaveBeenCalled();
      off.p.dispose();
      const on = lesson(1);
      on.put(-3);
      on.run(120);
      on.p.updateSettings({ ...options().settings, steeringCues: false });
      on.run(10);
      expect(on.actions()).toEqual(['gear-d', null]);
      on.p.dispose();
    });

    it('are not sent in the later lessons', () => {
      const five = lesson(5);
      five.run(60);
      expect(five.onSteeringCue).not.toHaveBeenCalled();
      five.p.dispose();
    });
  });

  it('freezes lesson parking dwell while a gamepad controller is disconnected', () => {
    const f = fixture();
    const gamepad = gamepadOptions();
    const scenario = { ...scenarios[1]!, steps: [] };
    const p = startPreview(
      f.canvas, f.container, f.events,
      { ...gamepad.options, environmentId: scenario.environmentId },
      f.deps, { kind: 'lesson', scenario },
    );
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    p.enqueue({ type: 'toggle-ignition' });
    const vehicle = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    vehicle.position.set(0, vehicle.position.y, -5);
    vehicle.velocity.setZero();
    vehicle.angularVelocity.setZero();
    for (let step = 1; step <= 60; step++) f.frame(step * 1000 / 120);

    gamepad.pad.buttons[7]!.value = 1;
    gamepad.pad.connected = false;
    f.frame(510);
    expect(f.events.onPaused).toHaveBeenLastCalledWith('controller');
    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();

    f.setTime(60_000);
    gamepad.pad.connected = true;
    void p.requestPointerLock();
    expect(p.resume()).toBe(false);
    expect(f.events.onNotice).toHaveBeenLastCalledWith('pedalsNotReleased');
    gamepad.pad.buttons[7]!.value = 0;
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    for (let step = 1; step <= 120; step++) {
      f.frame(60_000 + step * 1000 / 120);
    }
    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
    for (let step = 121; step <= 180; step++) {
      f.frame(60_000 + step * 1000 / 120);
    }

    expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({
      outcome: 'success',
      failureReason: null,
    });
    p.dispose();
  });

  it('requires explicit resume after window refocus even when a keyup was lost', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.key('KeyS');
    window.dispatchEvent(new Event('blur'));
    expect(f.frames.size).toBe(0);
    expect(p.resume()).toBe(false);
    window.dispatchEvent(new Event('focus'));
    expect(f.frames.size).toBe(0);
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.canvas.dispatchEvent(new KeyboardEvent('keydown', {
      code: 'KeyS', repeat: true, bubbles: true,
    }));
    f.frame(60);
    expect(f.events.onTelemetry.mock.lastCall?.[0].brake).toBe(0);
    p.dispose();
  });

  it('surfaces non-finite physics and disposes its world on close', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.world.bodies.find((candidate) => candidate.mass > 0)!.position.x = NaN;
    f.frame(20);
    expect(f.events.onFault).toHaveBeenCalledWith('runtime-error', expect.any(Error));
    expect(f.frames.size).toBe(0);
    p.dispose();
    expect(f.world.bodies).toHaveLength(0);
  });

  it('releases the renderer and world when settling fails before listeners are mounted', () => {
    const f = fixture();
    f.world.gravity.set(0, 100, 0);
    expect(() => startPreview(f.canvas, f.container, f.events, options(), f.deps))
      .toThrow(expect.objectContaining({ reason: 'simulation-failed' }));
    expect(f.renderer.dispose).toHaveBeenCalledOnce();
    expect(f.renderer.forceContextLoss).toHaveBeenCalledOnce();
    expect(f.world.bodies).toHaveLength(0);
    expect(f.frames.size).toBe(0);
  });

  it('uses live gamepad pedals for resume and pauses before stepping an invalid frame', () => {
    const f = fixture();
    const gamepad = gamepadOptions();
    const p = startPreview(f.canvas, f.container, f.events, gamepad.options, f.deps);
    void p.requestPointerLock();
    gamepad.pad.buttons[7]!.value = 0.03;
    expect(p.resume()).toBe(false);
    expect(f.events.onNotice).toHaveBeenLastCalledWith('pedalsNotReleased');
    gamepad.pad.buttons[7]!.value = 0.02;
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const step = vi.spyOn(f.world, 'step');
    gamepad.pad.connected = false;
    f.frame(20);
    expect(step).not.toHaveBeenCalled();
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('controller');
    expect(f.events.onNotice).toHaveBeenLastCalledWith('controllerDisconnected');
    p.dispose();
  });

  it('keeps gamepad brake input live while a normal HUD button owns focus', () => {
    const f = fixture();
    const gamepad = gamepadOptions();
    const p = startPreview(f.canvas, f.container, f.events, gamepad.options, f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    gamepad.pad.buttons[6]!.value = 1;
    const button = document.createElement('button');
    f.container.append(button);
    button.focus();
    p.enqueue({ type: 'request-gear', gear: 'D' });
    f.frame(60);
    travelGate(f, 60);
    expect(f.events.onTelemetry.mock.lastCall?.[0].gear).toBe('D');
    expect(f.events.onPaused).not.toHaveBeenCalled();
    p.dispose();
  });
  it('rejects unsupported WebGL before constructing a renderer', () => {
    const f = fixture();
    expect(() => createPreview(f.canvas, f.container, f.events, {
      ...f.deps, createContext: () => null,
    })).toThrow(expect.objectContaining({ reason: 'webgl-unsupported' }));
    expect(f.deps.createRenderer).not.toHaveBeenCalled();
    expect(f.frames.size).toBe(0);
  });

  it('reports renderer construction errors as typed startup failures', () => {
    const f = fixture();
    expect(() => createPreview(f.canvas, f.container, f.events, {
      ...f.deps, createRenderer: () => { throw new Error('GPU unavailable'); },
    })).toThrow(PreviewStartError);
    expect(f.frames.size).toBe(0);
  });

  it('releases the acquired WebGL context if renderer construction fails', () => {
    const f = fixture();
    const loseContext = vi.fn();
    expect(() => createPreview(f.canvas, f.container, f.events, {
      ...f.deps,
      createContext: () => ({
        getExtension: () => ({ loseContext, restoreContext: vi.fn() }),
      }),
      createRenderer: () => { throw new Error('Renderer startup failed'); },
    })).toThrow(PreviewStartError);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it('caps the buffer and uses the same scene and camera on each frame', () => {
    const f = fixture();
    f.setSize(5120, 1440);
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    expect(f.renderer.setSize).toHaveBeenLastCalledWith(2560, 720, false);
    f.frame();
    f.frame();
    const [scene, camera] = f.renderer.render.mock.calls.find(([, candidate]) =>
      candidate.name === 'driver-camera')!;
    expect(scene.children.length).toBeGreaterThan(1);
    expect(camera).toHaveProperty('aspect', 5120 / 1440);
    expect(f.renderer.render.mock.calls.some(([renderedScene, renderedCamera]) =>
      renderedScene === scene && renderedCamera === camera)).toBe(true);
    p.dispose();
  });

  it('uses initial camera settings and applies later view changes in the shared render loop', () => {
    const f = fixture();
    const initial = {
      ...settings, driverFovDeg: 72, cameraMode: 'chase' as const,
      overhead: true, trajectory: true,
    };
    const p = startPreview(f.canvas, f.container, f.events, { ...options(), settings: initial }, f.deps);
    const scene = f.renderer.render.mock.calls[0]![0];
    expect(f.renderer.render.mock.calls.some(([, camera]) => camera.name === 'chase-camera')).toBe(true);
    expect(f.renderer.render.mock.calls.some(([, camera]) => camera.name === 'overhead-ground-camera')).toBe(true);
    expect(scene.getObjectByName('trajectory-estimate')?.visible).toBe(true);
    const compositesBefore = f.renderer.render.mock.calls.filter(([, camera]) =>
      camera.name === 'overhead-composite').length;

    p.updateSettings({
      ...initial, cameraMode: 'driver', overhead: false, trajectory: false,
      driverFovDeg: 75, resolutionScale: 0.5,
    });
    expect(f.renderer.setSize).toHaveBeenLastCalledWith(640, 360, false);
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(20);
    expect(f.events.onFault).not.toHaveBeenCalled();
    expect(f.events.onPaused).not.toHaveBeenCalled();

    expect(f.renderer.render.mock.calls.map(([, camera]) => camera.name)).toContain('driver-camera');
    const mainCamera = f.renderer.render.mock.calls.find(([, camera]) =>
      camera.name === 'driver-camera')?.[1];
    if (!(mainCamera instanceof PerspectiveCamera)) throw new Error('Driver camera was not rendered');
    expect(mainCamera.fov).toBe(75);
    expect(scene.getObjectByName('trajectory-estimate')?.visible).toBe(false);
    expect(f.renderer.render.mock.calls.filter(([, camera]) =>
      camera.name === 'overhead-composite')).toHaveLength(compositesBefore);
    p.dispose();
  });

  it('accepts mouse-look only while pointer-locked and pauses when the lock is lost', async () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    f.canvas.focus();
    expect(p.resume()).toBe(false);
    vi.mocked(f.deps.requestPointerLock).mockImplementation(() => undefined);
    const pending = p.requestPointerLock();
    let settled = false;
    void pending.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    f.setPointerLock(f.canvas);
    await expect(pending).resolves.toBe(true);
    expect(p.resume()).toBe(true);
    f.frame(20);
    expect(f.events.onFault).not.toHaveBeenCalled();
    expect(f.events.onPaused).not.toHaveBeenCalled();
    const camera = f.renderer.render.mock.calls.find(([, candidate]) =>
      candidate.name === 'driver-camera')![1];
    const before = camera.quaternion.clone();
    f.mouseMove(40, 0);
    f.frame(30);
    expect(camera.quaternion.angleTo(before)).toBeGreaterThan(0.01);

    f.setPointerLock(null);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('focus');
    expect(f.frames.size).toBe(0);
    expect(p.resume()).toBe(false);
    expect(f.frames.size).toBe(0);
    p.dispose();
  });

  it('resolves denied or unavailable pointer lock and settles pending requests on disposal', async () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    vi.mocked(f.deps.requestPointerLock).mockRejectedValueOnce(
      Object.assign(new Error('Denied'), { name: 'NotAllowedError' }),
    );
    await expect(p.requestPointerLock()).resolves.toBe(false);

    vi.mocked(f.deps.requestPointerLock).mockReturnValueOnce(false);
    await expect(p.requestPointerLock()).resolves.toBe(false);

    let acquireLate!: () => void;
    vi.mocked(f.deps.requestPointerLock).mockReturnValueOnce(new Promise((resolve) => {
      acquireLate = resolve;
    }));
    const pending = p.requestPointerLock();
    p.dispose();
    await expect(pending).resolves.toBe(false);
    f.setPointerLock(f.canvas);
    acquireLate();
    await Promise.resolve();
    expect(f.deps.exitPointerLock).toHaveBeenCalledOnce();
    expect(document.pointerLockElement).toBe(null);
    expect(f.deps.requestPointerLock).toHaveBeenCalledWith(f.canvas);
  });

  it('releases pointer lock, listeners and view render targets on disposal', async () => {
    const targetDispose = vi.spyOn((await import('three')).WebGLRenderTarget.prototype, 'dispose');
    const f = fixture();
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    f.setPointerLock(f.canvas);
    p.dispose();
    expect(f.deps.exitPointerLock).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledWith('mousemove', expect.any(Function));
    // Twelve pictures, and one pixel of each of their two kinds for the first drawing while loading.
    expect(new Set(targetDispose.mock.contexts).size).toBe(14);
    expect(add.mock.calls.some(([type]) => type === 'mousemove')).toBe(true);
  });

  it('skips zero-size layouts and reports invalid resize instead of escaping the listener', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.renderer.setSize.mockClear();
    f.setSize(0, 0);
    window.dispatchEvent(new Event('resize'));
    expect(f.renderer.setSize).not.toHaveBeenCalled();
    f.setSize(NaN, 720);
    window.dispatchEvent(new Event('resize'));
    expect(f.events.onFault).toHaveBeenCalledWith('runtime-error', expect.any(RangeError));
    expect(f.frames.size).toBe(0);
    p.dispose();
  });

  it('blur pauses until explicit resume and uses a fresh time origin', () => {
    const clock = clockModule.createClock();
    const advance = vi.spyOn(clock, 'advance');
    vi.spyOn(clockModule, 'createClock').mockReturnValue(clock);
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame();
    window.dispatchEvent(new Event('blur'));
    expect(f.frames.size).toBe(0);
    expect(f.events.onPaused).toHaveBeenCalledTimes(1);
    f.setTime(60_000);
    window.dispatchEvent(new Event('focus'));
    void p.requestPointerLock();
    expect(f.frames.size).toBe(0);
    p.resume();
    p.resume();
    expect(f.frames.size).toBe(1);
    f.frame(60_001);
    expect(advance).toHaveBeenLastCalledWith(0.001, expect.any(Function));
    expect(f.events.onFault).not.toHaveBeenCalled();
    expect(f.frames.size).toBe(1);
    p.dispose();
  });

  it('does not subtract a frame-start timestamp from the later initialization clock', () => {
    const f = fixture();
    f.setTime(1000);
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.renderer.render.mockClear();
    const [id, callback] = f.frames.entries().next().value!;
    f.frames.delete(id);
    callback(999);
    expect(f.events.onFault).not.toHaveBeenCalled();
    expect(f.renderer.render.mock.calls.filter(([, camera]) => camera.name === 'driver-camera'))
      .toHaveLength(1);
    p.dispose();
  });

  it('tab hiding pauses without auto-resume on visibility restoration', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(f.frames.size).toBe(0);
    expect(f.events.onPaused).toHaveBeenCalledTimes(1);
    p.dispose();
  });

  it('context loss stops rendering, reports once and cannot recurse through disposal', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    const lost = new Event('webglcontextlost', { cancelable: true });
    f.canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(true);
    expect(f.events.onFault).toHaveBeenCalledTimes(1);
    expect(f.events.onFault).toHaveBeenCalledWith('context-lost');
    expect(f.frames.size).toBe(0);
    p.dispose();
    p.resume();
    f.canvas.dispatchEvent(new Event('webglcontextlost'));
    expect(f.events.onFault).toHaveBeenCalledTimes(1);
    expect(f.renderer.forceContextLoss).not.toHaveBeenCalled();
  });

  it('frame exceptions stop the loop and surface the original error', () => {
    const f = fixture();
    const error = new Error('Render failed');
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.renderer.render.mockImplementation(() => { throw error; });
    f.frame();
    expect(f.events.onFault).toHaveBeenCalledWith('runtime-error', error);
    expect(f.frames.size).toBe(0);
    p.dispose();
  });

  it('ten open/dispose cycles release frames, listeners and scene resources exactly once', () => {
    const geometryDispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    const materialDispose = vi.spyOn(MeshBasicMaterial.prototype, 'dispose');
    for (let i = 0; i < 10; i++) {
      const f = fixture();
      const addWindow = vi.spyOn(window, 'addEventListener');
      const removeWindow = vi.spyOn(window, 'removeEventListener');
      const addDocument = vi.spyOn(document, 'addEventListener');
      const removeDocument = vi.spyOn(document, 'removeEventListener');
      const addCanvas = vi.spyOn(f.canvas, 'addEventListener');
      const removeCanvas = vi.spyOn(f.canvas, 'removeEventListener');
      const p = createPreview(f.canvas, f.container, f.events, f.deps);
      p.dispose();
      p.dispose();
      expect(f.renderer.dispose).toHaveBeenCalledTimes(1);
      expect(f.renderer.forceContextLoss).toHaveBeenCalledTimes(1);
      expect(f.frames.size).toBe(0);
      for (const [add, remove] of [
        [addWindow, removeWindow], [addDocument, removeDocument], [addCanvas, removeCanvas],
      ]) {
        for (const call of add.mock.calls.filter((call) =>
          !(typeof call[2] === 'object' && call[2]?.signal))) {
          expect(remove.mock.calls.some((removed) =>
            removed[0] === call[0] && removed[1] === call[1])).toBe(true);
        }
      }
      window.dispatchEvent(new Event('blur'));
      expect(f.events.onPaused).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
    expect(geometryDispose).toHaveBeenCalled();
    expect(materialDispose).toHaveBeenCalled();
  });

  it('disconnects its resize observer so disposed scenes cannot resize', () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      observe = observe;
      disconnect = disconnect;
    });
    try {
      const f = fixture();
      const p = createPreview(f.canvas, f.container, f.events, f.deps);
      expect(observe).toHaveBeenCalledWith(f.container);
      p.dispose();
      p.dispose();
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('a fixed workload for the benchmark', () => {
  it('stands the sandbox car where the workload says instead of at the map start', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events,
      { ...mapOptions('roadside'), startAt: { x: -1.15, z: -47, yawRad: Math.PI } }, f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    f.frame();
    f.frame();
    const { pose, headingRad } = f.events.onTelemetry.mock.lastCall![0];
    expect(pose.positionM[0]).toBeCloseTo(-1.15, 1);
    expect(pose.positionM[2]).toBeCloseTo(-47, 1);
    expect(Math.abs(headingRad)).toBeCloseTo(Math.PI, 1);
    p.dispose();
  });

  it('stands the car on an upper floor when the workload gives its height', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events,
      { ...mapOptions('carpark'), startAt: { x: 9.7, y: 5.6, z: 0, yawRad: Math.PI } }, f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    for (let i = 0; i < 30; i++) f.frame();
    const { pose } = f.events.onTelemetry.mock.lastCall![0];
    expect(pose.positionM[1]).toBeCloseTo(5.6 + profiles.sedan.centerOfMassHeightM, 1);
    expect(f.events.onPaused).not.toHaveBeenCalled();
    p.dispose();
  });

  it('stands the car in R when the workload says so, which draws the reversing camera (#164)', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, {
      ...options({ ...settings, reversingCamera: true }), startAt: { x: 3, z: 1, yawRad: Math.PI }, startGear: 'R',
    }, f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    for (let i = 0; i < 60; i++) f.frame();
    const { gear, parkingBrake, pose } = f.events.onTelemetry.mock.lastCall![0];
    expect({ gear, parkingBrake }).toEqual({ gear: 'R', parkingBrake: true });
    expect(pose.positionM[0]).toBeCloseTo(3, 2);
    expect(pose.positionM[2]).toBeCloseTo(1, 2);
    expect(f.renderer.render.mock.calls.slice(-10).map(([, camera]) => camera.name)).toContain('reversing-composite');
    p.dispose();
  });

  it('starts with the traffic where it is after so many seconds round the standing car (#218)', () => {
    /** Where the traffic is drawn, after `drivenS` seconds of a drive that starts with it `trafficAheadS` on its way. */
    const trafficAt = (trafficAheadS: number | undefined, drivenS: number) => {
      const f = fixture();
      const step = vi.spyOn(actorsModule, 'actorPoses');
      const p = startPreview(f.canvas, f.container, f.events,
        { ...mapOptions('roadside'), startAt: { x: -1.15, z: 28, yawRad: 0 }, startGear: 'R', trafficAheadS }, f.deps);
      f.canvas.focus();
      void p.requestPointerLock();
      p.resume();
      for (let i = 1; i <= drivenS * 60; i++) f.frame(i * 1000 / 60);
      const poses = step.mock.results.at(-1)!.value as readonly actorsModule.ActorPose[];
      expect(f.events.onPaused).not.toHaveBeenCalled();
      p.dispose();
      vi.restoreAllMocks();
      return poses.filter(({ visible }) => visible)
        .map(({ id, positionM: [x, , z] }) => [id, x.toFixed(2), z.toFixed(2)]);
    };
    const waited = trafficAt(undefined, 9);
    expect(waited.map(([id]) => id)).toEqual(['car-roadside-left', 'car-roadside-right', 'ped-roadside-left']);
    expect(trafficAt(9, 0)).toEqual(waited);
    expect(trafficAt(6, 3)).toEqual(waited);
    expect(trafficAt(undefined, 0)).toEqual([]);
  });

  it('draws the rain and the lightning from the given numbers', () => {
    const f = fixture();
    const weather = vi.spyOn(weatherSceneModule, 'createWeatherScene');
    const rain = vi.spyOn(rainSceneModule, 'createRainScene');
    const random = vi.fn(() => 0.5);
    const p = startPreview(f.canvas, f.container, f.events,
      { ...mapOptions('roadside'), conditions: { timeOfDay: 'night', weather: 'storm' }, random }, f.deps);
    expect(weather.mock.lastCall![0].random).toBe(random);
    expect(rain.mock.lastCall![0].random).toBe(random);
    expect(random).toHaveBeenCalled();
    p.dispose();
  });

  it('starts dry, unless the workload says that it has rained on the car before (#218)', () => {
    const rain = vi.spyOn(rainSceneModule, 'createRainScene');
    for (const startWet of [undefined, true]) {
      const f = fixture();
      startPreview(f.canvas, f.container, f.events, {
        ...mapOptions('roadside'), conditions: { timeOfDay: 'night', weather: 'storm' }, startWet,
      }, f.deps).dispose();
      expect(rain.mock.lastCall![0].startWet).toBe(startWet);
    }
  });
});

describe('preview frame observer', () => {
  it('caps rendering without reducing fixed-step physics updates', () => {
    function run(frameRateCap: 'display' | 30) {
      const f = fixture();
      const steps = vi.spyOn(f.world, 'step');
      const p = startPreview(
        f.canvas,
        f.container,
        f.events,
        options({ ...settings, frameRateCap }),
        f.deps,
      );
      f.canvas.focus();
      void p.requestPointerLock();
      p.resume();
      steps.mockClear();
      const initialRenders = f.renderer.render.mock.calls.filter(
        ([, camera]) => camera.name === 'driver-camera',
      ).length;

      for (const time of [8, 16, 24, 32, 40, 48]) f.frame(time);

      const renderedFrames = f.renderer.render.mock.calls.filter(
        ([, camera]) => camera.name === 'driver-camera',
      ).length - initialRenders;
      const physicsSteps = steps.mock.calls.length;
      p.dispose();
      return { renderedFrames, physicsSteps };
    }

    const limited = run(30);
    const display = run('display');
    expect(limited.renderedFrames).toBeLessThan(display.renderedFrames);
    expect(limited.physicsSteps).toBe(display.physicsSteps);
  });

  /** Starts a drive with this cap; `second(hz)` runs one second of a screen whose frames come up to 1.5 ms early or late. */
  function cappedDrive(frameRateCap: PrototypeOptions['settings']['frameRateCap']) {
    const f = fixture();
    const onFrame = vi.fn(), onLoop = vi.fn();
    const p = startPreview(f.canvas, f.container, { ...f.events, onFrame, onLoop },
      options({ ...settings, frameRateCap }), f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    let time = 0;
    return {
      p, f, onFrame, onLoop,
      wait(ms: number) { time += ms; },
      second(hz: number) {
        onFrame.mockClear();
        for (let i = 0; i < hz; i++) f.frame(time + (i + 1) * 1000 / hz + 1.5 * Math.sin(i * 2.4));
        time += 1000;
        return onFrame.mock.calls.length;
      },
    };
  }

  it.each([
    [60, 60, 60], [60, 144, 60], [30, 60, 30], [120, 144, 120], [60, 30, 30], ['display', 60, 60],
  ] as const)('a cap of %s on a %i Hz screen draws %i frames a second', (cap, hz, expected) => {
    const drive = cappedDrive(cap);
    drive.second(hz);
    const drawn = drive.second(hz);
    expect(Math.abs(drawn - expected), `${drawn} frames`).toBeLessThanOrEqual(1);
    drive.p.dispose();
  });

  it('a cap does not make up for the frames of a long stop', () => {
    const drive = cappedDrive(30);
    drive.second(60);
    drive.wait(500);
    expect(drive.second(60)).toBeLessThanOrEqual(32);
    drive.p.dispose();
  });

  it('reports every turn of the loop as a number, also the ones the cap leaves undrawn (#174)', () => {
    const drive = cappedDrive(30);
    drive.second(60);
    expect(drive.onLoop).toHaveBeenCalledTimes(60);
    expect(drive.onFrame.mock.calls.length).toBeLessThan(35);
    const total = drive.onLoop.mock.calls.reduce((sum, [elapsedS]) => sum + (elapsedS as number), 0);
    expect(total).toBeCloseTo(1, 1);
    drive.p.pause();
    // The pause itself is no turn of the loop, and the first one after it counts from the resume.
    drive.wait(60_000);
    drive.f.setTime(61_000);
    void drive.p.requestPointerLock();
    drive.p.resume();
    drive.f.frame(61_016);
    expect(drive.onLoop).toHaveBeenCalledTimes(61);
    expect(drive.onLoop.mock.lastCall![0]).toBeCloseTo(0.016, 6);
    drive.p.dispose();
  });

  it('runs without an observer and does not emit for the initial static render', () => {
    const f = fixture();
    const onFrame = vi.fn();
    const p = startPreview(f.canvas, f.container, { ...f.events, onFrame }, options(), f.deps);
    expect(onFrame).not.toHaveBeenCalled();
    p.dispose();
    const g = fixture();
    const q = createPreview(g.canvas, g.container, g.events, g.deps);
    expect(() => g.frame(8)).not.toThrow();
    q.dispose();
  });

  it('emits completed-render time and actual drawing size after a successful render', () => {
    const f = fixture();
    f.setSize(5120, 1440);
    const onFrame = vi.fn();
    const p = startPreview(f.canvas, f.container, { ...f.events, onFrame }, options(), f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    const rendersBefore = f.renderer.render.mock.calls.length;
    f.renderer.render.mockImplementation(() => { f.setTime(25); });
    f.frame(16);
    expect(f.renderer.render.mock.calls.length).toBeGreaterThan(rendersBefore);
    expect(onFrame).toHaveBeenCalledOnce();
    expect(onFrame.mock.calls[0]![0]).toMatchObject({
      completedAtMs: 25, drawingWidthPx: 2560, drawingHeightPx: 720,
    });
    p.dispose();
  });

  it('reports 0.1 s clamp loss separately from catch-up loss without changing steps', () => {
    const f = fixture();
    const onFrame = vi.fn();
    const steps = vi.spyOn(f.world, 'step');
    const p = startPreview(f.canvas, f.container, { ...f.events, onFrame }, options(), f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    steps.mockClear();
    f.frame(200);
    const sample = onFrame.mock.calls[0]![0];
    expect(sample.elapsedS).toBeCloseTo(0.2);
    expect(sample.clampedTimeS).toBeCloseTo(0.1);
    expect(sample.droppedTimeS).toBeCloseTo(0.1 - 8 / 120);
    expect(steps).toHaveBeenCalledTimes(8);
    p.dispose();
  });

  it('does not emit after pause or dispose', () => {
    const f = fixture();
    const onFrame = vi.fn();
    const p = startPreview(f.canvas, f.container, { ...f.events, onFrame }, options(), f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    p.pause();
    expect(f.frames.size).toBe(0);
    p.dispose();
    expect(onFrame).not.toHaveBeenCalled();
  });
});

describe('preview mirror adjustment', () => {
  const DEG = Math.PI / 180;

  it('tilts the selected mirror at 8°/s while parked and saves once on deselect', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.key('KeyM');
    f.frame();
    expect(f.events.onNotice).toHaveBeenLastCalledWith('mirrorAdjustLeft');
    f.key('ArrowLeft');
    const start = 40;
    f.frame(start);
    for (let i = 1; i <= 30; i++) f.frame(start + i * 1000 / 60);
    f.key('ArrowLeft', 'keyup');
    f.frame();
    expect(f.events.onMirrorOffsets).not.toHaveBeenCalled();
    f.key('KeyM'); f.frame();
    f.key('KeyM'); f.frame();
    f.key('KeyM'); f.frame();
    expect(f.events.onMirrorOffsets).toHaveBeenCalledTimes(1);
    const [vehicleId, offsets] = f.events.onMirrorOffsets.mock.calls[0]!;
    expect(vehicleId).toBe('sedan');
    expect(offsets.left.yawRad).toBeCloseTo(-4 * DEG, 2);
    expect(offsets.left.pitchRad).toBe(0);
    expect(offsets.right).toEqual({ yawRad: 0, pitchRad: 0 });
    expect(f.events.onNotice).toHaveBeenLastCalledWith('mirrorAdjustDone');
    p.dispose();
  });

  it('refuses to select a mirror while the car can move', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.key('KeyS'); shiftTo(f, 'D'); f.key('Space');
    f.frame(20);
    f.key('KeyS', 'keyup');
    f.frame();
    f.key('KeyM');
    f.frame();
    expect(f.events.onNotice).toHaveBeenLastCalledWith('mirrorAdjustBlocked');
    f.key('ArrowLeft');
    for (let i = 0; i < 10; i++) f.frame();
    expect(f.events.onMirrorOffsets).not.toHaveBeenCalled();
    p.dispose();
  });

  it('saves the adjustment when the preview pauses mid-adjustment', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.key('KeyM'); f.frame();
    f.key('ArrowUp');
    for (let i = 0; i < 10; i++) f.frame();
    p.pause();
    expect(f.events.onMirrorOffsets).toHaveBeenCalledTimes(1);
    expect(f.events.onMirrorOffsets.mock.calls[0]![1].left.pitchRad).toBeLessThan(0);
    p.dispose();
  });

  it('applies saved offsets and resets them', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    p.setMirrorOffsets({
      rear: { yawRad: 0, pitchRad: 0 }, left: { yawRad: 0, pitchRad: 0 },
      right: { yawRad: 0.1, pitchRad: 0 },
    });
    p.resetMirrors();
    expect(f.events.onMirrorOffsets).toHaveBeenLastCalledWith('sedan', {
      rear: { yawRad: 0, pitchRad: 0 }, left: { yawRad: 0, pitchRad: 0 },
      right: { yawRad: 0, pitchRad: 0 },
    });
    p.dispose();
  });
});

describe('preview mirror adjustment while rolling', () => {
  it('refuses mirror selection until the car has stopped, even with the parking brake on', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.key('KeyS'); shiftTo(f, 'D'); f.key('Space');
    f.frame(20);
    const t0 = travelGate(f, 20);
    f.key('KeyS', 'keyup'); f.key('KeyW');
    for (let i = 1; i <= 120; i++) f.frame(t0 + i * 1000 / 60);
    f.key('KeyW', 'keyup');
    expect(f.events.onTelemetry.mock.lastCall?.[0].totalSpeedMps).toBeGreaterThan(0.3);
    f.key('Space');
    f.frame();
    f.frame();
    f.key('KeyM');
    f.frame();
    expect(f.events.onNotice).toHaveBeenLastCalledWith('mirrorAdjustBlocked');
    p.dispose();
  });
});

describe('a mirror key in the same frame as the parking brake (#170)', () => {
  /** Stopped in D with the parking brake on; the last frame was at 20 ms. */
  function heldInDrive() {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.key('KeyS'); shiftTo(f, 'D');
    f.frame(20);
    f.key('KeyS', 'keyup');
    expect(f.events.onTelemetry.mock.lastCall?.[0]).toMatchObject({ gear: 'D', parkingBrake: true });
    f.events.onNotice.mockClear();
    return { f, p };
  }
  const notices = (f: ReturnType<typeof fixture>) => f.events.onNotice.mock.calls.map(([key]) => key);

  it('refuses the mirror when the brake comes off just before', () => {
    const { f, p } = heldInDrive();
    f.key('Space'); f.key('KeyM');
    for (let i = 1; i <= 5; i++) f.frame(20 + i * 1000 / 60);
    expect(notices(f)).toEqual(['mirrorAdjustBlocked']);
    expect(f.events.onMirrorOffsets).not.toHaveBeenCalled();
    p.dispose();
  });

  it('refuses it in the frame after the brake came off', () => {
    const { f, p } = heldInDrive();
    f.key('Space');
    f.frame(40);
    f.key('KeyM');
    f.frame(60); f.frame(80);
    expect(notices(f)).toEqual(['mirrorAdjustBlocked']);
    p.dispose();
  });

  it('refuses it above 120 Hz, where a frame may run no simulation step', () => {
    const { f, p } = heldInDrive();
    const step = vi.spyOn(f.world, 'step');
    f.key('Space'); f.key('KeyM');
    f.frame(24);
    expect(step).not.toHaveBeenCalled();
    for (let i = 2; i <= 10; i++) f.frame(20 + i * 4);
    expect(step).toHaveBeenCalled();
    expect(notices(f)).toEqual(['mirrorAdjustBlocked']);
    expect(f.events.onMirrorOffsets).not.toHaveBeenCalled();
    p.dispose();
  });

  it('selects the mirror when the brake goes on just before', () => {
    const { f, p } = heldInDrive();
    f.key('KeyS'); f.key('Space');
    f.frame(40);
    expect(f.events.onTelemetry.mock.lastCall?.[0].parkingBrake).toBe(true);
    f.frame(100);
    expect(f.events.onTelemetry.mock.lastCall?.[0].parkingBrake).toBe(false);
    f.key('Space'); f.key('KeyM');
    for (let i = 1; i <= 5; i++) f.frame(100 + i * 1000 / 60);
    expect(notices(f)).toEqual(['mirrorAdjustLeft']);
    p.dispose();
  });

  it('turns a mirror at the same speed when frames without a step hold actions back', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.key('KeyM');
    f.frame(24);
    f.key('ArrowLeft');
    for (let i = 1; i <= 125; i++) {
      p.enqueue({ type: 'toggle-headlights' });
      f.frame(24 + i * 4);
    }
    p.pause();
    expect(f.events.onMirrorOffsets).toHaveBeenCalledTimes(1);
    // Half a second at 8 degrees a second; the last frame may still hold its 4 ms.
    expect(f.events.onMirrorOffsets.mock.calls[0]![1].left.yawRad * 180 / Math.PI).toBeCloseTo(-4, 1);
    p.dispose();
  });

  it('leaves no mirror selected when a contact stops the drive in that frame', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.key('KeyM');
    driveIntoWall(f.world.bodies.find((candidate) => candidate.mass > 0)!);
    f.frame(100);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    expect(notices(f)).toEqual(['contactStop']);
    p.dispose();
  });

  it('saves the mirror once when a contact stops the drive while it turns', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.key('KeyM'); f.frame(40);
    f.key('ArrowLeft'); f.frame(60);
    driveIntoWall(f.world.bodies.find((candidate) => candidate.mass > 0)!);
    f.frame(140);
    expect(notices(f)).toEqual(['mirrorAdjustLeft', 'mirrorAdjustDone', 'contactStop']);
    expect(f.events.onMirrorOffsets).toHaveBeenCalledTimes(1);
    p.dispose();
  });

  it.each([
    ['refuses', true, 'mirrorAdjustBlocked'], ['selects', false, 'mirrorAdjustLeft'],
  ] as const)('%s it on a gamepad when A and the end of a Menu tap share a frame', (_, brakeOn, expected) => {
    const f = fixture();
    const { pad, options: base } = gamepadOptions();
    const hold = (...pressed: number[]) => pad.buttons.forEach((_button, index) => {
      const down = pressed.includes(index);
      pad.buttons[index] = { value: Number(down), pressed: down, touched: down };
    });
    const p = startPreview(f.canvas, f.container, f.events, {
      ...base, calibration: calibrationForProfile('xbox-series-x', 'wheel'),
    }, f.deps);
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(20);
    // P to D on the D-pad with the brake pedal (LT) down.
    let t = 20;
    for (const button of [15, 13, 13, 13, 14]) { hold(6, button); f.frame(t += 20); hold(6); f.frame(t += 20); }
    if (!brakeOn) { hold(6, 0); f.frame(t += 20); hold(6); f.frame(t += 60); }
    expect(f.events.onTelemetry.mock.lastCall?.[0]).toMatchObject({ gear: 'D', parkingBrake: brakeOn });
    f.events.onNotice.mockClear();
    hold(6, 9); f.frame(t += 20);
    hold(6, 0); f.frame(t += 20);
    hold(6);
    for (let i = 0; i < 5; i++) f.frame(t += 20);
    expect(notices(f)).toEqual([expected]);
    expect(f.events.onViewSwitch).not.toHaveBeenCalled();
    p.dispose();
  });
});

describe('preview actors', () => {
  type ActorPath = Parameters<typeof pedestrian>[1];
  function actorLesson(id: string, path: ActorPath, cruiseMps?: number) {
    const base = scenarios[1]!;
    const actor = pedestrian(id, path, turnBackDetour);
    return {
      ...base,
      actors: [{
        actor: cruiseMps === undefined ? actor : { ...actor, cruiseMps },
        trigger: 'moving-off' as const, delayS: 0, checkMoment: 'moving-off' as const,
        side: 'left' as const,
      }],
    };
  }
  function startLesson(f: ReturnType<typeof fixture>, scenario: ReturnType<typeof actorLesson>) {
    const config = { ...options(), environmentId: scenario.environmentId };
    const p = startPreview(f.canvas, f.container, f.events, config, f.deps,
      { kind: 'lesson', scenario });
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    return { p, scene: config.sceneAssets.vehicle.parent! };
  }
  /**
   * Shifts to D, releases the parking brake and holds the throttle (fires 'moving-off').
   * Returns the time of the last frame, once the stick has reached D.
   */
  function driveOff(f: ReturnType<typeof fixture>): number {
    f.key('KeyS'); shiftTo(f, 'D'); f.key('Space');
    f.frame(20);
    const t0 = travelGate(f, 20);
    f.key('KeyS', 'keyup'); f.key('KeyW');
    return t0;
  }

  it('a lesson actor contact fails the attempt as collision with the actor id', () => {
    const f = fixture();
    // Stationary pedestrian 2 m ahead of the stage 1 spawn (0, 9), heading -z.
    const { p } = startLesson(f, actorLesson('ped-test-blocker', [[0, 4], [0, 3]], 0));
    const t0 = driveOff(f);
    for (let i = 1; i <= 600 && !f.events.onAttemptOutcome.mock.calls.length; i++) {
      f.frame(t0 + i * 1000 / 120);
    }

    expect(f.events.onAttemptOutcome).toHaveBeenCalledOnce();
    expect(f.events.onAttemptOutcome.mock.lastCall?.[0]).toMatchObject({
      stageId: 1, outcome: 'fail', failureReason: 'collision', obstacleId: 'ped-test-blocker',
    });
    expect(f.frames.size).toBe(0);
    p.dispose();
  });

  it('actors do not advance while paused', () => {
    const f = fixture();
    const { p, scene } = startLesson(f, actorLesson('ped-test-walker', [[-9, -12], [9, -12]]));
    const t0 = driveOff(f);
    for (let i = 1; i <= 60; i++) f.frame(t0 + i * 1000 / 120);
    f.key('KeyW', 'keyup');
    const walker = scene.getObjectByName('ped-test-walker')!;
    expect(walker.visible).toBe(true);
    const before = walker.position.x;
    expect(before).toBeGreaterThan(-9);

    p.pause();
    f.setTime(60_000);
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(60_000 + 1000 / 120);

    // One fixed step of travel at 1.4 m/s, plus render interpolation within that step.
    expect(Math.abs(walker.position.x - before)).toBeLessThanOrEqual(2 * 1.4 / 120 + 1e-9);
    p.dispose();
  });

  it('onActors reports the active count', () => {
    const f = fixture();
    const { p } = startLesson(f, actorLesson('ped-test-short', [[-9, -12], [-8, -12]]));
    f.frame(10);
    expect(f.events.onActors).not.toHaveBeenCalled();
    const t0 = driveOff(f);
    for (let i = 1; i <= 360; i++) f.frame(t0 + i * 1000 / 120);

    expect(f.events.onActors.mock.calls).toEqual([[1], [0]]);
    p.dispose();
  });
});

describe('preview NPC cars', () => {
  it('preview builds NPC cars from both models', () => {
    const f = fixture();
    const config = { ...options(), environmentId: 'two-way' as const,
      worldElements: { pedestrians: false, cars: true, obstacles: false } };
    const p = startPreview(f.canvas, f.container, f.events, config, f.deps);
    const actors = config.sceneAssets.vehicle.parent!.getObjectByName('lesson-actors')!;
    const lengths = actors.children
      .filter((wrapper) => wrapper.name.startsWith('car'))
      .map((wrapper) => {
        wrapper.rotation.set(0, 0, 0);
        wrapper.updateMatrixWorld(true);
        const bounds = new Box3();
        wrapper.traverse((node) => {
          if (!(node instanceof Mesh) || node.name.endsWith('Lit')) return;
          node.geometry.computeBoundingBox();
          bounds.union(node.geometry.boundingBox!.clone().applyMatrix4(node.matrixWorld));
        });
        return Math.round(bounds.getSize(new Vector3()).z * 100) / 100;
      });
    // The stand-in vehicle's wheels add a few mm over the model lengths.
    expect(lengths.some((length) => Math.abs(length - 4.35) < 0.03)).toBe(true);
    expect(lengths.some((length) => Math.abs(length - 4.6) < 0.03)).toBe(true);
    p.dispose();
  });
});

describe('preview world elements', () => {
  const ALL_OFF: WorldElements = { pedestrians: false, cars: false, obstacles: false };
  const staticBodies = (world: CANNON.World) =>
    world.bodies.filter((body) => body.type === CANNON.Body.STATIC);

  it('a free drive on a layout map with every element off has no props, prop colliders or actors', () => {
    const f = fixture();
    const config = { ...options(), environmentId: 'alley' as const, worldElements: ALL_OFF };
    const p = startPreview(f.canvas, f.container, f.events, config, f.deps);
    const scene = config.sceneAssets.vehicle.parent!;

    const expected = collidersForEnvironment('alley', ALL_OFF);
    const full = collidersForEnvironment('alley', DEFAULT_WORLD_ELEMENTS);
    expect(full.length).toBeGreaterThan(expected.length);
    expect(propColliders(mapLayouts.alley!.props).length).toBeGreaterThan(0);
    expect(staticBodies(f.world)).toHaveLength(expected.length);
    expect(scene.getObjectByName('map-props')!.children).toHaveLength(0);
    expect(scene.getObjectByName('lesson-actors')!.children).toHaveLength(0);
    p.dispose();
  });

  it('a lesson ignores the free-drive switches and keeps its colliders and actors', () => {
    const base = scenarios[1]!;
    const actor = pedestrian('ped-world-test', [[-9, -12], [9, -12]], turnBackDetour);
    const scenario = {
      ...base,
      actors: [{
        actor, trigger: 'moving-off' as const, delayS: 0,
        checkMoment: 'moving-off' as const, side: 'left' as const,
      }],
    };
    const run = (worldElements: WorldElements) => {
      const f = fixture();
      const config = { ...options(), environmentId: scenario.environmentId, worldElements };
      const p = startPreview(f.canvas, f.container, f.events, config, f.deps,
        { kind: 'lesson', scenario });
      const scene = config.sceneAssets.vehicle.parent!;
      const result = {
        bodies: staticBodies(f.world).length,
        props: scene.getObjectByName('map-props')!.children.length,
        actors: scene.getObjectByName('lesson-actors')!.children.length,
      };
      p.dispose();
      return result;
    };

    const off = run(ALL_OFF);
    expect(off).toEqual(run(DEFAULT_WORLD_ELEMENTS));
    expect(off.bodies).toBe(collidersForScenario(scenario).length);
    expect(off.actors).toBe(1);
  });
});

describe('preview look and seat wiring', () => {
  const DEG = Math.PI / 180;

  /** The view's yaw from straight ahead, + = left; the car stands at the garage's spawn, facing +X. */
  function driverYaw(f: ReturnType<typeof fixture>) {
    const camera = f.renderer.render.mock.calls.filter(([, candidate]) =>
      candidate.name === 'driver-camera').at(-1)![1];
    const d = camera.getWorldDirection(new Vector3());
    return Math.atan2(-d.z, d.x);
  }

  function lookGamepadOptions() {
    const gamepad = gamepadOptions();
    return {
      ...gamepad,
      options: {
        ...gamepad.options,
        calibration: { ...gamepad.options.calibration, lookLeftButton: 3 },
      },
    };
  }

  it('applies mouse look inside the fixed step, independent of the frame rate', () => {
    const yawAt = (hz: number) => {
      const f = fixture();
      const p = createPreview(f.canvas, f.container, f.events, f.deps);
      f.frame(20);
      const frames = hz / 10;
      for (let i = 1; i <= frames; i++) {
        f.mouseMove(-120 / frames, 0);
        f.frame(20 + i * 100 / frames);
      }
      f.frame(130); // one idle step so the interpolated render shows the stepped pose
      expect(f.events.onFault).not.toHaveBeenCalled();
      const yaw = driverYaw(f);
      p.dispose();
      return yaw;
    };
    const at30 = yawAt(30);
    expect(at30).toBeCloseTo(120 * 0.002, 6);
    expect(yawAt(120)).toBeCloseTo(at30, 9);
  });

  it('holds mouse movement until a fixed step consumes it', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.mouseMove(-50, 0);
    f.frame(22);
    expect(driverYaw(f)).toBeCloseTo(0, 9);
    f.frame(30);
    expect(driverYaw(f)).toBeGreaterThan(0); // consumed; rendered between steps
    f.frame(40);
    expect(driverYaw(f)).toBeCloseTo(50 * 0.002, 6);
    p.dispose();
  });

  it('interpolates the rendered look between fixed steps, also on frames with zero steps', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20); // 2 steps, 3.33 ms left over
    f.mouseMove(-100, 0);
    f.frame(26); // 1 step consumes the mouse (0 -> 0.2 rad), alpha 0.12
    const atStep = driverYaw(f);
    expect(atStep).toBeCloseTo(0.2 * 0.12, 6);
    f.frame(30); // 0 steps, alpha 0.6: the view still moves
    const between = driverYaw(f);
    expect(between).toBeGreaterThan(atStep);
    expect(between).toBeCloseTo(0.2 * 0.6, 6);
    f.frame(40); // 1 idle step: previous and current stepped poses agree
    expect(driverYaw(f)).toBeCloseTo(0.2, 6);
    expect(f.events.onFault).not.toHaveBeenCalled();
    p.dispose();
  });

  it('routes non-finite mouse movement to the runtime fault path', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.mouseMove(Number.NaN, 0);
    f.frame(30);
    expect(f.events.onFault).toHaveBeenCalledWith('runtime-error', expect.any(RangeError));
    p.dispose();
  });

  describe('the reversing camera (#164)', () => {
    const frameOf = (f: ReturnType<typeof fixture>) => f.container.querySelector<HTMLElement>('#reversing-frame')!;

    it('shows on the screen in the car when the gear reaches R, without a frame over the main view (#201)', () => {
      const f = fixture();
      const p = startPreview(f.canvas, f.container, f.events, options({ ...settings, reversingCamera: true }), f.deps);
      f.canvas.focus();
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      f.key('KeyS');
      const composites = () => f.renderer.render.mock.calls.filter(([, { name }]) => name === 'reversing-composite').length;
      f.frame(20);
      const inP = composites();
      f.frame(40);
      expect(composites()).toBe(inP);
      shiftTo(f, 'R');
      travelGate(f, 60);
      expect(f.events.onTelemetry.mock.lastCall?.[0].gear).toBe('R');
      expect(composites()).toBeGreaterThan(inP);
      expect(frameOf(f).hidden).toBe(true);
      expect(f.renderer.render.mock.lastCall?.[1].name).toBe('driver-camera');
      p.dispose();
    });

    it('comes with its frame when the gear reaches R, and goes when it leaves R, seen from outside', () => {
      const f = fixture();
      const p = startPreview(f.canvas, f.container, f.events,
        options({ ...settings, cameraMode: 'chase', reversingCamera: true }), f.deps);
      f.canvas.focus();
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      f.key('KeyS');
      f.frame(20);
      expect(frameOf(f).hidden).toBe(true);
      shiftTo(f, 'R');
      const inR = travelGate(f, 40);
      expect(f.events.onTelemetry.mock.lastCall?.[0].gear).toBe('R');
      expect(frameOf(f).hidden).toBe(false);
      expect(frameOf(f).textContent).toContain('Camera lùi');
      expect(f.renderer.render.mock.lastCall?.[1].name).toBe('reversing-composite');
      for (const code of ['ArrowRight', 'ArrowUp', 'ArrowLeft']) { f.key(code); f.key(code, 'keyup'); }
      travelGate(f, inR + 20);
      expect(f.events.onTelemetry.mock.lastCall?.[0].gear).toBe('P');
      expect(frameOf(f).hidden).toBe(true);
      expect(f.renderer.render.mock.lastCall?.[1].name).toBe('chase-camera');
      p.dispose();
      expect(f.container.querySelector('.picture-frame')).toBeNull();
    });
  });

  describe('gamepad combinations (#141)', () => {
    const start = (f: ReturnType<typeof fixture>, mode?: PreviewSessionMode) => {
      const { pad, options: base } = gamepadOptions();
      const hold = (...pressed: number[]) => pad.buttons.forEach((_, index) => {
        const down = pressed.includes(index);
        pad.buttons[index] = { value: Number(down), pressed: down, touched: down };
      });
      const p = startPreview(f.canvas, f.container, f.events, {
        ...base, calibration: calibrationForProfile('xbox-series-x', 'wheel'),
        environmentId: mode?.kind === 'lesson' ? mode.scenario.environmentId : base.environmentId,
      }, f.deps, mode);
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      f.frame(20);
      return { p, hold };
    };

    it('reports a view switch once and keeps driving', () => {
      const f = fixture();
      const { p, hold } = start(f);
      hold(9);
      f.frame(40);
      hold(9, 12);
      f.frame(60);
      f.frame(80);
      expect(f.events.onViewSwitch.mock.calls).toEqual([['camera']]);
      expect(f.events.onPaused).not.toHaveBeenCalled();
      expect(f.frames.size).toBe(1);
      p.dispose();
    });

    it('stops the frame when the listener closes the drive', () => {
      const f = fixture();
      const { p, hold } = start(f);
      f.events.onViewSwitch.mockImplementation(() => p.dispose());
      hold(9);
      f.frame(40);
      hold(9, 13);
      const step = vi.spyOn(f.world, 'step');
      f.frame(60);
      expect(f.events.onViewSwitch).toHaveBeenCalledWith('sensors');
      expect(step).not.toHaveBeenCalled();
      expect(f.events.onFault).not.toHaveBeenCalled();
    });

    it('R3 + D-pad down confirms a lesson step that asks for it', () => {
      const f = fixture();
      const base = scenarios[1]!;
      const step = { ...base.steps[0]!, required: [{ kind: 'acknowledgement' as const }] };
      const { p, hold } = start(f, { kind: 'lesson', scenario: { ...base, steps: [step, base.steps[1]!] } });
      hold(11);
      f.frame(40);
      hold(11, 13);
      f.frame(60);
      expect(f.events.onLessonUpdate.mock.lastCall?.[0]).toMatchObject({
        stepIndex: 1, acknowledgedStepIds: [step.id],
      });
      p.dispose();
    });
  });

  it('glances while a gamepad look button is held and eases back after a pause drops it', async () => {
    const f = fixture();
    const gamepad = lookGamepadOptions();
    const p = startPreview(f.canvas, f.container, f.events, gamepad.options, f.deps);
    f.canvas.focus();
    await p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(20);
    gamepad.pad.buttons[3] = { value: 1, pressed: true, touched: true };
    // A held left glance stages the left mirror first, then settles at the shoulder.
    for (let i = 1; i <= 48; i++) f.frame(20 + i * 1000 / 60);
    expect(driverYaw(f)).toBeLessThan(90 * DEG);
    for (let i = 49; i <= 96; i++) f.frame(20 + i * 1000 / 60);
    expect(driverYaw(f)).toBeCloseTo(110 * DEG, 1);

    f.key('Escape');
    expect(f.events.onPaused).toHaveBeenCalledWith('user');
    gamepad.pad.buttons[3] = { value: 0, pressed: false, touched: false };
    await p.requestPointerLock();
    expect(p.resume()).toBe(true);
    let t = 2000;
    f.frame(t);
    f.frame(t += 1000 / 60);
    const easing = driverYaw(f);
    expect(easing).toBeLessThan(110 * DEG);
    expect(easing).toBeGreaterThan(60 * DEG);
    for (let i = 0; i < 60; i++) f.frame(t += 1000 / 60);
    expect(driverYaw(f)).toBeCloseTo(0, 3);
    expect(f.events.onFault).not.toHaveBeenCalled();
    p.dispose();
  });

  it('eases back to centre on recenterView instead of snapping', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.mouseMove(-400, 0);
    f.frame(30);
    f.frame(40);
    expect(driverYaw(f)).toBeCloseTo(0.8, 6);
    p.recenterView();
    let t = 40;
    f.frame(t += 1000 / 60);
    expect(driverYaw(f)).toBeLessThan(0.8);
    expect(driverYaw(f)).toBeGreaterThan(0.2);
    for (let i = 0; i < 60; i++) f.frame(t += 1000 / 60);
    expect(driverYaw(f)).toBeCloseTo(0, 3);
    p.dispose();
  });

  it.each(['driver', 'chase'] as const)('straightens the %s view at once while paused (#233)', (cameraMode) => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps, { ...options(), settings: { ...settings, cameraMode } });
    const view = () => f.renderer.render.mock.calls.filter(([, camera]) =>
      camera.name === `${cameraMode}-camera`).at(-1)![1].getWorldDirection(new Vector3());
    f.frame(20);
    const straight = view();
    f.mouseMove(-400, 60);
    f.frame(40);
    f.key('Escape');
    expect(view().distanceTo(straight)).toBeGreaterThan(0.3);
    expect(p.viewCentred()).toBe(false);
    f.renderer.render.mockClear();
    p.recenterView();
    expect(view().distanceTo(straight)).toBeLessThan(1e-6);
    expect(p.viewCentred()).toBe(true);
    // The head leans when it turns, so a mirror that was in view before shows something else now.
    expect(f.renderer.render.mock.calls.some(([, camera]) => camera.name === 'mirror-rear-camera')).toBe(true);
    p.dispose();
  });

  it('keeps the straight view when the drive goes on after a reset while paused (#233)', async () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    f.mouseMove(-400, 0);
    f.frame(40);
    f.key('Escape');
    p.recenterView();
    await p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(60);
    f.frame(80);
    expect(driverYaw(f)).toBeCloseTo(0, 6);
    p.dispose();
  });

  it.each(['driver', 'chase'] as const)('reflects the reset aim at once while paused, %s view (#233)', (cameraMode) => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps, { ...options(), settings: { ...settings, cameraMode } });
    const rear = () => {
      const call = f.renderer.render.mock.calls.filter(([, camera]) => camera.name === 'mirror-rear-camera').at(-1);
      return call?.[1].getWorldDirection(new Vector3());
    };
    f.frame(20);
    const aimed = rear()!;
    const tilt = { yawRad: 0.1, pitchRad: 0.05 };
    p.setMirrorOffsets({ rear: tilt, left: tilt, right: tilt });
    for (let t = 1; t <= 40; t++) f.frame(20 + t * 1000 / 60);
    f.key('Escape');
    expect(rear()!.distanceTo(aimed)).toBeGreaterThan(0.05);
    f.renderer.render.mockClear();
    p.resetMirrors();
    expect(rear()?.distanceTo(aimed)).toBeLessThan(1e-6);
    expect(f.renderer.render.mock.calls.some(([, camera]) => camera.name === `${cameraMode}-camera`)).toBe(true);
    p.dispose();
  });

  it('moves the driver camera and DriverSeat with the seat offset, clamped to the vehicle range', () => {
    const f = fixture();
    const previewOptions = options();
    const seat = previewOptions.sceneAssets.vehicle.getObjectByName('DriverSeat')!;
    const authored = seat.position.clone();
    const p = startPreview(f.canvas, f.container, f.events, previewOptions, f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    f.frame(20);
    const cameraAt = () => f.renderer.render.mock.calls.filter(([, candidate]) =>
      candidate.name === 'driver-camera').at(-1)![1].position.clone();
    const before = cameraAt();
    p.setSeatOffset({ foreAftM: 1, heightM: -1 });
    f.frame(30);
    expect(seat.position.z).toBeCloseTo(authored.z + 0.1, 9);
    expect(seat.position.y).toBeCloseTo(authored.y - 0.03, 9);
    expect(cameraAt().distanceTo(before)).toBeCloseTo(Math.hypot(0.1, 0.03), 3);
    p.dispose();
  });

  it('allows seat adjustment only while the car is held', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    expect(p.seatAdjustAllowed()).toBe(true);
    f.key('KeyS'); shiftTo(f, 'D'); f.key('Space');
    f.frame();
    f.frame();
    expect(p.seatAdjustAllowed()).toBe(false);
    p.dispose();
  });

  it('reports seat adjustment from the state after the latest step, not the frame start', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    expect(p.seatAdjustAllowed()).toBe(true);
    f.key('KeyS'); shiftTo(f, 'D'); f.key('Space');
    f.frame();
    expect(p.seatAdjustAllowed()).toBe(false);
    p.pause();
    expect(p.seatAdjustAllowed()).toBe(false);
    p.dispose();
  });

  it('re-renders the moved camera when the seat changes while paused', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    const cameraAt = () => f.renderer.render.mock.calls.filter(([, candidate]) =>
      candidate.name === 'driver-camera').at(-1)![1].position.clone();
    const before = cameraAt();
    const renders = f.renderer.render.mock.calls.length;
    p.setSeatOffset({ foreAftM: 0.1, heightM: 0 });
    expect(f.renderer.render.mock.calls.length).toBeGreaterThan(renders);
    expect(cameraAt().distanceTo(before)).toBeCloseTo(0.1, 3);
    p.dispose();
  });

  it('draws the paused picture again when the window changes its size, which clears the canvas (#232)', () => {
    const f = fixture();
    const p = createPreview(f.canvas, f.container, f.events, f.deps);
    f.frame(20);
    const pictures = () => f.renderer.render.mock.calls.filter(([, camera]) => camera.name === 'driver-camera').length;
    const running = pictures();
    f.setSize(1024, 600);
    window.dispatchEvent(new Event('resize'));
    expect(pictures()).toBe(running);
    f.key('Escape');
    f.setSize(1366, 768);
    window.dispatchEvent(new Event('resize'));
    expect(pictures()).toBe(running + 1);
    expect(f.renderer.setSize).toHaveBeenLastCalledWith(1366, 768, false);
    p.dispose();
  });

  it('re-renders the paused frame with new view settings', () => {
    const f = fixture();
    const initial = {
      ...settings, driverFovDeg: 72, cameraMode: 'chase' as const,
      overhead: true, trajectory: true,
    };
    const p = startPreview(f.canvas, f.container, f.events, { ...options(), settings: initial }, f.deps);
    const scene = f.renderer.render.mock.calls[0]![0];
    const renders = f.renderer.render.mock.calls.length;
    p.updateSettings({
      ...initial, cameraMode: 'driver', overhead: false, trajectory: false, driverFovDeg: 75,
    });
    const after = f.renderer.render.mock.calls.slice(renders).map(([, camera]) => camera);
    expect(after.length).toBeGreaterThan(0);
    const main = after.filter((camera) => camera.name === 'driver-camera').at(-1);
    if (!(main instanceof PerspectiveCamera)) throw new Error('Driver camera was not rendered');
    expect(main.fov).toBe(75);
    expect(after.some((camera) => camera.name === 'chase-camera')).toBe(false);
    expect(after.some((camera) => camera.name === 'overhead-ground-camera')).toBe(false);
    expect(scene.getObjectByName('trajectory-estimate')?.visible).toBe(false);
    p.dispose();
  });

  it('does not render synchronously from updateSettings while running', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    f.frame(20);
    const renders = f.renderer.render.mock.calls.length;
    p.updateSettings({ ...settings, driverFovDeg: 75 });
    expect(f.renderer.render.mock.calls.length).toBe(renders);
    p.dispose();
  });

  it('refreshes the mirrors in the paused re-render after a seat change', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    const mirrorCalls = () => f.renderer.render.mock.calls.filter(([, camera]) =>
      camera.name.startsWith('mirror-'));
    const mirrorsBefore = mirrorCalls().length;
    const leftBefore = mirrorCalls().filter(([, camera]) =>
      camera.name === 'mirror-left-camera').at(-1)![1].position.clone();
    p.setSeatOffset({ foreAftM: 0.1, heightM: 0 });
    // The passenger mirror is out of view for a driver who looks ahead.
    expect(mirrorCalls().length).toBe(mirrorsBefore + 2);
    const leftAfter = mirrorCalls().filter(([, camera]) =>
      camera.name === 'mirror-left-camera').at(-1)![1].position;
    expect(leftAfter.distanceTo(leftBefore)).toBeGreaterThan(0.01);
    p.dispose();
  });
});

describe('preview observation checks', () => {
  type Settings = PrototypeOptions['settings'];
  const LOOK_LEFT = 1;
  const LOOK_RIGHT = 2;
  const LOOK_BACK = 3;
  const STEP_MS = 1000 / 120;

  function startStage(
    f: ReturnType<typeof fixture>, stageId: 2 | 6, config: PrototypeOptions = options(),
  ) {
    const scenario = scenarios[stageId]!;
    const p = startPreview(f.canvas, f.container, f.events,
      { ...config, environmentId: scenario.environmentId }, f.deps, { kind: 'lesson', scenario });
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    return p;
  }
  /**
   * Keyboard: brake, select R and release the parking brake at rest; the car then creeps back.
   * Returns the time of the last frame, once the stick has reached R.
   */
  function selectReverse(f: ReturnType<typeof fixture>, t: number): number {
    f.key('KeyS'); shiftTo(f, 'R'); f.key('Space');
    f.frame(t);
    const end = travelGate(f, t);
    f.key('KeyS', 'keyup');
    return end;
  }
  function runUntilOutcome(f: ReturnType<typeof fixture>, from: number, steps: number) {
    let t = from;
    for (let i = 0; i < steps && !f.events.onAttemptOutcome.mock.calls.length; i++) f.frame(t += STEP_MS);
    return t;
  }
  function lastOutcome(f: ReturnType<typeof fixture>) {
    return f.events.onAttemptOutcome.mock.lastCall?.[0];
  }

  it('fails a medium-tier reverse without observation', () => {
    const f = fixture();
    const p = startStage(f, 6);
    f.frame(20);
    runUntilOutcome(f, selectReverse(f, 40), 600);

    expect(f.events.onAttemptOutcome).toHaveBeenCalledOnce();
    expect(lastOutcome(f)).toMatchObject({
      stageId: 6, outcome: 'fail', failureReason: 'missed-observation',
    });
    expect(lastOutcome(f)!.observations[0]).toMatchObject({ moment: 'reverse' });
    expect(f.frames.size).toBe(0);
    p.dispose();
  });

  it('a reversing camera is an aid, never an observation, and only once it has shown (#164)', () => {
    const f = fixture();
    const p = startStage(f, 6, options({ ...settings, reversingCamera: true }));
    f.frame(20);
    runUntilOutcome(f, selectReverse(f, 40), 600);
    // On the screen in the dashboard, where the learner looks at it.
    expect(f.renderer.render.mock.calls.slice(-20).map(([, camera]) => camera.name)).toContain('reversing-composite');
    const summary = lastOutcome(f)!;
    expect(summary).toMatchObject({ outcome: 'fail', failureReason: 'missed-observation', usedAids: ['reversing-camera'] });
    expect(summary.observations[0]).toMatchObject({ moment: 'reverse', performed: [] });
    p.dispose();

    const forward = fixture();
    const q = startStage(forward, 6, options({ ...settings, reversingCamera: true, overhead: true }));
    forward.frame(20);
    forward.key('KeyS'); shiftTo(forward, 'D'); forward.key('Space');
    const end = travelGate(forward, 40);
    forward.key('KeyS', 'keyup');
    forward.key('KeyW');
    runUntilOutcome(forward, end, 120 * 30);
    expect(lastOutcome(forward)).toMatchObject({ outcome: 'fail', usedAids: ['360'] });
    q.dispose();
  });

  it('a look into a round mirror of the map is no check of the mirror of the car beside it (#202)', () => {
    const lesson = scenarios[6]!, contract = deriveVehicleAssetContract(profiles.sedan), seat = contract.driverEyeLocalM;
    // On the lessons' part of the basement: the round mirror in the corner hangs 14 degrees beside that of the car.
    const spawn = { positionM: [-7, lesson.spawnByVehicle.sedan.positionM[1], 0] as const, yawRad: Math.PI };
    const scenario = { ...lesson, spawnByVehicle: { ...lesson.spawnByVehicle, sedan: spawn } };
    const pose: BodyPose = { positionM: spawn.positionM, rotation: [0, 1, 0, 0] };
    const [round] = roundMirrorsInView(mapLayouts.garage.roundMirrors!, [], pose, seat)
      .filter(([x, , z]) => x > 0 && z < 0);
    const rear = lookPoseToward(seat, mirrorCentres(contract.mirrors).rear), at = lookPoseToward(seat, round!);
    const done = (look: LookPose) => {
      const f = fixture(), onObservationPrompt = vi.fn();
      const p = startPreview(f.canvas, f.container, { ...f.events, onObservationPrompt }, mapOptions('garage'), f.deps,
        { kind: 'lesson', scenario });
      f.canvas.focus();
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      f.frame(20);
      // 2 mrad per pixel.
      f.mouseMove(-look.yawRad / 0.002, -look.pitchRad / 0.002);
      for (let t = 40; t < 2000; t += STEP_MS) f.frame(t);
      p.dispose();
      return onObservationPrompt.mock.lastCall![0].done;
    };
    expect(done(rear)).toEqual(['mirror-rear']);
    expect(done(at)).toEqual([]);
  });

  it('easy-tier reverse without observation is recorded, not failed', () => {
    const f = fixture();
    const p = startStage(f, 2);
    f.frame(20);
    const reversing = selectReverse(f, 40);
    // Keep reversing on the throttle until the attempt ends some other way.
    f.key('KeyW');
    runUntilOutcome(f, reversing, 120 * 30);

    expect(f.events.onAttemptOutcome).toHaveBeenCalledOnce();
    const summary = lastOutcome(f)!;
    expect(summary.failureReason).not.toBe('missed-observation');
    expect(summary.observations[0]).toMatchObject({ moment: 'reverse' });
    expect(summary.observations[0]!.missed.length).toBeGreaterThan(0);
    p.dispose();
  });

  it('reports observation prompts', () => {
    const f = fixture();
    const onObservationPrompt = vi.fn();
    const events = { ...f.events, onObservationPrompt };
    const scenario = scenarios[4]!;
    const p = startPreview(f.canvas, f.container, events,
      mapOptions(scenario.environmentId), f.deps, { kind: 'lesson', scenario });
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(20);
    expect(onObservationPrompt.mock.lastCall?.[0]).toMatchObject({ moment: 'moving-off' });
    const before = onObservationPrompt.mock.calls.length;
    f.key('KeyS'); shiftTo(f, 'R');
    f.frame(40);
    travelGate(f, 40);

    expect(onObservationPrompt.mock.calls.length).toBe(before + 1);
    expect(onObservationPrompt.mock.lastCall?.[0]).toMatchObject({
      moment: 'reverse', side: null,
      required: ['mirror-rear', 'mirror-left', 'mirror-right', 'rear-window'], done: [],
    });
    p.dispose();
  });

  it('clears the observation prompt when the attempt ends', () => {
    const f = fixture();
    const onObservationPrompt = vi.fn();
    const events = { ...f.events, onObservationPrompt };
    const scenario = scenarios[6]!;
    const p = startPreview(f.canvas, f.container, events,
      { ...options(), environmentId: scenario.environmentId }, f.deps, { kind: 'lesson', scenario });
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(20);
    runUntilOutcome(f, selectReverse(f, 40), 600);

    expect(f.events.onAttemptOutcome).toHaveBeenCalledOnce();
    expect(onObservationPrompt.mock.lastCall).toEqual([null]);
    p.dispose();
  });

  it('does not report observation prompts in the sandbox', () => {
    const f = fixture();
    const onObservationPrompt = vi.fn();
    const p = createPreview(f.canvas, f.container, { ...f.events, onObservationPrompt }, f.deps);
    f.frame(20);
    f.key('KeyS'); shiftTo(f, 'R');
    f.frame(40);
    travelGate(f, 40);
    expect(f.events.onTelemetry.mock.lastCall?.[0].gear).toBe('R');
    expect(onObservationPrompt).not.toHaveBeenCalled();
    p.dispose();
  });

  /** Gamepad session with all three glance buttons, in the given camera mode. */
  function glanceOptions(cameraMode: Settings['cameraMode']) {
    const gamepad = gamepadOptions();
    return {
      pad: gamepad.pad,
      options: {
        ...gamepad.options,
        settings: { ...settings, cameraMode },
        calibration: {
          ...gamepad.options.calibration,
          lookLeftButton: LOOK_LEFT, lookRightButton: LOOK_RIGHT, lookBackButton: LOOK_BACK,
        },
      },
    };
  }
  type Pad = ReturnType<typeof testGamepad>;
  function press(pad: Pad, index: number, down: boolean) {
    pad.buttons[index] = { value: down ? 1 : 0, pressed: down, touched: down };
  }
  function hold(f: ReturnType<typeof fixture>, t: number, seconds: number) {
    for (let i = 0; i < seconds * 120; i++) f.frame(t += STEP_MS);
    return t;
  }
  /**
   * Holding right stages the rear then the right mirror, left stages the left mirror and back
   * reaches the rear window: every reverse target, the way a driver checks before reversing.
   */
  function glanceAround(f: ReturnType<typeof fixture>, pad: Pad, t: number) {
    for (const [button, seconds] of [[LOOK_RIGHT, 1.8], [LOOK_LEFT, 1], [LOOK_BACK, 1]] as const) {
      press(pad, button, true);
      t = hold(f, t, seconds);
      press(pad, button, false);
    }
    return hold(f, t, 0.5);
  }
  /** Gamepad: brake, R and parking-brake release at rest, then the brake comes off. */
  function padReverse(f: ReturnType<typeof fixture>, pad: Pad, t: number) {
    press(pad, 6, true);
    t = hold(f, t, 0.1);
    press(pad, 4, true); press(pad, 0, true);
    t = hold(f, t, 5 * SHIFT_STEP_S);
    press(pad, 4, false); press(pad, 0, false);
    t = hold(f, t, 0.1);
    press(pad, 6, false);
    return t;
  }

  it.each(['driver', 'chase'] as const)('judges held glances in the %s camera', async (cameraMode) => {
    const f = fixture();
    const onObservationPrompt = vi.fn();
    const gamepad = glanceOptions(cameraMode);
    const scenario = scenarios[6]!;
    const p = startPreview(f.canvas, f.container, { ...f.events, onObservationPrompt },
      { ...gamepad.options, environmentId: scenario.environmentId }, f.deps,
      { kind: 'lesson', scenario });
    f.canvas.focus();
    await p.requestPointerLock();
    expect(p.resume()).toBe(true);
    let t = 20;
    f.frame(t);
    t = glanceAround(f, gamepad.pad, t);
    t = padReverse(f, gamepad.pad, t);

    const reversePrompt = onObservationPrompt.mock.calls.map(([prompt]) => prompt)
      .filter((prompt) => prompt?.moment === 'reverse').at(-1);
    if (cameraMode === 'driver') {
      expect(reversePrompt?.done).toEqual(['mirror-rear', 'mirror-left', 'mirror-right', 'rear-window']);
    } else {
      expect(reversePrompt?.done).toEqual([]);
    }
    runUntilOutcome(f, t, 240);
    if (cameraMode === 'driver') {
      expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
      // The reverse really started and was judged.
      expect(f.events.onTelemetry.mock.lastCall?.[0].signedSpeedMps).toBeLessThan(-0.2);
    } else {
      // Chase camera looks do not count.
      expect(lastOutcome(f)).toMatchObject({ outcome: 'fail', failureReason: 'missed-observation' });
    }
    expect(f.events.onFault).not.toHaveBeenCalled();
    p.dispose();
  });
});

describe('controller rumble in the preview', () => {
  function startGamepad(
    f: ReturnType<typeof fixture>,
    pad: unknown = testGamepad(),
    overrides: Partial<PrototypeOptions> = {},
    mode?: Parameters<typeof startPreview>[5],
  ) {
    const gamepad = gamepadOptions();
    const prototype = { ...gamepad.options, getGamepads: () => [pad as Gamepad], ...overrides };
    const p = startPreview(f.canvas, f.container, f.events, prototype, f.deps, mode);
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    return p;
  }
  function spies(pad: ReturnType<typeof testGamepad>) {
    return {
      play: vi.spyOn(pad.vibrationActuator, 'playEffect'),
      reset: vi.spyOn(pad.vibrationActuator, 'reset'),
    };
  }
  /** Presses and releases the parking-brake button (0) over two frames: one 'parking-brake' tap. */
  function tapParkingBrake(f: ReturnType<typeof fixture>, pad: ReturnType<typeof testGamepad>, t: number): number {
    pad.buttons[0]!.pressed = true; pad.buttons[0]!.value = 1;
    f.frame(t);
    pad.buttons[0]!.pressed = false; pad.buttons[0]!.value = 0;
    f.frame(t + 1000 / 60);
    return t + 1000 / 60;
  }
  const lastRumble = () => vi.mocked(rumbleModule.createRumble).mock.results.at(-1)!.value as rumbleModule.Rumble;

  it('taps the selected pad for a parking-brake change without unlocking audio', () => {
    const f = fixture();
    const pad = testGamepad();
    const { play } = spies(pad);
    const p = startGamepad(f, pad);
    f.frame(20);
    tapParkingBrake(f, pad, 40);
    expect(play).toHaveBeenCalledWith('dual-rumble', {
      startDelay: 0, duration: 140, strongMagnitude: expect.closeTo(0.42), weakMagnitude: expect.closeTo(0.35),
    });
    p.dispose();
  });

  it.each([
    ['user pause', (p: ReturnType<typeof startPreview>) => p.pause()],
    ['window blur', () => window.dispatchEvent(new Event('blur'))],
    ['visibility hide', () => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
    }],
    ['controller disconnect', (_p: ReturnType<typeof startPreview>, f: ReturnType<typeof fixture>,
      pad: ReturnType<typeof testGamepad>) => { pad.connected = false; f.frame(500); }],
  ])('stops rumble on %s', (_name, end) => {
    const f = fixture();
    const pad = testGamepad();
    const p = startGamepad(f, pad);
    f.frame(20);
    const stop = vi.spyOn(lastRumble(), 'stop');
    end(p, f, pad);
    expect(f.events.onPaused).toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
    p.dispose();
  });

  it('resets the pad on a user pause when the last tap was not from the final frame', () => {
    const f = fixture();
    const pad = testGamepad();
    const { reset } = spies(pad);
    const p = startGamepad(f, pad);
    f.frame(20);
    pad.buttons[0]!.pressed = true; pad.buttons[0]!.value = 1;
    f.frame(40);
    pad.buttons[0]!.pressed = false; pad.buttons[0]!.value = 0;
    f.frame(56);
    reset.mockClear();
    p.pause();
    expect(reset).toHaveBeenCalledOnce();
    p.dispose();
  });

  it('stops rumble when a lesson attempt ends', () => {
    const f = fixture();
    const pad = testGamepad();
    const scenario = scenarios[4]!;
    const { environmentId, sceneAssets } = mapOptions(scenario.environmentId);
    const p = startGamepad(f, pad, { environmentId, sceneAssets }, { kind: 'lesson', scenario });
    const stop = vi.spyOn(lastRumble(), 'stop');
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    const front = -deriveGeometry(profiles.sedan).frontAxleZ;
    body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), -Math.PI / 2);
    body.position.x = 4.05 - 0.1 - front;
    body.position.z = 0;
    body.velocity.setZero();
    body.angularVelocity.setZero();
    f.frame(20);
    expect(f.events.onAttemptOutcome).toHaveBeenCalled();
    expect(stop).toHaveBeenCalled();
    p.dispose();
  });

  it('stops rumble on a fault', () => {
    const f = fixture();
    const pad = testGamepad();
    const p = startGamepad(f, pad);
    f.frame(20);
    const stop = vi.spyOn(lastRumble(), 'stop');
    f.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    expect(f.events.onFault).toHaveBeenCalledWith('context-lost');
    expect(stop).toHaveBeenCalled();
    p.dispose();
  });

  it('resets the pad on dispose', () => {
    const f = fixture();
    const pad = testGamepad();
    const { reset } = spies(pad);
    const p = startGamepad(f, pad);
    f.frame(20);
    tapParkingBrake(f, pad, 40);
    reset.mockClear();
    p.dispose();
    expect(reset).toHaveBeenCalled();
  });

  it('lets the final impact ring on a contact pause', () => {
    const f = fixture();
    const pad = testGamepad();
    const { play, reset } = spies(pad);
    startGamepad(f, pad);
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    driveIntoWall(body);
    f.frame(100);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    const last = (play.mock.calls.at(-1) as unknown[] | undefined)?.[1] as { duration: number } | undefined;
    expect(last?.duration).toBeGreaterThanOrEqual(200);
    expect(reset).not.toHaveBeenCalled();
  });

  it('stops rumble on a source or calibration change', () => {
    const f = fixture();
    const pad = testGamepad();
    const p = startGamepad(f, pad);
    f.frame(20);
    p.pause();
    const stop = vi.spyOn(lastRumble(), 'stop');
    p.setCalibration({ ...gamepadOptions().options.calibration, deviceId: 'other' });
    expect(stop).toHaveBeenCalledTimes(1);
    p.selectSource('keyboard');
    expect(stop).toHaveBeenCalledTimes(2);
    p.dispose();
  });

  it('resets the old pad when calibration changes after a contact stop', () => {
    const f = fixture();
    const pad = testGamepad();
    const { reset } = spies(pad);
    const p = startGamepad(f, pad);
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    driveIntoWall(body);
    f.frame(100);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    // The impact from the final step rings out, so the contact pause sends no reset yet.
    expect(reset).not.toHaveBeenCalled();
    f.setTime(2000);
    p.setCalibration({ ...gamepadOptions().options.calibration, deviceId: 'other' });
    expect(reset).toHaveBeenCalledOnce();
    p.dispose();
  });

  it('does not rumble with the keyboard source', () => {
    const f = fixture();
    const pad = testGamepad();
    const { play } = spies(pad);
    const p = startPreview(f.canvas, f.container, f.events,
      { ...options(), getGamepads: () => [pad as unknown as Gamepad] }, f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.key('Space');
    f.frame(20);
    f.key('Space', 'keyup');
    f.frame(40);
    expect(f.events.onTelemetry.mock.lastCall?.[0].parkingBrake).toBe(false);
    expect(play).not.toHaveBeenCalled();
    p.dispose();
  });

  it('does not change the simulation', () => {
    function run(pad: unknown, rumbleEnabled: boolean) {
      const f = fixture();
      const typed = pad as ReturnType<typeof testGamepad>;
      const p = startGamepad(f, pad, { settings: { ...settings, rumbleEnabled } });
      f.frame(20);
      let t = tapParkingBrake(f, typed, 40);
      typed.buttons[6]!.value = 1;
      typed.buttons[5]!.pressed = true; typed.buttons[5]!.value = 1;
      for (let i = 1; i <= 60; i++) f.frame(t += 1000 / 60);
      typed.buttons[5]!.pressed = false; typed.buttons[5]!.value = 0;
      typed.buttons[6]!.value = 0;
      typed.buttons[7]!.value = 1;
      for (let i = 1; i <= 120; i++) f.frame(t += 1000 / 60);
      const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
      const telemetry = f.events.onTelemetry.mock.lastCall?.[0];
      const result = {
        position: body.position.toArray(), velocity: body.velocity.toArray(),
        gear: telemetry.gear, parkingBrake: telemetry.parkingBrake, speed: telemetry.signedSpeedMps,
      };
      p.dispose();
      return result;
    }
    const rumbling = testGamepad();
    const play = vi.spyOn(rumbling.vibrationActuator, 'playEffect');
    const withRumble = run(rumbling, true);
    const without = run({ ...testGamepad(), vibrationActuator: null }, false);
    expect(play).toHaveBeenCalled();
    expect(withRumble.speed).toBeGreaterThan(0.1);
    expect(withRumble).toEqual(without);
  });

  it('turns rumble off through updateSettings', () => {
    const f = fixture();
    const pad = testGamepad();
    const { play, reset } = spies(pad);
    const p = startGamepad(f, pad);
    f.frame(20);
    pad.buttons[0]!.pressed = true; pad.buttons[0]!.value = 1;
    f.frame(40);
    reset.mockClear();
    p.updateSettings({ ...settings, rumbleEnabled: false });
    expect(reset).toHaveBeenCalled();
    const calls = play.mock.calls.length;
    pad.buttons[0]!.pressed = false; pad.buttons[0]!.value = 0;
    f.frame(60);
    tapParkingBrake(f, pad, 80);
    expect(play.mock.calls.length).toBe(calls);
    p.dispose();
  });
});

describe('weather conditions in the preview', () => {
  function spyGrip() {
    const grips: number[] = [];
    const real = rigModule.createVehicleRig;
    vi.spyOn(rigModule, 'createVehicleRig').mockImplementation((...args) => {
      const rig = real(...args);
      const setGrip = rig.setGrip.bind(rig);
      rig.setGrip = (m) => { grips.push(m); setGrip(m); };
      return rig;
    });
    return grips;
  }
  function start(f: ReturnType<typeof fixture>, environmentId: 'roadside' | 'garage', weather: 'storm' | 'clear') {
    const p = startPreview(f.canvas, f.container, f.events,
      { ...mapOptions(environmentId), conditions: { timeOfDay: 'noon', weather } }, f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    return p;
  }

  it('applies wet grip outdoors in a storm', () => {
    const grips = spyGrip();
    const f = fixture();
    const p = start(f, 'roadside', 'storm');
    f.frame(20);
    expect(grips.length).toBeGreaterThan(0);
    expect(grips.at(-1)).toBe(0.55);
    p.dispose();
  });

  it('keeps full grip in the covered garage in a storm', () => {
    const grips = spyGrip();
    const f = fixture();
    const p = start(f, 'garage', 'storm');
    f.frame(20);
    expect(grips.length).toBeGreaterThan(0);
    expect(grips.at(-1)).toBe(1);
    p.dispose();
  });

  it.each(['sedan', 'cuv'] as const)(
    'tells the soundscape how near the street a %s is, and exactly 0 on the parking floor', (vehicleId) => {
      const f = fixture();
      const { pad, options: gamepad } = gamepadOptions();
      const p = startPreview(f.canvas, f.container, f.events,
        { ...gamepad, vehicleId, environmentId: 'garage', worldElements: { pedestrians: false, cars: false, obstacles: false } }, f.deps);
      const rumble = vi.mocked(rumbleModule.createRumble).mock.results.at(-1)!.value as rumbleModule.Rumble;
      const heard: (number | undefined)[] = [];
      vi.spyOn(rumble, 'drive').mockImplementation(({ ambience }) => { heard.push(ambience?.nearOutside); });
      void p.requestPointerLock();
      expect(p.resume()).toBe(true);
      const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
      let time = 0;
      const frames = (n: number) => { for (let i = 0; i < n; i++) f.frame(time += 20); };
      // Rolling fast and braking hard on the floor pitches the car on its springs.
      body.position.set(basement.westLineX, body.position.y, 10);
      body.quaternion.set(0, 0, 0, 1);
      body.velocity.set(0, 0, -4);
      pad.buttons[6]!.value = 1; pad.buttons[6]!.pressed = true;
      frames(50);
      expect(heard.length).toBeGreaterThan(20);
      expect(new Set(heard)).toEqual(new Set([0]));

      body.position.set(0, profiles[vehicleId].centerOfMassHeightM + basement.topY, basement.topLineZ);
      body.velocity.setZero();
      frames(20);
      expect(heard.at(-1)).toBe(1);
      p.dispose();
    });

  it('tells the soundscape 0 on another map', () => {
    const f = fixture();
    const p = start(f, 'roadside', 'clear');
    const rumble = vi.mocked(rumbleModule.createRumble).mock.results.at(-1)!.value as rumbleModule.Rumble;
    const drive = vi.spyOn(rumble, 'drive');
    f.frame(20);
    expect(drive.mock.calls.at(-1)![0].ambience).toMatchObject({ covered: false, nearOutside: 0 });
    p.dispose();
  });

  it('lights the map under its lamps from the first picture on, as the time, the mode and the graphics want', () => {
    const lit = (at: readonly [number, number, number], kind: string, only?: string) => ({ at, kind, dir: [1, 0], only });
    const start = (timeOfDay: 'noon' | 'night', preset: 'high' | 'performance' = 'high') => {
      const f = fixture();
      const config = { ...mapOptions('roadside'), conditions: { timeOfDay, weather: 'clear' }, settings: { ...settings, preset } } as const;
      const list = new Group();
      list.name = 'Lamps';
      list.userData = { shining: 'SignsLit', shines: [0, 0, 3, 0], lamps: [lit([0, 6, 0], 'street'), lit([0, 6, 9], 'street', 'lesson')] };
      const signs = new Mesh(new BufferGeometry().setFromPoints([0, 1, 2].map((x) => new Vector3(x, 3, 0))), new MeshBasicMaterial());
      signs.name = 'SignsLit';
      signs.geometry.setAttribute('color', signs.geometry.attributes.position!.clone());
      config.sceneAssets.environment.add(list, signs);
      const p = startPreview(f.canvas, f.container, f.events, config, f.deps);
      const light = config.sceneAssets.vehicle.parent!.getObjectByName('lamp-light') as Mesh<BufferGeometry> | undefined;
      const drawn = { corners: light?.geometry.attributes.position!.count ?? 0, signs: signs.material };
      p.dispose();
      expect(light?.parent ?? null).toBeNull();
      return drawn;
    };
    const night = start('night'), simple = start('night', 'performance'), noon = start('noon');
    expect(simple.corners).toBeGreaterThan(0);
    // One cone: the lamp of the lessons is not in this free drive.
    expect(night.corners - simple.corners).toBe(4);
    expect(noon.corners).toBe(0);
    expect(night.signs).toBeInstanceOf(MeshBasicMaterial);
    expect(noon.signs).toBeInstanceOf(MeshLambertMaterial);
  });

  it.each([['garage', 4], ['carpark', 7]] as const)(
    'has live round mirrors in the %s, and the painted ones alone in the "performance" preset (#202)', (environmentId, count) => {
      expect(mapLayouts[environmentId].roundMirrors).toHaveLength(count);
      for (const preset of ['high', 'balanced', 'performance'] as const) {
        const f = fixture();
        const config = { ...mapOptions(environmentId), settings: { ...settings, preset } };
        const p = startPreview(f.canvas, f.container, f.events, config, f.deps);
        const scene = config.sceneAssets.vehicle.parent!;
        expect(scene.getObjectByName('round-mirrors') !== undefined, preset).toBe(preset !== 'performance');
        p.dispose();
        expect(scene.getObjectByName('round-mirrors')).toBeUndefined();
      }
    });

  it('reports the headlight hint only on change', () => {
    const f = fixture();
    const onWeatherHint = vi.fn();
    const p = startPreview(f.canvas, f.container, { ...f.events, onWeatherHint },
      { ...mapOptions('roadside'), conditions: { timeOfDay: 'night', weather: 'clear' } },
      f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    f.frame(20); f.frame(40); f.frame(60);
    expect(onWeatherHint.mock.calls).toEqual([['headlightsHint']]);
    p.enqueue({ type: 'toggle-headlights' });
    f.frame(80);
    expect(onWeatherHint.mock.calls).toEqual([['headlightsHint'], [null]]);
    p.dispose();
  });

  it('reports the first hint even when it is none, so a new drive starts from a known state', () => {
    const f = fixture();
    const onWeatherHint = vi.fn();
    const p = startPreview(f.canvas, f.container, { ...f.events, onWeatherHint },
      { ...options(), environmentId: 'garage', conditions: { timeOfDay: 'night', weather: 'storm' } },
      f.deps);
    expect(onWeatherHint.mock.calls).toEqual([[null]]);
    p.dispose();
  });

  it('applies a toggle queued while paused on the first step after resume', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.enqueue({ type: 'toggle-headlights' });
    expect(p.resume()).toBe(true);
    f.frame(20);
    expect(f.events.onTelemetry.mock.calls[0]?.[0].headlights).toBe(true);
    p.dispose();
  });

  it('drops a non-toggle action queued while paused and applies a queued wiper toggle on resume', () => {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, options(), f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.enqueue({ type: 'toggle-parking-brake' });
    p.enqueue({ type: 'toggle-wipers' });
    expect(p.resume()).toBe(true);
    f.frame(20);
    const first = f.events.onTelemetry.mock.calls[0]?.[0];
    expect(first?.wipers).toBe(true);
    // The parking brake starts on; a replayed toggle would have released it.
    expect(first?.parkingBrake).toBe(true);
    p.dispose();
  });
});

describe('rain on the cars in the preview', () => {
  /** A drive whose car has the parts rain needs: a body to land on and a wiper arm. */
  function drive(f: ReturnType<typeof fixture>, environmentId: 'roadside' | 'garage' = 'roadside',
    weather: 'storm' | 'clear' = 'storm') {
    const opts = { ...mapOptions(environmentId), conditions: { timeOfDay: 'noon', weather } as const };
    const { vehicle } = opts.sceneAssets;
    const exterior = vehicle.getObjectByName('Exterior')!;
    const body = new Mesh(new BoxGeometry(1.8, 0.6, 4), new MeshBasicMaterial());
    body.name = 'Body';
    const arm = new Group();
    arm.name = 'WiperArmLeft';
    body.add(arm);
    exterior.add(body);
    const p = startPreview(f.canvas, f.container, f.events, opts, f.deps);
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    const beads = () => exterior.getObjectByName('rain-beads') as InstancedMesh | undefined;
    /** Beads that show: a wiped windshield slot has no size. */
    const drawn = () => {
      const mesh = beads()!, matrix = new Matrix4();
      return Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, matrix);
        return matrix.determinant() !== 0;
      }).filter(Boolean).length;
    };
    const armRad = () => 2 * Math.asin(Math.min(1, Math.abs(arm.quaternion.z)));
    let time = 0;
    const seconds = (s: number) => { for (let i = 0; i < Math.round(s * 50); i++) f.frame(time += 20); };
    return { p, exterior, beads, drawn, armRad, seconds };
  }

  it('puts growing drops on the car instead of a screen overlay', () => {
    const f = fixture();
    const { p, drawn, seconds } = drive(f);
    expect(f.container.querySelector('canvas.windscreen-overlay')).toBeNull();
    seconds(1);
    const early = drawn();
    seconds(2);
    expect(early).toBeGreaterThan(5);
    expect(drawn()).toBeGreaterThan(early);
    p.dispose();
  });

  it.each(['driver', 'chase'] as const)('sweeps the wiper arms in %s view', (cameraMode) => {
    const f = fixture();
    const { p, armRad, seconds } = drive(f);
    p.updateSettings({ ...settings, cameraMode });
    seconds(0.1);
    expect(armRad()).toBeCloseTo(0, 6);
    p.enqueue({ type: 'toggle-wipers' });
    seconds(0.5);
    expect(armRad()).toBeGreaterThan(0.5);
    p.dispose();
  });

  it('sweeps dry glass in the garage without any beads', () => {
    const f = fixture();
    const { p, armRad, beads, seconds } = drive(f, 'garage');
    p.enqueue({ type: 'toggle-wipers' });
    seconds(0.5);
    expect(armRad()).toBeGreaterThan(0.5);
    expect(beads()).toBeUndefined();
    p.dispose();
  });

  it('holds the rain while paused', () => {
    const f = fixture();
    const { p, drawn, seconds } = drive(f);
    seconds(2);
    const before = drawn();
    p.pause();
    f.setTime(60_000);
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    f.frame(60_020);
    // One 20 ms frame of rain at most: a drop or two on the glass and three on the body.
    expect(drawn() - before).toBeLessThanOrEqual(5);
    p.dispose();
  });

  it('has its beads in the scene before shaders are compiled', () => {
    const f = fixture();
    let meshes = 0;
    f.renderer.compile.mockImplementation((scene: Group) => {
      if (!meshes) scene.traverse((node) => { if (node instanceof InstancedMesh && node.name.startsWith('rain-')) meshes++; });
    });
    const { p } = drive(f);
    expect(meshes).toBeGreaterThanOrEqual(1);
    p.dispose();
  });

  it('leaves no beads on the car after the drive', () => {
    const f = fixture();
    const { p, beads, seconds } = drive(f);
    seconds(0.5);
    p.dispose();
    expect(beads()).toBeUndefined();
  });
});

describe('free-drive contact with NPC traffic (#116)', () => {
  /** A free drive with one kind of actor, run until one is on the road; returns it. */
  function meet(kind: 'car' | 'pedestrian') {
    const f = fixture();
    const config = { ...options(), environmentId: 'two-way' as const,
      worldElements: { pedestrians: kind === 'pedestrian', cars: kind === 'car', obstacles: false } };
    const contacts: ((colliderId: string) => void)[] = [];
    const createRig = rigModule.createVehicleRig;
    vi.spyOn(rigModule, 'createVehicleRig').mockImplementation((...args) => {
      const rig = createRig(...args);
      return { ...rig, onContact: (handler) => {
        contacts.push(handler as (colliderId: string) => void);
        return rig.onContact(handler);
      } };
    });
    const p = startPreview(f.canvas, f.container, f.events, config, f.deps, { kind: 'sandbox' });
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const actors = config.sceneAssets.vehicle.parent!.getObjectByName('lesson-actors')!;
    let t = 0;
    // On the road, clear of the houses and the ends of the learner's drive.
    const onRoad = () => actors.children.find(({ visible, position: { x, z } }) =>
      visible && Math.abs(x) < 25 && Math.abs(z) < 3);
    let actor = onRoad();
    for (let i = 0; i < 1200 && !actor; i++) {
      t += 50;
      f.frame(t);
      actor = onRoad();
    }
    expect(actor, `no ${kind} appeared`).toBeDefined();
    expect(f.events.onPaused).not.toHaveBeenCalled();
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    /** Puts the learner's car on the actor and runs one frame. */
    const collide = () => {
      body.position.x = actor!.position.x;
      body.position.z = actor!.position.z;
      f.frame(t + 1000 / 60);
    };
    return { f, p, contacts, collide };
  }

  it.each([
    ['car', 'contactStopCar'], ['pedestrian', 'contactStopPedestrian'],
  ] as const)('stops for good on contact with a %s', (kind, notice) => {
    const { f, p, collide } = meet(kind);
    collide();
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact', kind);
    expect(f.events.onNotice).toHaveBeenLastCalledWith(notice);
    expect(f.events.onAttemptOutcome).not.toHaveBeenCalled();
    expect(f.frames.size).toBe(0);
    expect(p.resume()).toBe(false);
    p.dispose();
  });

  it('reports only the wall when both are hit in the same step', () => {
    const { f, p, contacts, collide } = meet('car');
    const step = f.world.step.bind(f.world);
    vi.spyOn(f.world, 'step').mockImplementationOnce((...args) => {
      step(...args);
      contacts[0]!('some-wall');
    });
    collide();
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    expect(f.events.onNotice).toHaveBeenLastCalledWith('contactStop');
    p.dispose();
  });
});

describe('putting the car back nearby after a contact in free drive (#203)', () => {
  const WEST_AISLE_X = basement.westLineX;

  /** A free drive in the empty garage; `north` drives the car up the west aisle, on to the wall when far enough. */
  function drive(f = fixture(), config: PrototypeOptions = {
    ...options(), worldElements: { pedestrians: false, cars: false, obstacles: false },
  }) {
    const p = startPreview(f.canvas, f.container, f.events, config, f.deps, { kind: 'sandbox' });
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    let t = 0;
    const seconds = (s: number) => {
      for (let i = 0; i < Math.round(s * 60) && f.frames.size > 0; i++) f.frame(t += 1000 / 60);
    };
    const north = (fromZ: number, toZ: number, speedMps = 3) => {
      for (let z = fromZ; z > toZ && f.frames.size > 0; z -= speedMps / 60) {
        body.position.x = WEST_AISLE_X;
        body.position.z = z;
        body.quaternion.set(0, 0, 0, 1);
        body.velocity.set(0, 0, -speedMps);
        f.frame(t += 1000 / 60);
      }
    };
    const resume = () => {
      f.setTime(t += 5000);
      void p.requestPointerLock();
      return p.resume();
    };
    return { f, p, body, seconds, north, resume, config };
  }
  const lastTelemetry = (f: ReturnType<typeof fixture>) => f.events.onTelemetry.mock.lastCall![0];

  it('stands it where it was a few seconds before, in P, and lets it drive on', () => {
    const { f, p, body, seconds, north, resume } = drive();
    p.enqueue({ type: 'toggle-headlights' });
    north(8, -40);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    const { z: hitZ } = body.position;
    const hitAtS = lastTelemetry(f).simulationTimeS;
    expect(p.resume()).toBe(false);
    expect(p.putBack()).toBe(true);
    expect(body.position.x).toBeCloseTo(WEST_AISLE_X, 1);
    expect(body.position.z - hitZ).toBeGreaterThan(8.9);
    expect(body.position.z - hitZ).toBeLessThan(12);
    expect(resume()).toBe(true);
    const { z } = body.position;
    seconds(2);
    expect(body.position.z).toBeCloseTo(z, 2);
    expect(lastTelemetry(f)).toMatchObject({ gear: 'P', parkingBrake: true, headlights: true });
    expect(lastTelemetry(f).simulationTimeS - hitAtS).toBeCloseTo(2, 0);
    expect(f.events.onPaused).toHaveBeenCalledTimes(1);
    expect(f.events.onFault).not.toHaveBeenCalled();
    p.dispose();
  });

  it('shows it there at once, in the scene that is already loaded', () => {
    const { f, p, body, north, config } = drive();
    north(8, -40);
    const compiled = f.renderer.compile.mock.calls.length;
    f.renderer.render.mockClear();
    p.putBack();
    expect(f.renderer.render).toHaveBeenCalled();
    expect(config.sceneAssets.vehicle.position.z).toBeCloseTo(body.position.z, 6);
    expect(f.renderer.compile.mock.calls.length).toBe(compiled);
    expect(f.deps.createRenderer).toHaveBeenCalledTimes(1);
    expect(f.frames.size).toBe(0);
    p.dispose();
  });

  /** After a contact up the west aisle, with the 360° picture on. `parts` has the pictures it is made of, as drawn. */
  function contactWithOverhead(cameraMode: SettingsSaveV1['cameraMode']) {
    const f = fixture();
    const parts: { name: string; z: number }[] = [], shownOn: ('canvas' | 'screen')[] = [];
    f.renderer.render.mockImplementation((_scene, camera) => {
      if (/^overhead-(ground|front|rear|left|right)-camera$/.test(camera.name)) {
        parts.push({ name: camera.name, z: new Vector3().setFromMatrixPosition(camera.matrixWorld).z });
      } else if (camera.name === 'overhead-composite') {
        shownOn.push(f.renderer.getRenderTarget() ? 'screen' : 'canvas');
      }
    });
    const rest = drive(f, {
      ...options({ ...settings, cameraMode, overhead: true }),
      worldElements: { pedestrians: false, cars: false, obstacles: false },
    });
    rest.north(8, -40);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    parts.length = shownOn.length = 0;
    return { ...rest, parts, shownOn };
  }

  it.each([['driver', 'screen'], ['chase', 'canvas']] as const)(
    'shows the ground at the new place in the whole 360° picture at once, in %s view on the %s', (cameraMode, where) => {
      const { p, body, parts, shownOn } = contactWithOverhead(cameraMode);
      p.putBack();
      expect(parts.map(({ name }) => name).sort()).toEqual(
        ['front', 'ground', 'left', 'rear', 'right'].map((part) => `overhead-${part}-camera`));
      // The contact was at least 5 m away.
      for (const { name, z } of parts) expect(Math.abs(z - body.position.z), name).toBeLessThan(3);
      expect(shownOn).toEqual([where]);
      p.dispose();
    });

  it('keeps the 360° picture as it is when the seat moves while the drive waits', () => {
    const { p, parts, shownOn } = contactWithOverhead('driver');
    p.putBack();
    parts.length = shownOn.length = 0;
    p.setSeatOffset({ foreAftM: 0.05, heightM: 0 });
    expect(shownOn).toEqual(['screen']);
    expect(parts).toEqual([]);
    p.dispose();
  });

  it('uses the start when the car had only just set off', () => {
    const { f, p, body, seconds } = drive();
    const { x, z } = body.position;
    f.world.addBody(obstacleAheadOfSpawn());
    seconds(0.1);
    body.velocity.set(4, 0, 0);
    seconds(1);
    expect(f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    expect(body.position.x).not.toBeCloseTo(x, 1);
    expect(p.putBack()).toBe(true);
    expect(body.position.x).toBeCloseTo(x, 2);
    expect(body.position.z).toBeCloseTo(z, 2);
    p.dispose();
  });

  it('goes further back when the next contact follows at once', () => {
    const { f, p, body, north, resume } = drive();
    north(8, -40);
    p.putBack();
    const first = body.position.z;
    expect(resume()).toBe(true);
    driveIntoWall(body);
    body.position.x = WEST_AISLE_X;
    body.position.z = first - 1;
    const wall = obstacleAheadOfSpawn();
    wall.position.set(WEST_AISLE_X, 0.45, first - 3.5);
    f.world.addBody(wall);
    f.frame(100_000);
    f.world.removeBody(wall);
    expect(f.events.onPaused).toHaveBeenCalledTimes(2);
    expect(p.putBack()).toBe(true);
    expect(body.position.z).toBeGreaterThan(first + 2);
    p.dispose();
  });

  it('lets the traffic go on from where it was', () => {
    const cars = { pedestrians: false, cars: true, obstacles: false };
    const { f, p, seconds, north, resume, config } = drive(undefined, { ...options(), worldElements: cars });
    const actors = config.sceneAssets.vehicle.parent!.getObjectByName('lesson-actors')!;
    const where = () => actors.children.map(({ visible, position: { x, y, z } }) => visible ? [x, y, z] : null);
    seconds(20);
    north(8, -40);
    expect(f.events.onPaused).toHaveBeenCalledTimes(1);
    const at = where();
    expect(at.some((position) => position !== null)).toBe(true);
    p.putBack();
    where().forEach((position, i) => {
      if (position === null || at[i] === null) expect(position).toEqual(at[i]);
      // The last frame may have been drawn a step early.
      else position.forEach((m, axis) => expect(Math.abs(m - at[i]![axis]!)).toBeLessThan(0.15));
    });
    expect(resume()).toBe(true);
    seconds(1);
    expect(where()).not.toEqual(at);
    p.dispose();
  });

  it('makes no sound or rumble of a gear or a brake that nobody moved', () => {
    const drives: { kind: string }[] = [];
    const real = vi.mocked(rumbleModule.createRumble).getMockImplementation()!;
    vi.mocked(rumbleModule.createRumble).mockImplementationOnce((...args) => {
      const rumble = real(...args);
      return { ...rumble, drive: (frame) => { drives.push(...frame.events); rumble.drive(frame); } };
    });
    const { p, seconds, north, resume } = drive();
    p.enqueue({ type: 'toggle-parking-brake' });
    north(8, -40);
    expect(drives.some(({ kind }) => kind === 'impact')).toBe(true);
    drives.length = 0;
    p.putBack();
    resume();
    seconds(1);
    expect(drives).toEqual([]);
    p.dispose();
  });

  it('looks straight ahead again, as at the start', () => {
    const { f, p, north } = drive();
    /** How far the driver's view of the last frame points up the aisle, 1 for straight. */
    const ahead = () => {
      const views = f.renderer.render.mock.calls.map(([, view]) => view as PerspectiveCamera);
      return -views.findLast(({ name }) => name === 'driver-camera')!.getWorldDirection(new Vector3()).z;
    };
    f.mouseMove(-400, 0);
    north(8, -40);
    expect(ahead()).toBeLessThan(0.8);
    p.putBack();
    expect(ahead()).toBeGreaterThan(0.99);
    p.dispose();
  });

  it('does nothing while the drive runs, in an ordinary pause, or once it is closed', () => {
    const { p, body, north } = drive();
    north(8, 2);
    const { z } = body.position;
    expect(p.putBack()).toBe(false);
    p.pause();
    expect(p.putBack()).toBe(false);
    expect(body.position.z).toBe(z);
    p.dispose();
    expect(p.putBack()).toBe(false);
  });

  it('does nothing in a lesson', () => {
    const f = fixture();
    const scenario = scenarios[1]!;
    const p = startPreview(f.canvas, f.container, f.events,
      { ...options(), environmentId: scenario.environmentId }, f.deps, { kind: 'lesson', scenario });
    f.canvas.focus();
    void p.requestPointerLock();
    p.resume();
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    driveIntoWall(body);
    f.frame(100);
    expect(p.putBack()).toBe(false);
    p.dispose();
  });
});

describe('practising in a bay in free drive (#204)', () => {
  const empty = { pedestrians: false, cars: false, obstacles: false };
  const bayAt = (id: string) => emptyBays('garage', collidersForEnvironment('garage')).find((bay) => bay.id === id)!.region;

  /** The garage from its start, in a bay; `mode` may be a lesson. */
  function drive({ config = { ...options(), worldElements: empty }, mode = { kind: 'sandbox' } }: {
    config?: PrototypeOptions; mode?: PreviewSessionMode } = {}) {
    const f = fixture();
    const p = startPreview(f.canvas, f.container, f.events, config, f.deps, mode);
    f.canvas.focus();
    void p.requestPointerLock();
    expect(p.resume()).toBe(true);
    const body = f.world.bodies.find((candidate) => candidate.mass > 0)!;
    const scene = config.sceneAssets.vehicle.parent!;
    let t = 0;
    const seconds = (s: number) => {
      for (let i = 0; i < Math.round(s * 60) && f.frames.size > 0; i++) f.frame(t += 1000 / 60);
    };
    const press = (code: string) => { f.key(code); f.key(code, 'keyup'); seconds(0.05); };
    const outline = () => scene.getObjectByName('practice-target') as Mesh | undefined;
    const view = () => f.events.onBayPractice.mock.lastCall![0];
    /** Puts the car's middle there, at rest, facing `yawRad`. */
    const stand = (x: number, z: number, yawRad: number) => {
      const { bodySizeM: [, , lengthM], frontWeightFraction, wheelbaseM, rearOverhangM } = profiles.sedan;
      // The middle of the body is this far ahead of the centre of mass.
      const aheadM = lengthM / 2 - (frontWeightFraction * wheelbaseM + rearOverhangM);
      body.position.x = x + Math.sin(yawRad) * aheadM;
      body.position.z = z + Math.cos(yawRad) * aheadM;
      body.quaternion.set(0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2));
      body.velocity.setZero();
      body.angularVelocity.setZero();
    };
    /** Marks the bay with this id, press by press. */
    const mark = (id: string) => {
      for (let i = 0; i < 7 && view().target?.id !== id; i++) press('KeyF');
      expect(view().target?.id).toBe(id);
    };
    const resume = () => {
      f.setTime(t += 5000);
      void p.requestPointerLock();
      return p.resume();
    };
    return { f, p, body, seconds, press, outline, view, stand, mark, resume };
  }

  it('has the outline ready before the drive, and shows it round the marked bay', () => {
    const d = drive();
    expect(d.outline()?.visible).toBe(false);
    d.seconds(0.2);
    expect(d.view()).toMatchObject({ target: null, hints: [] });
    expect(d.view().near).toBeGreaterThan(2);
    const compiled = d.f.renderer.compile.mock.calls.length;
    d.press('KeyF');
    const { target } = d.view();
    expect(target).toMatchObject({ number: 1, press: 'other' });
    const { centerM, headingRad } = bayAt(target!.id);
    expect(d.outline()).toMatchObject({ visible: true });
    expect(d.outline()!.position.x).toBeCloseTo(centerM[0], 6);
    expect(d.outline()!.position.z).toBeCloseTo(centerM[2], 6);
    expect(d.outline()!.rotation.y).toBeCloseTo(headingRad, 6);
    d.press('KeyF');
    expect(d.view().target?.id).not.toBe(target!.id);
    expect(d.outline()!.position.x === centerM[0] && d.outline()!.position.z === centerM[2]).toBe(false);
    expect(d.f.renderer.compile.mock.calls.length).toBe(compiled);
    d.p.dispose();
  });

  it('stops with the facts once the car is parked in it, and drives on from there', () => {
    const d = drive();
    d.seconds(0.2);
    d.mark('garage-7');
    const { centerM: [x, , z], headingRad } = bayAt('garage-7');
    d.stand(x, z, headingRad);
    d.seconds(1);
    expect(d.view().hints).toEqual(['engine-off']);
    d.press('KeyI');
    d.seconds(1);
    expect(d.f.events.onBayParked).not.toHaveBeenCalled();
    d.seconds(2);
    expect(d.f.events.onBayParked).toHaveBeenCalledOnce();
    const facts = d.f.events.onBayParked.mock.lastCall![0];
    expect(facts).toMatchObject({ vehicleId: 'sedan', curbTouches: 0, nearMisses: [] });
    expect(facts.elapsedSimulationS).toBeGreaterThan(3);
    expect(facts.elapsedSimulationS).toBeLessThan(4.5);
    // The drive stands, without a pause, a result of a lesson or an error.
    expect(d.f.frames.size).toBe(0);
    expect(d.f.deps.exitPointerLock).toHaveBeenCalled();
    for (const event of ['onPaused', 'onAttemptOutcome', 'onLessonUpdate', 'onFault'] as const) {
      expect(d.f.events[event]).not.toHaveBeenCalled();
    }
    expect(d.view().target).toBeNull();
    expect(d.outline()!.visible).toBe(false);
    expect(d.resume()).toBe(true);
    d.seconds(3);
    expect(d.f.events.onBayParked).toHaveBeenCalledOnce();
    expect(d.body.position.x).toBeCloseTo(x, 0);
    d.p.dispose();
  });

  it('forgets the bay without a word when the car drives on', () => {
    const d = drive();
    d.seconds(0.2);
    d.mark('garage-7');
    d.stand(16, -17, 0);
    d.seconds(0.1);
    expect(d.view().target).toBeNull();
    expect(d.outline()!.visible).toBe(false);
    expect(d.f.events.onNotice).not.toHaveBeenCalled();
    expect(d.f.events.onPaused).not.toHaveBeenCalled();
    d.p.dispose();
  });

  it('keeps the bay after a contact and when the car is put back, with facts from zero', () => {
    const d = drive();
    d.seconds(0.2);
    d.mark('garage-7');
    d.seconds(5);
    // Against the west wall of the bay itself, so the bay is never far.
    const { centerM: [x, , z], headingRad } = bayAt('garage-7');
    d.stand(x, z, headingRad);
    const wall = obstacleAheadOfSpawn();
    wall.position.set(d.body.position.x, 0.45, d.body.position.z);
    d.f.world.addBody(wall);
    d.seconds(0.1);
    d.f.world.removeBody(wall);
    expect(d.f.events.onPaused).toHaveBeenCalledExactlyOnceWith('contact');
    expect(d.view().target?.id).toBe('garage-7');
    expect(d.outline()!.visible).toBe(true);
    expect(d.p.putBack()).toBe(true);
    expect(d.resume()).toBe(true);
    d.seconds(0.1);
    expect(d.view().target?.id).toBe('garage-7');
    d.stand(x, z, headingRad);
    d.press('KeyI');
    d.seconds(3);
    expect(d.f.events.onBayParked.mock.lastCall![0].elapsedSimulationS).toBeLessThan(3.5);
    d.p.dispose();
  });

  it('passes over a bay with a car of the traffic in it, and gives up one that such a car takes', () => {
    const { centerM: [x, y, z] } = bayAt('garage-7');
    const there = { id: 'car-1', centerM: [x, y + 0.7, z] as const, halfExtentsM: [0.9, 0.7, 2.2] as const, yawRad: Math.PI / 2 };
    const boxes = vi.spyOn(actorsModule, 'actorBoxes').mockReturnValue([there]);
    const d = drive();
    d.seconds(0.2);
    const offered = Array.from({ length: 6 }, () => { d.press('KeyF'); return d.view().target?.id; });
    expect(offered).toContain('garage-9');
    expect(offered).not.toContain('garage-7');
    d.press('KeyF');
    expect(d.f.events.onNotice).toHaveBeenLastCalledWith('bayUnmarked');
    boxes.mockReturnValue([]);
    d.mark('garage-7');
    boxes.mockReturnValue([there]);
    d.seconds(1.5);
    expect(d.view().target?.id).toBe('garage-7');
    d.seconds(1);
    expect(d.f.events.onNotice).toHaveBeenLastCalledWith('bayTaken');
    expect(d.view().target).toBeNull();
    expect(d.f.events.onPaused).not.toHaveBeenCalled();
    d.p.dispose();
  });

  it.each([
    ['a gamepad', calibrationForProfile('xbox-series-x', 'wheel'), [11], [11, 13]],
    ['a steering wheel', { ...gamepadOptions().options.calibration, acknowledgeButton: 10 }, [], [10]],
  ] as const)('marks a bay from %s too', (_device, calibration, first, then) => {
    const { pad, options: base } = gamepadOptions();
    const hold = (pressed: readonly number[]) => pad.buttons.forEach((_, index) => {
      const down = pressed.includes(index);
      pad.buttons[index] = { value: Number(down), pressed: down, touched: down };
    });
    const d = drive({ config: { ...base, calibration, worldElements: empty } });
    d.seconds(0.2);
    hold(first);
    d.seconds(0.05);
    expect(d.view().target).toBeNull();
    hold(then);
    d.seconds(0.2);
    expect(d.view().target).toMatchObject({ number: 1 });
    d.p.dispose();
  });

  it('has nothing to mark in a lesson', () => {
    const scenario = scenarios[1]!;
    const d = drive({
      config: { ...options(), environmentId: scenario.environmentId }, mode: { kind: 'lesson', scenario },
    });
    d.press('KeyF');
    d.seconds(0.5);
    expect(d.outline()).toBeUndefined();
    expect(d.f.events.onBayPractice).not.toHaveBeenCalled();
    d.p.dispose();
  });
});
