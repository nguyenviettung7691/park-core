import type { EnvironmentId, OrientedRegion, ParkingTarget } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { STRICTNESS } from '../lessons/strictness';
import { profiles } from '../vehicle/profiles';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { alleyLayout } from './maps/alley';
import { basementLayout } from './maps/basement';
import { CARPARK_FLOORS_Y, carparkBay, carparkBayRows, carparkBaySlots, carparkStartBays } from './maps/carpark';
import { oneWayLayout, oneWayStreet } from './maps/oneWay';
import { twoWayLayout } from './maps/twoWay';
import { verticalExtent } from './oriented-box';

/*
 * Where a learner can practise parking in free drive (#204): the places of each map's own layout, with the sizes
 * the lessons use for places of their kind. None is made up while the app runs.
 */

export interface PracticeBay {
  readonly id: string;
  /** On the floor it lies on. */
  readonly region: OrientedRegion;
  /** The car may stand in it nose in or tail in. Otherwise it faces along `region.headingRad`. */
  readonly eitherWay: boolean;
  /** The kerb it lies along: the car then has to stand as near to it as in the lessons. */
  readonly curbId: string | null;
}

const EAST = -Math.PI / 2, WEST = Math.PI / 2;

const place = (id: string, [x, y, z]: readonly [number, number, number], widthM: number, lengthM: number,
  headingRad: number, more: { readonly eitherWay?: true; readonly curbId?: string } = {}): PracticeBay => ({
  id,
  region: { centerM: [x, y, z], halfWidthM: widthM / 2, halfLengthM: lengthM / 2, headingRad },
  eitherWay: more.eitherWay ?? false,
  curbId: more.curbId ?? null,
});

const ONE_WAY_KERB = { curbId: 'roadside-curb-right' }, TWO_WAY_KERB = { curbId: 'two-way-curb-north' };

/** The place of lesson 4 at each painted bay the car can drive to, and one on the free strip before the zebra. */
const roadside = [
  ...oneWayLayout.parkingSpots.map(({ centerM: [x, y, z] }, index) =>
    place(`roadside-${index + 1}`, [x, y, z], 2.5, 7, 0, ONE_WAY_KERB))
    .filter(({ region }) => Math.abs(region.centerM[2]) < oneWayStreet.playZ[1]),
  place('roadside-kerb', [2.9, 0, -15.7], 2.5, 7, 0, ONE_WAY_KERB),
];

const garage = basementLayout.parkingSpots.map((region, index): PracticeBay =>
  ({ id: `garage-${index + 1}`, region, eitherWay: true, curbId: null }));

const [alleyEnd, alleyBay] = alleyLayout.parkingSpots;
const alley = [
  place('alley-1', [alleyEnd!.centerM[0], 0, alleyEnd!.centerM[2]], 2.6, 5.4, alleyEnd!.headingRad, { eitherWay: true }),
  // As in lesson 5.
  place('alley-2', [alleyBay!.centerM[0], 0, alleyBay!.centerM[2]], 2.6, 5.6, alleyBay!.headingRad),
  // The head of the first lane, before the shut gate, where the drive starts.
  place('alley-head', [alleyLayout.spawn.x, 0, alleyLayout.spawn.z], 2.6, 5.6, 0, { eitherWay: true }),
];

const twoWay = [
  // As wide and as near the kerb as in lesson 8, as long as the painted gap.
  ...twoWayLayout.parkingSpots.map(({ centerM: [x], halfLengthM, headingRad }, index) =>
    place(`two-way-${index + 1}`, [x, 0, 1.87], 2.6, halfLengthM * 2, headingRad, TWO_WAY_KERB)),
  // At the kerb ahead of the start, short of where people cross. As at the start, cars wait behind a car there.
  place('two-way-kerb', [-18.7, 0, 1.87], 2.6, 6, EAST, TWO_WAY_KERB),
];

/** Two places as in lesson 3, one behind the other, in each gravel lay-by. */
const park = [
  place('park-north-west', [-6.8, 0, 4], 2.6, 6, EAST), place('park-north-east', [0.8, 0, 4], 2.6, 6, EAST),
  place('park-south-east', [18.8, 0, -4], 2.6, 6, WEST), place('park-south-west', [11.2, 0, -4], 2.6, 6, WEST),
];

const carpark = [
  ...carparkStartBays.map((region, index): PracticeBay =>
    ({ id: `carpark-start-${index + 1}`, region, eitherWay: true, curbId: null })),
  // As in lesson 7, 0.2 m longer than the paint.
  ...CARPARK_FLOORS_Y.flatMap((y, floor) => carparkBayRows.flatMap((row) => carparkBaySlots(row, y).map((slot) => {
    const { centerM, halfWidthM, headingRad } = carparkBay(row.id, slot, y);
    return place(`carpark-${row.id}${slot}-${floor}`, [...centerM], halfWidthM * 2, 5.2, headingRad);
  }))),
];

const BAYS: Readonly<Record<EnvironmentId, readonly PracticeBay[]>> = {
  garage, roadside, alley, 'two-way': twoWay, park, carpark,
};

const cars = Object.values(profiles);
const WIDEST_M = Math.max(...cars.map(({ mirrorWidthM }) => mirrorWidthM));
const LONGEST_M = Math.max(...cars.map(({ bodySizeM }) => bodySizeM[2]));
const TALLEST_M = Math.max(...cars.map(({ bodySizeM }) => bodySizeM[1]));

/** The bays of a map in which, among `boxes`, nothing stands where a parked car would. */
export function emptyBays(id: EnvironmentId, boxes: readonly ColliderBox[]): readonly PracticeBay[] {
  const solids = boxes.filter(({ kind }) => kind === 'obstacle').map((box) => ({
    outline: orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad),
    extent: verticalExtent(box),
  }));
  return BAYS[id].filter(({ region: { centerM, headingRad } }) => {
    const car = orientedRectangle(centerM, WIDEST_M / 2, LONGEST_M / 2, headingRad);
    return solids.every(({ outline, extent: [low, high] }) =>
      high <= centerM[1] || low >= centerM[1] + TALLEST_M || !polygonsOverlap(car, outline));
  });
}

/** The parking rule for the bay, with the limits of the easy lessons, for a car that faces `carHeadingRad`. */
export function bayTarget({ region, eitherWay, curbId }: PracticeBay, carHeadingRad: number): ParkingTarget {
  const tailIn = eitherWay && Math.cos(carHeadingRad - region.headingRad) < 0;
  return {
    region: tailIn ? { ...region, headingRad: region.headingRad + Math.PI } : region,
    insetM: 0.05,
    headingToleranceRad: STRICTNESS.easy.headingToleranceRad,
    stationaryDwellS: 2,
    curbId,
    curbGapRangeM: curbId === null ? null : [0.15, 0.30],
  };
}
