import { BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D } from 'three';
import { expect, it, vi } from 'vitest';
import { KEEP_UNLIT, makeLit } from './lit-materials';

function mesh(name: string, material: MeshBasicMaterial): Mesh {
  const m = new Mesh(new BoxGeometry(), material);
  m.name = name;
  return m;
}

it('swaps basic materials to Lambert and keeps lamps and mirrors unlit', () => {
  const root = new Group();
  const shared = new MeshBasicMaterial({ color: '#336699', transparent: true, opacity: 0.5 });
  shared.name = 'Paint';
  const dispose = vi.spyOn(shared, 'dispose');
  const wall = mesh('Wall', shared);
  const wall2 = mesh('Wall2', shared);
  const mirror = mesh('MirrorSurfaceRear', new MeshBasicMaterial());
  const lampGroup = new Group();
  lampGroup.name = 'BrakeLampsLit';
  const lampChild = mesh('child', new MeshBasicMaterial());
  lampGroup.add(lampChild);
  const gear = mesh('GearLampD', new MeshBasicMaterial());
  root.add(wall, wall2, mirror, lampGroup, gear);
  makeLit(root);
  expect(wall.material).toBeInstanceOf(MeshLambertMaterial);
  const lambert = wall.material as MeshLambertMaterial;
  expect(lambert.color.equals(new Color('#336699'))).toBe(true);
  expect(lambert.transparent).toBe(true);
  expect(lambert.opacity).toBe(0.5);
  expect(lambert.name).toBe('Paint');
  expect(wall2.material).toBe(wall.material);
  expect(dispose).toHaveBeenCalledTimes(1);
  for (const kept of [mirror, lampChild, gear]) expect(kept.material).toBeInstanceOf(MeshBasicMaterial);
});

it('KEEP_UNLIT matches the authored lamp and mirror names', () => {
  for (const n of ['MirrorSurfaceLeft', 'BrakeLampsLit', 'IndicatorLeftLamp', 'IndicatorRightLamp',
    'ParkingBrakeLamp', 'HeadlightLamp', 'WiperLamp', 'SeatbeltLamp', 'HazardLamp', 'GearLampP', 'SpeedometerNeedle']) expect(KEEP_UNLIT(n)).toBe(true);
  for (const n of ['Wall', 'Dashboard', 'Exterior']) expect(KEEP_UNLIT(n)).toBe(false);
});

it('setEmissiveFloor lifts only Dashboard materials', () => {
  const root = new Group();
  const dash = mesh('Dashboard', new MeshBasicMaterial({ color: '#808080' }));
  const wall = mesh('Wall', new MeshBasicMaterial({ color: '#808080' }));
  root.add(dash, new Object3D(), wall);
  const lit = makeLit(root);
  lit.setEmissiveFloor(0.15);
  const d = dash.material as MeshLambertMaterial;
  const expected = d.color.clone().multiplyScalar(0.15);
  expect(d.emissive.r).toBeCloseTo(expected.r, 6);
  expect(d.emissive.g).toBeCloseTo(expected.g, 6);
  expect(d.emissive.b).toBeCloseTo(expected.b, 6);
  expect((wall.material as MeshLambertMaterial).emissive.getHex()).toBe(0);
  lit.setEmissiveFloor(0);
  expect(d.emissive.getHex()).toBe(0);
});

it('tints the dashboard glow by its vertex colours so the cluster stays readable at night', () => {
  const root = new Group();
  const dash = mesh('Dashboard', new MeshBasicMaterial({ color: '#ffffff', vertexColors: true }));
  const wall = mesh('Wall', new MeshBasicMaterial({ color: '#ffffff', vertexColors: true }));
  root.add(dash, wall);
  makeLit(root);
  const shader = { fragmentShader: 'a\n#include <emissivemap_fragment>\nb' };
  const d = dash.material as MeshLambertMaterial;
  d.onBeforeCompile(shader as never, undefined as never);
  expect(shader.fragmentShader).toMatch(/#include <emissivemap_fragment>\s*#ifdef USE_COLOR\s*totalEmissiveRadiance \*= vColor\.rgb;/);
  expect(d.customProgramCacheKey()).not.toBe((wall.material as MeshLambertMaterial).customProgramCacheKey());
});
