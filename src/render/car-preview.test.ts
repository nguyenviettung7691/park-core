// @vitest-environment jsdom
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VehicleId } from '../contracts';
import { vi as messages } from '../messages';
import { createCarPreview, LAST_CAR_MS, REST_MS } from './car-preview';
import { MAX_TILT_RAD, MIN_TILT_RAD, START_ANGLE_RAD, START_TILT_RAD } from './car-stage';

afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.useRealTimers(); });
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
  const tilts: number[] = [];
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
          // From the point that the camera looks at, 0.35 m above the ground.
          tilts.push(Math.atan2(camera.position.y - 0.35, Math.hypot(camera.position.x, camera.position.z)));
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
    preview, frames, loads, drawn, tilts, renderers,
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

function pointer(canvas: HTMLCanvasElement, type: string, [clientX, clientY]: readonly [number, number], more: PointerEventInit = {}) {
  canvas.dispatchEvent(new PointerEvent(type, {
    pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, bubbles: true, cancelable: true, clientX, clientY, ...more,
  }));
}
/** Presses on the first place and moves over the rest, without letting go. */
function press(canvas: HTMLCanvasElement, [first, ...rest]: readonly (readonly [number, number])[], more: PointerEventInit = {}) {
  canvas.setPointerCapture ??= () => {};
  pointer(canvas, 'pointerdown', first!, more);
  for (const place of rest) pointer(canvas, 'pointermove', place, more);
}
function drag(canvas: HTMLCanvasElement, places: readonly (readonly [number, number])[], more: PointerEventInit = {}) {
  press(canvas, places, more);
  pointer(canvas, 'pointerup', places.at(-1)!, more);
}

/** A menu whose car has loaded and turns, or stands still with less motion. */
async function shown(options: Parameters<typeof fixture>[0] = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const f = fixture(options);
  f.preview.show(f.host(), 'sedan');
  await f.tick();
  const sedan = carModel('car-sedan');
  f.loads[0]!.finish(sedan.root);
  await f.tick(3);
  return { ...f, sedan, canvas: f.canvas };
}

it('loads the car after the menu shows, then draws it over the picture from the same angle, turning', async () => {
  const f = fixture();
  const host = f.host();
  f.preview.show(host, 'sedan');
  expect(f.loads).toHaveLength(0);
  await f.tick();
  expect(f.loads.map(({ id }) => id)).toEqual(['sedan']);
  expect(host.querySelector('canvas')).not.toBeNull();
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

it('keeps the last car in the picture until the chosen one is ready, and shows that at the same angle (#231)', async () => {
  const f = await shown({ reducedMotion: true });
  drag(f.canvas, [[0, 0], [90, 40]]);
  await f.tick();
  const [angle, tilt] = [f.drawn.at(-1)!.angle, f.tilts.at(-1)!];
  expect(angle).not.toBeCloseTo(START_ANGLE_RAD, 1);
  const host = f.host();
  f.preview.show(host, 'cuv');
  await f.tick();
  expect(live(host)).toBe(true);
  expect(f.drawn.at(-1)!.car).toBe('car-sedan');
  expect(f.sedan.freed).not.toHaveBeenCalled();
  f.loads[1]!.finish(carModel('car-cuv').root);
  await f.tick(2);
  expect(f.sedan.freed).toHaveBeenCalledOnce();
  expect(f.drawn.at(-1)).toEqual({ car: 'car-cuv', angle: expect.closeTo(angle, 6) });
  expect(f.tilts.at(-1)).toBeCloseTo(tilt, 6);
  expect(f.canvas.getAttribute('aria-label')).toContain(messages.cuv);
});

it('shows the picture of the chosen car when its model takes long, and never frees a car that is chosen again', async () => {
  const f = await shown();
  f.preview.show(f.host(), 'cuv');
  await f.tick();
  const back = f.host();
  f.preview.show(back, 'sedan');
  vi.advanceTimersByTime(LAST_CAR_MS);
  await f.tick();
  expect(live(back)).toBe(true);
  expect(f.sedan.freed).not.toHaveBeenCalled();
  const host = f.host();
  f.preview.show(host, 'cuv');
  vi.advanceTimersByTime(LAST_CAR_MS);
  expect(f.sedan.freed).toHaveBeenCalledOnce();
  expect(live(host)).toBe(false);
  await f.tick();
  f.loads.at(-1)!.finish(carModel('car-cuv').root);
  await f.tick(2);
  expect(live(host)).toBe(true);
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

describe('turned by hand (#231)', () => {
  it('follows a drag from frame to frame: to the right, the side in front moves to the right', async () => {
    const f = await shown();
    const before = f.drawn.at(-1)!.angle;
    press(f.canvas, [[200, 100], [260, 100]]);
    await f.tick();
    const turned = f.drawn.at(-1)!.angle;
    expect(turned).toBeLessThan(before - 0.2);
    pointer(f.canvas, 'pointermove', [200, 100]);
    await f.tick();
    expect(f.drawn.at(-1)!.angle).toBeCloseTo(before, 6);
  });

  it('captures the pointer, so that a drag goes on outside the picture', async () => {
    const f = await shown();
    f.canvas.setPointerCapture = vi.fn();
    press(f.canvas, [[200, 100]]);
    expect(f.canvas.setPointerCapture).toHaveBeenCalledWith(1);
  });

  it('draws nothing while it is held still or rests, and then goes on turning from where it is', async () => {
    const f = await shown();
    press(f.canvas, [[200, 100], [260, 100]]);
    await f.tick();
    const held = f.drawn.length;
    await f.tick(5);
    expect(f.drawn).toHaveLength(held);
    pointer(f.canvas, 'pointerup', [260, 100]);
    vi.advanceTimersByTime(REST_MS - 1);
    await f.tick(5);
    expect(f.drawn).toHaveLength(held);
    expect(f.frames.size).toBe(0);
    const left = f.drawn.at(-1)!.angle;
    vi.advanceTimersByTime(1);
    await f.tick();
    expect(f.drawn.at(-1)!.angle).toBeCloseTo(left, 6);
    await f.tick(10);
    expect(f.drawn.at(-1)!.angle).toBeGreaterThan(left);
  });

  it('goes on at once after a press that did not move, as at the start of a swipe up the page', async () => {
    const f = await shown();
    press(f.canvas, [[200, 100]], { pointerType: 'touch' });
    pointer(f.canvas, 'pointercancel', [200, 100], { pointerType: 'touch' });
    const before = f.drawn.at(-1)!.angle;
    await f.tick(5);
    expect(f.drawn.at(-1)!.angle).toBeGreaterThan(before);
  });

  it('tilts with a drag down and up, within its limits and never below the ground', async () => {
    const f = await shown();
    expect(f.tilts.at(-1)).toBeCloseTo(START_TILT_RAD, 6);
    press(f.canvas, [[200, 100], [200, 120]]);
    await f.tick();
    expect(f.tilts.at(-1)).toBeGreaterThan(START_TILT_RAD);
    pointer(f.canvas, 'pointermove', [200, 2000]);
    await f.tick();
    expect(f.tilts.at(-1)).toBeCloseTo(MAX_TILT_RAD, 6);
    // Back from the limit at once, not after the whole way that went too far.
    pointer(f.canvas, 'pointermove', [200, 1980]);
    await f.tick();
    expect(f.tilts.at(-1)).toBeLessThan(MAX_TILT_RAD);
    pointer(f.canvas, 'pointermove', [200, -5000]);
    await f.tick();
    expect(f.tilts.at(-1)).toBeCloseTo(MIN_TILT_RAD, 6);
    expect(MIN_TILT_RAD).toBeGreaterThan(0);
  });

  it('leaves other mouse buttons and a second finger alone', async () => {
    const f = await shown({ reducedMotion: true });
    drag(f.canvas, [[200, 100], [260, 100]], { button: 2, buttons: 2 });
    press(f.canvas, [[200, 100]], { pointerType: 'touch' });
    press(f.canvas, [[300, 100], [400, 100]], { pointerType: 'touch', pointerId: 2 });
    await f.tick(2);
    expect(f.drawn).toHaveLength(1);
  });

  it('turns and tilts with the arrow keys, and leaves every other key to the page', async () => {
    const f = await shown({ reducedMotion: true });
    const key = (name: string, more: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more });
      f.canvas.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(key('ArrowRight')).toBe(true);
    await f.tick();
    expect(f.drawn.at(-1)!.angle).toBeLessThan(START_ANGLE_RAD);
    key('ArrowLeft');
    key('ArrowLeft');
    await f.tick();
    expect(f.drawn.at(-1)!.angle).toBeGreaterThan(START_ANGLE_RAD);
    expect(key('ArrowDown')).toBe(true);
    await f.tick();
    expect(f.tilts.at(-1)).toBeGreaterThan(START_TILT_RAD);
    const drawn = f.drawn.length;
    for (const name of ['Tab', 'Enter', ' ', 'PageDown', 'Escape']) expect(key(name), name).toBe(false);
    expect(key('ArrowLeft', { altKey: true })).toBe(false);
    await f.tick(2);
    expect(f.drawn).toHaveLength(drawn);
  });

  it('has a place in the order of the keyboard and a name that says how to turn it', async () => {
    const { canvas } = await shown();
    expect(canvas.tabIndex).toBe(0);
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe(`${messages.sedan}. ${messages.turnCarHint}`);
    expect(canvas.hasAttribute('aria-hidden')).toBe(false);
  });

  it('with less motion moves only while it is turned by hand', async () => {
    const f = await shown({ reducedMotion: true });
    drag(f.canvas, [[200, 100], [230, 100], [260, 100]]);
    await f.tick();
    // One drawing for the start, one for all that happened before the next frame.
    expect(f.drawn).toHaveLength(2);
    vi.advanceTimersByTime(REST_MS * 2);
    await f.tick(5);
    expect(f.drawn).toHaveLength(2);
    expect(f.frames.size).toBe(0);
  });

  it('draws nothing when it comes back into view unchanged, and does not turn while out of view', async () => {
    const f = await shown({ reducedMotion: true });
    f.setVisible(false);
    f.setVisible(true);
    await f.tick(2);
    expect(f.drawn).toHaveLength(1);
    const g = await shown();
    drag(g.canvas, [[200, 100], [260, 100]]);
    g.setVisible(false);
    const drawn = g.drawn.length;
    vi.advanceTimersByTime(REST_MS * 2);
    await g.tick(5);
    expect(g.drawn).toHaveLength(drawn);
    g.setVisible(true);
    await g.tick(2);
    expect(g.drawn.length).toBeGreaterThan(drawn);
  });

  it.each(['a new menu', 'another screen'])('lets go of the car when the menu gives way to %s in the middle of a drag', async (kind) => {
    const f = await shown();
    press(f.canvas, [[200, 100], [260, 100]]);
    if (kind === 'another screen') f.preview.hide();
    f.preview.show(f.host(), 'sedan');
    await f.tick();
    const before = f.drawn.at(-1)!.angle;
    pointer(f.canvas, 'pointermove', [400, 100]);
    await f.tick();
    expect(Math.abs(f.drawn.at(-1)!.angle - before)).toBeLessThan(0.05);
    vi.advanceTimersByTime(REST_MS);
    await f.tick(10);
    expect(f.drawn.at(-1)!.angle).toBeGreaterThan(before);
  });
});
