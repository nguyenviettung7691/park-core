import { describe, expect, it } from 'vitest';
import type { Vec3Data, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { DT } from '../actor-schedules-test-utils';
import { stepActors, type LearnerState } from '../actors';
import {
  A_X, atStart, B_X, carsAt, DOWN_X, entries, L0, l1Car, learnerAtAxle, learnerOn, NORTH,
  runCarpark, SOUTH, tour, TOUR_ID, tourIndex, WEST,
} from './carpark-traffic-test-utils';
import { manoeuvre, turningRadius, type AxlePose } from './layout-test-utils';
import { away } from './traffic-test-utils';
import { casesNow, everyCase } from '../sweep-test-utils';

const { sedan, cuv } = profiles;
const vehicles = Object.values(profiles);
const each = vehicles.map((profile) => [profile.id, profile] as const);
const lengthM = ({ path }: typeof tour) =>
  path.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - path[i]![0], z - path[i]![1]), 0);

describe('car park cars and a learner on another deck', () => {
  it('takes no notice of a learner on the deck above or below, at any point of either route', () => {
    const noticed: string[] = [];
    let passed = 0;
    const apartM = everyCase ? 4 : 12;
    for (const [k, actor] of [tour, l1Car].entries()) {
      let travelledM = 0, segment = 0;
      for (let atM = 4; atM < lengthM(actor) - 4; atM += apartM) {
        for (;;) {
          const [[x0, z0], [x1, z1]] = [actor.path[segment]!, actor.path[segment + 1]!];
          const spanM = Math.hypot(x1 - x0, z1 - z0);
          if (travelledM + spanM >= atM) break;
          travelledM += spanM;
          segment += 1;
        }
        const [[x0, z0], [x1, z1]] = [actor.path[segment]!, actor.path[segment + 1]!];
        const t = (atM - travelledM) / Math.hypot(x1 - x0, z1 - z0);
        const [x, z] = [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
        const y = actor.pathY![segment]! + (actor.pathY![segment + 1]! - actor.pathY![segment]!) * t;
        /** The learner over the car's line, `upM` from the floor there, whatever stands there. */
        const at = (upM: number): LearnerState => {
          const flat = learnerOn(sedan, B_X, L0, 0, Math.atan2(-(x1 - x0), -(z1 - z0)));
          return { ...flat, footprint: flat.footprint.map(([px, py, pz]): Vec3Data => [px - B_X + x, py + y + upM, pz + z]) };
        };
        const drive = (learner: LearnerState) => {
          // The other car is out of its way: on L0, or across L1.
          let state = carsAt(k === 0 ? atM - 4 : 0, k === 1 ? atM - 4 : x < 2 ? 52 : 0);
          let felt = 0;
          for (let i = 0; i < 2 / DT; i += 1) {
            const result = stepActors(state, learner, DT);
            state = result.state;
            if (result.contactId !== null || result.nearMissIds.length > 0) felt += 1;
          }
          return { felt, distanceM: state.cursors[k]!.distanceM };
        };
        const alone = drive(away(sedan)).distanceM;
        for (const upM of [-2.8, 2.8]) {
          if (y + upM < -0.1 || y + upM > 5.7) continue;
          const { felt, distanceM } = drive(at(upM));
          passed += 1;
          if (felt > 0 || distanceM !== alone) noticed.push(`${actor.id} at ${atM} m, ${upM} m up: ${felt} ${distanceM - alone}`);
        }
        // On its own deck it does.
        if (drive(at(0)).distanceM >= alone) expect.fail(`${actor.id} drives through a learner at ${atM} m`);
      }
    }
    expect(passed).toBeGreaterThan(everyCase ? 120 : 40);
    expect(noticed).toEqual([]);
  }, 60_000);
});

describe('car park traffic and a learner at the start', () => {
  it.each(casesNow(each, ([id]) => id === 'cuv'))('flows with a %s at the start: the tour finishes in each of its periods', (_id, profile) => {
    const { startS, periodS } = entries[tourIndex]!;
    const learner = atStart(profile);
    const seconds = startS + 3 * periodS;
    const { finishedAtS, longestStop, lapsAtS } = runCarpark(() => learner, seconds, `${profile.id} at the start`);
    expect(finishedAtS.get(TOUR_ID)!.map((atS) => Math.floor((atS - startS) / periodS))).toEqual([0, 1, 2]);
    expect(longestStop.get(TOUR_ID)!.forS).toBeLessThan(20);
    expect(lapsAtS.length).toBeGreaterThanOrEqual(10);
  }, 60_000);
});

describe('car park tour car and a learner coming off the east ramp on L0', () => {
  const [lineM, clearM] = tour.giveWayM!;
  /** Down the ramp, right into the south aisle and right again up aisle B. */
  const posesOf = (profile: VehicleProfile): readonly AxlePose[] => {
    const r = turningRadius(profile);
    const [x, z, shortRad, betweenM] = profile.id === 'sedan' ? [20.68, 15.2, 0.16, 2.8] : [20.82, 15.3, 0.16, 3.2];
    return manoeuvre(profile, { rear: [x, z - 14], heading: [0, 1] }, [['straight', 14], ['right', r * (Math.PI / 2 - shortRad)],
      ['straight', betweenM], ['right', r * (Math.PI / 2 + shortRad)], ['straight', 10]]);
  };
  const drive = (profile: VehicleProfile, speedMps: number, fromS: number): 'went' | 'waited' | 'contact' | 'never clear' => {
    const poses = posesOf(profile);
    let state = carsAt(lineM - 14, 40), stopped = false;
    for (let i = 1; i <= 60 / DT; i += 1) {
      const at = Math.round((i * DT - fromS) * speedMps / 0.05);
      const pose = poses[Math.max(0, at)];
      const learner = pose === undefined ? away(profile)
        : learnerAtAxle(profile, pose, pose.rear[1] < 11 && pose.heading[1] > 0.9 ? Math.max(0, (11.2 - pose.rear[1]) / 8) : 0, at < 0 ? 0 : speedMps);
      const result = stepActors(state, learner, DT);
      state = result.state;
      if (result.contactId !== null) return 'contact';
      const { distanceM, speedMps: carMps } = state.cursors[0]!;
      stopped ||= carMps === 0;
      if (distanceM > clearM + 3) return stopped ? 'waited' : 'went';
    }
    return 'never clear';
  };

  it.each(each)('gives way on L0 to a learner coming off the east ramp towards aisle B: %s', (_id, profile) => {
    for (const speedMps of [1.5, 2.5]) {
      const outcomes: string[] = [];
      for (let fromS = -14; fromS <= 12; fromS += everyCase ? 0.5 : 3) outcomes.push(drive(profile, speedMps, fromS));
      expect(outcomes, `at ${speedMps} m/s`).not.toContain('contact');
      expect(outcomes, `at ${speedMps} m/s`).not.toContain('never clear');
      expect(outcomes.filter((outcome) => outcome === 'waited').length, `at ${speedMps} m/s`).toBeGreaterThan(everyCase ? 3 : 0);
      expect(outcomes, `at ${speedMps} m/s`).toContain('went');
    }
  }, 60_000);

  it('waits outside the building for one standing where it joins aisle B, and not for one at the start or on the ramp', () => {
    for (const [name, learner, waits] of [
      ['in the south aisle', learnerOn(sedan, B_X, L0, 19.6, WEST), true],
      ['in aisle B', learnerOn(cuv, B_X, L0, 16, NORTH), true],
      ['at the start', atStart(sedan), false],
      ['on the ramp', learnerOn(sedan, DOWN_X, 1, 3, SOUTH), false],
      ['going the other way in aisle A', learnerOn(sedan, A_X, L0, 0, SOUTH), false],
    ] as const) {
      let state = carsAt(lineM - 14, 40);
      for (let i = 0; i < 20 / DT; i += 1) {
        const result = stepActors(state, learner, DT);
        state = result.state;
        expect(result.contactId, name).toBeNull();
      }
      const { distanceM, speedMps } = state.cursors[0]!;
      if (waits) {
        expect(speedMps, name).toBe(0);
        expect(distanceM, name).toBeLessThan(lineM);
        expect(distanceM, name).toBeGreaterThan(lineM - 1);
      } else expect(distanceM, name).toBeGreaterThan(clearM);
    }
  });
});
