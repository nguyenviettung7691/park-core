import { describe, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { A_X, B_X, EAST, L1, NORTH, NORTH_Z, SOUTH, SOUTH_Z, WEST, standThenLeave, type Stand } from './carpark-traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const { sedan, cuv } = profiles;
const stands: readonly Stand[] = [
  ['arrivals from the west ramp', -11, L1, NORTH_Z, EAST], ['arrivals from the east ramp', 16, L1, SOUTH_Z, WEST],
  ['head of aisle A, where they join', A_X, L1, -16, SOUTH], ['foot of aisle B, where they join', B_X, L1, 16, NORTH],
];

// Pull requests have one of these stands, in `carpark-traffic-l1.sweep.test.ts`.
describe.runIf(everyCase)('car park traffic round a learner stopped where the ramps join L1', () => {
  it.each(stands.map((stand, i) => [stand[0], i % 2 === 0 ? sedan : cuv, stand] as const))(
    '%s: never moves against the one-way direction, overlaps or jams, over 900 s',
    (_label, profile, stand) => void standThenLeave(profile, stand), 60_000);
});
