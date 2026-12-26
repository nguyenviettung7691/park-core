import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { away, boxOf, learnerAtPose, runTraffic } from './traffic-test-utils';
import { casesNow } from '../sweep-test-utils';

const vehicles = Object.values(profiles);
const EAST_ID = 'car-two-way-east', WEST_ID = 'car-two-way-west';
/** Yaw of a car heading -X. */
const WEST = Math.PI / 2;

// `runTraffic` fails on any overlap; these also check that neither car waits for the other for good.
describe('the two-way street\'s cars where they share the road past the parked row', () => {
  it('keeps the car heading +X back when a learner who held it just past its line lets it go in front of the other', () => {
    const LET_GO_X = casesNow([24, 4, -8], (x) => x === 4);
    for (const profile of casesNow(vehicles, ({ id }) => id === 'sedan')) {
      // Tail to nose the learner is this far ahead of the car it holds.
      const aheadM = 5.95 - 2.3 + profile.bodySizeM[2] / 2;
      for (const letGoX of LET_GO_X) {
        const name = `${profile.id}, let go with the other at ${letGoX}`;
        // In the car's way until it waits; then lets it on past its line, and stops it at x = -18.6.
        let stage: 'line' | 'on' | 'held' | 'gone' = 'line', x = 0, letGoAtS = Infinity, heldX = 0;
        const run = runTraffic('two-way', (atS, seen) => {
          const [first, second] = [boxOf(seen, EAST_ID)?.centerM[0] ?? -Infinity, boxOf(seen, WEST_ID)];
          if (stage === 'line' && first === x && first > -20.9) stage = 'on';
          if (stage === 'on' && first > -20.45) stage = 'held';
          // Not the first car to come along: that one may have gone by already.
          if (stage === 'held' && first === x && second !== undefined && second.centerM[2] > -1.8
            && Math.abs(second.centerM[0] - letGoX) < 0.1) [stage, letGoAtS, heldX] = ['gone', atS, first];
          x = first;
          return stage === 'line' ? learnerAtPose(profile, -12, 0.9, -WEST)
            : stage === 'held' ? learnerAtPose(profile, -18.6 + aheadM, 0.9, -WEST) : away(profile);
        }, 180, name);
        expect(Math.abs(heldX + 18.6), `${name}: held at ${heldX}`).toBeLessThan(0.1);
        for (const id of [EAST_ID, WEST_ID]) {
          expect(run.finishedAtS.get(id)!.filter((atS) => atS > letGoAtS).length, `${name}: ${id}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  }, 60_000);

  it('lets the car heading +X by a learner stopped in the other lane past the row, where that lane\'s car waits for it', () => {
    for (const profile of casesNow(vehicles, ({ id }) => id === 'cuv')) {
      for (const x of casesNow([-20.5, -22, -23, -24, -24.5, -26], (atX) => atX === -23)) {
        const name = `${profile.id} at x = ${x}, facing west`;
        const { finishedAtS } = runTraffic('two-way', (atS) => (atS < 150 ? learnerAtPose(profile, x, -1.79, WEST) : away(profile)),
          240, name);
        expect(finishedAtS.get(EAST_ID)!.filter((atS) => atS < 150).length, name).toBeGreaterThanOrEqual(4);
        expect(finishedAtS.get(WEST_ID)!.length, `${name}: the other goes on`).toBeGreaterThanOrEqual(2);
      }
    }
  }, 60_000);
});
