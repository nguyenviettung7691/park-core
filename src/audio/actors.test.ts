import { describe, expect, it, vi } from 'vitest';
import { RecordingContext } from '../test/fake-audio';
import type { ActorPose } from '../world/actors';
import { createActorSounds } from './actors';
import { actorGain, actorSpeedMps, npcEngineTargets, MAX_CAR_VOICES, type Listener } from './actor-model';
import { FOOTSTEP_PEAK_GAIN, NPC_ENGINE_PEAK_GAIN } from './mix';
import { createVoiceKit } from './voices/core';

vi.mock('./actor-model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./actor-model')>();
  return { ...actual, actorSpeedMps: vi.fn(actual.actorSpeedMps) };
});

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
    id, kind: 'car', visible: true, positionM: [x, 0, z], yawRad: 0, pitchRad: 0, braking: false,
    strideM: 0, steerRad: 0, indicator: 'off', reversing: false, ...extra,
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
    expect(voice.panner.pan.value).toBeGreaterThan(0);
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
    ctx.currentTime += 0.1;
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

  it('keeps the farthest of 4 cars silent', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 4), car('d', 0, 16), car('b', 0, 8), car('c', 0, 12)], 0.5);
    const voices = voiceNodes(ctx);
    const audible = voices.filter((v) => target(v.engine.gain) > 0);
    expect(audible).toHaveLength(3);
    const pans = new Set(audible.map((v) => target(v.panner.pan)));
    expect(pans.size).toBe(1); // all straight ahead; identity checked by gain order below
    const gains = audible.map((v) => target(v.engine.gain)).sort((x, y) => x - y);
    const t = npcEngineTargets(0, false, { frequencyHz: 0, cutoffHz: 0, gain: 0, wheelGain: 0 });
    const expected = [12, 8, 4].map((d) => NPC_ENGINE_PEAK_GAIN * actorGain(d, 'car') * t.gain);
    gains.forEach((g, i) => expect(Math.abs(g - expected[i]!)).toBeLessThan(1e-6));
    // The 16 m car (the farthest) has no voice: no audible gain matches its level.
    const farGain = NPC_ENGINE_PEAK_GAIN * actorGain(16, 'car') * t.gain;
    expect(gains.some((g) => Math.abs(g - farGain) < 1e-9)).toBe(false);
  });

  it('reassigns a freed voice on the following frame, not the same one', () => {
    const { ctx, sounds } = setup();
    const three = (ids: string[]) => ids.map((id, i) => car(id, 0, 4 + i * 4));
    sounds.update(listener, three(['a', 'b', 'c']), 0.5);
    // 'a' leaves, 'd' arrives while all 3 voices are busy: no free voice this frame.
    sounds.update(listener, [car('b', 0, 8), car('c', 0, 12), car('d', 0, 16)], 0.5);
    expect(voiceNodes(ctx).filter((v) => target(v.engine.gain) > 0)).toHaveLength(2);
    // Before the fade has finished the voice is not offered, even a frame later.
    ctx.currentTime += 0.1;
    sounds.update(listener, [car('b', 0, 8), car('c', 0, 12), car('d', 0, 16)], 0.5);
    expect(voiceNodes(ctx).filter((v) => target(v.engine.gain) > 0)).toHaveLength(2);
    ctx.currentTime += 0.2;
    sounds.update(listener, [car('b', 0, 8), car('c', 0, 12), car('d', 0, 16)], 0.5);
    expect(voiceNodes(ctx).filter((v) => target(v.engine.gain) > 0)).toHaveLength(3);
  });

  it('starts a newly assigned voice without gliding frequency, cutoff or pan', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 5, 0)], 0.5);
    const voice = voiceNodes(ctx).find((v) => target(v.engine.gain) > 0)!;
    expect(voice.panner.pan.setTargetAtTime).not.toHaveBeenCalled();
    expect(voice.panner.pan.setValueAtTime.mock.calls.at(-1)![0]).toBeGreaterThan(0);
    for (const o of ctx.oscillators) {
      expect(o.frequency.setValueAtTime.mock.calls[0]![0]).toBeCloseTo(800 / 30, 6);
    }
    sounds.update(listener, [car('a', 5, 0)], 0.5);
    expect(voice.panner.pan.setTargetAtTime).toHaveBeenCalledTimes(1);
  });

  it('works without a stereo panner, connecting straight to the cabin filter', () => {
    const ctx = new RecordingContext();
    (ctx as unknown as { createStereoPanner?: unknown }).createStereoPanner = undefined;
    const bus = ctx.createGain();
    const kit = createVoiceKit(ctx as unknown as AudioContext, bus as unknown as AudioNode);
    const sounds = createActorSounds(kit);
    const cabin = ctx.filters.find((f) => f.connect.mock.calls.some((c) => c[0] === bus))!;
    const feeders = ctx.gains.filter((g) => g.connect.mock.calls.some((c) => c[0] === cabin));
    expect(feeders).toHaveLength(MAX_CAR_VOICES * 2);
    sounds.update(listener, [car('a', 3, 4)], 0.5);
    expect(feeders.some((g) => target(g.gain) > 0)).toBe(true);
    sounds.dispose();
  });

  it('leaves nothing playing or connected after dispose, even on later updates', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    sounds.dispose();
    const counts = allTargets(ctx).length;
    sounds.update(listener, [car('a', 0, 5)], 0.5);
    sounds.silence();
    expect(allTargets(ctx).length).toBe(counts);
    for (const n of [...ctx.filters, ...ctx.panners, ...ctx.oscillators, ...ctx.sources]) {
      expect(n.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const o of ctx.oscillators) expect(o.stop).toHaveBeenCalledTimes(1);
    for (const s of ctx.sources) expect(s.stop).toHaveBeenCalledTimes(1);
  });

  it('reuses one scratch previous-position object across updates', () => {
    const { sounds } = setup();
    const spy = vi.mocked(actorSpeedMps);
    spy.mockClear();
    sounds.update(listener, [car('a', 0, 5), car('b', 0, 8)], 0.5);
    sounds.update(listener, [car('a', 0, 6), car('b', 0, 9)], 0.5);
    sounds.update(listener, [car('a', 0, 7), car('b', 0, 10)], 0.5);
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(4);
    const first = spy.mock.calls[0]![0];
    for (const c of spy.mock.calls) expect(c[0]).toBe(first);
  });
});

function ped(id: string, z: number, strideM: number, extra: Partial<ActorPose> = {}): ActorPose {
  return car(id, 0, z, { kind: 'pedestrian', strideM, ...extra });
}

/** Footstep one-shots: the gains wired straight to the bus, with their first scheduled value. */
function steps(ctx: Ctx, bus: unknown) {
  return ctx.gains
    .filter((g) => g !== bus && g.connect.mock.calls.some((c) => c[0] === bus))
    .map((g) => g.gain.setValueAtTime.mock.calls[0]![0] as number);
}

describe('cars on stacked decks', () => {
  const engineOf = (...poses: ActorPose[]) => {
    const { ctx, sounds } = setup();
    sounds.update(listener, poses, 1 / 60);
    const voices = voiceNodes(ctx).map(({ engine, panner }) => ({
      gain: target(engine.gain),
      pan: panner.pan.setValueAtTime.mock.calls.at(-1)![0] as number,
    }));
    return voices.sort((a, b) => b.gain - a.gain);
  };
  const above = (id: string, x: number, z: number, y: number, extra: Partial<ActorPose> = {}) =>
    car(id, x, z, { positionM: [x, y, z], ...extra });

  it('counts 2.8 m of height for a car with its own path heights, in loudness and pan', () => {
    const [flat] = engineOf(above('car', 3, 0, 2.8));
    const [stacked] = engineOf(above('car', 3, 0, 2.8, { ownHeights: true }));
    const distanceM = Math.hypot(3, 2.8);
    expect(flat.pan).toBeCloseTo(1, 9);
    expect(stacked.gain / flat.gain).toBeCloseTo(actorGain(distanceM, 'car') / actorGain(3, 'car'), 9);
    expect(stacked.gain).toBeLessThan(flat.gain);
    expect(stacked.pan).toBeCloseTo(3 / distanceM, 9);
  });

  it('gives a voice to the cars nearest in space', () => {
    // Straight above, 9 m off in space; the others are 5 to 7 m off on this deck.
    const poses = [above('up', 0, 0, 9, { ownHeights: true }),
      ...[5, 6, 7].map((x) => above(`near-${x}`, x, 0, 0, { ownHeights: true }))];
    const gains = engineOf(...poses).map(({ gain }) => gain);
    expect(gains).toHaveLength(MAX_CAR_VOICES);
    gains.forEach((gain, i) => expect(gain / gains[0]).toBeCloseTo(
      actorGain(5 + i, 'car') / actorGain(5, 'car'), 9));
  });
});

describe('createActorSounds footsteps', () => {
  it('plays one footstep for 0.8 m of stride with the distance-scaled peak', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(listener, [ped('p', 3, 0)], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES);
    sounds.update(listener, [ped('p', 3, 0.8)], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES + 1);
    const peaks = steps(ctx, bus);
    expect(peaks).toHaveLength(1);
    expect(peaks[0]).toBeCloseTo(FOOTSTEP_PEAK_GAIN * actorGain(3, 'pedestrian'), 9);
  });

  it('plays two footsteps for 1.5 m of stride, the second delayed 0.1 s', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [ped('p', 3, 0)], 0.1);
    sounds.update(listener, [ped('p', 3, 1.5)], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES + 2);
    const starts = ctx.sources.slice(MAX_CAR_VOICES).map((s) => s.start.mock.calls[0]![0] as number);
    expect(starts[1]! - starts[0]!).toBeCloseTo(0.1, 6);
  });

  it('plays one footstep burst when two pedestrians step in the same frame, at the loudest peak', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(listener, [ped('p', 3, 0), ped('q', 5, 0)], 0.1);
    sounds.update(listener, [ped('p', 3, 0.8), ped('q', 5, 0.8)], 0.1);
    const peaks = steps(ctx, bus);
    expect(peaks).toHaveLength(1);
    expect(peaks[0]).toBeCloseTo(FOOTSTEP_PEAK_GAIN * actorGain(3, 'pedestrian'), 9);
  });

  it.each([
    ['too far', ped('p', 9, 0.8)],
    ['hidden', ped('p', 3, 0.8, { visible: false })],
    ['backwards stride', ped('p', 3, -1)],
    ['5 m stride jump', ped('p', 3, 5)],
    ['non-finite stride', ped('p', 3, Number.NaN)],
    ['non-finite position', ped('p', 3, 0.8, { positionM: [Number.NaN, 0, 3] })],
  ])('plays no footstep when %s', (_name, pose) => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [ped('p', pose.positionM[2], 0, { visible: pose.visible, positionM: pose.positionM })], 0.1);
    sounds.update(listener, [pose], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES);
  });

  it('plays none on a repeated frame with dtS = 0', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [ped('p', 3, 0)], 0.1);
    sounds.update(listener, [ped('p', 3, 0.8)], 0);
    sounds.update(listener, [ped('p', 3, 0.8)], 0);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES);
    sounds.update(listener, [ped('p', 3, 0.8)], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES + 1);
  });

  it('only records the stride on the first update', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [ped('p', 3, 5.6)], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES);
  });

  it('dtS = 0 on the first frame records nothing: the next dtS > 0 frame only records, then steps', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [ped('p', 3, 0)], 0);
    sounds.update(listener, [ped('p', 3, 0.8)], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES);
    sounds.update(listener, [ped('p', 3, 1.6)], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES + 1);
  });

  it('never plays a footstep for a car', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [car('a', 0, 30, { strideM: 0 })], 0.1);
    sounds.update(listener, [car('a', 0, 30, { strideM: 3 })], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES);
  });

  it('silence() forgets stride so the next update only records', () => {
    const { ctx, sounds } = setup();
    sounds.update(listener, [ped('p', 3, 0)], 0.1);
    sounds.silence();
    sounds.update(listener, [ped('p', 3, 0.8)], 0.1);
    expect(ctx.sources.length).toBe(MAX_CAR_VOICES);
  });

  it('allocates no arrays per frame when nothing steps', () => {
    const { sounds } = setup();
    const poses = [ped('p', 3, 0), car('a', 0, 5)];
    sounds.update(listener, poses, 0.1);
    sounds.update(listener, poses, 0.1);
    const spy = vi.spyOn(Array.prototype, 'filter');
    const fromSpy = vi.spyOn(Array, 'from');
    sounds.update(listener, poses, 0.1);
    expect(spy).not.toHaveBeenCalled();
    expect(fromSpy).not.toHaveBeenCalled();
    spy.mockRestore();
    fromSpy.mockRestore();
  });
});
