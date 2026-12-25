import { describe, expect, it } from 'vitest';
import type { ActorDefinition, GroundPoint, Vec3Data } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { GARAGE_CAR_MPS } from '../actor-schedules';
import {
  boxCorners, boxPolygon, DT, lessonWorld, poseLearner,
} from '../actor-schedules-test-utils';
import { actorBoxes, actorPoses, createActorWorld, MAX_AMBIENT_ACTIVE, stepActors, type ActorBox } from '../actors';
import { collidersForEnvironment, collidersForScenario } from '../colliders';
import { floorHeightAt } from '../floor-profile';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { bottomSurfaceY, rayOrientedBoxDistance } from '../oriented-box';
import { scenarios } from '../../lessons/scenarios';
import { basement, basementCrossings, basementDoors, basementFloor, basementLayout } from './basement';
import {
  AWAY, crossCar, garageCars, garageEntries, garageTraffic, learnerAtSpawn, learnerOnFloor, longCar,
  onceEach, shortCar, simulate,
} from './basement-traffic-test-utils';
import { blockingColliders, colliderPolygon, verticalExtent } from './layout-test-utils';

const byVehicle = Object.values(profiles).map((profile) => [profile.id, profile] as const);
const walkers = garageEntries.filter(({ actor }) => actor.kind === 'pedestrian').map(({ actor }) => actor);
const { upLineX, downLineX, westLineX, eastLineX, northLineZ, crossLineZ, southLineZ, streetLineZ } = basement;
const floorAt = (x: number, z: number) => floorHeightAt(basementFloor, x, z);

/** The actor's box at every step of one undisturbed run. */
function boxesAlong(actor: ActorDefinition): readonly ActorBox[] {
  const boxes: ActorBox[] = [];
  simulate(onceEach([[actor, 0]]), () => AWAY, 150, actor.id,
    { once: true, visit: (_atS, out) => boxes.push(...out) });
  expect(boxes.length, actor.id).toBeGreaterThan(100);
  return boxes;
}
const where = ({ id, centerM: [x, , z] }: ActorBox) => `${id} at (${x.toFixed(2)}, ${z.toFixed(2)})`;

describe('basement routes', () => {
  it('sends three cars round from the street and back to it, and three walkers from door to door', () => {
    expect(garageEntries.map(({ actor }) => actor.id)).toEqual([
      'car-garage-long', 'car-garage-short', 'car-garage-cross',
      'ped-garage-bikes', 'ped-garage-north', 'ped-garage-stairs',
    ]);
    for (const car of garageCars) {
      expect(car.path[0], car.id).toEqual([5.5, streetLineZ]);
      expect(car.path.at(-1), car.id).toEqual([-5.5, streetLineZ]);
      expect([car.cruiseMps, car.detour, car.floor], car.id)
        .toEqual([GARAGE_CAR_MPS, { kind: 'wait' }, basementFloor]);
      const { periodS, startClearOf } = garageEntries.find(({ actor }) => actor === car)!;
      expect(periodS, car.id).toBeGreaterThanOrEqual(90);
      expect(startClearOf, car.id).toBeDefined();
    }
    // The middles of the aisles each car drives, in turn.
    const legs = ({ path }: ActorDefinition) => path.slice(1).flatMap(([x, z], i): GroundPoint[] => {
      const [fromX, fromZ] = path[i]!;
      return Math.hypot(x - fromX, z - fromZ) < 3 ? [] : [[x - fromX, z - fromZ].map((d) =>
        (Math.abs(d) < 1e-9 ? 0 : Math.sign(d))) as unknown as GroundPoint];
    });
    const [east, south, west, north] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    expect(legs(shortCar)).toEqual([east, south, west, north, east]);
    for (const car of [longCar, crossCar]) {
      // The cross aisle's leg has a point at the give-way line.
      expect(legs(car).filter((leg, i, all) => i === 0 || `${leg}` !== `${all[i - 1]}`), car.id)
        .toEqual([east, south, west, north, east, south, west, north, east]);
    }
    const on = (car: ActorDefinition, x: number, z: number) => car.path.some((to, i) => {
      if (i === 0) return false;
      const from = car.path[i - 1]!;
      return Math.abs(Math.hypot(from[0] - x, from[1] - z) + Math.hypot(to[0] - x, to[1] - z)
        - Math.hypot(to[0] - from[0], to[1] - from[1])) < 1e-6;
    });
    for (const car of garageCars) {
      for (const [x, z] of [[downLineX, -12], [0, southLineZ], [upLineX, -12]] as const) {
        expect(on(car, x, z), `${car.id} (${x}, ${z})`).toBe(true);
      }
    }
    expect([on(longCar, 0, northLineZ), on(longCar, 0, crossLineZ)]).toEqual([true, false]);
    expect([on(crossCar, 0, northLineZ), on(crossCar, 0, crossLineZ)]).toEqual([false, true]);
    for (const car of [longCar, crossCar]) {
      expect(on(car, westLineX, 8) && on(car, eastLineX, 8), car.id).toBe(true);
    }
  });

  it('starts and ends every walker just outside a door, facing it square', () => {
    const ends = walkers.map(({ path }) => [path[0]!, path[1]!, path.at(-1)!, path.at(-2)!] as const);
    const doorAt = ([x, z]: GroundPoint) => basementDoors.find((door) =>
      Math.abs(door.x - x) <= 0.65 && Math.abs((z - door.z) * door.facing - 0.4) < 1e-9)?.id;
    expect(ends.map(([start, , end]) => [doorAt(start), doorAt(end)]))
      .toEqual([['lobby', 'bikes'], ['lobby', 'north'], ['stairs', 'lobby']]);
    for (const [start, next, end, last] of ends) {
      expect(next[0]).toBe(start[0]);
      expect(last[0]).toBe(end[0]);
    }
  });

  it('sweeps every actor along its path without touching a solid, a parked car or a bay line of cars', () => {
    const standing = blockingColliders(basementLayout).filter(({ boundary }) => !boundary)
      .map((box) => ({ id: box.id, polygon: colliderPolygon(box), extent: verticalExtent(box) }));
    const bays = basementLayout.parkingSpots.map(({ centerM, halfWidthM, halfLengthM, headingRad }) =>
      orientedRectangle(centerM, halfWidthM, halfLengthM, headingRad));
    const overhead = collidersForEnvironment('garage').filter(({ boundary }) => !boundary);
    for (const { actor } of garageEntries) {
      boxesAlong(actor).forEach((box, i) => {
        const outline = boxPolygon(box);
        const floorY = floorAt(box.centerM[0], box.centerM[2]);
        const heightM = 2 * box.halfExtentsM[1];
        const hit = standing.find(({ polygon, extent: [low, high] }) => high > floorY + 0.15
          && low < floorY + heightM && polygonsOverlap(outline, polygon));
        if (hit !== undefined) expect.fail(`${where(box)} hits ${hit.id}`);
        if (actor.kind === 'car' && bays.some((bay) => polygonsOverlap(outline, bay))) {
          expect.fail(`${where(box)} is over a bay line`);
        }
        // Nothing hangs below 2.2 m over cars or walkers (about every 0.1 m of the way).
        if (i % 4 !== 0) return;
        for (const [x, , z] of outline) {
          const y = floorAt(x, z);
          for (const solid of overhead) {
            const bottom = bottomSurfaceY(solid, x, z);
            if (bottom !== null && bottom > y + 0.15 && bottom < y + 2.2) {
              expect.fail(`${where(box)} has ${(bottom - y).toFixed(2)} m under ${solid.id}`);
            }
          }
        }
      });
    }
  }, 60_000);

  it('keeps every car on the floor: height and pitch match basementFloor at every step', () => {
    for (const car of garageCars) {
      const halfBaseM = profiles[car.model!].wheelbaseM / 2;
      let state = createActorWorld(onceEach([[car, 0]]), 'realistic');
      let steepestRad = 0, highestM = 0, lowestM = Infinity;
      for (let i = 0; i < 150 / DT && !state.cursors[0]!.finished; i += 1) {
        state = stepActors(state, AWAY, DT).state;
        const { positionM: [x, y, z], yawRad, pitchRad } = actorPoses(state)[0]!;
        const floorY = y - car.halfExtentsM[1];
        steepestRad = Math.max(steepestRad, Math.abs(pitchRad));
        highestM = Math.max(highestM, floorY);
        lowestM = Math.min(lowestM, floorY);
        // Both axles stand on the floor.
        for (const end of [1, -1]) {
          const axleY = floorY + end * halfBaseM * Math.tan(pitchRad);
          const under = floorAt(x - end * Math.sin(yawRad) * halfBaseM, z - end * Math.cos(yawRad) * halfBaseM);
          if (Math.abs(axleY - under) > 1e-9) {
            expect.fail(`${car.id} at (${x.toFixed(2)}, ${z.toFixed(2)}): axle at ${axleY}, floor at ${under}`);
          }
        }
      }
      expect(steepestRad, car.id).toBeCloseTo(Math.atan(1 / 8), 6);
      expect([lowestM, highestM], car.id).toEqual([0, 3]);
    }
  });

  it('starts and ends every car out of sight of any place the learner can drive', () => {
    const solids = collidersForEnvironment('garage').filter(({ boundary }) => !boundary);
    // The street front hides nearly every line of sight, so it is tried first.
    const front = solids.find(({ id }) => id === 'garage-front')!;
    const blockers = [front, ...solids.filter((box) => box !== front)];
    const obstacles = solids.filter(({ kind }) => kind === 'obstacle')
      .map((box) => ({ polygon: colliderPolygon(box), extent: verticalExtent(box) }));
    const corners = garageCars.flatMap((car) => {
      const boxes = boxesAlong(car);
      return [boxes[0]!, boxes.at(-1)!].flatMap(boxCorners);
    });
    /** Whether some solid stands between the eye and the point. */
    const hidden = (eye: Vec3Data, at: Vec3Data): boolean => {
      const direction: Vec3Data = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
      const lengthM = Math.hypot(...direction);
      return blockers.some((box) => rayOrientedBoxDistance(eye, direction, lengthM, box) !== null);
    };
    let eyes = 0;
    for (let x = -25.5; x <= 25.5; x += 0.5) {
      for (let z = -34; z <= 20; z += 0.5) {
        const y = floorAt(x, z);
        // A driver's head is never nearer than 0.3 m to anything the car would hit first.
        const head = orientedRectangle([x, 0, z], 0.3, 0.3, 0);
        if (obstacles.some(({ polygon, extent: [low, high] }) => high > y + 0.15 && low < y + 1.7
          && polygonsOverlap(head, polygon))) continue;
        for (const heightM of [1.1, 1.4, 1.7]) {
          eyes += 1;
          const seen = corners.find((corner) => !hidden([x, y + heightM, z], corner));
          if (seen !== undefined) {
            expect.fail(`(${seen.map((m) => m.toFixed(2))}) is in sight from (${x}, ${heightM}, ${z})`);
          }
        }
      }
    }
    expect(eyes).toBeGreaterThan(15_000);
  }, 60_000);

  it('takes walkers across the cars\' way only at the crossings, and never onto a ramp', () => {
    const lanes = garageCars.flatMap((car) => boxesAlong(car).filter((_box, i) => i % 10 === 0).map(boxPolygon));
    const crossed = new Set<string>();
    for (const walker of walkers) {
      for (const box of boxesAlong(walker).filter((_box, i) => i % 10 === 0)) {
        const { centerM: [x, y, z] } = box;
        expect(y, where(box)).toBeCloseTo(walker.halfExtentsM[1], 9);
        expect(Math.abs(x), where(box)).toBeLessThan(20.75);
        const outline = boxPolygon(box);
        if (!lanes.some((lane) => polygonsOverlap(outline, lane))) continue;
        const at = Object.entries(basementCrossings).find(([, crossing]) =>
          Math.abs(x - crossing.x) + walker.halfExtentsM[0] <= crossing.widthM / 2 + 1e-9
          && z >= crossing.z[0] && z <= crossing.z[1]);
        if (at === undefined) expect.fail(`${where(box)} is in the cars' way off the crossings`);
        crossed.add(at[0]);
      }
    }
    expect([...crossed].sort()).toEqual(['cross', 'north', 'south']);
  });

  it('leaves lesson 1, 2 and 6 actors clear of every solid and lesson prop', () => {
    for (const stageId of [1, 2, 6] as const) {
      const blocking = collidersForScenario(scenarios[stageId]).filter(({ kind }) => kind === 'obstacle')
        .map((box) => [box.id, colliderPolygon(box)] as const);
      // The room's own things too, not only what the lesson places.
      expect(blocking.some(([id]) => id.startsWith('garage-parked-car-')), `lesson ${stageId}`).toBe(true);
      let state = lessonWorld(stageId);
      const met = new Set<string>();
      for (let i = 0; i < 20 / DT; i += 1) {
        state = stepActors(state, AWAY, DT).state;
        for (const box of actorBoxes(state)) {
          met.add(box.id);
          const hit = blocking.find(([, polygon]) => polygonsOverlap(boxPolygon(box), polygon));
          if (hit !== undefined) expect.fail(`lesson ${stageId}: ${where(box)} hits ${hit[0]}`);
        }
      }
      expect([...met].sort(), `lesson ${stageId}`)
        .toEqual(scenarios[stageId].actors.map(({ actor }) => actor.id).sort());
    }
  });
});

describe('basement traffic with nobody in its way', () => {
  it('never jams with the learner away: every actor finishes at least 4 runs in 900 s', () => {
    const { finishedAtS, gaveUp, peak, latestStartS } = simulate(garageTraffic, () => AWAY, 900, 'away');
    for (const [id, times] of finishedAtS) expect(times.length, id).toBeGreaterThanOrEqual(4);
    expect(gaveUp).toEqual([]);
    expect(peak.count).toBeLessThanOrEqual(MAX_AMBIENT_ACTIVE);
    // No start waits for a place under the cap.
    expect(latestStartS).toBeLessThan(2 * DT);
  }, 30_000);

  it.each(byVehicle)('keeps flowing with the %s parked at the spawn: every car finishes in each of its periods',
    (_id, profile) => {
      const learner = learnerAtSpawn(profile);
      const { finishedAtS } = simulate(garageTraffic, () => learner, 900, 'at the spawn');
      for (const { actor, startS, periodS } of garageEntries) {
        const times = finishedAtS.get(actor.id)!;
        const periods = Math.floor((900 - startS) / periodS);
        for (let i = 0; i < periods; i += 1) {
          const from = startS + i * periodS;
          expect(times.filter((atS) => atS > from && atS <= from + periodS).length, `${actor.id} from ${from} s`)
            .toBe(1);
        }
      }
    }, 30_000);

  it('starts no car while the learner stands in the way in or at the head of the ramp down', () => {
    for (const [, profile] of byVehicle) {
      for (const [x, z] of [[downLineX, -31], [downLineX, -22], [21.5, -29]] as const) {
        const learner = learnerOnFloor(profile, x, z, Math.PI);
        let first: number | null = null;
        simulate(garageTraffic, (atS) => (atS < 60 ? learner : AWAY), 62, `learner at (${x}, ${z})`,
          { visit: (atS, boxes) => { if (boxes.some(({ id }) => id.startsWith('car-'))) first ??= atS; } });
        expect(first, `${profile.id} at (${x}, ${z})`).toBeGreaterThanOrEqual(60 - 1e-6);
      }
      // Below the ramp, on the floor beneath the way in, nobody is in the way.
      for (const { startClearOf } of garageEntries) {
        if (startClearOf === undefined) continue;
        const { centerM, halfWidthM, halfLengthM, headingRad } = startClearOf;
        expect(polygonsOverlap(poseLearner(profile, 18.1, -4.65, Math.PI / 2).footprint,
          orientedRectangle(centerM, halfWidthM, halfLengthM, headingRad))).toBe(false);
      }
    }
  });
});
