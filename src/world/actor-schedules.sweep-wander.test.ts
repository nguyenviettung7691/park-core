import { describe, it } from 'vitest';
import { profiles } from '../vehicle/profiles';
import { actorBoxes, stepActors } from './actors';
import { polygonsOverlap } from './footprint';
import {
  DT, boxPolygon, poseLearner, sandboxWorld,
} from './actor-schedules-test-utils';

describe('actor schedules', () => {
  describe('ambient traffic', () => {
    it('a learner wandering the garage never makes a detouring actor drive through another', () => {
      // Deterministic LCG; every 3 s the learner either holds still or picks a new random velocity.
      let seed = 1;
      const random = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      // By turns about the south aisle, the end of the cross aisle and where the ways join.
      const areas = [[-2, 16.5], [7, -1], [13, 13]] as const;
      for (let run = 0; run < 150; run += 1) {
        const [areaX, areaZ] = areas[run % areas.length]!;
        let state = sandboxWorld('garage');
        let x = areaX - 10 + random() * 20, z = areaZ - 3 + random() * 6, vx = 0, vz = 0;
        const yawRad = random() < 0.5 ? 0 : Math.PI / 2;
        for (let i = 0; i < 150 / DT; i += 1) {
          if (i % (120 * 3) === 0) {
            const hold = random() < 0.5;
            vx = hold ? 0 : (random() - 0.5) * 3;
            vz = hold ? 0 : (random() - 0.5) * 1.5;
          }
          x = Math.max(areaX - 12, Math.min(areaX + 12, x + vx * DT));
          z = Math.max(areaZ - 5, Math.min(areaZ + 5, z + vz * DT));
          const learner = { ...poseLearner(profiles.sedan, x, z, yawRad),
            signedSpeedMps: Math.hypot(vx, vz), gear: 'D' as const, parkingBrake: false };
          state = stepActors(state, learner, DT).state;
          const boxes = actorBoxes(state);
          for (let a = 0; a < boxes.length; a += 1) {
            for (let b = a + 1; b < boxes.length; b += 1) {
              if (polygonsOverlap(boxPolygon(boxes[a]), boxPolygon(boxes[b]))) {
                throw new Error(`run ${run} ${boxes[a].id}/${boxes[b].id} overlap`
                  + ` at ${((i + 1) * DT).toFixed(2)} s`);
              }
            }
          }
        }
      }
    }, 300_000); // about 46 s on a desktop, 68 to over 120 s on CI
  });
});
