import { describe, expect, it } from 'vitest';
import { CARPARK_FLOORS_Y } from '../maps/carpark';
import { environmentDimensions } from '../environments';
import { isCovered } from './covered';

describe('isCovered', () => {
  it('covers the whole garage and nothing outside its bounds', () => {
    expect(isCovered('garage', [0, 1.2, 0])).toBe(true);
    const [w, , d] = environmentDimensions.garage;
    expect(isCovered('garage', [w / 2 + 1, 1.2, 0])).toBe(false);
    expect(isCovered('garage', [0, 1.2, d / 2 + 1])).toBe(false);
  });

  it('leaves open maps uncovered', () => {
    expect(isCovered('roadside', [0, 1.2, 0])).toBe(false);
    expect(isCovered('park', [0, 1.2, 0])).toBe(false);
  });

  it('covers car park L0 and L1 inside the deck footprint but not the open roof', () => {
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[0] + 1.2, 0])).toBe(true);
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[1] + 1.2, 0])).toBe(true);
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[2] + 1.2, 0])).toBe(false);
  });

  it('treats car park points outside the deck footprint as outdoor', () => {
    const [w, , d] = environmentDimensions.carpark;
    expect(isCovered('carpark', [w / 2 + 1, 1.2, 0])).toBe(false);
    expect(isCovered('carpark', [0, 1.2, d / 2 + 1])).toBe(false);
  });
});
