import { Box3, Mesh, Vector3, type Object3D } from 'three';
import { expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { parseGlb } from '../test/parse-glb';
import { createNpcCar } from './npc-car';
import { createParkedVehicle } from './parked-vehicle';

it.each(['sedan', 'cuv'] as const)('wiper arms ride along on NPC and parked %s clones without rescaling them', async (id) => {
  const [plain, armed] = await Promise.all([false, true].map(async (wiperArms) =>
    (await parseGlb(buildGlb(id, { wiperArms }))).children[0]!));
  const box = { id: 'parked', kind: 'obstacle', centerM: [0, 0.8, 0], halfExtentsM: [0.9, 0.8, 2.2], yawRad: 0 } as const;
  const drawn = (car: Object3D) => {
    let meshes = 0;
    car.traverseVisible((node) => { if (node instanceof Mesh) meshes++; });
    return meshes;
  };
  const vertices = (car: Object3D) => {
    let count = 0;
    car.traverse((node) => { if (node instanceof Mesh) count += (node as Mesh).geometry.getAttribute('position').count; });
    return count;
  };
  for (const [kind, make] of [['npc', (t: typeof plain) => createNpcCar(t!, id).root],
    ['parked', (t: typeof plain) => createParkedVehicle(t!, box)]] as const) {
    const before = make(plain), after = make(armed);
    expect(vertices(after)).toBeGreaterThan(vertices(before));
    // A parked car's arms never move, so they cost no draw calls of their own; an NPC car's cost one.
    expect(drawn(after) - drawn(before)).toBe(kind === 'parked' ? 0 : 1);
    if (kind === 'npc') expect(after.getObjectByName('WiperArmLeft')).toBeDefined();
    const scale = (car: typeof before) => car.getObjectByName('Exterior')!.getWorldScale(new Vector3()).toArray();
    before.updateMatrixWorld(true);
    after.updateMatrixWorld(true);
    // Baking recomputes bounds from 32-bit vertices, so allow rounding (a micrometre), not a real change.
    scale(after).forEach((value, axis) => expect(value).toBeCloseTo(scale(before)[axis]!, 6));
    const [was, now] = [before, after].map((car) => new Box3().setFromObject(car));
    expect(now!.min.distanceTo(was!.min)).toBeLessThan(1e-6);
    expect(now!.max.distanceTo(was!.max)).toBeLessThan(1e-6);
  }
});

it.each(['sedan', 'cuv'] as const)('a parked %s is one draw call that keeps every visible triangle', async (id) => {
  const template = (await parseGlb(buildGlb(id))).children[0]!;
  const car = createParkedVehicle(template, { id: 'parked', kind: 'obstacle', centerM: [2, 0.8, -5],
    halfExtentsM: [0.9, 0.8, 2.2], yawRad: 0.5 });
  const visible = (root: Object3D, skip = '') => {
    const found: Mesh[] = [];
    root.traverseVisible((node) => { if (node instanceof Mesh && node.name !== skip) found.push(node); });
    return found;
  };
  const triangles = (meshes: Mesh[]) => meshes.reduce((sum, { geometry }) => sum + geometry.getIndex()!.count / 3, 0);
  const wheels = ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'].map((name) => template.getObjectByName(name)!);
  const lit = /Lit$/;
  // Parked cars swap the one-sided outer glass for the plain panes (`ParkedGlazing`).
  const expected = [template.getObjectByName('Exterior')!, ...wheels]
    .flatMap((root) => visible(root, 'ExteriorWindowFaces')).filter(({ name }) => !lit.test(name));
  if (!expected.some(({ name }) => name === 'StaticWindowFaces')) {
    expected.push(template.getObjectByName('StaticWindowFaces') as Mesh);
  }
  expect(expected.length).toBeGreaterThan(10);
  expect(visible(car)).toHaveLength(1);
  expect(triangles(visible(car))).toBe(triangles(expected));
  // Wheels stay where they were: the shell still reaches the ground and fills the collider.
  car.rotation.y = 0;
  const bounds = new Box3().setFromObject(car);
  expect(bounds.min.y).toBeCloseTo(0, 4);
  expect(bounds.max.z - bounds.min.z).toBeCloseTo(4.4, 4);
});
