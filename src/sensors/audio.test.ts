import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SensorBand, SensorId, SensorReading, SensorSnapshot } from '../contracts';
import type { DrivingSounds } from '../audio/driving';
import { createAudio } from './audio';
import { selectMostSevereWarning } from './warnings';

class FakeAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  readonly destination = {};
  readonly gain = {
    value: 0,
    setValueAtTime: vi.fn((value: number) => { this.gain.value = value; }),
    cancelScheduledValues: vi.fn(),
  };
  readonly oscillator = {
    frequency: { value: 880, setValueAtTime: vi.fn() },
    type: 'sine',
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    disconnect: vi.fn(),
  };
  readonly gainNode = {
    gain: this.gain,
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
  readonly resume = vi.fn(async () => { this.state = 'running'; });
  readonly suspend = vi.fn(async () => { this.state = 'suspended'; });
  readonly close = vi.fn(async () => { this.state = 'closed'; });
  readonly createOscillator = vi.fn(() => this.oscillator);
  readonly createGain = vi.fn(() => this.gainNode);

  constructor() { audioContexts.push(this); }
}

const audioContexts: FakeAudioContext[] = [];

afterEach(() => {
  audioContexts.length = 0;
  vi.unstubAllGlobals();
});

function reading(id: SensorId, distanceM: number | null, band: SensorBand): SensorReading {
  return { id, distanceM, obstacleId: null, band };
}

function snapshot(readings: readonly SensorReading[]): SensorSnapshot {
  return { sampledAtS: 0, readings };
}

function audioForBand(band: SensorBand, distanceM: number): SensorSnapshot {
  return snapshot([reading('front-center', distanceM, band)]);
}

describe('accessible warning audio', () => {
  it('uses one stream for the most severe warning and prefers travel direction on a tie', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const output = createAudio();
    expect(await output.unlock()).toBe('ready');
    const context = audioContexts[0]!;
    output.update(snapshot([
      reading('front-center', 1, 'green'),
      reading('rear-center', 0.2, 'stop'),
    ]), 1, 0);
    expect(context.createOscillator).toHaveBeenCalledOnce();
    expect(context.oscillator.start).toHaveBeenCalledOnce();
    expect(context.gain.value).toBeGreaterThan(0);
    output.update(snapshot([
      reading('front-center', 1, 'green'),
      reading('rear-center', 0.2, 'stop'),
    ]), 1, 0.21);
    expect(context.gain.value).toBeGreaterThan(0);
    output.dispose();

    const tied = createAudio();
    expect(await tied.unlock()).toBe('ready');
    const tiedContext = audioContexts[1]!;
    const readings = [
      reading('front-center', 0.5, 'red'),
      reading('rear-center', 0.5, 'red'),
    ];
    expect(selectMostSevereWarning(readings, 1)?.id).toBe('front-center');
    expect(selectMostSevereWarning(readings, -1)?.id).toBe('rear-center');
    tied.update(snapshot(readings), 1, 0);
    tied.update(snapshot(readings), 1, 0.21);
    expect(tiedContext.gain.value).toBeGreaterThan(0);
    tied.dispose();

    const reverse = createAudio();
    expect(await reverse.unlock()).toBe('ready');
    const reverseContext = audioContexts[2]!;
    reverse.update(snapshot(readings), -1, 0);
    reverse.update(snapshot(readings), -1, 0.21);
    expect(reverseContext.gain.value).toBeGreaterThan(0);
    reverse.suspend();
    reverse.dispose();
  });

  it('keeps the most severe warning audible when a closer sensor has a lower band', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const output = createAudio();
    expect(await output.unlock()).toBe('ready');
    const context = audioContexts[0]!;
    const sensors = snapshot([
      reading('front-center', 0.2, 'red'),
      reading('front-left', 0.3, 'stop'),
    ]);
    output.update(sensors, 0, 0);
    output.update(sensors, 0, 0.1);
    expect(context.gain.value).toBeGreaterThan(0);
    output.dispose();
  });

  it.each([
    ['green', 1.01],
    ['yellow', 0.51],
    ['red', 0.21],
  ] as const)('uses the %s warning interval', async (band, interval) => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const output = createAudio();
    expect(await output.unlock()).toBe('ready');
    const context = audioContexts[0]!;
    const sensors = audioForBand(band, 1);
    output.update(sensors, 0, 0);
    expect(context.gain.value).toBeGreaterThan(0);
    output.update(sensors, 0, interval - 0.02);
    expect(context.gain.value).toBe(0);
    output.update(sensors, 0, interval + 0.01);
    expect(context.gain.value).toBeGreaterThan(0);
    output.dispose();
  });

  it('keeps STOP continuous, honors volume and mute, suspends, and disposes resources', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const output = createAudio();
    expect(await output.unlock()).toBe('ready');
    const context = audioContexts[0]!;
    const sensors = audioForBand('stop', 0.2);
    output.update(sensors, 0, 0);
    const fullVolume = context.gain.value;
    output.setVolume(0.25);
    output.update(sensors, 0, 0.3);
    expect(context.gain.value).toBeCloseTo(fullVolume / 2);
    output.setMuted(true);
    output.update(sensors, 0, 0.4);
    expect(context.gain.value).toBe(0);
    output.setMuted(false);
    output.suspend();
    expect(context.suspend).toHaveBeenCalledOnce();
    expect(context.gain.value).toBe(0);
    output.dispose();
    expect(context.oscillator.stop).toHaveBeenCalledOnce();
    expect(context.close).toHaveBeenCalledOnce();
  });

  it('reports unavailable audio without affecting a live sensor snapshot', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const output = createAudio();
    const sensors = audioForBand('red', 0.5);
    expect(await output.unlock()).toBe('unavailable');
    output.update(sensors, 0, 0);
    expect(sensors.readings[0]?.band).toBe('red');
    output.dispose();
  });

  function drivingSpy(tail = 0) {
    const sounds = {
      tail,
      setLevel: vi.fn(),
      setDucked: vi.fn(),
      update: vi.fn(),
      silenceContinuous: vi.fn(),
      tailS: vi.fn(() => sounds.tail),
      dispose: vi.fn(),
    };
    const factory = vi.fn((): DrivingSounds => sounds);
    return { sounds, factory };
  }

  it('mute and driving volume act on the right buses', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const { sounds, factory } = drivingSpy();
    const output = createAudio(undefined, factory);
    expect(factory).not.toHaveBeenCalled();
    expect(await output.unlock()).toBe('ready');
    expect(factory).toHaveBeenCalledOnce();
    const context = audioContexts[0]!;
    expect(sounds.setLevel).toHaveBeenLastCalledWith(0.5 * 0.6);
    output.setMuted(true);
    expect(sounds.setLevel).toHaveBeenLastCalledWith(0);
    output.setMuted(false);
    output.setDrivingVolume(0);
    expect(sounds.setLevel).toHaveBeenLastCalledWith(0);
    output.update(audioForBand('red', 0.5), 0, 0);
    expect(context.gain.value).toBeGreaterThan(0);
    expect(() => output.setDrivingVolume(1.5)).toThrow(RangeError);
    output.dispose();
    expect(sounds.dispose).toHaveBeenCalledOnce();
  });

  it('ducks driving sounds during a warning', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const { sounds, factory } = drivingSpy();
    const output = createAudio(undefined, factory);
    await output.unlock();
    output.update(audioForBand('red', 0.5), 0, 0);
    expect(sounds.setDucked).toHaveBeenLastCalledWith(true);
    output.update(snapshot([]), 0, 0.1);
    expect(sounds.setDucked).toHaveBeenLastCalledWith(false);
    // A final impact rings out at the ducked level: suspend leaves the duck alone.
    output.update(audioForBand('stop', 0.2), 0, 0.2);
    output.suspend();
    expect(sounds.setDucked).toHaveBeenLastCalledWith(true);
    output.dispose();
  });

  it('forwards driving frames only while active', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const { sounds, factory } = drivingSpy();
    const output = createAudio(undefined, factory);
    const frame = { snapshot: {} as never, events: [] };
    output.drive(frame);
    await output.unlock();
    output.drive(frame);
    output.suspend();
    output.drive(frame);
    expect(sounds.update).toHaveBeenCalledOnce();
    output.dispose();
  });

  it('delays suspend for a pending tail', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.useFakeTimers();
    try {
      const { sounds, factory } = drivingSpy(0.4);
      const output = createAudio(undefined, factory);
      await output.unlock();
      const context = audioContexts[0]!;
      output.update(audioForBand('stop', 0.2), 0, 0);
      output.suspend();
      expect(sounds.silenceContinuous).toHaveBeenCalledOnce();
      expect(context.gain.value).toBe(0);
      expect(context.suspend).not.toHaveBeenCalled();
      vi.advanceTimersByTime(460);
      expect(context.suspend).toHaveBeenCalledOnce();

      sounds.tail = 0;
      await output.unlock();
      output.suspend();
      // With no tail, a short fade still runs so the engine is not cut mid-waveform.
      expect(context.suspend).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(100);
      expect(context.suspend).toHaveBeenCalledTimes(2);
      output.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels the delayed suspend on unlock and dispose', async () => {
    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.useFakeTimers();
    try {
      const { factory } = drivingSpy(0.5);
      const output = createAudio(undefined, factory);
      await output.unlock();
      const context = audioContexts[0]!;
      output.suspend();
      expect(await output.unlock()).toBe('ready');
      vi.advanceTimersByTime(1000);
      expect(context.suspend).not.toHaveBeenCalled();
      expect(context.state).toBe('running');

      output.suspend();
      output.dispose();
      vi.advanceTimersByTime(1000);
      expect(context.suspend).not.toHaveBeenCalled();
      expect(context.close).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
