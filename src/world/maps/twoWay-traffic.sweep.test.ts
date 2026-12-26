import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { ambientSchedules } from '../actor-schedules';
import { orientedRectangle } from '../footprint';
import {
  colliderPolygon, footprintAtAxle, leastClearance, manoeuvre, polygonGapM, turningRadius, type AxlePose,
} from './layout-test-utils';
import { firstSightOfEnds, reachablePlaces } from './sight-lines';
import {
  expectClearPaths, expectDoorToDoor, learnerAtPose, runStand, runTraffic, sweep,
} from './traffic-test-utils';
import { twoWayCrossings, twoWayDoors, twoWayLayout } from './twoWay';
import { casesNow } from '../sweep-test-utils';

const vehicles = Object.values(profiles);
const entries = ambientSchedules['two-way'];
const EAST_ID = 'car-two-way-east', WEST_ID = 'car-two-way-west';
const carOf = (id: string) => entries.find(({ actor }) => actor.id === id)!.actor;
/** Yaw of a car heading +X. */
const EAST = -Math.PI / 2;
const { spawn, parkingSpots } = twoWayLayout;

describe('two-way street traffic', () => {
  it('closes every edge, the school yard included', () => {
    const places = reachablePlaces(twoWayLayout, 0.5);
    const onStreet = ({ x, z }: { readonly x: number; readonly z: number }) => Math.abs(x) < 29 && z < 6.5
      && (z > -6.5 || (x > 4 && z > -14.5));
    expect(places.filter((place) => !onStreet(place))).toEqual([]);
    // It gets right up to both ends, and into both corners of the yard.
    for (const [x, z] of [[-28, 1.5], [28, 1.5], [28, -9.75], [5, -9.75]] as const) {
      expect(places.some((place) => Math.hypot(place.x - x, place.z - z) <= 0.75), `(${x}, ${z})`).toBe(true);
    }
    expect(twoWayLayout.boundaries!.map(({ id, centerM: [cx, cy, cz], halfExtentsM: [hx, hy, hz] }) =>
      [id, Math.abs(cx) - hx, cy - hy, cy + hy, cz - hz, cz + hz])).toEqual([
      ['two-way-end-west', 29, 0, 3, -14.5, 6.5], ['two-way-end-east', 29, 0, 3, -14.5, 6.5],
    ]);
  });

  it('hides both ends of both cars from every place and camera', () => {
    const places = casesNow(reachablePlaces(twoWayLayout, 0.5), (_, i) => i % 12 === 0);
    for (const id of [EAST_ID, WEST_ID]) {
      expect(firstSightOfEnds(twoWayLayout, carOf(id), places), id).toBeNull();
    }
  }, 60_000);

  it('rounds each kerb corner from the straight kerb to the house on it without a break', () => {
    const piecesOf = (corner: string) => twoWayLayout.solids.filter(({ id }) => id.startsWith(`two-way-curb-corner-${corner}`));
    for (const [corner, sideX, sideZ] of [['nw', -1, 1], ['ne', 1, 1], ['sw', -1, -1], ['se', 1, -1]] as const) {
      const pieces = piecesOf(corner);
      expect(pieces.length, corner).toBeGreaterThan(0);
      // The ends of each piece's face on the road, 4 m about the middle of the corner.
      const ends = pieces.map((piece) => colliderPolygon(piece)
        .map(([x, , z]) => [Math.abs(x) - 30, 7 - Math.abs(z), Math.hypot(Math.abs(x) - 30, 7 - Math.abs(z))] as const)
        .filter(([, , rM]) => rM > 4 - 0.005).sort((a, b) => a[1] - b[1]));
      for (const [i, end] of ends.entries()) {
        expect(end, `${pieces[i]!.id} lies along the corner`).toHaveLength(2);
        const next = ends[i + 1]?.[0] ?? [0, 4];
        expect(Math.hypot(end[1]![0] - next[0], end[1]![1] - next[1]), pieces[i]!.id).toBeLessThan(0.01);
      }
      expect(ends[0]![0]![1], corner).toBeCloseTo(0.5, 1);
      for (const { centerM: [x, , z] } of pieces) expect([Math.sign(x), Math.sign(z)], corner).toEqual([sideX, sideZ]);
    }
  });

  it('lets both cars make every right turn at full lock, clear of the houses and kerbs', () => {
    const curbs = twoWayLayout.solids.filter(({ kind }) => kind === 'curb').map(colliderPolygon);
    for (const profile of vehicles) {
      const r = turningRadius(profile);
      const corners: Readonly<Record<string, AxlePose>> = {
        'in at the west': { rear: [-35.5, 1.5 + r + 6], heading: [0, -1] },
        'out at the east': { rear: [35.5 - r - 6, 1.5], heading: [1, 0] },
        'in at the east': { rear: [35.5, -1.79 - r - 6], heading: [0, 1] },
        'out at the west': { rear: [-35.5 + r + 6, -1.79], heading: [-1, 0] },
      };
      for (const [label, start] of Object.entries(corners)) {
        const name = `${profile.id} ${label}`;
        const poses = manoeuvre(profile, start, [['straight', 6], ['right', r * Math.PI / 2], ['straight', 6]]);
        const { clearanceM, at } = leastClearance(twoWayLayout, profile, poses, () => 0, ({ boundary }) => !boundary);
        expect(clearanceM, `${name}: ${at}`).toBeGreaterThanOrEqual(0.2);
        const kerbM = Math.min(...poses.flatMap((pose) => {
          const body = footprintAtAxle(profile, pose);
          return curbs.map((curb) => polygonGapM(body, curb));
        }));
        expect(kerbM, `${name}: kerb`).toBeGreaterThanOrEqual(0.1);
      }
    }
  });

  it('keeps the cars to the right on the cross streets and in their lanes', () => {
    // On the right of a street 6 m wide, heading (dx, dz), its middle is to the car's left.
    for (const id of [EAST_ID, WEST_ID]) {
      const { path } = carOf(id);
      for (let i = 1; i < path.length; i += 1) {
        const [[x0, z0], [x1, z1]] = [path[i - 1]!, path[i]!];
        if (x0 !== x1) continue;
        const middleX = 37 * Math.sign(x0);
        expect((middleX - x0) * Math.sign(z1 - z0), `${id} at x = ${x0}`).toBeCloseTo(1.5, 9);
      }
      expect(path.filter(([, z]) => Math.abs(z) > 14.5), id).toHaveLength(2);
    }
  });

  it('sweeps every actor along its path without touching a solid, a parked car or a prop', () => {
    expectClearPaths(twoWayLayout);
  });

  it('walks from one door to another, on the road only at the crossings', () => {
    expectDoorToDoor(twoWayLayout, twoWayDoors);
    for (const { actor: { id, kind, path } } of entries) {
      if (kind !== 'pedestrian') continue;
      const inRoad = path.slice(1).filter(([, z], i) => Math.min(z, path[i]![1]) < 3 && Math.max(z, path[i]![1]) > -3);
      for (const [x] of inRoad) expect([twoWayCrossings.zebraX, twoWayCrossings.midBlockX], id).toContain(x);
    }
  });

  it('passes a learner parked anywhere in a painted gap by 0.15 m, and moves out no further for it', () => {
    const boxes = [...sweep(carOf(EAST_ID))];
    for (const [i, { centerM, halfWidthM, halfLengthM, headingRad }] of parkingSpots.entries()) {
      const gap = orientedRectangle(centerM, halfWidthM, halfLengthM, headingRad);
      expect(Math.min(...boxes.map(({ polygon }) => polygonGapM(polygon, gap))), `gap ${i + 1}`).toBeCloseTo(0.15, 6);
    }
  });

  it.each(casesNow(vehicles, ({ id }) => id === 'cuv'))('never overlaps two actors, nor jams, over 600 s, and both cars pass in every period, a $id parked in either gap',
    (profile) => {
      for (const [i, { centerM: [x, , z], halfWidthM }] of casesNow([...parkingSpots.entries()], ([gap]) => gap === 0)) {
        // As far out as it can be inside the gap.
        const outZ = z - halfWidthM + Math.max(...learnerAtPose(profile, 0, 0, EAST).footprint.map(([, , fz]) => fz));
        const learner = learnerAtPose(profile, x, outZ, EAST);
        const name = `${profile.id} in gap ${i + 1}`;
        const run = runTraffic('two-way', () => ({ ...learner }), 600, name);
        expect(run.peak, name).toBeLessThanOrEqual(5);
        for (const id of [EAST_ID, WEST_ID]) {
          const { startS, periodS } = entries.find(({ actor }) => actor.id === id)!;
          const finished = run.finishedAtS.get(id)!;
          for (let dueS = startS; dueS + periodS <= 600; dueS += periodS) {
            expect(finished.filter((atS) => atS > dueS && atS <= dueS + periodS), `${name}: ${id} due at ${dueS} s`)
              .toHaveLength(1);
          }
          expect(run.wentBackAtS.get(id), `${name}: ${id}`).toEqual([]);
        }
      }
    }, 60_000);

  it('sends a walker held again on its way back off the road by a door, not away in the open', () => {
    // Held by the learner at (-15, 3.5), then on its way back, it used to vanish in every period of 40 s.
    for (const profile of casesNow(vehicles, ({ id }) => id === 'cuv')) {
      for (const yawRad of casesNow([0, EAST, -EAST], (_, i) => i === 0)) {
        const name = `${profile.id}, yaw ${yawRad.toFixed(2)}`;
        const { leftInOpen } = runTraffic('two-way', () => learnerAtPose(profile, -15, 3.5, yawRad), 200, name);
        expect(leftInOpen, name).toEqual([]);
      }
    }
  }, 60_000);

  it.each(casesNow(vehicles, ({ id }) => id === 'sedan'))('never overlaps two actors, nor jams, over 600 s, and the car heading -X passes a $id at the start',
    (profile) => {
      const { finishedAtS, longestStop, startedAtS } = runStand('two-way', profile,
        ['at the start', spawn.x, spawn.z, spawn.yawRad]);
      // It stops for no more than a walker crossing; the other car does not even set out.
      expect(longestStop.get(WEST_ID)!.forS).toBeLessThan(5);
      expect(finishedAtS.get(WEST_ID)).toHaveLength(19);
      expect(startedAtS.get(EAST_ID)!.filter((atS) => atS < 299)).toEqual([]);
    }, 60_000);

  it('never overlaps two actors, nor jams, over 600 s with the learner away: each sets out just when it is due', () => {
    const { startedAtS } = runStand('two-way', vehicles[0]!, ['away', 0, 300, 0]);
    // Nobody has to wait for another to leave, nor for the limit of five out at once.
    for (const { actor: { id }, startS, periodS } of entries) {
      startedAtS.get(id)!.forEach((atS, k) => expect(atS, `${id} sets out`).toBeCloseTo(startS + k * periodS, 1));
    }
  }, 60_000);
});
