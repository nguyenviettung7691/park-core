import { describe, expect, it, vi } from 'vitest';
import type { BodyPose, VehicleTelemetry } from '../contracts';
import type { PhysicsSnapshot, WheelEdgeContact } from '../runtime-types';
import { createDrivingSounds } from './driving';
import type { DrivingEvent } from './driving-events';
import { DUCK_FACTOR } from './mix';
import { RecordingContext } from '../test/fake-audio';

const pose: BodyPose = { positionM: [0, 0, 0], rotation: [0, 0, 0, 1] };
const none: WheelEdgeContact = { colliderId: null, kind: null, state: 'none' };
const curb: WheelEdgeContact = { colliderId: 'curb', kind: 'curb', state: 'touching' };

function snapshot(t: number, overrides: Partial<VehicleTelemetry> = {}, wheel0 = none): PhysicsSnapshot {
  return {
    telemetry: {
      simulationTimeS: t, vehicleId: 'sedan', pose, headingRad: 0, signedSpeedMps: 1,
      totalSpeedMps: 1, angularSpeedRadps: 0, steeringWheelRad: 0, frontWheelAnglesRad: [0, 0],
      gear: 'D', parkingBrake: false, indicator: 'off', brake: 0, throttle: 0.5, ...overrides,
    },
    wheelPoses: [pose, pose, pose, pose],
    wheelEdges: [wheel0, none, none, none],
  };
}

function setup() {
  const context = new RecordingContext();
  const sounds = createDrivingSounds(context as unknown as AudioContext,
    context.destination as unknown as AudioNode);
  return { context, sounds, bus: context.gains[0]! };
}

describe('driving sounds', () => {
  it('builds continuous voices once', () => {
    const { context, sounds } = setup();
    const oscillators = context.oscillators.length;
    const filters = context.filters.length;
    const sources = context.sources.length;
    expect(oscillators).toBeGreaterThanOrEqual(2);
    sounds.update({ snapshot: snapshot(0), events: [] });
    sounds.update({ snapshot: snapshot(1 / 120, {}, curb), events: [] });
    expect(context.oscillators).toHaveLength(oscillators);
    expect(context.filters).toHaveLength(filters);
    expect(context.sources).toHaveLength(sources);
    sounds.dispose();
  });

  it('plays one buffer source per one-shot event and reports its tail', () => {
    const { context, sounds } = setup();
    const before = context.sources.length;
    const events: DrivingEvent[] = [{ kind: 'impact', strength: 1 }];
    sounds.update({ snapshot: snapshot(0), events });
    expect(context.sources).toHaveLength(before + 1);
    expect(sounds.tailS()).toBeGreaterThan(0);
    expect(sounds.tailS()).toBeLessThanOrEqual(0.6);
    context.currentTime = 1;
    expect(sounds.tailS()).toBe(0);
    sounds.update({ snapshot: snapshot(1), events: [{ kind: 'tick', on: true }, { kind: 'thump', strength: 0.5 }] });
    expect(context.sources).toHaveLength(before + 3);
    sounds.dispose();
  });

  it('ducks while a warning is active', () => {
    const { sounds, bus } = setup();
    sounds.setLevel(0.3);
    expect(bus.gain.value).toBeCloseTo(0.3);
    sounds.setDucked(true);
    expect(bus.gain.value).toBeCloseTo(0.3 * DUCK_FACTOR);
    sounds.setDucked(false);
    expect(bus.gain.value).toBeCloseTo(0.3);
    sounds.dispose();
  });

  it('silences continuous voices', () => {
    const { context, sounds } = setup();
    for (let i = 0; i < 60; i += 1) {
      sounds.update({ snapshot: snapshot(i / 120, {}, curb), events: [] });
    }
    const voiceGains = context.gains.slice(1, 3);
    expect(voiceGains.every((gain) => gain.gain.value > 0)).toBe(true);
    sounds.silenceContinuous();
    expect(voiceGains.every((gain) => gain.gain.value === 0)).toBe(true);
    sounds.dispose();
    expect(context.oscillators.slice(0, 2).every((osc) => osc.stop.mock.calls.length === 1)).toBe(true);
  });
});
