import { describe, expect, it } from 'vitest';
import { HAZARD_TICK_PEAK_GAIN, STEERING_PEAK_GAIN, WIPER_PEAK_GAIN } from '../mix';
import { RecordingContext } from '../../test/fake-audio';
import { createVoiceKit, type BurstOptions, type VoiceKit } from './core';
import { playHazardTick } from './hazard';
import { createSteeringWhirr } from './steering';
import { playWiperSweep } from './wipers';

function recorder() {
  const bursts: BurstOptions[] = [];
  const kit = { burst: (o: BurstOptions) => { bursts.push(o); } } as unknown as VoiceKit;
  return { bursts, kit };
}

describe('playWiperSweep', () => {
  it('plays a swish and a delayed thud', () => {
    const { bursts, kit } = recorder();
    playWiperSweep(kit);
    expect(bursts).toHaveLength(2);
    expect(bursts[0]).toMatchObject({ filter: 'bandpass', cutoffHz: 3000, attackS: 0.2, durationS: 0.55 });
    expect(bursts[1]).toMatchObject({ filter: 'lowpass', cutoffHz: 150, durationS: 0.06, delayS: 0.55 });
    expect(Math.max(...bursts.map((b) => b.peak))).toBeLessThanOrEqual(WIPER_PEAK_GAIN);
  });
});

describe('playHazardTick', () => {
  it('plays a tick and a relay click, lower and shorter for off', () => {
    const on = recorder();
    const off = recorder();
    playHazardTick(on.kit, true);
    playHazardTick(off.kit, false);
    expect(on.bursts).toHaveLength(2);
    expect(on.bursts[0]).toMatchObject({ filter: 'highpass', cutoffHz: 3200 });
    expect(on.bursts[1]).toMatchObject({ filter: 'bandpass', cutoffHz: 900, delayS: 0.035 });
    expect(Math.max(...on.bursts.map((b) => b.peak))).toBeLessThanOrEqual(HAZARD_TICK_PEAK_GAIN);
    expect(off.bursts[0]!.peak).toBeLessThan(on.bursts[0]!.peak);
    expect(off.bursts[0]!.durationS).toBeLessThan(on.bursts[0]!.durationS);
  });
});

describe('createSteeringWhirr', () => {
  function build() {
    const context = new RecordingContext();
    const kit = createVoiceKit(context as unknown as AudioContext, context.destination as unknown as AudioNode);
    const sources = context.sources.length;
    const filters = context.filters.length;
    const whirr = createSteeringWhirr(kit);
    return { context, whirr, sources, filters };
  }

  it('adds one looping source and one filter once, however often the level moves', () => {
    const { context, whirr, sources, filters } = build();
    expect(context.sources).toHaveLength(sources + 1);
    expect(context.filters).toHaveLength(filters + 1);
    for (let i = 0; i < 50; i += 1) whirr.setLevel(i / 50);
    expect(context.sources).toHaveLength(sources + 1);
    expect(context.filters).toHaveLength(filters + 1);
    const source = context.sources[sources]!;
    expect(source.loop).toBe(true);
    expect(source.start).toHaveBeenCalledTimes(1);
  });

  it('keeps gain at or under the peak and ignores non-finite levels', () => {
    const { context, whirr } = build();
    const gain = context.gains[context.gains.length - 1]!.gain;
    whirr.setLevel(5);
    expect(gain.value).toBeLessThanOrEqual(STEERING_PEAK_GAIN);
    const calls = gain.setTargetAtTime.mock.calls.length;
    whirr.setLevel(Number.NaN);
    expect(gain.setTargetAtTime.mock.calls.length).toBe(calls);
  });

  it('silences, then stops and disconnects on dispose', () => {
    const { context, whirr, sources } = build();
    const gainNode = context.gains[context.gains.length - 1]!;
    whirr.setLevel(1);
    whirr.silence();
    expect(gainNode.gain.value).toBe(0);
    whirr.dispose();
    const source = context.sources[sources]!;
    expect(source.stop).toHaveBeenCalledTimes(1);
    expect(source.disconnect).toHaveBeenCalled();
    expect(gainNode.disconnect).toHaveBeenCalled();
    expect(() => { whirr.setLevel(1); whirr.silence(); whirr.dispose(); }).not.toThrow();
  });
});
