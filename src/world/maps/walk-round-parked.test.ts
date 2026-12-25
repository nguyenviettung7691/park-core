import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { away, boxOf, learnerAtPose, runTraffic } from './traffic-test-utils';

const { cuv, sedan } = profiles;

// Walkers held for 10 s right beside a standing learner, who then set off round them. `runTraffic` fails on
// any contact, overlap or walker gone in the open, and on one that turns to and fro for two minutes.
describe('a walker going round a learner who stands right beside it', () => {
  it('on the two-way street gets past a cuv aslant that has come up to it', () => {
    // As it goes round the learner, 1 m out, the learner comes 0.9 m on, and stands right beside it.
    const id = 'ped-two-way-midblock', yawRad = -1.2120256565243244;
    let closeS: number | null = null;
    const run = runTraffic('two-way', (atS, seen) => {
      if (atS < 82 || atS > 160) return away(cuv);
      const at = boxOf(seen, id)?.centerM;
      if (closeS === null && at?.[0] === -13 && at[2] > -1.3) closeS = atS;
      const shortM = closeS === null ? 0.908 : 0;
      return learnerAtPose(cuv, -15.117364801913093 + Math.sin(yawRad) * shortM, 0.044011800717409955 + Math.cos(yawRad) * shortM, yawRad);
    }, 170, 'cuv coming up at the crossing');
    // It gets past before the learner leaves, and none is sent back.
    expect(closeS).not.toBeNull();
    expect(run.finishedAtS.get(id)!.some((atS) => atS > closeS! + 10 && atS < 125)).toBe(true);
    expect(run.wentBackAtS.get(id)).toEqual([]);
  });

  it('in the park keeps clear of a sedan parked on its way', () => {
    const run = runTraffic('park', (atS) => (atS < 48 || atS > 170 ? away(sedan)
      : learnerAtPose(sedan, 7, -7, 3.1065966856251515)), 260, 'sedan parked at (7, -7)');
    expect(run.finishedAtS.get('ped-park-northbound')!.some((atS) => atS > 48 && atS < 170)).toBe(true);
  });
});
