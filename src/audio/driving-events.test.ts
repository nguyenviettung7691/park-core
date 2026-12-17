import { describe, expect, it } from 'vitest';
import type { BodyPose, Indicator, VehicleTelemetry } from '../contracts';
import { indicatorLit } from '../render/asset-scene';
import type { PhysicsSnapshot, TyreEdgeState, WheelEdgeContact } from '../runtime-types';
import {
  collectStepEvents, createDrivingEventState, impactStrength, queueImpact, type DrivingEvent,
} from './driving-events';

const pose: BodyPose = { positionM: [0, 0, 0], rotation: [0, 0, 0, 1] };
const none: WheelEdgeContact = { colliderId: null, kind: null, state: 'none' };

function edge(state: TyreEdgeState, kind: 'curb' | 'wheel-stop' = 'curb'): WheelEdgeContact {
  return state === 'none' ? none : { colliderId: kind, kind, state };
}

function snapshot(
  t: number,
  options: {
    speed?: number; indicator?: Indicator; wheel0?: TyreEdgeState; wheel1?: TyreEdgeState;
    wheel1Kind?: 'curb' | 'wheel-stop'; gear?: VehicleTelemetry['gear']; parkingBrake?: boolean;
    hazard?: boolean; ignition?: boolean; wipers?: boolean; headlights?: boolean; seatbelt?: boolean;
  } = {},
): PhysicsSnapshot {
  const speed = options.speed ?? 1;
  const telemetry: VehicleTelemetry = {
    simulationTimeS: t, vehicleId: 'sedan', pose, headingRad: 0,
    signedSpeedMps: speed, totalSpeedMps: Math.abs(speed), angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: options.gear ?? 'D',
    parkingBrake: options.parkingBrake ?? false, headlights: options.headlights ?? false, wipers: options.wipers ?? false, ignition: options.ignition ?? true, seatbelt: options.seatbelt ?? false, hazard: options.hazard ?? false, indicator: options.indicator ?? 'off', brake: 0,
  };
  return {
    telemetry,
    wheelPoses: [pose, pose, pose, pose],
    wheelEdges: [edge(options.wheel0 ?? 'none'), edge(options.wheel1 ?? 'none', options.wheel1Kind), none, none],
  };
}

describe('switch events (#101)', () => {
  const run = (options: Parameters<typeof snapshot>[1]) => {
    const out: DrivingEvent[] = [];
    collectStepEvents(createDrivingEventState(), snapshot(0), snapshot(0.1, options), out);
    return out;
  };

  it('emits one event with the new state when a switch flips', () => {
    expect(run({ wipers: true })).toEqual([{ kind: 'wipers', on: true }]);
    expect(run({ headlights: true })).toEqual([{ kind: 'headlights', on: true }]);
    expect(run({ seatbelt: true })).toEqual([{ kind: 'seatbelt', on: true }]);
    expect(run({ ignition: false })).toEqual([{ kind: 'ignition', on: false }]);
  });

  it('emits nothing when no switch changed, and hazard is one event plus one tick', () => {
    expect(run({})).toEqual([]);
    expect(run({ hazard: true })).toEqual([{ kind: 'tick', on: true }, { kind: 'hazard', on: true }]);
  });
});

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

  it('ticks once per flash edge for hazard, and not at all for a signal with ignition off', () => {
    const run = (options: { hazard?: boolean; ignition?: boolean; indicator?: Indicator }) => {
      const events: DrivingEvent[] = [];
      let previous = snapshot(0, options);
      for (let i = 1; i <= 120; i += 1) {
        const current = snapshot(i / 120, options);
        collectStepEvents(createDrivingEventState(), previous, current, events);
        previous = current;
      }
      return events.filter((event) => event.kind === 'tick').length;
    };
    const single = run({ indicator: 'left' });
    expect(single).toBeGreaterThan(1);
    expect(run({ hazard: true })).toBe(single);
    expect(run({ indicator: 'left', ignition: false })).toBe(0);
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

  it('tags thumps with edge kind and target state', () => {
    const mount: DrivingEvent[] = [];
    collectStepEvents(createDrivingEventState(), snapshot(1), snapshot(1.01, { wheel0: 'touching' }), mount);
    expect(thumps(mount)).toEqual([{ kind: 'thump', strength: Math.min(1, 0.35 + 1 / 1.5), edge: 'curb', to: 'touching' }]);
    const leave: DrivingEvent[] = [];
    collectStepEvents(createDrivingEventState(),
      snapshot(1, { wheel1: 'touching', wheel1Kind: 'wheel-stop' }), snapshot(1.01), leave);
    expect(thumps(leave)).toEqual([
      { kind: 'thump', strength: Math.min(1, 0.35 + 1 / 1.5) * 0.5, edge: 'wheel-stop', to: 'none' },
    ]);
    const climb: DrivingEvent[] = [];
    collectStepEvents(createDrivingEventState(), snapshot(1, { wheel0: 'touching' }),
      snapshot(1.01, { wheel0: 'climbing' }), climb);
    expect(thumps(climb)[0]).toMatchObject({ edge: 'curb', to: 'climbing' });
  });

  it('emits gear, parking-brake and stalk events on change only', () => {
    const events: DrivingEvent[] = [];
    const state = createDrivingEventState();
    const before = snapshot(1, { speed: 0, gear: 'P', parkingBrake: true });
    const after = snapshot(1.01, { speed: 0, gear: 'R', parkingBrake: false, indicator: 'left' });
    collectStepEvents(state, before, after, events);
    const operations = events.filter((event) => event.kind !== 'tick');
    expect(operations).toEqual([
      { kind: 'gear' }, { kind: 'parking-brake', on: false }, { kind: 'stalk' },
    ]);
    const repeat: DrivingEvent[] = [];
    collectStepEvents(state, after, snapshot(1.02, { speed: 0, gear: 'R', indicator: 'left' }), repeat);
    expect(repeat.filter((event) => event.kind !== 'tick')).toEqual([]);
  });

  it('keeps relay ticks separate from the stalk', () => {
    const state = createDrivingEventState();
    const events: DrivingEvent[] = [];
    let previous = snapshot(0, { indicator: 'left' });
    for (let i = 1; i <= 120; i += 1) {
      const current = snapshot(i / 120, { indicator: 'left' });
      collectStepEvents(state, previous, current, events);
      previous = current;
    }
    expect(events.some((event) => event.kind === 'tick')).toBe(true);
    expect(events.some((event) => event.kind === 'stalk')).toBe(false);
  });
});
