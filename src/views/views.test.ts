import {
  BoxGeometry, Color, Group, HemisphereLight, type BufferGeometry, Line, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry,
  Quaternion, Scene, ShaderMaterial, SpotLight, SRGBColorSpace, Texture, Vector3, Vector4, WebGLRenderTarget, type Camera, type Object3D,
} from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BodyPose, Vec3Data, VehicleId, VehicleTelemetry } from '../contracts';
import { MIRROR_EXCLUDED_LAYER, OVERHEAD_EXCLUDED_LAYER, type ColliderBox, type RenderFrame } from '../runtime-types';
import { onePixelOfEachKind } from '../render/first-draw';
import { buildPrototypeScene } from '../render/prototype';
import { profiles } from '../vehicle/profiles';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { deriveGeometry } from '../vehicle/geometry';
import type { RoundMirror } from '../world/maps/layout';
import type { GraphicsSettings } from './graphics-settings';
import { createViews, type ViewOptions } from './cameras';
import type { ScreenArt } from './screen-art';
import { reflectPoint } from './mirror-optics';
import { ZERO_MIRROR_OFFSETS } from './mirror-adjust';
import { GROUND_LAYER_M, SURROUND_REACH_M, SURROUND_SIDES, surroundJoins, surroundShare, wheelGround } from './surround-camera';
import { renderAuxiliaryPass, type RendererPort } from './auxiliary';
import { pathGuides, type PathGuides } from './reversing-camera';
import { sampleTrajectory } from './trajectory';

// Counted, but as it is.
vi.mock('./trajectory', async (original) => {
  const actual = await original<typeof import('./trajectory')>();
  return { ...actual, sampleTrajectory: vi.fn(actual.sampleTrajectory) };
});

interface RenderCall {
  readonly scene: Scene;
  readonly camera: import('three').Camera;
  readonly target: WebGLRenderTarget | null;
  readonly viewport: Vector4;
  readonly scissor: Vector4;
  readonly scissorTest: boolean;
  readonly layerMask: number;
}

class FakeRenderer implements RendererPort {
  target: WebGLRenderTarget | null = null;
  viewport = new Vector4(0, 0, 640, 480);
  scissor = new Vector4(0, 0, 640, 480);
  scissorTest = false;
  clearColor = new Color('#151318');
  clearAlpha = 1;
  readonly targets = new Set<WebGLRenderTarget>();
  readonly calls: RenderCall[] = [];
  onRender: (() => void) | null = null;

  render(scene: Scene, camera: import('three').Camera): void {
    this.calls.push({
      scene,
      camera,
      target: this.target,
      viewport: this.viewport.clone(),
      scissor: this.scissor.clone(),
      scissorTest: this.scissorTest,
      layerMask: camera.layers.mask,
    });
    this.onRender?.();
  }

  setRenderTarget(target: WebGLRenderTarget | null): void {
    this.target = target;
    if (target) this.targets.add(target);
  }

  getRenderTarget(): WebGLRenderTarget | null {
    return this.target;
  }

  setViewport(x: number, y: number, width: number, height: number): void {
    this.viewport.set(x, y, width, height);
  }

  getViewport(target: Vector4): Vector4 {
    return target.copy(this.viewport);
  }

  setScissor(x: number, y: number, width: number, height: number): void {
    this.scissor.set(x, y, width, height);
  }

  getScissor(target: Vector4): Vector4 {
    return target.copy(this.scissor);
  }

  setScissorTest(enabled: boolean): void {
    this.scissorTest = enabled;
  }

  getScissorTest(): boolean {
    return this.scissorTest;
  }

  setClearColor(color: import('three').ColorRepresentation, alpha?: number): void {
    this.clearColor.set(color);
    if (alpha !== undefined) this.clearAlpha = alpha;
  }

  getClearColor(target: Color): Color {
    return target.copy(this.clearColor);
  }

  getClearAlpha(): number {
    return this.clearAlpha;
  }

  clear(_color?: boolean, _depth?: boolean, _stencil?: boolean): void {}
}

function makePass(scene: Scene, camera: PerspectiveCamera, target: WebGLRenderTarget) {
  return {
    scene,
    camera,
    target,
    viewport: [1, 2, 300, 200] as const,
    scissor: [3, 4, 100, 80] as const,
    scissorTest: true,
    layerMask: 2,
  };
}

function makeFrame(
  positionM: readonly [number, number, number] = [0, 0.52, 0],
  headingRad = 0,
  steeringWheelRad = 0,
  gear: VehicleTelemetry['gear'] = 'D',
  vehicleId: VehicleId = 'sedan',
  /** Up a slope ahead of the car. */
  pitchRad = 0,
  speedMps = 0,
): RenderFrame {
  const pose: BodyPose = {
    positionM,
    rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), headingRad)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitchRad)).toArray(),
  };
  const telemetry: VehicleTelemetry = {
    simulationTimeS: 0,
    vehicleId,
    pose,
    headingRad,
    signedSpeedMps: gear === 'R' ? -speedMps : speedMps,
    totalSpeedMps: speedMps,
    angularSpeedRadps: 0,
    steeringWheelRad,
    frontWheelAnglesRad: [0, 0],
    gear,
    parkingBrake: false,
    headlights: false,
    wipers: false, ignition: true, seatbelt: false, hazard: false,
    indicator: 'off',
    brake: 0,
  };
  const none = { colliderId: null, kind: null, state: 'none' } as const;
  const profile = profiles[vehicleId];
  const wheel = ([x, , z]: Vec3Data): BodyPose => ({
    positionM: new Vector3(x, profile.tireRadiusM - profile.centerOfMassHeightM, z)
      .applyQuaternion(new Quaternion(...pose.rotation)).add(new Vector3(...positionM)).toArray(),
    rotation: pose.rotation,
  });
  const [a, b, c, d] = deriveGeometry(profile).wheelMountsLocalM;
  const snapshot = {
    telemetry, wheelPoses: [wheel(a), wheel(b), wheel(c), wheel(d)] as const,
    wheelEdges: [none, none, none, none] as const,
  };
  return { previous: snapshot, current: snapshot, alpha: 0 };
}

function makeFixture(
  boxes: ColliderBox[] = [],
  quality: Pick<GraphicsSettings, 'mirrorQuality' | 'overheadQuality'> = {
    mirrorQuality: 'high',
    overheadQuality: 'high',
  },
  options: ViewOptions = {},
  vehicleId: VehicleId = 'sedan',
  /** More parts of the learner's car. */
  parts: readonly Object3D[] = [],
) {
  const profile = profiles[vehicleId];
  const content = buildPrototypeScene(profile, boxes);
  content.assets.vehicle.add(...parts);
  const renderer = new FakeRenderer();
  const views = createViews(renderer, content.scene, content.assets, profile, boxes, quality, options);
  const draw = (timeMs: number, frame = makeFrame()) => {
    content.apply(frame, new PerspectiveCamera());
    views.render(frame, timeMs);
  };
  return { content, renderer, views, draw, boxes };
}

function lastCameraCall(renderer: FakeRenderer, name: string): RenderCall {
  const calls = renderer.calls.filter((call) => call.camera.name === name);
  const call = calls[calls.length - 1];
  if (!call) throw new Error(`Missing render for ${name}`);
  return call;
}

/** The passes of the 360° camera into its five pictures. */
const isPart = (name: string) => /^overhead-(ground|front|rear|left|right)-camera$/.test(name);
const partNames = (calls: readonly RenderCall[]) => calls.map(({ camera }) => camera.name).filter(isPart);

describe('renderAuxiliaryPass', () => {
  it.each([false, true])('restores renderer and camera state after render (throws: %s)', (throws) => {
    const renderer = new FakeRenderer();
    const originalTarget = new WebGLRenderTarget(18, 19);
    const passTarget = new WebGLRenderTarget(64, 32);
    const scene = new Scene();
    const camera = new PerspectiveCamera();
    camera.layers.mask = 0x1234;
    renderer.setRenderTarget(originalTarget);
    renderer.setViewport(11, 12, 321, 240);
    renderer.setScissor(13, 14, 123, 80);
    renderer.setScissorTest(false);
    renderer.setClearColor('#123456', 0.37);
    const initialColor = renderer.clearColor.clone();
    renderer.onRender = () => {
      renderer.setRenderTarget(null);
      renderer.setViewport(20, 30, 40, 50);
      renderer.setScissor(21, 31, 41, 51);
      renderer.setScissorTest(true);
      renderer.setClearColor('#abcdef', 0.9);
      camera.layers.mask = 0;
      if (throws) throw new Error('render failed');
    };

    const invoke = () => renderAuxiliaryPass(renderer, makePass(scene, camera, passTarget));
    if (throws) expect(invoke).toThrow('render failed');
    else invoke();

    expect(renderer.calls[0]?.layerMask).toBe(2);
    expect(renderer.target).toBe(originalTarget);
    expect(renderer.viewport).toEqual(new Vector4(11, 12, 321, 240));
    expect(renderer.scissor).toEqual(new Vector4(13, 14, 123, 80));
    expect(renderer.scissorTest).toBe(false);
    expect(renderer.clearColor.equals(initialColor)).toBe(true);
    expect(renderer.clearAlpha).toBe(0.37);
    expect(camera.layers.mask).toBe(0x1234);
    originalTarget.dispose();
    passTarget.dispose();
  });
});

describe('prototype view assets', () => {
  it('exposes local anchors and provisional cabin and mirror surfaces', () => {
    const content = buildPrototypeScene(profiles.sedan, []);
    const assets = content.assets;
    expect(assets.vehicle).toBe(content.scene.getObjectByName('vehicle'));
    expect(assets.environment).toBeInstanceOf(Group);
    expect(assets.anchors.driverEyeLocalM[0]).toBeCloseTo(-0.36, 6);
    expect(assets.anchors.driverEyeLocalM[1]).toBeCloseTo(0.6, 6);
    expect(assets.anchors.driverEyeLocalM[2]).toBeCloseTo(-0.665, 6);
    const contract = deriveVehicleAssetContract(profiles.sedan);
    expect(assets.anchors.mirrors).toEqual(contract.mirrors);
    expect(content.scene.getObjectByName('prototype-dashboard')).toBeInstanceOf(Mesh);
    for (const name of ['mirror-surface-rear', 'mirror-surface-left', 'mirror-surface-right']) {
      const surface = content.scene.getObjectByName(name);
      if (!(surface instanceof Mesh)) throw new Error(`Missing ${name}`);
      expect(surface.geometry).toBeInstanceOf(PlaneGeometry);
      const id = name.slice('mirror-surface-'.length) as 'rear' | 'left' | 'right';
      const spec = contract.mirrors[id];
      const { width, height } = (surface.geometry as PlaneGeometry).parameters;
      expect([width / 2, height / 2]).toEqual(spec.halfSizeM);
      expect(surface.position.toArray()).toEqual([...spec.positionM]);
      expect(surface.quaternion.toArray()).toEqual([...spec.rotation]);
      expect((surface.material as import('three').MeshBasicMaterial).color.getHex())
        .toBe(0xffffff);
    }
    const screen = content.scene.getObjectByName('CameraScreen') as Mesh<PlaneGeometry>;
    expect(screen.position.toArray()).toEqual([...contract.cameraScreen.positionM]);
    expect(screen.quaternion.toArray()).toEqual([...contract.cameraScreen.rotation]);
    const { width, height } = screen.geometry.parameters;
    expect([width / 2, height / 2]).toEqual(contract.cameraScreen.halfSizeM);
    content.dispose();
  });
});

describe('camera and auxiliary views', () => {
  const fixtures: ReturnType<typeof makeFixture>[] = [];
  afterEach(() => {
    for (const fixture of fixtures.splice(0)) {
      fixture.views.dispose();
      fixture.content.dispose();
    }
  });

  it('binds mirror targets to authored GLB surface names', () => {
    const profile = profiles.sedan;
    const content = buildPrototypeScene(profile, []);
    const renderer = new FakeRenderer();
    for (const id of ['rear', 'left', 'right'] as const) {
      const surface = content.assets.vehicle.getObjectByName(`mirror-surface-${id}`);
      if (!(surface instanceof Mesh)) throw new Error(`Missing mirror surface: ${id}`);
      surface.name = `MirrorSurface${id[0]!.toUpperCase()}${id.slice(1)}`;
    }

    const views = createViews(renderer, content.scene, content.assets, profile, [], {
      mirrorQuality: 'high',
      overheadQuality: 'high',
    });
    for (const id of ['rear', 'left', 'right'] as const) {
      const surface = content.assets.vehicle.getObjectByName(
        `MirrorSurface${id[0]!.toUpperCase()}${id.slice(1)}`,
      );
      expect(surface).toBeInstanceOf(Mesh);
      expect((surface as Mesh).material).toBeInstanceOf(MeshBasicMaterial);
      expect(((surface as Mesh).material as MeshBasicMaterial).map).not.toBeNull();
    }
    views.dispose();
    content.dispose();
  });

  it('bounds driver FOV and look pose, then recenters', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.views.setCamera('driver');
    fixture.views.setFov(100);
    fixture.views.setLookPose({ yawRad: -10, pitchRad: -10 });
    fixture.draw(0);

    const camera = lastCameraCall(fixture.renderer, 'driver-camera').camera as PerspectiveCamera;
    const direction = camera.getWorldDirection(new Vector3());
    expect(camera.fov).toBe(80);
    expect(Math.atan2(-direction.x, -direction.z)).toBeCloseTo(-160 * Math.PI / 180, 2);
    expect(Math.asin(direction.y)).toBeCloseTo(-45 * Math.PI / 180, 2);

    fixture.views.setLookPose({ yawRad: 10, pitchRad: 10 });
    fixture.draw(8);
    const left = lastCameraCall(fixture.renderer, 'driver-camera').camera.getWorldDirection(new Vector3());
    expect(Math.atan2(-left.x, -left.z)).toBeCloseTo(110 * Math.PI / 180, 2);
    expect(Math.asin(left.y)).toBeCloseTo(35 * Math.PI / 180, 2);

    fixture.views.setLookPose({ yawRad: 0, pitchRad: 0 });
    fixture.views.setFov(40);
    fixture.draw(16);
    const centered = lastCameraCall(fixture.renderer, 'driver-camera').camera as PerspectiveCamera;
    const centeredDirection = centered.getWorldDirection(new Vector3());
    expect(centered.fov).toBe(50);
    expect(centeredDirection.x).toBeCloseTo(0, 6);
    expect(centeredDirection.z).toBeCloseTo(-1, 6);
  });

  it('retracts the chase arm immediately and restores it smoothly after clearance', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.views.setCamera('chase');
    fixture.draw(0);
    const camera = lastCameraCall(fixture.renderer, 'chase-camera').camera as PerspectiveCamera;
    const desiredArm = camera.position.distanceTo(new Vector3(0, 0.52, 0));

    fixture.boxes.push({
      id: 'camera-wall',
      kind: 'obstacle',
      centerM: [0, 1.8, 2.5],
      halfExtentsM: [1, 1, 0.2],
      yawRad: 0,
    });

    fixture.draw(16);
    const retractedArm = camera.position.distanceTo(new Vector3(0, 0.52, 0));
    expect(retractedArm).toBeLessThan(desiredArm);

    fixture.boxes.length = 0;
    fixture.draw(32);
    const restoringArm = camera.position.distanceTo(new Vector3(0, 0.52, 0));
    expect(restoringArm).toBeGreaterThan(retractedArm);
    expect(restoringArm).toBeLessThan(desiredArm);
    for (let time = 48; time <= 3048; time += 16) fixture.draw(time);
    expect(camera.position.distanceTo(new Vector3(0, 0.52, 0))).toBeCloseTo(desiredArm, 1);
  });

  it('orbits the chase camera with the look pose and resets it at zero pose', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.views.setCamera('chase');
    fixture.draw(0);
    const camera = lastCameraCall(fixture.renderer, 'chase-camera').camera as PerspectiveCamera;
    const initialPosition = camera.position.clone();

    fixture.views.setLookPose({ yawRad: -0.4, pitchRad: -0.2 });
    fixture.draw(16);
    expect(camera.position.distanceTo(initialPosition)).toBeGreaterThan(0.1);
    const orbitedPosition = camera.position.clone();
    fixture.views.setLookPose({ yawRad: 0, pitchRad: 0 });
    fixture.draw(32);
    expect(camera.position.distanceTo(orbitedPosition)).toBeGreaterThan(0.1);
  });

  it('throttles mirror captures without catch-up and maps the 360° picture to WebGL pixels', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.views.setCamera('chase');
    fixture.views.setOverhead(true);
    fixture.views.resize(1280, 720, 2);
    for (const time of [0, 30, 66.7, 500, 516]) fixture.draw(time);

    const calls = fixture.renderer.calls;
    expect(calls.filter((call) => call.camera.name === 'chase-camera')).toHaveLength(5);
    expect(calls.filter((call) => call.camera.name.startsWith('mirror-'))).toHaveLength(6);
    const composite = lastCameraCall(fixture.renderer, 'overhead-composite');
    expect(composite.viewport).toEqual(new Vector4(1924, 36, 600, 600));
    expect(composite.scissor).toEqual(new Vector4(1924, 36, 600, 600));
    expect(composite.scissorTest).toBe(true);
    expect(calls.filter((call) => isPart(call.camera.name)).every((call) => (call.layerMask & (1 << 2)) === 0)).toBe(true);
    expect(calls.filter((call) => call.camera.name.startsWith('mirror-'))
      .every((call) => (call.layerMask & (1 << 1)) === 0)).toBe(true);
  });

  describe('the reversing camera (#164)', () => {
    /** From outside, where the pictures are cards over the main view. */
    const makeOutside = () => {
      const fixture = makeFixture();
      fixtures.push(fixture);
      fixture.views.setCamera('chase');
      fixture.views.resize(1920, 1080, 1);
      return fixture;
    };
    const inGear = (fixture: ReturnType<typeof makeFixture>, gear: VehicleTelemetry['gear'], timeMs: number) => {
      const frame = makeFrame([0, 0.52, 0], 0, 0, gear);
      fixture.content.apply(frame, new PerspectiveCamera());
      const from = fixture.renderer.calls.length;
      fixture.views.render(frame, timeMs);
      return fixture.renderer.calls.slice(from).map(({ camera }) => camera.name).filter((name) => name.startsWith('reversing-'));
    };

    it('shows while the gear is in R and it is switched on, at 20 pictures a second', () => {
      const fixture = makeOutside();
      expect(inGear(fixture, 'R', 0)).toEqual([]);
      fixture.views.setReversingCamera(true);
      for (const gear of ['P', 'N', 'D'] as const) expect(inGear(fixture, gear, 1)).toEqual([]);
      expect(inGear(fixture, 'R', 2)).toEqual(['reversing-camera', 'reversing-composite']);
      const second = Array.from({ length: 60 }, (_, i) => inGear(fixture, 'R', 2 + (i + 1) * 1000 / 60));
      expect(second.every((names) => names.at(-1) === 'reversing-composite')).toBe(true);
      expect(second.filter((names) => names.length === 2)).toHaveLength(20);
      expect(inGear(fixture, 'D', 1010)).toEqual([]);
      // Back in R it opens on a new picture, however soon.
      expect(inGear(fixture, 'R', 1011)).toEqual(['reversing-camera', 'reversing-composite']);
    });

    it('is drawn into fewer pixels at low quality, and at high quality into no more than show, with two samples (#217)', () => {
      const [high, low] = (['high', 'low'] as const).map((quality) => {
        const fixture = makeFixture([], { mirrorQuality: quality, overheadQuality: quality });
        fixtures.push(fixture);
        fixture.views.setCamera('chase');
        fixture.views.resize(1920, 1080, 1);
        fixture.views.setReversingCamera(true);
        inGear(fixture, 'R', 0);
        return lastCameraCall(fixture.renderer, 'reversing-camera').target!;
      });
      expect([high!.width, high!.samples]).toEqual([768, 2]);
      expect([low!.width, low!.samples]).toEqual([512, 0]);
      expect(high!.width / high!.height).toBeCloseTo(low!.width / low!.height, 1);
    });

    it('leaves the path estimate out of its picture', () => {
      const fixture = makeOutside();
      fixture.views.setReversingCamera(true);
      fixture.views.setTrajectory(true);
      const path = fixture.content.scene.getObjectByName('trajectory-estimate')!;
      const shown = new Map<string, boolean>();
      fixture.renderer.onRender = () => { shown.set(fixture.renderer.calls.at(-1)!.camera.name, path.visible); };
      inGear(fixture, 'R', 0);
      expect(shown.get('reversing-camera')).toBe(false);
      expect(shown.get('chase-camera')).toBe(true);
      expect(path.visible).toBe(true);
    });

    it("leaves out the learner's own lamps, which would glow in its corners, but not those of other cars", () => {
      const profile = profiles.sedan;
      const content = buildPrototypeScene(profile, []);
      const [own, other] = [new Group(), new Group()];
      for (const lamps of [own, other]) lamps.name = 'CarLamps';
      content.assets.vehicle.add(own);
      content.scene.add(other);
      const renderer = new FakeRenderer();
      const views = createViews(renderer, content.scene, content.assets, profile, [],
        { mirrorQuality: 'high', overheadQuality: 'high' });
      fixtures.push({ content, renderer, views, draw: () => undefined, boxes: [] });
      views.resize(1920, 1080, 1);
      views.setReversingCamera(true);
      const shown = new Map<string, boolean[]>();
      renderer.onRender = () => { shown.set(renderer.calls.at(-1)!.camera.name, [own.visible, other.visible]); };
      views.render(makeFrame([0, 0.52, 0], 0, 0, 'R'), 0);
      expect(shown.get('reversing-camera')).toEqual([false, true]);
      for (const name of ['driver-camera', 'mirror-rear-camera', 'mirror-left-camera']) {
        expect(shown.get(name), name).toEqual([true, true]);
      }
      expect(own.visible).toBe(true);
    });

    it('draws every picture once when asked for everything, and then only what is on', () => {
      const fixture = makeFixture();
      fixtures.push(fixture);
      fixture.views.resize(1920, 1080, 1);
      const frame = makeFrame([0, 0.52, 0], 0, 0, 'P');
      fixture.content.apply(frame, new PerspectiveCamera());
      fixture.views.renderEverything(frame, 0);
      const names = fixture.renderer.calls.map(({ camera }) => camera.name);
      for (const name of ['reversing-camera', 'overhead-ground-camera', 'overhead-front-camera', 'overhead-rear-camera',
        'overhead-left-camera', 'overhead-right-camera', 'overhead-car-camera']) {
        expect(names.filter((candidate) => candidate === name)).toHaveLength(1);
      }
      // Each on its card and on the screen in the dashboard, which has two more things to show.
      const glass = fixture.content.scene.getObjectByName('CameraScreen') as Mesh<PlaneGeometry, MeshBasicMaterial>;
      const screen = glass.material.map!.renderTarget;
      for (const name of ['reversing-composite', 'overhead-composite']) {
        expect(fixture.renderer.calls.filter(({ camera }) => camera.name === name).map(({ target }) => target), name)
          .toEqual([screen, null]);
      }
      expect(names.filter((name) => name === 'camera-screen').length).toBeGreaterThanOrEqual(3);
      fixture.views.render(frame, 1);
      expect(fixture.renderer.calls.slice(names.length).map(({ camera }) => camera.name)).toEqual(['camera-screen', 'driver-camera']);
    });
  });

  describe('the work of a frame (#195)', () => {
    /** Frames of a 60 Hz screen, each starting up to 1 ms early or late, with every picture on. */
    const drawEverything = (seconds: number, {
      trajectory = true, steeringRad = (_frame: number): number => 0, camera = 'chase' as 'chase' | 'driver', speedMps = 0,
      yawRad = (_frame: number): number => 0,
    } = {}) => {
      let guides: PathGuides | null = null;
      const fixture = makeFixture([], undefined, {
        frames: { place: () => undefined, show: () => undefined, path: (now) => { guides = now; }, dispose: () => undefined },
      });
      fixtures.push(fixture);
      // From outside both pictures show at once; from the seat they take turns, but the mirrors are large.
      fixture.views.setCamera(camera);
      fixture.views.resize(1920, 1080, 1);
      fixture.views.setOverhead(true);
      fixture.views.setReversingCamera(true);
      fixture.views.setTrajectory(trajectory);
      return Array.from({ length: seconds * 60 }, (_, i) => {
        const from = fixture.renderer.calls.length;
        const frame = makeFrame([0, 0.52, 0], 0, steeringRad(i), 'R', 'sedan', 0, speedMps);
        fixture.content.apply(frame, new PerspectiveCamera());
        fixture.views.setLookPose({ yawRad: yawRad(i), pitchRad: 0 });
        vi.mocked(sampleTrajectory).mockClear();
        fixture.views.render(frame, i * 1000 / 60 + Math.sin(i * 2.4));
        const names = fixture.renderer.calls.slice(from).map(({ camera }) => camera.name);
        const mirrors = names.filter((name) => name.startsWith('mirror-'));
        const reversing = names.filter((name) => name === 'reversing-camera');
        // The parts of the 360° picture that take one turn together count as one small picture.
        const turns = partNames(fixture.renderer.calls.slice(from)).length > 0 ? 1 : 0;
        return { mirrors, reversing, small: mirrors.length + reversing.length + turns, paths: vi.mocked(sampleTrajectory).mock.calls.length, guides };
      });
    };

    it('spreads the small pictures over the frames, and draws none of them less often than it should', () => {
      const seconds = 10;
      const [first, ...frames] = drawEverything(seconds);
      expect(first).toMatchObject({ mirrors: { length: 3 }, reversing: { length: 1 }, small: 5 });
      const counts = frames.map(({ small }) => small);
      // Three mirrors twice a second, the reversing camera 20 times and the 360° picture 45 times: 71 in 60 frames.
      expect(Math.max(...counts)).toBeLessThanOrEqual(2);
      expect(counts.reduce((sum, count) => sum + count, 0) / counts.length).toBeCloseTo(71 / 60, 1);
      for (const id of ['rear', 'left', 'right']) {
        const drawn = frames.filter(({ mirrors }) => mirrors.includes(`mirror-${id}-camera`)).length;
        expect(Math.abs(drawn - 2 * seconds), id).toBeLessThanOrEqual(1);
      }
      expect(frames.filter(({ reversing }) => reversing.length === 1).length).toBeGreaterThanOrEqual(20 * seconds - 1);
    });

    it('spreads them in the driver\'s seat too, where the mirrors are drawn more often', () => {
      for (const [speedMps, hz] of [[0, 10], [3, 15]] as const) {
        const [, ...frames] = drawEverything(10, { camera: 'driver', speedMps });
        const counts = frames.map(({ small }) => small);
        expect(Math.max(...counts)).toBeLessThanOrEqual(2);
        // The two mirrors that show when looking ahead, and the reversing camera.
        expect(counts.reduce((sum, count) => sum + count, 0) / counts.length).toBeCloseTo((2 * hz + 20) / 60, 1);
      }
    });

    it('has no more small pictures in a frame than before when the learner looks round quickly (#228)', () => {
      // From shoulder to shoulder and back, 90° in a quarter of a second, with a new mirror coming into view now and then.
      const yawRad = (i: number) => 1.9 * Math.sin(i / 60 * Math.PI);
      const [, ...frames] = drawEverything(20, { camera: 'driver', speedMps: 3, trajectory: false, yawRad });
      expect(Math.max(...frames.map(({ small }) => small))).toBeLessThanOrEqual(3);
    });

    it('works the path out once in every frame, not again in those that draw the reversing camera', () => {
      const frames = drawEverything(1);
      expect(frames.some(({ reversing }) => reversing.length === 0)).toBe(true);
      expect(new Set(frames.map(({ paths }) => paths))).toEqual(new Set([1]));
    });

    it('works it out on a turn of its own when only the reversing camera needs it, as often as that is drawn (#217)', () => {
      const [first, ...frames] = drawEverything(10, { trajectory: false });
      expect(first).toMatchObject({ reversing: { length: 1 }, paths: 1 });
      const worked = frames.filter(({ paths }) => paths > 0);
      expect(worked.every(({ paths }) => paths === 1)).toBe(true);
      expect(Math.abs(worked.length - 200)).toBeLessThanOrEqual(1);
      expect(Math.max(...frames.map(({ small, paths }) => small + paths))).toBe(2);
    });

    it('has the lines of the reversing picture follow the steering wheel within an eighth of a second (#217)', () => {
      const turned = 4, profile = profiles.sedan;
      const { telemetry } = makeFrame([0, 0.52, 0], 0, turned, 'R').current;
      const wanted = JSON.stringify(pathGuides(telemetry, profile, sampleTrajectory(telemetry, profile, [])));
      // Whatever turn the wheel comes between.
      for (const turnedAt of [60, 61, 62, 67, 72, 74, 83]) {
        const frames = drawEverything(2, { trajectory: false, steeringRad: (i) => (i < turnedAt ? 0 : turned) });
        expect(JSON.stringify(frames[turnedAt - 1]!.guides)).not.toBe(wanted);
        expect(frames.slice(turnedAt + 7).every(({ guides }) => JSON.stringify(guides) === wanted), `turned in frame ${turnedAt}`).toBe(true);
      }
    });

    it('works out once a frame where everything stands, however many pictures it has (#217)', () => {
      const fixture = makeFixture();
      fixtures.push(fixture);
      const { scene } = fixture.content;
      const child = new Group();
      scene.add(child);
      const places: number[] = [];
      const update = vi.spyOn(scene, 'updateMatrixWorld');
      fixture.renderer.onRender = () => {
        const { scene: drawn } = fixture.renderer.calls.at(-1)!;
        // As three.js does it.
        if (drawn.matrixWorldAutoUpdate) drawn.updateMatrixWorld();
        if (drawn === scene) places.push(child.matrixWorld.elements[12]!);
      };
      fixture.views.setOverhead(true);
      for (const x of [1, 2]) {
        child.position.x = x;
        update.mockClear();
        places.length = 0;
        fixture.views.invalidatePictures();
        fixture.draw(x);
        expect(places.length).toBeGreaterThan(5);
        expect(new Set(places)).toEqual(new Set([x]));
        expect(update).toHaveBeenCalledTimes(1);
      }
      expect(scene.matrixWorldAutoUpdate).toBe(true);
      fixture.renderer.onRender = () => { throw new Error('lost'); };
      expect(() => { fixture.draw(3); }).toThrow('lost');
      expect(scene.matrixWorldAutoUpdate).toBe(true);
    });
  });

  describe('a mirror is drawn only for whoever can see it (#228)', () => {
    const IDS = ['rear', 'left', 'right'] as const;
    type Id = typeof IDS[number];
    function sit(vehicleId: VehicleId = 'sedan') {
      const fixture = makeFixture([], undefined, {}, vehicleId);
      fixtures.push(fixture);
      const { renderer, views, content } = fixture;
      views.resize(1280, 720, 1);
      let timeMs = 0;
      /** One frame of a 60 Hz screen: the mirrors that it draws. */
      const frame = (speedMps = 0): Id[] => {
        const from = renderer.calls.length;
        fixture.draw(timeMs += 1000 / 60, makeFrame([0, 0.52, 0], 0, 0, 'D', vehicleId, 0, speedMps));
        return IDS.filter((id) => renderer.calls.slice(from).some(({ camera }) => camera.name === `mirror-${id}-camera`));
      };
      /** How often each is drawn in this many seconds. */
      const rates = (seconds: number, speedMps = 0) => {
        const drawn = Array.from({ length: seconds * 60 }, () => frame(speedMps)).flat();
        return Object.fromEntries(IDS.map((id) => [id, Math.round(drawn.filter((other) => other === id).length / seconds)]));
      };
      const spot = new Vector3();
      /** Whether any of its glass is in the driver's picture, from a grid of spots on it. */
      const shows = (id: Id): boolean => {
        const camera = lastCameraCall(renderer, 'driver-camera').camera;
        const glass = content.scene.getObjectByName(`mirror-surface-${id}`) as Mesh;
        const [halfWidth, halfHeight] = content.assets.anchors.mirrors[id].halfSizeM;
        const steps = Array.from({ length: 21 }, (_, i) => i / 10 - 1);
        return steps.some((x) => steps.some((y) => {
          glass.localToWorld(spot.set(x * halfWidth, y * halfHeight, 0)).applyMatrix4(camera.matrixWorldInverse);
          if (spot.z >= 0) return false;
          spot.applyMatrix4(camera.projectionMatrix);
          return Math.abs(spot.x) <= 1 && Math.abs(spot.y) <= 1;
        }));
      };
      return { ...fixture, frame, rates, shows };
    }

    it('leaves out the passenger mirror for a driver who looks ahead', () => {
      const { frame, rates } = sit();
      expect(frame()).toEqual(['rear', 'left']);
      expect(rates(2)).toEqual({ rear: 10, left: 10, right: 0 });
    });

    it.each(['sedan', 'cuv'] as const)('has a new picture in it in the very frame in which it comes into view: %s', (vehicleId) => {
      const { views, frame, shows } = sit(vehicleId);
      const drawnAt = new Map<Id, number>(), seen = { came: 0, frames: 0, drawn: 0 };
      let showed = new Set<Id>();
      for (let i = 0; i < 1800; i++) {
        // The head turns and nods at ever other speeds, to every side and back.
        views.setLookPose({ yawRad: 2 * Math.sin(i / 37) * Math.sin(i / 211), pitchRad: 0.5 * Math.sin(i / 53) });
        const drawn = frame(3), now = new Set(IDS.filter(shows));
        for (const id of drawn) drawnAt.set(id, i);
        seen.drawn += drawn.length;
        for (const id of now) {
          seen.frames++;
          if (!showed.has(id)) seen.came++;
          // As old as a picture may be at 15 a second, from the first frame in which a spot of the glass shows.
          expect(i - (drawnAt.get(id) ?? Number.NEGATIVE_INFINITY), `${id} in frame ${i}`).toBeLessThanOrEqual(5);
        }
        showed = now;
      }
      // It did come and go, and what does not show costs little.
      expect(seen.came).toBeGreaterThan(20);
      expect(seen.drawn).toBeLessThan(seen.frames / 4 + 4 * seen.came);
    });

    it('is drawn 15 times a second on the move, and 10 times below 5 km/h or while the car stands', () => {
      const { rates, views } = sit();
      for (const [kmh, hz] of [[0, 10], [4.9, 10], [5.1, 15], [40, 15], [2, 10]] as const) {
        expect(rates(3, kmh / 3.6), `${kmh} km/h`).toEqual({ rear: hz, left: hz, right: 0 });
      }
      // Whoever tilts a glass follows the picture in it.
      views.setMirrorHighlight('left');
      expect(rates(3)).toEqual({ rear: 15, left: 15, right: 0 });
      views.setMirrorHighlight(null);
      expect(rates(3)).toEqual({ rear: 10, left: 10, right: 0 });
    });

    it('is drawn twice a second from outside, where it is a few pixels wide, and at once back in the seat', () => {
      const { rates, views, frame } = sit();
      frame(8);
      views.setCamera('chase');
      expect(rates(5, 8)).toEqual({ rear: 2, left: 2, right: 2 });
      for (let i = 0; i < 20; i++) {
        views.setCamera('driver');
        expect(frame(8)).toEqual(['rear', 'left']);
        views.setCamera('chase');
        for (let k = 0; k < i; k++) frame(8);
      }
    });
  });

  describe("the parts of the learner's car that cannot show in a mirror (#228)", () => {
    const layersOff = (car: Object3D) => {
      const off = new Set<string>();
      car.traverse((node) => { if (node instanceof Mesh && node.layers.mask === 0) off.add(node.name); });
      return off;
    };
    /** As on a real car: a lid far ahead of the driver, and a wing beside the glass. */
    function sit() {
      const make = (name: string, at: Vec3Data) => {
        const part = new Mesh(new BoxGeometry(0.4, 0.1, 0.4), new MeshBasicMaterial());
        part.name = name;
        part.position.set(...at);
        return part;
      };
      const lid = make('lid', [0, 0.1, -2.2]), wing = make('wing', [-0.8, 0.2, 1]);
      const fixture = makeFixture([], undefined, {}, 'sedan', [lid, wing]);
      fixtures.push(fixture);
      fixture.views.resize(1280, 720, 1);
      return { ...fixture, vehicle: fixture.content.assets.vehicle, lid };
    }

    it('are left out of its picture and no other, and are all there again afterwards', () => {
      const { renderer, draw, content } = sit();
      const off = new Map<string, Set<string>>();
      const masks = () => { const all: number[] = []; content.scene.traverse(({ layers }) => all.push(layers.mask)); return all; };
      renderer.onRender = () => { off.set(renderer.calls.at(-1)!.camera.name, layersOff(content.assets.vehicle)); };
      const before = masks();
      draw(0);
      for (const id of ['rear', 'left']) expect([...off.get(`mirror-${id}-camera`) ?? []], id).toContain('lid');
      expect([...off.get('mirror-left-camera')!]).not.toContain('wing');
      expect([...off.get('driver-camera')!]).toEqual([]);
      expect(masks()).toEqual(before);
    });

    it('are never one of which a corner is in the picture', () => {
      const { renderer, views, draw, vehicle } = sit();
      const corner = new Vector3();
      let left = 0;
      renderer.onRender = () => {
        const { camera } = renderer.calls.at(-1)!;
        if (!camera.name.startsWith('mirror-')) return;
        vehicle.traverse((node) => {
          // The glass itself, which no mirror shows, lies right on the near edge of its own picture.
          if (!(node instanceof Mesh) || node.layers.mask !== 0 || node.name.startsWith('mirror-surface-')) return;
          left++;
          const { position } = (node.geometry as BufferGeometry).attributes;
          for (let i = 0; i < position!.count; i++) {
            corner.fromBufferAttribute(position!, i).applyMatrix4(node.matrixWorld).project(camera);
            expect(Math.max(Math.abs(corner.x), Math.abs(corner.y), Math.abs(corner.z)), `${node.name} in ${camera.name}`).toBeGreaterThan(1);
          }
        });
      };
      for (let i = 0; i < 60; i++) {
        views.setLookPose({ yawRad: Math.sin(i), pitchRad: 0 });
        views.setMirrorOffsets({ ...ZERO_MIRROR_OFFSETS, left: { yawRad: 0.2 * Math.sin(i / 3), pitchRad: 0.1 * Math.cos(i / 5) } });
        draw(i * 200, makeFrame([i, 0.52, -i], i / 7));
      }
      expect(left).toBeGreaterThan(100);
    });

    it('come back when a pass throws', () => {
      const { renderer, draw, lid } = sit();
      const { mask } = lid.layers;
      renderer.onRender = () => {
        expect(lid.layers.mask).toBe(0);
        throw new Error('lost');
      };
      expect(() => { draw(0); }).toThrow('lost');
      expect(lid.layers.mask).toBe(mask);
    });
  });

  it('captures the mirrors on the next render after invalidateMirrors, keeping the cap otherwise', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    // From outside all three show.
    fixture.views.setCamera('chase');
    const mirrorCount = () => fixture.renderer.calls.filter((call) =>
      call.camera.name.startsWith('mirror-')).length;
    fixture.draw(0);
    fixture.draw(10);
    expect(mirrorCount()).toBe(3);
    fixture.views.invalidateMirrors();
    fixture.draw(10);
    expect(mirrorCount()).toBe(6);
    fixture.draw(20);
    expect(mirrorCount()).toBe(6);
  });

  it('calls beforeView before each scene pass with its camera, and once for the passes of the 360° camera', () => {
    const profile = profiles.sedan;
    const content = buildPrototypeScene(profile, []);
    const renderer = new FakeRenderer();
    const seen: string[] = [];
    const order: string[] = [];
    renderer.onRender = () => {
      const call = renderer.calls[renderer.calls.length - 1];
      if (call) order.push(call.camera.name);
    };
    const views = createViews(renderer, content.scene, content.assets, profile, [], {
      mirrorQuality: 'high', overheadQuality: 'high',
    }, {
      beforeView: (camera) => {
        seen.push(camera.name);
        order.push(`light ${camera.name}`);
      },
    });
    fixtures.push({ content, renderer, views, draw: () => {}, boxes: [] });
    views.setCamera('chase');
    views.setOverhead(true);
    views.resize(1280, 720, 1);
    const frame = makeFrame();
    content.apply(frame, new PerspectiveCamera());
    views.render(frame, 0);

    const own = ['mirror-rear-camera', 'mirror-left-camera', 'mirror-right-camera', 'chase-camera'];
    // The 360° camera's stands in the middle of the car, whose light is that of the whole picture.
    const mirrors = own.slice(0, 3), passes = (names: readonly string[]) => names.flatMap((name) => [`light ${name}`, name]);
    expect(seen).toEqual([...mirrors, 'overhead-car-camera', 'overhead-middle', 'chase-camera']);
    expect(order).toEqual([...passes([...mirrors, 'overhead-car-camera']), 'light overhead-middle',
      ...['ground', ...SURROUND_SIDES].map((part) => `overhead-${part}-camera`), 'camera-screen',
      ...passes(['chase-camera']), 'overhead-composite']);
  });

  it('halves the mirror render targets at low quality', () => {
    const fixture = makeFixture([], { mirrorQuality: 'low', overheadQuality: 'low' });
    fixtures.push(fixture);
    // From outside all three show.
    fixture.views.setCamera('chase');
    fixture.draw(0);

    expect(fixture.renderer.calls
      .filter((call) => call.camera.name.startsWith('mirror-'))
      .map((call) => [call.target?.width, call.target?.height]))
      .toEqual([[256, 64], [128, 76], [128, 76]]);
  });

  it('keeps all mirror surfaces in the driver frustum and faces them away from housings', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.views.resize(1280, 720, 1);
    const inView = (id: 'rear' | 'left' | 'right') => {
      const camera = lastCameraCall(fixture.renderer, 'driver-camera').camera as PerspectiveCamera;
      const surface = fixture.content.scene.getObjectByName(`mirror-surface-${id}`);
      if (!(surface instanceof Mesh)) throw new Error(`Missing mirror surface ${id}`);
      const center = surface.getWorldPosition(new Vector3()).project(camera);
      expect(Math.abs(center.x), id).toBeLessThan(1);
      expect(Math.abs(center.y), id).toBeLessThan(1);
    };
    fixture.draw(0);
    inView('rear');
    inView('left');
    // The passenger mirror sits ~59° right of the eye: a glance (30° look) brings it in.
    fixture.views.setLookPose({ yawRad: -30 * Math.PI / 180, pitchRad: 0 });
    fixture.draw(100);
    inView('right');
    const eye = new Vector3(...fixture.content.assets.anchors.driverEyeLocalM);
    for (const [id, index] of [['left', 0], ['right', 1]] as const) {
      const surface = fixture.content.assets.vehicle.getObjectByName(`mirror-surface-${id}`) as Mesh;
      const housing = fixture.content.assets.vehicle.getObjectByName(`mirror-${index}`) as Mesh;
      const normal = new Vector3(0, 0, 1).applyQuaternion(surface.quaternion);
      expect(eye.clone().sub(surface.position).dot(normal), id).toBeGreaterThan(0);
      expect(housing.position.clone().sub(surface.position).dot(normal), id).toBeLessThan(-0.01);
    }
  });

  it('keeps the mirror frustum rule at both seat extremes', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.views.resize(1280, 720, 1);
    const centre = (id: 'rear' | 'left' | 'right') => {
      const camera = lastCameraCall(fixture.renderer, 'driver-camera').camera as PerspectiveCamera;
      const surface = fixture.content.scene.getObjectByName(`mirror-surface-${id}`) as Mesh;
      return surface.getWorldPosition(new Vector3()).project(camera);
    };
    let time = 0;
    for (const seat of [
      { foreAftM: -0.1, heightM: -0.03 }, { foreAftM: 0.1, heightM: 0.05 },
      { foreAftM: -0.1, heightM: 0.05 }, { foreAftM: 0.1, heightM: -0.03 },
    ]) {
      fixture.views.setSeatOffset(seat);
      fixture.views.setLookPose({ yawRad: 0, pitchRad: 0 });
      fixture.draw(time += 100);
      for (const id of ['rear', 'left'] as const) {
        const c = centre(id);
        expect(Math.abs(c.x), `${id} ${JSON.stringify(seat)}`).toBeLessThan(1);
        expect(Math.abs(c.y), `${id} ${JSON.stringify(seat)}`).toBeLessThan(1);
      }
      fixture.views.setLookPose({ yawRad: -30 * Math.PI / 180, pitchRad: 0 });
      fixture.draw(time += 100);
      const right = centre('right');
      expect(Math.abs(right.x), JSON.stringify(seat)).toBeLessThan(1);
      expect(Math.abs(right.y), JSON.stringify(seat)).toBeLessThan(1);
    }
  });

  it('moves the eye with the seat offset', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.draw(0);
    const camera = lastCameraCall(fixture.renderer, 'driver-camera').camera as PerspectiveCamera;
    const before = camera.position.clone();
    fixture.views.setSeatOffset({ foreAftM: 0.1, heightM: 0.05 });
    fixture.draw(16);
    const delta = camera.position.clone().sub(before);
    expect(delta.x).toBeCloseTo(0, 6);
    expect(delta.y).toBeCloseTo(0.05, 6);
    expect(delta.z).toBeCloseTo(0.1, 6);
    expect(fixture.views.driverEyeLocal()[2]).toBeCloseTo(before.z + 0.1, 6);
  });

  it('translates the eye for a shoulder check', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.draw(0);
    const camera = lastCameraCall(fixture.renderer, 'driver-camera').camera as PerspectiveCamera;
    const before = camera.position.clone();
    fixture.views.setLookPose({ yawRad: 110 * Math.PI / 180, pitchRad: 0 });
    fixture.draw(16);
    const delta = camera.position.clone().sub(before);
    expect(delta.x).toBeCloseTo(-0.06, 6);
    expect(delta.y).toBeCloseTo(0, 6);
    expect(delta.z).toBeCloseTo(-0.05, 6);
  });

  it('shifts mirror cameras with head parallax', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.views.resize(1280, 720, 1);
    fixture.draw(0);
    const before = lastCameraCall(fixture.renderer, 'mirror-left-camera').camera.position.clone();
    fixture.views.setLookPose({ yawRad: 80 * Math.PI / 180, pitchRad: 0 });
    fixture.draw(100);
    const after = lastCameraCall(fixture.renderer, 'mirror-left-camera').camera.position;
    expect(after.distanceTo(before)).toBeGreaterThan(0.02);
  });

  it('sizes mirror targets from glass aspect', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    // From outside all three show.
    fixture.views.setCamera('chase');
    fixture.draw(0);
    expect(fixture.renderer.calls
      .filter((call) => call.camera.name.startsWith('mirror-'))
      .map((call) => [call.camera.name, call.target?.width, call.target?.height]))
      .toEqual([['mirror-rear-camera', 512, 128], ['mirror-left-camera', 256, 151],
        ['mirror-right-camera', 256, 151]]);
  });

  it('keeps the dark shades apart in the mirrors, as in every other picture: all are stored in steps the eye sees (#226)', () => {
    const { renderer, views, draw } = makeFixture();
    // From outside all three show.
    views.setCamera('chase');
    draw(0);
    const mirrors = renderer.calls.filter(({ camera }) => camera.name.startsWith('mirror-'));
    expect(mirrors.map(({ target }) => target?.texture.colorSpace)).toEqual([SRGBColorSpace, SRGBColorSpace, SRGBColorSpace]);
    expect(new Set(views.pictureTargets().map(({ texture }) => texture.colorSpace))).toEqual(new Set([SRGBColorSpace]));
    views.dispose();
  });

  it('places each mirror camera at the reflected driver eye', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    // From outside all three show.
    fixture.views.setCamera('chase');
    fixture.draw(0, makeFrame([3, 0.52, -2], 0.4));
    const vehicle = fixture.content.assets.vehicle;
    const eye = new Vector3(...fixture.content.assets.anchors.driverEyeLocalM).applyMatrix4(vehicle.matrixWorld);
    for (const id of ['rear', 'left', 'right'] as const) {
      const surface = vehicle.getObjectByName(`mirror-surface-${id}`) as Mesh;
      const spec = fixture.content.assets.anchors.mirrors[id];
      const glass = {
        center: surface.getWorldPosition(new Vector3()),
        quaternion: surface.getWorldQuaternion(new Quaternion()),
        halfSizeM: spec.halfSizeM,
        convexity: spec.convexity,
      };
      const expected = reflectPoint(eye, glass);
      const camera = lastCameraCall(fixture.renderer, `mirror-${id}-camera`).camera;
      expect(camera.position.distanceTo(expected), id).toBeLessThan(1e-6);
    }
  });

  it('follows glass offsets', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    fixture.views.resize(1280, 720, 1);
    fixture.draw(0);
    const vehicle = fixture.content.assets.vehicle;
    const left = vehicle.getObjectByName('mirror-surface-left') as Mesh;
    const rear = vehicle.getObjectByName('mirror-surface-rear') as Mesh;
    const before = left.quaternion.clone();
    const rearBefore = rear.quaternion.clone();
    const cameraBefore = lastCameraCall(fixture.renderer, 'mirror-left-camera').camera.position.clone();
    fixture.views.setMirrorOffsets({
      ...ZERO_MIRROR_OFFSETS, left: { yawRad: 0.1, pitchRad: 0 },
    });
    fixture.draw(100);
    const expected = before.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.1));
    expect(left.quaternion.angleTo(expected)).toBeLessThan(1e-9);
    expect(rear.quaternion.angleTo(rearBefore)).toBeLessThan(1e-9);
    const cameraAfter = lastCameraCall(fixture.renderer, 'mirror-left-camera').camera.position;
    expect(cameraAfter.distanceTo(cameraBefore)).toBeGreaterThan(0.01);
    fixture.views.setMirrorOffsets(ZERO_MIRROR_OFFSETS);
    fixture.draw(200);
    expect(left.quaternion.angleTo(before)).toBeLessThan(1e-9);
  });

  it('highlights only the selected mirror', () => {
    const fixture = makeFixture();
    fixtures.push(fixture);
    const highlight = () => fixture.content.scene.getObjectByName('mirror-highlight');
    expect(highlight()?.visible ?? false).toBe(false);
    fixture.views.setMirrorHighlight('right');
    const outline = highlight();
    expect(outline?.visible).toBe(true);
    expect(outline?.parent?.name).toBe('mirror-surface-right');
    expect(outline?.layers.mask).toBe(1 << 1);
    fixture.views.setMirrorHighlight(null);
    expect(highlight()?.visible ?? false).toBe(false);
  });

  it('disposes each mirror and picture target exactly once', () => {
    const fixture = makeFixture();
    fixture.views.setCamera('chase');
    fixture.views.setOverhead(true);
    fixture.views.setReversingCamera(true);
    fixture.draw(0, makeFrame([0, 0.52, 0], 0, 0, 'R'));
    const targets = [...fixture.renderer.targets];
    // Three mirrors, the reversing camera, the five parts of the 360° picture, the learner's car in it,
    // and the screen in the dashboard.
    expect(targets).toHaveLength(11);
    const dispose = targets.map((target) => vi.spyOn(target, 'dispose'));

    fixture.views.dispose();
    fixture.views.dispose();

    for (const spy of dispose) expect(spy).toHaveBeenCalledTimes(1);
    fixture.content.dispose();
  });

  it('shortens the chase arm under a slab overhead but not for the floor under the car', () => {
    const under: ColliderBox = {
      id: 'l0', kind: 'ground', centerM: [0, -0.125, 0], halfExtentsM: [20, 0.125, 20], yawRad: 0,
    };
    const over: ColliderBox = {
      id: 'l1', kind: 'ground', centerM: [0, 2.675, 0], halfExtentsM: [20, 0.125, 20], yawRad: 0,
    };
    const arm = (boxes: ColliderBox[]) => {
      const fixture = makeFixture(boxes);
      fixtures.push(fixture);
      fixture.views.setCamera('chase');
      fixture.draw(0);
      const camera = lastCameraCall(fixture.renderer, 'chase-camera').camera;
      return camera.position.distanceTo(fixture.content.assets.vehicle.position);
    };
    // A steep ground slope rising behind the car: the arm would hit it if ground were an occluder.
    const slope: ColliderBox = {
      id: 'slope', kind: 'ground', centerM: [0, -0.36, 0], halfExtentsM: [20, 0.25, 20],
      yawRad: 0, pitchRad: -0.8,
    };
    const full = Math.hypot(2.5, 5);
    expect(arm([slope])).toBeCloseTo(full, 6);
    expect(arm([])).toBeCloseTo(full, 6);
    expect(arm([under])).toBeCloseTo(full, 6);
    expect(arm([under, over])).toBeLessThan(full - 0.5);
  });
});

describe('the 360° camera (#165)', () => {
  const fixtures: ReturnType<typeof makeFixture>[] = [];
  afterEach(() => {
    for (const fixture of fixtures.splice(0)) {
      fixture.views.dispose();
      fixture.content.dispose();
    }
  });
  function open(quality: 'high' | 'low' = 'high', options: ViewOptions = {}, vehicleId: VehicleId = 'sedan') {
    const fixture = makeFixture([], { mirrorQuality: quality, overheadQuality: quality }, options, vehicleId);
    fixtures.push(fixture);
    fixture.views.resize(1920, 1080, 1);
    fixture.views.setOverhead(true);
    return fixture;
  }
  const uniforms = (fixture: ReturnType<typeof makeFixture>) => {
    const { scene } = lastCameraCall(fixture.renderer, 'overhead-composite');
    return ((scene.getObjectByName('overhead-composite-surface') as Mesh).material as ShaderMaterial).uniforms;
  };

  /**
   * Where the picture shows a point of the world, in metres right of and behind the middle of the car, as the shader
   * puts it together: once for the ground, once for each camera whose part of the picture it falls in.
   */
  function shownAt(fixture: ReturnType<typeof makeFixture>, frame: RenderFrame, world: Vector3) {
    const profile = profiles[frame.current.telemetry.vehicleId];
    const ground = wheelGround(new Matrix4(), frame, profile);
    const local = world.clone().applyMatrix4(ground.clone().invert());
    const parts = local.y <= GROUND_LAYER_M ? ['ground' as const] : SURROUND_SIDES;
    const places = uniforms(fixture).places!.value as Matrix4[];
    const found: { part: string; x: number; z: number; share: number }[] = [];
    for (const part of parts) {
      const { camera } = lastCameraCall(fixture.renderer, `overhead-${part}-camera`);
      const seen = world.clone().project(camera);
      if (Math.abs(seen.x) > 1 || Math.abs(seen.y) > 1 || Math.abs(seen.z) > 1) continue;
      // The place of the picture whose spot in this camera's picture is `seen`: a flat map, so two steps tell it.
      const place = places[part === 'ground' ? 0 : 1 + SURROUND_SIDES.indexOf(part)]!;
      const spot = (x: number, z: number) => new Vector3(x, GROUND_LAYER_M, z).applyMatrix4(place);
      const from = spot(0, 0), ex = spot(1, 0).sub(from), ez = spot(0, 1).sub(from), to = seen.sub(from);
      const det = ex.x * ez.y - ex.y * ez.x;
      const x = (to.x * ez.y - to.y * ez.x) / det, z = (ex.x * to.y - ex.y * to.x) / det;
      const share = part === 'ground' ? 1 : surroundShare(part, surroundJoins(profile), x, z);
      if (share > 0) found.push({ part, x, z, share });
    }
    return { local, found };
  }

  const stands = [
    { what: 'on level ground', at: [0, 0, 0] as const, headingRad: 0, pitchRad: 0 },
    { what: 'turned', at: [7, 0, -3] as const, headingRad: 0.7, pitchRad: 0 },
    { what: 'on a ramp', at: [-15, 1.4, 2] as const, headingRad: 2.4, pitchRad: Math.atan(1 / 8) },
  ];
  /** The car with its tyres on the ground at `at`. */
  function standing(vehicleId: VehicleId, { at, headingRad, pitchRad }: typeof stands[number], aheadM = 0) {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), headingRad)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitchRad));
    const middle = new Vector3(0, profiles[vehicleId].centerOfMassHeightM, -aheadM).applyQuaternion(turn).add(new Vector3(...at));
    return makeFrame(middle.toArray(), headingRad, 0, 'D', vehicleId, pitchRad);
  }
  /** Within `reachM` of the car, all round it. */
  function* around(vehicleId: VehicleId, reachM: number) {
    const { frontAxleZ, rearAxleZ } = deriveGeometry(profiles[vehicleId]);
    const front = frontAxleZ - profiles[vehicleId].frontOverhangM, rear = rearAxleZ + profiles[vehicleId].rearOverhangM;
    for (let x = -0.9 - reachM; x <= 0.9 + reachM + 1e-9; x += 0.25) for (let z = front - reachM; z <= rear + reachM + 1e-9; z += 0.25) {
      const away = Math.hypot(Math.max(0, Math.abs(x) - 0.9), Math.max(0, front - z, z - rear));
      if (away > 0 && away <= reachM) yield [x, z] as const;
    }
  }

  describe.each(['sedan', 'cuv'] as const)('of the %s', (vehicleId) => {
    it.each(stands)('shows whatever lies on the ground within 2 m in its true place, $what', (stand) => {
      const fixture = open('high', {}, vehicleId);
      const frame = standing(vehicleId, stand);
      fixture.draw(0, frame);
      const ground = wheelGround(new Matrix4(), frame, profiles[vehicleId]);
      for (const heightM of [0, 0.03, 0.04]) for (const [x, z] of around(vehicleId, 2)) {
        const { found } = shownAt(fixture, frame, new Vector3(x, heightM, z).applyMatrix4(ground));
        expect(found, `${x}, ${z}`).toHaveLength(1);
        expect(Math.hypot(found[0]!.x - x, found[0]!.z - z), `${x}, ${z}`).toBeLessThan(0.001);
      }
    });

    it('keeps the ground in place while the car moves on between two drawings', () => {
      const fixture = open('low', {}, vehicleId);
      fixture.draw(0, standing(vehicleId, stands[0]!));
      const calls = partNames(fixture.renderer.calls).length;
      // As far as in 30 ms at 25 km/h, and turning, but too soon for a new part.
      const moved = standing(vehicleId, { ...stands[0]!, headingRad: 0.05 }, 0.2);
      fixture.draw(1, moved);
      expect(partNames(fixture.renderer.calls)).toHaveLength(calls);
      const ground = wheelGround(new Matrix4(), moved, profiles[vehicleId]);
      for (const [x, z] of around(vehicleId, 2)) {
        const { found } = shownAt(fixture, moved, new Vector3(x, 0.01, z).applyMatrix4(ground));
        expect(Math.hypot(found[0]!.x - x, found[0]!.z - z), `${x}, ${z}`).toBeLessThan(0.001);
      }
    });

    it('makes what stands up lean away from the car on all four sides, its foot in its true place', () => {
      const fixture = open('high', {}, vehicleId);
      const frame = standing(vehicleId, stands[0]!);
      fixture.draw(0, frame);
      for (const [part, x, z] of [['front', 0.3, -3.6], ['rear', -0.3, 3.6], ['left', -2, 0.4], ['right', 2, 0.4]] as const) {
        const outwards = (heightM: number) => {
          const { found } = shownAt(fixture, frame, new Vector3(x, heightM, z));
          expect(found.map((shown) => shown.part), `${part} at ${heightM} m`).toEqual([part]);
          const along = x < -1 ? -found[0]!.x : x > 1 ? found[0]!.x : Math.abs(found[0]!.z);
          return along - (Math.abs(x) > 1 ? 2 : 3.6);
        };
        expect(outwards(GROUND_LAYER_M + 0.001), part).toBeCloseTo(0, 2);
        const [shin, knee] = [outwards(0.15), outwards(0.3)];
        expect(shin, part).toBeGreaterThan(0.1);
        expect(knee, part).toBeGreaterThan(2 * shin);
      }
    });
  });

  it('draws one part after another: all of them when it opens, then a third of them at a time', () => {
    const drawn = (quality: 'high' | 'low', times: readonly number[]) => {
      const fixture = open(quality);
      return times.map((time) => {
        const from = fixture.renderer.calls.length;
        fixture.draw(time);
        return partNames(fixture.renderer.calls.slice(from)).map((name) => name.split('-')[1]).join(' ');
      });
    };
    const all = 'ground front rear left right';
    expect(drawn('high', [0, 23, 46, 69, 92])).toEqual([all, 'front rear', 'left right', 'ground', 'front rear']);
    // 45 times a second, which is each part 15 times, or 20 at low quality.
    for (const [quality, turns] of [['high', 45], ['low', 20]] as const) {
      const [first, ...second] = drawn(quality, Array.from({ length: 145 }, (_, i) => i * 1000 / 144));
      const parts = second.filter((names) => names !== '');
      expect(first).toBe(all);
      expect(Math.abs(parts.length - turns), quality).toBeLessThanOrEqual(1);
      expect(parts).toEqual(parts.map((_, i) => ['front rear', 'left right', 'ground'][i % 3]));
    }
  });

  it.each([30, 60, 144])('covers all it shows until each part is drawn again, also a little faster than the car can go, at %s Hz (#217)', (hz) => {
    const fixture = open();
    let furthest = 0;
    for (let i = 0; i < hz; i++) {
      fixture.draw(i * 1000 / hz, makeFrame([0, 0.52, -i * 20 / 3.6 / hz]));
      const [ground] = uniforms(fixture).places!.value as Matrix4[];
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        const spot = new Vector3(x * SURROUND_REACH_M, GROUND_LAYER_M, z * SURROUND_REACH_M).applyMatrix4(ground!);
        furthest = Math.max(furthest, Math.abs(spot.x), Math.abs(spot.y));
      }
    }
    expect(furthest).toBeGreaterThan(0.95);
    expect(furthest).toBeLessThanOrEqual(1);
  });

  it('opens on new pictures, however old the last ones are', () => {
    const fixture = open();
    fixture.draw(0);
    fixture.views.setOverhead(false);
    fixture.draw(5);
    fixture.views.setOverhead(true);
    const from = fixture.renderer.calls.length;
    fixture.draw(9);
    expect(partNames(fixture.renderer.calls.slice(from))).toHaveLength(5);
  });

  it('draws small pictures: 24 pixels for a metre with two samples, or 16 with one at low quality, which costs less (#217)', () => {
    const cost = (quality: 'high' | 'low') => {
      const fixture = open(quality);
      fixture.draw(0);
      const from = fixture.renderer.calls.length;
      for (let i = 1; i <= 60; i++) fixture.draw(i * 1000 / 60);
      const passes = fixture.renderer.calls.slice(from).filter(({ camera }) => isPart(camera.name));
      const ground = lastCameraCall(fixture.renderer, 'overhead-ground-camera').target!;
      return {
        // Half a metre more on each side, for the way of the car.
        pxPerM: ground.width / (2 * SURROUND_REACH_M + 1), samples: new Set(passes.map(({ target }) => target!.samples)),
        passes: passes.length,
        drawn: passes.reduce((sum, { target }) => sum + target!.width * target!.height * Math.max(1, target!.samples), 0),
      };
    };
    const high = cost('high'), low = cost('low');
    expect(high).toMatchObject({ pxPerM: 24, samples: new Set([2]) });
    expect(low).toMatchObject({ pxPerM: 16, samples: new Set([0]) });
    expect(low.passes).toBeLessThan(high.passes / 2);
    expect(low.drawn).toBeLessThan(high.drawn / 8);
  });

  it('lists the pictures that a drive draws, to be prepared while it loads, but not the one drawn just once by then', () => {
    const fixture = open();
    const { views, renderer } = fixture;
    views.setReversingCamera(true);
    views.renderEverything(makeFrame([0, 0.52, 0], 0, 0, 'R'), 0);
    const from = renderer.calls.length;
    for (const camera of ['driver', 'chase'] as const) {
      views.setCamera(camera);
      for (let i = 0; i < 12; i++) fixture.draw(1 + i * 17, makeFrame([0, 0.52, 0], 0, 0, i < 6 ? 'R' : 'D'));
    }
    const drawn = new Set(renderer.calls.slice(from).flatMap(({ target }) => target ?? []));
    expect(drawn).toEqual(new Set(views.pictureTargets()));
    // As they are in the mirrors and on the screen that shows the cameras, and in the pictures of the cameras.
    expect(onePixelOfEachKind(views.pictureTargets()).map(({ samples }) => samples)).toEqual([0, 2]);
  });

  it("leaves the learner's car and the path estimate out of its pictures, but not the car's lamps", () => {
    const fixture = open();
    const { vehicle } = fixture.content.assets;
    const lamp = new SpotLight();
    vehicle.add(lamp);
    fixture.views.setTrajectory(true);
    const path = fixture.content.scene.getObjectByName('trajectory-estimate')!;
    const seen: { name: string; car: boolean; lamp: boolean; path: boolean }[] = [];
    fixture.renderer.onRender = () => {
      const { camera } = fixture.renderer.calls.at(-1)!;
      seen.push({ name: camera.name, lamp: lamp.visible, path: path.visible,
        car: vehicle.visible && vehicle.children.some((node) => node !== lamp && node.visible) });
    };
    fixture.draw(0);
    const parts = seen.filter(({ name }) => isPart(name));
    expect(parts).toHaveLength(5);
    for (const part of parts) expect(part).toEqual({ name: part.name, car: false, lamp: true, path: false });
    expect(seen.find(({ name }) => name === 'overhead-car-camera')).toMatchObject({ car: true, path: false });
    expect(vehicle.children.every(({ visible }) => visible)).toBe(true);
    expect(path.visible).toBe(true);
  });

  it('puts all back when a pass throws', () => {
    const fixture = open();
    const { scene, assets: { vehicle } } = fixture.content;
    const background = scene.background;
    const shown = vehicle.children.map(({ visible }) => visible);
    for (const failing of ['overhead-car-camera', 'overhead-ground-camera', 'overhead-left-camera']) {
      fixture.renderer.onRender = () => { if (fixture.renderer.calls.at(-1)!.camera.name === failing) throw new Error(failing); };
      expect(() => { fixture.draw(0); }, failing).toThrow(failing);
      expect(vehicle.children.map(({ visible }) => visible)).toEqual(shown);
      expect(scene.children.every(({ visible, name }) => visible || name === 'trajectory-estimate')).toBe(true);
      expect(scene.background).toBe(background);
      expect(fixture.renderer.clearAlpha).toBe(1);
      expect(fixture.renderer.target).toBeNull();
      fixture.views.setOverhead(false);
      fixture.views.setOverhead(true);
    }
  });

  describe('what stands still on the map (#217)', () => {
    const part = (name: string, geometry: BufferGeometry, ...at: Vec3Data) => {
      const mesh = new Mesh(geometry, new MeshBasicMaterial());
      mesh.name = name;
      mesh.position.set(...at);
      return mesh;
    };
    /** Round a car at the origin that looks along -z. */
    const surroundings = () => [
      part('floor', new BoxGeometry(40, 0.2, 40), 0, -0.1, 0), part('ceiling', new BoxGeometry(40, 0.2, 40), 0, 2.8, 0),
      part('pole ahead', new BoxGeometry(0.1, 2.7, 0.1), 0, 1.35, -3.2), part('stop behind', new BoxGeometry(0.2, 0.1, 0.15), 0, 0.05, 3.2),
      part('wall on the right', new BoxGeometry(0.2, 2.7, 1), 2.4, 1.35, 0),
      part('pole down the street', new BoxGeometry(0.1, 2.7, 0.1), 0, 1.35, -30),
    ];
    /** The 360° camera on a map of these parts, and which of them each picture drew last. */
    function withMap(parts: readonly Mesh[]) {
      const map = new Group().add(...parts);
      const fixture = open('high', { still: [map] });
      fixture.content.scene.add(map);
      const drawn = new Map<string, string[]>();
      fixture.renderer.onRender = () => {
        const { camera, layerMask } = fixture.renderer.calls.at(-1)!;
        drawn.set(camera.name.replace(/^overhead-(\w+)-camera$/, '$1'),
          parts.filter(({ layers: { mask }, visible }) => visible && (mask & layerMask) !== 0).map(({ name }) => name));
      };
      return { ...fixture, drawn };
    }

    it('is drawn only into the parts of the picture that it can show in, and as before into every other', () => {
      const parts = surroundings();
      const { draw, drawn } = withMap(parts);
      draw(0);
      // The top of the wheel stop is over the 5 cm that the ground picture ends at, and its sides do not show.
      expect(drawn.get('ground')).toEqual(['floor']);
      expect(drawn.get('front')).toEqual(['pole ahead']);
      expect(drawn.get('rear')).toEqual(['stop behind']);
      expect(drawn.get('left')).toEqual([]);
      expect(drawn.get('right')).toEqual(['wall on the right']);
      for (const name of ['driver-camera', 'mirror-rear-camera']) expect(drawn.get(name), name).toEqual(parts.map(({ name: part }) => part));
    });

    it('is looked for where the car is now', () => {
      const { draw, drawn } = withMap(surroundings());
      for (const time of [0, 17, 33, 50]) draw(time, makeFrame([0, 0.52, time === 0 ? 0 : -26.8]));
      expect(drawn.get('front')).toEqual(['pole down the street']);
      expect(drawn.get('rear')).toEqual([]);
    });

    it('shows its upright sides from above when the car stands on a slope, as the picture is tilted with it', () => {
      const { draw, drawn, views } = withMap([part('retaining wall', new PlaneGeometry(6, 2), 0, -1.02, -3)]);
      draw(0);
      expect(drawn.get('ground')).toEqual([]);
      views.invalidatePictures();
      draw(1, makeFrame([0, 0.52, 0], 0, 0, 'D', 'sedan', 0.1));
      expect(drawn.get('ground')).toEqual(['retaining wall']);
    });

    it('is all there again after the picture, also when a pass throws', () => {
      const parts = surroundings();
      parts[2]!.layers.enable(3);
      const masks = parts.map(({ layers }) => layers.mask);
      const { draw, renderer, views } = withMap(parts);
      draw(0);
      expect(parts.map(({ layers }) => layers.mask)).toEqual(masks);
      views.invalidatePictures();
      renderer.onRender = () => { if (renderer.calls.at(-1)!.camera.name === 'overhead-left-camera') throw new Error('left'); };
      expect(() => { draw(1); }).toThrow('left');
      expect(parts.map(({ layers }) => layers.mask)).toEqual(masks);
    });
  });

  it("shows a picture of the learner's car taken once, from above and in even light", () => {
    const fixture = open();
    const { scene } = fixture.content;
    const sky = new HemisphereLight('#223344', '#112233', 0.2);
    scene.add(sky);
    const light: unknown[] = [];
    fixture.renderer.onRender = () => {
      if (fixture.renderer.calls.at(-1)!.camera.name === 'overhead-car-camera') light.push(sky.color.getHexString(), sky.intensity);
    };
    for (const time of [0, 100, 200]) fixture.draw(time, makeFrame([time / 100, 0.52, 0]));
    expect(fixture.renderer.calls.filter(({ camera }) => camera.name === 'overhead-car-camera')).toHaveLength(1);
    expect(light[0]).toBe('ffffff');
    expect(light[1]).toBeGreaterThan(1);
    expect([sky.color.getHexString(), sky.intensity]).toEqual(['223344', 0.2]);
    const car = lastCameraCall(fixture.renderer, 'overhead-composite').scene.getObjectByName('overhead-own-car') as Mesh;
    expect((car.material as MeshBasicMaterial).map).toBe(lastCameraCall(fixture.renderer, 'overhead-car-camera').target!.texture);
  });

  it('lifts the dark as the options say for the place of the car', () => {
    const asked: Camera[] = [];
    const fixture = open('high', { nightGain: (camera) => { asked.push(camera); return 10; } });
    fixture.draw(0, makeFrame([3, 0.52, -8]));
    expect(uniforms(fixture).gain!.value).toBe(10);
    expect(new Vector3().setFromMatrixPosition(asked[0]!.matrixWorld).toArray()).toEqual([3, 0.52, -8]);
  });

  it('lays the path estimate on the ground of the picture, where the car now is', () => {
    const fixture = open();
    fixture.views.setCamera('chase');
    fixture.views.setTrajectory(true);
    fixture.draw(0, makeFrame([0, 0.52, 0]));
    // Between two drawings.
    const frame = makeFrame([4, 0.52, -6], 0.4, 2);
    fixture.draw(5, frame);
    const { scene } = lastCameraCall(fixture.renderer, 'overhead-composite');
    scene.updateMatrixWorld(true);
    const drawn = fixture.content.scene.getObjectByName('trajectory-left-rear-wheel') as Line;
    const lines: Line[] = [];
    scene.traverseVisible((node) => { if (node instanceof Line && node.geometry === drawn.geometry) lines.push(node); });
    expect(lines).toHaveLength(1);
    const first = new Vector3().fromBufferAttribute(drawn.geometry.getAttribute('position'), 0).applyMatrix4(lines[0]!.matrixWorld);
    // It starts at the left rear wheel, and the picture is 10 m wide.
    const [, , [x, , z]] = deriveGeometry(profiles.sedan).wheelMountsLocalM;
    expect(first.x).toBeCloseTo(x / 5, 4);
    expect(first.y).toBeCloseTo(-z / 5, 4);
    fixture.views.setTrajectory(false);
    fixture.draw(6, frame);
    lines.length = 0;
    scene.traverseVisible((node) => { if (node instanceof Line) lines.push(node); });
    expect(lines).toHaveLength(0);
  });

  it('draws the path thicker on a large screen', () => {
    const count = (width: number, height: number, pixelRatio: number) => {
      const fixture = open();
      fixture.views.setCamera('chase');
      fixture.views.setTrajectory(true);
      fixture.views.resize(width, height, pixelRatio);
      fixture.draw(0);
      const lines: Line[] = [];
      lastCameraCall(fixture.renderer, 'overhead-composite').scene.traverseVisible((node) => {
        if (node instanceof Line) lines.push(node);
      });
      return lines.length;
    };
    expect(count(1920, 1080, 1)).toBe(3);
    expect(count(1920, 1080, 2)).toBe(9);
  });
});

describe('the camera screen in the dashboard (#201)', () => {
  const fixtures: ReturnType<typeof makeFixture>[] = [];
  afterEach(() => {
    for (const fixture of fixtures.splice(0)) {
      fixture.views.dispose();
      fixture.content.dispose();
    }
  });
  const makeArt = (): ScreenArt =>
    ({ none: new Texture(), overhead: new Texture(), reversing: new Texture(), dispose: () => undefined });
  interface Drive { gear?: VehicleTelemetry['gear']; ignition?: boolean; positionM?: readonly [number, number, number] }

  /** In the driver's seat, on a screen of 60 pictures a second. */
  function sit(on: { overhead?: boolean; reversing?: boolean; trajectory?: boolean } = {}, options: ViewOptions = {}) {
    const art = makeArt();
    const fixture = makeFixture([], undefined, { screenArt: art, ...options });
    fixtures.push(fixture);
    const { renderer, views, content } = fixture;
    views.resize(1280, 720, 1);
    views.setOverhead(on.overhead ?? false);
    views.setReversingCamera(on.reversing ?? false);
    views.setTrajectory(on.trajectory ?? false);
    const glass = content.scene.getObjectByName('CameraScreen') as Mesh<PlaneGeometry, MeshBasicMaterial>;
    const target = glass.material.map!.renderTarget as WebGLRenderTarget;
    let shows = 'nothing yet';
    renderer.onRender = () => {
      const call = renderer.calls.at(-1)!;
      if (call.target !== target) return;
      if (call.camera.name !== 'camera-screen') { shows = call.camera.name; return; }
      const still = call.scene.getObjectByName('camera-screen-still') as Mesh<PlaneGeometry, MeshBasicMaterial>;
      shows = !still.visible ? 'dark' : still.material.map === art.none ? 'no camera' : 'a name';
    };
    let timeMs = 0;
    const frame = ({ gear = 'D', ignition = true, positionM }: Drive = {}, passedMs = 1000 / 60) => {
      const made = makeFrame(positionM, 0, 0, gear);
      const current = { ...made.current, telemetry: { ...made.current.telemetry, ignition } };
      const from = renderer.calls.length;
      timeMs += passedMs;
      content.apply({ previous: current, current, alpha: 0 }, new PerspectiveCamera());
      views.render({ previous: current, current, alpha: 0 }, timeMs);
      const calls = renderer.calls.slice(from);
      const names = calls.map(({ camera }) => camera.name);
      return {
        calls, names, shows,
        toScreen: calls.filter((call) => call.target === target).map(({ camera }) => camera.name),
        onCanvas: calls.filter((call) => call.target === null).map(({ camera }) => camera.name),
      };
    };
    return { ...fixture, art, glass, target, frame };
  }

  it.each([
    [false, false], [true, false], [false, true], [true, true],
  ])('shows one thing at a time, by the gear and the switches: 360° %s, reversing %s', (overhead, reversing) => {
    const car = sit({ overhead, reversing });
    const otherwise = overhead ? 'overhead-composite' : 'no camera';
    for (const gear of ['P', 'R', 'N', 'D', 'R', 'P'] as const) {
      const { shows, onCanvas, names } = car.frame({ gear });
      const inReverse = gear === 'R' && reversing;
      expect(shows, gear).toBe(inReverse ? 'reversing-composite' : otherwise);
      // What does not show is not drawn either, and there are no cards over the main view.
      expect(names.some((name) => name === 'reversing-camera'), gear).toBe(inReverse);
      if (!overhead || inReverse) expect(partNames(car.renderer.calls.slice(-names.length)), gear).toEqual([]);
      expect(onCanvas, gear).toEqual(['driver-camera']);
    }
  });

  it('costs no more than it shows: no samples of its own, as all on it is smooth already', () => {
    // At high quality, where the reversing camera's own picture has samples.
    const { target, views } = sit();
    expect(views.pictureTargets().some(({ samples }) => samples > 0)).toBe(true);
    expect(target.samples).toBe(0);
  });

  it('is on the list of pictures to prepare while loading', () => {
    const { target, views } = sit();
    expect(views.pictureTargets()).toContain(target);
  });

  it('is dark while the engine is off, and draws no picture then', () => {
    const car = sit({ overhead: true, reversing: true, trajectory: true });
    expect(car.frame({ gear: 'R' }).shows).toBe('reversing-composite');
    const off = car.frame({ gear: 'R', ignition: false });
    expect(off.shows).toBe('dark');
    expect(off.names).not.toContain('reversing-camera');
    expect(partNames(off.calls)).toEqual([]);
    expect(car.frame({ gear: 'R' }).names).toContain('reversing-camera');
  });

  it('has the new picture on it in the very frame of the gear change, never an old one', () => {
    const car = sit({ overhead: true, reversing: true });
    for (let i = 0; i < 5; i++) car.frame({ gear: 'D' });
    const inReverse = car.frame({ gear: 'R' }, 1);
    expect(inReverse.names).toEqual(['reversing-camera', 'reversing-composite', 'driver-camera']);
    const ahead = car.frame({ gear: 'D' }, 1);
    expect(partNames(ahead.calls)).toHaveLength(5);
    expect(ahead.names.at(-1)).toBe('driver-camera');
    expect(ahead.toScreen).toEqual(['camera-screen', 'overhead-composite']);
  });

  it('is drawn again only for a new picture: 20 times a second in R, never while no camera is on', () => {
    const reversing = sit({ reversing: true });
    reversing.frame({ gear: 'R' });
    const drawn = Array.from({ length: 60 }, () => reversing.frame({ gear: 'R' }));
    expect(drawn.filter(({ toScreen }) => toScreen.length > 0)).toHaveLength(20);
    for (const { names, toScreen } of drawn) expect(toScreen.length > 0).toBe(names.includes('reversing-camera'));
    // The ground moves under the car in every frame.
    const overhead = sit({ overhead: true });
    overhead.frame();
    for (let i = 0; i < 10; i++) expect(overhead.frame().toScreen).toEqual(['overhead-composite']);
    const nothing = sit();
    expect(nothing.frame().toScreen).toEqual(['camera-screen']);
    for (let i = 0; i < 10; i++) expect(nothing.frame().toScreen).toEqual([]);
  });

  it('leaves the pictures to the cards when seen from outside, and is dark there', () => {
    const shown: unknown[] = [], lines: unknown[] = [];
    const car = sit({ overhead: true, reversing: true }, {
      frames: { place: () => undefined, show: (now) => shown.push(now), path: (now) => lines.push(now), dispose: () => undefined },
    });
    expect(car.frame({ gear: 'R' }).onCanvas).toEqual(['driver-camera']);
    // Nor are the lines of the card, which is part of the page, drawn while it is hidden (#217).
    expect(lines).toHaveLength(0);
    expect(shown.at(-1)).toEqual({ overhead: false, reversing: false });
    car.views.setCamera('chase');
    const outside = car.frame({ gear: 'R' }, 1);
    expect(outside.shows).toBe('dark');
    expect(outside.onCanvas).toEqual(['chase-camera', 'reversing-composite', 'overhead-composite']);
    expect(partNames(outside.calls)).toHaveLength(5);
    expect(shown.at(-1)).toEqual({ overhead: true, reversing: true });
    expect(lines).toHaveLength(1);
    expect(car.frame({ gear: 'R' }).toScreen).toEqual([]);
    car.views.setCamera('driver');
    // New lines and a new picture, though the last ones are hardly old.
    expect(car.frame({ gear: 'R' }, 1).names).toEqual([
      'mirror-rear-camera', 'mirror-left-camera', 'reversing-camera', 'reversing-composite', 'driver-camera']);
  });

  it('has the guide lines and labels over its reversing picture, which the card has from the page', () => {
    const car = sit({ reversing: true });
    const { scene } = car.frame({ gear: 'R' }).calls.find(({ camera }) => camera.name === 'reversing-composite')!;
    const guides = scene.getObjectByName('camera-screen-guides')!;
    const seen: boolean[] = [];
    car.renderer.onRender = () => { if (car.renderer.calls.at(-1)!.scene === scene) seen.push(guides.visible); };
    for (let i = 0; i < 4; i++) car.frame({ gear: 'R' });
    car.views.setCamera('chase');
    car.frame({ gear: 'R' });
    expect(seen.slice(0, -1).every(Boolean) && seen.length > 1).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });

  it('lays the path estimate over the 360° picture in thick lines, small as that is', () => {
    const car = sit({ overhead: true, trajectory: true });
    const { scene } = car.frame().calls.at(-2)!;
    const lines = () => { let count = 0; scene.traverseVisible((node) => { count += Number(node instanceof Line); }); return count; };
    expect(lines()).toBe(9);
    car.views.setTrajectory(false);
    car.frame();
    expect(lines()).toBe(0);
  });

  it('is dimmed where the pictures lift the dark, so that they do not dazzle', () => {
    let gain = 1;
    const car = sit({}, { nightGain: () => gain });
    car.frame();
    expect(car.glass.material.color.r).toBe(1);
    gain = 10;
    car.frame();
    expect(car.glass.material.color.r).toBeCloseTo(0.6, 6);
  });

  it('is never drawn from the picture that is being drawn', () => {
    const car = sit({ overhead: true, reversing: true, trajectory: true });
    const uses = ({ scene, layerMask }: RenderCall, target: WebGLRenderTarget) => {
      let found = false;
      scene.traverseVisible((node) => {
        if (!(node instanceof Mesh) || !(node.layers.mask & layerMask)) return;
        const { map, uniforms } = node.material as { map?: Texture; uniforms?: Record<string, { value: unknown }> };
        const textures = [map, ...Object.values(uniforms ?? {}).flatMap(({ value }) => value as Texture)];
        found ||= textures.includes(target.texture);
      });
      return found;
    };
    const wrong: string[] = [];
    car.renderer.onRender = () => {
      const call = car.renderer.calls.at(-1)!;
      if (call.target && uses(call, call.target)) wrong.push(call.camera.name);
    };
    for (const gear of ['P', 'R', 'D'] as const) for (let i = 0; i < 6; i++) car.frame({ gear });
    expect(wrong).toEqual([]);
    expect(car.glass.material.map).toBe(car.target.texture);
  });

  it('writes a name again when its font has come', () => {
    const car = sit({ overhead: true });
    car.frame();
    expect(car.frame().toScreen).toEqual(['overhead-composite']);
    car.art.overhead.needsUpdate = true;
    expect(car.frame().toScreen).toEqual(['camera-screen', 'overhead-composite']);
    expect(car.frame().toScreen).toEqual(['overhead-composite']);
  });

  it('gives the glass back as it was', () => {
    const car = makeFixture();
    const glass = car.content.scene.getObjectByName('CameraScreen') as Mesh;
    const views = createViews(new FakeRenderer(), car.content.scene, car.content.assets, profiles.sedan, [],
      { mirrorQuality: 'high', overheadQuality: 'high' });
    const during = glass.material;
    views.dispose();
    car.views.dispose();
    expect(glass.material).not.toBe(during);
    expect((glass.material as MeshBasicMaterial).map).toBeNull();
    car.content.dispose();
  });
});

describe('the round mirrors of a map (#202)', () => {
  const fixtures: ReturnType<typeof makeFixture>[] = [];
  afterEach(() => { for (const { views, content } of fixtures.splice(0)) { views.dispose(); content.dispose(); } });

  /** Right ahead of the learner, who stands at the origin and looks along -Z. */
  const AHEAD: RoundMirror = { at: [0, 2.5, -10], look: [0, 1], glassM: 0.4 };
  const wall = (centerM: Vec3Data, halfExtentsM: Vec3Data): ColliderBox =>
    ({ id: `wall ${centerM}`, kind: 'obstacle', centerM, halfExtentsM, yawRad: 0 });

  function open(mirrors: readonly RoundMirror[] = [AHEAD], walls: readonly ColliderBox[] = [],
    mirrorQuality: 'high' | 'low' = 'high', options: ViewOptions = {}) {
    const fixture = makeFixture([], { mirrorQuality, overheadQuality: 'high' }, { ...options, roundMirrors: { mirrors, walls } });
    fixtures.push(fixture);
    fixture.views.resize(1280, 720, 1);
    const glass = () => fixture.content.scene.getObjectByName('round-mirrors') as Mesh<BufferGeometry, ShaderMaterial> | undefined;
    /** How far the live picture covers the painted one in each mirror, as the last frame had it: 0 where it is not drawn. */
    const covers = () => mirrors.map((_, i) => (glass()?.visible ? glass()!.material.uniforms.uShown!.value[i] as number : 0));
    let timeMs = 0;
    /** Frames of a 60 Hz screen. */
    const run = (seconds: number, frame = makeFrame()) => Array.from({ length: Math.round(seconds * 60) }, () => {
      const from = fixture.renderer.calls.length;
      fixture.draw(timeMs, frame);
      timeMs += 1000 / 60;
      const calls = fixture.renderer.calls.slice(from), names = calls.map(({ camera }) => camera.name);
      return {
        round: calls.filter(({ camera }) => camera.name === 'round-mirror-camera'),
        mirrors: names.filter((name) => /^mirror-/.test(name)), covers: covers(),
      };
    });
    return { ...fixture, glass, covers, run };
  }
  const drawings = (frames: ReturnType<ReturnType<typeof open>['run']>) => frames.reduce((sum, { round }) => sum + round.length, 0);

  it('draws the one ahead ten times a second, at most once in a frame and never beside a mirror of the car', () => {
    const frames = open().run(10);
    expect(Math.max(...frames.map(({ round }) => round.length))).toBe(1);
    expect(frames.filter(({ round, mirrors }) => round.length > 0 && mirrors.length > 0)).toEqual([]);
    expect(drawings(frames)).toBeGreaterThanOrEqual(98);
    expect(drawings(frames)).toBeLessThanOrEqual(102);
    for (const id of ['rear', 'left']) {
      expect(frames.filter(({ mirrors }) => mirrors.includes(`mirror-${id}-camera`)).length, id).toBeGreaterThanOrEqual(99);
    }
  });

  it('draws it half as often at low mirror quality', () => {
    const count = drawings(open([AHEAD], [], 'low').run(10));
    expect(count).toBeGreaterThanOrEqual(48);
    expect(count).toBeLessThanOrEqual(52);
  });

  it.each([
    ['that is behind the learner', { ...AHEAD, at: [0, 2.5, 10], look: [0, -1] }, []],
    ['that looks the other way', { ...AHEAD, look: [0, -1] }, []],
    ['too far away to make anything out', { ...AHEAD, at: [0, 2.5, -45] }, []],
    ['behind a wall', AHEAD, [wall([0, 1.5, -6], [4, 1.5, 0.1])]],
    ['on the deck above', { ...AHEAD, at: [0, 4.5, -12] }, [wall([0, 2.9, 0], [20, 0.1, 20])]],
  ] as const)('spends nothing on one %s', (_what, mirror, walls) => {
    const { run, glass } = open([mirror as RoundMirror], walls);
    expect(drawings(run(1))).toBe(0);
    expect(glass()!.visible).toBe(false);
  });

  it('needs nothing at all on a map without them', () => {
    const { run, glass, views } = open([]);
    expect(drawings(run(1))).toBe(0);
    expect(glass()).toBeUndefined();
    expect(views.pictureTargets()).toHaveLength(makeFixture().views.pictureTargets().length);
  });

  it('has the picture ready before a mirror comes out from behind a corner', () => {
    // The wall ends just left of the line from the driver to the mirror's near edge.
    const at = (edgeX: number) => drawings(open([AHEAD], [wall([edgeX + 5, 1.5, -6], [5, 3, 0.1])]).run(0.5));
    expect(at(-3)).toBe(0);
    expect(at(-0.75)).toBeGreaterThan(0);
  });

  it('takes turns between two in view, one of them in a frame, and both keep up', () => {
    const { run, covers } = open([{ ...AHEAD, at: [-2, 2.5, -10] }, { ...AHEAD, at: [3, 2.5, -14] }]);
    const frames = run(3);
    expect(Math.max(...frames.map(({ round }) => round.length))).toBe(1);
    const viewports = frames.flatMap(({ round }) => round.map(({ viewport }) => viewport.x));
    const [first, second] = [...new Set(viewports)];
    expect(second).toBeDefined();
    for (const x of [first, second]) expect(viewports.filter((other) => other === x).length).toBeGreaterThan(8);
    expect(covers()).toEqual([1, 1]);
  });

  it('is on the screen alone: no mirror and no camera picture has a mirror in a mirror', () => {
    const { run, glass, renderer, views } = open();
    views.setOverhead(true);
    views.setReversingCamera(true);
    run(0.5, makeFrame([0, 0.52, 0], 0, 0, 'R'));
    const seesGlass = ({ layerMask }: RenderCall) => (layerMask & glass()!.layers.mask) !== 0;
    const by = new Map(renderer.calls.map((call) => [call.camera.name, seesGlass(call)]));
    expect(by.get('driver-camera')).toBe(true);
    for (const [name, sees] of by) if (name !== 'driver-camera') expect(sees, name).toBe(false);
    views.setCamera('chase');
    run(0.1);
    expect(seesGlass(lastCameraCall(renderer, 'chase-camera'))).toBe(true);
  });

  it("shows the learner's own car whole, without the path estimate", () => {
    const { run, renderer, content, views } = open();
    views.setTrajectory(true);
    const path = content.scene.getObjectByName('trajectory-estimate')!, seen = new Map<string, boolean>();
    renderer.onRender = () => seen.set(renderer.calls.at(-1)!.camera.name, path.visible);
    run(0.5);
    expect(seen.get('round-mirror-camera')).toBe(false);
    expect(seen.get('driver-camera')).toBe(true);
    const { layerMask } = lastCameraCall(renderer, 'round-mirror-camera');
    for (const layer of [0, MIRROR_EXCLUDED_LAYER, OVERHEAD_EXCLUDED_LAYER]) expect(layerMask & 1 << layer).not.toBe(0);
  });

  it('puts the path estimate back when a drawing throws', () => {
    const { run, renderer, content, views } = open();
    views.setTrajectory(true);
    renderer.onRender = () => { if (renderer.calls.at(-1)!.camera.name === 'round-mirror-camera') throw new Error('lost'); };
    expect(() => run(0.5)).toThrow('lost');
    expect(content.scene.getObjectByName('trajectory-estimate')!.visible).toBe(true);
    renderer.onRender = null;
  });

  it('looks out from the glass to where the driver sees in it, with the light of that place', () => {
    const lit: string[] = [];
    const { run, renderer } = open([AHEAD], [], 'high', { beforeView: (camera) => lit.push(camera.name) });
    run(0.5);
    const { camera } = lastCameraCall(renderer, 'round-mirror-camera');
    const place = camera.getWorldPosition(new Vector3()), way = camera.getWorldDirection(new Vector3());
    expect(place.distanceTo(new Vector3(...AHEAD.at))).toBeLessThan(0.15);
    // The driver looks up into it, so it looks back over the driver's head.
    expect(way.z).toBeGreaterThan(0.95);
    expect(way.y).toBeGreaterThan(0.05);
    expect(lit).toContain('round-mirror-camera');
  });

  it('comes over the painted picture little by little, and stays', () => {
    const frames = open().run(1).map(({ covers }) => covers[0]!);
    expect(frames[0]).toBe(0);
    const steps = frames.slice(1).map((now, i) => now - frames[i]!);
    expect(Math.max(...steps)).toBeLessThan(0.1);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(frames[Math.round(0.4 * 60)]).toBe(1);
    expect(frames.at(-1)).toBe(1);
  });

  it('keeps its picture behind a pillar that passes by, and never brings back an old one', () => {
    const pillar: ColliderBox[] = [];
    const { run, covers } = open([AHEAD], pillar);
    run(1);
    const hide = (seconds: number) => {
      pillar.push(wall([0, 1.5, -6], [4, 3, 0.1]));
      run(seconds);
      pillar.length = 0;
      return run(0.2);
    };
    expect(Math.min(...hide(0.3).map((frame) => frame.covers[0]!))).toBe(1);
    // Hidden for long: from the painted picture again.
    expect(hide(5)[0]!.covers[0]).toBeLessThan(0.1);
    run(0.5);
    expect(covers()).toEqual([1]);
  });

  it('shows no picture from before when the car is put back somewhere else', () => {
    const { run, views } = open();
    run(1);
    views.invalidatePictures();
    const [first, second] = run(0.05);
    expect(first).toMatchObject({ mirrors: { length: 2 }, round: { length: 0 }, covers: [0] });
    expect(second).toMatchObject({ mirrors: { length: 0 }, round: { length: 1 } });
  });

  it('is new after the change between the seat and the outside view', () => {
    const { run, views } = open();
    run(1);
    for (const mode of ['chase', 'driver'] as const) {
      views.setCamera(mode);
      expect(drawings(run(2 / 60))).toBe(1);
    }
  });

  it('is drawn once while loading wherever it hangs, like every other picture', () => {
    const { views, renderer, content, glass } = open([{ ...AHEAD, at: [0, 2.5, 40], look: [0, -1] }]);
    const seen = new Map<string, boolean>();
    renderer.onRender = () => seen.set(renderer.calls.at(-1)!.camera.name, glass()!.visible);
    const frame = makeFrame([0, 0.52, 0], 0, 0, 'P');
    content.apply(frame, new PerspectiveCamera());
    views.renderEverything(frame, 0);
    expect(renderer.calls.filter(({ camera }) => camera.name === 'round-mirror-camera')).toHaveLength(1);
    expect(seen.get('driver-camera')).toBe(true);
    expect(views.pictureTargets()).toContain(lastCameraCall(renderer, 'round-mirror-camera').target);
    views.render(frame, 0);
    expect(glass()!.visible).toBe(false);
    expect(renderer.calls.filter(({ camera }) => camera.name === 'round-mirror-camera')).toHaveLength(1);
  });

  it('gives back all it took', () => {
    const { run, views, renderer, content, glass } = open();
    run(0.5);
    const { target } = lastCameraCall(renderer, 'round-mirror-camera'), mesh = glass()!;
    const spies = [target!, mesh.geometry, mesh.material].map((thing) => vi.spyOn(thing as { dispose(): void }, 'dispose'));
    views.dispose();
    views.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
    expect(content.scene.getObjectByName('round-mirrors')).toBeUndefined();
  });
});
