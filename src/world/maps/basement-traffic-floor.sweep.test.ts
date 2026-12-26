import { describe, it } from 'vitest';
import { basement } from './basement';
import { holdThenLeave, type LearnerPlace } from './basement-traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const { westLineX, eastLineX, northLineZ, crossLineZ, southLineZ } = basement;

// Pull requests have a learner parked at the start in `basement-traffic.sweep.test.ts` instead.
describe.runIf(everyCase)('basement traffic with a learner stopped on the parking floor', () => {
  const places: readonly LearnerPlace[] = [
    ['west aisle', westLineX, 5, 0],
    ['east aisle', eastLineX, 5, Math.PI],
    ['north aisle', 0, northLineZ, -Math.PI / 2],
    ['cross aisle', 0, crossLineZ, -Math.PI / 2],
    ['south aisle', 0, southLineZ, Math.PI / 2],
    ['junction of the east and south aisles', eastLineX, southLineZ, Math.PI / 2],
  ];
  it.each(places.map((place, i) => [place[0], place, i] as const))(
    '%s: never moves a car against the one-way direction, overlaps or touches',
    (_name, place, i) => holdThenLeave(place, i), 60_000);
});
