import { describe, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { A_X, B_X, EAST, L0, L2, NORTH, NORTH_Z, SOUTH, SOUTH_Z, standThenLeave, type Stand } from './carpark-traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const { sedan, cuv } = profiles;
const stands: readonly Stand[] = [
  ['off the map', 0, L0, 300, NORTH],
  ['aisle A', A_X, L2, 3, SOUTH], ['aisle B', B_X, L2, 3, NORTH],
  ['south aisle', 1.9, L2, SOUTH_Z, EAST], ['north aisle, before the way down', 15, L2, NORTH_Z, EAST],
];

// Pull requests have one of these stands, in `carpark-traffic-l1.sweep.test.ts`.
describe.runIf(everyCase)('car park traffic round a learner away, or stopped on the roof', () => {
  it.each(stands.map((stand, i) => [stand[0], i % 2 === 0 ? sedan : cuv, stand] as const))(
    '%s: never moves against the one-way direction, overlaps or jams, over 900 s',
    (_label, profile, stand) => void standThenLeave(profile, stand), 60_000);
});
