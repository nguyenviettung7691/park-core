import { describe, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { parkFootpath } from './park';
import { runStand, type Stand } from './traffic-test-utils';
import { casesNow } from '../sweep-test-utils';

/** Yaw of a car heading +X, -X, -Z and +Z. */
const EAST = -Math.PI / 2, WEST = Math.PI / 2, SOUTH = 0, NORTH = Math.PI;
const { x } = parkFootpath;
const stands: readonly Stand[] = [
  ['in the +X lane', x, 1.25, EAST], ['in the -X lane', x, -1.25, WEST], ['on the road, facing -Z', x, 0, SOUTH],
  ['along it on the grass', x, 9, NORTH],
  ['in the north hedge gap', x, 16.6, NORTH], ['in the south hedge gap', x, -16.6, SOUTH],
];

describe('park traffic round a learner on the footpath', () => {
  it.each(casesNow(Object.values(profiles), ({ id }) => id === 'sedan'))('never overlaps two actors, nor jams, over 600 s, wherever a $id stands', (profile) => {
    for (const stand of casesNow(stands, ([label]) => label === 'on the road, facing -Z')) runStand('park', profile, stand);
  }, 60_000);
});
