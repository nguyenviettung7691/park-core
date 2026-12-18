import { describe, expect, it } from 'vitest';
import { RecordingContext } from '../../test/fake-audio';
import { DUCK_FACTOR, IGNITION_CRANK_PEAK_GAIN, IGNITION_STOP_PEAK_GAIN, TONE_GAIN } from '../mix';
import { createVoiceKit, type BurstOptions, type VoiceKit } from './core';
import { playIgnitionStart, playIgnitionStop } from './ignition';

function setup() {
  const context = new RecordingContext();
  const bus = context.createGain();
  const kit = createVoiceKit(context as unknown as AudioContext, bus as unknown as AudioNode);
  return { context, bus, kit };
}

describe('playIgnitionStart', () => {
  it('creates one sawtooth whine through a 500 Hz lowpass and tracks the end at about +0.95 s', () => {
    const { context, kit } = setup();
    context.currentTime = 2;
    playIgnitionStart(kit);
    expect(context.oscillators).toHaveLength(1);
    const whine = context.oscillators[0]!;
    expect(whine.type).toBe('sawtooth');
    expect(whine.start).toHaveBeenCalled();
    expect(whine.stop).toHaveBeenCalledTimes(1);
    expect(whine.stop.mock.calls[0]![0]).toBeCloseTo(2.8, 2);
    expect(context.filters.some((f) => f.type === 'lowpass' &&
      f.frequency.setValueAtTime.mock.calls.some((c) => c[0] === 500))).toBe(true);
    expect(kit.endS()).toBeCloseTo(2.95, 2);
  });

  it('stays at or under the crank peak', () => {
    const { context, kit } = setup();
    playIgnitionStart(kit);
    for (const gain of context.gains) {
      for (const call of [...gain.gain.setValueAtTime.mock.calls,
        ...gain.gain.linearRampToValueAtTime.mock.calls]) {
        expect(call[0]).toBeLessThanOrEqual(IGNITION_CRANK_PEAK_GAIN);
      }
    }
  });

  it('stop() ramps out, stops early, disconnects, and is safe twice', () => {
    const { context, kit } = setup();
    playIgnitionStart(kit);
    const handle = playIgnitionStart(kit);
    const whine = context.oscillators[1]!;
    expect(() => { handle.stop(); handle.stop(); }).not.toThrow();
    expect(whine.stop.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(whine.stop.mock.calls.every((c) => Number.isFinite(c[0]))).toBe(true);
    // The tail and catch noise are stopped too.
    for (const source of context.sources) source.onended?.();
    (whine as unknown as { onended: (() => void) | null }).onended?.();
    expect(whine.disconnect).toHaveBeenCalled();
    expect(() => handle.stop()).not.toThrow();
  });
});

describe('playIgnitionStop', () => {
  it('plays a low shudder body and a short thunk', () => {
    const bursts: BurstOptions[] = [];
    const kit = { burst: (o: BurstOptions) => { bursts.push(o); } } as unknown as VoiceKit;
    playIgnitionStop(kit);
    expect(bursts).toHaveLength(2);
    const body = bursts.find((b) => b.bodyHz === 45)!;
    const thunk = bursts.find((b) => b.durationS === 0.08)!;
    expect(body.durationS).toBe(0.35);
    expect(body.cutoffHz).toBe(120);
    expect(thunk).toBeDefined();
    expect(body.peak + thunk.peak).toBeLessThanOrEqual(IGNITION_STOP_PEAK_GAIN + 1e-9);
  });
});

describe('ignition peaks', () => {
  it('stay under the ducked beep limit and the stop peak is small', () => {
    expect(IGNITION_CRANK_PEAK_GAIN * DUCK_FACTOR).toBeLessThanOrEqual(TONE_GAIN * 0.5);
    expect(IGNITION_STOP_PEAK_GAIN * DUCK_FACTOR).toBeLessThanOrEqual(TONE_GAIN * 0.5);
    expect(IGNITION_STOP_PEAK_GAIN).toBeLessThanOrEqual(0.05);
  });
});
