import { describe, expect, it, vi } from 'vitest';
import type { BodyPose, VehicleTelemetry } from '../contracts';
import type { PhysicsSnapshot, WheelEdgeContact } from '../runtime-types';
import { createDrivingSounds } from './driving';
import type { DrivingEvent } from './driving-events';
import { DUCK_ATTACK_S, DUCK_FACTOR, IMPACT_PEAK_GAIN, THUMP_PEAK_GAIN } from './mix';
import { ENGINE_IDLE_RPM } from './engine-model';
import { RecordingContext } from '../test/fake-audio';
import type { AmbienceFrame } from './ambience-model';
import { BED_SPECS } from './voices/beds';

const pose: BodyPose = { positionM: [0, 0, 0], rotation: [0, 0, 0, 1] };
const none: WheelEdgeContact = { colliderId: null, kind: null, state: 'none' };
const curb: WheelEdgeContact = { colliderId: 'curb', kind: 'curb', state: 'touching' };

function snapshot(t: number, overrides: Partial<VehicleTelemetry> = {}, wheel0 = none): PhysicsSnapshot {
  return {
    telemetry: {
      simulationTimeS: t, vehicleId: 'sedan', pose, headingRad: 0, signedSpeedMps: 1,
      totalSpeedMps: 1, angularSpeedRadps: 0, steeringWheelRad: 0, frontWheelAnglesRad: [0, 0],
      gear: 'D', parkingBrake: false, headlights: false, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 0, throttle: 0.5, ...overrides,
    },
    wheelPoses: [pose, pose, pose, pose],
    wheelEdges: [wheel0, none, none, none],
  };
}

/** The gain fed by the 600 Hz bandpass of the steering whirr, wherever it was created. */
function whirrGainOf(context: RecordingContext) {
  const filter = context.filters.find((f) =>
    f.frequency.setValueAtTime.mock.calls.some((c) => c[0] === 600))!;
  return filter.connect.mock.calls.map((c) => c[0])
    .find((node) => context.gains.includes(node))!;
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

  it('builds the sub, pulse and intake texture once at construction', () => {
    const context = new RecordingContext();
    const oscillators = context.oscillators.length;
    const sources = context.sources.length;
    const sounds = createDrivingSounds(context as unknown as AudioContext,
      context.destination as unknown as AudioNode);
    // Two engine oscillators plus sub and pulse, and 3 car voices (2 each); the whirr and scrub are noise sources.
    expect(context.oscillators.length - oscillators).toBe(10);
    // Whirr, scrub and intake, and 3 car-voice wheel rolls, loop on noise.
    expect(context.sources.length - sources).toBe(6);
    expect(context.sources.filter((source) => source.loop)).toHaveLength(6);
    const built = context.oscillators.length;
    const builtSources = context.sources.length;
    const builtGains = context.gains.length;
    sounds.update({ snapshot: snapshot(0), events: [] });
    sounds.update({ snapshot: snapshot(1 / 120, { throttle: 1 }), events: [] });
    expect(context.oscillators).toHaveLength(built);
    expect(context.sources).toHaveLength(builtSources);
    expect(context.gains).toHaveLength(builtGains);
    sounds.dispose();
    expect(context.oscillators.every((osc) => osc.stop.mock.calls.length === 1)).toBe(true);
    expect(context.sources.filter((source) => source.loop)
      .every((source) => source.stop.mock.calls.length === 1)).toBe(true);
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
    sounds.update({ snapshot: snapshot(1), events: [{ kind: 'tick', on: true }, { kind: 'thump', strength: 0.5, edge: 'curb', to: 'touching' }] });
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

  it('silences the engine with ignition off while tyre scrub stays, and brings it back', () => {
    const { context, sounds } = setup();
    const [engineGain, scrubGain] = context.gains.slice(1, 3);
    const at = (from: number, overrides: Partial<VehicleTelemetry>) => {
      for (let i = from; i < from + 120; i += 1) {
        sounds.update({ snapshot: snapshot(i / 120, overrides, curb), events: [] });
      }
    };
    at(0, {});
    expect(engineGain!.gain.value).toBeGreaterThan(0.001);
    at(120, { ignition: false });
    expect(engineGain!.gain.value).toBeLessThan(0.001);
    expect(scrubGain!.gain.value).toBeGreaterThan(0);
    at(240, {});
    expect(engineGain!.gain.value).toBeGreaterThan(0.001);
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

  it('coalesces same-frame thumps into one burst at the strongest strength', () => {
    const { context, sounds } = setup();
    const sources = context.sources.length;
    const gains = context.gains.length;
    sounds.update({ snapshot: snapshot(0), events: [
      { kind: 'thump', strength: 0.4, edge: 'curb', to: 'touching' }, { kind: 'thump', strength: 0.9, edge: 'curb', to: 'touching' },
    ] });
    expect(context.sources).toHaveLength(sources + 1);
    const envelope = context.gains[gains]!;
    expect(envelope.gain.setValueAtTime).toHaveBeenCalledWith(THUMP_PEAK_GAIN * 0.9, 0);
    sounds.dispose();
  });

  it('keeps each burst at or under its voice peak', () => {
    const { context, sounds } = setup();
    const gains = context.gains.length;
    sounds.update({ snapshot: snapshot(0), events: [{ kind: 'impact', strength: 1 }] });
    const [envelope, ...branches] = context.gains.slice(gains);
    expect(envelope!.gain.setValueAtTime).toHaveBeenCalledWith(IMPACT_PEAK_GAIN, 0);
    // Noise and sine body each reach full scale; their branch gains must sum to at most 1.
    expect(branches).toHaveLength(2);
    expect(branches.reduce((sum, branch) => sum + branch.gain.value, 0)).toBeLessThanOrEqual(1);
    sounds.dispose();
  });

  it('ducks in within a few milliseconds so a same-frame thump is already lowered', () => {
    const { sounds, bus } = setup();
    sounds.setLevel(0.3);
    sounds.setDucked(true);
    expect(DUCK_ATTACK_S).toBeLessThanOrEqual(0.005);
    expect(bus.gain.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      expect.closeTo(0.3 * DUCK_FACTOR), DUCK_ATTACK_S);
    sounds.dispose();
  });

  it('ignores non-finite telemetry without throwing and still plays queued one-shots', () => {
    const { context, sounds } = setup();
    const sources = context.sources.length;
    expect(() => sounds.update({
      snapshot: snapshot(0, { signedSpeedMps: Number.NaN, throttle: Number.POSITIVE_INFINITY }),
      events: [{ kind: 'impact', strength: 1 }],
    })).not.toThrow();
    expect(context.sources).toHaveLength(sources + 1);
    sounds.update({ snapshot: snapshot(1 / 120), events: [] });
    expect(context.gains[1]!.gain.value).toBeGreaterThanOrEqual(0);
    sounds.dispose();
  });

  it('keeps the summed engine oscillators at or under the engine voice peak', () => {
    const { context, sounds } = setup();
    const [low, high] = context.oscillators;
    const branches = [low!, high!].map((osc) => osc.connect.mock.calls[0]![0] as { gain: { value: number } });
    // Both oscillators are full scale and drift into phase, so their branch gains sum to <= 1.
    expect(branches.every((branch) => 'gain' in branch)).toBe(true);
    expect(branches.reduce((sum, branch) => sum + branch.gain.value, 0)).toBeLessThanOrEqual(1);
    sounds.dispose();
  });

  it('starts the engine oscillators at idle pitch, not the 440 Hz default', () => {
    const { context, sounds } = setup();
    for (const osc of context.oscillators.slice(0, 2)) {
      expect(osc.frequency.setValueAtTime.mock.calls[0]![0]).toBeCloseTo(ENGINE_IDLE_RPM / 30, 0);
    }
    sounds.dispose();
  });

  it('loops at least two seconds of scrub noise so the repeat is not audible', () => {
    const { context, sounds } = setup();
    const scrub = context.sources.find((source) => source.loop)!;
    expect((scrub.buffer as { length: number }).length).toBeGreaterThanOrEqual(2 * context.sampleRate);
    sounds.dispose();
  });

  it('plays nothing for a wiper event and still plays a same-frame impact', () => {
    const { context, sounds } = setup();
    const before = context.sources.length;
    sounds.update({
      snapshot: snapshot(0),
      events: [{ kind: 'wipers', on: true }],
    });
    expect(context.sources).toHaveLength(before);
    sounds.update({
      snapshot: snapshot(0.01),
      events: [{ kind: 'impact', strength: 0.5 }, { kind: 'wipers', on: false }],
    });
    expect(context.sources).toHaveLength(before + 1);
    sounds.dispose();
  });

  it('plays a ratchet for a parking-brake event', () => {
    const { context, sounds } = setup();
    const before = context.sources.length;
    sounds.update({ snapshot: snapshot(0), events: [{ kind: 'parking-brake', on: true }] });
    expect(context.sources.length).toBeGreaterThan(before);
    sounds.dispose();
  });

  it('uses the telemetry gear for a gear event and plays two gear events once', () => {
    const { context, sounds } = setup();
    const before = context.sources.length;
    sounds.update({ snapshot: snapshot(0, { gear: 'P' }), events: [{ kind: 'gear' }] });
    const one = context.sources.length - before;
    expect(one).toBeGreaterThan(0);
    sounds.update({ snapshot: snapshot(0.01), events: [{ kind: 'gear' }, { kind: 'gear' }] });
    expect(context.sources.length - before - one).toBe(one);
    sounds.dispose();
  });

  it('plays one pedal burst when the brake rises across 0.05 and survives NaN', () => {
    const { context, sounds } = setup();
    sounds.update({ snapshot: snapshot(0, { brake: 0 }), events: [] });
    const before = context.sources.length;
    sounds.update({ snapshot: snapshot(0.01, { brake: 0.5 }), events: [] });
    expect(context.sources).toHaveLength(before + 1);
    sounds.update({ snapshot: snapshot(0.02, { brake: 0.6 }), events: [] });
    expect(context.sources).toHaveLength(before + 1);
    expect(() => sounds.update({ snapshot: snapshot(0.03, { brake: Number.NaN }), events: [] }))
      .not.toThrow();
    expect(context.sources).toHaveLength(before + 1);
    sounds.dispose();
  });
  it('plays a pedal burst when the brake releases across 0.05', () => {
    const { context, sounds } = setup();
    sounds.update({ snapshot: snapshot(0, { brake: 0.5 }), events: [] });
    const before = context.sources.length;
    sounds.update({ snapshot: snapshot(0.01, { brake: 0 }), events: [] });
    expect(context.sources).toHaveLength(before + 1);
    sounds.dispose();
  });

  it('sweeps the wipers every 0.7 s while on and not while off', () => {
    const { context, sounds } = setup();
    const before = context.sources.length;
    for (const t of [0, 0.35, 0.7, 1.4]) {
      sounds.update({ snapshot: snapshot(t, { wipers: true }), events: [] });
    }
    expect(context.sources).toHaveLength(before + 6);
    for (const t of [2, 3, 4]) {
      sounds.update({ snapshot: snapshot(t, { wipers: false }), events: [] });
    }
    expect(context.sources).toHaveLength(before + 6);
    sounds.dispose();
  });

  it('does not sweep the wipers while the ignition is off', () => {
    const { context, sounds } = setup();
    const before = context.sources.length;
    for (const t of [0, 0.7, 1.4, 2.1]) {
      sounds.update({ snapshot: snapshot(t, { wipers: true, ignition: false }), events: [] });
    }
    expect(context.sources).toHaveLength(before);
    sounds.dispose();
  });

  it('plays the hazard tick for a tick event while hazard is on, even with ignition off', () => {
    const { context, sounds } = setup();
    const before = context.sources.length;
    sounds.update({ snapshot: snapshot(0, { hazard: false }), events: [{ kind: 'tick', on: true }] });
    expect(context.sources).toHaveLength(before + 1);
    sounds.update({
      snapshot: snapshot(0.01, { hazard: true, ignition: false }), events: [{ kind: 'tick', on: true }],
    });
    expect(context.sources).toHaveLength(before + 3);
    sounds.dispose();
  });

  it('drives the steering whirr from the steering rate and mutes it with ignition off', () => {
    const { context, sounds } = setup();
    const whirrGain = whirrGainOf(context).gain;
    sounds.update({ snapshot: snapshot(0, { steeringWheelRad: 0 }), events: [] });
    sounds.update({ snapshot: snapshot(0.1, { steeringWheelRad: 0.2 }), events: [] });
    expect(whirrGain.value).toBeGreaterThan(0);
    sounds.update({ snapshot: snapshot(0.2, { steeringWheelRad: 0.2 }), events: [] });
    expect(whirrGain.value).toBe(0);
    sounds.update({ snapshot: snapshot(0.3, { steeringWheelRad: 0.5 }), events: [] });
    expect(whirrGain.value).toBeGreaterThan(0);
    sounds.update({ snapshot: snapshot(0.4, { steeringWheelRad: 1, ignition: false }), events: [] });
    expect(whirrGain.value).toBe(0);
    sounds.dispose();
  });

  it('writes no NaN gain for a non-finite steering angle and silences the whirr', () => {
    const { context, sounds } = setup();
    const whirrGain = whirrGainOf(context).gain;
    sounds.update({ snapshot: snapshot(0, { steeringWheelRad: 0 }), events: [] });
    sounds.update({ snapshot: snapshot(0.1, { steeringWheelRad: 0.2 }), events: [] });
    expect(() => sounds.update({
      snapshot: snapshot(0.2, { steeringWheelRad: Number.NaN }), events: [],
    })).not.toThrow();
    for (const call of whirrGain.setTargetAtTime.mock.calls) expect(Number.isNaN(call[0])).toBe(false);
    sounds.silenceContinuous();
    expect(whirrGain.value).toBe(0);
    sounds.dispose();
  });
});

describe('ignition sounds', () => {
  const on: DrivingEvent = { kind: 'ignition', on: true };
  const off: DrivingEvent = { kind: 'ignition', on: false };
  // A whine oscillator still live: created after the continuous voices and stopped only once.
  const liveWhines = (context: RecordingContext, built: number) =>
    context.oscillators.slice(built).filter((osc) => osc.type === 'sawtooth' &&
      osc.stop.mock.calls.length === 1);

  it('starts one crank for an ignition on event and covers it in the tail', () => {
    const { context, sounds } = setup();
    const built = context.oscillators.length;
    sounds.update({ snapshot: snapshot(0), events: [on] });
    expect(context.oscillators).toHaveLength(built + 1);
    expect(sounds.tailS()).toBeGreaterThan(0.9);
    expect(sounds.tailS()).toBeLessThanOrEqual(0.96);
    sounds.dispose();
  });

  it('a second on within the crank stops the first and leaves exactly one live whine', () => {
    const { context, sounds } = setup();
    const built = context.oscillators.length;
    sounds.update({ snapshot: snapshot(0), events: [on] });
    context.currentTime = 0.3;
    sounds.update({ snapshot: snapshot(0.3), events: [on] });
    expect(context.oscillators).toHaveLength(built + 2);
    expect(context.oscillators[built]!.stop.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(liveWhines(context, built)).toHaveLength(1);
    sounds.dispose();
  });

  it('on, off, on within the crank leaves one live crank and the engine can run', () => {
    const { context, sounds } = setup();
    const built = context.oscillators.length;
    const engineGain = context.gains[1]!;
    sounds.update({ snapshot: snapshot(0), events: [on] });
    sounds.update({ snapshot: snapshot(0.1), events: [off] });
    expect(liveWhines(context, built)).toHaveLength(0);
    sounds.update({ snapshot: snapshot(0.2), events: [on] });
    expect(liveWhines(context, built)).toHaveLength(1);
    for (let i = 0; i < 240; i += 1) {
      sounds.update({ snapshot: snapshot(0.2 + i / 120), events: [] });
    }
    expect(engineGain.gain.value).toBeGreaterThan(0.001);
    sounds.dispose();
  });

  it('plays the stop sound for an ignition off event and stops a running crank', () => {
    const { context, sounds } = setup();
    const built = context.oscillators.length;
    sounds.update({ snapshot: snapshot(0), events: [on] });
    const sources = context.sources.length;
    sounds.update({ snapshot: snapshot(0.05), events: [off] });
    expect(liveWhines(context, built)).toHaveLength(0);
    expect(context.sources.length).toBeGreaterThanOrEqual(sources + 2);
    sounds.dispose();
  });

  it('dispose and silenceContinuous during a crank do not throw and stop it', () => {
    const { context, sounds } = setup();
    const built = context.oscillators.length;
    sounds.update({ snapshot: snapshot(0), events: [on] });
    expect(() => sounds.silenceContinuous()).not.toThrow();
    expect(liveWhines(context, built)).toHaveLength(0);
    sounds.update({ snapshot: snapshot(1), events: [on] });
    expect(liveWhines(context, built)).toHaveLength(1);
    expect(() => sounds.dispose()).not.toThrow();
    expect(liveWhines(context, built)).toHaveLength(0);
    for (const osc of context.oscillators.slice(built)) {
      (osc as unknown as { onended?: () => void }).onended?.();
    }
    for (const source of context.sources) source.onended?.();
    for (const osc of context.oscillators.slice(built)) {
      expect(osc.disconnect).toHaveBeenCalled();
    }
    expect(() => sounds.dispose()).not.toThrow();
  });

  it('silenceContinuous does not leave the engine stuck silent mid-crank', () => {
    const { context, sounds } = setup();
    const engineGain = context.gains[1]!;
    sounds.update({ snapshot: snapshot(0, { ignition: false }), events: [] });
    sounds.update({ snapshot: snapshot(0.1, { ignition: true }), events: [] });
    sounds.silenceContinuous();
    for (let i = 0; i < 120; i += 1) {
      sounds.update({ snapshot: snapshot(0.2 + i / 120), events: [] });
    }
    expect(engineGain.gain.value).toBeGreaterThan(0.001);
    sounds.dispose();
  });

  describe('actors', () => {
    const nearCar = (x: number, z: number) => ({
      id: 'a', kind: 'car' as const, visible: true, positionM: [x, 0, z] as [number, number, number],
      yawRad: 0, pitchRad: 0, braking: false, strideM: 0, steerRad: 0, indicator: 'off' as const, reversing: false,
    });
    const gainActivity = (context: RecordingContext) =>
      context.gains.filter((g) => context.panners.some((p) => g.connect.mock.calls.some((c) => c[0] === p)))
        .reduce((n, g) => n + g.gain.setTargetAtTime.mock.calls
        .filter((c) => (c[0] as number) > 0).length, 0);

    it('voices a nearby car from frame.actors through update', () => {
      const { context, sounds } = setup();
      sounds.update({ snapshot: snapshot(0), events: [], actors: [nearCar(0, 5)] });
      sounds.update({ snapshot: snapshot(0.1), events: [], actors: [nearCar(0, 6)] });
      expect(context.panners.length).toBeGreaterThan(0);
      expect(gainActivity(context)).toBeGreaterThan(0);
      sounds.dispose();
    });

    it('takes the listener from telemetry pose and heading', () => {
      const run = (x: number, heading: number) => {
        const { context, sounds } = setup();
        sounds.update({
          snapshot: snapshot(0, {
            pose: { positionM: [x, 0, 0], rotation: [0, 0, 0, 1] }, headingRad: heading,
          }),
          events: [], actors: [nearCar(10, 0)],
        });
        const targetOf = (p: { setTargetAtTime: { mock: { calls: unknown[][] } } }) =>
          (p.setTargetAtTime.mock.calls.at(-1)?.[0] as number | undefined) ?? 0;
        const panner = context.panners.find((p) => context.gains.some((g) =>
          g.connect.mock.calls.some((c) => c[0] === p) && g.gain.setTargetAtTime.mock.calls.length > 0));
        const voiceGains = context.gains.filter((g) =>
          g.connect.mock.calls.some((c) => c[0] === panner));
        const out = {
          pan: panner ? panner.pan.value : 0,
          gain: Math.max(0, ...voiceGains.map((g) => targetOf(g.gain))),
        };
        sounds.dispose();
        return out;
      };
      const near = run(5, 0);      // car 5 m ahead on the right
      const tenMetres = run(0, 0); // 10 m away: quieter than at 5 m
      const far = run(200, 0);     // out of the 25 m range
      const turned = run(5, Math.PI / 2); // forward is (-sin h, -cos h) = (-1, 0): the car at +x is directly behind, so pan is ~0
      expect(near.pan).toBeGreaterThan(0.9);
      expect(near.gain).toBeGreaterThan(0);
      expect(near.gain).toBeGreaterThan(tenMetres.gain);
      expect(far.gain).toBe(0);
      expect(far.pan).toBe(0);
      expect(Math.abs(turned.pan)).toBeLessThan(0.1);
    });

    it('behaves as before without actors', () => {
      const { context, sounds } = setup();
      const built = context.gains.length;
      sounds.update({ snapshot: snapshot(0), events: [] });
      expect(context.gains.length).toBe(built);
      sounds.dispose();
    });

    it('silenceContinuous silences the car voices', () => {
      const { context, sounds } = setup();
      sounds.update({ snapshot: snapshot(0), events: [], actors: [nearCar(0, 5)] });
      sounds.silenceContinuous();
      const last = context.gains.filter((g) => g.gain.setTargetAtTime.mock.calls.length > 0)
        .filter((g) => context.panners.some((p) => g.connect.mock.calls.some((c) => c[0] === p)));
      expect(last.length).toBeGreaterThan(0);
      for (const g of last) expect(g.gain.setTargetAtTime.mock.calls.at(-1)![0]).toBe(0);
      sounds.dispose();
    });

    it('dispose disposes the car voices', () => {
      const { context, sounds } = setup();
      sounds.update({ snapshot: snapshot(0), events: [], actors: [nearCar(0, 5)] });
      sounds.dispose();
      for (const p of context.panners) expect(p.disconnect).toHaveBeenCalled();
    });
  });

  describe('ambience', () => {
    const storm = (covered = false): AmbienceFrame => ({
      environmentId: 'two-way', conditions: { weather: 'storm', timeOfDay: 'noon' }, covered,
    });
    const RAIN_HZ = BED_SPECS.rain.layers[1]!.hz;
    const lastTarget = (g: { gain: { setTargetAtTime: { mock: { calls: unknown[][] } } } }) =>
      (g.gain.setTargetAtTime.mock.calls.at(-1)?.[0] as number | undefined) ?? NaN;
    /** The cabin low-pass feeds the driving bus; bed output gains feed a master feeding it. */
    function bedOutputs(context: RecordingContext, bus: unknown) {
      const cabin = context.filters.filter((f) => f.connect.mock.calls.some((c) => c[0] === bus));
      if (cabin.length === 0) return [];
      const masters = context.gains.filter((g) =>
        g.connect.mock.calls.some((c) => cabin.includes(c[0] as never)));
      return context.gains.filter((g) =>
        g.connect.mock.calls.some((c) => masters.includes(c[0] as never)));
    }
    const rainFilters = (context: RecordingContext) =>
      context.filters.filter((f) => f.frequency.value === RAIN_HZ);

    it('builds ambience beds on the driving bus only for frames with ambience', () => {
      const { context, sounds, bus } = setup();
      sounds.update({ snapshot: snapshot(0), events: [] });
      expect(bedOutputs(context, bus)).toHaveLength(0);
      expect(rainFilters(context)).toHaveLength(0);
      sounds.update({ snapshot: snapshot(0.01), events: [], ambience: storm() });
      expect(bedOutputs(context, bus).length).toBeGreaterThanOrEqual(3);
      expect(rainFilters(context)).toHaveLength(1);
      sounds.dispose();
    });

    it('follows covered between two updates without rebuilding', () => {
      const { context, sounds, bus } = setup();
      sounds.update({ snapshot: snapshot(0), events: [], ambience: storm() });
      const open = bedOutputs(context, bus).map(lastTarget);
      const built = context.gains.length;
      sounds.update({ snapshot: snapshot(0.016), events: [], ambience: storm(true) });
      const covered = bedOutputs(context, bus).map(lastTarget);
      expect(context.gains).toHaveLength(built);
      expect(covered.some((t, i) => t < open[i]! - 1e-9)).toBe(true);
      sounds.dispose();
    });

    it('silenceContinuous zeroes the beds and the next update restores them', () => {
      const { context, sounds, bus } = setup();
      sounds.update({ snapshot: snapshot(0), events: [], ambience: storm() });
      const open = bedOutputs(context, bus).map(lastTarget);
      expect(Math.max(...open)).toBeGreaterThan(0);
      sounds.silenceContinuous();
      for (const g of bedOutputs(context, bus)) expect(lastTarget(g)).toBe(0);
      sounds.update({ snapshot: snapshot(0.1), events: [], ambience: storm() });
      expect(bedOutputs(context, bus).map(lastTarget)).toEqual(open);
      sounds.dispose();
    });

    it('dispose releases the beds', () => {
      const { context, sounds, bus } = setup();
      sounds.update({ snapshot: snapshot(0), events: [], ambience: storm() });
      const outs = bedOutputs(context, bus);
      sounds.dispose();
      for (const g of outs) expect(g.disconnect).toHaveBeenCalled();
    });

    it('survives non-finite telemetry time without a NaN target', () => {
      const { context, sounds, bus } = setup();
      sounds.update({ snapshot: snapshot(0), events: [], ambience: storm() });
      sounds.update({ snapshot: snapshot(NaN), events: [], ambience: storm() });
      for (const g of bedOutputs(context, bus)) expect(Number.isNaN(lastTarget(g))).toBe(false);
      sounds.dispose();
    });
  });
});
