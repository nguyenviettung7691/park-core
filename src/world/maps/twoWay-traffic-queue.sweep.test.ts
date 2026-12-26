import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon, DT } from '../actor-schedules-test-utils';
import { polygonsOverlap } from '../footprint';
import { away, boxOf, learnerAtPose, runTraffic } from './traffic-test-utils';
import { casesNow, everyCase } from '../sweep-test-utils';

const vehicles = Object.values(profiles);
const EAST_ID = 'car-two-way-east', WEST_ID = 'car-two-way-west';
/** The -X car's lane, and the yaw of a learner in it. */
const LANE_Z = -1.79, WEST = Math.PI / 2;
/** Standing east of here the learner is clear of the +X car's way past the parked row. */
const CLEAR_X = casesNow([24.5, 25, 26, 27, 28], (x) => x === 24.5);

// `runTraffic` fails on any overlap and on contact with the learner.
describe('the two-way street with a learner in the -X lane who lets the +X car by, the -X car queued behind', () => {
  it('brings the +X car past in every period for as long as the learner stands there', () => {
    for (const profile of casesNow(vehicles, ({ id }) => id === 'cuv')) {
      for (const x of CLEAR_X) {
        const name = `${profile.id} at x = ${x}`;
        const { finishedAtS, longestStop } = runTraffic('two-way', () => learnerAtPose(profile, x, LANE_Z, WEST), 240, name);
        expect(longestStop.get(WEST_ID)!.forS, `${name}: the other queues`).toBeGreaterThan(200);
        // Due at 2 s and every 30 s after, it takes less than a period.
        expect(finishedAtS.get(EAST_ID)!.length, name).toBeGreaterThanOrEqual(7);
      }
    }
  }, 60_000);

  it('goes on flowing when that learner drives on at any moment, stopping for what is ahead, or is gone', () => {
    const vehicle = profiles.sedan;
    for (const mps of [2.5, null]) {
      for (const stopX of casesNow([24.5, 28], (x) => x === 24.5)) {
        for (let goS = 60; goS < 90; goS += everyCase ? 5 : 30) {
          const name = `stopped at x = ${stopX} until ${goS} s, then ${mps === null ? 'gone' : `${mps} m/s`}`;
          let x: number = stopX;
          const run = runTraffic('two-way', (atS, seen) => {
            const here = learnerAtPose(vehicle, x, LANE_Z, WEST);
            if (atS < goS) return here;
            if (mps === null || x < -28) return away(vehicle);
            // It does not set off into the row while the +X car is there.
            const oncoming = boxOf(seen, EAST_ID);
            if (x > 23.5 && oncoming !== undefined && oncoming.centerM[0] > -20 && oncoming.centerM[0] < 24) return here;
            const ahead = here.footprint.map(([fx, y, fz]) => [fx - 3, y, fz] as const);
            if (seen.some((box) => polygonsOverlap(boxPolygon(box), ahead))) return here;
            x -= mps * DT;
            return learnerAtPose(vehicle, x, LANE_Z, WEST, mps);
          }, 210, name);
          if (mps !== null) expect(x, `${name}: gets through`).toBeLessThan(-28);
          for (const id of [EAST_ID, WEST_ID]) {
            expect(run.finishedAtS.get(id)!.filter((atS) => atS > goS + 50).length, `${name}: ${id}`).toBeGreaterThanOrEqual(2);
          }
        }
      }
    }
  }, 60_000);
});
