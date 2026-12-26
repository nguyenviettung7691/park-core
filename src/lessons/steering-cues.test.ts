import { describe, expect, it } from 'vitest';
import type { StageId, VehicleId, VehicleTelemetry } from '../contracts';
import { createLessonSim, STEP_S } from './lesson-sim-test-utils';
import { updateParking } from './parking';
import { STAGE_IDS } from './stage-ids';
import { nextSteering, steeringLesson, type SteeringCue, type SteeringState } from './steering-cues';

const deg = Math.PI / 180;
const cars = ['sedan', 'cuv'] as const;

/** Where the car is, seen from the bay: metres to its right and back, degrees turned to the left. */
interface Place { x: number; z: number; leftDeg?: number; speed?: number; wheel?: number }

function learner(stageId: StageId, vehicleId: VehicleId) {
  const sim = createLessonSim(stageId, vehicleId);
  const { scenario, profile, curb } = sim;
  const start = sim.telemetry;
  sim.dispose();
  const lesson = steeringLesson(scenario, profile, curb);
  if (!lesson) throw new Error(`Lesson ${stageId} has no steering cues`);
  const { region } = scenario.target;
  const cos = Math.cos(region.headingRad), sin = Math.sin(region.headingRad);
  const gear = lesson.gear;
  const base: VehicleTelemetry = { ...start, gear, parkingBrake: false, brake: 0, ignition: true, seatbelt: true };
  let state: SteeringState | null = null;
  const at = ({ x, z, leftDeg = 0, speed = 0, wheel = 0 }: Place, more: Partial<VehicleTelemetry> = {}) => {
    const headingRad = region.headingRad + leftDeg * deg;
    const driven = more.gear ?? gear;
    return {
      ...base, headingRad, totalSpeedMps: speed, signedSpeedMps: driven === 'R' ? -speed : speed,
      steeringWheelRad: wheel * profile.steeringWheelLockRad,
      pose: {
        positionM: [region.centerM[0] + cos * x + sin * z, start.pose.positionM[1], region.centerM[2] - sin * x + cos * z],
        rotation: [0, Math.sin(headingRad / 2), 0, Math.cos(headingRad / 2)],
      },
      ...more,
    } as VehicleTelemetry;
  };
  /** The cue on the card after the car has been like this for a while. */
  const see = (telemetry: VehicleTelemetry, seconds = 0.5): SteeringCue | null => {
    const parking = updateParking(telemetry, profile, scenario.target, curb, 0, 0);
    for (let t = 0; t < seconds; t += STEP_S) state = nextSteering(state, lesson, telemetry, parking, STEP_S);
    return state!.shown;
  };
  return { at, see, start: { ...base }, get state() { return state!; } };
}

describe('steering cues', () => {
  it('exist in lessons 1 to 4 only', () => {
    const withCues = STAGE_IDS.filter((stageId) => {
      const sim = createLessonSim(stageId, 'sedan');
      sim.dispose();
      return steeringLesson(sim.scenario, sim.profile, sim.curb) !== null;
    });
    expect(withCues).toEqual([1, 2, 3, 4]);
  });

  it.each(cars)('start each lesson with the way in, and only when it is clear (%s)', (car) => {
    const first = ([1, 2, 3, 4] as const).map((stage) => {
      const one = learner(stage, car);
      return one.see(one.start);
    });
    expect(first).toEqual([
      { action: 'keep-straight', go: 'D', watch: 'gaps-ahead' },
      { action: 'keep-straight', go: 'R', watch: 'gaps-mirrors' },
      { action: 'full-right', go: 'D', watch: 'angle-lane' },
      { action: 'full-right', go: 'R', watch: 'angle-kerb' },
    ]);
  });

  it.each(cars)('lead through the S of parallel parking by where the car is (%s)', (car) => {
    const one = learner(4, car);
    one.see(one.start);
    expect(one.see(one.at({ x: -3.05, z: -6.2, leftDeg: 15, speed: 0.56, wheel: -1 }))?.action).toBe('full-right');
    expect(one.see(one.at({ x: -3.1, z: -4.9, leftDeg: 31, speed: 0.56, wheel: -1 })))
      .toEqual({ action: 'straighten', go: null, watch: 'cross-kerb' });
    expect(one.see(one.at({ x: -2.1, z: -3.2, leftDeg: 39, speed: 0.56 })))
      .toEqual({ action: 'full-left', go: null, watch: 'parallel-kerb' });
    expect(one.see(one.at({ x: 0.05, z: -0.6, leftDeg: 1, speed: 0.56, wheel: 1 }))?.action).toBe('stop');
  });

  it('do not depend on how long the car takes', () => {
    const one = learner(4, 'sedan');
    one.see(one.start);
    expect(one.see(one.at({ x: -3.05, z: -6.2, leftDeg: 15, wheel: -1 }), 60)?.action).toBe('full-right');
  });

  it('steer lightly back to the middle when a straight lesson drifts', () => {
    const one = learner(1, 'sedan');
    one.see(one.start);
    expect(one.see(one.at({ x: 0.45, z: 8, speed: 0.8 }))).toEqual({ action: 'light-left', go: null, watch: 'aim-front' });
    expect(one.see(one.at({ x: 0.3, z: 6, leftDeg: 4, speed: 0.8, wheel: 0.2 }))?.action).toBe('straighten');
    const back = learner(2, 'sedan');
    back.see(back.start);
    expect(back.see(back.at({ x: 0.45, z: -8, speed: 0.5 }))).toEqual({ action: 'light-left', go: null, watch: 'aim-rear' });
  });

  it.each(cars)('are silent once the car stands in place, and ask for the stop until then (%s)', (car) => {
    const one = learner(3, car);
    expect(one.see(one.at({ x: 0, z: 0, speed: 0.6 }))).toEqual({ action: 'stop', go: null, watch: 'in-place' });
    expect(one.see(one.at({ x: 0, z: 0 }))).toBeNull();
  });

  it('take a car that is parked in the wrong place through engine, gear and parking brake first', () => {
    const one = learner(4, 'cuv');
    const wrong = { x: -0.5, z: 0 };
    expect(one.see(one.at(wrong, { gear: 'P', parkingBrake: true, ignition: false }))).toEqual({ action: 'engine-on', go: null, watch: 'not-in-place' });
    const gear = one.see(one.at(wrong, { gear: 'P', parkingBrake: true }))!;
    expect(['gear-d', 'gear-r']).toContain(gear.action);
    expect(gear.watch).toBe(gear.action === 'gear-r' ? 'look-four' : 'look-ahead');
    const set = gear.action === 'gear-r' ? 'R' : 'D';
    expect(one.see(one.at(wrong, { gear: set, parkingBrake: true }))).toEqual({ action: 'parking-brake-off', go: null, watch: 'hold-brake' });
    expect(one.see(one.at(wrong, { gear: set }))).toMatchObject({ go: set });
  });

  it.each(cars)('send a learner who never turned in back to the start (%s)', (car) => {
    const one = learner(4, car);
    one.see(one.start);
    expect(one.see(one.at({ x: -2.9, z: 0.5, speed: 0.56 }))).toEqual({ action: 'stop', go: null, watch: 'too-late' });
    expect(one.see(one.at({ x: -2.9, z: 0.6 }))).toEqual({ action: 'gear-d', go: null, watch: 'look-ahead' });
    expect(one.see(one.at({ x: -2.9, z: 0.6 }, { gear: 'D' }))).toEqual({ action: 'keep-straight', go: 'D', watch: 'back-to-start' });
    // There, "roll back to the start" would no longer be true.
    expect(one.see(one.at({ x: -2.9, z: -7.2, speed: 0.8 }, { gear: 'D' }))).toEqual({ action: 'stop', go: null, watch: 'at-start' });
    expect(one.see(one.at({ x: -2.9, z: -7.3 }, { gear: 'D' }))).toEqual({ action: 'gear-r', go: null, watch: 'look-four' });
  });

  it('ask again, harder, when the car drives on past a stop', () => {
    const one = learner(3, 'sedan');
    one.see(one.start);
    one.see(one.at({ x: -0.1, z: 3.2, leftDeg: -34, speed: 0.8, wheel: 0 }));
    expect(one.see(one.at({ x: 0, z: 0.5, leftDeg: -1, speed: 0.8, wheel: 1 }))?.action).toBe('stop');
    expect(one.see(one.at({ x: 0, z: -0.8, leftDeg: 16, speed: 0.8, wheel: 1 }))).toEqual({ action: 'stop-now', go: null, watch: 'passed' });
  });

  it('do not press a learner who is already braking', () => {
    const one = learner(3, 'sedan');
    one.see(one.start);
    one.see(one.at({ x: -0.1, z: 3.2, leftDeg: -34, speed: 0.8, wheel: 0 }));
    expect(one.see(one.at({ x: 0, z: 0.5, leftDeg: -1, speed: 0.8, wheel: 1 }))?.action).toBe('stop');
    expect(one.see(one.at({ x: 0, z: -0.8, leftDeg: 16, speed: 0.3, wheel: 1 }, { brake: 0.8 }))?.action).toBe('stop');
  });

  it('turn a car that is askew at the start line parallel before it is stopped there', () => {
    const one = learner(1, 'sedan');
    const back = (x: number, z: number, leftDeg: number, speed = 0.5) =>
      one.see(one.at({ x, z, leftDeg, speed, wheel: speed ? -1 : 0 }, { gear: 'R' }));
    one.see(one.start);
    expect(one.see(one.at({ x: 2.87, z: 11.35, leftDeg: -54, speed: 0.8, wheel: -1 }))?.action).toBe('stop');
    expect(one.see(one.at({ x: 3.27, z: 11.07, leftDeg: -54 }))?.action).toBe('gear-r');
    expect(back(3.27, 11.07, -54, 0)).toMatchObject({ action: 'straighten', go: 'R' });
    expect(back(3.03, 11.24, -54)).toMatchObject({ action: 'stop', watch: 'before-turning' });
    expect(back(2.84, 11.38, -54, 0)).toMatchObject({ action: 'full-right', go: 'R', watch: 'parallel-bay' });
    expect(back(1.5, 12.4, -35)).toMatchObject({ action: 'full-right', watch: 'parallel-bay' });
    expect(back(0.05, 13.8, -3)).toMatchObject({ action: 'stop' });
  });

  it('move a car away from the kerb forwards, never by swinging its nose into it', () => {
    const one = learner(4, 'sedan');
    expect(one.see(one.at({ x: 0.2, z: 0 }))?.action).toBe('gear-d');
  });

  it('hold a cue until the next one has lasted, and keep the same object while nothing changes', () => {
    const one = learner(4, 'sedan');
    const first = one.see(one.start);
    one.see(one.at({ x: -3.1, z: -4.9, leftDeg: 31, speed: 0.56, wheel: -1 }), 0.1);
    expect(one.state.shown).toBe(first);
    one.see(one.at({ x: -3.1, z: -4.9, leftDeg: 31, speed: 0.56, wheel: -1 }), 0.3);
    const second = one.state.shown;
    expect(second?.action).toBe('straighten');
    one.see(one.at({ x: -3.05, z: -4.8, leftDeg: 32, speed: 0.56, wheel: -0.6 }), 0.3);
    expect(one.state.shown).toBe(second);
  });
});
