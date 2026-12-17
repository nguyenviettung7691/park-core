import { describe, expect, it } from 'vitest';
import type { BodyPose, VehicleTelemetry } from '../contracts';
import type { DrivingEvent } from '../audio/driving-events';
import type { PhysicsSnapshot, TyreEdgeState, WheelEdgeContact } from '../runtime-types';
import {
  createRumbleState, MAX_EFFECT_MS, rumbleFrame, rumbleStop, SCRUB_PIECE_MS,
  type RumbleAction, type RumbleSettings,
} from './rumble-model';

const pose: BodyPose = { positionM: [0, 0, 0], rotation: [0, 0, 0, 1] };
const none: WheelEdgeContact = { colliderId: null, kind: null, state: 'none' };
const on: RumbleSettings = { enabled: true, intensity: 0.7 };

function snapshot(
  options: {
    speed?: number; wheel0?: TyreEdgeState; kind?: 'curb' | 'wheel-stop'; wheel1?: TyreEdgeState;
    timeS?: number; steer?: number; brake?: number; throttle?: number; ignition?: boolean;
  } = {},
): PhysicsSnapshot {
  const speed = options.speed ?? 1;
  const kind = options.kind ?? 'curb';
  const edge = (state: TyreEdgeState | undefined): WheelEdgeContact =>
    !state || state === 'none' ? none : { colliderId: kind, kind, state };
  const telemetry: VehicleTelemetry = {
    simulationTimeS: options.timeS ?? 0, vehicleId: 'sedan', pose, headingRad: 0,
    signedSpeedMps: speed, totalSpeedMps: Math.abs(speed), angularSpeedRadps: 0,
    steeringWheelRad: options.steer ?? 0, frontWheelAnglesRad: [0, 0], gear: 'D', parkingBrake: false,
    headlights: false,
    wipers: false, ignition: options.ignition ?? true, seatbelt: false, hazard: false,
    indicator: 'off', brake: options.brake ?? 0, throttle: options.throttle ?? 0,
  };
  return { telemetry, wheelPoses: [pose, pose, pose, pose], wheelEdges: [edge(options.wheel0), edge(options.wheel1), none, none] };
}

const quiet = snapshot();
const rubbing = snapshot({ wheel0: 'touching' });
const bump = (strength: number): DrivingEvent => ({ kind: 'thump', strength, edge: 'wheel-stop', to: 'touching' });
const climb: DrivingEvent = { kind: 'thump', strength: 1, edge: 'curb', to: 'climbing' };
const impact = (strength: number): DrivingEvent => ({ kind: 'impact', strength });

function played(action: RumbleAction) {
  if (action?.type !== 'play') throw new Error(`expected play, got ${JSON.stringify(action)}`);
  return action.effect;
}

describe('rumble model', () => {
  it('scrubs only on curbs while moving', () => {
    const effect = played(rumbleFrame(createRumbleState(), { snapshot: rubbing, events: [] }, 0, on));
    expect(effect.strong).toBe(0);
    expect(effect.weak).toBeGreaterThanOrEqual(0.15 * 0.7 - 1e-9);
    expect(effect.weak).toBeLessThanOrEqual(0.35 * 0.7 + 1e-9);
    expect(effect.durationMs).toBe(SCRUB_PIECE_MS);
    expect(rumbleFrame(createRumbleState(),
      { snapshot: snapshot({ wheel0: 'touching', kind: 'wheel-stop' }), events: [] }, 0, on)).toBeNull();
    expect(rumbleFrame(createRumbleState(),
      { snapshot: snapshot({ wheel0: 'touching', speed: 0.02 }), events: [] }, 0, on)).toBeNull();
    const fast = played(rumbleFrame(createRumbleState(),
      { snapshot: snapshot({ wheel0: 'touching', wheel1: 'touching', speed: 5 }), events: [] }, 0, on));
    expect(fast.weak).toBeGreaterThan(effect.weak);
    expect(fast.weak).toBeLessThanOrEqual(0.35 * 0.7 + 1e-9);
  });

  it('refreshes scrub at most every 80 ms', () => {
    const state = createRumbleState();
    const plays: RumbleAction[] = [];
    for (let t = 0; t <= 2000; t += 16) {
      const action = rumbleFrame(state, { snapshot: rubbing, events: [] }, t, on);
      if (action) plays.push(action);
    }
    expect(plays.length).toBeGreaterThanOrEqual(20);
    expect(plays.length).toBeLessThanOrEqual(26);
    for (const action of plays) expect(played(action).durationMs).toBe(120);
  });

  it('resets once when scrub ends', () => {
    const state = createRumbleState();
    played(rumbleFrame(state, { snapshot: rubbing, events: [] }, 0, on));
    expect(rumbleFrame(state, { snapshot: quiet, events: [] }, 16, on)).toEqual({ type: 'reset' });
    expect(rumbleFrame(state, { snapshot: quiet, events: [] }, 32, on)).toBeNull();
  });

  it('makes a climb stronger than a bump and scales impacts', () => {
    expect(played(rumbleFrame(createRumbleState(), { snapshot: quiet, events: [climb] }, 0, on)))
      .toEqual({ strong: expect.closeTo(0.56), weak: expect.closeTo(0.35), durationMs: 160 });
    expect(played(rumbleFrame(createRumbleState(), { snapshot: quiet, events: [bump(1)] }, 0, on)))
      .toEqual({ strong: expect.closeTo(0.42), weak: expect.closeTo(0.21), durationMs: 90 });
    expect(played(rumbleFrame(createRumbleState(), { snapshot: quiet, events: [impact(1)] }, 0, on)))
      .toEqual({ strong: expect.closeTo(0.7), weak: expect.closeTo(0.56), durationMs: 400 });
    expect(played(rumbleFrame(createRumbleState(), { snapshot: quiet, events: [impact(0)] }, 0, on)))
      .toEqual({ strong: expect.closeTo(0.28), weak: expect.closeTo(0.21), durationMs: 200 });
  });

  it('keeps a slow bump strong enough to feel', () => {
    // A tyre backing off a wheel stop at creep speed: thump strength about 0.2.
    expect(played(rumbleFrame(createRumbleState(), { snapshot: quiet, events: [bump(0.2)] }, 0, on)))
      .toEqual({ strong: expect.closeTo(0.4 * 0.7), weak: expect.closeTo(0.21), durationMs: 90 });
  });

  it('taps lightly for operations and ignores relay ticks', () => {
    const one = (event: DrivingEvent) => rumbleFrame(createRumbleState(), { snapshot: quiet, events: [event] }, 0, on);
    expect(played(one({ kind: 'gear' })))
      .toEqual({ strong: expect.closeTo(0.21), weak: expect.closeTo(0.35), durationMs: 90 });
    expect(played(one({ kind: 'parking-brake', on: true })))
      .toEqual({ strong: expect.closeTo(0.42), weak: expect.closeTo(0.35), durationMs: 140 });
    expect(played(one({ kind: 'stalk' }))).toEqual({ strong: 0, weak: expect.closeTo(0.105), durationMs: 35 });
    expect(one({ kind: 'tick', on: true })).toBeNull();
  });

  describe('continuous layers (#101)', () => {
    const frame = (options: Parameters<typeof snapshot>[0]) => ({ snapshot: snapshot(options), events: [] });

    it('steering rumbles by how fast the wheel turns, only while moving', () => {
      const state = createRumbleState();
      expect(rumbleFrame(state, frame({ timeS: 0, steer: 0 }), 0, on)).toBeNull();
      const turning = played(rumbleFrame(state, frame({ timeS: 0.1, steer: 0.3 }), 100, on));
      expect(turning.strong).toBe(0);
      expect(turning.weak).toBeCloseTo((0.05 + 0.07) * 0.7);
      // Wheel held still: the layer goes quiet.
      expect(rumbleFrame(state, frame({ timeS: 0.2, steer: 0.3 }), 200, on)).toEqual({ type: 'reset' });
      // Turning a stopped car does nothing.
      const stopped = createRumbleState();
      rumbleFrame(stopped, frame({ timeS: 0, steer: 0, speed: 0 }), 0, on);
      expect(rumbleFrame(stopped, frame({ timeS: 0.1, steer: 0.5, speed: 0 }), 100, on)).toBeNull();
    });

    it('brake rumbles lightly with pressure while moving', () => {
      const light = played(rumbleFrame(createRumbleState(), frame({ brake: 0.5 }), 0, on));
      expect(light.weak).toBeCloseTo((0.04 + 0.03) * 0.7);
      const hard = played(rumbleFrame(createRumbleState(), frame({ brake: 1 }), 0, on));
      expect(hard.weak).toBeCloseTo(0.1 * 0.7);
      expect(rumbleFrame(createRumbleState(), frame({ brake: 1, speed: 0 }), 0, on)).toBeNull();
    });

    it('gas stays within 0.05-0.15 and wobbles with time', () => {
      const weaks = new Set<number>();
      for (let ms = 0; ms < 1000; ms += 90) {
        const effect = played(rumbleFrame(createRumbleState(), frame({ throttle: 1, speed: 3 }), ms, on));
        expect(effect.weak).toBeGreaterThanOrEqual(0.05 * 0.7 - 1e-9);
        expect(effect.weak).toBeLessThanOrEqual(0.15 * 0.7 + 1e-9);
        weaks.add(Math.round(effect.weak * 1e6));
      }
      expect(weaks.size).toBeGreaterThan(2);
      expect(rumbleFrame(createRumbleState(), frame({ throttle: 0 }), 0, on)).toBeNull();
    });

    it('engine off silences every layer', () => {
      const state = createRumbleState();
      rumbleFrame(state, frame({ timeS: 0, ignition: false }), 0, on);
      expect(rumbleFrame(state,
        frame({ timeS: 0.1, steer: 0.5, brake: 1, throttle: 1, ignition: false }), 100, on)).toBeNull();
    });

    it('adds to the curb scrub and refreshes at most every 80 ms', () => {
      const state = createRumbleState();
      const withGas = played(rumbleFrame(state, frame({ wheel0: 'touching', throttle: 1 }), 0, on));
      const scrubOnly = played(rumbleFrame(createRumbleState(), frame({ wheel0: 'touching' }), 0, on));
      expect(withGas.weak).toBeGreaterThan(scrubOnly.weak);
      expect(rumbleFrame(state, frame({ wheel0: 'touching', throttle: 1 }), 50, on)).toBeNull();
    });
  });

  describe('switch feel (#101)', () => {
    const at = (state: ReturnType<typeof createRumbleState>, ms: number, events: DrivingEvent[] = []) =>
      rumbleFrame(state, { snapshot: quiet, events }, ms, on);

    it('wipers swish twice', () => {
      const state = createRumbleState();
      expect(played(at(state, 0, [{ kind: 'wipers', on: true }])))
        .toEqual({ strong: 0, weak: expect.closeTo(0.315), durationMs: 70 });
      expect(at(state, 100)).toBeNull();
      expect(played(at(state, 160))).toEqual({ strong: 0, weak: expect.closeTo(0.315), durationMs: 70 });
      expect(at(state, 240)).toEqual({ type: 'reset' });
    });

    it('headlights ask for a trigger pulse and carry a dual-rumble fallback', () => {
      expect(played(at(createRumbleState(), 0, [{ kind: 'headlights', on: true }])))
        .toEqual({ strong: 0, weak: 0, durationMs: 90, trigger: expect.closeTo(0.35),
          fallback: { strong: expect.closeTo(0.14), weak: expect.closeTo(0.245) } });
    });

    it('seatbelt clicks twice, hazard once', () => {
      const state = createRumbleState();
      expect(played(at(state, 0, [{ kind: 'seatbelt', on: true }])))
        .toEqual({ strong: expect.closeTo(0.175), weak: expect.closeTo(0.21), durationMs: 25 });
      expect(at(state, 40)).toBeNull();
      expect(played(at(state, 85)).durationMs).toBe(25);
      expect(played(at(createRumbleState(), 0, [{ kind: 'hazard', on: true }])))
        .toEqual({ strong: expect.closeTo(0.105), weak: expect.closeTo(0.14), durationMs: 25 });
    });

    it('ignition on cranks five times, kicks, then settles into a fading idle', () => {
      const state = createRumbleState();
      const timeline: (ReturnType<typeof at>)[] = [];
      let t = 0;
      timeline.push(at(state, t, [{ kind: 'ignition', on: true }]));
      const plays: { t: number; e: ReturnType<typeof played> }[] = [{ t: 0, e: played(timeline[0]!) }];
      for (t = 10; t <= 1500; t += 10) {
        const a = at(state, t);
        if (a?.type === 'play') plays.push({ t, e: a.effect });
      }
      expect(plays.map((p) => p.t)).toEqual([0, 140, 280, 420, 560, 700, 820, 920, 1020, 1120, 1220, 1320]);
      for (const p of plays.slice(0, 5)) {
        expect(p.e).toEqual({ strong: expect.closeTo(0.245), weak: expect.closeTo(0.35), durationMs: 80 });
      }
      expect(plays[5]!.e).toEqual({ strong: expect.closeTo(0.63), weak: expect.closeTo(0.42), durationMs: 120 });
      const idle = plays.slice(6).map((p) => p.e.weak);
      expect(idle).toHaveLength(6);
      for (let i = 1; i < idle.length; i += 1) expect(idle[i]!).toBeLessThan(idle[i - 1]!);
      expect(plays.slice(6).every((p) => p.e.strong === 0 && p.e.durationMs === 100)).toBe(true);
    });

    it('ignition off thuds once and cancels the pending start sequence', () => {
      const state = createRumbleState();
      at(state, 0, [{ kind: 'ignition', on: true }]);
      expect(played(at(state, 150, [{ kind: 'ignition', on: false }])))
        .toEqual({ strong: expect.closeTo(0.35), weak: expect.closeTo(0.21), durationMs: 100 });
      for (let t = 160; t <= 1500; t += 10) {
        const a = at(state, t);
        expect(a === null || a.type === 'reset').toBe(true);
      }
    });

    it('keeps every idle piece of the start sequence when frames arrive unevenly', () => {
      const state = createRumbleState();
      const idle: number[] = [];
      const collect = (a: ReturnType<typeof at>) => {
        if (a?.type === 'play' && a.effect.strong === 0 && a.effect.durationMs === 100) idle.push(a.effect.weak);
      };
      collect(at(state, 0, [{ kind: 'ignition', on: true }]));
      for (let t = 0, odd = false; t < 2500; odd = !odd) {
        t += odd ? 23 : 10;
        collect(at(state, t));
      }
      expect(idle).toHaveLength(6);
      for (let i = 1; i < idle.length; i += 1) expect(idle[i]!).toBeLessThan(idle[i - 1]!);
    });

    it('keeps short clicks short while a continuous layer is active', () => {
      const gas = { snapshot: snapshot({ throttle: 1, speed: 0.5 }), events: [{ kind: 'hazard', on: true } as DrivingEvent] };
      const click = played(rumbleFrame(createRumbleState(), gas, 0, on));
      expect(click.durationMs).toBe(25);
      expect(click.weak).toBeGreaterThanOrEqual(0.2 * 0.7 - 1e-9);
    });

    it('a headlight trigger pulse carries only the continuous level on the body motors', () => {
      const still = played(at(createRumbleState(), 0, [{ kind: 'headlights', on: true }]));
      expect(still).toMatchObject({ strong: 0, weak: 0, trigger: expect.closeTo(0.35) });
      expect(still.fallback).toEqual({ strong: expect.closeTo(0.14), weak: expect.closeTo(0.245) });
      const rub = played(rumbleFrame(createRumbleState(),
        { snapshot: rubbing, events: [{ kind: 'headlights', on: true }] }, 0, on));
      expect(rub.weak).toBeGreaterThan(0);
      expect(rub.durationMs).toBe(SCRUB_PIECE_MS);
    });

    it('resumes the continuous rub as soon as a short click ends', () => {
      const state = createRumbleState();
      const plays: { t: number; ms: number }[] = [];
      for (let t = 0; t <= 160; t += 16) {
        const events: DrivingEvent[] = t === 32 ? [{ kind: 'hazard', on: true }] : [];
        const a = rumbleFrame(state, { snapshot: rubbing, events }, t, on);
        if (a?.type === 'play') plays.push({ t, ms: a.effect.durationMs });
      }
      expect(plays.slice(0, 2)).toEqual([{ t: 0, ms: SCRUB_PIECE_MS }, { t: 32, ms: 25 }]);
      // The click ends at 57 ms; the rub is back on the next frame, not 80 ms after the click began.
      expect(plays[2]!.t).toBeLessThanOrEqual(73);
    });

    it('plays late sequence pieces one after another instead of cutting each other', () => {
      const state = createRumbleState();
      const crank: number[] = [];
      for (let t = 0; t <= 1500; t += 16) {
        const events: DrivingEvent[] = t === 0 ? [impact(1)] : t === 16 ? [{ kind: 'ignition', on: true }] : [];
        const a = rumbleFrame(state, { snapshot: quiet, events }, t, on);
        if (a?.type === 'play' && a.effect.durationMs === 80) crank.push(t);
      }
      expect(crank).toHaveLength(5);
      for (let i = 1; i < crank.length; i += 1) expect(crank[i]! - crank[i - 1]!).toBeGreaterThanOrEqual(80);
    });

    it('a stop resets an older strong effect even while a late piece waits behind it', () => {
      const state = createRumbleState();
      rumbleFrame(state, { snapshot: quiet, events: [impact(1)] }, 0, on);
      rumbleFrame(state, { snapshot: quiet, events: [{ kind: 'wipers', on: true }] }, 50, on);
      for (let t = 66; t <= 250; t += 16) rumbleFrame(state, { snapshot: quiet, events: [] }, t, on);
      expect(rumbleStop(state, 250)).toBe('reset');
    });

    it('a weaker piece does not cut a stronger one that is still running', () => {
      const state = createRumbleState();
      played(at(state, 0, [impact(1)]));
      expect(at(state, 20, [{ kind: 'hazard', on: true }])).toBeNull();
    });

    it('reset and stop drop pending pieces', () => {
      const state = createRumbleState();
      at(state, 0, [{ kind: 'wipers', on: true }]);
      expect(rumbleFrame(state, { snapshot: quiet, events: [] }, 50, { enabled: false, intensity: 0.7 }))
        .toEqual({ type: 'reset' });
      expect(at(state, 200)).toBeNull();
      const stopped = createRumbleState();
      at(stopped, 0, [{ kind: 'seatbelt', on: true }]);
      rumbleStop(stopped, 10);
      // The first click rings out; the second never plays, and only a reset is owed.
      expect(at(stopped, 100)).toEqual({ type: 'reset' });
      expect(at(stopped, 200)).toBeNull();
    });
  });

  it('picks the strongest of many queued events', () => {
    const effect = played(rumbleFrame(createRumbleState(), {
      snapshot: quiet, events: [{ kind: 'stalk' }, bump(0.3), impact(0.5), { kind: 'gear' }],
    }, 0, on));
    expect(effect.durationMs).toBe(300);
  });

  it('drops a weaker one-shot and holds scrub until a one-shot ends', () => {
    const state = createRumbleState();
    expect(played(rumbleFrame(state, { snapshot: rubbing, events: [impact(0.5)] }, 0, on)).durationMs).toBe(300);
    expect(rumbleFrame(state, { snapshot: rubbing, events: [bump(1)] }, 50, on)).toBeNull();
    expect(rumbleFrame(state, { snapshot: rubbing, events: [] }, 100, on)).toBeNull();
    expect(played(rumbleFrame(state, { snapshot: rubbing, events: [] }, 330, on)).durationMs).toBe(120);
    const stronger = createRumbleState();
    played(rumbleFrame(stronger, { snapshot: quiet, events: [bump(0.5)] }, 0, on));
    expect(played(rumbleFrame(stronger, { snapshot: quiet, events: [impact(1)] }, 20, on)).durationMs).toBe(400);
  });

  it('never exceeds 500 ms or leaves magnitudes outside 0-1', () => {
    const kinds = (s: number): DrivingEvent[] => [impact(s), bump(s), climb, { kind: 'gear' }, { kind: 'stalk' },
      { kind: 'parking-brake', on: false }, impact(s * 10), impact(Number.NaN)];
    for (let i = 0; i <= 20; i += 1) {
      for (const event of kinds(i / 10)) {
        for (const intensity of [0.05, 0.7, 1]) {
          const action = rumbleFrame(createRumbleState(), {
            snapshot: snapshot({ wheel0: 'touching', speed: i }), events: [event],
          }, 0, { enabled: true, intensity });
          const effect = played(action);
          expect(effect.durationMs).toBeLessThanOrEqual(MAX_EFFECT_MS);
          for (const m of [effect.strong, effect.weak]) {
            expect(Number.isFinite(m)).toBe(true);
            expect(m).toBeGreaterThanOrEqual(0);
            expect(m).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('scales by intensity and resets once when switched off', () => {
    const full = played(rumbleFrame(createRumbleState(), { snapshot: quiet, events: [climb] }, 0, { enabled: true, intensity: 1 }));
    const half = played(rumbleFrame(createRumbleState(), { snapshot: quiet, events: [climb] }, 0, { enabled: true, intensity: 0.5 }));
    expect(half.strong).toBeCloseTo(full.strong / 2);
    const state = createRumbleState();
    played(rumbleFrame(state, { snapshot: rubbing, events: [] }, 0, on));
    const off = { enabled: false, intensity: 0.7 };
    expect(rumbleFrame(state, { snapshot: rubbing, events: [climb] }, 16, off)).toEqual({ type: 'reset' });
    expect(rumbleFrame(state, { snapshot: rubbing, events: [climb] }, 200, off)).toBeNull();
    expect(rumbleFrame(createRumbleState(), { snapshot: rubbing, events: [climb] }, 0, { enabled: true, intensity: 0 })).toBeNull();
  });

  it('lets a final one-shot ring on stop and starts fresh after', () => {
    const state = createRumbleState();
    played(rumbleFrame(state, { snapshot: rubbing, events: [climb] }, 0, on));
    expect(rumbleStop(state, 0)).toBe('none');
    const scrub = createRumbleState();
    played(rumbleFrame(scrub, { snapshot: rubbing, events: [] }, 0, on));
    expect(rumbleStop(scrub, 10)).toBe('reset');
    expect(played(rumbleFrame(scrub, { snapshot: rubbing, events: [] }, 20, on)).durationMs).toBe(120);
    expect(rumbleStop(createRumbleState(), 0)).toBe('none');
  });

  it('keeps the curb rub under a light operation tap', () => {
    const state = createRumbleState();
    const rub = played(rumbleFrame(state, { snapshot: rubbing, events: [] }, 0, on));
    const tap = played(rumbleFrame(state, { snapshot: rubbing, events: [{ kind: 'stalk' }] }, 20, on));
    expect(tap.weak).toBeGreaterThanOrEqual(rub.weak);
    expect(tap.durationMs).toBeGreaterThanOrEqual(SCRUB_PIECE_MS);
  });

  it('cuts a one-shot on stop unless it came from the final frame', () => {
    const earlier = createRumbleState();
    played(rumbleFrame(earlier, { snapshot: quiet, events: [impact(1)] }, 0, on));
    expect(rumbleFrame(earlier, { snapshot: quiet, events: [] }, 50, on)).toBeNull();
    expect(rumbleStop(earlier, 50)).toBe('reset');
    const final = createRumbleState();
    played(rumbleFrame(final, { snapshot: quiet, events: [impact(1)] }, 0, on));
    expect(rumbleStop(final, 0)).toBe('none');
  });

  it('lets a stronger running hit ring when the final frame queued a weaker one', () => {
    const state = createRumbleState();
    played(rumbleFrame(state, { snapshot: quiet, events: [climb] }, 0, on));
    expect(rumbleFrame(state, { snapshot: quiet, events: [impact(0)] }, 50, on)).toBeNull();
    expect(rumbleStop(state, 50)).toBe('none');
  });
});
