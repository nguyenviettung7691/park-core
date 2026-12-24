import { describe, it } from 'vitest';
import { expectNoOverlapWandering } from './maps/traffic-test-utils';

describe('ambient traffic round a wandering learner', () => {
  it('never drives or walks one actor through another, nor lets one vanish in the open (park)', () =>
    expectNoOverlapWandering('park'), 60_000);
});
