import { describe, expect, it } from 'vitest';
import { activeActorCount, actorBoxes, stepActors, MAX_AMBIENT_ACTIVE } from './actors';
import { polygonsOverlap } from './footprint';
import {
  DT, vehicles, boxPolygon, sandboxWorld, poseLearner,
} from './actor-schedules-test-utils';

describe('actor schedules', () => {
  describe('ambient traffic', () => {
    it('a stationary learner anywhere on a pose grid causes no contact, overlap or fourth actor', () => {
      for (const profile of vehicles) {
        for (const environmentId of ['roadside', 'garage'] as const) {
          for (const x of [-6, -2.2, 0, 2.2, 6]) {
            for (const z of [-8, -1, 0, 8]) {
              let state = sandboxWorld(environmentId);
              for (let i = 0; i < 120 / DT; i += 1) {
                const result = stepActors(state, poseLearner(profile, x, z), DT);
                state = result.state;
                const label = `${profile.id}/${environmentId}@(${x},${z}) at ${(i * DT).toFixed(2)} s`;
                expect(result.contactId, label).toBeNull();
                expect(activeActorCount(state), label).toBeLessThanOrEqual(MAX_AMBIENT_ACTIVE);
                if (i % 12 !== 0) continue;
                const boxes = actorBoxes(state);
                for (let a = 0; a < boxes.length; a += 1) {
                  for (let b = a + 1; b < boxes.length; b += 1) {
                    expect(polygonsOverlap(boxPolygon(boxes[a]), boxPolygon(boxes[b])),
                      `${label} ${boxes[a].id}/${boxes[b].id}`).toBe(false);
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
