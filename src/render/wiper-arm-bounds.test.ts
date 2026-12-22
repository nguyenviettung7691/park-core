import { Box3, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { parseGlb } from '../test/parse-glb';
import { createNpcCar } from './npc-car';
import { createParkedVehicle } from './parked-vehicle';

it.each(['sedan', 'cuv'] as const)('wiper arms ride along on NPC and parked %s clones without rescaling them', async (id) => {
  const [plain, armed] = await Promise.all([false, true].map(async (wiperArms) =>
    (await parseGlb(buildGlb(id, { wiperArms }))).children[0]!));
  const box = { id: 'parked', kind: 'obstacle', centerM: [0, 0.8, 0], halfExtentsM: [0.9, 0.8, 2.2], yawRad: 0 } as const;
  for (const make of [(t: typeof plain) => createNpcCar(t!, id).root, (t: typeof plain) => createParkedVehicle(t!, box)]) {
    const before = make(plain), after = make(armed);
    expect(after.getObjectByName('WiperArmLeft')).toBeDefined();
    expect(after.getObjectByName('WiperArmRight')).toBeDefined();
    const scale = (car: typeof before) => car.getObjectByName('Exterior')!.getWorldScale(new Vector3()).toArray();
    before.updateMatrixWorld(true);
    after.updateMatrixWorld(true);
    expect(scale(after)).toEqual(scale(before));
    expect(new Box3().setFromObject(after).equals(new Box3().setFromObject(before))).toBe(true);
  }
});
