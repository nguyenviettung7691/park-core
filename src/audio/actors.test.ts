import { describe, expect, it } from 'vitest';
import { RecordingContext } from '../test/fake-audio';
import type { ActorPose } from '../world/actors';
import { createActorSounds } from './actors';
import { actorGain, npcEngineTargets, MAX_CAR_VOICES, type Listener } from './actor-model';
import { NPC_ENGINE_PEAK_GAIN } from './mix';
import { createVoiceKit } from './voices/core';

type Ctx = RecordingContext;

function setup() {
  const ctx = new RecordingContext();
  const bus = ctx.createGain();
  const kit = createVoiceKit(ctx as unknown as AudioContext, bus as unknown as AudioNode);
  const sounds = createActorSounds(kit);
  return { ctx, bus, sounds };
}

const listener: Listener = { positionM: [0, 0, 0], headingRad: 0 };

function car(id: string, x: number, z: number, extra: Partial<ActorPose> = {}): ActorPose {
  return {
    id, kind: 'car', visible: true, positionM: [x, 0, z], yawRad: 0, braking: false,
    strideM: 0, steerRad: 0, indicator: 'off', ...extra,
  };
}

/** Engine gain, wheel gain and panner of one voice, found by their connections. */
function voiceNodes(ctx: Ctx) {
  return ctx.panners.map((panner) => {
    const feeders = ctx.gains.filter((g) => g.connect.mock.calls.some((c) => c[0] === panner));
    const wheel = feeders.find((g) => ctx.filters.some((f) =>
      f.frequency.setValueAtTime.mock.calls.some((c) => c[0] === 900)
      && f.connect.mock.calls.some((c) => c[0] === g)))!;
    const engine = feeders.find((g) => g !== wheel)!;
    return { panner, engine, wheel };
  });
}

const target = (p: { setTargetAtTime: { mock: { calls: unknown[][] } } }) => {
  const calls = p.setTargetAtTime.mock.calls;
  return calls.length ? (calls[calls.length - 1]![0] as number) : 0;
};

function allTargets(ctx: Ctx): number[] {
  const out: number[] = [];
  const params = [
    ...ctx.gains.map((g) => g.gain), ...ctx.filters.map((f) => f.frequency),
    ...ctx.oscillators.map((o) => o.frequency), ...ctx.panners.map((p) => p.pan),
  ];
  for (const p of params) for (const c of p.setTargetAtTime.mock.calls) out.push(c[0] as number);
  return out;
}

describe('createActorSounds car voices', () => {
  it('creates the pool once and never allocates panners in update', () => {
    const { ctx, sounds } = setup();
    expect(ctx.panners).toHaveLength(MAX_CAR_VOICES);
    const gains = ctx.gains.length;
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    expect(ctx.panners).toHaveLength(MAX_CAR_VOICES);
    expect(ctx.gains.length).toBe(gains);
  });

  it('drives a visible car engine gain from the model, centred pan', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    sounds.update(listener, [car('a', 0, 6)], 0.5);
    const voice = voiceNodes(ctx).find((v) => target(v.engine.gain) > 0)!;
    const t = npcEngineTargets(2, false, { frequencyHz: 0, cutoffHz: 0, gain: 0, wheelGain: 0 });
    const expected = NPC_ENGINE_PEAK_GAIN * actorGain(6, 'car') * t.gain;
    expect(target(voice.engine.gain)).toBeGreaterThan(0);
    expect(Math.abs(target(voice.engine.gain) - expected)).toBeLessThan(1e-6);
    expect(target(voice.panner.pan)).toBe(0);
    expect(target(voice.wheel.gain)).toBeGreaterThan(0);
  });

  it('pans a car on the right positive', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 5, 0)], 0.5);
    const voice = voiceNodes(ctx).find((v) => target(v.engine.gain) > 0)!;
    expect(target(voice.panner.pan)).toBeGreaterThan(0);
  });

  it('gives only the nearest 3 of 4 cars a voice', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 4), car('b', 0, 8), car('c', 0, 12), car('d', 0, 16)], 0.5);
    const audible = voiceNodes(ctx).filter((v) => target(v.engine.gain) > 0);
    expect(audible).toHaveLength(3);
  });

  it('is silent for hidden cars, pedestrians and far cars', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [
      car('h', 0, 4, { visible: false }), car('p', 0, 3, { kind: 'pedestrian' }), car('far', 0, 30),
    ], 0.5);
    for (const v of voiceNodes(ctx)) {
      expect(target(v.engine.gain)).toBe(0);
      expect(target(v.wheel.gain)).toBe(0);
    }
  });

  it('fades the old voice and assigns a different one when the nearest id changes', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    const first = voiceNodes(ctx).findIndex((v) => target(v.engine.gain) > 0);
    sounds.update(listener, [car('b', 0, 5)], 0.5);
    const voices = voiceNodes(ctx);
    expect(target(voices[first]!.engine.gain)).toBe(0);
    const second = voices.findIndex((v) => target(v.engine.gain) > 0);
    expect(second).not.toBe(-1);
    expect(second).not.toBe(first);
  });

  it('reports no speed after a 6 m jump', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    sounds.update(listener, [car('a', 0, 11)], 0.5);
    const voice = voiceNodes(ctx).find((v) => target(v.engine.gain) > 0)!;
    expect(target(voice.wheel.gain)).toBe(0);
    const t = npcEngineTargets(0, false, { frequencyHz: 0, cutoffHz: 0, gain: 0, wheelGain: 0 });
    expect(Math.abs(target(voice.engine.gain) - NPC_ENGINE_PEAK_GAIN * actorGain(11, 'car') * t.gain))
      .toBeLessThan(1e-6);
  });

  it('keeps gain targets with dtS = 0', () => {
    const { ctx, sounds } = setup();
    const poses = [car('a', 0, 5)];
    sounds.update(listener, poses, 0.5);
    sounds.update(listener, [car('a', 0, 6)], 0.5);
    const before = voiceNodes(ctx).map((v) => [target(v.engine.gain), target(v.wheel.gain)]);
    sounds.update(listener, [car('a', 0, 6)], 0);
    const after = voiceNodes(ctx).map((v) => [target(v.engine.gain), target(v.wheel.gain)]);
    expect(after).toEqual(before);
  });

  it('never writes NaN for non-finite position or listener', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', NaN, 5), car('b', 0, 5)], 0.5);
    sounds.update({ positionM: [NaN, 0, 0], headingRad: NaN }, [car('b', 0, 5)], 0.5);
    sounds.update(listener, [car('b', 0, 5)], NaN);
    for (const v of allTargets(ctx)) expect(Number.isFinite(v)).toBe(true);
    for (const v of voiceNodes(ctx)) expect(target(v.engine.gain)).toBeGreaterThanOrEqual(0);
  });

  it('silence() zeroes gains and the next update starts with speed 0', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    sounds.update(listener, [car('a', 0, 6)], 0.5);
    sounds.silence();
    for (const v of voiceNodes(ctx)) {
      expect(target(v.engine.gain)).toBe(0);
      expect(target(v.wheel.gain)).toBe(0);
    }
    sounds.update(listener, [car('a', 0, 7)], 0.5);
    const voice = voiceNodes(ctx).find((v) => target(v.engine.gain) > 0)!;
    expect(target(voice.wheel.gain)).toBe(0);
  });

  it('dispose stops sources once and disconnects every node', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    sounds.dispose();
    sounds.dispose();
    for (const o of ctx.oscillators) expect(o.stop).toHaveBeenCalledTimes(1);
    for (const s of ctx.sources) expect(s.stop).toHaveBeenCalledTimes(1);
    for (const n of [...ctx.filters, ...ctx.panners]) expect(n.disconnect).toHaveBeenCalled();
    for (const g of ctx.gains) if (g !== ctx.gains[0]) expect(g.disconnect).toHaveBeenCalled();
    sounds.update(listener, [car('a', 0, 5)], 0.5);
  });
});
