import { DstColorFactor, Object3D, OneFactor, OrthographicCamera, PerspectiveCamera, type Camera, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import type { EnvironmentId } from '../contracts';
import { MIRROR_EXCLUDED_LAYER, OVERHEAD_EXCLUDED_LAYER, type ColliderBox } from '../runtime-types';
import { mapGlbJson } from '../test/map-glb';
import { collidersForEnvironment } from '../world/colliders';
import type { Lamp } from '../world/lamps';
import type { Conditions } from '../world/weather/conditions';
import { createLampLight, type LampLight, type LampLightOptions } from './lamp-light';

const NIGHT: Conditions = { timeOfDay: 'night', weather: 'clear' };
const NOON: Conditions = { timeOfDay: 'noon', weather: 'clear' };
const ground = (halfM = 40): ColliderBox =>
  ({ id: 'ground', kind: 'ground', centerM: [0, -0.5, 0], halfExtentsM: [halfM, 0.5, halfM], yawRad: 0 });
const STREET: Lamp = { kind: 'street', at: [0, 6, 0], dir: [0, 1] };
const TUBE: Lamp = { kind: 'tube', at: [0, 2.5, 0], dir: [1, 0] };
const LIFT_M = 0.035;

function mapWith(lamps: readonly Lamp[]): Object3D {
  const environment = new Object3D(), list = new Object3D();
  list.name = 'Lamps';
  list.userData = { lamps };
  return environment.add(list);
}
const lightOf = (lamps: readonly Lamp[], options: Partial<LampLightOptions> = {}): LampLight => createLampLight({
  environment: mapWith(lamps), boxes: [ground()], drive: 'free-drive', conditions: NIGHT, simple: false, ...options,
});

/** A camera of the drive, as `createViews` sets up its layers. */
function camera(...layers: readonly number[]): Camera {
  const view = new PerspectiveCamera();
  view.layers.mask = 1;
  for (const layer of layers) view.layers.enable(layer);
  return view;
}
const MAIN = camera(MIRROR_EXCLUDED_LAYER, OVERHEAD_EXCLUDED_LAYER);
const MIRROR = camera(OVERHEAD_EXCLUDED_LAYER), FROM_ABOVE = camera(MIRROR_EXCLUDED_LAYER);
const drawnFor = ({ mesh }: LampLight, view: Camera, onScreen = view === MAIN) =>
  mesh!.onBeforeRender({ getRenderTarget: () => (onScreen ? null : {}) } as WebGLRenderer, null!, view, mesh!.geometry,
    mesh!.material, null!);

interface Corner { readonly at: readonly number[]; readonly shape: readonly number[] }
type Triangle = readonly [Corner, Corner, Corner];
/** The triangles that `view` gets. */
function triangles(light: LampLight, view = MAIN): Triangle[] {
  if (!light.mesh) return [];
  drawnFor(light, view);
  const { index, attributes, drawRange } = light.mesh.geometry;
  const read = (name: string, i: number, size: number) =>
    Array.from({ length: size }, (_, axis) => attributes[name]!.getComponent(i, axis));
  const last = Math.min(index!.count, drawRange.start + drawRange.count);
  return Array.from({ length: (last - drawRange.start) / 3 }, (_, t) => [0, 1, 2].map((k) => {
    const i = index!.getX(drawRange.start + t * 3 + k);
    return { at: read('position', i, 3), shape: read('aShape', i, 4) };
  }) as unknown as Triangle);
}
const isPatch = (triangle: Triangle) => triangle[0].shape[3]! < 0;
const isLevel = (triangle: Triangle) => new Set(triangle.map(({ at }) => at[1]!.toFixed(4))).size === 1;
const patches = (light: LampLight, view?: Camera) => triangles(light, view).filter(isPatch);
const cones = (light: LampLight, view?: Camera) => triangles(light, view).filter((triangle) => !isPatch(triangle));

/** The light of the patches at a place seen from above: how high it lies, and 0 at their edge to 1 in the middle. */
function patchAt(light: LampLight, x: number, z: number): { y: number; light: number }[] {
  return patches(light).flatMap(([a, b, c]) => {
    const [ax, , az] = a.at as [number, number, number], [bx, , bz] = b.at as [number, number, number],
      [cx, , cz] = c.at as [number, number, number];
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-9) return [];
    const s = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, t = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
    if (s < 0 || t <= 0 || s + t >= 1) return [];
    const mix = (of: (corner: Corner) => number) => of(a) + (of(b) - of(a)) * s + (of(c) - of(a)) * t;
    const u = mix(({ shape }) => shape[0]!), v = mix(({ shape }) => shape[1]!);
    return [{ y: mix(({ at }) => at[1]!), light: Math.max(0, 1 - u * u - v * v) }];
  });
}
const lightAt = (light: LampLight, x: number, z: number) =>
  patchAt(light, x, z).reduce((most, patch) => Math.max(most, patch.light), 0);

describe('the light under the lamps of a map', () => {
  it('is a long oval on the road under a street lamp, gone at its edge', () => {
    const light = lightOf([STREET]);
    expect(lightAt(light, 0.01, 0.02)).toBeGreaterThan(0.99);
    for (const { y } of patchAt(light, 0.01, 0.02)) expect(y).toBeCloseTo(LIFT_M, 6);
    // Along the road it reaches further than across.
    expect(lightAt(light, 0.01, 5)).toBeGreaterThan(0.3);
    expect(lightAt(light, 5, 0.02)).toBe(0);
    for (const corner of patches(light).flat()) expect(corner.shape[0]! ** 2 + corner.shape[1]! ** 2).toBeGreaterThanOrEqual(1);
  });

  it('is round under a park lamp', () => {
    const light = lightOf([{ kind: 'globe', at: [0, 3.24, 0], dir: [1, 0] }]);
    expect(lightAt(light, 1, 0.01)).toBeGreaterThan(0.5);
    for (const m of [1, 2, 3]) expect(lightAt(light, m, 0.01)).toBeCloseTo(lightAt(light, 0.01, m), 6);
  });

  it('is half a circle on the ground before a wall and one on the wall below its lamp', () => {
    // The wall stands at x = 0 and faces +x.
    const light = lightOf([{ kind: 'wall', at: [0.26, 2.82, 0], outM: 0.26, dir: [1, 0] }]);
    expect(lightAt(light, 0.1, 0.02)).toBeGreaterThan(0.9);
    expect(lightAt(light, -0.1, 0.02)).toBe(0);
    const onWall = patches(light).filter((triangle) => !isLevel(triangle)).flat();
    expect(onWall.length).toBeGreaterThan(0);
    for (const { at } of onWall) {
      // Over what is painted and hung flat on a wall, 4.5 cm at most.
      expect(at[0]).toBeCloseTo(0.05, 6);
      expect(at[1]).toBeLessThanOrEqual(2.82);
      expect(at[1]).toBeGreaterThanOrEqual(0);
    }
  });

  it('ends at the edge of its floor and shines neither on the floor below nor on the one above', () => {
    const deck = (y: number): ColliderBox =>
      ({ id: `deck-${y}`, kind: 'ground', centerM: [0, y - 0.15, 0], halfExtentsM: [1, 0.15, 10], yawRad: 0 });
    const light = lightOf([{ ...TUBE, at: [0, 5.5, 0] }], { boxes: [ground(), deck(3), deck(6)] });
    expect(patchAt(light, 0.9, 0.02)[0]!.y).toBeCloseTo(3 + LIFT_M, 6);
    expect(patchAt(light, 1.1, 0.02)).toEqual([]);
    for (const { at } of patches(light).flat()) expect(at[1]).toBeCloseTo(3 + LIFT_M, 6);
  });

  it('lies on a ramp as steep as the ramp is', () => {
    const pitchRad = 0.124;
    const ramp: ColliderBox =
      { id: 'ramp', kind: 'ground', centerM: [0, 1.4, 0], halfExtentsM: [3, 0.1, 12], yawRad: 0, pitchRad };
    const light = lightOf([{ ...TUBE, at: [0, 4, 0] }], { boxes: [ground(), ramp] });
    const top = 1.4 + 0.1 / Math.cos(pitchRad);
    for (const z of [-1.5, 0.01, 1.5]) {
      expect(patchAt(light, 0.01, z).map(({ y }) => y)).toEqual([expect.closeTo(top - z * Math.tan(pitchRad) + LIFT_M, 5)]);
    }
  });

  it('lies on the kerb beside the road too', () => {
    const kerb: ColliderBox = { id: 'kerb', kind: 'curb', centerM: [2, 0.055, 0], halfExtentsM: [0.15, 0.055, 20], yawRad: 0 };
    const light = lightOf([STREET], { boxes: [ground(), kerb] });
    expect(patchAt(light, 2, 0.02).map(({ y }) => y).sort()).toEqual([expect.closeTo(LIFT_M, 6), expect.closeTo(0.11 + LIFT_M, 6)]);
    expect(patchAt(light, 2.2, 0.02)).toHaveLength(1);
  });

  it('has a cone from the lamp down to its floor, which widens', () => {
    const [a, b] = cones(lightOf([STREET]));
    const corners = [...a!, ...b!];
    for (const { at } of corners) expect([at[0], at[2]]).toEqual([0, 0]);
    expect(Math.max(...corners.map(({ at }) => at[1]!))).toBe(6);
    expect(Math.min(...corners.map(({ at }) => at[1]!))).toBe(0);
    const widthAt = (y: number) => corners.find(({ at }) => at[1] === y)!.shape[1]!;
    expect(widthAt(0)).toBeGreaterThan(5 * widthAt(6));
  });

  it('goes on and off with the lamps in the open; a tube under a roof stays on', () => {
    expect(lightOf([STREET], { conditions: NOON }).mesh).toBeNull();
    const both = [STREET, { ...TUBE, at: [20, 2.5, 0] as const }];
    for (const [conditions, onStreet] of [
      [NOON, 0], [{ timeOfDay: 'daytime', weather: 'light-rain' }, 0], [{ timeOfDay: 'daytime', weather: 'fog' }, 1],
      [{ timeOfDay: 'sunset', weather: 'clear' }, 1],
    ] as const) {
      const light = lightOf(both, { conditions });
      expect(Math.round(lightAt(light, 0.01, 0.02)), JSON.stringify(conditions)).toBe(onStreet);
      expect(lightAt(light, 20.01, 0.02)).toBeGreaterThan(0.9);
    }
  });

  it('leaves out a lamp that hangs in the other mode only', () => {
    const lamps = [{ ...TUBE, only: 'free-drive' as const }];
    expect(lightOf(lamps, { drive: 'free-drive' }).mesh).not.toBeNull();
    expect(lightOf(lamps, { drive: 'lesson' }).mesh).toBeNull();
  });

  it('is patches alone in the "performance" preset', () => {
    const full = lightOf([STREET]), simple = lightOf([STREET], { simple: true });
    expect(cones(full)).toHaveLength(2);
    expect(cones(simple)).toHaveLength(0);
    expect(patches(simple)).toEqual(patches(full));
  });

  it('adds light on the screen, and multiplies the ground in the mirrors and the 360° picture, without cones there', () => {
    const light = lightOf([STREET]);
    drawnFor(light, MAIN);
    expect([light.mesh!.material.blendSrc, light.mesh!.material.blendDst]).toEqual([OneFactor, OneFactor]);
    for (const view of [MIRROR, FROM_ABOVE, new OrthographicCamera()]) {
      drawnFor(light, view);
      expect([light.mesh!.material.blendSrc, light.mesh!.material.blendDst]).toEqual([DstColorFactor, OneFactor]);
      expect(cones(light, view)).toHaveLength(0);
      expect(patches(light, view).length).toBeGreaterThan(0);
    }
    // A round mirror's picture has all that the screen shows, but is a picture as well (#202).
    drawnFor(light, MAIN, false);
    expect([light.mesh!.material.blendSrc, light.mesh!.material.blendDst]).toEqual([DstColorFactor, OneFactor]);
    // The next picture for the screen has its cones again.
    expect(cones(light, MAIN)).toHaveLength(2);
  });

  it('is fainter the brighter the scene is, in every view', () => {
    const light = lightOf([STREET]);
    const strength = (view: Camera, share: number) => {
      light.setShare(share);
      drawnFor(light, view);
      return light.mesh!.material.uniforms.uStrength!.value as number;
    };
    for (const view of [MAIN, MIRROR]) {
      expect(strength(view, 1)).toBeGreaterThan(strength(view, 0.6));
      expect(strength(view, 0.6)).toBeGreaterThan(strength(view, 0.35));
      expect(strength(view, 0.35)).toBeGreaterThan(0);
    }
    // The strength the developer chose from pictures: a fifth of white in the middle of a patch at night.
    expect(strength(MAIN, 1)).toBe(0.2);
  });

  it('is the same smooth light in the mirrors as in every other picture (#226)', () => {
    const light = lightOf([STREET]);
    const drawnWith = (name: string) => {
      const view = camera(OVERHEAD_EXCLUDED_LAYER);
      view.name = name;
      drawnFor(light, view);
      return Object.entries(light.mesh!.material.uniforms).map(([uniform, { value }]) => [uniform, value]);
    };
    const inAnother = drawnWith('reversing-camera');
    for (const id of ['rear', 'left', 'right']) expect(drawnWith(`mirror-${id}-camera`), id).toEqual(inAnother);
  });

  it('is one draw call for all lamps, under the car shadows, and hides nothing', () => {
    const { mesh } = lightOf([STREET, { ...STREET, at: [0, 6, 18] }, { ...TUBE, at: [20, 2.5, 0] }]);
    // Two-sided and see-through, three.js would draw it twice.
    expect(mesh!.material).toMatchObject({ transparent: true, depthWrite: false, depthTest: true, forceSinglePass: true, fog: true });
    expect(mesh!.renderOrder).toBeLessThan(-1);
    expect(mesh!.children).toHaveLength(0);
    expect(mesh!.frustumCulled).toBe(false);
  });

  it('is nothing on a map without a list of lamps', () => {
    const light = createLampLight({ environment: new Object3D(), boxes: [ground()], drive: 'lesson', conditions: NIGHT, simple: false });
    expect(light.mesh).toBeNull();
    light.setShare(1);
    light.dispose();
  });
});

it.each<EnvironmentId>(['roadside', 'two-way', 'alley', 'park', 'carpark', 'garage'])('every lamp of the map %s lights the floor right below it', (id) => {
  const { lamps } = mapGlbJson(id).nodes.find(({ name }) => name === 'Lamps')!.extras as { lamps: readonly Lamp[] };
  const light = lightOf(lamps, { boxes: collidersForEnvironment(id) });
  expect(lamps.length).toBeGreaterThan(5);
  for (const { at: [x, y, z], kind } of lamps) {
    const below = patchAt(light, x + 0.011, z + 0.013).filter((patch) => patch.y < y);
    expect(Math.max(0, ...below.map((patch) => patch.light)), `${kind} at ${x}, ${z}`).toBeGreaterThan(0.9);
  }
});
