import { describe, expect, it } from 'vitest';
import type { VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon, DT } from '../actor-schedules-test-utils';
import type { ActorBox, LearnerState } from '../actors';
import { basement } from './basement';
import {
  AWAY, driveTimeS, expectAllOut, learnerAtAxle, learnerOnFloor, longCar, onceEach, shortCar, simulate,
} from './basement-traffic-test-utils';
import { manoeuvre, polygonGapM, turningRadius, type AxlePose } from './layout-test-utils';

const byVehicle = Object.values(profiles).map((profile) => [profile.id, profile] as const);
const { upLineX, downLineX, topLineZ, eastLineX, southLineZ } = basement;

describe('basement traffic and a learner on the ramps', () => {
  it.each(byVehicle)('waits on both ramps behind a stopped %s, then finishes once the learner leaves',
    (_id, profile) => {
      for (const [name, x, yawRad] of [['up', upLineX, 0], ['down', downLineX, Math.PI]] as const) {
        const ahead = name === 'up' ? -1 : 1;
        // Part-way up or down: the first car behind it stops on the slope.
        const learner = learnerOnFloor(profile, x, -12, yawRad);
        const label = `${name} ramp`;
        const LEAVES_AT_S = 130;
        /** Where the first car stood from when it stopped. */
        const stood: ActorBox[] = [];
        const run = simulate(onceEach([[shortCar, 0], [longCar, 20]]),
          (atS) => (atS < LEAVES_AT_S ? learner : AWAY), 400, label, {
            once: true,
            visit: (atS, boxes) => {
              const first = boxes.find(({ id }) => id === shortCar.id);
              if (first !== undefined && atS > 90 && atS < LEAVES_AT_S) stood.push(first);
            },
          });
        const [first] = stood;
        expect(first, label).toBeDefined();
        expect((learner.footprint[0]![2] - first!.centerM[2]) * ahead, `${label}: behind it`).toBeGreaterThan(0);
        const gapM = polygonGapM(learner.footprint, boxPolygon(first!));
        expect(gapM, label).toBeGreaterThan(0.5);
        expect(gapM, label).toBeLessThan(3);
        expect(Math.abs(first!.pitchRad ?? 0), `${label}: on the slope`).toBeCloseTo(Math.atan(1 / 8), 6);
        // It neither rolls back nor creeps.
        for (const box of stood) expect(box.centerM, label).toEqual(first!.centerM);
        expectAllOut(run, label);
      }
    }, 60_000);

  /**
   * Drives `poses` forwards at `speedMps` until 2.5 m from a car (or the end), stands for
   * `standS`, and reverses the whole way back.
   */
  function thereAndBack(profile: VehicleProfile, poses: readonly AxlePose[], fromS: number, speedMps: number,
    standS: number) {
    let alongM = 0, metAtS: number | null = null;
    const learnerAt = (atS: number, seen: readonly ActorBox[]): LearnerState => {
      const pose = () => poses[Math.min(poses.length - 1, Math.round(alongM / 0.05))]!;
      if (atS < fromS) return learnerAtAxle(profile, pose(), 0);
      if (metAtS === null) {
        const here = learnerAtAxle(profile, pose(), speedMps);
        if (seen.some((box) => polygonGapM(here.footprint, boxPolygon(box)) < 2.5)) metAtS = atS;
        else {
          alongM = Math.min(alongM + speedMps * DT, (poses.length - 1) * 0.05);
          return here;
        }
      }
      if (atS < metAtS + standS || alongM === 0) return learnerAtAxle(profile, pose(), 0);
      alongM = Math.max(0, alongM - DT);
      return learnerAtAxle(profile, pose(), -1);
    };
    return { learnerAt, metAtS: () => metAtS };
  }

  it.each(byVehicle)('waits face to face with a %s coming the wrong way down each ramp, and carries on when it backs off',
    (_id, profile) => {
      const r = turningRadius(profile), quarter = r * Math.PI / 2;
      const ways = {
        // From the top lane down the ramp up.
        up: manoeuvre(profile, { rear: [-5, topLineZ], heading: [-1, 0] },
          [['straight', -5 - (upLineX + r)], ['left', quarter], ['straight', 30]]),
        // From the east aisle up the ramp down.
        down: manoeuvre(profile, { rear: [eastLineX, 2], heading: [0, 1] },
          [['straight', southLineZ - r - 2], ['left', quarter], ['straight', downLineX - eastLineX - 2 * r],
            ['left', quarter], ['straight', 30]]),
      };
      for (const [name, poses] of Object.entries(ways)) {
        // The two set off at different times, so that they meet all along the ramp.
        let onSlope = 0;
        for (const [fromS, carS] of name === 'up' ? [[22, 1], [26, 1], [30, 1], [34, 1]] as const
          : [[0, 4], [0, 7], [0, 10], [0, 13]] as const) {
          const label = `${name} ramp from ${fromS} s, car from ${carS} s`;
          const { learnerAt, metAtS } = thereAndBack(profile, poses, fromS, 1.5, 20);
          let whileStanding: ActorBox | undefined;
          const run = simulate(onceEach([[shortCar, carS]]), learnerAt, 400, label, {
            once: true,
            visit: (atS, [box]) => {
              const met = metAtS();
              if (met === null || atS < met + 5 || atS >= met + 20) return;
              // It stands still, face to face, for as long as the learner does.
              whileStanding ??= box;
              if (box?.centerM[2] !== whileStanding?.centerM[2]) expect.fail(`${label}: moves at ${atS} s`);
            },
          });
          expect(whileStanding, label).toBeDefined();
          if (Math.abs(whileStanding!.pitchRad ?? 0) > 0.12) onSlope += 1;
          expectAllOut(run, label);
        }
        expect(onSlope, `${name} ramp: meets on the slope`).toBeGreaterThanOrEqual(2);
      }
    }, 60_000);

  it.each(byVehicle)('brakes for a %s that pulls out of the top lane into its path 6 m ahead or more, without contact',
    (_id, profile) => {
      const r = turningRadius(profile);
      const halfCarM = shortCar.halfExtentsM[2];
      const laneEdgeX = downLineX - shortCar.halfExtentsM[0];
      const poses = manoeuvre(profile, { rear: [5, topLineZ], heading: [1, 0] },
        [['straight', downLineX - r - 5], ['right', r * Math.PI / 2], ['straight', 24]]);
      const outlines = poses.map((pose) => learnerAtAxle(profile, pose, 0).footprint);
      // It waits with its nose at the edge of the cars' way.
      const entry = outlines.findIndex((outline) => outline.some(([x]) => x > laneEdgeX)) - 1;
      const nearZ = Math.min(...outlines.slice(entry).flatMap((outline) =>
        outline.filter(([x]) => x > laneEdgeX - 0.3).map(([, , z]) => z)));
      // The car's way there: along the street, a 5 m corner, then straight down the lane.
      const straightFromZ = basement.streetLineZ + 5;
      let toCornerEndM = 0;
      for (let i = 1; i < shortCar.path.length; i += 1) {
        const [from, to] = [shortCar.path[i - 1]!, shortCar.path[i]!];
        toCornerEndM += Math.hypot(to[0] - from[0], to[1] - from[1]);
        if (Math.abs(to[0] - downLineX) < 1e-6) break;
      }
      const entryM = toCornerEndM + nearZ - straightFromZ;
      for (const gapM of [6, 7, 8, 10, 14]) {
        // The front of the car is this far short of the learner when it pulls out.
        const outAtS = driveTimeS(shortCar, entryM - gapM - halfCarM);
        for (const speedMps of [1, 2, 4]) {
          const label = `${gapM} m ahead at ${speedMps} m/s`;
          let slowestM = Infinity, before: ActorBox | undefined;
          const run = simulate(onceEach([[shortCar, 0]]), (atS) => {
            const at = entry + Math.floor(Math.max(0, atS - outAtS) * speedMps / 0.05);
            return at >= poses.length ? AWAY : learnerAtAxle(profile, poses[at]!, atS > outAtS ? speedMps : 0);
          }, 150, label, {
            once: true,
            visit: (atS, [box]) => {
              if (box !== undefined && before !== undefined && atS > outAtS) {
                slowestM = Math.min(slowestM, Math.hypot(...box.centerM.map((m, k) => m - before!.centerM[k]!)));
              }
              before = box;
            },
          });
          if (speedMps < 4) expect(slowestM / DT, `${label}: brakes`).toBeLessThan(shortCar.cruiseMps * 0.8);
          expectAllOut(run, label);
        }
      }
    }, 60_000);
});
