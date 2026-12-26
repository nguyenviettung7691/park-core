import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { runStand, type Stand } from './traffic-test-utils';
import { twoWayCrossings } from './twoWay';
import { casesNow } from '../sweep-test-utils';

/** Yaw of a car heading +X, and -X. */
const EAST = -Math.PI / 2, WEST = Math.PI / 2;
const { zebraX, midBlockX } = twoWayCrossings;
// Apart from `twoWay-traffic.sweep.test.ts` to run beside it: these are its longest runs.
const stands: readonly Stand[] = [
  ['at the zebra', zebraX, 1.3, EAST], ['at the zebra, facing west', zebraX, -1.79, WEST],
  ['at the mid-block crossing', midBlockX, 0.6, EAST],
  ['at the mid-block crossing, facing west', midBlockX, -1.79, WEST],
];

describe('two-way street traffic round a learner stopped on a crossing', () => {
  it.each(casesNow(Object.values(profiles), ({ id }) => id === 'sedan'))('never overlaps two actors, nor jams, over 600 s: a $id on each crossing, both ways',
    (profile) => {
      for (const stand of casesNow(stands, ([label]) => label === 'at the zebra')) runStand('two-way', profile, stand);
    }, 60_000);

  it('keeps the car heading +X off the road behind a learner stopped past the zebra, where it would hold the other up', () => {
    const { finishedAtS } = runStand('two-way', profiles.sedan, ['past the zebra', 25.5, 1.3, EAST]);
    expect(finishedAtS.get('car-two-way-west')).toHaveLength(19);
  }, 60_000);
});
