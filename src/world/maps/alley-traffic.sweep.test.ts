import { describe, expect, it } from 'vitest';
import type { AttemptSummary, GroundPoint, VehicleProfile } from '../../contracts';
import { vi as messages } from '../../messages';
import { summaryRows } from '../../ui/attempt-summary';
import { profiles } from '../../vehicle/profiles';
import { ambientSchedules } from '../actor-schedules';
import type { LearnerState } from '../actors';
import { collidersForEnvironment } from '../colliders';
import { polygonsOverlap } from '../footprint';
import { alleyDoors, alleyLayout } from './alley';
import { leastClearance, manoeuvre, turningRadius, type AxlePose } from './layout-test-utils';
import { firstSightOfEnds, reachablePlaces } from './sight-lines';
import {
  away, boxOf, expectClearPaths, expectDoorToDoor, learnerAtPose, learnerOnAxle, runStand, runTraffic, sweep,
  type Stand,
} from './traffic-test-utils';
import { casesNow, everyCase } from '../sweep-test-utils';

const vehicles = Object.values(profiles);
const entries = ambientSchedules.alley;
const CAR_ID = 'car-alley-ambient';
const trafficCar = entries.find(({ actor }) => actor.id === CAR_ID)!.actor;
const walkers = entries.map(({ actor }) => actor).filter(({ kind }) => kind === 'pedestrian');
/** Yaw of a car heading east or west, or south up the map (+Z). */
const EAST = -Math.PI / 2, WEST = Math.PI / 2, BACK = Math.PI;

/**
 * Out of the gateway and into the cross lane at full lock, by rear-axle poses: up x = -12.3, about a
 * centre level with z = -6.9 for the first 75 degrees, then on until the last 15 degrees bring it
 * straight along z = -2.45.
 */
function outOfGateway(profile: VehicleProfile): readonly AxlePose[] {
  const radiusM = turningRadius(profile);
  const lastTurnRad = Math.PI / 12;
  const betweenM = (-2.45 + 6.9 - radiusM) / Math.cos(Math.PI / 2 - lastTurnRad);
  return manoeuvre(profile, { rear: [-12.3, -6.9 - 6], heading: [0, 1] }, [['straight', 6],
    ['left', radiusM * (Math.PI / 2 - lastTurnRad)], ['straight', betweenM], ['left', radiusM * lastTurnRad],
    ['straight', 6]]);
}

describe('alley traffic', () => {
  it('makes the turn out of the gateway with both cars at full lock, 0.1 m or more from every solid', () => {
    for (const profile of vehicles) {
      const { clearanceM, at } = leastClearance(alleyLayout, profile, outOfGateway(profile), () => 0,
        ({ boundary }) => !boundary);
      expect(clearanceM, `${profile.id}: ${at}`).toBeGreaterThanOrEqual(0.1);
    }
  });

  it('closes every edge: no car body gets past a wall or boundary from the spawn', () => {
    const inLanes = ({ x, z }: { readonly x: number; readonly z: number }) =>
      z < 19 && x < 19.2 && x > -19.2 && z > (x < 0 ? -9 : -18.8);
    const places = reachablePlaces(alleyLayout, 0.5);
    expect(places.filter((place) => !inLanes(place))).toEqual([]);
    // It gets right up to both gateways, so it is the boundaries that stop it.
    for (const [x, faceZ] of [[-12, -9], [12, -18.8]] as const) {
      expect(places.some((place) => Math.abs(place.x - x) <= 0.5 && place.z < faceZ + 1.5), `x = ${x}`).toBe(true);
    }
    expect(alleyLayout.boundaries).toHaveLength(2);
  });

  it('hides both ends of the car from every place and camera', () => {
    expect(firstSightOfEnds(alleyLayout, trafficCar, reachablePlaces(alleyLayout, 0.5))).toBeNull();
  }, 60_000);

  it('sweeps every actor along its path without touching a solid or prop', () => {
    expectClearPaths(alleyLayout);
  });

  it('walks from one drawn door to another, crossing the car\'s lane, never into lane C or a gateway', () => {
    expectDoorToDoor(alleyLayout, alleyDoors);
    const carPolygons = [...sweep(trafficCar)].map(({ polygon }) => polygon);
    for (const walker of walkers) {
      for (const { at: [x, z], polygon, segment } of sweep(walker)) {
        expect(x, `${walker.id} at z = ${z.toFixed(2)}`).toBeLessThan(10.4);
        expect(z, walker.id).toBeGreaterThan(-5.2);
        if (walker.yields![segment]!.kind !== 'crossing' && carPolygons.some((car) => polygonsOverlap(car, polygon))) {
          expect.fail(`${walker.id} is in the car's way at (${x.toFixed(2)}, ${z.toFixed(2)}), not crossing`);
        }
      }
    }
  });

  it('waits at the gateway for a learner about to turn the corner, and flows with one parked at the start', () => {
    for (const profile of casesNow(vehicles, ({ id }) => id === 'sedan')) {
      // Down lane A and round corner 1 at 1.5 m/s, on the line `alley.test.ts` turns on, just
      // when the car comes to its line. It is there from when it sets off until it is round, for
      // the walkers would hold it up.
      const radiusM = turningRadius(profile);
      const stepM = 0.05, speedMps = 1.5;
      const poses = manoeuvre(profile, { rear: [-12.35, -2.35 + radiusM + 3], heading: [0, -1] },
        [['straight', 3], ['right', radiusM * Math.PI / 2], ['straight', 6]], stepM);
      const setOffS = 10.5;
      let waitedS = 0;
      let inCorner = false;
      const run = runTraffic('alley', (atS) => {
        const pose = poses[Math.floor((atS - setOffS) * speedMps / stepM)];
        // The stretch ends where the car is straight in the cross lane, about x = -7.9.
        inCorner = pose !== undefined && pose.rear[0] < -8;
        if (pose === undefined) return away(profile);
        return learnerOnAxle(profile, pose, speedMps);
      }, 60, `${profile.id} turning corner 1`, (atS, actors) => {
        const pose = actors.find(({ id, visible }) => id === CAR_ID && visible);
        if (pose === undefined || !inCorner) return;
        // Behind its line: still in the gateway, its nose no more than 2 m into lane A's end.
        if (pose.braking && Math.abs(pose.positionM[2] + 9.65) < 0.35) waitedS += 1 / 120;
        expect(pose.positionM[2], `${profile.id} at ${atS.toFixed(2)} s`).toBeLessThan(-9.3);
      });
      expect(waitedS, profile.id).toBeGreaterThan(1);
      expect(run.finishedAtS.get(CAR_ID), profile.id).toHaveLength(1);

      const { x, z, yawRad } = alleyLayout.spawn;
      const parked = runTraffic('alley', () => learnerAtPose(profile, x, z, yawRad), 126, `${profile.id} at the start`);
      expect(parked.longestStop.get(CAR_ID)!.forS, profile.id).toBeLessThan(0.1);
      expect(parked.finishedAtS.get(CAR_ID), profile.id).toHaveLength(2);
    }
  });

  it('reverses out from a learner coming the wrong way up lane C and along the cross lane', () => {
    for (const profile of casesNow(vehicles, ({ id }) => id === 'cuv')) {
      const wrongWay = [
        { label: 'lane C', from: [12.3, -16.2], yawRad: BACK, toM: 4, startS: 12 },
        { label: 'cross lane', from: [8, -2.1], yawRad: WEST, toM: 9, startS: 10 },
      ] as const;
      for (const { label, from: [x0, z0], yawRad, toM, startS } of wrongWay) {
        const name = `${profile.id} up ${label}`;
        const [dx, dz] = [-Math.sin(yawRad), -Math.cos(yawRad)];
        let goneM = 0, stopped = false;
        let forwardM = 0;
        const yawAtM: (number | undefined)[] = [];
        let reversingS = 0;
        const leaveS = 110;
        const run = runTraffic('alley', (atS, seen): LearnerState => {
          if (atS >= leaveS) return away(profile);
          const at: GroundPoint = [x0 + dx * goneM, z0 + dz * goneM];
          const traffic = boxOf(seen, CAR_ID);
          // Stops 3 m short of the car, bumper to bumper.
          if (traffic && Math.hypot(traffic.centerM[0] - at[0], traffic.centerM[2] - at[1]) < 7.6) stopped = true;
          const moving = atS > startS && !stopped && goneM < toM;
          if (moving) goneM += 1.5 / 120;
          return learnerAtPose(profile, x0 + dx * goneM, z0 + dz * goneM, yawRad, moving ? 1.5 : 0);
        }, 240, name, (atS, actors) => {
          const pose = actors.find(({ id, visible }) => id === CAR_ID && visible);
          if (pose === undefined || atS > leaveS) return;
          const key = Math.round(pose.strideM * 10);
          if (!pose.reversing) {
            forwardM = Math.max(forwardM, pose.strideM);
            yawAtM[key] ??= pose.yawRad;
            return;
          }
          reversingS += 1 / 120;
          // It faces the way it came in, give or take the 10 cm it may be off the same spot.
          const turnRad = pose.yawRad - (yawAtM[key] ?? pose.yawRad);
          expect(Math.abs(Math.atan2(Math.sin(turnRad), Math.cos(turnRad))), `${name} at ${atS.toFixed(2)} s`)
            .toBeLessThan(0.15);
        });
        expect(forwardM, `${name}: the car came in`).toBeGreaterThan(15);
        expect(reversingS, name).toBeGreaterThan(5);
        // `runTraffic` fails when a car vanishes anywhere but at its hidden start or end.
        expect(run.wentBackAtS.get(CAR_ID)!.length, name).toBeGreaterThanOrEqual(1);
        expect(run.finishedAtS.get(CAR_ID)!.filter((atS) => atS > leaveS).length, `${name}: flows again`)
          .toBeGreaterThanOrEqual(1);
      }
      // Stopped near the top of lane C before the car comes, which waits round the corner from it.
      for (const z of [-3, -5, -8]) {
        const name = `${profile.id} in lane C at z = ${z}`;
        const run = runTraffic('alley', () => learnerAtPose(profile, 12.3, z, BACK), 90, name);
        expect(run.wentBackAtS.get(CAR_ID), name).toHaveLength(1);
        expect(run.longestStop.get(CAR_ID)!.forS, name).toBeLessThan(5);
      }
    }
  }, 60_000);

  // A learner standing there for five minutes, then gone for five: nothing overlaps or touches it (see
  // `runTraffic`), and the car that waited for it gets going.
  const stands: readonly Stand[] = [
    ['away', 0, 300, 0],
    ['at the start', alleyLayout.spawn.x, alleyLayout.spawn.z, alleyLayout.spawn.yawRad],
    ['in lane A', -12, 5, 0], ['in lane A, facing back', -12, 5, BACK],
    ['in the cross lane', 0, -2, EAST], ['in the cross lane, facing west', 0, -2, WEST],
    ['in lane C', 12.3, -12, 0], ['in lane C, facing back', 12.3, -12, BACK],
    ['in the bay', 8.6, 0.9, EAST],
    ['in the gateway, nose to the car', -12, -6.5, 0],
    ['at the turn', -12, -2.5, 0], ['short of the turn', -12, -1, 0],
  ];
  it('never overlaps two actors, nor jams, over 600 s: learner away, at the start, in each lane both ways, in the bay, in the car\'s way in', () => {
    for (const profile of casesNow(vehicles, ({ id }) => id === 'sedan')) {
      for (const stand of casesNow(stands, ([name]) => name === 'at the turn' || name.startsWith('in the gateway'))) {
        const [label] = stand;
        const name = `${profile.id} ${label}`;
        const run = runStand('alley', profile, stand);
        for (const { actor, periodS } of entries) {
          expect(run.finishedAtS.get(actor.id)!.filter((atS) => atS > 300).length, `${name}: ${actor.id} gets there`)
            .toBeGreaterThanOrEqual(Math.floor(300 / periodS) - 1);
        }
        // With nobody held up by the learner the timetable never has all four out at once.
        if (['away', 'at the start', 'in the bay'].includes(label)) expect(run.peak, name).toBe(3);
        // Clear of the car's way it never waits at all.
        if (['away', 'at the start', 'in the bay'].includes(label) || label.startsWith('in lane A')) {
          expect(run.longestStop.get(CAR_ID)!.forS, name).toBeLessThan(0.1);
          expect(run.finishedAtS.get(CAR_ID), name).toHaveLength(10);
        }
        // Stopped where it may be about to turn the corner, the car waits at its line for as long as it stays.
        if (label.endsWith('the turn')) {
          expect(run.longestStop.get(CAR_ID)!.forS, name).toBeGreaterThan(280);
          expect(run.finishedAtS.get(CAR_ID)![0], name).toBeGreaterThan(300);
          expect(run.wentBackAtS.get(CAR_ID), name).toEqual([]);
        }
        // Nose to nose in the gateway it backs out every time.
        if (label.startsWith('in the gateway')) {
          expect(run.longestStop.get(CAR_ID)!.forS, name).toBeLessThan(5);
          expect(run.wentBackAtS.get(CAR_ID), name).toHaveLength(5);
        }
      }
      // Let go just as `ped-alley-east` sets out (65 s), the car meets it on its way across the lane,
      // or a walker held in the lane does: only their own yielding keeps them apart.
      for (const [x, z, yawRad] of [[-12, -6.5, BACK], [-11.5, -2.5, 0], [0, -2, WEST]] as const) {
        for (let leaveS = 58; leaveS <= 68; leaveS += everyCase ? 2 : 10) {
          runTraffic('alley', (atS) => (atS < leaveS ? learnerAtPose(profile, x, z, yawRad) : away(profile)),
            leaveS + 20, `${profile.id} at (${x}, ${z}) until ${leaveS} s`);
        }
      }
    }
  }, 60_000);

  it('labels every solid and prop, and the old ids alley-end-a and alley-gate-c', () => {
    const summary: AttemptSummary = {
      stageId: 5, vehicleId: 'sedan', outcome: 'fail', failureReason: 'collision', obstacleId: null,
      elapsedSimulationS: 1, closestSampledClearanceM: 0, peakSpeedMps: 1, directionChanges: 0, curbTouches: 0,
      nearMisses: [], observations: [], acknowledgedStepIds: [], usedAids: [],
    };
    const label = (obstacleId: string) =>
      summaryRows({ ...summary, obstacleId }).find(([name]) => name === messages.historyObstacle)![1];
    for (const { id, kind, boundary } of collidersForEnvironment('alley')) {
      if (kind === 'ground') continue;
      expect(label(id), id).not.toBe(messages.historyObstacleGeneric);
      if (boundary) expect(label(id), id).toBe('Hết khu vực lái');
    }
    for (const id of ['alley-end-a', 'alley-gate-c', 'alley-end-x', 'alley-gate-a']) {
      expect(label(id), id).toBe(messages.obstacleWall);
    }
  });
});
