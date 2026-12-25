import type { Vec3Data, VehicleProfile, VehicleTelemetry } from '../../src/contracts';
import { rearAxleCenter } from '../../src/vehicle/geometry';

// Nothing from Playwright here: `fixtures/free-drive-loop.ts` imports this inside the page.

const STEERING_DEAD_ZONE = 0.02;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/**
 * Pure pursuit with the rear axle along `route`: moves `near` on to the route point nearest the axle
 * and steers for the point `lookaheadSamples` further on, or for the last one near the route's end.
 */
export function steerAlong(
  route: readonly Vec3Data[], near: number, { pose, headingRad }: VehicleTelemetry, profile: VehicleProfile,
  lookaheadSamples: number,
): { readonly near: number; readonly axis: number } {
  const rear = rearAxleCenter(pose, profile);
  const distanceM = ([x, , z]: Vec3Data) => Math.hypot(x - rear[0], z - rear[2]);
  while (near < route.length - 1 && distanceM(route[near + 1]) <= distanceM(route[near])) near++;
  const look = route[Math.min(route.length - 1, near + lookaheadSamples)];
  const dx = look[0] - rear[0], dz = look[2] - rear[2];
  const lateral = dx * Math.cos(headingRad) - dz * Math.sin(headingRad);
  const delta = Math.atan(profile.wheelbaseM * 2 * lateral / Math.max(dx * dx + dz * dz, 0.25));
  const wheel = clamp(delta * profile.steeringRatio / profile.steeringWheelLockRad, -1, 1);
  // Calibrated axis: +1 steers right; normalisation removes a 2% dead zone.
  const axis = Math.abs(wheel) < 1e-3 ? 0
    : Math.sign(wheel) * (STEERING_DEAD_ZONE + (1 - STEERING_DEAD_ZONE) * Math.abs(wheel));
  return { near, axis };
}
