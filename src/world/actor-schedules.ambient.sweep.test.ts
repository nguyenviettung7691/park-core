import { describe, expect, it } from 'vitest';
import { profiles } from '../vehicle/profiles';
import { ambientSchedules, car, pedestrian, ROADSIDE_CAR_MPS, turnBackDetour } from './actor-schedules';
import {
  activeActorCount, actorBoxes, actorPoses, createActorWorld, stepActors, BLOCKED_WAIT_S,
  HELD_BY_LEARNER_MAX_S, MAX_AMBIENT_ACTIVE, sensorBoxes, type LearnerState,
} from './actors';
import { polygonsOverlap } from './footprint';
import {
  DT, vehicles, parked, boxPolygon, sandboxWorld, spawnLearner, poseLearner, turnBackLane, turnBackWorld,
} from './actor-schedules-test-utils';
import { casesNow } from './sweep-test-utils';

describe('actor schedules', () => {
  describe('ambient traffic', () => {
    it('ambient actors never overlap each other or a car parked at the spawn over a full cycle', () => {
      const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
      for (const profile of casesNow(vehicles, ({ id }) => id === 'sedan')) {
        for (const environmentId of ['garage', 'roadside'] as const) {
          const lcm = ambientSchedules[environmentId].map(({ periodS }) => periodS)
            .reduce((a, b) => (a * b) / gcd(a, b));
          const learner = spawnLearner(environmentId, profile);
          let state = sandboxWorld(environmentId);
          for (let i = 0; i < lcm / DT; i += 1) {
            const step = stepActors(state, { ...learner }, DT);
            state = step.state;
            // Contact stops a free drive (#116), so waiting at the spawn must stay safe.
            if (step.contactId !== null) {
              throw new Error(`${profile.id}/${environmentId} touched by ${step.contactId}`);
            }
            const boxes = actorBoxes(state);
            for (let a = 0; a < boxes.length; a += 1) {
              for (let b = a + 1; b < boxes.length; b += 1) {
                if (polygonsOverlap(boxPolygon(boxes[a]), boxPolygon(boxes[b]))) {
                  throw new Error(`${profile.id}/${environmentId} ${boxes[a].id}/${boxes[b].id}`
                    + ` overlap at ${(i * DT).toFixed(2)} s`);
                }
              }
            }
          }
        }
      }
    }, 60_000);

    it('at most MAX_AMBIENT_ACTIVE active at once over 240 s', () => {
      for (const environmentId of ['garage', 'roadside'] as const) {
        let state = sandboxWorld(environmentId);
        let peak = 0;
        for (let i = 0; i < 240 / DT; i += 1) {
          state = stepActors(state, { ...spawnLearner(environmentId) }, DT).state;
          peak = Math.max(peak, activeActorCount(state));
        }
        expect(peak, environmentId).toBeLessThanOrEqual(MAX_AMBIENT_ACTIVE);
        expect(peak, environmentId).toBeGreaterThanOrEqual(2);
      }
    });


    it('a learner parked at the right kerb never makes an ambient car vanish or alarm for long', () => {
      const CYCLE_S = 20;
      const NEAR_M = 6;
      for (const profile of casesNow(vehicles, ({ id }) => id === 'sedan')) {
        for (const x of [2.9, 2.0]) {
          let state = sandboxWorld('roadside');
          const lastAt = new Map<string, readonly [number, number]>();
          const sensorS = new Map<string, number>();
          const seconds = 100;
          for (let i = 0; i < seconds / DT; i += 1) {
            const learner = poseLearner(profile, x, 0);
            const before = state;
            const result = stepActors(state, learner, DT);
            state = result.state;
            if (result.contactId !== null) expect.fail(`${profile.id} x=${x}`);
            state.cursors.forEach((cursor, index) => {
              const id = state.schedule.entries[index].actor.id;
              if (cursor.finished && !before.cursors[index].finished
                && before.cursors[index].activeSinceS !== null) {
                const at = lastAt.get(id)!;
                expect(Math.hypot(at[0] - x, at[1]),
                  `${profile.id} x=${x} ${id} vanished near learner at ${(i * DT).toFixed(2)} s`)
                  .toBeGreaterThan(NEAR_M);
              }
            });
            actorBoxes(state).forEach((box) => lastAt.set(box.id, [box.centerM[0], box.centerM[2]]));
            sensorBoxes(state, learner)
              .filter((box) => box.id.startsWith('car-')
                && Math.hypot(box.centerM[0] - x, box.centerM[2]) <= NEAR_M)
              .forEach((box) => sensorS.set(box.id, (sensorS.get(box.id) ?? 0) + DT));
          }
          for (const [id, total] of sensorS) {
            expect(total, `${profile.id} x=${x} ${id} near-sensor time`)
              .toBeLessThanOrEqual((seconds / CYCLE_S) * (BLOCKED_WAIT_S + 1));
          }
        }
      }
    }, 60_000);

    /** A car that turns back from whoever holds it too long. */
    const holdRun = (seconds: number, learnerAt: (timeS: number) => LearnerState) => {
      const index = turnBackLane.findIndex(({ actor }) => actor.kind === 'car');
      let state = turnBackWorld();
      let heldAtS: number | null = null;
      let detourAtS: number | null = null;
      let contacts = 0;
      for (let i = 0; i < seconds / DT && detourAtS === null; i += 1) {
        const timeS = (i + 1) * DT;
        const result = stepActors(state, learnerAt(timeS), DT);
        state = result.state;
        if (result.contactId !== null) contacts += 1;
        const cursor = state.cursors[index];
        if (cursor.activeSinceS !== null && cursor.speedMps < 0.05) heldAtS ??= timeS;
        if (cursor.detour !== null) detourAtS = timeS;
      }
      return { heldAtS, detourAtS, contacts };
    };
    const moving = (learner: LearnerState, speed: number): LearnerState =>
      ({ ...learner, signedSpeedMps: speed, gear: 'D', parkingBrake: false });
    /** Triangle wave between 0 and 2 * amplitude at the given speed. */
    const rock = (timeS: number, amplitudeM: number, speed: number) => {
      const periodS = (4 * amplitudeM) / speed;
      const phase = (timeS % periodS) / periodS;
      return 2 * amplitudeM * (phase < 0.5 ? 2 * phase : 2 - 2 * phase);
    };

    it('a learner creeping in place in a car lane holds the car at most HELD_BY_LEARNER_MAX_S', () => {
      expect(HELD_BY_LEARNER_MAX_S).toBe(10);
      for (const speed of [0.25, 0.5]) {
        const { heldAtS, detourAtS, contacts } = holdRun(60,
          () => moving(poseLearner(profiles.sedan, 0, -2.53), speed));
        expect(contacts, `${speed} m/s`).toBe(0);
        expect(heldAtS, `${speed} m/s`).not.toBeNull();
        expect(detourAtS, `${speed} m/s`).not.toBeNull();
        expect(detourAtS! - heldAtS!, `${speed} m/s`).toBeLessThanOrEqual(HELD_BY_LEARNER_MAX_S + DT);
      }
    });

    it('a learner rocking in front of a car holds it at most HELD_BY_LEARNER_MAX_S', () => {
      for (const [amplitudeM, speed] of [[0.4, 0.5], [0.4, 1.0], [1.2, 1.0], [1.2, 1.5], [3, 1.5]] as const) {
        const label = `+-${amplitudeM} m at ${speed} m/s`;
        // The car drives +x along z = -2.53; the learner straddles its lane at x = 0 and rocks
        // back and forth across it (z centre -2.53 - a .. -2.53 + a), so the corridor never clears.
        const { heldAtS, detourAtS, contacts } = holdRun(60,
          (timeS) => moving(poseLearner(profiles.sedan, 0,
            -2.53 - amplitudeM + rock(timeS, amplitudeM, speed)), speed));
        expect(contacts, label).toBe(0);
        expect(heldAtS, label).not.toBeNull();
        expect(detourAtS, label).not.toBeNull();
        expect(detourAtS! - heldAtS!, label).toBeLessThanOrEqual(HELD_BY_LEARNER_MAX_S + DT);
      }
    });

    it('a learner slowly crossing the lane is waited for (no early detour)', () => {
      for (const speed of [0.3, 0.5]) { // above the 0.2 m/s "stopped" threshold
        // Rear already in the lane at z = -5 (x = 0), reversing +z from 18 s (heading 0 faces -z);
        // clears the lane (z centre beyond about 0.5 m) long after the car arrives at about 22 s.
        const startZ = -5;
        const zAt = (timeS: number) => (timeS < 18 ? startZ : startZ + (timeS - 18) * speed);
        const { heldAtS, detourAtS, contacts } = holdRun(60,
          (timeS) => moving(poseLearner(profiles.sedan, 0, zAt(timeS)), -speed));
        const label = `${speed} m/s`;
        expect(contacts, label).toBe(0);
        expect(heldAtS, label).not.toBeNull();
        if (detourAtS !== null) {
          expect(detourAtS - heldAtS!, label).toBeGreaterThanOrEqual(HELD_BY_LEARNER_MAX_S - DT - 1e-6);
        }
      }
    });

    it('an ambient actor does not start into a learner parked on its first stretch', () => {
      const cases = [
        // Outside the door it comes out of (the car starts out of the learner's reach).
        { environmentId: 'alley', x: -2, z: -1.45, actorId: 'ped-alley-ambient', leaveS: 30 },
        // Outside the lobby door (basement-traffic.sweep.test.ts has the cars, which start upstairs).
        { environmentId: 'garage', x: 9.8, z: 17.2, actorId: 'ped-garage-north', leaveS: 40 },
        { environmentId: 'roadside', x: -2.6, z: 55, actorId: 'car-roadside-left', leaveS: 15 },
      ] as const;
      for (const profile of vehicles) {
        for (const { environmentId, x, z, actorId, leaveS } of cases) {
          const label = `${profile.id}/${environmentId}@(${x},${z})`;
          const index = ambientSchedules[environmentId].findIndex(({ actor }) => actor.id === actorId);
          let state = sandboxWorld(environmentId);
          let startedAtS: number | null = null;
          for (let i = 0; i < (leaveS + 15) / DT; i += 1) {
            const timeS = (i + 1) * DT;
            const learner = timeS < leaveS ? poseLearner(profile, x, z) : poseLearner(profile, 60, 60);
            const result = stepActors(state, learner, DT);
            state = result.state;
            if (result.contactId !== null) expect.fail(`${label} at ${timeS.toFixed(2)} s`);
            const cursor = state.cursors[index];
            if (cursor.activeSinceS !== null) startedAtS ??= cursor.activeSinceS;
          }
          expect(startedAtS, label).not.toBeNull();
          expect(startedAtS!, label).toBeGreaterThanOrEqual(leaveS - 1e-6);
          expect(startedAtS!, label).toBeLessThanOrEqual(leaveS + 2 * DT);
        }
      }
    });

    it('a deferred ambient start never restarts a visible actor (no teleport, no overlap)', () => {
      type Case = { environmentId: 'garage' | 'roadside'; x: number; z: number; leaveS: number;
        speed?: number; seconds: number };
      const cases: Case[] = [
        // A learner outside the lobby door, where the basement's walkers come out, and on into
        // their next starts.
        ...casesNow([15, 25, 30, 60, 100, 146], (atS) => atS === 25).map((leaveS) => ({
          environmentId: 'garage' as const, x: 9.3, z: 17.8, leaveS, seconds: 200 })),
        { environmentId: 'roadside', x: -2.6, z: 55, leaveS: 20, seconds: 60 },
        // A learner holding car-roadside-left in its lane (creeping in place) across period boundaries.
        { environmentId: 'roadside', x: -2.6, z: 0, leaveS: 70, speed: 0.5, seconds: 80 },
      ];
      for (const { environmentId, x, z, leaveS, speed = 0, seconds } of cases) {
        const label = `${environmentId}@(${x},${z}) leave ${leaveS} s`;
        const entries = ambientSchedules[environmentId];
        let state = sandboxWorld(environmentId);
        let before = actorPoses(state);
        for (let i = 0; i < seconds / DT; i += 1) {
          const timeS = (i + 1) * DT;
          const learner = timeS < leaveS
            ? { ...poseLearner(profiles.sedan, x, z), signedSpeedMps: speed }
            : poseLearner(profiles.sedan, 60, 60);
          state = stepActors(state, learner, DT).state;
          const poses = actorPoses(state);
          poses.forEach((pose, index) => {
            if (!pose.visible || !before[index].visible) return;
            const movedM = Math.hypot(pose.positionM[0] - before[index].positionM[0],
              pose.positionM[2] - before[index].positionM[2]);
            // Only a failure is put into words: an `expect` on each of these steps takes longer than the step.
            if (!(movedM <= entries[index].actor.cruiseMps * DT + 1e-6)) {
              expect.fail(`${label} ${pose.id} moves ${movedM} m in a step at ${timeS.toFixed(2)} s`);
            }
          });
          before = poses;
          const boxes = actorBoxes(state);
          for (let a = 0; a < boxes.length; a += 1) {
            for (let b = a + 1; b < boxes.length; b += 1) {
              if (polygonsOverlap(boxPolygon(boxes[a]), boxPolygon(boxes[b]))) {
                expect.fail(`${label} ${boxes[a].id}/${boxes[b].id} overlap at ${timeS.toFixed(2)} s`);
              }
            }
          }
        }
      }
    }, 60_000);

    it('actors on crossing paths yield to each other and both finish', () => {
      const far = poseLearner(profiles.sedan, 50, 50);
      const walker = pedestrian('ped-cross', [[0, -10], [0, 10]], turnBackDetour);
      const driver = car('car-cross', [[-10, 0], [10, 0]], ROADSIDE_CAR_MPS, turnBackDetour);
      const orders = [
        [{ actor: walker, startS: 0, periodS: 1000 }, { actor: driver, startS: 5, periodS: 1000 }],
        [{ actor: driver, startS: 5, periodS: 1000 }, { actor: walker, startS: 0, periodS: 1000 }],
        [{ actor: driver, startS: 0, periodS: 1000 }, { actor: walker, startS: 0, periodS: 1000 }],
      ];
      for (const entries of orders) {
        let state = createActorWorld({ kind: 'ambient', entries }, 'realistic');
        for (let i = 0; i < 60 / DT; i += 1) {
          state = stepActors(state, { ...far }, DT).state;
          const boxes = actorBoxes(state);
          if (boxes.length === 2) {
            expect(polygonsOverlap(boxPolygon(boxes[0]), boxPolygon(boxes[1])),
              `${entries[0].actor.id} first at ${(i * DT).toFixed(2)} s`).toBe(false);
          }
        }
        expect(state.cursors.map((cursor) => cursor.finished), entries[0].actor.id)
          .toEqual([true, true]);
      }
    }, 60_000);

    it('ambient schedule is periodic', () => {
      const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
      for (const environmentId of casesNow(['garage', 'roadside'] as const, (id) => id === 'roadside')) {
        const periods = ambientSchedules[environmentId].map(({ periodS }) => periodS);
        const lcm = periods.reduce((a, b) => (a * b) / gcd(a, b));
        const sampleAtS = 47;
        const samples: ReturnType<typeof actorPoses>[] = [];
        let state = sandboxWorld(environmentId);
        // From the second cycle on: the first lacks the street's loop car of the cycle before.
        const first = Math.round((sampleAtS + lcm) / DT);
        const second = Math.round((sampleAtS + 2 * lcm) / DT);
        for (let i = 1; i <= second; i += 1) {
          state = stepActors(state, { ...spawnLearner(environmentId) }, DT).state;
          if (i === first || i === second) samples.push(actorPoses(state));
        }
        expect(samples[1].length).toBe(samples[0].length);
        samples[0].forEach((pose, index) => {
          const other = samples[1][index];
          expect(other.visible, pose.id).toBe(pose.visible);
          other.positionM.forEach((value, axis) =>
            expect(value, `${pose.id} axis ${axis}`).toBeCloseTo(pose.positionM[axis], 3));
        });
      }
    }, 30_000);
  });
});
