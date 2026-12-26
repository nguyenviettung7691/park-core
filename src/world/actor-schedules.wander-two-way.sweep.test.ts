import { describe, it } from 'vitest';
import { expectNoOverlapWandering } from './maps/traffic-test-utils';
import { everyCase } from './sweep-test-utils';

describe('ambient traffic round a wandering learner', () => {
  it('never drives or walks one actor through another, nor lets one vanish in the open (two-way)', () =>
    expectNoOverlapWandering('two-way', everyCase ? 50 : 2), 60_000);
});
