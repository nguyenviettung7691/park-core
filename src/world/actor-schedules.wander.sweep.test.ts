import { describe, it } from 'vitest';
import { expectNoOverlapWandering } from './maps/traffic-test-utils';
import { everyCase } from './sweep-test-utils';

// The maps where walkers turn back and cars back out, each in a file of its own to run side by side:
// also `wander-park` and `wander-two-way`.
describe('ambient traffic round a wandering learner', () => {
  it('never drives or walks one actor through another, nor lets one vanish in the open (alley)', () =>
    expectNoOverlapWandering('alley', everyCase ? 50 : 4), 240_000);
});
