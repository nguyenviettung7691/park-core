import { describe, it } from 'vitest';
import { expectNoOverlapWandering } from './maps/traffic-test-utils';

describe('ambient traffic round a wandering learner', () => {
  it('never drives or walks one actor through another (two-way)', () => expectNoOverlapWandering('two-way'), 60_000);
});
