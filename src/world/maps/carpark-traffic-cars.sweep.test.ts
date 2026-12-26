import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon, DT } from '../actor-schedules-test-utils';
import { actorBoxes, stepActors, type ActorWorldState } from '../actors';
import { polygonsOverlap } from '../footprint';
import { A_X, B_X, carsAt, L0, L1, l1Car, L1_ID, pathMAt, SOUTH_Z, tour, tourTimeS } from './carpark-traffic-test-utils';
import { away } from './traffic-test-utils';
import { everyCase } from '../sweep-test-utils';

const AWAY = away(profiles.sedan);
const lapM = l1Car.path.slice(1).reduce((sum, [x, z], i) =>
  sum + Math.hypot(x - l1Car.path[i]![0], z - l1Car.path[i]![1]), 0);
const overlap = (state: ActorWorldState) => {
  const [a, b] = actorBoxes(state);
  return a !== undefined && b !== undefined && Math.abs(a.centerM[1] - b.centerM[1]) < 1.4
    && polygonsOverlap(boxPolygon(a), boxPolygon(b));
};

describe('the car park\'s two cars', () => {
  it('never wait for each other: tour offsets over one whole lap of the L1 car in 1 s steps', () => {
    const lapS = lapM / l1Car.cruiseMps, aloneS = tourTimeS();
    let gaveWay = 0;
    // From the foot of the first ramp, so that every offset is one they meet at.
    const fromM = pathMAt(tour, A_X, 0, L0);
    for (let offsetS = 0; offsetS < lapS; offsetS += everyCase ? 1 : 8) {
      let state = carsAt(fromM, offsetS * l1Car.cruiseMps);
      const label = `the tour ${offsetS} s after the L1 car`;
      let stoppedS = 0, laps = 0;
      for (let i = 1; i <= aloneS / DT && !state.cursors[0]!.finished; i += 1) {
        const before = state.cursors[1]!.distanceM;
        state = stepActors(state, AWAY, DT).state;
        const { distanceM, speedMps } = state.cursors[1]!;
        if (distanceM < before) laps += 1;
        if (speedMps === 0) stoppedS += DT;
        if (i % 6 === 0 && overlap(state)) expect.fail(`${label}: overlap at ${(i * DT).toFixed(2)} s`);
      }
      expect(state.cursors[0]!.finished, label).toBe(true);
      expect(laps, label).toBeGreaterThanOrEqual(2);
      if (stoppedS > 0) gaveWay += 1;
    }
    // Some of the offsets are ones at which it matters.
    expect(gaveWay).toBeGreaterThanOrEqual(everyCase ? 5 : 1);
  }, 60_000);

  it('come out of every way they can stand where their ways join, once whatever held them is gone', () => {
    const { giveWayM, furtherGiveWays } = l1Car;
    const joins = [
      [giveWayM!, tour.furtherGiveWays![0]!.stretchM], [furtherGiveWays![0]!.stretchM, tour.furtherGiveWays![1]!.stretchM],
    ] as const;
    let tried = 0;
    for (const [l1M, tourM] of joins) {
      for (let a = -5; a <= l1M[1] - l1M[0]; a += everyCase ? 1 : 4) {
        for (let b = -5; b <= tourM[1] - tourM[0]; b += everyCase ? 1 : 4) {
          // Neither crosses its line while the other is in the junction.
          if (a > -0.3 && b > -0.3) continue;
          const start = carsAt(tourM[0] + b, l1M[0] + a);
          let state: ActorWorldState = { ...start, cursors: start.cursors.map((cursor) => ({ ...cursor, speedMps: 0 })) };
          if (overlap(state)) continue;
          tried += 1;
          const label = `the L1 car ${a} m and the tour ${b} m past their lines`;
          const through = () => state.cursors[0]!.distanceM > tourM[1] + 4 && drivenM > l1M[1] - l1M[0] - a + 4;
          let drivenM = 0;
          for (let i = 1; i <= 60 / DT && !through(); i += 1) {
            state = stepActors(state, AWAY, DT).state;
            drivenM += state.cursors[1]!.speedMps * DT;
            if (i % 6 === 0 && overlap(state)) expect.fail(`${label}: overlap at ${(i * DT).toFixed(2)} s`);
          }
          if (!through()) expect.fail(`${label}: still waiting after 60 s`);
        }
      }
    }
    expect(tried).toBeGreaterThan(everyCase ? 80 : 5);
  }, 60_000);

  it('give way in full, the L1 car, where the ramps come in, and the tour only to one that is there', () => {
    expect(l1Car.id).toBe(L1_ID);
    expect(l1Car.giveWayCurrentOnly ?? false).toBe(false);
    expect(l1Car.furtherGiveWays!.map(({ currentOnly }) => currentOnly)).toEqual([false]);
    // It waits for the learner alone there, and where it comes out on the roof.
    const [atA, atB, ...forLearner] = tour.furtherGiveWays!;
    expect([atA!.currentOnly, atB!.currentOnly]).toEqual([true, true]);
    expect(forLearner.map(({ learnerOnly }) => learnerOnly)).toEqual([true, true, true]);
    expect(forLearner.slice(0, 2).map(({ stretchM }) => stretchM)).toEqual([atA!.stretchM, atB!.stretchM]);
    expect([tour.giveWayToLearner, tour.giveWayCurrentOnly ?? false]).toEqual([true, false]);
    expect(l1Car.giveWayToLearner).toBe(true);
    // The head of aisle A, then the foot of aisle B, for both.
    const [headA, footB] = [pathMAt(l1Car, A_X, -15, L1), pathMAt(l1Car, B_X, 15, L1)];
    const [tourA, tourB] = [pathMAt(tour, A_X, -15, L1), pathMAt(tour, B_X, 15, L1)];
    const [l1A, l1B] = [l1Car.giveWayM!, l1Car.furtherGiveWays![0]!.stretchM];
    for (const [[fromM, toM], atM] of [[l1A, headA], [l1B, footB], [tour.furtherGiveWays![0]!.stretchM, tourA],
      [tour.furtherGiveWays![1]!.stretchM, tourB], [tour.giveWayM!, pathMAt(tour, B_X, SOUTH_Z, L0)]] as const) {
      expect(fromM).toBeLessThan(atM);
      expect(toM).toBeGreaterThan(atM);
    }
  });
});
