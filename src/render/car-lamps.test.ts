import {
  BufferAttribute, Color, Frustum, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene,
  ShaderLib, Vector3, type BufferGeometry, type Camera, type Object3D, type WebGLRenderTarget,
} from 'three';
import { describe, expect, it } from 'vitest';
import type { RendererPort } from '../views/auxiliary';
import { CAR_LAMPS, joinLamps } from './car-lamps';
import { drawAllOnce } from './first-draw';

/** A colour of its own for each lamp, so that a test can tell which ones are drawn. */
const COLORS = { RearLampsLit: 0.1, BrakeLampsLit: 0.2, ReverseLampsLit: 0.3, TurnSignalLeftLit: 0.4,
  TurnSignalRightLit: 0.5, HeadlampsLit: 0.6 };
type LampName = keyof typeof COLORS;

/** A panel of 0.2 x 0.1 m facing back, with vertex colours of 3 or 4 parts. */
function panel(name: LampName, parts: 3 | 4, z: number): Mesh {
  const geometry = new PlaneGeometry(0.2, 0.1);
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

describe('joinLamps', () => {
  it('draws the lit lamps of a car in one call, dim rear lights under the brake lights', () => {
    const { root, light } = car();
    expect(drawn(root)).toEqual({ calls: 0, lamps: [] });
    light('HeadlampsLit', 'RearLampsLit');
    expect(drawn(root)).toEqual({ calls: 1, lamps: ['RearLampsLit', 'HeadlampsLit'] });
    light('TurnSignalRightLit', 'BrakeLampsLit', 'RearLampsLit', 'ReverseLampsLit');
    expect(drawn(root)).toEqual({ calls: 1,
      lamps: ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalRightLit'] });
    light('TurnSignalLeftLit');
    expect(drawn(root)).toEqual({ calls: 1, lamps: ['TurnSignalLeftLit'] });
    light();
    expect(drawn(root)).toEqual({ calls: 0, lamps: [] });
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

  it('is left out of a view that has none of the lit lamps in it', () => {
    const { root, joined, light } = car();
    const camera = new PerspectiveCamera(60, 1, 0.1, 100); // at the driver, looking ahead
    camera.updateMatrixWorld();
    const inView = () => {
      root.updateMatrixWorld();
      return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(
        camera.projectionMatrix, camera.matrixWorldInverse)).intersectsObject(joined());
    };
    light('RearLampsLit', 'BrakeLampsLit');
    expect(inView()).toBe(false);
    light('RearLampsLit', 'HeadlampsLit');
    expect(inView()).toBe(true);
    light('BrakeLampsLit');
    expect(inView()).toBe(false);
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
    let seen: ReturnType<typeof drawn> | undefined;
    let target: WebGLRenderTarget | null = null;
    const renderer = {
      render: (_: Scene, camera: Camera) => { seen = drawn(root); expect(camera.layers.mask).toBe(-1); },
      setRenderTarget: (next: WebGLRenderTarget | null) => { target = next; }, getRenderTarget: () => target,
      setViewport: () => undefined, getViewport: (v) => v, setScissor: () => undefined, getScissor: (v) => v,
      setScissorTest: () => undefined, getScissorTest: () => false, setClearColor: () => undefined,
      getClearColor: (c) => c, getClearAlpha: () => 1, clear: () => undefined,
    } satisfies RendererPort;
    drawAllOnce(renderer, scene, [null]);
    expect(seen).toEqual({ calls: 1, lamps: [...CAR_LAMPS, 'HeadlampsLit'] });
    expect(drawn(root)).toEqual({ calls: 0, lamps: [] });
  });

  it('leaves lamps that a copy of the car can join again', () => {
    const { root } = car();
    const copy = new Group();
    copy.add(root.children.find(({ name }) => name !== 'CarLampsLit')!.clone(true));
    joinLamps(copy);
    copy.getObjectByName('BrakeLampsLit')!.visible = true;
    expect(drawn(copy)).toEqual({ calls: 1, lamps: ['BrakeLampsLit'] });
    expect(drawn(root)).toEqual({ calls: 0, lamps: [] });
  });

  it('fades in fog over twice the distance of the car it is on', () => {
    const { joined } = car();
    const { material } = joined();
    const shader = { vertexShader: ShaderLib.basic.vertexShader };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.vertexShader).toMatch(/#include <fog_vertex>\s*#ifdef USE_FOG\s*vFogDepth \*= 0\.5;\s*#endif/);
    expect(material.customProgramCacheKey()).not.toBe(new MeshBasicMaterial().customProgramCacheKey());
  });

  it('does nothing for a car without lamps', () => {
    const root = new Group();
    joinLamps(root);
    expect(root.children).toHaveLength(0);
  });
});
