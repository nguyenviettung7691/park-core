import { describe, expect, it } from 'vitest';
import type { BodyPose, ScenarioDefinition, VehicleProfile, VehicleTelemetry } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { collidersForEnvironment } from '../world/colliders';
import { lessonChecklist } from './checklist';
import { advanceLesson } from './checkpoints';
import { updateParking } from './parking';
import { footprint, footprintInsideRegion } from './scenario-test-utils';
import { scenarios } from './scenarios';

const DEG = Math.PI / 180;
const lessons = Object.values(scenarios);
const cars = Object.values(profiles);

/** The car `right` and `back` metres off the bay's middle (as seen facing into it), `turnRad` off its heading. */
function parkedAt(
  scenario: ScenarioDefinition, profile: VehicleProfile,
  { right = 0, back = 0, turnRad = 0 }: { right?: number; back?: number; turnRad?: number } = {},
  overrides: Partial<VehicleTelemetry> = {},
): VehicleTelemetry {
  const { centerM, headingRad: bay } = scenario.target.region;
  const headingRad = bay + turnRad;
  const pose: BodyPose = {
    positionM: [
      centerM[0] + Math.cos(bay) * right + Math.sin(bay) * back,
      centerM[1] + profile.centerOfMassHeightM,
      centerM[2] - Math.sin(bay) * right + Math.cos(bay) * back,
    ],
    rotation: [0, Math.sin(headingRad / 2), 0, Math.cos(headingRad / 2)],
  };
  return {
    simulationTimeS: 1, vehicleId: profile.id, pose, headingRad, signedSpeedMps: 0, totalSpeedMps: 0,
    angularSpeedRadps: 0, steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'P', parkingBrake: true,
    headlights: false, wipers: false, ignition: false, seatbelt: true, hazard: false, indicator: 'off',
    brake: 1, ...overrides,
  };
}

function kerbOf(scenario: ScenarioDefinition) {
  return collidersForEnvironment(scenario.environmentId)
    .find(({ id }) => id === scenario.target.curbId) ?? null;
}

const judge = (scenario: ScenarioDefinition, car: VehicleTelemetry) =>
  updateParking(car, profiles[car.vehicleId], scenario.target, kerbOf(scenario), 0, 0.1);

/** Metres from the body's nearest corner to the kerb face; every lesson's kerb is on the bay's right. */
function kerbGapM(scenario: ScenarioDefinition, car: VehicleTelemetry): number {
  const kerb = kerbOf(scenario)!;
  const alongZ = kerb.halfExtentsM[0] < kerb.halfExtentsM[2];
  const axis = alongZ ? 0 : 2;
  const face = kerb.centerM[axis] - kerb.halfExtentsM[axis];
  const profile = profiles[car.vehicleId];
  const body = footprint(car.pose, { ...profile, mirrorWidthM: profile.bodySizeM[0] });
  return face - Math.max(...body.map((corner) => corner[axis]));
}

describe('the finishing rule', () => {
  // Written out again here, so that a change to the shared code cannot move both sides.
  function finishes(scenario: ScenarioDefinition, car: VehicleTelemetry): boolean {
    const { region, insetM, headingToleranceRad, curbGapRangeM } = scenario.target;
    const off = car.headingRad - region.headingRad;
    const turned = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
    const gap = curbGapRangeM && kerbGapM(scenario, car);
    return footprintInsideRegion(footprint(car.pose, profiles[car.vehicleId]), region, insetM)
      && turned <= headingToleranceRad + 1e-8
      && (gap === null || (gap >= 0.15 - 1e-8 && gap <= 0.30 + 1e-8));
  }

  it('accepts exactly the same poses in every lesson, for both cars', () => {
    for (const scenario of lessons) {
      for (const profile of cars) {
        let accepted = 0;
        const wrong: string[] = [];
        for (let right = -0.42; right <= 0.42; right += 0.03) {
          for (let back = -0.98; back <= 0.98; back += 0.07) {
            for (const turn of [-9, -7, -5.5, -4, -2, 0, 1, 3, 5, 6.5, 8.5, 90, 180]) {
              const car = parkedAt(scenario, profile, { right, back, turnRad: turn * DEG });
              const expected = finishes(scenario, car);
              accepted += Number(expected);
              if (judge(scenario, car).eligible !== expected) wrong.push(`${right} ${back} ${turn}`);
            }
          }
        }
        expect(wrong, `lesson ${scenario.stageId} ${profile.id}`).toEqual([]);
        expect(accepted, `lesson ${scenario.stageId} ${profile.id} covers accepted poses`).toBeGreaterThan(5);
      }
    }
  });
});

/** Metres from the car's middle to each end and side, mirrors included. */
function reach(profile: VehicleProfile) {
  return {
    front: (1 - profile.frontWeightFraction) * profile.wheelbaseM + profile.frontOverhangM,
    rear: profile.frontWeightFraction * profile.wheelbaseM + profile.rearOverhangM,
    side: profile.mirrorWidthM / 2,
  };
}
const isKerbReason = (reason: string) => reason.startsWith('kerb');

describe('reasons a parked car does not finish', () => {
  for (const scenario of lessons) {
    for (const profile of cars) {
      const at = (offset: Parameters<typeof parkedAt>[2], overrides?: Partial<VehicleTelemetry>) =>
        judge(scenario, parkedAt(scenario, profile, offset, overrides)).reasons;

      describe(`lesson ${scenario.stageId}, ${profile.id}`, () => {
        it('has none for a car in the middle, whatever its controls say', () => {
          expect(at({})).toEqual([]);
          expect(at({}, { gear: 'R', parkingBrake: false, ignition: true, totalSpeedMps: 1 })).toEqual([]);
        });

        it('names the end or side that is past the line, or too close to it', () => {
          const { halfLengthM, halfWidthM } = scenario.target.region;
          const { front, rear, side } = reach(profile);
          for (const [part, room, move] of [
            ['front', halfLengthM - front, (m: number) => ({ back: -m })],
            ['rear', halfLengthM - rear, (m: number) => ({ back: m })],
            ['left', halfWidthM - side, (m: number) => ({ right: -m })],
            ['right', halfWidthM - side, (m: number) => ({ right: m })],
          ] as const) {
            const lines = (m: number) => at(move(m)).filter((reason) => !isKerbReason(reason));
            expect(lines(room - 0.055), part).toEqual([]);
            expect(lines(room - 0.02), part).toEqual([`${part}-near-line`]);
            expect(lines(room + 0.02), part).toEqual([`${part}-outside`]);
          }
        });

        it('says crooked past the lesson\'s own tolerance, to either side', () => {
          const tolerance = scenario.target.headingToleranceRad;
          for (const sign of [-1, 1]) {
            expect(at({ turnRad: sign * (tolerance - 0.001) })).not.toContain('crooked');
            expect(at({ turnRad: sign * (tolerance + 0.001) })).toContain('crooked');
          }
        });

        it(scenario.target.curbId ? 'says which way the kerb gap is wrong' : 'says nothing about a kerb', () => {
          const middle = parkedAt(scenario, profile);
          const kerbReasons = (right: number) => at({ right }).filter(isKerbReason);
          if (!scenario.target.curbId) {
            for (const right of [-0.4, 0, 0.4]) expect(kerbReasons(right)).toEqual([]);
            return;
          }
          const atGap = (gapM: number) => kerbReasons(kerbGapM(scenario, middle) - gapM);
          expect(atGap(0.149)).toEqual(['kerb-near']);
          expect(atGap(0.151)).toEqual([]);
          expect(atGap(0.299)).toEqual([]);
          expect(atGap(0.301)).toEqual(['kerb-far']);
        });
      });
    }
  }

  it('lists every reason at once', () => {
    const car = parkedAt(scenarios[4], profiles.sedan, { right: -0.5, back: 1.3, turnRad: -10 * DEG });
    expect(judge(scenarios[4], car).reasons).toEqual(['rear-outside', 'left-outside', 'crooked', 'kerb-far']);
  });

  it('does not call a rear corner outside when only the mirror-wide box is', () => {
    // Turned 4 degrees with the tail to the right: the box is 4 cm past the line, the body 8 cm inside it.
    const car = parkedAt(scenarios[1], profiles.sedan, { right: 0.35, turnRad: 4 * DEG });
    expect(judge(scenarios[1], car).reasons).toEqual(['right-near-line']);
  });

  it('says the car faces the wrong way, instead of crooked, past 135 degrees off, in every lesson', () => {
    for (const scenario of lessons) {
      for (const profile of cars) {
        const heading = (degrees: number) => judge(scenario, parkedAt(scenario, profile, { turnRad: degrees * DEG }))
          .reasons.filter((reason) => reason === 'crooked' || reason === 'backwards');
        for (const sign of [-1, 1]) {
          expect(heading(sign * 134), `lesson ${scenario.stageId} ${profile.id}`).toEqual(['crooked']);
          expect(heading(sign * 136), `lesson ${scenario.stageId} ${profile.id}`).toEqual(['backwards']);
        }
        expect(heading(180), `lesson ${scenario.stageId} ${profile.id}`).toEqual(['backwards']);
      }
    }
  });

  it('names the car\'s own end when it stands the other way round', () => {
    const room = scenarios[1].target.region.halfLengthM - reach(profiles.sedan).rear;
    const car = parkedAt(scenarios[1], profiles.sedan, { back: -(room + 0.1), turnRad: Math.PI });
    expect(judge(scenarios[1], car).reasons).toContain('rear-outside');
  });
});

describe('in the bay', () => {
  const inBay = (offset: Parameters<typeof parkedAt>[2]) =>
    judge(scenarios[1], parkedAt(scenarios[1], profiles.sedan, offset)).inBay;

  it('goes by the middle of the car, on the bay\'s own floor', () => {
    expect(inBay({ back: 2.9 })).toBe(true);
    expect(inBay({ back: 3.1 })).toBe(false);
    const car = parkedAt(scenarios[1], profiles.sedan);
    const [x, y, z] = car.pose.positionM;
    const above = { ...car, pose: { ...car.pose, positionM: [x, y + 2.8, z] as const } };
    expect(judge(scenarios[1], above)).toMatchObject({ inBay: false, eligible: false });
  });
});

describe('the "in the bay" tick', () => {
  const lastStep = (scenario: ScenarioDefinition) => ({
    stageId: scenario.stageId, stepIndex: scenario.steps.length - 1, stepDwellS: 0, parkingDwellS: 0,
    acknowledgedStepIds: [],
  });
  const ticked = (scenario: ScenarioDefinition, car: VehicleTelemetry) =>
    lessonChecklist(scenario, lastStep(scenario), car).at(-1)!.items
      .find(({ labelKey }) => labelKey === 'checkItemRegionTarget')!.done;

  it('means the whole car is inside, by the finishing rule, in every lesson and for both cars', () => {
    for (const scenario of lessons) {
      for (const profile of cars) {
        const { halfLengthM } = scenario.target.region;
        const room = halfLengthM - reach(profile).rear;
        const name = `lesson ${scenario.stageId} ${profile.id}`;
        const inside = parkedAt(scenario, profile, { back: room - 0.055 });
        const tooClose = parkedAt(scenario, profile, { back: room - 0.02 });
        const tailOut = parkedAt(scenario, profile, { back: halfLengthM - 0.1 });
        expect(ticked(scenario, inside), name).toBe(true);
        expect(ticked(scenario, tooClose), name).toBe(false);
        expect(ticked(scenario, tailOut), name).toBe(false);
        const next = (car: VehicleTelemetry) =>
          advanceLesson(scenario, lastStep(scenario), car, [], 0.1).stepIndex;
        expect(next(inside), name).toBe(scenario.steps.length);
        expect(next(tailOut), name).toBe(scenario.steps.length - 1);
      }
    }
  });

  it('is there for a crooked car too: that has its own message', () => {
    expect(ticked(scenarios[1], parkedAt(scenarios[1], profiles.sedan, { turnRad: 9 * DEG }))).toBe(true);
  });

  it('leaves skipping the early steps to the middle of the car', () => {
    for (const scenario of lessons) {
      const tailOut = parkedAt(scenario, profiles.sedan, { back: scenario.target.region.halfLengthM - 0.1 });
      const first = { ...lastStep(scenario), stepIndex: 0 };
      expect(advanceLesson(scenario, first, tailOut, [], 0.1).stepIndex, `lesson ${scenario.stageId}`).toBe(1);
    }
  });

  it('reads the same bay as the finishing rule', () => {
    for (const { regions, target } of lessons) expect(regions.target).toEqual(target.region);
  });
});
