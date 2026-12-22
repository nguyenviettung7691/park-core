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
    // A parked car's arms never move, so they cost no draw calls of their own.
    expect(drawn(after) - drawn(before)).toBe(kind === 'parked' ? 0 : 2);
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
