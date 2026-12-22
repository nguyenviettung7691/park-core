import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { profiles } from '../vehicle/profiles';
import { loadVehicleGlb } from '../test/vehicle-glb';
import { createCabinVolume, readGlassPanes } from './cabin-glass';

describe.each(['sedan', 'cuv'] as const)('glass of the shipped %s', (id) => {
  it('knows the cabin from the space around it', async () => {
    const profile = profiles[id];
    const cabin = createCabinVolume(profile, readGlassPanes(await loadVehicleGlb(id)));
    const com = profile.centerOfMassHeightM;
    const roof = profile.bodySizeM[1] - com;
    const streak = (x: number, y: number, z: number) =>
      cabin.crossedBy(new Vector3(x, y, z), new Vector3(x, y + 0.45, z));
    expect(streak(0, 1.1 - com, 0)).toBe(true); // between the front seats
    expect(streak(-0.35, 0.7 - com, -0.9)).toBe(true); // over the steering wheel
    expect(streak(0, roof - 0.1, 0)).toBe(true); // through the roof
    expect(streak(0, roof + 0.01, 0)).toBe(false); // just above the roof
    expect(streak(0, 1.05 - com, -1.9)).toBe(false); // over the bonnet
    expect(streak(1.1, 1 - com, 0)).toBe(false); // beside the car
    expect(streak(0, 1 - com, 3)).toBe(false); // behind the car
  });
});

it('has no panes on a model without glazing', () => {
  expect(readGlassPanes(new Group())).toEqual([]);
});
