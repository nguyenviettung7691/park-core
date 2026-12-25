import { describe, expect, it } from 'vitest';
import type { ActorDefinition } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon, DT } from '../actor-schedules-test-utils';
import { actorBoxes, stepActors } from '../actors';
import { polygonsOverlap } from '../footprint';
import {
  A_X, B_X, carsAt, L1, L2, l1Car, learnerOn, pathMAt, tour,
} from './carpark-traffic-test-utils';

const { sedan } = profiles;
type Line = Pick<ActorDefinition, 'path' | 'pathY'>;

/** Middle, floor height and heading along a car's line, for a learner who drives it; a circuit runs on. */
const onLine = ({ path, pathY }: Line) => {
  const cumulativeM = [0];
  for (let i = 1; i < path.length; i += 1) {
    cumulativeM.push(cumulativeM[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
  }
  return (atM: number) => {
    const wrappedM = atM % cumulativeM.at(-1)!;
    const i = Math.max(1, cumulativeM.findIndex((m) => m > wrappedM));
    const [[x0, z0], [x1, z1]] = [path[i - 1]!, path[i]!];
    const t = (wrappedM - cumulativeM[i - 1]!) / (cumulativeM[i]! - cumulativeM[i - 1]!);
    return { x: x0 + (x1 - x0) * t, y: pathY![i - 1]! + (pathY![i]! - pathY![i - 1]!) * t, z: z0 + (z1 - z0) * t,
      yawRad: Math.atan2(x0 - x1, z0 - z1) };
  };
};

describe('car park cars and a learner where their ways join', () => {
  const [l1A, l1B] = [l1Car.giveWayM!, l1Car.furtherGiveWays![0]!.stretchM];
  const [tourA, tourB] = [tour.furtherGiveWays![0]!.stretchM, tour.furtherGiveWays![1]!.stretchM];
  // Up on the roof as on L1: the ramp comes in at the head of aisle A.
  const upM = pathMAt(tour, A_X, 0, L2) - pathMAt(tour, A_X, 0, L1);
  const roofA = [tourA[0] + upM, tourA[1] + upM] as const;
  const roundRoof: Line = { path: l1Car.path, pathY: l1Car.path.map(() => L2) };

  // Whose line the learner drives, where it comes in and is clear, which car comes, and that car's line.
  it.each([
    ['the L1 car and one coming up, into aisle A', tour, tourA, 1, l1A[0]],
    ['the L1 car and one coming down, into aisle B', tour, tourB, 1, l1B[0]],
    ['the tour and one circling L1, into aisle A', l1Car, l1A, 0, tourA[0]],
    ['the tour and one circling L1, into aisle B', l1Car, l1B, 0, tourB[0]],
    ['the tour and one circling the roof, into aisle A', roundRoof, l1A, 0, roofA[0]],
  ] as const)('%s: the car waits short of the junction, so that neither is held for good',
    (_label, line, [enterM, clearM], index, lineM) => {
      const at = onLine(line);
      let waited = 0;
      for (const speedMps of [1.5, 3.3]) {
        for (let aheadM = -12; aheadM <= 12; aheadM += 1) {
          let atM = enterM - 12 + aheadM, heldS = 0, stoppedS = 0;
          // The other car is across L1, out of their way.
          let state = index === 1 ? carsAt(null, lineM - 12)
            : carsAt(lineM - 12, pathMAt(l1Car, lineM === tourB[0] ? A_X : B_X, 5, L1));
          if (index === 0) state = { ...state, cursors: [state.cursors[0]!, { ...state.cursors[1]!, activeSinceS: null }] };
          for (let i = 1; i <= 60 / DT && atM < clearM + 6; i += 1) {
            // A driver who stops 2 m short of a car in the way.
            const car = actorBoxes(state).find(({ id }) => id === [tour, l1Car][index]!.id);
            const inTheWay = car !== undefined && [1, 2].some((m) => {
              const { x, y, z, yawRad } = at(atM + m);
              return Math.abs(car.centerM[1] - y) < 1.4
                && polygonsOverlap(learnerOn(sedan, x, y, z, yawRad).footprint, boxPolygon(car));
            });
            const mps = inTheWay ? 0 : speedMps;
            atM += mps * DT;
            const { x, y, z, yawRad } = at(atM);
            const result = stepActors(state, learnerOn(sedan, x, y, z, yawRad, mps), DT);
            state = result.state;
            const label = `${speedMps} m/s, ${aheadM} m ahead, ${(i * DT).toFixed(1)} s`;
            if (result.contactId !== null) expect.fail(`${label}: contact`);
            const carStands = state.cursors[index]!.speedMps === 0;
            heldS = inTheWay && carStands ? heldS + DT : 0;
            if (carStands) stoppedS += DT;
            if (heldS > 5) expect.fail(`${label}: each waits for the other`);
          }
          expect(atM).toBeGreaterThanOrEqual(clearM + 6);
          if (stoppedS > 0) waited += 1;
        }
      }
      expect(waited).toBeGreaterThan(5);
    }, 60_000);
});
