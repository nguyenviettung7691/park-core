import { describe, expect, it } from 'vitest';
import { WINDOW_S } from './observation';
import { STRICTNESS } from './strictness';

const deg = (n: number): number => n * Math.PI / 180;

describe('strictness tiers', () => {
  it('pins the tier table', () => {
    const { easy, medium, hard } = STRICTNESS;
    expect(easy.lookWindowS).toBeNull();
    expect(easy.failOnMissedReverse).toBe(false);
    expect(easy.headingToleranceRad).toBeCloseTo(deg(8), 9);
    expect(easy.actorRules).toBe('coach');
    expect(medium.lookWindowS).toBe(15);
    expect(medium.failOnMissedReverse).toBe(true);
    expect(medium.headingToleranceRad).toBeCloseTo(deg(6), 9);
    expect(medium.actorRules).toBe('realistic');
    expect(hard.lookWindowS).toBe(8);
    expect(hard.failOnMissedReverse).toBe(true);
    expect(hard.headingToleranceRad).toBeCloseTo(deg(5), 9);
    expect(hard.actorRules).toBe('realistic');
    expect(hard.lookWindowS).toBe(WINDOW_S);
  });
});
