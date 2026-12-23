import { describe, expect, it } from 'vitest';
import type { VehicleProfile } from '../contracts';
import { ambientSchedules } from './actor-schedules';
import { activeActorCount, actorBoxes, stepActors, MAX_AMBIENT_ACTIVE } from './actors';
import { sandboxSpawn } from './colliders';
import { polygonsOverlap } from './footprint';
import {
  DT, vehicles, boxPolygon, sandboxWorld, poseLearner,
} from './actor-schedules-test-utils';

describe('actor schedules', () => {
  describe('ambient traffic', () => {
    it('a blocking learner never lifts the visible ambient actors above the cap or into each other', () => {
      expect(MAX_AMBIENT_ACTIVE).toBe(5);
      type Pose = readonly [x: number, z: number, yawRad: number];
      const poses: Readonly<Record<'roadside' | 'garage', readonly Pose[]>> = {
        roadside: [[-2.2, -8, 0], [-2.9, -8, 0], [2.9, 0, 0], [-2.2, 0, 0]],
        // Where cars join the south aisle, across it before the ramp up, in the cross aisle, and at
        // the foot of the ramp down.
        garage: [[11.5, 16, Math.PI], [-18, 17.2, 0], [4, -1, Math.PI / 2], [22.9, 4, Math.PI]],
      };
      for (const profile of vehicles) {
        for (const environmentId of ['roadside', 'garage'] as const) {
          const { positionM: [spawnX, , spawnZ], yawRad: spawnYawRad } = sandboxSpawn(environmentId, profile);
          for (const [x, z, yawRad] of [...poses[environmentId], [spawnX, spawnZ, spawnYawRad] as const]) {
            let state = sandboxWorld(environmentId);
            let peak = 0;
            for (let i = 0; i < 240 / DT; i += 1) {
              state = stepActors(state, poseLearner(profile, x, z, yawRad), DT).state;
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

    it('a learner that parks across the alley\'s cross lane and then drives away never makes actors overlap', () => {
      const away = (profile: VehicleProfile) => poseLearner(profile, 60, 60);
      for (const profile of vehicles) {
        // The car turns back from it at 68 s, and it leaves while the car is on its way back with two
        // walkers out: basement cars wait instead, so this runs where cars do turn back.
        const here = poseLearner(profile, 10, -1);
        for (let leaveS = 70.1; leaveS <= 73.7 + 1e-9; leaveS += 0.15) {
          const outAtLeave = new Map<number, number>();
          let carTurnedBack = false;
          let state = sandboxWorld('alley');
          const label = `${profile.id} leave ${leaveS.toFixed(2)} s`;
          for (let i = 0; i < 190 / DT; i += 1) {
            const timeS = (i + 1) * DT;
            const learner = timeS >= 50 && timeS < leaveS ? here : away(profile);
            const result = stepActors(state, { ...learner }, DT);
            state = result.state;
            if (timeS < leaveS) {
              outAtLeave.clear();
              state.cursors.forEach(({ activeSinceS, finished, cycle }, index) => {
                if (activeSinceS !== null && !finished) outAtLeave.set(index, cycle);
              });
              const carIndex = ambientSchedules.alley.findIndex(({ actor }) => actor.kind === 'car');
              carTurnedBack = outAtLeave.has(carIndex) && state.cursors[carIndex].detour !== null;
            }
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
          expect(carTurnedBack, `${label}: the car is on its way back`).toBe(true);
          expect(outAtLeave.size, label).toBeGreaterThanOrEqual(3);
          for (const [index, cycle] of outAtLeave) {
            const cursor = state.cursors[index];
            expect(cursor.finished || cursor.cycle > cycle,
              `${label}: ${ambientSchedules.alley[index].actor.id} is out`).toBe(true);
          }
        }
      }
    }, 120_000);
  });
});
