import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon, DT } from '../actor-schedules-test-utils';
import { actorBoxes, stepActors } from '../actors';
import { polygonsOverlap } from '../footprint';
import {
  A_X, B_X, carsAt, EAST, L1, l1Car, learnerOn, NORTH_Z, onLine, pathMAt, SOUTH_Z, tour, WEST,
} from './carpark-traffic-test-utils';
import { casesNow, everyCase } from '../sweep-test-utils';

const { sedan } = profiles;

describe('the car park L1 car and a learner with the tour queued behind', () => {
  const queues = [
    ...[-13, -12, -11].map((x) => ['west', x, NORTH_Z, EAST] as const),
    ...[17, 16, 14.5].map((x) => ['east', x, SOUTH_Z, WEST] as const),
  ];
  it.each(casesNow(queues, (_, i) => i % 3 === 1))('the L1 car keeps lapping past a learner who stands short of the junction off the %s ramp, x = %d, the tour behind',
    (_side, x, z, yawRad) => {
      for (const profile of casesNow(Object.values(profiles), ({ id }) => id === 'cuv')) {
        const learner = learnerOn(profile, x, L1, z, yawRad);
        const placeM = pathMAt(tour, x, z, L1);
        let state = carsAt(placeM - 20, pathMAt(l1Car, x < 0 ? B_X : A_X, 5, L1)), laps = 0;
        for (let i = 0; i < 200 / DT; i += 1) {
          const before = state.cursors[1]!.distanceM;
          const result = stepActors(state, learner, DT);
          state = result.state;
          if (result.contactId !== null) expect.fail(`${profile.id}: contact`);
          if (state.cursors[1]!.distanceM < before) laps += 1;
        }
        expect(state.cursors[0]!.speedMps, `${profile.id}: the tour queues`).toBe(0);
        expect(placeM - state.cursors[0]!.distanceM).toBeLessThan(7);
        expect(laps, profile.id).toBeGreaterThanOrEqual(4);
      }
    });

  // Standing for the L1 car, then on at any moment of its lap; or creeping all the way.
  it.each([['up, into aisle A', 0], ['down, into aisle B', 1]] as const)(
    'lets a learner with the tour behind go on at any moment, or creep in: %s', (_label, k) => {
      const at = onLine(tour);
      const [enterM, clearM] = tour.furtherGiveWays![k]!.stretchM;
      for (const [creepMps, goMps] of casesNow([[0, 2.5], [0, 1], [0.3, 0.3], [0.6, 0.6], [1, 1]] as const,
        (_, i) => i === 0 || i === 3)) {
        for (let goS = 30; goS < 70; goS += everyCase ? 6 : 24) {
          // Standing, it is 1 m short of the tour's line; creeping, it gets there after 30 s or more.
          let atM = enterM - 1 - creepMps * goS, heldS = 0;
          let state = carsAt(atM - 14, pathMAt(l1Car, k === 0 ? B_X : A_X, 5, L1));
          for (let i = 1; i <= 220 / DT && atM < clearM + 6; i += 1) {
            const car = actorBoxes(state).find(({ id }) => id === l1Car.id)!;
            const inTheWay = [1, 2].some((m) => {
              const { x, y, z, yawRad } = at(atM + m);
              return polygonsOverlap(learnerOn(sedan, x, y, z, yawRad).footprint, boxPolygon(car));
            });
            const mps = i * DT < goS ? creepMps : goMps;
            const nowMps = inTheWay ? 0 : mps;
            atM += nowMps * DT;
            const { x, y, z, yawRad } = at(atM);
            const result = stepActors(state, learnerOn(sedan, x, y, z, yawRad, nowMps), DT);
            state = result.state;
            const label = `${creepMps}, then ${goMps} m/s from ${goS} s, ${(i * DT).toFixed(1)} s`;
            if (result.contactId !== null) expect.fail(`${label}: contact with ${result.contactId}`);
            heldS = inTheWay && state.cursors[1]!.speedMps === 0 ? heldS + DT : 0;
            if (heldS > 5) expect.fail(`${label}: each waits for the other`);
          }
          expect(atM).toBeGreaterThanOrEqual(clearM + 6);
        }
      }
    }, 60_000);
});
