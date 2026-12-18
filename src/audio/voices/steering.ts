import { STEERING_PEAK_GAIN } from '../mix';
import type { VoiceKit } from './core';

const WHIRR_HZ = 600;
const WHIRR_Q = 1.5;
const LEVEL_TIME_CONSTANT_S = 0.05;
const SILENCE_TIME_CONSTANT_S = 0.01;

export interface SteeringWhirr {
  /** Level 0..1; anything else is ignored. */
  setLevel(level: number): void;
  silence(): void;
  dispose(): void;
}

/** Power-steering whirr: one looping noise source, created once, driven only by gain. */
export function createSteeringWhirr(kit: VoiceKit): SteeringWhirr {
  const { context } = kit;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = kit.noise;
  source.loop = true;
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(WHIRR_HZ, context.currentTime);
  filter.Q.setValueAtTime(WHIRR_Q, context.currentTime);
  gain.gain.setValueAtTime(0, context.currentTime);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(kit.bus);
  source.start();
  let disposed = false;

  return {
    setLevel(level) {
      if (disposed || !Number.isFinite(level)) return;
      const clamped = Math.min(1, Math.max(0, level));
      gain.gain.setTargetAtTime(clamped * STEERING_PEAK_GAIN, context.currentTime, LEVEL_TIME_CONSTANT_S);
    },
    silence() {
      if (disposed) return;
      const t = context.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, SILENCE_TIME_CONSTANT_S);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      source.stop();
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    },
  };
}
