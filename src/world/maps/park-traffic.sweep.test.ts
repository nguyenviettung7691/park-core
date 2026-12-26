import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { ambientSchedules } from '../actor-schedules';
import type { ActorWorldState } from '../actors';
import { polygonGapM, turningRadius } from './layout-test-utils';
import { parkBend, parkFootpath, parkLayout, parkRoad } from './park';
import { firstSightOfEnds, reachablePlaces } from './sight-lines';
import {
  away, expectClearPaths, learnerAtPose, runTraffic, sweep,
} from './traffic-test-utils';
import { casesNow, everyCase } from '../sweep-test-utils';

const vehicles = Object.values(profiles);
const entries = ambientSchedules.park;
const WEST_ID = 'car-park-ambient', EAST_ID = 'car-park-east';
const carOf = (id: string) => entries.find(({ actor }) => actor.id === id)!.actor;
const walkers = entries.map(({ actor }) => actor).filter(({ kind }) => kind === 'pedestrian');
const { spawn } = parkLayout;

describe('park traffic', () => {
  it('closes every edge: the road ends at unseen boundaries, hedges, fences and bamboo stop a car elsewhere', () => {
    const places = reachablePlaces(parkLayout, 0.5);
    // In a hedge gap no more than its nose gets between the hedges.
    const inPark = ({ x, z }: { readonly x: number; readonly z: number }) =>
      Math.abs(z) < (Math.abs(x - parkFootpath.x) < 1 ? 19.5 : 19) && Math.abs(x) < (Math.abs(z) < 4 ? 29 : 29.35);
    expect(places.filter((place) => !inPark(place))).toEqual([]);
    // It gets right up to both road ends, over the grass to every corner, and to the hedge gaps.
    for (const [x, z] of [[-28, 1.5], [28, -1.5], [-28, 18], [28, 18], [-28, -18], [28, -18],
      [parkFootpath.x, 18], [parkFootpath.x, -18]] as const) {
      expect(places.some((place) => Math.hypot(place.x - x, place.z - z) <= 0.75), `(${x}, ${z})`).toBe(true);
    }
    expect(parkLayout.boundaries!.map(({ id, centerM: [cx, cy, cz], halfExtentsM: [hx, hy, hz] }) =>
      [id, Math.sign(cx), Math.abs(cx) - hx, cy - hy, cy + hy, cz - hz, cz + hz])).toEqual([
      ['park-end-west', -1, 29, 0, 3, -4, 4], ['park-end-east', 1, 29, 0, 3, -4, 4],
    ]);
    // Mirrors that pass over the hedges do not get through the gaps in them either.
    for (const { mirrorWidthM, mirrorHeightM, id } of vehicles) {
      for (const side of [-1, 1]) {
        const [left, right] = [-1, 1].map((end) => parkLayout.solids.filter(({ centerM: [x, , z], halfExtentsM: [hx, hy] }) =>
          z * side > 19 && 2 * hy > mirrorHeightM + 0.2 && Math.sign(x - parkFootpath.x) === end
            && Math.abs(x - parkFootpath.x) - hx < 1.5));
        const edge = (solids: typeof left, end: number) => Math.min(...solids!.map(({ centerM: [x], halfExtentsM: [hx] }) =>
          end * (x - parkFootpath.x) - hx));
        expect(edge(left, -1) + edge(right, 1), `${id}, side ${side}`).toBeLessThan(mirrorWidthM);
      }
    }
  });

  it('hides both ends of both cars and of every walker from every place and camera', () => {
    const places = casesNow(reachablePlaces(parkLayout, 0.5), (_, i) => i % 12 === 0);
    for (const actor of [carOf(WEST_ID), carOf(EAST_ID), ...walkers]) {
      expect(firstSightOfEnds(parkLayout, actor, places), actor.id).toBeNull();
    }
  }, 60_000);

  it('sweeps every actor along its path without touching a solid or a rock', () => {
    expectClearPaths(parkLayout);
  });

  it('takes both cars round the bends on their right, at a radius they can steer, clear of each other', () => {
    const fullLockM = Math.max(...vehicles.map(turningRadius));
    for (const id of [WEST_ID, EAST_ID]) {
      const { path } = carOf(id);
      const [, laneZ] = path.find(([x], i) => Math.abs(x) <= parkBend.x + 0.5 && path[i + 1]![1] === path[i]![1])!;
      expect(laneZ, id).toBe(id === EAST_ID ? parkRoad.laneZ : -parkRoad.laneZ);
      for (let i = 1; i < path.length; i += 1) {
        const [[x0, z0], [x1, z1]] = [path[i - 1]!, path[i]!];
        if (Math.max(Math.abs(x0), Math.abs(x1)) <= 29.5) expect([z0, z1], id).toEqual([laneZ, laneZ]);
        // Along the hidden ends the middle of the road, 40 m out, is on the car's left.
        if (Math.abs(x1 - x0) < 1e-9) expect((40 * Math.sign(x0) - x0) * Math.sign(z1 - z0), id).toBeCloseTo(parkRoad.laneZ, 9);
      }
      for (let i = 2; i < path.length; i += 1) {
        const [a, b, c] = [path[i - 2]!, path[i - 1]!, path[i]!];
        const [ab, bc, ca] = [[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(q![0] - p![0], q![1] - p![1])) as
          [number, number, number];
        const doubleArea = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
        if (doubleArea > 1e-9) expect((ab * bc * ca) / (2 * doubleArea), id).toBeGreaterThan(fullLockM);
      }
    }
    const [west, east] = [WEST_ID, EAST_ID].map((id) => [...sweep(carOf(id))].filter((_, i) => i % 3 === 0));
    let nearestM = Infinity;
    for (const a of west!) {
      for (const b of east!) {
        if (Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < 5.5) {
          nearestM = Math.min(nearestM, polygonGapM(a.polygon, b.polygon));
        }
      }
    }
    // Mirror to mirror, where one's tail swings out as the other passes. The bends are out of sight.
    expect(nearestM).toBeGreaterThan(0.02);
  });

  it('keeps walkers on the footpath between the hedges', () => {
    for (const walker of walkers) {
      for (const { at: [x, z] } of sweep(walker)) {
        if (Math.abs(z) > 19) continue;
        expect(Math.abs(x - parkFootpath.x) + walker.halfExtentsM[0], walker.id).toBeLessThanOrEqual(parkFootpath.halfWidthM);
      }
    }
  });

  it('keeps walkers going opposite ways far enough apart to pass while both turn to step aside', () => {
    const lineX = (fromSide: number) => new Set(walkers.filter(({ path }) => Math.sign(path[0]![1]) === fromSide)
      .flatMap(({ path }) => path.filter(([, z]) => Math.abs(z) < 19).map(([x]) => x)));
    const [down, up] = [[...lineX(1)], [...lineX(-1)]];
    expect([down.length, up.length]).toEqual([1, 1]);
    // They turn by up to 20 degrees; each box is then this much wider across.
    const [turnRad, halfM] = [Math.PI / 9, walkers[0]!.halfExtentsM[0]];
    expect(down[0]! - up[0]!).toBeGreaterThan(2 * halfM * (Math.cos(turnRad) + Math.sin(turnRad)));
  });

  it('starts no car behind a learner at the start, and none appears when that learner sets off at any moment', () => {
    const PERIOD_S = 150, SPEED_MPS = 4;
    for (const profile of vehicles) {
      const states: ActorWorldState[] = [];
      const parked = runTraffic('park', () => learnerAtPose(profile, spawn.x, spawn.z, spawn.yawRad), PERIOD_S,
        `${profile.id} at the start`, (atS, _actors, _learner, state) => {
          if (Math.abs(atS / 2 - Math.round(atS / 2)) < 1e-6) states.push(state);
        });
      expect(parked.startedAtS.get(EAST_ID), profile.id).toEqual([]);
      expect(parked.finishedAtS.get(WEST_ID)!.length, profile.id).toBeGreaterThanOrEqual(2);
      states.forEach((state, i) => {
        if (!everyCase && i % 25 !== 0) return;
        const name = `${profile.id} setting off at ${2 * (i + 1)} s`;
        let x: number = spawn.x, clearedAtS = Infinity;
        // It lets walkers cross, and stops short of the road's end.
        const run = runTraffic('park', (_atS, seen) => {
          const waits = x > 24 || seen.some(({ id, centerM }) => id.startsWith('ped') && Math.abs(centerM[2]) < 4
            && x > -4 && x < 3);
          if (!waits) x += SPEED_MPS / 120;
          return learnerAtPose(profile, x, spawn.z, spawn.yawRad, waits ? 0 : SPEED_MPS);
        }, 12, name, (atS, _actors, learner) => {
          if (clearedAtS === Infinity && learner.footprint.every(([fx]) => fx > -18)) clearedAtS = atS;
        }, state);
        // `hides both ends` covers where it starts; it does so only once the learner is on its way.
        const firstDueS = entries.find(({ actor }) => actor.id === EAST_ID)!.startS - 2 * (i + 1);
        const [first = Infinity] = run.startedAtS.get(EAST_ID)!;
        expect(first, name).toBeGreaterThanOrEqual(clearedAtS - 0.02);
        if (firstDueS < 0) expect(first, name).toBeLessThan(Infinity);
      });
    }
  }, 60_000);

  it('sends a walker held again on its way back out by a hedge gap, not away in the open', () => {
    // Held by the learner at (4, 1), then on its way back by the one behind it, it used to vanish at (6.3, 14) at 47 s.
    for (const profile of casesNow(vehicles, ({ id }) => id === 'cuv')) {
      for (const [x, z] of casesNow([[4, 1], [4, 1.25], [3.5, 1]] as const, (_, i) => i === 0)) {
        for (const yawRad of casesNow([0, Math.PI / 2, -Math.PI / 2], (_, i) => i === 0)) {
          const name = `${profile.id} at (${x}, ${z}), yaw ${yawRad.toFixed(2)}`;
          const { leftInOpen } = runTraffic('park', () => learnerAtPose(profile, x, z, yawRad), 200, name);
          expect(leftInOpen, name).toEqual([]);
        }
      }
    }
  }, 60_000);

  it('sets every actor out just when it is due while the learner is away, and none turns back', () => {
    const { startedAtS, wentBackAtS } = runTraffic('park', () => away(vehicles[0]!), 600, 'away');
    for (const { actor: { id }, startS, periodS } of entries) {
      startedAtS.get(id)!.forEach((atS, k) => expect(atS, `${id} sets out`).toBeCloseTo(startS + k * periodS, 1));
      expect(wentBackAtS.get(id), id).toEqual([]);
    }
  }, 60_000);
});
