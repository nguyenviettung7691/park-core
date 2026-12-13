import { describe, expect, it } from 'vitest';
import type { VehicleProfile } from '../contracts';
import { ambientSchedules } from './actor-schedules';
import { activeActorCount, actorBoxes, stepActors, MAX_AMBIENT_ACTIVE } from './actors';
import { prototypeSpawn } from './colliders';
import { polygonsOverlap } from './footprint';
import {
  DT, vehicles, boxPolygon, sandboxWorld, poseLearner,
} from './actor-schedules-test-utils';

describe('actor schedules', () => {
  describe('ambient traffic', () => {
    it('a blocking learner never lifts the visible ambient actors above the cap or into each other', () => {
      expect(MAX_AMBIENT_ACTIVE).toBe(5);
      const poses: readonly (readonly [number, number])[] = [
        [-2.2, -8], [-2.9, -8], [2.9, 0], [-2.2, 0],
      ];
      for (const profile of vehicles) {
        for (const environmentId of ['roadside', 'garage'] as const) {
          const spawn = prototypeSpawn(profile).positionM;
          const candidates = [...poses, [spawn[0], spawn[2]] as const];
          for (const [x, z] of candidates) {
            let state = sandboxWorld(environmentId);
            let peak = 0;
            for (let i = 0; i < 240 / DT; i += 1) {
              state = stepActors(state, poseLearner(profile, x, z), DT).state;
              peak = Math.max(peak, activeActorCount(state));
              if (i % 12 !== 0) continue;
              const boxes = actorBoxes(state);
              for (let a = 0; a < boxes.length; a += 1) {
                for (let b = a + 1; b < boxes.length; b += 1) {
                  expect(polygonsOverlap(boxPolygon(boxes[a]), boxPolygon(boxes[b])),
                    `${profile.id}/${environmentId}@(${x},${z}) ${boxes[a].id}/${boxes[b].id}`
                    + ` at ${(i * DT).toFixed(2)} s`).toBe(false);
                }
              }
            }
            expect(peak, `${profile.id}/${environmentId}@(${x},${z})`)
              .toBeLessThanOrEqual(MAX_AMBIENT_ACTIVE);
          }
        }
      }
    }, 60_000);

    it('a learner that parks across the garage aisle and then drives away never makes actors overlap', () => {
      const away = (profile: VehicleProfile) => poseLearner(profile, 60, 60);
      for (const profile of vehicles) {
        const here = poseLearner(profile, -1, -1);
        for (let leaveS = 100; leaveS <= 106 + 1e-9; leaveS += 0.25) {
          let state = sandboxWorld('garage');
          const label = `${profile.id} leave ${leaveS.toFixed(2)} s`;
          for (let i = 0; i < 124 / DT; i += 1) {
            const timeS = (i + 1) * DT;
            const learner = timeS >= 90 && timeS < leaveS ? here : away(profile);
            const result = stepActors(state, { ...learner }, DT);
            state = result.state;
            expect(result.contactId, `${label} at ${timeS.toFixed(2)} s`).toBeNull();
            const boxes = actorBoxes(state);
            for (let a = 0; a < boxes.length; a += 1) {
              for (let b = a + 1; b < boxes.length; b += 1) {
                if (polygonsOverlap(boxPolygon(boxes[a]), boxPolygon(boxes[b]))) {
                  throw new Error(`${label} ${boxes[a].id}/${boxes[b].id} overlap at ${timeS.toFixed(2)} s`);
                }
              }
            }
          }
          // Every garage actor last appeared at 95 s or 100 s (next at 125 s or later): all are
          // done by 124 s.
          expect(state.cursors.map((cursor) => cursor.finished), label)
            .toEqual(ambientSchedules.garage.map(() => true));
        }
      }
    }, 120_000);
  });
});
