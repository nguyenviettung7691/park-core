// @vitest-environment jsdom
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { VehicleId } from '../contracts';
import { createCarPreview } from './car-preview';
import { START_ANGLE_RAD } from './car-stage';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); });
let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => { consoleError = vi.spyOn(console, 'error').mockImplementation(() => {}); });

function carModel(name: string) {
  const root = new Group();
  root.name = name;
  const geometry = new BoxGeometry(1, 1, 1);
  const freed = vi.fn();
  geometry.addEventListener('dispose', freed);
  root.add(new Mesh(geometry, new MeshBasicMaterial()));
  return { root, freed };
}

function fixture({ webgl = true, reducedMotion = false } = {}) {
  const frames = new Map<number, (nowMs: number) => void>();
  let nextFrame = 0;
  let now = 0;
  let setVisible: (visible: boolean) => void = () => {};
  const loads: { id: VehicleId; signal: AbortSignal; finish(root: Group): void; fail(): void }[] = [];
  const drawn: { car: string | undefined; angle: number }[] = [];
  const renderers: { dispose: ReturnType<typeof vi.fn>; forceContextLoss: ReturnType<typeof vi.fn> }[] = [];
  let canvas: HTMLCanvasElement | undefined;
  const preview = createCarPreview({
    createRenderer(target) {
      canvas = target;
      if (!webgl) return null;
      const renderer = {
        setPixelRatio: vi.fn(), setSize: vi.fn(), dispose: vi.fn(), forceContextLoss: vi.fn(),
        render: vi.fn((scene, camera) => {
          drawn.push({
            car: scene.children.find((node: Group) => node.name.startsWith('car-'))?.name,
            angle: Math.atan2(camera.position.x, camera.position.z),
          });
        }),
      };
      renderers.push(renderer);
      return renderer;
    },
    loadVehicle: (id, signal) => new Promise((resolve, reject) => {
      loads.push({ id, signal, finish: resolve, fail: () => reject(new Error('offline')) });
    }),
    requestFrame: (callback) => { frames.set(++nextFrame, callback); return nextFrame; },
    cancelFrame: (id) => { frames.delete(id); },
    reducedMotion: () => reducedMotion,
    watchVisible: (_host, onChange) => { setVisible = onChange; onChange(true); return () => {}; },
  });
  return {
    preview, frames, loads, drawn, renderers,
    get canvas() { return canvas!; },
    setVisible: (visible: boolean) => setVisible(visible),
    host() {
      const element = document.createElement('div');
      Object.defineProperties(element, { clientWidth: { value: 480 }, clientHeight: { value: 270 } });
      document.body.append(element);
      return element;
    },
    /** Runs the frames that are waiting, and lets a finished load land. */
    async tick(count = 1) {
      for (let i = 0; i < count; i++) {
        now += 16;
        const waiting = [...frames.values()];
        frames.clear();
        for (const callback of waiting) callback(now);
        await Promise.resolve();
        await Promise.resolve();
      }
    },
  };
}

const live = (host: HTMLElement) => host.dataset.live !== undefined;

it('loads the car after the menu shows, then draws it over the picture from the same angle, turning', async () => {
  const f = fixture();
  const host = f.host();
  f.preview.show(host, 'sedan');
  expect(f.loads).toHaveLength(0);
  await f.tick();
  expect(f.loads.map(({ id }) => id)).toEqual(['sedan']);
  expect(host.querySelector('canvas')?.getAttribute('aria-hidden')).toBe('true');
  expect(live(host)).toBe(false);
  f.loads[0]!.finish(carModel('car-sedan').root);
  await f.tick(4);
  expect(live(host)).toBe(true);
  expect(f.drawn[0]).toEqual({ car: 'car-sedan', angle: expect.closeTo(START_ANGLE_RAD, 6) });
  expect(f.drawn.at(-1)!.angle).toBeGreaterThan(START_ANGLE_RAD);
});

it('shows the last car chosen when the choice changes before a model has loaded', async () => {
  const f = fixture();
  f.preview.show(f.host(), 'sedan');
  await f.tick();
  f.preview.show(f.host(), 'cuv');
  await f.tick();
  const host = f.host();
  f.preview.show(host, 'sedan');
  await f.tick();
  expect(f.loads.map(({ id, signal }) => [id, signal.aborted]))
    .toEqual([['sedan', true], ['cuv', true], ['sedan', false]]);
  const late = carModel('car-cuv');
  f.loads[1]!.finish(late.root);
  await f.tick(2);
  expect(late.freed).toHaveBeenCalledOnce();
  expect(live(host)).toBe(false);
  f.loads[2]!.finish(carModel('car-sedan').root);
  await f.tick(2);
  expect(live(host)).toBe(true);
  expect(new Set(f.drawn.map(({ car }) => car))).toEqual(new Set(['car-sedan']));
});

it('frees the last car when another is chosen', async () => {
  const f = fixture();
  f.preview.show(f.host(), 'sedan');
  await f.tick();
  const sedan = carModel('car-sedan');
  f.loads[0]!.finish(sedan.root);
  await f.tick(2);
  const host = f.host();
  f.preview.show(host, 'cuv');
  expect(sedan.freed).toHaveBeenCalledOnce();
  expect(live(host)).toBe(false);
});

it('keeps the car and its angle when the menu is drawn again', async () => {
  const f = fixture();
  f.preview.show(f.host(), 'sedan');
  await f.tick();
  f.loads[0]!.finish(carModel('car-sedan').root);
  await f.tick(10);
  const before = f.drawn.at(-1)!.angle;
  const host = f.host();
  f.preview.show(host, 'sedan');
  // At once: the still picture must not flash up in between.
  expect(live(host)).toBe(true);
  await f.tick(2);
  expect(f.loads).toHaveLength(1);
  expect(f.renderers).toHaveLength(1);
  expect(document.querySelectorAll('canvas')).toHaveLength(1);
  expect(f.drawn.at(-1)!.angle).toBeGreaterThanOrEqual(before);
});

it.each(['no WebGL', 'a failed load', 'a lost context'])('leaves the picture and says nothing after %s', async (kind) => {
  const f = fixture({ webgl: kind !== 'no WebGL' });
  const host = f.host();
  f.preview.show(host, 'sedan');
  await f.tick();
  if (kind === 'a failed load') f.loads[0]!.fail();
  if (kind === 'a lost context') {
    f.loads[0]!.finish(carModel('car-sedan').root);
    await f.tick(2);
    expect(live(host)).toBe(true);
    f.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  }
  await f.tick(2);
  expect(live(host)).toBe(false);
  expect(host.querySelector('canvas')).toBeNull();
  expect(f.frames.size).toBe(0);
  expect(consoleError).not.toHaveBeenCalled();
  // The next redraw does not try again and again.
  const loads = f.loads.length;
  f.preview.show(f.host(), 'sedan');
  await f.tick();
  expect(f.loads).toHaveLength(loads);
});

it('gives up its load and its graphics context on release, and can start again', async () => {
  const f = fixture();
  f.preview.show(f.host(), 'sedan');
  await f.tick();
  f.preview.release();
  expect(f.loads[0]!.signal.aborted).toBe(true);
  expect(f.renderers[0]!.dispose).toHaveBeenCalledOnce();
  expect(f.renderers[0]!.forceContextLoss).toHaveBeenCalledOnce();
  expect(document.querySelector('canvas')).toBeNull();
  const late = carModel('car-sedan');
  f.loads[0]!.finish(late.root);
  await f.tick(2);
  expect(late.freed).toHaveBeenCalledOnce();
  expect(f.drawn).toEqual([]);
  // A late report about the old menu does not start it again.
  f.setVisible(true);
  expect(f.frames.size).toBe(0);
  f.preview.show(f.host(), 'cuv');
  await f.tick();
  expect(f.renderers).toHaveLength(2);
  expect(f.loads.at(-1)!.id).toBe('cuv');
});

it('stops drawing while hidden or out of view', async () => {
  const f = fixture();
  const host = f.host();
  f.preview.show(host, 'sedan');
  await f.tick();
  f.loads[0]!.finish(carModel('car-sedan').root);
  await f.tick(2);
  f.setVisible(false);
  expect(f.frames.size).toBe(0);
  f.setVisible(true);
  expect(f.frames.size).toBe(1);
  f.preview.hide();
  expect(f.frames.size).toBe(0);
  expect(host.querySelector('canvas')).toBeNull();
});

it('stands still with reduced motion', async () => {
  const f = fixture({ reducedMotion: true });
  const host = f.host();
  f.preview.show(host, 'sedan');
  await f.tick();
  f.loads[0]!.finish(carModel('car-sedan').root);
  await f.tick(5);
  expect(live(host)).toBe(true);
  expect(f.drawn).toHaveLength(1);
  expect(f.drawn[0]!.angle).toBeCloseTo(START_ANGLE_RAD, 6);
  expect(f.frames.size).toBe(0);
});
