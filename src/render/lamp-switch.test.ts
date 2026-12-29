import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Conditions } from '../world/weather/conditions';
import { switchLamps } from './lamp-switch';

const NOON: Conditions = { timeOfDay: 'noon', weather: 'clear' };
/** The models have every face in a shade of its own. */
const SHADE = 0.78;
/** `windowWarm` and `glass` of the models' palette. */
const WARM = [0.74, 0.58, 0.34].map((value) => value * SHADE), GLASS = [0.24, 0.23, 0.28];

/** A map whose shining mesh has this many corners that are always on, of lamps, of shops and of windows. */
function mapWith(shines: readonly number[]) {
  const count = shines.reduce((sum, part) => sum + part, 0);
  const geometry = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3))
    .setAttribute('color', new BufferAttribute(new Float32Array(Array.from({ length: count }, () => WARM).flat()), 3));
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
  mesh.name = 'SignsLit';
  const list = new Object3D();
  list.name = 'Lamps';
  list.userData = { lamps: [], shining: 'SignsLit', shines };
  return { environment: new Group().add(mesh, list), mesh };
}
const colorAt = (mesh: Mesh<BufferGeometry>, i: number) =>
  [0, 1, 2].map((axis) => mesh.geometry.attributes.color!.getComponent(i, axis));

describe('switching what shines on a map', () => {
  it.each<Conditions>([
    { timeOfDay: 'night', weather: 'clear' }, { timeOfDay: 'sunset', weather: 'cloudy' },
    { timeOfDay: 'noon', weather: 'fog' }, { timeOfDay: 'daytime', weather: 'storm' },
  ])('leaves everything shining in $timeOfDay, $weather', (conditions) => {
    const { environment, mesh } = mapWith([0, 2, 3, 4]);
    const { material } = mesh;
    switchLamps(environment, conditions);
    expect(mesh.material).toBe(material);
    expect(colorAt(mesh, 8)[0]).toBeCloseTo(WARM[0]!, 5);
  });

  it('gives lamps, signs and shops the light of the day, and windows dark glass', () => {
    const { environment, mesh } = mapWith([0, 2, 3, 4]);
    const freed = vi.spyOn(mesh.material, 'dispose');
    switchLamps(environment, NOON);
    expect(mesh.material).toBeInstanceOf(MeshLambertMaterial);
    expect(mesh.material.vertexColors).toBe(true);
    expect(freed).toHaveBeenCalledOnce();
    // Nothing shines on, so it draws with the same program as the walls.
    expect(mesh.geometry.attributes.aShine).toBeUndefined();
    // A sign keeps its colours, so it can still be read.
    for (const i of [0, 4]) expect(colorAt(mesh, i)[0]).toBeCloseTo(WARM[0]!, 5);
    // As the glass of the windows beside them, in the shade its side of the house is drawn in.
    for (const i of [5, 8]) colorAt(mesh, i).forEach((value, axis) => expect(value).toBeCloseTo(GLASS[axis]! * SHADE, 5));
  });

  it('is the same in light rain by day', () => {
    const { environment, mesh } = mapWith([0, 2, 3, 4]);
    switchLamps(environment, { timeOfDay: 'daytime', weather: 'light-rain' });
    expect(mesh.material).toBeInstanceOf(MeshLambertMaterial);
  });

  it('keeps on what hangs under a roof', () => {
    const { environment, mesh } = mapWith([3, 2, 0, 1]);
    switchLamps(environment, NOON);
    const { aShine } = mesh.geometry.attributes;
    expect(Array.from({ length: 6 }, (_, i) => aShine!.getX(i))).toEqual([1, 1, 1, 0, 0, 0]);
  });

  it('changes nothing on a map that is all under a roof', () => {
    const { environment, mesh } = mapWith([3, 0, 0, 0]);
    environment.getObjectByName('Lamps')!.userData = { lamps: [] };
    const { material } = mesh;
    switchLamps(environment, NOON);
    expect(mesh.material).toBe(material);
  });
});
