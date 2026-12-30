import { describe, expect, it } from 'vitest';
import type { EnvironmentId } from '../contracts';
import { scenarios } from '../lessons/scenarios';
import { profiles } from '../vehicle/profiles';
import { collidersForEnvironment } from './colliders';
import { ENVIRONMENT_IDS } from './environments';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { mapLayouts } from './maps/index';
import { colliderPolygon, inBand, verticalExtent } from './maps/layout-test-utils';
import { bayTarget, emptyBays, type PracticeBay } from './practice-bays';

const cars = Object.values(profiles);
const bays = (id: EnvironmentId) => emptyBays(id, collidersForEnvironment(id));
const outline = ({ region }: PracticeBay) =>
  orientedRectangle(region.centerM, region.halfWidthM, region.halfLengthM, region.headingRad);

describe.each(ENVIRONMENT_IDS)('bays to practise in on %s', (id) => {
  it('has at least three empty ones, each with an id of its own', () => {
    const ids = bays(id).map((bay) => bay.id);
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(cars.map((profile) => [profile.id, profile] as const))('keeps every one clear for the %s in its middle', (_car, profile) => {
    for (const bay of bays(id)) {
      const { centerM, headingRad } = bay.region;
      const parked = orientedRectangle(centerM, profile.mirrorWidthM / 2, profile.bodySizeM[2] / 2, headingRad);
      for (const box of collidersForEnvironment(id)) {
        if (box.kind !== 'obstacle' || !inBand(verticalExtent(box), centerM[1], profile.bodySizeM[1])) continue;
        expect(polygonsOverlap(parked, colliderPolygon(box)), `${box.id} in ${bay.id}`).toBe(false);
      }
    }
  });

  it('keeps them apart from each other', () => {
    const all = bays(id);
    all.forEach((bay, index) => all.slice(index + 1).forEach((other) => {
      if (Math.abs(bay.region.centerM[1] - other.region.centerM[1]) > 1) return;
      const shrunk = { ...bay, region: {
        ...bay.region, halfWidthM: bay.region.halfWidthM - 0.11, halfLengthM: bay.region.halfLengthM - 0.11,
      } };
      expect(polygonsOverlap(outline(shrunk), outline(other)), `${bay.id} and ${other.id}`).toBe(false);
    }));
  });
});

describe('what counts as an empty bay', () => {
  it('leaves out a bay with a parked car, and offers it when the obstacles are switched off', () => {
    const without = collidersForEnvironment('two-way', { pedestrians: true, cars: true, obstacles: false });
    const taken = mapLayouts.roadside.props.filter(({ kind }) => kind === 'parked-car');
    for (const car of taken) {
      expect(bays('roadside').some(({ region }) => Math.abs(region.centerM[2] - car.z) < 3), car.id).toBe(false);
    }
    expect(emptyBays('two-way', without).map(({ id }) => id)).toEqual(bays('two-way').map(({ id }) => id));
    const roadside = emptyBays('roadside',
      collidersForEnvironment('roadside', { pedestrians: true, cars: true, obstacles: false }));
    expect(roadside.length).toBeGreaterThan(bays('roadside').length);
  });

  it('puts every bay on its floor: the car park has some on each deck', () => {
    const floors = new Set(bays('carpark').map(({ region }) => region.centerM[1]));
    expect([...floors].sort((a, b) => a - b)).toEqual([0, 2.8, 5.6]);
  });

  it('asks for the kerb gap of the lessons beside a kerb, and nowhere else', () => {
    for (const id of ENVIRONMENT_IDS) {
      for (const bay of bays(id)) {
        const target = bayTarget(bay, 0);
        expect(target.curbId === null, bay.id).toBe(!(id === 'roadside' || id === 'two-way'));
        expect(target.curbGapRangeM, bay.id).toEqual(target.curbId === null ? null : scenarios[4].target.curbGapRangeM);
        if (target.curbId !== null) {
          expect(collidersForEnvironment(id).find((box) => box.id === target.curbId)?.kind).toBe('curb');
        }
      }
    }
  });
});

describe('the parking rule for a bay', () => {
  const bay = (id: EnvironmentId, bayId: string) => bays(id).find((one) => one.id === bayId)!;
  const { insetM, stationaryDwellS, headingToleranceRad } = scenarios[1].target;

  it('takes the limits of the easy lessons', () => {
    expect(bayTarget(bay('garage', 'garage-7'), 0)).toMatchObject({ insetM, stationaryDwellS, headingToleranceRad });
  });

  it('takes a car nose in or tail in where the bay has no direction', () => {
    const garage = bay('garage', 'garage-7');
    const { headingRad } = garage.region;
    expect(bayTarget(garage, headingRad + 0.1).region.headingRad).toBe(headingRad);
    expect(Math.cos(bayTarget(garage, headingRad + Math.PI - 0.1).region.headingRad - headingRad)).toBeCloseTo(-1, 9);
  });

  it('keeps the way of the traffic along a kerb and of the slant in an angled bay', () => {
    for (const [id, bayId] of [['roadside', 'roadside-4'], ['carpark', 'carpark-e3-0'], ['park', 'park-north-west']] as const) {
      const { region } = bay(id, bayId);
      expect(bayTarget(bay(id, bayId), region.headingRad + Math.PI).region.headingRad, bayId).toBe(region.headingRad);
    }
  });

  it('is the target of the lesson that parks in the same place', () => {
    expect(bayTarget(bay('roadside', 'roadside-4'), 0)).toEqual(scenarios[4].target);
    expect(bay('carpark', 'carpark-e3-0').region).toEqual(scenarios[7].target.region);
    expect(bay('alley', 'alley-2').region).toEqual(scenarios[5].target.region);
  });
});
