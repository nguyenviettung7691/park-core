import { describe, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { A_X, B_X, DOWN_X, EAST, L0, NORTH, NORTH_Z, SOUTH, SOUTH_Z, WEST, standThenLeave, type Stand } from './carpark-traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const { sedan, cuv } = profiles;
const stands: readonly Stand[] = [
  ['aisle A', A_X, L0, 3, SOUTH], ['aisle B', B_X, L0, 3, NORTH],
  ['north aisle', 1.9, L0, NORTH_Z, WEST], ['south aisle', 16, L0, SOUTH_Z, WEST],
  ['way in', B_X, L0, 19.2, SOUTH], ['way out', DOWN_X, L0, 19.2, SOUTH],
];

// Pull requests have one of these stands, in `carpark-traffic-l1.sweep.test.ts`.
describe.runIf(everyCase)('car park traffic round a learner stopped on L0', () => {
  it.each(stands.map((stand, i) => [stand[0], i % 2 === 0 ? sedan : cuv, stand] as const))(
    '%s: never moves against the one-way direction, overlaps or jams, over 900 s',
    (_label, profile, stand) => void standThenLeave(profile, stand), 60_000);
});
