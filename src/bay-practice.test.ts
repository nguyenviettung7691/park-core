import { describe, expect, it } from 'vitest';
import type { Gear, SensorSnapshot, Vec3Data, VehicleTelemetry } from './contracts';
import {
  CHOOSE_WITHIN_M, createBayPractice, LEFT_BEHIND_M, MOST_CHOICES, type BayPractice, type PracticeStep,
} from './bay-practice';
import { profiles } from './vehicle/profiles';
import type { ActorBox } from './world/actors';
import { collidersForEnvironment } from './world/colliders';
import { emptyBays, type PracticeBay } from './world/practice-bays';

const profile = profiles.sedan;
const DT = 0.1;

interface Car { x?: number; y?: number; z?: number; yawRad?: number; speedMps?: number; gear?: Gear;
  parkingBrake?: boolean; ignition?: boolean }
function car({ x = 0, y = 0, z = 0, yawRad = 0, speedMps = 0, gear = 'D', parkingBrake = false, ignition = true }: Car):
  VehicleTelemetry {
  return {
    simulationTimeS: 0, vehicleId: profile.id,
    pose: {
      positionM: [x, y + profile.centerOfMassHeightM, z],
      rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)],
    },
    headingRad: yawRad, signedSpeedMps: speedMps, totalSpeedMps: Math.abs(speedMps), angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear, parkingBrake, headlights: false, wipers: false,
    ignition, seatbelt: true, hazard: false, indicator: 'off', brake: 0,
  };
}

const bay = (id: string, x: number, z: number, more: Partial<PracticeBay> = {}, y = 0): PracticeBay => ({
  id, region: { centerM: [x, y, z], halfWidthM: 1.35, halfLengthM: 2.6, headingRad: 0 }, eitherWay: true, curbId: null,
  ...more,
});
/** Ahead on the right 5 m, on the right 8 m, behind 12 m, and one out of reach. */
const BAYS = [bay('far', 0, -CHOOSE_WITHIN_M - 1), bay('behind', 0, 12), bay('ahead', 3, -4), bay('right', 8, 0)];
const box = (id: string, x: number, z: number, y = 0): ActorBox => ({
  id, centerM: [x, y + 0.75, z] as Vec3Data, halfExtentsM: id.startsWith('ped') ? [0.25, 0.85, 0.25] : [0.9, 0.75, 2.3],
  yawRad: 0,
});
const CONFIRM = [{ type: 'acknowledge-step' }] as const;

const practise = (bays: readonly PracticeBay[] = BAYS) => createBayPractice({ bays, boxes: [], profile });
const step = (practice: BayPractice, at: Car, more: Partial<PracticeStep> = {}) => practice.step({
  telemetry: car(at), traffic: () => [], actions: [], sensors: null, activeAids: [], curbTouchBegan: false, nearMissIds: [], ...more,
}, DT);
const choose = (practice: BayPractice, at: Car = {}, more: Partial<PracticeStep> = {}) =>
  step(practice, at, { actions: CONFIRM, ...more });
/** Goes on for so long, or until something is reported. */
const run = (practice: BayPractice, seconds: number, at: Car, more: Partial<PracticeStep> = {}) => {
  let last = step(practice, at, more);
  for (let t = DT; t < seconds - 1e-9 && !last.parked && !last.notice; t += DT) last = step(practice, at, more);
  return last;
};
const PARKED: Car = { gear: 'P', parkingBrake: true, ignition: false };
/** The car's middle over the bay's; its position is that of its centre of mass. */
const inBay = (x: number, z: number): Car =>
  ({ x, z: z + profile.bodySizeM[2] / 2 - (profile.frontWeightFraction * profile.wheelbaseM + profile.rearOverhangM) });

describe('choosing a bay in free drive', () => {
  it('marks the nearest empty bay, then the next nearest with every press, and after the last none', () => {
    const practice = practise();
    const chosen = Array.from({ length: 5 }, () => { choose(practice); return practice.view().target?.id ?? null; });
    expect(chosen).toEqual(['ahead', 'right', 'behind', null, 'ahead']);
  });

  it('says so when a press unmarks the bay', () => {
    const practice = practise([BAYS[2]!]);
    expect(choose(practice).notice).toBeNull();
    expect(choose(practice).notice).toBe('bayUnmarked');
    expect(practice.bay()).toBeNull();
  });

  it('offers a bay straight behind the car last, however near it is', () => {
    const practice = practise([bay('behind', 0.5, 5), bay('beside', -7, 3), bay('ahead', 0, -9)]);
    const chosen = Array.from({ length: 3 }, () => { choose(practice); return practice.view().target?.id; });
    expect(chosen).toEqual(['beside', 'ahead', 'behind']);
  });

  it('offers every bay once, though two are equally far and the car rocks between the presses', () => {
    const practice = practise([bay('left', -5, 0), bay('right', 5, 0), bay('ahead', 0, -8)]);
    // A few millimetres to the left, to the right and back: the nearer of the two changes each time.
    const chosen = [-0.004, 0.004, -0.004, 0.004].map((x) => {
      choose(practice, { x });
      const { target } = practice.view();
      return target && `${target.number}/${target.count} ${target.id}`;
    });
    expect(chosen).toEqual(['1/3 left', '2/3 right', '3/3 ahead', null]);
  });

  it('goes by where the car stands now once it has driven a little', () => {
    const practice = practise([bay('left', -5, 0), bay('right', 5, 0), bay('ahead', 0, -8)]);
    choose(practice, { x: -0.1 });
    expect(practice.view().target?.id).toBe('left');
    // The bay ahead is the nearest there, though it was the last before.
    const chosen = [0, 0, 0, 0].map(() => {
      choose(practice, { x: -0.1, z: -4 });
      return practice.view().target?.id ?? null;
    });
    expect(chosen).toEqual(['ahead', 'left', 'right', null]);
    // Where the marked bay is the nearest, the next one is meant.
    choose(practice, { x: -0.1 });
    choose(practice, { x: -1.5 });
    expect(practice.view().target).toMatchObject({ id: 'right', number: 2 });
  });

  it('says what the next press does: another bay, or none', () => {
    const practice = practise([bay('left', -5, 0), bay('ahead', 0, -8)]);
    choose(practice);
    expect(practice.view().target?.press).toBe('other');
    choose(practice);
    expect(practice.view().target).toMatchObject({ id: 'ahead', press: 'none' });
    step(practice, { speedMps: 1, z: -2 });
    expect(practice.view().target?.press).toBeNull();
    // From another place the other one can be marked again.
    step(practice, { z: -3 });
    expect(practice.view().target?.press).toBe('other');
    choose(practice, { z: -3 });
    expect(practice.view().target?.id).toBe('left');
  });

  it('passes over a bay that a car has entered since the first press', () => {
    const practice = practise();
    choose(practice);
    choose(practice, {}, { traffic: () => [box('car-1', 8, 0)] });
    expect(practice.view().target).toMatchObject({ id: 'behind', number: 3 });
  });

  it('says which of how many the marked bay is, on which side of the car and how far', () => {
    const practice = practise();
    choose(practice);
    expect(practice.view().target).toMatchObject({ number: 1, count: 3, side: 'front-right', distanceM: 5 });
    choose(practice);
    expect(practice.view().target).toMatchObject({ number: 2, count: 3, side: 'right', distanceM: 8 });
    // The same bay from a car that has turned to face it, and from beyond it.
    step(practice, { yawRad: -Math.PI / 2 });
    expect(practice.view().target).toMatchObject({ side: 'front', distanceM: 8 });
    step(practice, { x: 16 });
    expect(practice.view().target).toMatchObject({ side: 'left', distanceM: 8 });
  });

  it('marks nothing while the car rolls, and says to stop first', () => {
    const practice = practise();
    expect(choose(practice, { speedMps: 1 }).notice).toBe('bayStopFirst');
    expect(practice.view().target).toBeNull();
    choose(practice);
    // A bay that is marked stays marked, too.
    choose(practice, { speedMps: 1 });
    expect(practice.view().target?.id).toBe('ahead');
  });

  it('says when no empty bay is near', () => {
    const practice = practise([BAYS[0]!]);
    expect(choose(practice).notice).toBe('bayNoneNear');
    expect(practice.view().target).toBeNull();
  });

  it.each([['a car', 'car-1'], ['a person', 'ped-1']])('passes over a bay with %s in it at that moment', (_who, id) => {
    const practice = practise();
    choose(practice, {}, { traffic: () => [box(id, 3, -4)] });
    expect(practice.view().target?.id).toBe('right');
  });

  it('counts only what is on the floor of the bay', () => {
    const practice = practise([bay('here', 5, 0), bay('above', 4, 0, {}, 2.8)]);
    choose(practice, {}, { traffic: () => [box('car-1', 5, 0, 2.8)] });
    expect(practice.view().target).toMatchObject({ id: 'here', count: 1 });
  });

  it('passes over the bay the car itself stands in', () => {
    const practice = practise([bay('own', 0, 0), bay('next', 2.7, 0)]);
    choose(practice);
    expect(practice.view().target).toMatchObject({ id: 'next', count: 1 });
  });

  it('offers no more than the nearest few', () => {
    const practice = practise(Array.from({ length: 12 }, (_, n) => bay(`b${n}`, 3 + n, 0)));
    choose(practice);
    expect(practice.view().target?.count).toBe(MOST_CHOICES);
  });

  it('tells how many can be chosen while the car stands, for the hint, and none while it drives', () => {
    const practice = practise();
    run(practice, 1, {});
    expect(practice.view().near).toBe(3);
    step(practice, { speedMps: 2 });
    expect(practice.view().near).toBe(0);
  });

  it('keeps the same view as long as nothing in it changes', () => {
    const practice = practise();
    choose(practice);
    const before = practice.view();
    step(practice, { x: 0.01 });
    expect(practice.view()).toBe(before);
  });
});

describe('parking in the marked bay', () => {
  it('lists what is still wrong as in the lessons, once the car stands in the bay', () => {
    const practice = practise();
    choose(practice);
    run(practice, 1, {});
    expect(practice.view().hints).toEqual([]);
    run(practice, 1, { ...inBay(3, -4), x: 4.2 });
    expect(practice.view().hints).toEqual(['right-outside', 'gear-p', 'parking-brake', 'engine-off']);
    run(practice, 1, { ...inBay(3, -4), gear: 'P' });
    expect(practice.view().hints).toEqual(['parking-brake', 'engine-off']);
    run(practice, 1, { ...inBay(3, -4), ...PARKED });
    expect(practice.view().hints).toEqual(['hold']);
  });

  it('is done when the car has stood by the rule for two seconds, nose in or tail in', () => {
    for (const yawRad of [0, Math.PI]) {
      const practice = practise([bay('one', 3, -4)]);
      choose(practice);
      const at = { ...inBay(3, -4), yawRad };
      const place = yawRad === 0 ? at : { ...at, z: -8 - at.z! };
      expect(run(practice, 1.9, { ...place, ...PARKED }).parked).toBeNull();
      expect(run(practice, 0.2, { ...place, ...PARKED }).parked).not.toBeNull();
      expect(practice.view()).toMatchObject({ target: null, hints: [] });
    }
  });

  it('records facts from the moment of choosing on, and none of a lesson', () => {
    const practice = practise();
    run(practice, 5, { speedMps: 9 });
    choose(practice);
    const sensors = { sampledAtS: 0, readings: [{ id: 'rear-left', distanceM: 0.42, obstacleId: 'x', band: 'yellow' }] } as
      const satisfies SensorSnapshot;
    step(practice, { speedMps: 2 }, { sensors, activeAids: ['chase'] });
    step(practice, { speedMps: -1 }, { curbTouchBegan: true, nearMissIds: ['ped-1'] });
    const { parked } = run(practice, 2, { ...inBay(3, -4), ...PARKED });
    expect(parked).toEqual({
      vehicleId: 'sedan', elapsedSimulationS: expect.closeTo(2.2, 6), closestSampledClearanceM: 0.42, peakSpeedMps: 2,
      directionChanges: 1, curbTouches: 1, nearMisses: [{ actorId: 'ped-1', atS: expect.closeTo(0.2, 6) }],
      usedAids: ['chase'],
    });
  });

  it('starts from zero when another bay is marked, or the same one again', () => {
    const practice = practise();
    choose(practice);
    step(practice, { speedMps: 5 });
    for (let press = 0; press < 4; press += 1) choose(practice);
    expect(practice.view().target?.id).toBe('ahead');
    expect(run(practice, 2, { ...inBay(3, -4), ...PARKED }).parked).toMatchObject({ peakSpeedMps: 0 });
  });

  it('asks for the kerb gap where the bay lies along a kerb', () => {
    const boxes = collidersForEnvironment('roadside');
    const kerbside = emptyBays('roadside', boxes).find(({ id }) => id === 'roadside-4')!;
    const practice = createBayPractice({ bays: [kerbside], boxes, profile });
    choose(practice, { x: -1, z: 3 });
    run(practice, 1, { ...inBay(2.75, 0), ...PARKED });
    expect(practice.view().hints).toEqual(['kerb-far']);
    expect(run(practice, 3, { ...inBay(2.95, 0), ...PARKED }).parked).not.toBeNull();
  });
});

describe('when the marked bay is given up', () => {
  it('forgets it without a word once the car is further away than that', () => {
    const practice = practise();
    choose(practice);
    expect(step(practice, { x: 3, z: -4 + LEFT_BEHIND_M - 0.5, speedMps: 5 })).toEqual({ parked: null, notice: null });
    expect(practice.view().target?.id).toBe('ahead');
    expect(step(practice, { x: 3, z: -4 + LEFT_BEHIND_M + 0.5, speedMps: 5 })).toEqual({ parked: null, notice: null });
    expect(practice.view().target).toBeNull();
  });

  it('leaves room between where a bay can be marked and where it is forgotten', () => {
    expect(LEFT_BEHIND_M).toBeGreaterThanOrEqual(CHOOSE_WITHIN_M + 10);
  });

  it('forgets it when the car has driven to another floor', () => {
    const practice = practise();
    choose(practice);
    step(practice, { y: 1, speedMps: 2 });
    expect(practice.view().target?.id).toBe('ahead');
    step(practice, { y: 1.6, speedMps: 2 });
    expect(practice.view().target).toBeNull();
  });

  it('gives it up, and says so, when another car has stood in it for two seconds', () => {
    const practice = practise();
    choose(practice);
    expect(run(practice, 1.8, { speedMps: 1 }, { traffic: () => [box('car-1', 3, -4)] }).notice).toBeNull();
    expect(run(practice, 0.4, { speedMps: 1 }, { traffic: () => [box('car-1', 3, -4)] }).notice).toBe('bayTaken');
    expect(practice.view().target).toBeNull();
  });

  it('keeps it when a car only drives through it, or a person stands in it', () => {
    const practice = practise();
    choose(practice);
    for (let t = 0; t < 6; t += DT) step(practice, { speedMps: 1 }, { traffic: () => [box('car-1', 3, -7 + t)] });
    expect(practice.view().target?.id).toBe('ahead');
    run(practice, 5, { speedMps: 1 }, { traffic: () => [box('ped-1', 3, -4)] });
    expect(practice.view().target?.id).toBe('ahead');
  });

  it('stays marked after a contact, with facts from zero once the car is put back', () => {
    const practice = practise();
    choose(practice);
    step(practice, { speedMps: 8 }, { curbTouchBegan: true });
    practice.startOver();
    expect(practice.view().target?.id).toBe('ahead');
    expect(run(practice, 2, { ...inBay(3, -4), ...PARKED }).parked)
      .toMatchObject({ peakSpeedMps: 0, curbTouches: 0, elapsedSimulationS: expect.closeTo(2, 6) });
  });
});
