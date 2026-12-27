import { describe, expect, it } from 'vitest';
import type { ActorSchedule, EnvironmentId } from '../contracts';
import { scenarios } from '../lessons/scenarios';
import { profiles } from '../vehicle/profiles';
import { ambientSchedules, scheduleForMode } from './actor-schedules';
import { DT, poseLearner, stages } from './actor-schedules-test-utils';
import { actorBoxes, actorPoses, createActorWorld, stepActors, type LearnerState } from './actors';
import { WALKER_TURN_RAD_S } from './route-curve';
import { casesNow, everyCase } from './sweep-test-utils';

// Nobody turns in jerks (#163): what a visible car or walker turns by from one step to the next, over whole routes.

/**
 * The tightest curve any car takes. The alley's second corner is drawn on a circle of 3.3 m, and for the first
 * 30 cm of it the car turns back out of its drift to the right too.
 */
const TIGHTEST_RADIUS_M = 2.6;
/** A car standing or creeping turns by no more than this in one step, and by its curve once it moves. */
const CAR_SLACK_RAD = 1e-6;
const WALKER_STEP_RAD = WALKER_TURN_RAD_S * DT + 1e-6;

const turned = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

interface Turning { readonly faults: readonly string[]; readonly turnedRad: ReadonlyMap<string, number> }

/** Drives the actors and collects whoever turns faster than it may, and how far each turned in all. */
function turning(schedule: ActorSchedule, rules: ReturnType<typeof scheduleForMode>['rules'], learner: LearnerState, seconds: number,
  forceTriggers = false): Turning {
  let state = createActorWorld(schedule, rules, forceTriggers ? { forceTriggersAtS: 0 } : undefined);
  let before = actorPoses(state);
  const faults: string[] = [];
  const turnedRad = new Map<string, number>();
  for (let i = 1; i <= seconds / DT; i += 1) {
    state = stepActors(state, learner, DT).state;
    const now = actorPoses(state);
    now.forEach((pose, k) => {
      const was = before[k]!;
      if (!pose.visible || !was.visible || state.cursors[k]!.cycle === null) return;
      const rad = turned(pose.yawRad, was.yawRad);
      const movedM = Math.hypot(pose.positionM[0] - was.positionM[0], pose.positionM[2] - was.positionM[2]);
      turnedRad.set(pose.id, (turnedRad.get(pose.id) ?? 0) + rad);
      const mostRad = pose.kind === 'car' ? movedM / TIGHTEST_RADIUS_M + CAR_SLACK_RAD : WALKER_STEP_RAD;
      if (rad > mostRad && faults.length < 5) {
        faults.push(`${pose.id} turns ${(rad * 180 / Math.PI).toFixed(2)} degrees in the step at ${(i * DT).toFixed(2)} s, `
          + `over ${(movedM * 100).toFixed(1)} cm`);
      }
    });
    // What it touches with, and what the parking sensors see, faces as it is drawn.
    for (const box of actorBoxes(state)) {
      const pose = now.find(({ id }) => id === box.id)!;
      if (turned(box.yawRad, pose.yawRad) > 1e-9) faults.push(`the box of ${box.id} does not face as it does at ${(i * DT).toFixed(2)} s`);
    }
    before = now;
  }
  return { faults, turnedRad };
}

const away = poseLearner(profiles.sedan, 0, 400, 0);
const environments = Object.keys(ambientSchedules) as EnvironmentId[];

describe('no car or walker turns in a jerk', () => {
  it.each(environments)('on its whole route in the free drive of %s', (environmentId) => {
    const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId });
    const { faults, turnedRad } = turning(schedule, rules, away, everyCase ? 600 : 240);
    expect(faults).toEqual([]);
    // Everyone whose route turns by a right angle or more was seen to turn.
    for (const { actor: { id, path } } of schedule.entries) {
      const headings = path.slice(1).map(([x, z], i) => Math.atan2(path[i]![0] - x, path[i]![1] - z));
      const routeRad = headings.slice(1).reduce((sum, heading, i) => sum + turned(heading, headings[i]!), 0);
      expect(turnedRad.get(id) ?? 0, id).toBeGreaterThanOrEqual(Math.min(routeRad, Math.PI / 2) - 0.01);
    }
  });

  it.each(stages)('in lesson %i, with the learner at the start or in anyone\'s way', (lesson) => {
    const scenario = scenarios[lesson];
    const { schedule, rules } = scheduleForMode({ kind: 'lesson', scenario });
    const { positionM: [x, , z], yawRad } = scenario.spawnByVehicle.sedan;
    expect(turning(schedule, rules, poseLearner(profiles.sedan, x, z, yawRad), 30, true).faults).toEqual([]);
    for (const { actor: { id, path } } of schedule.entries) {
      const [from, to] = [path.at(-2)!, path.at(-1)!];
      for (const part of casesNow([0.3, 0.5, 0.7], (at) => at === 0.5)) {
        const across = poseLearner(profiles.sedan, from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part,
          Math.atan2(from[0] - to[0], from[1] - to[1]) + Math.PI / 2);
        expect(turning(schedule, rules, across, 30, true).faults, `in the way of ${id} at ${part}`).toEqual([]);
      }
    }
  });
});

describe('the front wheels of a car', () => {
  it('turn into a bend and back, never at once', () => {
    const steps: string[] = [];
    let mostRad = 0;
    for (const environmentId of environments) {
      const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId });
      let state = createActorWorld(schedule, rules);
      let before = actorPoses(state);
      for (let i = 1; i <= (everyCase ? 400 : 160) / DT; i += 1) {
        state = stepActors(state, away, DT).state;
        const now = actorPoses(state);
        now.forEach((pose, k) => {
          const was = before[k]!;
          if (pose.kind !== 'car' || !pose.visible || !was.visible) return;
          mostRad = Math.max(mostRad, Math.abs(pose.steerRad));
          const jumpRad = Math.abs(pose.steerRad - was.steerRad);
          if (jumpRad > 0.12 && steps.length < 5) steps.push(`${pose.id} by ${jumpRad.toFixed(3)} rad at ${(i * DT).toFixed(2)} s`);
        });
        before = now;
      }
    }
    expect(steps).toEqual([]);
    expect(mostRad).toBeGreaterThan(0.3);
  });
});
