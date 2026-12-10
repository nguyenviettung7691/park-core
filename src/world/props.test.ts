import { describe, expect, it } from 'vitest';
import { PROP_SPECS, propColliders, templatesFor, type PropPlacement } from './props';

describe('prop placements', () => {
  it('turns a motorbike into an obstacle collider standing on the ground', () => {
    expect(propColliders([{ id: 'm1', kind: 'motorbike', x: 2, z: 3, yawRad: 0.5 }])).toEqual([
      { id: 'm1', kind: 'obstacle', centerM: [2, 0.55, 3], halfExtentsM: [0.35, 0.55, 0.95], yawRad: 0.5 },
    ]);
  });

  it('lifts a prop to its floor height when y is given', () => {
    const [x, y, z] = propColliders([{ id: 'c1', kind: 'parked-car', x: 1, z: 2, y: 2.8, yawRad: 0 }])[0]!
      .centerM;
    expect([x, z]).toEqual([1, 2]);
    expect(y).toBeCloseTo(3.6, 9);
  });

  it('collides rocks and parked cars but not stones, branches or litter', () => {
    const placements: PropPlacement[] = [
      { id: 's', kind: 'stone', x: 0, z: 0, yawRad: 0 },
      { id: 'b', kind: 'branch', x: 1, z: 0, yawRad: 0 },
      { id: 'l', kind: 'litter', x: 2, z: 0, yawRad: 0 },
    ];
    expect(propColliders(placements)).toEqual([]);
    expect(propColliders([
      { id: 'r', kind: 'rock', x: 0, z: 0, yawRad: 0 },
      { id: 'c', kind: 'parked-car', x: 5, z: 1, yawRad: 0 },
    ]).map((box) => [box.id, box.centerM[1]])).toEqual([['r', 0.25], ['c', 0.8]]);
  });

  it('lists the distinct GLB templates a map needs, sorted', () => {
    expect(templatesFor([
      { id: 'a', kind: 'motorbike', x: 0, z: 0, yawRad: 0 },
      { id: 'b', kind: 'rock', x: 0, z: 0, yawRad: 0 },
      { id: 'c', kind: 'motorbike', x: 0, z: 0, yawRad: 0 },
      { id: 'd', kind: 'parked-car', x: 0, z: 0, yawRad: 0 },
    ])).toEqual(['MotorbikeTemplate', 'RockTemplate']);
    expect(templatesFor([])).toEqual([]);
  });

  it('keeps the specified prop sizes', () => {
    expect(PROP_SPECS).toEqual({
      motorbike: { template: 'MotorbikeTemplate', solid: true, halfExtentsM: [0.35, 0.55, 0.95] },
      rock: { template: 'RockTemplate', solid: true, halfExtentsM: [0.35, 0.25, 0.3] },
      stone: { template: 'StoneTemplate', solid: false, halfExtentsM: [0.08, 0.05, 0.07] },
      branch: { template: 'BranchTemplate', solid: false, halfExtentsM: [0.6, 0.05, 0.08] },
      litter: { template: 'LitterTemplate', solid: false, halfExtentsM: [0.12, 0.03, 0.1] },
      'parked-car': { template: null, solid: true, halfExtentsM: [0.9, 0.8, 2.3] },
    });
  });
});
