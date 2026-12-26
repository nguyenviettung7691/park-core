import { describe, expect, it } from 'vitest';
import type { InputFrame } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { profiles } from '../../vehicle/profiles';
import { driveOverRamp, type RampDriveOptions } from '../../vehicle/ramp-test-world';
import { collidersForEnvironment } from '../colliders';
import { casesNow } from '../sweep-test-utils';
import { CARPARK_FLOORS_Y, carparkRamps } from './carpark';

const vehicles = Object.values(profiles);
const { footZ, headZ } = carparkRamps;

describe('carpark ramps on the real layout', () => {
  // Task 1b's join check (src/vehicle/ramp.test.ts) against the map's own colliders: up and down
  // every ramp in a straight line, each join's pitch-rate peak within 1.5x the ground's geometric
  // rate, all four wheels in contact, no contact with anything.
  const idle: InputFrame = { source: 'gamepad', steering: 0, throttle: 0, brake: 0 };
  const lanes = { up: -15.45, down: 20.3 } as const;
  const south = Math.PI;
  /** Down at walking pace, stops half way, holds there on the brake for a second and moves off. */
  const stopAndGo = (): { input: RampDriveOptions['input']; heldM: () => number } => {
    let fromZ: number | null = null, heldFor = 0, heldM = 0;
    return {
      heldM: () => (heldFor >= 120 ? heldM : Infinity),
      input: ({ telemetry: { signedSpeedMps, pose: { positionM: [, , z] } } }) => {
        if (Math.abs(z) > 1.5 && fromZ === null) return { ...idle, throttle: signedSpeedMps < 2 ? 1 : 0 };
        if (heldFor >= 120) return { ...idle, throttle: 1 };
        if (fromZ === null && Math.abs(signedSpeedMps) < 0.02) fromZ = z;
        if (fromZ !== null) {
          heldFor += 1;
          heldM = Math.max(heldM, Math.abs(z - fromZ));
        }
        return { ...idle, brake: 1 };
      },
    };
  };
  const cases = (x: number, base: number): readonly [string, RampDriveOptions, (() => number)?][] => {
    const up = { start: { x, y: base, z: footZ + 3, yawRad: 0 }, until: (s: { z: number }) => s.z < headZ - 4 };
    const down = { start: { x, y: base + 2.8, z: headZ - 3, yawRad: south }, until: (s: { z: number }) => s.z > footZ + 4 };
    const [stopUp, stopDown] = [stopAndGo(), stopAndGo()];
    return [
      ['up at full throttle', { ...up, input: { ...idle, throttle: 1 }, maxDurationS: 30 }],
      ['down at full throttle', { ...down, input: { ...idle, throttle: 1 }, maxDurationS: 30 }],
      ['down at creep with the brake', { ...down, maxDurationS: 60,
        input: (snap) => ({ ...idle, brake: snap.telemetry.signedSpeedMps > 1.2 ? 0.3 : 0 }) }],
      ['up, stopping and moving off half way', { ...up, input: stopUp.input, maxDurationS: 60 }, stopUp.heldM],
      ['down, stopping and moving off half way', { ...down, input: stopDown.input, maxDurationS: 60 }, stopDown.heldM],
    ];
  };

  it.each(casesNow(vehicles.flatMap((profile) => (['up', 'down'] as const).flatMap((strip) => [1, 2].flatMap((ramp) =>
    cases(lanes[strip], CARPARK_FLOORS_Y[ramp - 1]!).map(([label, options, heldM]) =>
      [`${profile.id}, ${strip} ramp ${ramp}, ${label}`, profile, options, heldM] as const)))),
  ([name]) => name.startsWith('sedan, up ramp 1, up') || name.startsWith('cuv, down ramp 2, down')))(
    'climbs, descends, stops, holds and moves off on all four ramps: %s',
    (_name, profile, options, heldM) => {
      const boxes: readonly ColliderBox[] = collidersForEnvironment('carpark');
      const r = driveOverRamp(boxes, profile, options);
      expect(r.reachedUntil).toBe(true);
      expect(r.allWheelsContactEveryStep).toBe(true);
      expect(r.groundContacts).toBe(0);
      expect(r.contactIds).toEqual([]);
      if (heldM) expect(heldM()).toBeLessThan(0.02);
      expect(r.joins.length).toBeGreaterThanOrEqual(2);
      r.joins.forEach((j, i) => {
        expect(j.peakGeometricPitchRateRadps, `join ${i}`).toBeGreaterThan(0);
        if (!heldM) expect(j.peakPitchRateRadps, `join ${i}`).toBeLessThanOrEqual(1.5 * j.peakGeometricPitchRateRadps);
      });
    }, 60_000);
});
