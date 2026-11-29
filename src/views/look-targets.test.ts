import { describe, expect, it } from 'vitest';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import { angleBetween, lookPoseToward, mirrorCentres, mirrorLookPoses, viewDirection } from './look-targets';

const DEG = Math.PI / 180;

describe('look targets', () => {
  it('viewDirection and lookPoseToward invert', () => {
    for (const yawDeg of [-150, -33, 0, 37, 100]) {
      for (const pitchDeg of [-30, 0, 12]) {
        const p = { yawRad: yawDeg * DEG, pitchRad: pitchDeg * DEG };
        const q = lookPoseToward([0, 0, 0], viewDirection(p));
        expect(q.yawRad).toBeCloseTo(p.yawRad, 9);
        expect(q.pitchRad).toBeCloseTo(p.pitchRad, 9);
      }
    }
  });

  it('angleBetween measures the angle', () => {
    expect(angleBetween([1, 0, 0], [0, 2, 0])).toBeCloseTo(Math.PI / 2, 9);
    expect(angleBetween([0, 0, 1], [0, 0, 3])).toBeCloseTo(0, 9);
    expect(angleBetween([1, 0, 0], [-4, 0, 0])).toBeCloseTo(Math.PI, 9);
  });

  it('mirror poses match measured geometry', () => {
    for (const profile of Object.values(profiles)) {
      const contract = deriveVehicleAssetContract(profile);
      const poses = mirrorLookPoses(profile.driverEyeLocalM, mirrorCentres(contract.mirrors));
      expect(Math.abs(poses.rear.yawRad / DEG - -32.7)).toBeLessThan(1.5);
      expect(Math.abs(poses.rear.pitchRad / DEG - 11.9)).toBeLessThan(1.5);
      expect(Math.abs(poses.left.yawRad / DEG - 37.5)).toBeLessThan(1.5);
      expect(Math.abs(poses.left.pitchRad / DEG - -8)).toBeLessThan(1.5);
      expect(Math.abs(poses.right.yawRad / DEG - -59.3)).toBeLessThan(1.5);
      expect(Math.abs(poses.right.pitchRad / DEG - -5)).toBeLessThan(1.5);
    }
  });
});
