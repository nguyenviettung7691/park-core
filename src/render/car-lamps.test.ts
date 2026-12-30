import {
  Box3, BufferAttribute, Color, Frustum, Group, LOD, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Scene,
  ShaderLib, Triangle, Vector3, type BufferGeometry, type Camera, type Object3D, type WebGLRenderTarget,
} from 'three';
import { describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import type { VehicleId } from '../contracts';
import { parseGlb } from '../test/parse-glb';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import type { RendererPort } from '../views/auxiliary';
import { applyMirrorCamera } from '../views/mirror-optics';
import { addHeadlamps, joinLamps } from './car-lamps';
import { drawAllOnce } from './first-draw';

/** A colour of its own for each lamp, so that a test can tell which ones are drawn. */
const COLORS = { RearLampsLit: 0.1, BrakeLampsLit: 0.2, ReverseLampsLit: 0.3, TurnSignalLeftLit: 0.4,
  TurnSignalRightLit: 0.5, HeadlampsLit: 0.6 };
type LampName = keyof typeof COLORS;

/** A panel of 0.2 x 0.1 m facing back, or ahead for the headlamps, with vertex colours of 3 or 4 parts. */
function panel(name: LampName, parts: 3 | 4, z: number): Mesh {
  const geometry = new PlaneGeometry(0.2, 0.1);
  if (name === 'HeadlampsLit') geometry.rotateY(Math.PI);
  const { count } = geometry.attributes.position!;
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(Array.from({ length: count }, () =>
    [COLORS[name], 0, 0, 0.5].slice(0, parts)).flat()), parts));
  const lamp = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
  lamp.name = name;
  lamp.position.z = z;
  lamp.visible = false;
  return lamp;
}

/** A car with its rear lamps at z = 2 and its headlamps at z = -2, in a body half a metre down and twice the size. */
function car() {
  const root = new Group();
  const body = new Group();
  body.position.y = -0.5;
  body.scale.setScalar(2);
  root.add(body);
  const names = Object.keys(COLORS) as LampName[];
  // Backwards, so that the order of drawing is not just the order in the model.
  for (const name of [...names].reverse()) {
    body.add(panel(name, name.startsWith('Turn') || name === 'HeadlampsLit' ? 3 : 4, name === 'HeadlampsLit' ? -1 : 1));
  }
  joinLamps(root);
  const light = (...lit: LampName[]) => { for (const name of names) root.getObjectByName(name)!.visible = lit.includes(name); };
  return { root, light, joined: () => root.getObjectByName('CarLampsLit') as Mesh<BufferGeometry, MeshBasicMaterial> };
}

/** The lamps that a render of `root` draws, in order, and in how many draw calls. */
function drawn(root: Object3D): { calls: number; lamps: LampName[] } {
  root.updateMatrixWorld();
  const lamps: LampName[] = [];
  let calls = 0;
  root.traverseVisible((node) => {
    if (!(node instanceof Mesh) || node.layers.mask === 0) return;
    calls++;
    const { start, count } = node.geometry.drawRange;
    for (const i of Array.from<number>(node.geometry.getIndex()!.array).slice(start, start + count)) {
      const red = node.geometry.attributes.color!.getX(i);
      const name = (Object.keys(COLORS) as LampName[]).find((key) => Math.abs(COLORS[key] - red) < 1e-6)!;
      if (lamps.at(-1) !== name) lamps.push(name);
    }
  });
  return { calls, lamps };
}

/** Whether `camera` draws anything of the lamps under `root`, asked as the renderer does. */
function drawnBy(camera: PerspectiveCamera, root: Object3D): boolean {
  camera.updateMatrixWorld();
  root.updateMatrixWorld();
  root.traverseVisible((node) => { if (node instanceof LOD) node.update(camera); });
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  let drawn = false;
  root.traverseVisible((node) => { if (node instanceof Mesh && node.layers.mask !== 0) drawn ||= frustum.intersectsObject(node); });
  return drawn;
}

describe('joinLamps', () => {
  it('draws the lit lamps of a car in one call, dim rear lights under the brake lights', () => {
    const { root, light } = car();
    expect(drawn(root)).toEqual({ calls: 0, lamps: [] });
    light('HeadlampsLit', 'RearLampsLit');
    expect(drawn(root)).toEqual({ calls: 1, lamps: ['HeadlampsLit', 'RearLampsLit'] });
    light('TurnSignalRightLit', 'BrakeLampsLit', 'RearLampsLit', 'ReverseLampsLit');
    expect(drawn(root)).toEqual({ calls: 1,
      lamps: ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalRightLit'] });
    light('TurnSignalLeftLit');
    expect(drawn(root)).toEqual({ calls: 1, lamps: ['TurnSignalLeftLit'] });
    light();
    expect(drawn(root)).toEqual({ calls: 0, lamps: [] });
  });

  it('draws the turn signals over the headlamps they are part of', () => {
    const { root, light } = car();
    light('TurnSignalLeftLit', 'HeadlampsLit', 'TurnSignalRightLit');
    expect(drawn(root)).toEqual({ calls: 1, lamps: ['HeadlampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit'] });
  });

  it('keeps every lamp where the model has it', () => {
    const { root, joined, light } = car();
    light('RearLampsLit');
    root.position.set(4, 0, 9);
    root.updateMatrixWorld();
    const { geometry, matrixWorld } = joined();
    const corners = Array.from(geometry.getIndex()!.array).slice(0, geometry.drawRange.count).map((i) =>
      new Vector3().fromBufferAttribute(geometry.attributes.position!, i).applyMatrix4(matrixWorld));
    expect(corners).toHaveLength(6);
    for (const { x, y, z } of corners) {
      expect(Math.abs(x - 4)).toBeCloseTo(0.2, 6);
      expect(Math.abs(y + 0.5)).toBeCloseTo(0.1, 6);
      expect(z).toBeCloseTo(11, 6);
    }
  });

  /** Whether a camera at `z` in the middle of the car's lane, turned by `yawRad`, draws the lamps. */
  function drawnFrom(root: Object3D, z: number, yawRad = 0): boolean {
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 0, z);
    camera.rotation.y = yawRad;
    return drawnBy(camera, root);
  }

  it('is left out of a view that has none of the lit lamps in it', () => {
    const { root, light } = car();
    light('RearLampsLit', 'BrakeLampsLit');
    expect(drawnFrom(root, 8), 'from behind').toBe(true);
    expect(drawnFrom(root, 8, Math.PI), 'from behind, turned away').toBe(false);
    light('HeadlampsLit');
    expect(drawnFrom(root, -8, Math.PI), 'from ahead').toBe(true);
    expect(drawnFrom(root, -8), 'from ahead, turned away').toBe(false);
  });

  it('is left out where the lit lamps only show their backs', () => {
    const { root, light } = car();
    light('RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit');
    expect(drawnFrom(root, 0, Math.PI), 'from the seat, looking back').toBe(false);
    expect(drawnFrom(root, -8, Math.PI), 'from ahead of the car').toBe(false);
    light('RearLampsLit', 'HeadlampsLit');
    expect(drawnFrom(root, -8, Math.PI), 'headlamps on, from ahead').toBe(true);
    expect(drawnFrom(root, 0, Math.PI), 'headlamps on, from the seat').toBe(false);
    // The headlamps are out of this view, and the rear lights in it face away.
    expect(drawnFrom(root, -1.5, Math.PI), 'from between the two').toBe(false);
    expect(drawnFrom(root, 8), 'and again from behind').toBe(true);
  });

  it('sends nothing to the GPU again until a lamp changes', () => {
    const { root, joined, light } = car();
    light('RearLampsLit');
    drawn(root);
    const { version } = joined().geometry.getIndex()!;
    drawn(root);
    expect(joined().geometry.getIndex()!.version).toBe(version);
    light('RearLampsLit', 'BrakeLampsLit');
    drawn(root);
    expect(joined().geometry.getIndex()!.version).toBeGreaterThan(version);
  });

  it('shows a colour of the model at full strength when it has no alpha', () => {
    const { joined } = car();
    const { color } = joined().geometry.attributes;
    expect(color!.itemSize).toBe(4);
    const alphaOf = new Map(Array.from({ length: color!.count }, (_, i) => [color!.getX(i).toFixed(1), color!.getW(i)]));
    expect(alphaOf.get('0.2')).toBe(0.5);
    expect(alphaOf.get('0.4')).toBe(1);
    expect(alphaOf.get('0.6')).toBe(1);
  });

  it('multiplies in the colour of a material, as a panel without vertex colours has', () => {
    const root = new Group();
    const lamp = new Mesh(new PlaneGeometry(), new MeshBasicMaterial({ color: '#fff4d6' }));
    lamp.name = 'HeadlampsLit';
    root.add(lamp);
    joinLamps(root);
    const { color } = (root.getObjectByName('CarLampsLit') as Mesh).geometry.attributes;
    const { r, g, b } = new Color('#fff4d6');
    expect([color!.getX(0), color!.getY(0), color!.getZ(0)]).toEqual([r, g, b].map((v) => expect.closeTo(v, 6)));
  });

  it('is drawn with every lamp by the step that draws everything once, and is dark again after it', () => {
    const { root, light } = car();
    light();
    const scene = new Scene();
    scene.add(root);
    let seen: { shown: boolean; corners: number } | undefined;
    let target: WebGLRenderTarget | null = null;
    const renderer = {
      render: (_: Scene, camera: Camera) => {
        root.updateMatrixWorld();
        root.traverseVisible((node) => { if (node instanceof LOD) node.update(camera); });
        const joined = root.getObjectByName('CarLampsLit') as Mesh;
        seen = { shown: joined.visible, corners: joined.geometry.drawRange.count };
      },
      setRenderTarget: (next: WebGLRenderTarget | null) => { target = next; }, getRenderTarget: () => target,
      setViewport: () => undefined, getViewport: (v) => v, setScissor: () => undefined, getScissor: (v) => v,
      setScissorTest: () => undefined, getScissorTest: () => false, setClearColor: () => undefined,
      getClearColor: (c) => c, getClearAlpha: () => 1, clear: () => undefined,
    } satisfies RendererPort;
    drawAllOnce(renderer, scene, [null]);
    // Six lamps of two triangles, though the camera of that step may be anywhere.
    expect(seen).toEqual({ shown: true, corners: 36 });
    expect(drawn(root)).toEqual({ calls: 0, lamps: [] });
  });

  it('leaves lamps that a copy of the car can join again', () => {
    const { root } = car();
    const copy = new Group();
    copy.add(root.children[0]!.clone(true));
    joinLamps(copy);
    copy.getObjectByName('BrakeLampsLit')!.visible = true;
    expect(drawn(copy)).toEqual({ calls: 1, lamps: ['BrakeLampsLit'] });
    expect(drawn(root)).toEqual({ calls: 0, lamps: [] });
  });

  it('fades in fog over twice the distance of the car it is on', () => {
    const { joined } = car();
    const { material } = joined();
    const { vertexShader, fragmentShader } = ShaderLib.basic;
    const shader = { vertexShader, fragmentShader };
    material.onBeforeCompile(shader as never, undefined as never);
    // But for the halos, which are in the fog like everything else.
    expect(shader.vertexShader).toMatch(
      /#include <fog_vertex>\s*#ifdef USE_FOG\s*vFogDepth \*= vIsHalo > 0\.5 \? 1\.0 : 0\.5;\s*#endif/);
    expect(material.customProgramCacheKey()).not.toBe(new MeshBasicMaterial().customProgramCacheKey());
  });

  it('does nothing for a car without lamps', () => {
    const root = new Group();
    joinLamps(root);
    expect(root.children).toHaveLength(0);
  });
});

describe.each(['sedan', 'cuv'] as const)('the headlamps of the %s', (id: VehicleId) => {
  /** The drawn triangles of the headlamps, in the frame of the car: panels, and the middles of the halos. */
  function headlamps() {
    const root = new Group();
    addHeadlamps(root, id).visible = true;
    joinLamps(root);
    root.updateMatrixWorld();
    const { geometry } = root.getObjectByName('CarLampsLit') as Mesh<BufferGeometry>;
    const { position, halo, color } = geometry.attributes;
    const panels: Triangle[] = [], halos: Vector3[] = [], reach: string[] = [], colors = new Set<string>();
    const index = Array.from(geometry.getIndex()!.array).slice(0, geometry.drawRange.count);
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = index.slice(i, i + 3) as [number, number, number];
      const at = (k: number) => new Vector3().fromBufferAttribute(position!, k);
      if (halo!.getX(a) !== 0) {
        if (!halos.some((middle) => middle.equals(at(a)))) halos.push(at(a));
        reach.push(...[a, b, c].map((k) => `${halo!.getX(k)} ${halo!.getY(k)}`));
        continue;
      }
      panels.push(new Triangle(at(a), at(b), at(c)));
      for (const k of [a, b, c]) colors.add(new Color().fromBufferAttribute(color!, k).getHexString());
    }
    return { root, panels, halos, reach, colors };
  }

  it('lie just over every lamp glass at the front of the model, and nowhere else', async () => {
    const model = await parseGlb(buildGlb(id));
    model.updateMatrixWorld(true);
    const details = model.getObjectByName('ExteriorDetails') as Mesh<BufferGeometry>;
    const { position, color } = details.geometry.attributes;
    const index = details.geometry.getIndex()!;
    /** The faces of the lamp glass that look out: its colour, in whatever shade the face has. */
    const glass: { plane: Vector3; corners: Vector3[] }[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const corners = [0, 1, 2].map((k) => index.getX(i + k));
      const [r, g, b] = [color!.getX(corners[0]!), color!.getY(corners[0]!), color!.getZ(corners[0]!)];
      if (Math.abs(g / r - 0.89 / 0.98) > 0.005 || Math.abs(b / r - 0.69 / 0.98) > 0.005) continue;
      const at = corners.map((k) => details.localToWorld(new Vector3().fromBufferAttribute(position!, k)));
      const plane = new Triangle(...at as [Vector3, Vector3, Vector3]).getNormal(new Vector3());
      // Out is ahead across the nose, and to the side and a little ahead round its corners. The rest are edges.
      const out = plane.z < -0.99 || (plane.z < -0.3 && Math.abs(plane.x) > 0.9);
      if (at[0]!.z < -1.9 && Math.abs(plane.y) < 0.01 && out) glass.push({ plane, corners: at });
    }
    expect(glass).toHaveLength(id === 'cuv' ? 8 : 4);
    const { panels } = headlamps();
    expect(panels).toHaveLength(glass.length);
    const covered = new Set<unknown>();
    for (const panel of panels) for (const corner of [panel.a, panel.b, panel.c]) {
      const normal = panel.getNormal(new Vector3());
      const near = glass.filter(({ plane }) => plane.dot(normal) > 0.999)
        .flatMap((face) => face.corners.map((at) => ({ face, off: corner.clone().sub(at) })))
        .sort((a, b) => a.off.length() - b.off.length());
      expect(near[0]!.off.length()).toBeLessThan(0.012);
      expect(near[0]!.off.dot(normal)).toBeGreaterThan(0.003);
      for (const { face, off } of near) if (off.length() < 0.012) covered.add(face);
    }
    expect(covered.size, 'glass with a lit panel over it').toBe(glass.length);
  });

  it('are warm white, each with a halo ahead of its middle that no part of the car reaches', async () => {
    const { panels, halos, reach, colors } = headlamps();
    expect([...colors]).toEqual(['fff4d6']);
    expect(halos).toHaveLength(2);
    // A square of two triangles for each, which the graphics card opens towards the camera.
    expect(reach.sort()).toEqual(['-1 -1', '-1 -1', '-1 -1', '-1 -1', '-1 1', '-1 1', '1 -1', '1 -1', '1 1', '1 1', '1 1', '1 1']);
    const model = await parseGlb(buildGlb(id));
    const nose = new Box3().setFromObject(model.getObjectByName('Exterior')!).min.z;
    for (const side of [-1, 1]) {
      const middle = halos.find(({ x }) => Math.sign(x) === side)!;
      const front = panels.filter((panel) => panel.getNormal(new Vector3()).z < -0.99 && Math.sign(panel.a.x) === side);
      const face = new Box3().setFromPoints(front.flatMap(({ a, b, c }) => [a, b, c])).getCenter(new Vector3());
      expect(Math.hypot(middle.x - face.x, middle.y - face.y)).toBeLessThan(1e-6);
      expect(middle.z).toBeLessThan(nose);
      expect(middle.z).toBeGreaterThan(nose - 0.05);
    }
  });

  it('cost nothing in the driver\'s view and in the mirrors of their own car', () => {
    const { root } = headlamps();
    const { mirrors } = deriveVehicleAssetContract(profiles[id]);
    const eye = new Vector3(...profiles[id].driverEyeLocalM);
    const seat = new PerspectiveCamera(80, 16 / 9, 0.1, 100);
    seat.position.copy(eye);
    for (const yaw of [0, 0.7, -0.7]) {
      seat.rotation.y = yaw;
      expect(drawnBy(seat, root), `from the seat, turned by ${yaw}`).toBe(false);
    }
    for (const [name, spec] of Object.entries(mirrors)) {
      const mirror = new PerspectiveCamera();
      applyMirrorCamera(mirror, eye, { center: new Vector3(...spec.positionM), quaternion: new Quaternion(...spec.rotation),
        halfSizeM: spec.halfSizeM, convexity: spec.convexity }, 100);
      expect(drawnBy(mirror, root), `${name} mirror`).toBe(false);
    }
    // The same car seen from ahead, as in a round mirror on a map.
    const ahead = new PerspectiveCamera(60, 1, 0.1, 100);
    ahead.position.set(0, 1, -9);
    ahead.rotation.y = Math.PI;
    expect(drawnBy(ahead, root)).toBe(true);
  });

  it('are still drawn where only the edge of a halo is in view', () => {
    const { root, halos } = headlamps();
    const outer = Math.max(...halos.map(({ x }) => x)), { y } = halos[0]!;
    const camera = new PerspectiveCamera(2, 1, 0.1, 100);
    // From straight ahead with a very narrow view, which passes beside the car's lamp.
    camera.rotation.y = Math.PI;
    camera.position.set(outer + 0.4, y, -9);
    expect(drawnBy(camera, root)).toBe(true);
    camera.position.x = outer + 0.8;
    expect(drawnBy(camera, root)).toBe(false);
  });
});
