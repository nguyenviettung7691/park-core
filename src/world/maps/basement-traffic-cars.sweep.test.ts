import { describe, expect, it } from 'vitest';
import type { ActorDefinition } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon, DT } from '../actor-schedules-test-utils';
import { actorBoxes, createActorWorld, stepActors, type ActorWorldState } from '../actors';
import { polygonsOverlap } from '../footprint';
import { basement } from './basement';
import {
  AWAY, crossCar, driveTimeS, expectAllOut, garageCars, garageEntries, learnerOnFloor, longCar, onceEach,
  shortCar, simulate,
} from './basement-traffic-test-utils';
import { casesNow, everyCase } from '../sweep-test-utils';

const { eastLineX, southLineZ } = basement;

describe('basement cars and each other', () => {
  const OFFSETS_S = casesNow(Array.from({ length: 41 }, (_, i) => i - 20), (offsetS) => offsetS % 10 === 0 && Math.abs(offsetS) < 15);
  const pairs = [[longCar, shortCar], [longCar, crossCar], [crossCar, shortCar]] as const;
  /** The start of the south aisle's stretch that cars from the east aisle join. */
  const lengthTo = (car: ActorDefinition, last: boolean): number => {
    let travelledM = 0, foundM = NaN;
    for (let i = 1; i < car.path.length; i += 1) {
      const [from, to] = [car.path[i - 1]!, car.path[i]!];
      if (from[1] === southLineZ && to[1] === southLineZ && (last || Number.isNaN(foundM))) {
        foundM = travelledM + Math.max(0, from[0] - (eastLineX - 5));
      }
      travelledM += Math.hypot(to[0] - from[0], to[1] - from[1]);
    }
    return foundM;
  };

  it.each(pairs.map(([a, b]) => [`${a.id} and ${b.id}`, a, b] as const))(
    'never leaves two cars waiting for each other: start offsets from -20 to 20 s in 1 s steps (%s)',
    (_name, giver, other) => {
      // Set off this far apart, and so that this far apart they come to where the ways join.
      const togetherS = driveTimeS(giver, lengthTo(giver, true))
        - driveTimeS(other, lengthTo(other, other !== shortCar && giver !== longCar));
      let gaveWay = 0;
      for (const baseS of [0, togetherS]) {
        for (const offsetS of OFFSETS_S) {
          const apartS = baseS + offsetS;
          const label = `${other.id} ${apartS.toFixed(1)} s after ${giver.id}`;
          // Not at 0: only later starts wait for a clear road.
          const from = 1 + Math.max(0, -apartS);
          const run = simulate(onceEach([[giver, from], [other, from + apartS]]), () => AWAY, 400, label,
            { once: true });
          expectAllOut(run, label);
          if (run.longestStopS.get(giver.id)! > 0) gaveWay += 1;
        }
      }
      // The offsets are ones at which it matters.
      expect(gaveWay).toBeGreaterThanOrEqual(everyCase ? 3 : 1);
    }, 60_000);

  it('never leaves cars waiting for each other once a learner held them at the junction', () => {
    const starts = garageEntries.map(({ actor }) => actor);
    let held = 0;
    for (const x of casesNow([8, 10.5, 13, 16], (atX) => atX === 10.5)) {
      for (const z of casesNow([11, 14, 17.5], (atZ) => atZ === 14)) {
        for (const yawRad of [0.5, Math.PI / 2, 3]) {
          const learner = learnerOnFloor(profiles.cuv, x, z, yawRad);
          const label = `learner at (${x}, ${z}) turned ${yawRad.toFixed(1)}`;
          let cameAtS: number | null = null;
          // The three cars come to the junction together; the learner is there from 50 s, or as soon
          // after that as nobody is near, for 45 s.
          const run = simulate(onceEach(starts.map((actor) =>
            [actor, { [longCar.id]: 3, [shortCar.id]: 56, [crossCar.id]: 26 }[actor.id] ?? 60] as const)),
          (atS, seen) => {
            if (cameAtS === null && atS >= 50
              && seen.every(({ centerM }) => Math.hypot(centerM[0] - x, centerM[2] - z) > 7)) cameAtS = atS;
            return cameAtS !== null && atS < cameAtS + 45 ? learner : AWAY;
          }, 400, label, { once: true });
          expect(cameAtS, label).not.toBeNull();
          expectAllOut(run, label);
          if (garageCars.filter(({ id }) => run.longestStopS.get(id)! > 5).length >= 2) held += 1;
        }
      }
    }
    expect(held).toBeGreaterThanOrEqual(everyCase ? 15 : 1);
  }, 60_000);

  it('comes out of every way two cars can stand at the junction once whatever held them is gone', () => {
    // From the ramp down to the south aisle's line, and past where the two ways are one again.
    const toLineM = shortCar.furtherGiveWays![0]!.stretchM[0];
    let tried = 0;
    for (const [joiner, passer] of [
      [longCar, shortCar], [longCar, crossCar], [crossCar, shortCar], [crossCar, longCar],
    ] as const) {
      const stretches = [joiner.giveWayM!, ...joiner.furtherGiveWays!.map(({ stretchM }) => stretchM)];
      const [lineM, endM] = stretches.filter((stretch) => stretch[1] === joiner.giveWayM![1]).at(-1)!;
      const schedule = onceEach([[joiner, 1], [passer, 1]]);
      const fresh = createActorWorld(schedule, 'realistic');
      for (let atM = lineM - 10; atM < endM; atM += everyCase ? 0.7 : 3.5) {
        for (let pastLineM = -6; pastLineM <= 12; pastLineM += everyCase ? 1 : 3) {
          // Neither crosses its line while the other stands in the junction.
          if (atM > lineM - 0.3 && pastLineM > -0.3) continue;
          const [first, second] = fresh.cursors;
          const standing = { activeSinceS: 0, cycle: 0, speedMps: 0 };
          let state: ActorWorldState = { ...fresh, cursors: [{ ...first!, ...standing, distanceM: atM },
            { ...second!, ...standing, distanceM: toLineM + pastLineM }] };
          const overlap = () => {
            const [a, b] = actorBoxes(state);
            return a !== undefined && b !== undefined && polygonsOverlap(boxPolygon(a), boxPolygon(b));
          };
          if (overlap()) continue;
          tried += 1;
          const label = `${joiner.id} ${(atM - lineM).toFixed(1)} m and ${passer.id} ${pastLineM} m past their lines`;
          const through = () => state.cursors[0]!.distanceM > endM + 6
            && state.cursors[1]!.distanceM > toLineM + 20;
          for (let i = 1; i <= 60 / DT && !through(); i += 1) {
            state = stepActors(state, AWAY, DT).state;
            if (i % 6 === 0 && overlap()) expect.fail(`${label}: overlap at ${(i * DT).toFixed(2)} s`);
          }
          if (!through()) expect.fail(`${label}: still waiting after 60 s`);
        }
      }
    }
    expect(tried).toBeGreaterThan(everyCase ? 900 : 50);
  }, 60_000);

  it('does not count a car that queues behind it among those it gives way to', () => {
    // The learner holds the cross car in the east aisle, the long one draws up behind it, and once
    // the learner has gone the short car comes by. The learner comes 3 s after the cross car has passed
    // its line in the cross aisle: any earlier and it would wait there, with nothing proved.
    const learner = learnerOnFloor(profiles.sedan, eastLineX, 9, Math.PI);
    const lineM = crossCar.giveWayM![0];
    const comesS = 1 + driveTimeS(crossCar, lineM) + 3;
    for (const leavesS of casesNow([90, 100, 110, 120], (_, i) => i % 2 === 1)) {
      const label = `learner leaves at ${leavesS} s`;
      let drivenM = 0, atArrivalM: number | null = null;
      let last: readonly number[] = [crossCar.path[0]![0], 0, crossCar.path[0]![1]];
      const run = simulate(onceEach([[crossCar, 1], [longCar, 6], [shortCar, leavesS - 25]]),
        (atS) => (atS > comesS && atS < leavesS ? learner : AWAY), 400, label, {
          once: true,
          visit: (atS, boxes) => {
            const cross = boxes.find(({ id }) => id === crossCar.id);
            if (cross === undefined || atArrivalM !== null) return;
            drivenM += Math.hypot(cross.centerM[0] - last[0]!, cross.centerM[2] - last[2]!);
            last = cross.centerM;
            if (atS > comesS) atArrivalM = drivenM;
          },
        });
      expect(atArrivalM, `${label}: the cross car is past its line when the learner comes`)
        .toBeGreaterThan(lineM);
      expect(run.longestStopS.get(longCar.id), label).toBeGreaterThan(5);
      expect(run.longestStopS.get(crossCar.id), label).toBeGreaterThan(5);
      expectAllOut(run, label);
    }
  }, 60_000);
});
