import { describe, expect, it } from 'vitest';
import type { ActorDefinition } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { DT } from '../actor-schedules-test-utils';
import { car, GARAGE_CAR_MPS, turnBackDetour, waitDetour } from '../actor-schedules';
import { actorBoxes, actorPoses, createActorWorld, stepActors, type ActorWorldState } from '../actors';
import {
  carparkCoreDoors, carparkCrossings, carparkLayout, carparkRamps, carparkDownRamps, carparkStartBays, carparkStreet,
} from './carpark';
import {
  entries, floorAt, L0, L1, L1_ID, L2, l1Car, l1Index, learnerOn, tour, TOUR_ID, tourIndex, tourTimeS,
} from './carpark-traffic-test-utils';
import {
  blockingColliders, colliderPolygon, inBand, polygonGapM, turningRadius, verticalExtent, yawOf,
} from './layout-test-utils';
import { firstSightOfEnds, reachablePlaces } from './sight-lines';
import { away, sweep } from './traffic-test-utils';
import { casesNow } from '../sweep-test-utils';

const cars = [tour, l1Car];
const walkers = entries.filter(({ actor }) => actor.kind === 'pedestrian').map(({ actor }) => actor);
const { sedan } = profiles;

/** `sweep`, with the height of the floor at each place on the actor's path. */
function* sweepUp(actor: ActorDefinition) {
  for (const place of sweep(actor)) {
    const [from, to] = [actor.path[place.segment]!, actor.path[place.segment + 1]!];
    const t = Math.hypot(place.at[0] - from[0], place.at[1] - from[1]) / Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [fromY, toY] = actor.pathY === undefined ? [actor.floorY ?? 0, actor.floorY ?? 0]
      : [actor.pathY[place.segment]!, actor.pathY[place.segment + 1]!];
    yield { ...place, y: fromY + (toY - fromY) * t };
  }
}

describe('car park routes', () => {
  it('sends one car all the way up and down, keeps one going round L1, and walks one person on each deck', () => {
    expect(entries.map(({ actor: { id, model } }) => [id, model])).toEqual([[TOUR_ID, 'sedan'], [L1_ID, 'cuv'],
      ['ped-carpark-l0', undefined], ['ped-carpark-l1', undefined], ['ped-carpark-roof', undefined]]);
    for (const { cruiseMps, detour, id } of cars) expect([cruiseMps, detour], id).toEqual([GARAGE_CAR_MPS, waitDetour]);
    const { hiddenX } = carparkStreet;
    expect([tour.path[0], tour.path.at(-1)]).toEqual([[hiddenX, 28.5], [hiddenX, 25.5]]);
    // The floors it drives, one after the other.
    expect(tour.pathY!.filter((y, i) => y !== tour.pathY![i - 1])).toEqual([L0, L1, L2, L1, L0]);
    expect(new Set(l1Car.pathY)).toEqual(new Set([L1]));
    expect(l1Car.circuit).toBe(true);
    // Never a second tour: nobody can hold the first one up for less than 30 s and have them meet.
    const { startS, periodS, startClearOf } = entries[tourIndex]!;
    expect(startS).toBe(4);
    expect(periodS).toBeGreaterThanOrEqual(tourTimeS() + 30);
    expect(startClearOf).toEqual({
      centerM: [(7.5 + 11.9) / 2, L0, (14 + 21.75) / 2], halfWidthM: 2.2, halfLengthM: 3.875, headingRad: 0,
    });
    expect(walkers.map(({ floorY = 0 }) => floorY)).toEqual([L0, L1, L2]);
    for (const { actor, periodS: walkS } of entries.slice(2)) {
      expect(walkS, actor.id).toBeGreaterThanOrEqual(60);
      expect(walkS, actor.id).toBeLessThanOrEqual(90);
      expect(actor.detour, actor.id).toEqual({ kind: 'turn-back', heldAgain: 'turn-round' });
    }
  });

  it('keeps every car on its deck or ramp: height and pitch match the solids under its axles at every step', () => {
    for (const actor of cars) {
      const { wheelbaseM } = profiles[actor.model!];
      let state = createActorWorld({ kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1e6 }] }, 'realistic');
      let onRamps = 0;
      for (let i = 0; i < 300 / DT && actorPoses(state)[0]!.visible; i += 1) {
        const [{ positionM: [x, y, z], yawRad, pitchRad }] = actorPoses(state) as [ReturnType<typeof actorPoses>[number]];
        const floorY = y - actor.halfExtentsM[1];
        const [front, rear] = [1, -1].map((end) => {
          const [ax, az] = [x - Math.sin(yawRad) * end * wheelbaseM / 2, z - Math.cos(yawRad) * end * wheelbaseM / 2];
          return floorAt(ax, az, floorY);
        }) as [number, number];
        const at = `${actor.id} at (${x.toFixed(2)}, ${floorY.toFixed(2)}, ${z.toFixed(2)})`;
        if (Math.abs((front + rear) / 2 - floorY) > 0.01) expect.fail(`${at} floats over ${front} and ${rear}`);
        if (Math.abs(Math.atan((front - rear) / wheelbaseM) - pitchRad) > 0.005) expect.fail(`${at} is pitched ${pitchRad}`);
        if (Math.abs(pitchRad) > 0.1) onRamps += 1;
        state = stepActors(state, away(sedan), DT).state;
      }
      if (actor === tour) expect(onRamps * DT, 'time on the four ramps').toBeGreaterThan(4 * 20 / GARAGE_CAR_MPS);
      else expect(onRamps).toBe(0);
    }
  });

  it('turns no tighter than its car can steer', () => {
    for (const { path, model, id } of cars) {
      // The middle of a car turning about its rear axle at full lock runs on this radius.
      const { [model!]: profile } = profiles;
      const leastM = Math.hypot(turningRadius(profile), profile.wheelbaseM / 2);
      for (let i = 1; i < path.length - 1; i += 1) {
        const turnRad = Math.abs(Math.sin(yawOf(path[i]!, path[i + 1]!) - yawOf(path[i - 1]!, path[i]!)));
        const shortM = Math.min(...[i, i + 1].map((k) => Math.hypot(path[k]![0] - path[k - 1]![0], path[k]![1] - path[k - 1]![1])));
        expect(turnRad, id).toBeLessThan(0.1);
        if (turnRad > 0.04) expect(shortM / 2 / Math.sin(turnRad / 2), `${id} at ${path[i]}`).toBeGreaterThanOrEqual(leastM);
      }
    }
  });

  it('sweeps every actor along its path without touching a solid or prop', () => {
    const solids = blockingColliders(carparkLayout).filter(({ boundary }) => !boundary)
      .map((box) => ({ id: box.id, polygon: colliderPolygon(box), extent: verticalExtent(box) }));
    for (const { actor } of entries) {
      const leastM = actor.kind === 'car' ? 0.3 : 0;
      const heightM = actor.halfExtentsM[1] * 2;
      let k = 0;
      for (const { at: [x, z], y, polygon } of sweepUp(actor)) {
        if (k++ % 2 !== 0) continue;
        for (const { id, polygon: solid, extent } of solids) {
          if (!inBand(extent, y, heightM)) continue;
          const xs = solid.map(([px]) => px), zs = solid.map(([, , pz]) => pz);
          if (x < Math.min(...xs) - 3 || x > Math.max(...xs) + 3 || z < Math.min(...zs) - 3 || z > Math.max(...zs) + 3) continue;
          const gapM = polygonGapM(polygon, solid);
          if (gapM <= leastM) expect.fail(`${actor.id} is ${gapM.toFixed(3)} m from ${id} at (${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
        }
      }
    }
  });

  it('hides both ends of the tour car from every place, deck and camera', () => {
    const places = reachablePlaces(carparkLayout, 0.5);
    for (const y of [L0, L1, L2]) expect(places.some((place) => Math.abs(place.y - y) < 1e-6)).toBe(true);
    expect(firstSightOfEnds(carparkLayout, tour, casesNow(places, (_, i) => i % 12 === 0))).toBeNull();
  });

  it('puts the endless car on the road away from everywhere a learner can start', () => {
    const { x, z, yawRad } = carparkLayout.spawn;
    const state = createActorWorld({ kind: 'ambient', entries }, 'realistic');
    const [box] = actorBoxes(state);
    expect(state.cursors[l1Index]!.activeSinceS).toBe(0);
    expect(box!.id).toBe(L1_ID);
    expect(box!.centerM[1]).toBeGreaterThan(L1);
    // Free drive starts on L0 only, and none of its spots is on the endless car's lines.
    for (const start of [learnerOn(sedan, x, L0, z, yawRad), ...carparkLayout.parkingSpots
      .map(({ centerM: [bx, by, bz], headingRad }) => learnerOn(sedan, bx, by, bz, headingRad))]) {
      expect(stepActors(state, start, DT).contactId).toBeNull();
      expect(polygonGapM(start.footprint, colliderPolygon({ ...box!, kind: 'obstacle' }))).toBeGreaterThan(0.5);
    }
  });
});

describe('car park walkers', () => {
  it('come out of one of the core\'s doors and go in at the other, 0.6 m apart', () => {
    const { x, z: [north, south] } = carparkCoreDoors;
    expect(south - north).toBeCloseTo(0.6, 9);
    const core = carparkLayout.solids.find(({ id }) => id === 'carpark-core')!;
    expect(x).toBeCloseTo(core.centerM[0] + core.halfExtentsM[0], 9);
    for (const z of [north, south]) expect(Math.abs(z - core.centerM[2])).toBeLessThan(core.halfExtentsM[2] - 0.3);
    for (const { path, id } of walkers) {
      expect([path[0], path.at(-1)], id).toEqual([[x + 0.5, south], [x + 0.5, north]]);
    }
  });

  it('cross aisles only at the marked crossings of their deck, and never step on a ramp or landing', () => {
    for (const walker of walkers) {
      const own = carparkCrossings.filter(({ y }) => y === (walker.floorY ?? 0));
      expect(own.length, walker.id).toBe(2);
      const used = new Set<number>();
      for (const { at: [x, z], segment } of sweepUp(walker)) {
        expect(x > carparkRamps.laneX[1] + 0.5 && x < carparkDownRamps.laneX[0] - 0.5 && Math.abs(z) < 21, walker.id).toBe(true);
        // In the middle of an aisle: more than 0.7 m from both its edges.
        const inAisle = own[0]!.x[0] + 0.7 < x && x < own[0]!.x[1] - 0.7;
        if (!inAisle && Math.abs(x - 9.7) > 1.5) continue;
        const on = own.findIndex(({ x: [from, to], z: middleZ, widthM }) => x > from && x < to && Math.abs(z - middleZ) + 0.25 <= widthM / 2);
        if (on < 0) expect.fail(`${walker.id} is off the crossings at (${x.toFixed(2)}, ${z.toFixed(2)})`);
        used.add(on);
        expect(walker.yields![segment]!.kind, walker.id).toBe('crossing');
      }
      expect(used.size, walker.id).toBe(2);
    }
  });

  it('keep off the start bays, and the crossings clear of where cars turn', () => {
    for (const { at: [x, z] } of sweepUp(walkers[0]!)) {
      for (const { centerM, halfLengthM, halfWidthM } of carparkStartBays) {
        expect(Math.abs(x - centerM[0]) < halfLengthM + 0.25 && Math.abs(z - centerM[2]) < halfWidthM + 0.25).toBe(false);
      }
    }
    // A car stopped 1 m short of a crossing has its tail out of the junction behind it.
    for (const { z, widthM } of carparkCrossings) {
      expect(z - widthM / 2 - 1 - 2 * tour.halfExtentsM[2]).toBeGreaterThan(-15.5);
      expect(z + widthM / 2).toBeLessThan(14);
    }
  });
});

describe('car park traffic with nobody about', () => {
  it('repeats itself, and never has more than five actors out or a start that waits', () => {
    let state: ActorWorldState = createActorWorld({ kind: 'ambient', entries }, 'realistic');
    for (let i = 1; i <= 540 / DT; i += 1) {
      state = stepActors(state, away(sedan), DT).state;
      state.cursors.forEach(({ activeSinceS, cycle }, k) => {
        const { startS, periodS } = entries[k]!;
        if (k === l1Index || activeSinceS !== state.timeS) return;
        if (activeSinceS - startS - cycle * periodS > 2 * DT) expect.fail(`${entries[k]!.actor.id} starts late at ${activeSinceS} s`);
      });
    }
    expect(state.cursors[tourIndex]!.cycle).toBe(Math.floor((540 - 4) / entries[tourIndex]!.periodS));
  });
});

describe('carpark map layout', () => {
  it('hides both ends of a car turning back under the building over the street, from every deck', () => {
    const { hiddenX: x } = carparkStreet;
    const actor = car('car-street', [[x, 28.5], [x + 6, 28.5], [x + 6, 25.5], [x, 25.5]], GARAGE_CAR_MPS,
      turnBackDetour);
    expect(firstSightOfEnds(carparkLayout, actor, casesNow(reachablePlaces(carparkLayout, 0.5), (_, i) => i % 12 === 0))).toBeNull();
  });
});
