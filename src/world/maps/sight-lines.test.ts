import { describe, expect, it, vi } from 'vitest';
import type { GroundPoint } from '../../contracts';
import { car, GARAGE_CAR_MPS, turnBackDetour } from '../actor-schedules';
import { mapLayouts } from './index';
import type { LayoutSolid, MapLayout } from './layout';
import { chaseEyes, firstSightOfEnds, reachablePlaces } from './sight-lines';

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
      solid('lower-wall', 'wall', [8, 8.5], [-10, 10], 4),
      solid('window', 'glass', [-8.5, -8], [-10, 10], 6),
      // Two ways out to the south: 2 m, too narrow for a car, and 4 m, closed by a boundary.
      solid('south-west', 'wall', [-8.5, -6], [10, 10.5], 6),
      solid('south-middle', 'wall', [-4, 2], [10, 10.5], 6),
      solid('south-east', 'wall', [6, 8.5], [10, 10.5], 6),
      solid('inner-wall', 'wall', [-8, 0], [-6, -5.5], 6),
      // Too high a step for a car.
      solid('platform', 'slab', [4, 8], [-10, -6], 0.6),
    ],
    // Closes the way to the north-west corner, until the learner switches the obstacles off.
    props: [{ id: 'parked', kind: 'parked-car', x: 2, z: -5.75, yawRad: Math.PI / 2 }],
    boundaries: [{ id: 'gateway', centerM: [4, 1.5, 10.25], halfExtentsM: [2, 1.5, 0.25] }],
    spawn: { x: 0, z: 0, yawRad: 0 },
    route: [[0, 0], [0, 5]],
    parkingSpots: [],
  };
  const { mapLayouts: real } = await importOriginal<typeof import('./index')>();
  // A closed room on the car park's ground, right under its first deck.
  const room = [
    solid('room-west', 'wall', [2, 2.25], [-10, 10], 2.55),
    solid('room-east', 'wall', [13.75, 14], [-10, 10], 2.55),
    solid('room-north', 'wall', [2, 14], [-10, -9.75], 2.55),
    solid('room-south', 'wall', [2, 14], [9.75, 10], 2.55),
  ];
  const carpark = { ...real.carpark, solids: [...real.carpark.solids, ...room] };
  return { mapLayouts: { ...real, garage: yard, carpark } };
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

  it('goes where a prop stands in the way, for the learner can switch it off', () => {
    const behindProp = reachablePlaces(yard, 0.5).filter(({ x, z }) => x < 0 && z < -6);
    expect(behindProp.length).toBeGreaterThan(50);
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

describe('chaseEyes', () => {
  it('stands 5.92 m up on open ground when the driver looks down', () => {
    const eyes = chaseEyes(mapLayouts.park)({ x: 0, y: 0, z: 0 });
    expect(Math.max(...eyes.map(([, y]) => y))).toBeCloseTo(5.92, 2);
  });

  it('looks sideways in a lane where a car fits only lengthways', () => {
    const eyes = chaseEyes(mapLayouts.alley)({ x: -12, y: 0, z: 10 });
    expect(Math.max(...eyes.map(([x]) => x))).toBeGreaterThan(-11.5);
    expect(Math.min(...eyes.map(([x]) => x))).toBeLessThan(-12.5);
  });

  it('is drawn in by a prop, and not once the prop is switched off', () => {
    // Straight behind a car facing +Z, over the parked car.
    const behind = chaseEyes(yard)({ x: 2, y: 0, z: -3 })
      .filter(([x, y, z]) => Math.abs(x - 2) < 1e-6 && Math.abs((y - 0.62) / (-3 - z) - 0.5) < 1e-6);
    expect(behind.map(([, , z]) => z).sort((a, b) => a - b)).toEqual([expect.closeTo(-8, 6), expect.any(Number)]);
    expect(behind.every(([, , z]) => z < -3)).toBe(true);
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

  it('sees a car over a 4 m wall from the chase camera alone, looking down', () => {
    const behindWall = drive([12, 0], HIDDEN);
    expect(firstSightOfEnds(yard, behindWall, places, { chase: false })).toBeNull();
    const sight = firstSightOfEnds(yard, behindWall, places);
    expect(sight?.end).toBe('start');
    // Higher than the camera ever stands with a level look.
    expect(sight!.eye[1]).toBeGreaterThan(3.12);
  });

  it('sees a car in a closed room when the chase camera sinks through the deck above it', () => {
    const { carpark } = mapLayouts;
    const decks = reachablePlaces(carpark, 0.5);
    expect(decks.filter(({ x, y, z }) => y < 2 && x > 2 && x < 14 && Math.abs(z) < 10)).toEqual([]);
    const inRoom = drive([8, -5], [8, 5]);
    expect(firstSightOfEnds(carpark, inRoom, decks, { chase: false })).toBeNull();
    // From the middle of the deck, where all eyes above it are blind to the room.
    const above = decks.filter(({ x, y, z }) => x === 6 && z === 0 && Math.abs(y - 2.8) < 1e-6);
    expect(above).toHaveLength(1);
    const [, eyeY] = firstSightOfEnds(carpark, inRoom, above)!.eye;
    expect(eyeY).toBeGreaterThan(0);
    expect(eyeY).toBeLessThan(2.55);
  });

  it('sees the middle of a car through a gap that hides its corners', () => {
    const across = drive([-5, 14], [20, 14]);
    const sight = firstSightOfEnds(yard, across, [{ x: -5, y: 0, z: 0 }], { chase: false });
    expect(sight?.end).toBe('start');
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
