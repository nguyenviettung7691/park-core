import { describe, expect, it } from 'vitest';
import type { ActorDefinition, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { DT } from '../actor-schedules-test-utils';
import {
  actorBoxes, createActorWorld, stepActors, type ActorBox, type ActorWorldState, type LearnerState,
} from '../actors';
import { basement, basementLayout } from './basement';
import {
  AWAY, crossCar, garageCars, learnerAtAxle, learnerAtSpawn, learnerOnFloor, longCar, onceEach,
} from './basement-traffic-test-utils';
import { manoeuvre, turningRadius, type AxlePose } from './layout-test-utils';
import { casesNow, everyCase } from '../sweep-test-utils';

const { downLineX, eastLineX, northLineZ, southLineZ } = basement;
const POSE_STEP_M = 0.05;

/** A car's give-way stretch on its route: where it waits, and where it has cleared the junctions. */
type Stretch = readonly [car: ActorDefinition, lineM: number, clearM: number];
const crossOut: Stretch = [crossCar, ...crossCar.giveWayM!];
const crossJoin: Stretch = [crossCar, ...crossCar.furtherGiveWays!.at(-1)!.stretchM];
const longJoin: Stretch = [longCar, ...longCar.giveWayM!];

interface Junction {
  /** The learner's way along the main lane, through the junction and on. */
  readonly poses: (profile: VehicleProfile) => readonly AxlePose[];
  /** The first of those poses at the junction. */
  readonly at: (pose: AxlePose) => boolean;
  /** The cars that come out of the side lane there. */
  readonly stretches: readonly Stretch[];
  /** Before cars gave way here, a learner who stopped for one met it or stood for good at times in this. */
  readonly stoppingS: readonly [from: number, to: number];
}

const junctions: Readonly<Record<string, Junction>> = {
  'east aisle by the cross aisle': {
    poses: (profile) => {
      const r = turningRadius(profile);
      return manoeuvre(profile, { rear: [-3, northLineZ], heading: [1, 0] },
        [['straight', eastLineX - r + 3], ['right', r * Math.PI / 2], ['straight', 10 - northLineZ - r]]);
    },
    at: ({ rear: [, z], heading: [, hz] }) => hz > 0.99 && z > -5,
    stretches: [crossOut],
    stoppingS: [1, 3],
  },
  'foot of the ramp down by the east aisle': {
    poses: (profile) => {
      const r = turningRadius(profile);
      return manoeuvre(profile, { rear: [downLineX, -8], heading: [0, 1] },
        [['straight', southLineZ - r + 8], ['right', r * Math.PI / 2], ['straight', downLineX - r + 5]]);
    },
    at: ({ rear: [x], heading: [hx] }) => hx < -0.99 && x < eastLineX + 3,
    stretches: [crossJoin, longJoin],
    stoppingS: [-1, 1.5],
  },
};
const cases = Object.entries(junctions).flatMap(([name, junction]) => Object.values(profiles)
  .map((profile) => [name, profile.id, junction, profile] as const));

/** The car alone, `beforeM` short of its line. The other routes are there for the learner to be on. */
function nearLine([car, lineM]: Stretch, beforeM: number, speedMps: number): ActorWorldState {
  const world = createActorWorld(onceEach(garageCars.map((each) => [each, 5000] as const)), 'realistic');
  return {
    ...world, cursors: world.cursors.map((cursor, i) => (garageCars[i] === car
      ? { ...cursor, activeSinceS: 0, cycle: 0, speedMps, distanceM: lineM - beforeM } : cursor)),
  };
}

/** Drives the car from cruising 14 m short of its line until it is clear. */
function driveOut(stretch: Stretch, learnerAt: (atS: number, seen: readonly ActorBox[]) => LearnerState):
'went' | 'waited' | 'contact' | 'never clear' {
  const [car, , clearM] = stretch;
  const i = garageCars.indexOf(car);
  let state = nearLine(stretch, 14, car.cruiseMps);
  let stopped = false;
  for (let step = 1; step <= 90 / DT; step += 1) {
    const result = stepActors(state, learnerAt(step * DT, actorBoxes(state)), DT);
    state = result.state;
    if (result.contactId !== null) return 'contact';
    const { speedMps, distanceM } = state.cursors[i]!;
    stopped ||= speedMps === 0;
    if (distanceM > clearM + 3) return stopped ? 'waited' : 'went';
  }
  return 'never clear';
}

describe('basement cars leaving a side lane, and a learner on the main lane', () => {
  // The learner is at the junction from 4 s before an unhindered car would be at its line to 8 s after.
  const APART_S = casesNow(Array.from({ length: 49 }, (_, k) => -4 + k * 0.25), (_, k) => k % 6 === 0);
  const startOf = ([car]: Stretch, poses: readonly AxlePose[], { at }: Junction, speedMps: number) =>
    14 / car.cruiseMps - poses.findIndex(at) * POSE_STEP_M / speedMps;

  it.each(cases)('never touch a learner passing at a steady 3 m/s: %s, %s', (_name, _id, junction, profile) => {
    const SPEED_MPS = 3;
    const poses = junction.poses(profile);
    for (const stretch of junction.stretches) {
      const outcomes: string[] = [];
      for (const apartS of APART_S) {
        const fromS = apartS + startOf(stretch, poses, junction, SPEED_MPS);
        outcomes.push(driveOut(stretch, (atS) => {
          const at = Math.round((atS - fromS) * SPEED_MPS / POSE_STEP_M);
          return at < 0 || at >= poses.length ? AWAY : learnerAtAxle(profile, poses[at]!, SPEED_MPS);
        }));
      }
      expect(outcomes, stretch[0].id).not.toContain('contact');
      expect(outcomes, stretch[0].id).not.toContain('never clear');
      expect(outcomes, stretch[0].id).toContain('waited');
    }
  }, 30_000);

  /**
   * Stops for any car up to 9.5 m ahead and within 2 m of its line, and carries on once it is gone:
   * never backs off or goes round.
   */
  function politeLearner(profile: VehicleProfile, poses: readonly AxlePose[], fromS: number) {
    const aheadM = profile.frontWeightFraction * profile.wheelbaseM;
    let alongM = 0, speedMps = 0;
    return (atS: number, seen: readonly ActorBox[]): LearnerState => {
      const pose = poses[Math.round(alongM / POSE_STEP_M)];
      if (atS < fromS || pose === undefined) return AWAY;
      const { rear: [x, z], heading: [hx, hz] } = pose;
      const blocked = seen.some(({ centerM }) => {
        const [dx, dz] = [centerM[0] - x - hx * aheadM, centerM[2] - z - hz * aheadM];
        const farM = dx * hx + dz * hz;
        return farM > 1 && farM < 9.5 + speedMps && Math.abs(dx * hz - dz * hx) < 2;
      });
      const topMps = Math.abs(hx) < 0.999 && Math.abs(hz) < 0.999 ? 2.2 : 3.3;
      speedMps = blocked ? Math.max(0, speedMps - 6 * DT)
        : speedMps > topMps ? speedMps - 2 * DT : speedMps + 1.5 * DT;
      alongM += speedMps * DT;
      return learnerAtAxle(profile, pose, speedMps);
    };
  }

  it.each(cases)('never stand waiting for a learner who stops for them: %s, %s', (_name, _id, junction, profile) => {
    const poses = junction.poses(profile);
    const [firstS, lastS] = junction.stoppingS;
    for (const stretch of junction.stretches) {
      const outcomes: string[] = [];
      for (let apartS = firstS; apartS <= lastS; apartS += everyCase ? 0.05 : 0.5) {
        const fromS = apartS + startOf(stretch, poses, junction, 2.8);
        const learnerAt = politeLearner(profile, poses, fromS);
        // On its way before the car comes near.
        for (let atS = fromS; atS < 0; atS += DT) learnerAt(atS, []);
        outcomes.push(driveOut(stretch, learnerAt));
      }
      expect(outcomes, stretch[0].id).not.toContain('never clear');
      expect(outcomes, stretch[0].id).not.toContain('contact');
    }
  }, 30_000);

  /** Whether a car just short of its line is still there after 15 s with the learner standing still. */
  function held(stretch: Stretch, learner: LearnerState): boolean {
    const [car, lineM, clearM] = stretch;
    const at = (world: ActorWorldState) => world.cursors[garageCars.indexOf(car)]!.distanceM;
    let state = nearLine(stretch, 1, 0);
    for (let step = 1; step <= 15 / DT && at(state) < clearM; step += 1) state = stepActors(state, learner, DT).state;
    // It is at its line or right through: never stopped half-way.
    if (at(state) >= lineM && at(state) < clearM) expect.fail(`${car.id} stops ${at(state) - lineM} m past its line`);
    return at(state) < lineM;
  }

  it.each(Object.values(profiles).map((profile) => [profile.id, profile] as const))(
    'wait at their line for a %s standing in the way out, not for one short of it, in a bay or at the spawn',
    (_id, profile) => {
      const south = (z: number) => learnerOnFloor(profile, eastLineX, z, Math.PI);
      const west = (x: number) => learnerOnFloor(profile, x, southLineZ, Math.PI / 2);
      // Wherever it stops on its way up to a junction, a car waits at its line or gets right through.
      for (const [stretches, stand, fromM, toM] of [
        [[crossOut], south, -7, 0], [[crossJoin, longJoin], (m: number) => west(-m), -18.5, -10],
      ] as const) {
        for (const stretch of stretches) {
          const waits: boolean[] = [];
          for (let m = fromM; m <= toM; m += everyCase ? 0.1 : 0.5) waits.push(held(stretch, stand(m)));
          expect(waits[0], `${stretch[0].id} goes`).toBe(false);
          expect(waits.at(-1), `${stretch[0].id} waits`).toBe(true);
          expect(waits.indexOf(true), stretch[0].id).toBe(waits.lastIndexOf(false) + 1);
        }
      }
      const elsewhere = [learnerAtSpawn(profile), ...basementLayout.parkingSpots.map(
        ({ centerM: [x, , z], headingRad }) => learnerOnFloor(profile, x, z, headingRad))];
      for (const learner of elsewhere) {
        for (const stretch of [crossOut, crossJoin, longJoin]) {
          expect(held(stretch, learner), `${stretch[0].id}, learner at ${learner.footprint[0]}`).toBe(false);
        }
      }
    }, 30_000);
});
