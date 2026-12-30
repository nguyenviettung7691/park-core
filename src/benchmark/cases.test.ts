import { describe, expect, it } from 'vitest';
import type { LearnerState } from '../world/actors';
import { actorPoses, createActorWorld, stepActors } from '../world/actors';
import { scheduleForMode } from '../world/actor-schedules';
import { weatherSpeedScale } from '../world/npc-speed';
import { isCovered } from '../world/weather/covered';
import { vehicleFootprint } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';
import { DEFAULT_TIMING } from './metrics';
import { BENCHMARK_CASES, type BenchmarkCase } from './report';

const STEPS_PER_S = 120;
const MEASURED_FROM_S = DEFAULT_TIMING.warmupMs / 1000;
const MEASURED_TO_S = MEASURED_FROM_S + DEFAULT_TIMING.measurementMs / 1000;

/** The traffic round the case's standing car, step by step; `driveS` is negative before the drive starts. */
function runTraffic(
  { vehicleId, startAt, environmentId, conditions, trafficAheadS }: BenchmarkCase,
  visit: (driveS: number, visibleIds: readonly string[], contactId: string | null) => void,
) {
  const profile = profiles[vehicleId], { x, y = 0, z, yawRad } = startAt;
  const learner: LearnerState = {
    footprint: vehicleFootprint({
      positionM: [x, y + profile.centerOfMassHeightM, z], rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)],
    }, profile),
    headingRad: yawRad, signedSpeedMps: 0, gear: 'R', parkingBrake: true, indicator: 'off',
  };
  const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId });
  let state = createActorWorld(schedule, rules, {
    speedScaleAt: (atX, atZ, atY) => weatherSpeedScale(
      conditions.weather, isCovered(environmentId, [atX, atY, atZ])),
  });
  const steps = Math.round((trafficAheadS + MEASURED_TO_S) * STEPS_PER_S);
  for (let i = 1; i <= steps; i += 1) {
    const step = stepActors(state, { ...learner }, 1 / STEPS_PER_S);
    state = step.state;
    visit(i / STEPS_PER_S - trafficAheadS,
      actorPoses(state).filter(({ visible }) => visible).map(({ id }) => id), step.contactId);
  }
}

describe('the traffic of the benchmark (#218)', () => {
  it('measures all cases within two minutes', () => {
    expect(BENCHMARK_CASES.length * MEASURED_TO_S).toBeLessThanOrEqual(120);
  });

  it.each(BENCHMARK_CASES.map((definition) => [definition.id, definition] as const))(
    'has cars or walkers about all the time that is measured, and none touches the car: %s', (_id, definition) => {
      let fewest = Infinity;
      runTraffic(definition, (driveS, visibleIds, contactId) => {
        // A contact would end the drive.
        expect(contactId).toBeNull();
        if (driveS >= MEASURED_FROM_S) fewest = Math.min(fewest, visibleIds.length);
      });
      expect(fewest).toBeGreaterThanOrEqual(1);
    });

  it('measures the moment when the third car comes on the one-way street, where the laptop stopped', () => {
    const street = BENCHMARK_CASES.find(({ environmentId }) => environmentId === 'roadside')!;
    let cameAtS: number | null = null;
    runTraffic(street, (driveS, visibleIds) => {
      if (cameAtS === null && visibleIds.includes('car-roadside-loop')) cameAtS = driveS;
    });
    // Not there before: only the first time it is drawn can show such a stop. A slow computer only delays it.
    expect(cameAtS).toBeGreaterThan(MEASURED_FROM_S + 0.5);
    expect(cameAtS).toBeLessThan(MEASURED_TO_S - 5);
  });
});
