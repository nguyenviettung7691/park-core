import { describe, expect, it, vi } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { collidersForEnvironment, prototypeSpawn, sandboxSpawn } from '../colliders';
import { DEFAULT_WORLD_ELEMENTS } from '../world-elements';
import type { MapLayout } from './layout';

// A hand-built layout standing in for the garage, to exercise the layout path before Tasks 3-5.
vi.mock('./index', () => {
  const layout: MapLayout = {
    id: 'garage',
    solids: [{ id: 'garage-house', kind: 'obstacle', centerM: [5, 3, -5],
      halfExtentsM: [2, 3, 4], yawRad: 0.25, art: 'building' }],
    props: [
      { id: 'garage-prop-m1', kind: 'motorbike', x: 1, z: 2, yawRad: 0 },
      { id: 'garage-prop-s1', kind: 'stone', x: 3, z: 2, yawRad: 0 },
      { id: 'garage-prop-c1', kind: 'parked-car', x: -3, z: 2, yawRad: 0, freeDriveOnly: true },
    ],
    boundaries: [{ id: 'garage-map-end', centerM: [0, 1, -15], halfExtentsM: [15, 1, 0.1] }],
    spawn: { x: -6, z: 7, yawRad: -Math.PI / 2 },
    route: [[-6, 7], [6, 7]],
    parkingSpots: [],
  };
  return { mapLayouts: { garage: layout } };
});


describe('layout-driven environments', () => {
  it('collides the map ground, layout solids, boundaries, then solid props', () => {
    expect(collidersForEnvironment('garage')).toEqual([
      { id: 'garage-ground', kind: 'ground', centerM: [0, -0.12, 0], halfExtentsM: [15, 0.12, 15], yawRad: 0 },
      { id: 'garage-house', kind: 'obstacle', centerM: [5, 3, -5], halfExtentsM: [2, 3, 4], yawRad: 0.25 },
      { id: 'garage-map-end', kind: 'obstacle', centerM: [0, 1, -15], halfExtentsM: [15, 1, 0.1],
        yawRad: 0, boundary: true },
      { id: 'garage-prop-m1', kind: 'obstacle', centerM: [1, 0.55, 2],
        halfExtentsM: [0.35, 0.55, 0.95], yawRad: 0 },
      { id: 'garage-prop-c1', kind: 'obstacle', centerM: [-3, 0.8, 2],
        halfExtentsM: [0.9, 0.8, 2.3], yawRad: 0 },
    ]);
  });

  it('leaves free-drive-only props out of lessons but keeps the boundaries', () => {
    const ids = collidersForEnvironment('garage', DEFAULT_WORLD_ELEMENTS, 'lesson').map((box) => box.id);
    expect(ids).toEqual(['garage-ground', 'garage-house', 'garage-map-end', 'garage-prop-m1']);
  });

  it('keeps the boundaries when obstacles are switched off', () => {
    const ids = collidersForEnvironment('garage', { ...DEFAULT_WORLD_ELEMENTS, obstacles: false })
      .map((box) => box.id);
    expect(ids).toEqual(['garage-ground', 'garage-house', 'garage-map-end']);
  });

  it('keeps hand-authored colliders for maps without a layout', () => {
    expect(collidersForEnvironment('roadside').map((box) => box.id)).toContain('roadside-fence');
  });

  it('spawns free drive at the layout spawn at centre-of-mass height', () => {
    expect(sandboxSpawn('garage', profiles.cuv)).toEqual({
      positionM: [-6, profiles.cuv.centerOfMassHeightM, 7], yawRad: -Math.PI / 2,
    });
    expect(sandboxSpawn('roadside', profiles.sedan)).toEqual(prototypeSpawn(profiles.sedan));
  });
});

describe('floor-aware route checks', () => {
  it('interpolates route y linearly, absent = 0', async () => {
    const { routeSamples } = await import('./layout-test-utils');
    const samples = routeSamples([[0, 0], [0, -4, 2]], 1);
    expect(samples.map((sample) => sample.y)).toEqual([0, 0.5, 1, 1.5, 2]);
  });

  it('only sweeps obstacles that overlap the body at the route height', async () => {
    const { routeIsClear } = await import('./layout-test-utils');
    const { mapLayouts } = await import('./index');
    const layout: MapLayout = {
      ...mapLayouts.garage!, route: [[-6, 7], [6, 7]],
      solids: [{ id: 'garage-house', kind: 'obstacle', centerM: [5, 3, -5],
        halfExtentsM: [2, 3, 4], yawRad: 0.25, art: 'building' }],
    };
    expect(routeIsClear(layout, profiles.sedan)).toEqual({ clear: true, firstHit: null });
    // Same plan position, but the route is far above the house's roof: still clear.
    const overHouse: MapLayout = { ...layout, route: [[5, -9, 10], [5, -1, 10]] };
    expect(routeIsClear(overHouse, profiles.sedan)).toEqual({ clear: true, firstHit: null });
    const throughHouse: MapLayout = { ...layout, route: [[5, -9], [5, -1]] };
    expect(routeIsClear(throughHouse, profiles.sedan).clear).toBe(false);
  });
});
