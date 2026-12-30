import { describe, expect, it, vi } from 'vitest';
import { Vector3, type MeshBasicMaterial } from 'three';
import type { OrientedRegion } from '../contracts';
import { createPracticeTarget } from './practice-target';

const REGION: OrientedRegion = { centerM: [4, 2.8, -7], halfWidthM: 1.25, halfLengthM: 2.6, headingRad: Math.PI / 2 };

/** The corners the mesh reaches, in the world. */
function reach({ mesh }: ReturnType<typeof createPracticeTarget>) {
  mesh.updateMatrixWorld();
  const position = mesh.geometry.getAttribute('position');
  const points = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i)
    .applyMatrix4(mesh.matrixWorld));
  const range = (axis: 'x' | 'y' | 'z') => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))];
  return { x: range('x'), y: range('y'), z: range('z') };
}

describe('the outline of the bay to practise in (#204)', () => {
  it('is hidden until a bay is marked, and lies on the floor of that bay, turned with it', () => {
    const target = createPracticeTarget();
    expect(target.mesh.visible).toBe(false);
    target.show(REGION);
    expect(target.mesh.visible).toBe(true);
    const { x, y, z } = reach(target);
    expect(x[0]).toBeCloseTo(4 - 2.6, 5);
    expect(x[1]).toBeCloseTo(4 + 2.6, 5);
    expect(z[0]).toBeCloseTo(-7 - 1.25, 5);
    expect(z[1]).toBeCloseTo(-7 + 1.25, 5);
    expect(y[0]).toBeGreaterThan(2.8);
    expect(y[1]).toBeLessThan(2.83);
    target.show(null);
    expect(target.mesh.visible).toBe(false);
    target.dispose();
  });

  it('faces up on every triangle, so it shows from above', () => {
    const { mesh, dispose } = createPracticeTarget();
    const position = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex()!;
    const corner = (i: number) => new Vector3().fromBufferAttribute(position, index.getX(i));
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)];
      expect(b.clone().sub(a).cross(c.clone().sub(a)).y).toBeGreaterThan(0);
    }
    dispose();
  });

  it('is one draw call and gives its shape and material back', () => {
    const { mesh, dispose } = createPracticeTarget();
    expect(mesh.children).toEqual([]);
    expect(Array.isArray(mesh.material)).toBe(false);
    const given = [mesh.geometry, mesh.material as MeshBasicMaterial].map((part) => {
      const listener = vi.fn();
      part.addEventListener('dispose', listener as () => void);
      return listener;
    });
    dispose();
    for (const listener of given) expect(listener).toHaveBeenCalledOnce();
  });
});
