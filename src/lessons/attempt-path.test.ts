import { serialize } from 'node:v8';
import { describe, expect, it } from 'vitest';
import type { AttemptPath, OrientedRegion, SensorSnapshot, VehicleTelemetry } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { createPathRecorder, MOST_MOMENTS, readPath, type PathRecorder } from './attempt-path';

const STEP_S = 1 / 120;
const BAY: OrientedRegion = { centerM: [2.9, 0, -5], halfWidthM: 1.25, halfLengthM: 3.5, headingRad: Math.PI / 2 };

/** Only what the recorder reads. */
function car(simulationTimeS: number, xM: number, zM: number, headingRad = 0, speedMps = 0): VehicleTelemetry {
  return {
    simulationTimeS, headingRad, signedSpeedMps: speedMps, totalSpeedMps: Math.abs(speedMps),
    pose: { positionM: [xM, 0.52, zM], rotation: [0, Math.sin(headingRad / 2), 0, Math.cos(headingRad / 2)] },
  } as unknown as VehicleTelemetry;
}

/** Drives straight along z, step by step, and says where and when it ends. */
function drive(recorder: PathRecorder, legs: readonly (readonly [speedMps: number, forS: number])[]) {
  let step = 0, z = 0;
  let last = car(0, 0, 0);
  for (const [speedMps, forS] of legs) {
    for (let i = 0; i < Math.round(forS / STEP_S); i++) {
      step++;
      z -= speedMps * STEP_S;
      last = car(step * STEP_S, 0, z, 0, speedMps);
      recorder.step(last, null);
    }
  }
  return last;
}

const readings = (sampledAtS: number, distances: Readonly<Record<string, number>>): SensorSnapshot => ({
  sampledAtS,
  readings: Object.entries(distances).map(([id, distanceM]) => ({ id, distanceM, obstacleId: '1', band: 'red' })),
}) as unknown as SensorSnapshot;

describe('recording where the car goes in a lesson (#205)', () => {
  it('keeps the start, a moment about every 20 cm, and the exact end', () => {
    const recorder = createPathRecorder(profiles.sedan, BAY);
    const end = drive(recorder, [[1, 5]]);
    const { moments } = readPath(recorder.finish(end, null));

    expect(moments[0]).toEqual({ atS: 0, xM: 0, zM: -0.01, headingRad: 0 });
    expect(moments.at(-1)).toEqual({ atS: 5, xM: 0, zM: -5, headingRad: 0 });
    expect(moments.length).toBeGreaterThanOrEqual(23);
    expect(moments.length).toBeLessThanOrEqual(27);
    moments.slice(1, -1).forEach((moment, index) =>
      expect(moments[index]!.zM - moment.zM).toBeCloseTo(0.2, 1));
  });

  it('keeps when the car stopped on the way and for how long, and nothing more while it stands', () => {
    const recorder = createPathRecorder(profiles.sedan, BAY);
    const end = drive(recorder, [[0, 3], [1, 2.5], [0, 30], [-1, 1], [0, 1.5], [1, 0.5]]);
    const { moments, stops } = readPath(recorder.finish(end, null));

    expect(stops).toHaveLength(2);
    expect(stops[0]!.atS).toBeCloseTo(5.5, 0);
    expect(stops[0]!.forS).toBeGreaterThan(29.5);
    expect(stops[0]!.forS).toBeLessThan(30.5);
    expect(moments[stops[0]!.moment]!.zM).toBeCloseTo(-2.5, 1);
    expect(stops[1]!.forS).toBeCloseTo(1.5, 0);
    expect(moments[stops[1]!.moment]!.zM).toBeCloseTo(-1.5, 1);
    expect(moments.length).toBeLessThan(30);
  });

  it('does not call the wait at the start, or standing at the end, a stop on the way', () => {
    const recorder = createPathRecorder(profiles.sedan, BAY);
    const end = drive(recorder, [[0, 4], [1, 2], [0, 4]]);
    const { moments, stops } = readPath(recorder.finish(end, null));

    expect(stops).toEqual([]);
    expect(moments.at(-1)!.atS).toBe(10);
  });

  it('does not call a short hesitation or slow rolling a stop', () => {
    const recorder = createPathRecorder(profiles.sedan, BAY);
    const end = drive(recorder, [[1, 2], [0, 0.2], [1, 1], [0.09, 6], [1, 1]]);
    expect(readPath(recorder.finish(end, null)).stops).toEqual([]);
  });

  it('keeps a long drive in the same room, coarser but whole', () => {
    const recorder = createPathRecorder(profiles.sedan, BAY);
    const legs = Array.from({ length: 60 }, (_, i) => [i % 2 ? -1 : 1, 12] as const);
    const end = drive(recorder, legs);
    const { moments } = readPath(recorder.finish(end, null));

    expect(moments.length).toBeLessThanOrEqual(MOST_MOMENTS);
    expect(moments.length).toBeGreaterThan(MOST_MOMENTS / 4);
    expect(moments[0]!.atS).toBe(0);
    expect(moments.at(-1)).toMatchObject({ atS: 720, zM: 0 });
    // No part of the drive is left out: the car is never lost sight of for longer than there and back.
    moments.slice(1).forEach((moment, index) => expect(moment.atS - moments[index]!.atS).toBeLessThan(24));
  });

  it('stays in its room when the car stops hundreds of times', () => {
    const recorder = createPathRecorder(profiles.sedan, BAY);
    const end = drive(recorder, Array.from({ length: 800 }, (_, i) => [i % 2 ? 0 : i % 4 ? -1 : 1, 1] as const));
    expect(readPath(recorder.finish(end, null)).moments.length).toBeLessThanOrEqual(MOST_MOMENTS);
  });

  it('takes at most 2.5 KB of room when saved, and about 1 KB for an ordinary lesson', () => {
    const wander = (metres: number) => {
      const recorder = createPathRecorder(profiles.sedan, BAY);
      let last = car(0, 0, 0);
      for (let step = 1; step <= metres * 120; step++) {
        const angle = step / 1200;
        last = car(step * STEP_S, 14 * Math.sin(angle), 14 * Math.cos(angle), Math.atan2(Math.sin(angle), Math.cos(angle)), 1);
        recorder.step(last, null);
      }
      return serialize(recorder.finish(last, [1.23, 4.56])).length;
    };
    expect(wander(20)).toBeLessThan(1300);
    expect(wander(39)).toBeLessThan(2560);
    expect(wander(400)).toBeLessThan(2560);
  });

  describe('the place it is about', () => {
    it('is the place of the failure, at the end of the drive', () => {
      const recorder = createPathRecorder(profiles.sedan, BAY);
      const end = drive(recorder, [[1, 3]]);
      expect(readPath(recorder.finish(end, [0.904, -5.117])).place).toEqual({ atS: 3, xM: 0.9, zM: -5.12 });
    });

    it('is otherwise what the sensors came closest to, where it was', () => {
      const recorder = createPathRecorder(profiles.sedan, BAY);
      recorder.step(car(1, 0, 0), readings(1, { 'front-center': 1.5, 'rear-right-outer': 2 }));
      // Heading a quarter turn left: the car faces -x, and its rear is 2.485 m behind its middle.
      recorder.step(car(2, 5, 3, Math.PI / 2), readings(2, { 'front-center': 1.4, 'rear-center': 0.4 }));
      const last = car(3, 9, 9);
      recorder.step(last, readings(3, { 'front-center': 0.9 }));
      expect(readPath(recorder.finish(last, null)).place).toEqual({ atS: 2, xM: 7.89, zM: 3 });
    });

    it('follows a sensor that looks sideways', () => {
      const recorder = createPathRecorder(profiles.sedan, BAY);
      const only = car(1, 0, 0);
      recorder.step(only, readings(1, { 'front-right-outer': 1 }));
      // From the right end of the front bumper, 60 degrees to the right of straight ahead.
      expect(readPath(recorder.finish(only, null)).place)
        .toEqual({ atS: 1, xM: 1.77, zM: Math.round((-2.115 - 0.5) * 100) / 100 });
    });

    it('is none when no sensor read anything', () => {
      const recorder = createPathRecorder(profiles.sedan, BAY);
      const only = car(1, 0, 0);
      recorder.step(only, readings(1, {}));
      expect(readPath(recorder.finish(only, null)).place).toBeNull();
    });
  });

  it('gives back the bay it was about', () => {
    const recorder = createPathRecorder(profiles.sedan, BAY);
    const only = car(1, 0, 0);
    recorder.step(only, null);
    const { bay } = readPath(recorder.finish(only, null));
    expect(bay.centerM).toEqual([2.9, 0, -5]);
    expect(bay.halfWidthM).toBe(1.25);
    expect(bay.halfLengthM).toBe(3.5);
    expect(bay.headingRad).toBeCloseTo(Math.PI / 2, 3);
  });

  it('says which way the car rolled to each moment', () => {
    const recorder = createPathRecorder(profiles.sedan, BAY);
    const end = drive(recorder, [[1, 2], [0, 1], [-1, 1]]);
    const { ways, moments } = readPath(recorder.finish(end, null));
    expect(ways).toHaveLength(moments.length);
    expect(ways[0]).toBe('still');
    expect(ways[1]).toBe('forward');
    expect(ways.at(-1)).toBe('back');
    expect(ways.filter((way) => way === 'still')).toHaveLength(2);
  });

  it('writes whole numbers only, so that they stay small', () => {
    const recorder = createPathRecorder(profiles.cuv, BAY);
    const path: AttemptPath = recorder.finish(drive(recorder, [[1.3, 4]]), [0.123456, 1.98765]);
    for (const value of [...path.moments, ...path.bay, ...path.place!]) expect(Number.isInteger(value)).toBe(true);
  });
});
