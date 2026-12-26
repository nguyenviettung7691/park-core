import { describe, expect, it } from 'vitest';
import type { GroundPoint, Vec3Data, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { boxPolygon } from '../actor-schedules-test-utils';
import type { ActorBox, ActorWorldState, LearnerState } from '../actors';
import { polygonsOverlap } from '../footprint';
import { manoeuvre, turningRadius, yawOf } from './layout-test-utils';
import { away, boxOf, learnerAtPose, learnerOnAxle, runTraffic } from './traffic-test-utils';
import { twoWayLayout } from './twoWay';
import { casesNow, everyCase } from '../sweep-test-utils';

const vehicles = Object.values(profiles);
const EAST_ID = 'car-two-way-east', WEST_ID = 'car-two-way-west';
/** Yaw of a car heading -X. */
const WEST = Math.PI / 2;
const { spawn, parkingSpots } = twoWayLayout;
const drivingRoute = twoWayLayout.route.map(([x, z]): GroundPoint => [x, z]);
/** Where the car heading -X is beside the parked row, or too near it for a learner coming out. */
const LINE_X = 23.5, PAST_ROW_X = -18.3;

/** A learner at a standstill at the first of `points` until setOffS, then driving along them; gone at the end. */
function driveAlong(profile: VehicleProfile, points: readonly GroundPoint[], speedMps: number, setOffS: number,
  waits: (learner: LearnerState, x: number, seen: readonly ActorBox[]) => boolean = () => false) {
  const starts = [0];
  points.slice(1).forEach(([x, z], i) => starts.push(starts[i]! + Math.hypot(x - points[i]![0], z - points[i]![1])));
  let goneM = 0;
  return (atS: number, seen: readonly ActorBox[]): LearnerState => {
    if (goneM >= starts.at(-1)!) return away(profile);
    const segment = starts.findIndex((_, i) => goneM < starts[i + 1]!);
    const [from, to] = [points[segment]!, points[segment + 1]!];
    const t = (goneM - starts[segment]!) / (starts[segment + 1]! - starts[segment]!);
    const [x, z] = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    const moving = learnerAtPose(profile, x, z, yawOf(from, to), speedMps);
    if (atS < setOffS || waits(moving, x, seen)) return learnerAtPose(profile, x, z, yawOf(from, to));
    goneM += speedMps / 120;
    return moving;
  };
}

/** Rear-axle poses 5 cm apart out of a gap in one move and on along the row: the reverse of parking in it (`twoWay.sweep.test.ts`). */
function outOfGap(profile: VehicleProfile, gapX: number) {
  const r = turningRadius(profile), endZ = 1.9;
  const theta = Math.acos(1 - endZ / (2 * r));
  const rearX = gapX - 0.75 - (profile.wheelbaseM + profile.frontOverhangM - profile.rearOverhangM) / 2;
  return manoeuvre(profile, { rear: [rearX, endZ], heading: [1, 0] },
    [['left', r * theta], ['right', r * theta], ['straight', 18 - rearX - 2 * r * Math.sin(theta)]]);
}

describe('two-way street traffic and a learner on the move', () => {
  it('holds the car heading -X at x = 23.5 or beyond for a learner beside the row or pulling out along it', () => {
    /** Runs a learner, checking the car stays behind its line while the learner is beside the row. */
    const holds = (name: string, seconds: number, learnerAt: Parameters<typeof runTraffic>[1],
      besideRow: (learner: LearnerState) => boolean) => {
      let waitedS = 0;
      const run = runTraffic('two-way', learnerAt, seconds, name, (atS, actors, learner) => {
        const car = actors.find(({ id, visible }) => id === WEST_ID && visible);
        if (car === undefined || !besideRow(learner)) return;
        if (car.positionM[0] < 29 && car.positionM[0] > PAST_ROW_X) {
          if (car.positionM[0] < LINE_X) expect.fail(`${name}: at x = ${car.positionM[0]} at ${atS.toFixed(2)} s`);
          if (car.braking) waitedS += 1 / 120;
        }
      });
      expect(waitedS, name).toBeGreaterThan(1);
      expect(run.wentBackAtS.get(WEST_ID), name).toEqual([]);
      expect(run.finishedAtS.get(WEST_ID)!.length, `${name}: goes on`).toBeGreaterThan(0);
    };
    /** In the way of the car: some of the body over its side of the road. */
    const over = ({ footprint }: LearnerState) => footprint.some(([x, , z]) => x < LINE_X && x > PAST_ROW_X && z < -0.75);
    for (const profile of casesNow(vehicles, ({ id }) => id === 'cuv')) {
      // Standing beside the row, then on out of it past the waiting car.
      for (const x of [-12, 0, 14]) {
        const from = drivingRoute.filter(([routeX]) => routeX > x);
        holds(`${profile.id} beside the row at x = ${x}`, 80,
          driveAlong(profile, [[x, 0], ...from], 3, 40), over);
      }
      // From the start, on its way into the row as the car comes to its line.
      holds(`${profile.id} from the start`, 60, driveAlong(profile, drivingRoute, 4, 20.5), (learner) =>
        over(learner) || (learner.signedSpeedMps > 0 && learner.footprint.every(([x]) => x < 0)));
      // Out of each gap in one move.
      for (const [i, spot] of casesNow([...parkingSpots.entries()], ([gap]) => gap === 0)) {
        const poses = outOfGap(profile, spot.centerM[0]);
        const speedMps = 1.5, setOffS = 21;
        holds(`${profile.id} out of gap ${i + 1}`, 60, (atS) => {
          const pose = poses[Math.max(0, Math.floor((atS - setOffS) * speedMps / 0.05))];
          return pose === undefined ? away(profile) : learnerOnAxle(profile, pose, atS < setOffS ? 0 : speedMps);
        }, over);
      }
    }
  }, 60_000);

  it('holds the car heading +X short of the row for a learner moving into or out of a gap, or sticking out of one', () => {
    const LINE_EAST_X = -20.5, GAP_EDGE_Z = 0.58, SPEED_MPS = 1.5, SET_OFF_S = 6;
    const outside = ({ footprint }: LearnerState) => footprint.some(([, , z]) => z < GAP_EDGE_Z);
    for (const profile of casesNow(vehicles, ({ id }) => id === 'sedan')) {
      for (const [i, spot] of casesNow([...parkingSpots.entries()], ([gap]) => gap === 0)) {
        const poses = outOfGap(profile, spot.centerM[0]);
        const step = (atS: number) => Math.max(0, Math.floor((atS - SET_OFF_S) * SPEED_MPS / 0.05));
        // On the road beside the car ahead, where a reverse park starts.
        const besideM = poses.findIndex(({ rear }) => rear[1] < 0.01);
        const out = poses.findIndex((pose) => learnerOnAxle(profile, pose, 0).footprint.some(([, , z]) => z < 0.2));
        const cases: Readonly<Record<string, Parameters<typeof runTraffic>[1]>> = {
          'out of': (atS) => {
            const pose = poses[step(atS)];
            return pose === undefined ? away(profile) : learnerOnAxle(profile, pose, atS < SET_OFF_S ? 0 : SPEED_MPS);
          },
          into: (atS) => {
            const at = Math.max(0, besideM - step(atS));
            const moving = atS >= SET_OFF_S && at > 0;
            return { ...learnerOnAxle(profile, poses[at]!, moving ? -SPEED_MPS : 0), gear: 'R' };
          },
          'sticking out of': () => learnerOnAxle(profile, poses[out]!, 0),
        };
        for (const [how, learnerAt] of Object.entries(cases)) {
          const name = `${profile.id} ${how} gap ${i + 1}`;
          let waitedS = 0, lastX = Infinity;
          const run = runTraffic('two-way', learnerAt, 60, name, (atS, actors, learner) => {
            const car = actors.find(({ id, visible }) => id === EAST_ID && visible);
            if (car === undefined || learner.footprint[0]![2] > 100 || !outside(learner)) return;
            if (car.positionM[0] > LINE_EAST_X && car.positionM[0] < 16) {
              expect.fail(`${name}: at x = ${car.positionM[0].toFixed(2)} at ${atS.toFixed(2)} s`);
            }
            if (car.positionM[0] === lastX) waitedS += 1 / 120;
            [lastX] = car.positionM;
          });
          expect(waitedS, name).toBeGreaterThan(1);
          expect(run.finishedAtS.get(EAST_ID)!.length > 0, `${name}: goes on`).toBe(how !== 'sticking out of');
          // Held there it is in nobody's way.
          expect(run.finishedAtS.get(WEST_ID)!.length, `${name}: the other car`).toBeGreaterThan(0);
        }
      }
    }
  }, 60_000);

  it('reverses the car heading -X out when both are already beside the row', () => {
    for (const profile of casesNow(vehicles, ({ id }) => id === 'cuv')) {
      // It sets off just as the car passes its line, and stops 3 m short of it, bumper to bumper.
      let met = false, metX = 0;
      let reversingS = 0, reversedToX = 0;
      let setOff = false;
      const leaveS = 80;
      const drive = driveAlong(profile, drivingRoute, 3, 0, (learner, x, seen) => {
        const car = boxOf(seen, WEST_ID);
        if (car !== undefined && car.centerM[0] < LINE_X) setOff = true;
        if (car !== undefined && Math.abs(car.centerM[0] - x) < 7.6) met = true;
        if (met && metX === 0) metX = x;
        return !setOff || met;
      });
      const run = runTraffic('two-way', (atS, seen) => (atS < leaveS ? drive(atS, seen) : away(profile)), 150,
        profile.id, (_atS, actors) => {
          const car = actors.find(({ id, visible }) => id === WEST_ID && visible);
          if (car?.reversing !== true) return;
          reversingS += 1 / 120;
          reversedToX = Math.max(reversedToX, car.positionM[0]);
          // Tail first: it still faces -X on the street, and +Z in the cross street.
          if (car.positionM[0] < 29.5) expect(Math.abs(car.yawRad - WEST), profile.id).toBeLessThan(1e-9);
        });
      expect(metX, `${profile.id} met it beside the row`).toBeGreaterThan(-15);
      expect(metX, `${profile.id} met it beside the row`).toBeLessThan(16);
      expect(reversingS, profile.id).toBeGreaterThan(5);
      expect(reversedToX, profile.id).toBeCloseTo(35.5, 1);
      expect(run.wentBackAtS.get(WEST_ID)!.length, profile.id).toBeGreaterThanOrEqual(1);
      expect(run.finishedAtS.get(WEST_ID)!.some((atS) => atS > leaveS), `${profile.id}: flows again`).toBe(true);
    }
  }, 60_000);

  it('starts no car behind a learner at the start, and none appears when that learner sets off at any moment', () => {
    const PERIOD_S = 120;
    for (const profile of casesNow(vehicles, ({ id }) => id === 'sedan')) {
      const atStart = learnerAtPose(profile, spawn.x, spawn.z, spawn.yawRad);
      const states: ActorWorldState[] = [];
      const parked = runTraffic('two-way', () => ({ ...atStart }), PERIOD_S, `${profile.id} at the start`,
        (atS, _actors, _learner, state) => {
          if (Math.abs(atS - Math.round(atS)) < 1e-6) states.push(state);
        });
      expect(parked.startedAtS.get(EAST_ID), profile.id).toEqual([]);
      expect(states).toHaveLength(PERIOD_S);
      states.forEach((state, i) => {
        if (!everyCase && i % 30 !== 0) return;
        const setOffS = i + 1;
        const name = `${profile.id} setting off at ${setOffS} s`;
        // It looks where it goes: it lets walkers cross, and an oncoming car that is beside the row out.
        const drive = driveAlong(profile, drivingRoute, 4, 0, (learner, x, seen) => {
          const [dx, dz] = [-Math.sin(learner.headingRad), -Math.cos(learner.headingRad)];
          const ahead = learner.footprint.map(([fx, y, fz]): Vec3Data => [fx + 3 * dx, y, fz + 3 * dz]);
          const oncoming = boxOf(seen, WEST_ID);
          return (x > -21 && x < -19 && oncoming !== undefined && oncoming.centerM[0] < 24 && oncoming.centerM[0] > -19)
            || seen.some((box) => polygonsOverlap(boxPolygon(box), ahead));
        });
        let clearedAtS = Infinity, leftAtS = Infinity;
        const run = runTraffic('two-way', drive, 40, name, (atS, _actors, learner) => {
          if (clearedAtS === Infinity && learner.footprint.every(([x]) => x > -18)) clearedAtS = atS;
          if (learner.footprint[0]![2] > 100) leftAtS = atS;
          return leftAtS < Infinity;
        }, state);
        // `hides both ends` covers where it starts; it does so only once the learner is well on its way.
        const [first] = run.startedAtS.get(EAST_ID)!;
        expect(first, name).toBeGreaterThanOrEqual(clearedAtS - 0.02);
        expect(leftAtS, `${name}: drives right through`).toBeLessThan(Infinity);
      });
    }
  }, 60_000);
});
