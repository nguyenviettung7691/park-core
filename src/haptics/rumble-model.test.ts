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
  options: { speed?: number; wheel0?: TyreEdgeState; kind?: 'curb' | 'wheel-stop'; wheel1?: TyreEdgeState } = {},
): PhysicsSnapshot {
  const speed = options.speed ?? 1;
  const kind = options.kind ?? 'curb';
  const edge = (state: TyreEdgeState | undefined): WheelEdgeContact =>
    !state || state === 'none' ? none : { colliderId: kind, kind, state };
  const telemetry: VehicleTelemetry = {
    simulationTimeS: 0, vehicleId: 'sedan', pose, headingRad: 0,
    signedSpeedMps: speed, totalSpeedMps: Math.abs(speed), angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'D', parkingBrake: false,
    headlights: false,
    wipers: false, ignition: true, seatbelt: false, hazard: false,
    indicator: 'off', brake: 0,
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
    expect(played(one({ kind: 'gear' }))).toEqual({ strong: 0, weak: expect.closeTo(0.175), durationMs: 50 });
    expect(played(one({ kind: 'parking-brake', on: true })))
      .toEqual({ strong: expect.closeTo(0.14), weak: expect.closeTo(0.14), durationMs: 70 });
    expect(played(one({ kind: 'stalk' }))).toEqual({ strong: 0, weak: expect.closeTo(0.105), durationMs: 35 });
    expect(one({ kind: 'tick', on: true })).toBeNull();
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
