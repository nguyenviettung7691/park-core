import { describe, expect, it, vi } from 'vitest';
import type { GroundPoint } from '../../contracts';
import { car, GARAGE_CAR_MPS, turnBackDetour } from '../actor-schedules';
import { mapLayouts } from './index';
import type { LayoutSolid, MapLayout } from './layout';
import { firstSightOfEnds, reachablePlaces } from './sight-lines';

// A small walled yard standing in for the garage: x = -8..8, z = -10..10.
vi.mock('./index', async (importOriginal) => {
  const solid = (id: string, art: LayoutSolid['art'], [x0, x1]: readonly [number, number],
    [z0, z1]: readonly [number, number], topY: number): LayoutSolid => ({
    id, art, kind: art === 'slab' ? 'ground' : 'obstacle', yawRad: 0,
    centerM: [(x0 + x1) / 2, topY / 2, (z0 + z1) / 2],
    halfExtentsM: [(x1 - x0) / 2, topY / 2, (z1 - z0) / 2],
  });
  const yard: MapLayout = {
    id: 'garage',
    solids: [
      solid('high-wall', 'wall', [-20, 20], [-10.5, -10], 6),
      solid('low-wall', 'wall', [8, 8.5], [-10, 10], 2),
      solid('window', 'glass', [-8.5, -8], [-10, 10], 6),
      // Two ways out to the south: 2 m, too narrow for a car, and 4 m, closed by a boundary.
      solid('south-west', 'wall', [-8.5, -6], [10, 10.5], 6),
      solid('south-middle', 'wall', [-4, 2], [10, 10.5], 6),
      solid('south-east', 'wall', [6, 8.5], [10, 10.5], 6),
      // Too high a step for a car.
      solid('platform', 'slab', [4, 8], [-10, -6], 0.6),
    ],
    props: [],
    boundaries: [{ id: 'gateway', centerM: [4, 1.5, 10.25], halfExtentsM: [2, 1.5, 0.25] }],
    spawn: { x: 0, z: 0, yawRad: 0 },
    route: [[0, 0], [0, 5]],
    parkingSpots: [],
  };
  const { mapLayouts: real } = await importOriginal<typeof import('./index')>();
  return { mapLayouts: { ...real, garage: yard } };
});

const yard = mapLayouts.garage;
const drive = (...path: readonly GroundPoint[]) => car('car-test', path, GARAGE_CAR_MPS, turnBackDetour);
/** Behind the high wall, for the end a test does not look at. */
const HIDDEN: GroundPoint = [0, -16];

describe('reachablePlaces', () => {
  it('fills the yard up to its walls, through no gap narrower than a car, past no boundary and up no step', () => {
    const places = reachablePlaces(yard, 0.5);
    const at = (x: number, z: number) => places.some((place) => place.x === x && place.z === z);
    expect(places.filter(({ x, y, z }) => y !== 0 || Math.abs(x) >= 8 || Math.abs(z) > 10)).toEqual([]);
    for (const [x, z] of [[-7.5, -9], [7.5, 9], [-7.5, 9], [0, 0], [4, 9.5]] as const) {
      expect(at(x, z), `(${x}, ${z})`).toBe(true);
    }
    expect(places.filter(({ x, z }) => x > 4 && z < -6), 'on or in the platform').toEqual([]);
  });

  it('finds every deck above a point of the car park, and both ramps above each other', () => {
    const places = reachablePlaces(mapLayouts.carpark, 0.5);
    const floorsAt = (x: number, z: number) => places.filter((place) => place.x === x && place.z === z)
      .map(({ y }) => y).sort((a, b) => a - b);
    const near = (floors: readonly number[]) => floors.map((y) => expect.closeTo(y, 6));
    expect(floorsAt(-6, 0)).toEqual(near([0, 2.8, 5.6]));
    expect(floorsAt(-15.5, 0)).toEqual(near([1.4, 4.2]));
    // Inside the stair core.
    expect(floorsAt(-12, -15)).toEqual([]);
  });
});

describe('firstSightOfEnds', () => {
  const places = reachablePlaces(yard, 0.5);

  it('sees a car standing in the open on the park road', () => {
    const { park } = mapLayouts;
    const sight = firstSightOfEnds(park, drive([0, -1.25], [-20, -1.25]), reachablePlaces(park, 0.5));
    expect(sight).toMatchObject({ end: 'start' });
  });

  it('sees no car behind a high wall', () => {
    expect(firstSightOfEnds(yard, drive([-3, -14], HIDDEN), places)).toBeNull();
  });

  it('names the end it sees', () => {
    expect(firstSightOfEnds(yard, drive([0, 0], HIDDEN), places)).toMatchObject({ end: 'start' });
    expect(firstSightOfEnds(yard, drive(HIDDEN, [0, 0]), places)).toMatchObject({ end: 'finish' });
  });

  it('sees a car over a low wall from the chase camera alone', () => {
    const behindLowWall = drive([12, 0], HIDDEN);
    expect(firstSightOfEnds(yard, behindLowWall, places, { chase: false })).toBeNull();
    const sight = firstSightOfEnds(yard, behindLowWall, places);
    expect(sight?.end).toBe('start');
    expect(sight!.eye[1]).toBeGreaterThan(2);
  });

  it('looks through a window, and past a boundary', () => {
    for (const [name, at] of [['window', [-12, 0]], ['boundary', [4, 15]]] as const) {
      const sight = firstSightOfEnds(yard, drive(at, HIDDEN), [{ x: 0, y: 0, z: 0 }], { chase: false });
      expect(sight?.end, name).toBe('start');
    }
  });

  it('keeps the chase camera inside the walls it backs up to', () => {
    // Only an eye beyond the high wall could see this car.
    const byTheWall = [{ x: 0, y: 0, z: -7.5 }];
    expect(firstSightOfEnds(yard, drive([0, -14], HIDDEN), byTheWall)).toBeNull();
  });
});
