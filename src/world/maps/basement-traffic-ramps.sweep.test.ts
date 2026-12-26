import { describe, it } from 'vitest';
import { basement } from './basement';
import { holdThenLeave, type LearnerPlace } from './basement-traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const { upLineX, downLineX, topLineZ } = basement;

// Pull requests have a learner stopped on both ramps in `basement-traffic-learner.test.ts`.
describe.runIf(everyCase)('basement traffic with a learner stopped on the ramps and at street level', () => {
  const places: readonly LearnerPlace[] = [
    ...([['ramp up', upLineX, 0], ['ramp down', downLineX, Math.PI]] as const)
      .flatMap(([name, x, yawRad]): readonly LearnerPlace[] => [
        [`foot of the ${name}`, x, 0, yawRad],
        [`middle of the ${name}`, x, -12, yawRad],
        [`head of the ${name}`, x, -24, yawRad],
      ]),
    ['gateway out', upLineX, -31, 0],
    ['gateway in', downLineX, -31, Math.PI],
    ['top lane', 0, topLineZ, -Math.PI / 2],
  ];
  it.each(places.map((place, i) => [place[0], place, i] as const))(
    '%s: never moves a car against the one-way direction, overlaps or touches',
    (_name, place, i) => holdThenLeave(place, i), 60_000);
});
