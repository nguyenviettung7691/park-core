import { describe, expect, it } from 'vitest';
import type { BodyPose, Indicator, VehicleTelemetry } from '../contracts';
import { indicatorLit } from '../render/asset-scene';
import type { PhysicsSnapshot, TyreEdgeState, WheelEdgeContact } from '../runtime-types';
import {
  collectStepEvents, createDrivingEventState, impactStrength, queueImpact, type DrivingEvent,
} from './driving-events';

const pose: BodyPose = { positionM: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
const none: WheelEdgeContact = { colliderId: null, kind: null, state: 'none' };

function edge(state: TyreEdgeState): WheelEdgeContact {
  return state === 'none' ? none : { colliderId: 'curb', kind: 'curb', state };
}

function snapshot(
  t: number,
  options: { speed?: number; indicator?: Indicator; wheel0?: TyreEdgeState; wheel1?: TyreEdgeState } = {},
): PhysicsSnapshot {
  const speed = options.speed ?? 1;
  const telemetry: VehicleTelemetry = {
    simulationTimeS: t, vehicleId: 'sedan', pose, headingRad: 0,
    signedSpeedMps: speed, totalSpeedMps: Math.abs(speed), angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'D', parkingBrake: false,
    indicator: options.indicator ?? 'off', brake: 0,
  };
  return {
    telemetry,
    wheelPoses: [pose, pose, pose, pose],
    wheelEdges: [edge(options.wheel0 ?? 'none'), edge(options.wheel1 ?? 'none'), none, none],
  };
}

const thumps = (events: readonly DrivingEvent[]) =>
  events.filter((event): event is Extract<DrivingEvent, { kind: 'thump' }> => event.kind === 'thump');

describe('driving step events', () => {
  it('collects one tick per lamp edge across steps', () => {
    const state = createDrivingEventState();
    const events: DrivingEvent[] = [];
    let previous = snapshot(0, { indicator: 'left' });
    let edges = 0;
    let rising = 0;
    for (let i = 1; i <= 120; i += 1) {
      const current = snapshot(i / 120, { indicator: 'left' });
      const before = indicatorLit(previous.telemetry, 'left');
      const after = indicatorLit(current.telemetry, 'left');
      if (before !== after) { edges += 1; if (after) rising += 1; }
      collectStepEvents(state, previous, current, events);
      previous = current;
    }
    const ticks = events.filter((event) => event.kind === 'tick');
    expect(edges).toBeGreaterThan(1);
    expect(ticks).toHaveLength(edges);
    expect(ticks.filter((event) => event.kind === 'tick' && event.on)).toHaveLength(rising);

    const off: DrivingEvent[] = [];
    let last = snapshot(0);
    for (let i = 1; i <= 120; i += 1) {
      const current = snapshot(i / 120);
      collectStepEvents(createDrivingEventState(), last, current, off);
      last = current;
    }
    expect(off).toHaveLength(0);
  });

  it('thumps on any edge state change while moving', () => {
    const pairs: [TyreEdgeState, TyreEdgeState][] = [
      ['none', 'touching'], ['touching', 'climbing'], ['climbing', 'over'], ['over', 'none'],
      ['over', 'climbing'], ['none', 'climbing'],
    ];
    for (const [from, to] of pairs) {
      const events: DrivingEvent[] = [];
      collectStepEvents(createDrivingEventState(), snapshot(1, { wheel0: from }),
        snapshot(1 + 1 / 120, { wheel0: to }), events);
      expect(thumps(events), `${from} -> ${to}`).toHaveLength(1);
    }
    const mount: DrivingEvent[] = [];
    collectStepEvents(createDrivingEventState(), snapshot(1), snapshot(1.01, { wheel0: 'touching' }), mount);
    const backOff: DrivingEvent[] = [];
    collectStepEvents(createDrivingEventState(), snapshot(1, { wheel0: 'touching' }), snapshot(1.01), backOff);
    expect(thumps(backOff)[0]!.strength).toBeLessThan(thumps(mount)[0]!.strength);

    const slow: DrivingEvent[] = [];
    collectStepEvents(createDrivingEventState(), snapshot(1, { speed: 0.01 }),
      snapshot(1.01, { speed: 0.01, wheel0: 'touching' }), slow);
    expect(slow).toHaveLength(0);
  });

  it('debounces each wheel', () => {
    const state = createDrivingEventState();
    const events: DrivingEvent[] = [];
    collectStepEvents(state, snapshot(1), snapshot(1.01, { wheel0: 'touching', wheel1: 'touching' }), events);
    collectStepEvents(state, snapshot(1.01, { wheel0: 'touching', wheel1: 'touching' }),
      snapshot(1.05, { wheel0: 'climbing', wheel1: 'touching' }), events);
    expect(thumps(events)).toHaveLength(2);
    collectStepEvents(state, snapshot(1.05, { wheel0: 'climbing', wheel1: 'touching' }),
      snapshot(1.2, { wheel0: 'over', wheel1: 'touching' }), events);
    expect(thumps(events)).toHaveLength(3);
  });

  it('scales impacts and debounces them', () => {
    expect(impactStrength(0.1)).toBe(0);
    expect(impactStrength(3)).toBe(1);
    expect(impactStrength(1.55)).toBeCloseTo(0.5);
    const state = createDrivingEventState();
    const events: DrivingEvent[] = [];
    queueImpact(state, 2, 1, events);
    queueImpact(state, 2, 1.1, events);
    expect(events).toEqual([{ kind: 'impact', strength: impactStrength(2) }]);
    queueImpact(state, 2, 1.4, events);
    expect(events).toHaveLength(2);
    queueImpact(createDrivingEventState(), 0.05, 1, events);
    expect(events).toHaveLength(2);
  });
});
