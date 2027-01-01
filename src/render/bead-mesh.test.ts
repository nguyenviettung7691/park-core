import { FrontSide, Matrix4, Vector3, type InstancedMesh, type Material } from 'three';
import { expect, it, vi } from 'vitest';
import { OVERHEAD_EXCLUDED_LAYER } from '../runtime-types';
import type { Bead } from './bead-layout';
import { createBeadMesh } from './bead-mesh';

const bead = (x: number, normal: Bead['normal'] = [0, 1, 0]): Bead => ({ position: [x, 1, 2], normal, radiusM: 0.004, onGlass: false });

/** Of one bead, in the shape that is set. */
const triangles = ({ geometry }: InstancedMesh) => geometry.drawRange.count / 3;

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

it('replaces the first beads in place and empties the slots left over', () => {
  const { mesh, set, setFirst } = createBeadMesh('test', 4);
  set([bead(1), bead(2), bead(3), bead(4)]);
  setFirst([bead(7)], 2);
  expect(mesh.count).toBe(4);
  const matrix = new Matrix4(), size = new Vector3();
  const sizes = [0, 1, 2, 3].map((i) => {
    mesh.getMatrixAt(i, matrix);
    return size.setFromMatrixScale(matrix).x;
  });
  expect(sizes.map((x) => x > 0)).toEqual([true, false, true, true]);
  mesh.getMatrixAt(0, matrix);
  expect(matrix.elements[12]).toBeCloseTo(7, 6);
  mesh.getMatrixAt(2, matrix);
  expect(matrix.elements[12]).toBeCloseTo(3, 6);
});

it('is a small translucent dome that the overhead view leaves out', () => {
  const { mesh } = createBeadMesh('test', 1);
  expect(mesh.layers.mask).toBe(1 << OVERHEAD_EXCLUDED_LAYER);
  expect(triangles(mesh)).toBeLessThanOrEqual(24);
  const material = mesh.material as Material;
  expect(material.transparent).toBe(true);
  expect(material.depthWrite).toBe(false);
  expect(material.type).toBe('MeshLambertMaterial');
});

it('shows from both sides of the glass in one draw call', () => {
  // The driver looks at the underside. It needs its own faces: a two-sided material would light them from
  // inside the cabin and draw the mesh twice.
  const { mesh } = createBeadMesh('test', 1);
  expect((mesh.material as Material).side).toBe(FrontSide);
  const position = mesh.geometry.getAttribute('position'), normal = mesh.geometry.getAttribute('normal');
  const index = mesh.geometry.getIndex()!;
  let underside = 0;
  const { start, count } = mesh.geometry.drawRange;
  for (let i = start; i < start + count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(position, index.getX(i + k)));
    const facing = b!.sub(a!).cross(c!.sub(a!));
    if (facing.y >= -1e-9) continue;
    underside += facing.length() / 2;
    for (const k of [0, 1, 2]) expect(normal.getY(index.getX(i + k))).toBe(1);
  }
  expect(underside).toBeGreaterThan(2);
});

it('is dark towards the top and bright towards the bottom, to stand out on sky and road alike', () => {
  const { mesh } = createBeadMesh('test', 1);
  // Local +Z points up a sloping surface (see `set`).
  const position = mesh.geometry.getAttribute('position'), color = mesh.geometry.getAttribute('color');
  for (let i = 0; i < position.count; i++) {
    if (position.getZ(i) > 0.5) expect(color.getX(i)).toBeLessThan(0.5);
    if (position.getZ(i) < -0.5) expect(color.getX(i)).toBeGreaterThan(1.2);
  }
  const { mesh: placed, set } = createBeadMesh('test', 1);
  set([bead(0, [0, 0.6, -0.8])]);
  const matrix = new Matrix4();
  placed.getMatrixAt(0, matrix);
  expect(new Vector3().setFromMatrixColumn(matrix, 2).normalize().distanceTo(new Vector3(0, 0.8, 0.6))).toBeLessThan(1e-6);
});

/** The way the dome's dark top edge (local +Z) points on the car, for a bead on a surface facing `normal`. */
function darkEdge(normal: Bead['normal']): Vector3 {
  const { mesh, set } = createBeadMesh('test', 1);
  set([bead(0, normal)]);
  const matrix = new Matrix4();
  mesh.getMatrixAt(0, matrix);
  return new Vector3().setFromMatrixColumn(matrix, 2).normalize();
}

it.each([
  ['windscreen', [0, 0.6, -0.8]], ['rear window', [0, 0.6, 0.8]],
  ['left window', [-0.96, 0.28, 0]], ['right window', [0.96, 0.28, 0]],
  ['quarter window', [0.6, 0.28, 0.75]],
] as const)('lights the drops on the %s from the same side: dark edge up the glass', (_, [x, y, z]) => {
  const normal = new Vector3(x, y, z).normalize();
  const edge = darkEdge(normal.toArray());
  // The steepest way up the glass.
  const uphill = new Vector3(0, 1, 0).addScaledVector(normal, -normal.y).normalize();
  expect(edge.distanceTo(uphill)).toBeLessThan(1e-6);
});

it.each([[0, 1, 0], [0, 0.995, 0.1], [0, 0.995, -0.1], [0.1, 0.995, 0]] as const)(
  'points the drops on near-level paint %s, %s, %s to the tail', (x, y, z) => {
    expect(darkEdge(new Vector3(x, y, z).normalize().toArray()).z).toBeGreaterThan(0.99);
  });

it('has simpler shapes of the same width for where its underside or its roundness does not show (#229)', () => {
  const { mesh, setShape } = createBeadMesh('test', 1);
  const { geometry } = mesh, index = geometry.getIndex()!, position = geometry.getAttribute('position');
  const shape = (name: 'whole' | 'outside' | 'small') => {
    setShape(name);
    const { start, count } = geometry.drawRange;
    const faces = Array.from({ length: count / 3 }, (_, i) => [0, 1, 2].map((k) =>
      new Vector3().fromBufferAttribute(position, index.getX(start + i * 3 + k))));
    const up = faces.filter(([a, b, c]) => b!.clone().sub(a!).cross(c!.clone().sub(a!)).y > 1e-9);
    return { triangles: triangles(mesh), facingUp: up.length, widthM: Math.max(...faces.flat().map(({ x }) => x)) };
  };
  expect(shape('small')).toEqual({ triangles: 6, facingUp: 6, widthM: shape('whole').widthM });
  expect(shape('outside')).toEqual({ triangles: 18, facingUp: 18, widthM: shape('whole').widthM });
  expect(shape('whole')).toMatchObject({ triangles: 24, facingUp: 18 });
});

it('takes beads over from another mesh, and still uploads what it was given before', () => {
  const from = createBeadMesh('from', 4), to = createBeadMesh('to', 3);
  from.set([bead(1), bead(2), bead(3), bead(4)]);
  to.take(from, [3, 1]);
  const matrix = new Matrix4();
  expect(Array.from({ length: to.mesh.count }, (_, i) => {
    to.mesh.getMatrixAt(i, matrix);
    return matrix.elements[12];
  })).toEqual([4, 2]);
  // Not drawn since: the first two places alone would leave the others as they were.
  from.set([bead(5), bead(6), bead(7), bead(8)]);
  from.setFirst([bead(9)], 2);
  expect(from.mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 4 * 16 }]);
});

it('frees everything it owns', () => {
  const beads = createBeadMesh('test', 1);
  const freed = [vi.spyOn(beads.mesh.geometry, 'dispose'), vi.spyOn(beads.mesh.material as Material, 'dispose'),
    vi.spyOn(beads.mesh, 'dispose')];
  beads.dispose();
  for (const dispose of freed) expect(dispose).toHaveBeenCalledTimes(1);
});
