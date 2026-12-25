import { describe, expect, it } from 'vitest';
import { profiles } from '../vehicle/profiles';
import { sandboxSpawn } from './colliders';
import {
  ENVIRONMENT_IDS,
  PROMOTED_ENVIRONMENT_IDS,
  environmentDimensions,
  isEnvironmentId,
} from './environments';

describe('environment catalogue', () => {
  it('recognises environment ids only', () => {
    expect(isEnvironmentId('garage')).toBe(true);
    expect(isEnvironmentId('mall')).toBe(false);
    expect(isEnvironmentId(3)).toBe(false);
  });

  it('keeps the shipped environment dimensions', () => {
    expect(environmentDimensions.garage).toEqual([52, 7, 84]);
    expect(environmentDimensions.roadside).toEqual([76, 8, 120]);
    expect(environmentDimensions.alley).toEqual([40, 8, 40]);
    expect(environmentDimensions['two-way']).toEqual([60, 6, 30]);
    expect(environmentDimensions.park).toEqual([60, 8, 40]);
  });

  it('lists promoted and menu-ordered ids', () => {
    expect(PROMOTED_ENVIRONMENT_IDS).toEqual(['roadside', 'garage', 'alley', 'two-way', 'park', 'carpark']);
    expect(ENVIRONMENT_IDS).toEqual(['garage', 'roadside', 'alley', 'two-way', 'park', 'carpark']);
  });

  it('spawns free drive in the basement at its start bay', () => {
    expect(sandboxSpawn('garage', profiles.cuv))
      .toEqual({ positionM: [-17.8, profiles.cuv.centerOfMassHeightM, 7.5], yawRad: -Math.PI / 2 });
  });
});
