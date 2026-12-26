import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { parkLayout } from './park';
import { runStand, type Stand } from './traffic-test-utils';
import { casesNow } from '../sweep-test-utils';

/** Yaw of a car heading +X, -X and -Z. */
const EAST = -Math.PI / 2, WEST = Math.PI / 2, SOUTH = 0;
const stands: readonly Stand[] = [
  ...parkLayout.parkingSpots.map(({ centerM: [x, , z] }, i): Stand => [`in lay-by ${i + 1}`, x, z, z > 0 ? EAST : WEST]),
  ['by the west fence', -28, 10, SOUTH], ['by the east fence', 28, -10, SOUTH],
  ['by the north hedge', -12, 17.8, EAST], ['by the south hedge', 14, -17.8, WEST],
];

describe('park traffic round a learner off the road', () => {
  it.each(casesNow(Object.values(profiles), ({ id }) => id === 'cuv'))('never overlaps two actors, nor holds a car up, over 600 s, wherever a $id stands',
    (profile) => {
      for (const stand of casesNow(stands, ([label]) => label === 'in lay-by 1')) {
        const { finishedAtS } = runStand('park', profile, stand);
        for (const id of ['car-park-ambient', 'car-park-east']) {
          expect(finishedAtS.get(id)!.length, `${profile.id} ${stand[0]}: ${id}`).toBeGreaterThanOrEqual(11);
        }
      }
    }, 60_000);
});
