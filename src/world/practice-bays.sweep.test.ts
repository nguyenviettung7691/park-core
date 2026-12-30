import { describe, expect, it } from 'vitest';
import { profiles } from '../vehicle/profiles';
import { collidersForEnvironment } from './colliders';
import { ENVIRONMENT_IDS } from './environments';
import { emptyBays } from './practice-bays';
import { waysIn } from './practice-bays-test-utils';
import { casesNow } from './sweep-test-utils';

/** Of each kind of bay a map has, the ones a pull request looks at. The nightly run looks at every one. */
const FEW = [
  'garage-7', 'garage-20', 'garage-32', 'roadside-4', 'roadside-6', 'roadside-kerb', 'alley-1', 'alley-2', 'alley-head',
  'two-way-1', 'two-way-2', 'two-way-kerb', 'park-north-west', 'park-south-west', 'park-south-east',
  'carpark-start-1', 'carpark-e3-0', 'carpark-ie2-1', 'carpark-iw3-2',
];

describe.each(ENVIRONMENT_IDS)('the bays to practise in on %s', (id) => {
  const bays = casesNow(emptyBays(id, collidersForEnvironment(id)), (bay) => FEW.includes(bay.id));

  it.each(Object.values(profiles).map((profile) => [profile.id, profile] as const))(
    'can be driven to by the %s, three at the least, which then stands in them by the parking rule', (_car, profile) => {
      const reached = bays.filter((bay) => waysIn(id, bay, profile) !== null).map((bay) => bay.id);
      expect(reached).toEqual(bays.map((bay) => bay.id));
      expect(reached.length).toBeGreaterThanOrEqual(3);
    });
});
