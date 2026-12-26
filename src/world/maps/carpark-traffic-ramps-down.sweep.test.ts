import { describe, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { DOWN_X, L0, L1, SOUTH, standThenLeave, type Stand } from './carpark-traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const { sedan, cuv } = profiles;
const stands: readonly Stand[] = [
  ...([['down to L1', DOWN_X, L1, SOUTH], ['down to L0', DOWN_X, L0, SOUTH]] as const)
    .flatMap(([name, x, y, yawRad]): Stand[] => [
      [`along the ramp ${name}`, x, y + 1.4, 0, yawRad], [`against the ramp ${name}`, x, y + 1.4, 0, yawRad + Math.PI]]),
];

// Pull requests have a learner stopped on each ramp in `carpark-traffic-on-ramps.sweep.test.ts`.
describe.runIf(everyCase)('car park traffic round a learner stopped on a ramp down', () => {
  it.each(stands.map((stand, i) => [stand[0], i % 2 === 0 ? sedan : cuv, stand] as const))(
    '%s: never moves against the one-way direction, overlaps or jams, over 900 s',
    (_label, profile, stand) => void standThenLeave(profile, stand), 60_000);
});
