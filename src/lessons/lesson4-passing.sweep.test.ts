import { describe, expect, it } from 'vitest';
import type { VehicleId } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { scheduleForMode } from '../world/actor-schedules';
import { DT, poseLearner } from '../world/actor-schedules-test-utils';
import { actorPoses, createActorWorld, stepActors } from '../world/actors';
import { casesNow } from '../world/sweep-test-utils';
import type { StartOffset } from './lesson-sim-test-utils';
import { scenarios } from './scenarios';

// The car that comes from behind at the start of lesson 4 waits, moves out and passes. It used to turn 14 degrees
// where it stood to move out, and with the learner about 6 cm right of the start its tail swung into them (#172).

const scenario = scenarios[4];

/** The passing car against a learner who stands still that far off the start. */
function pass(vehicleId: VehicleId, { rightM = 0, aheadM = 0, leftRad = 0 }: StartOffset) {
  const { positionM: [x, , z], yawRad } = scenario.spawnByVehicle[vehicleId];
  const learner = poseLearner(profiles[vehicleId], x + rightM * Math.cos(yawRad) - aheadM * Math.sin(yawRad),
    z - rightM * Math.sin(yawRad) - aheadM * Math.cos(yawRad), yawRad + leftRad);
  const { schedule, rules } = scheduleForMode({ kind: 'lesson', scenario });
  let state = createActorWorld(schedule, rules, { forceTriggersAtS: 0 });
  let grazedAtS: number | null = null, goneAtS: number | null = null, furthestOutM = 0;
  const [[routeX]] = schedule.entries[0]!.actor.path as [readonly [number, number]];
  for (let i = 1; i <= 16 / DT && goneAtS === null; i += 1) {
    const result = stepActors(state, learner, DT);
    state = result.state;
    if (result.contactId !== null) grazedAtS ??= i * DT;
    furthestOutM = Math.max(furthestOutM, Math.abs(actorPoses(state)[0]!.positionM[0] - routeX));
    if (state.cursors[0]!.finished) goneAtS = i * DT;
  }
  return { grazedAtS, goneAtS, furthestOutM };
}

const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count }, (_, i) => from + (to - from) * i / (count - 1));
const places = (['sedan', 'cuv'] as const).flatMap((car) => steps(-0.3, 0.3, 21).flatMap((rightM) =>
  steps(-0.35, 0.35, 5).flatMap((aheadM) => steps(-0.1, 0.1, 17).map((leftRad) => ({ car, rightM, aheadM, leftRad })))));

describe('the car that passes at the start of lesson 4', () => {
  // The places where it touched a learner who stood still.
  it.each(steps(-0.35, 0.35, 5))('passes the CUV 6 cm right of the start, %f m ahead, without a graze', (aheadM) => {
    const { grazedAtS, goneAtS } = pass('cuv', { rightM: 0.06, aheadM, leftRad: 0.0125 });
    expect(grazedAtS).toBeNull();
    expect(goneAtS).toBeLessThan(12);
  });

  it('touches nobody who stands beside the start, and is gone in 12 s', () => {
    const wrong = casesNow(places, (_, index) => index % 17 === 0).flatMap((place) => {
      const { grazedAtS, goneAtS } = pass(place.car, place);
      return grazedAtS !== null || goneAtS === null || goneAtS > 12 ? [{ ...place, grazedAtS, goneAtS }] : [];
    });
    expect(wrong).toEqual([]);
  }, 120_000);

  it('still moves out for a learner at the start itself', () => {
    for (const car of ['sedan', 'cuv'] as const) {
      const { grazedAtS, goneAtS, furthestOutM } = pass(car, {});
      expect([grazedAtS, furthestOutM > 0.3], car).toEqual([null, true]);
      expect(goneAtS, car).toBeCloseTo(11.05, 0);
    }
  });
});
