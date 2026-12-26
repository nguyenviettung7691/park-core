import { describe, expect, it } from 'vitest';
import { activeActorCount, actorBoxes, stepActors, MAX_AMBIENT_ACTIVE } from './actors';
import { polygonsOverlap } from './footprint';
import {
  DT, vehicles, boxPolygon, sandboxWorld, poseLearner,
} from './actor-schedules-test-utils';
import { casesNow } from './sweep-test-utils';

describe('actor schedules', () => {
  describe('ambient traffic', () => {
    it('a stationary learner anywhere on a pose grid causes no contact, overlap or fourth actor', () => {
      const grids = {
        roadside: { xs: [-6, -2.2, 0, 2.2, 6], zs: [-8, -1, 0, 8], seconds: 120 },
        // In and beside every aisle; long enough for each car to come by (the last sets off at 95 s).
        garage: { xs: [-18.5, -12.6, -3, 5, 12.6], zs: [-17.6, -1, 8, 17.2], seconds: 200 },
      };
      for (const profile of vehicles) {
        for (const environmentId of ['roadside', 'garage'] as const) {
          const { xs, zs, seconds } = grids[environmentId];
          const places = xs.flatMap((x) => zs.map((z) => [x, z] as const));
          for (const [x, z] of casesNow(places, (_, i) => i % 10 === 5)) {
            let state = sandboxWorld(environmentId);
            for (let i = 0; i < seconds / DT; i += 1) {
              const result = stepActors(state, poseLearner(profile, x, z), DT);
              state = result.state;
              // Only a failure is put into words: an `expect` on each of these steps takes longer than the step.
              const label = () => `${profile.id}/${environmentId}@(${x},${z}) at ${(i * DT).toFixed(2)} s`;
              if (result.contactId !== null) expect.fail(`${label()}: ${result.contactId} touches the learner`);
              const out = activeActorCount(state);
              if (out > MAX_AMBIENT_ACTIVE) expect.fail(`${label()}: ${out} actors out`);
              if (i % 12 !== 0) continue;
              const boxes = actorBoxes(state);
              for (let a = 0; a < boxes.length; a += 1) {
                for (let b = a + 1; b < boxes.length; b += 1) {
                  if (polygonsOverlap(boxPolygon(boxes[a]), boxPolygon(boxes[b]))) {
                    expect.fail(`${label()}: ${boxes[a].id} and ${boxes[b].id} overlap`);
                  }
                }
              }
            }
          }
        }
      }
    }, 300_000);
  });
});
