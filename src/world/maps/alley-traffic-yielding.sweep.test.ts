import { describe, expect, it } from 'vitest';
import type { VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon, DT } from '../actor-schedules-test-utils';
import type { ActorBox, LearnerState } from '../actors';
import { polygonsOverlap } from '../footprint';
import { alleyLayout } from './alley';
import { away, learnerAtPose, runTraffic } from './traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const { cuv, sedan } = profiles;

/** The place `atM` along the alley's route, and the way it goes there. */
function onRoute(atM: number): { readonly x: number; readonly z: number; readonly yawRad: number } | null {
  let leftM = atM;
  for (let i = 1; i < alleyLayout.route.length; i += 1) {
    const [[x0, z0], [x1, z1]] = [alleyLayout.route[i - 1]!, alleyLayout.route[i]!];
    const [dx, dz] = [x1 - x0, z1 - z0], lengthM = Math.hypot(dx, dz);
    if (leftM < lengthM) return { x: x0 + dx * leftM / lengthM, z: z0 + dz * leftM / lengthM, yawRad: Math.atan2(-dx, -dz) };
    leftM -= lengthM;
  }
  return null;
}

/**
 * Drives the alley's route from startS on at one speed, stopping while anyone is within gapM ahead, and
 * leaves the map at the route's end or once held for a minute. `runTraffic` fails on any overlap, contact
 * or walker gone in the open; here every walker out when the learner leaves must get to a door as well.
 */
function driveYielding(profile: VehicleProfile, speedMps: number, startS: number, gapM: number): void {
  const name = `${profile.id} at ${speedMps} m/s from ${startS} s, stopping ${gapM} m short`;
  let goneM = 0, heldS = 0, leftS: number | null = null;
  const seesAhead = (seen: readonly ActorBox[]) => [0.3, gapM / 2, gapM].some((aheadM) => {
    const at = onRoute(goneM + aheadM);
    if (at === null) return false;
    const { footprint } = learnerAtPose(profile, at.x, at.z, at.yawRad);
    return seen.some((box) => Math.hypot(box.centerM[0] - at.x, box.centerM[2] - at.z) < 6
      && polygonsOverlap(boxPolygon(box), footprint));
  });
  let stillOut: Set<string> | null = null;
  runTraffic('alley', (atS, seen): LearnerState => {
    const at = leftS === null ? onRoute(goneM) : null;
    if (at === null || heldS > 60) {
      leftS ??= atS;
      return away(profile);
    }
    const moving = atS >= startS && !seesAhead(seen);
    heldS = moving || atS < startS ? 0 : heldS + DT;
    if (moving) goneM += speedMps * DT;
    return learnerAtPose(profile, at.x, at.z, at.yawRad, moving ? speedMps : 0);
  }, startS + 300, name, (_atS, poses) => {
    if (leftS === null) return false;
    const out = poses.filter(({ kind, visible }) => kind === 'pedestrian' && visible).map(({ id }) => id);
    stillOut = stillOut === null ? new Set(out) : new Set(out.filter((id) => stillOut!.has(id)));
    return stillOut.size === 0;
  });
  expect(leftS, `${name}: the drive ends`).not.toBeNull();
  expect([...stillOut ?? ['nobody looked']], `${name}: still out`).toEqual([]);
}

describe('a learner who drives up the alley and stops for its walkers', () => {
  it.each([
    [sedan, 1.5, 12, 1], [cuv, 1.5, 12, 1], [sedan, 1.5, 13, 2], [cuv, 1.5, 13, 2], [cuv, 2.2, 11, 3],
    [sedan, 2.2, 11, 3], [cuv, 1.5, 12, 3],
  ] as const)('never makes one stepping aside and one coming back walk into each other (%#)', (profile, speedMps, startS, gapM) => {
    driveYielding(profile, speedMps, startS, gapM);
  }, 60_000);

  it('is not walked into, standing beside the bend to a door', () => {
    for (const startS of [13, 73]) driveYielding(cuv, 1, startS, 2);
  }, 60_000);

  it('leaves everyone their way home, whenever it sets off', () => {
    for (let startS = 0, i = 0; startS <= 90; startS += everyCase ? 3 : 18, i += 1) {
      driveYielding(i % 2 === 0 ? sedan : cuv, [1, 1.5, 2.2, 2.8][i % 4]!, startS, 1 + i % 3);
    }
  }, 60_000);
});
