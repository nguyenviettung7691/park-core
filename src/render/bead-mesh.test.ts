import { Matrix4, Vector3, type Material } from 'three';
import { expect, it, vi } from 'vitest';
import { OVERHEAD_EXCLUDED_LAYER } from '../runtime-types';
import type { Bead } from './bead-layout';
import { createBeadMesh } from './bead-mesh';

const bead = (x: number, normal: Bead['normal'] = [0, 1, 0]): Bead => ({ position: [x, 1, 2], normal, radiusM: 0.004 });

it('sets each bead on its spot with its dome along the normal', () => {
  const { mesh, set } = createBeadMesh('test', 4);
  set([bead(1), bead(2, [0.6, 0, -0.8])]);
  expect(mesh.count).toBe(2);
  const matrix = new Matrix4();
  mesh.getMatrixAt(1, matrix);
  const up = new Vector3().setFromMatrixColumn(matrix, 1).normalize();
  expect(up.distanceTo(new Vector3(0.6, 0, -0.8))).toBeLessThan(1e-6);
  const at = new Vector3().setFromMatrixPosition(matrix);
  expect(at.distanceTo(new Vector3(2, 1, 2))).toBeLessThanOrEqual(0.001);
  expect(new Vector3().setFromMatrixColumn(matrix, 0).length()).toBeCloseTo(0.004, 6);
});

it('caps at its capacity and can show fewer without rewriting', () => {
  const { mesh, set, setCount } = createBeadMesh('test', 2);
  set([bead(1), bead(2), bead(3)]);
  expect(mesh.count).toBe(2);
  setCount(1);
  expect(mesh.count).toBe(1);
  setCount(9);
  expect(mesh.count).toBe(2);
  setCount(0);
  expect(mesh.count).toBe(0);
});

it('is a small translucent dome that the overhead view leaves out', () => {
  const { mesh } = createBeadMesh('test', 1);
  expect(mesh.layers.mask).toBe(1 << OVERHEAD_EXCLUDED_LAYER);
  const triangles = (mesh.geometry.getIndex()?.count ?? mesh.geometry.getAttribute('position').count) / 3;
  expect(triangles).toBeLessThanOrEqual(20);
  const material = mesh.material as Material;
  expect(material.transparent).toBe(true);
  expect(material.depthWrite).toBe(false);
  expect(material.type).toBe('MeshLambertMaterial');
});

it('frees everything it owns', () => {
  const beads = createBeadMesh('test', 1);
  const freed = [vi.spyOn(beads.mesh.geometry, 'dispose'), vi.spyOn(beads.mesh.material as Material, 'dispose'),
    vi.spyOn(beads.mesh, 'dispose')];
  beads.dispose();
  for (const dispose of freed) expect(dispose).toHaveBeenCalledTimes(1);
});
