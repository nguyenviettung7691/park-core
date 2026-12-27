import {
  BoxGeometry, Color, Group, InstancedMesh, Mesh, MeshBasicMaterial, Scene, SpotLight, Vector4, WebGLRenderTarget,
  type Camera, type Object3D,
} from 'three';
import { describe, expect, it } from 'vitest';
import type { RendererPort } from '../views/auxiliary';
import { drawAllOnce } from './first-draw';

function setup() {
  const scene = new Scene();
  const wrapper = new Group();
  wrapper.visible = false;
  const lamp = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  lamp.visible = false;
  lamp.layers.set(2);
  const beads = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 5);
  beads.count = 0;
  const beam = new SpotLight();
  beam.visible = false;
  wrapper.add(lamp, beads, beam);
  scene.add(wrapper);
  let target: WebGLRenderTarget | null = null;
  let render: (camera: Camera) => void = () => undefined;
  const renderer = {
    render: (_: Scene, camera: Camera) => render(camera),
    setRenderTarget: (next: WebGLRenderTarget | null) => { target = next; },
    getRenderTarget: () => target,
    setViewport: () => undefined, getViewport: (v: Vector4) => v,
    setScissor: () => undefined, getScissor: (v: Vector4) => v,
    setScissorTest: () => undefined, getScissorTest: () => false,
    setClearColor: () => undefined, getClearColor: (c: Color) => c, getClearAlpha: () => 1,
    clear: () => undefined,
  } satisfies RendererPort;
  const state = () => [wrapper, lamp, beads].map((o: Object3D) => [o.visible, o.frustumCulled]).concat([[beads.count, beam.visible]] as never);
  return { scene, wrapper, lamp, beads, beam, renderer, state, target: () => target,
    onRender: (next: typeof render) => { render = next; } };
}

describe('drawAllOnce', () => {
  it('draws hidden, culled, layered and empty objects into every target, with the lights as they are', () => {
    const f = setup();
    const other = new WebGLRenderTarget(1, 1);
    const seen: unknown[] = [];
    f.onRender((camera) => {
      seen.push(f.target());
      for (const object of [f.wrapper, f.lamp, f.beads]) {
        expect(object.visible).toBe(true);
        expect(object.frustumCulled).toBe(false);
        expect(object.layers.test(camera.layers)).toBe(true);
      }
      expect(f.beads.count).toBe(1);
      expect(f.beam.visible).toBe(false);
    });
    drawAllOnce(f.renderer, f.scene, [null, other]);
    expect(seen).toEqual([null, other]);
    expect(f.target()).toBeNull();
  });

  it('puts everything back, also when a draw fails', () => {
    const f = setup();
    const before = f.state();
    drawAllOnce(f.renderer, f.scene, [null]);
    expect(f.state()).toEqual(before);
    f.onRender(() => { throw new Error('boom'); });
    expect(() => drawAllOnce(f.renderer, f.scene, [null])).toThrow('boom');
    expect(f.state()).toEqual(before);
  });
});
