import { describe, expect, it } from 'vitest';
import { RecordingContext } from '../../test/fake-audio';
import { MAX_ONE_SHOTS } from '../mix';
import { createVoiceKit, noiseBuffer } from './core';

function setup() {
  const context = new RecordingContext();
  const bus = context.createGain();
  const kit = createVoiceKit(context as unknown as AudioContext, bus as unknown as AudioNode);
  return { context, bus, kit };
}

const opts = { durationS: 0.1, peak: 0.1, filter: 'highpass' as const, cutoffHz: 2000 };

describe('voice kit', () => {
  it('burst creates one buffer source on the bus and ends at delayS + durationS', () => {
    const { context, bus, kit } = setup();
    context.currentTime = 1;
    kit.burst({ ...opts, delayS: 0.25 });
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].start).toHaveBeenCalledWith(1.25);
    expect(context.sources[0].stop).toHaveBeenCalledWith(1.25 + 0.1);
    expect(kit.endS()).toBeCloseTo(1.35);
    expect(context.gains.some((g) => g.connect.mock.calls.some((c) => c[0] === bus))).toBe(true);
  });

  it('burst with attackS ramps up with linearRampToValueAtTime before the exponential decay', () => {
    const { context, kit } = setup();
    kit.burst({ ...opts, attackS: 0.02 });
    const gain = context.gains.find((g) => g.gain.exponentialRampToValueAtTime.mock.calls.length > 0)!;
    expect(gain.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.1, 0.02);
    expect(gain.gain.setValueAtTime.mock.calls[0][0]).toBeLessThan(0.001);
    expect(gain.gain.linearRampToValueAtTime.mock.invocationCallOrder[0])
      .toBeLessThan(gain.gain.exponentialRampToValueAtTime.mock.invocationCallOrder[0]);
  });

  it('the 13th burst scheduled in the same instant is dropped (sources stay 12)', () => {
    const { context, kit } = setup();
    for (let i = 0; i < MAX_ONE_SHOTS + 1; i += 1) kit.burst(opts);
    expect(context.sources).toHaveLength(MAX_ONE_SHOTS);
  });

  it('a burst whose end time has passed no longer counts toward the cap', () => {
    const { context, kit } = setup();
    for (let i = 0; i < MAX_ONE_SHOTS; i += 1) kit.burst(opts);
    context.currentTime = 1;
    kit.burst(opts);
    expect(context.sources).toHaveLength(MAX_ONE_SHOTS + 1);
  });

  it('burst plays into destination instead of the bus when one is given', () => {
    const { context, bus, kit } = setup();
    const cabin = context.createGain();
    kit.burst({ ...opts, destination: cabin as unknown as AudioNode });
    const all = [...context.gains, ...context.filters, ...context.sources];
    expect(all.some((n) => n.connect.mock.calls.some((c) => c[0] === bus))).toBe(false);
    expect(context.gains.some((g) => g.connect.mock.calls.some((c) => c[0] === cabin))).toBe(true);
  });

  it('track(endS) raises endS()', () => {
    const { kit } = setup();
    kit.track(3);
    expect(kit.endS()).toBe(3);
    kit.track(2);
    expect(kit.endS()).toBe(3);
  });

  it('noiseBuffer is identical on every call', () => {
    const context = new RecordingContext() as unknown as AudioContext;
    const a = Array.from(noiseBuffer(context).getChannelData(0).slice(0, 8));
    const b = Array.from(noiseBuffer(context).getChannelData(0).slice(0, 8));
    expect(a).toEqual(b);
  });
});
