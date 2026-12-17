import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BodyPose, VehicleTelemetry } from '../contracts';
import type { DrivingEvent } from '../audio/driving-events';
import type { PhysicsSnapshot, WheelEdgeContact } from '../runtime-types';
import { testGamepad } from '../test/gamepad';
import { createRumble } from './rumble';

const pose: BodyPose = { positionM: [0, 0, 0], rotation: [0, 0, 0, 1] };
const none: WheelEdgeContact = { colliderId: null, kind: null, state: 'none' };
const curb: WheelEdgeContact = { colliderId: 'curb', kind: 'curb', state: 'touching' };

function snapshot(rubbing = false): PhysicsSnapshot {
  const telemetry: VehicleTelemetry = {
    simulationTimeS: 0, vehicleId: 'sedan', pose, headingRad: 0, signedSpeedMps: 1, totalSpeedMps: 1,
    angularSpeedRadps: 0, steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'D',
    parkingBrake: false, headlights: false, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 0,
  };
  return { telemetry, wheelPoses: [pose, pose, pose, pose], wheelEdges: [rubbing ? curb : none, none, none, none] };
}
const climb: DrivingEvent = { kind: 'thump', strength: 1, edge: 'curb', to: 'climbing' };
const rub = { snapshot: snapshot(true), events: [] };

function setup(pad: unknown = testGamepad()) {
  let time = 0;
  let current: unknown = pad;
  const rumble = createRumble(() => current as Gamepad | null, () => time);
  return {
    rumble,
    at(ms: number) { time = ms; },
    setPad(next: unknown) { current = next; },
  };
}

afterEach(() => vi.restoreAllMocks());

describe('rumble actuator', () => {
  it('sends dual-rumble to the active pad', () => {
    const pad = testGamepad();
    const play = vi.spyOn(pad.vibrationActuator, 'playEffect');
    const { rumble } = setup(pad);
    rumble.drive({ snapshot: snapshot(), events: [climb] });
    expect(play).toHaveBeenCalledExactlyOnceWith('dual-rumble', {
      startDelay: 0, duration: 160, strongMagnitude: expect.closeTo(0.56), weakMagnitude: expect.closeTo(0.35),
    });
  });

  describe('headlight trigger pulse (#101)', () => {
    const headlights: DrivingEvent = { kind: 'headlights', on: true };

    it('uses trigger-rumble on both triggers when the pad supports it', () => {
      const pad = testGamepad();
      (pad.vibrationActuator as unknown as { effects: string[] }).effects = ['dual-rumble', 'trigger-rumble'];
      const play = vi.spyOn(pad.vibrationActuator, 'playEffect');
      setup(pad).rumble.drive({ snapshot: snapshot(), events: [headlights] });
      expect(play).toHaveBeenCalledExactlyOnceWith('trigger-rumble', {
        startDelay: 0, duration: 90, strongMagnitude: 0, weakMagnitude: 0,
        leftTrigger: expect.closeTo(0.35), rightTrigger: expect.closeTo(0.35),
      });
    });

    it('keeps the curb rub on the body motors during a trigger pulse', () => {
      const pad = testGamepad();
      (pad.vibrationActuator as unknown as { effects: string[] }).effects = ['trigger-rumble'];
      const play = vi.spyOn(pad.vibrationActuator, 'playEffect');
      setup(pad).rumble.drive({ snapshot: snapshot(true), events: [headlights] });
      expect(play).toHaveBeenCalledExactlyOnceWith('trigger-rumble', expect.objectContaining({
        strongMagnitude: 0, weakMagnitude: expect.any(Number),
      }));
      expect(((play.mock.calls as unknown[][])[0]![1] as { weakMagnitude: number }).weakMagnitude).toBeGreaterThan(0);
    });

    it('falls back to dual-rumble without trigger support, or when effects cannot be read', () => {
      const plain = testGamepad();
      const hostile = testGamepad();
      Object.defineProperty(hostile.vibrationActuator, 'effects', { get() { throw new Error('boom'); } });
      for (const pad of [plain, hostile]) {
        const play = vi.spyOn(pad.vibrationActuator, 'playEffect');
        expect(() => setup(pad).rumble.drive({ snapshot: snapshot(), events: [headlights] })).not.toThrow();
        expect(play).toHaveBeenCalledExactlyOnceWith('dual-rumble', {
          startDelay: 0, duration: 90, strongMagnitude: expect.closeTo(0.14), weakMagnitude: expect.closeTo(0.245),
        });
      }
    });
  });

  it('is a silent no-op without a working actuator', async () => {
    const rejected = testGamepad();
    vi.spyOn(rejected.vibrationActuator, 'playEffect').mockRejectedValue(new Error('NotSupported'));
    vi.spyOn(rejected.vibrationActuator, 'reset').mockRejectedValue(new Error('NotSupported'));
    const throwing = testGamepad();
    vi.spyOn(throwing.vibrationActuator, 'playEffect').mockImplementation(() => { throw new Error('boom'); });
    vi.spyOn(throwing.vibrationActuator, 'reset').mockImplementation(() => { throw new Error('boom'); });
    const pads = [
      { ...testGamepad(), vibrationActuator: null },
      { ...testGamepad(), vibrationActuator: {} },
      throwing,
      rejected,
      null,
    ];
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    for (const pad of pads) {
      const { rumble, at } = setup(pad);
      expect(() => {
        rumble.drive({ snapshot: snapshot(true), events: [climb] });
        at(1000);
        rumble.drive({ snapshot: snapshot(), events: [] });
        rumble.stop();
        rumble.dispose();
      }).not.toThrow();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('resets the last pad when it disappears', () => {
    const pad = testGamepad();
    const reset = vi.spyOn(pad.vibrationActuator, 'reset');
    const play = vi.spyOn(pad.vibrationActuator, 'playEffect');
    const { rumble, at, setPad } = setup(pad);
    rumble.drive(rub);
    setPad(null);
    at(100);
    rumble.drive(rub);
    rumble.drive(rub);
    expect(reset).toHaveBeenCalledOnce();
    expect(play).toHaveBeenCalledOnce();
  });

  it('resets at once when switched off', () => {
    const pad = testGamepad();
    const reset = vi.spyOn(pad.vibrationActuator, 'reset');
    const play = vi.spyOn(pad.vibrationActuator, 'playEffect');
    const { rumble, at } = setup(pad);
    rumble.drive(rub);
    rumble.setSettings({ enabled: false, intensity: 0.7 });
    expect(reset).toHaveBeenCalledOnce();
    at(200);
    rumble.drive({ snapshot: snapshot(true), events: [climb] });
    expect(play).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
  });

  it('resets on stop unless a final one-shot is ringing', () => {
    const pad = testGamepad();
    const reset = vi.spyOn(pad.vibrationActuator, 'reset');
    const scrub = setup(pad);
    scrub.rumble.drive(rub);
    scrub.rumble.stop();
    expect(reset).toHaveBeenCalledOnce();
    reset.mockClear();
    const final = setup(pad);
    final.rumble.drive({ snapshot: snapshot(), events: [climb] });
    final.rumble.stop();
    expect(reset).not.toHaveBeenCalled();
  });

  it('resets and goes quiet on dispose', () => {
    const pad = testGamepad();
    const reset = vi.spyOn(pad.vibrationActuator, 'reset');
    const play = vi.spyOn(pad.vibrationActuator, 'playEffect');
    const { rumble, at } = setup(pad);
    rumble.drive(rub);
    rumble.dispose();
    expect(reset).toHaveBeenCalledOnce();
    at(500);
    rumble.drive(rub);
    rumble.stop();
    rumble.setSettings({ enabled: true, intensity: 1 });
    expect(play).toHaveBeenCalledOnce();
    expect(reset).toHaveBeenCalledOnce();
  });

  it('survives actuator getters that throw', () => {
    const hostile = {
      id: 'x', connected: true,
      vibrationActuator: {
        get playEffect(): never { throw new Error('getter'); },
        get reset(): never { throw new Error('getter'); },
      },
    };
    const { rumble, at } = setup(hostile);
    expect(() => {
      rumble.drive({ snapshot: snapshot(), events: [climb] });
      at(1000);
      rumble.drive(rub);
      rumble.stop();
      rumble.setSettings({ enabled: false, intensity: 0.7 });
      rumble.dispose();
    }).not.toThrow();
  });

  it('treats a fresh actuator object for the same pad as the same device', () => {
    const pad = testGamepad();
    const reset = vi.fn(async () => 'complete' as const);
    const play = vi.fn(async () => 'complete' as const);
    const { rumble, at, setPad } = setup(pad);
    for (let t = 0; t <= 400; t += 16) {
      setPad({ ...pad, vibrationActuator: { playEffect: play, reset } });
      at(t);
      rumble.drive(rub);
    }
    expect(play.mock.calls.length).toBeGreaterThan(3);
    expect(reset).not.toHaveBeenCalled();
  });
});
