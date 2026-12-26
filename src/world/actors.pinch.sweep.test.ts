import { describe, expect, it } from 'vitest';
import { profiles } from '../vehicle/profiles';
import { ambientSchedules } from './actor-schedules';
import { DT, poseLearner } from './actor-schedules-test-utils';
import {
  actorBoxes, actorPoses, actorTimeS, createActorWorld, stepActors, type ActorPose,
} from './actors';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { casesNow } from './sweep-test-utils';

describe('two cars that share a pinch', () => {
  // The two-way street's: the first pulls out past the parked row, into the way of the second.
  const cars = ambientSchedules['two-way'].filter(({ actor: { kind } }) => kind === 'car');
  const gone = poseLearner(profiles.sedan, 500, 500, 0);
  const inLane = (x: number) => poseLearner(profiles.sedan, x, 0.9, -Math.PI / 2);

  it('one held by the learner just past its line lets the other by before it sets off, and both get through', () => {
    // The first waits short of the learner at its first line, then follows it to `restX` and is held there
    // until the second has come to `releaseX`.
    for (const restX of casesNow([-19.1, -18.9, -18.5, -18.2, -17.9], (x) => x === -18.5)) {
      for (const releaseX of [26, 4, -8]) {
        const label = `held at ${restX}, let go with the other at ${releaseX}`;
        let state = createActorWorld({ kind: 'ambient', entries: cars.map(({ actor: definition }, i) =>
          ({ actor: definition, startS: [0, 26][i]!, periodS: 1000 })) }, 'realistic');
        let stage: 'line' | 'on' | 'held' | 'gone' = 'line', heldX = Infinity;
        for (let i = 0; i < 90 / DT && !state.cursors.every(({ finished }) => finished); i += 1) {
          const [first, second] = actorPoses(state) as [ActorPose, ActorPose];
          if (stage === 'line' && first.positionM[0] > -20.9 && state.cursors[0]!.speedMps === 0) stage = 'on';
          if (stage === 'on' && first.positionM[0] > -20.45) stage = 'held';
          // One held in the pinch itself holds the second, until the learner goes.
          if (stage === 'held' && second.visible && second.positionM[2] > -1.8 && (second.positionM[0] < releaseX
            || (second.positionM[0] < 26 && state.cursors[1]!.speedMps === 0))) {
            [stage, heldX] = ['gone', first.positionM[0]];
          }
          state = stepActors(state, stage === 'line' ? inLane(-12) : stage === 'held' ? inLane(restX + 5.95) : { ...gone }, DT).state;
          const boxes = actorBoxes(state).map((box) =>
            orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
          if (boxes.length === 2 && polygonsOverlap(boxes[0]!, boxes[1]!)) {
            expect.fail(`${label}: the cars overlap at ${actorTimeS(state).toFixed(2)} s`);
          }
        }
        expect(Math.abs(heldX - restX), `${label}: held at ${heldX}`).toBeLessThan(0.05);
        expect(state.cursors.map(({ finished }) => finished), label).toEqual([true, true]);
      }
    }
  }, 60_000);
});
