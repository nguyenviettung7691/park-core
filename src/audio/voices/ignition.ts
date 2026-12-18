import { ENGINE_CRANK_S } from '../engine-model';
import { IGNITION_CRANK_PEAK_GAIN, IGNITION_STOP_PEAK_GAIN } from '../mix';
import type { VoiceKit } from './core';

const WHINE_START_HZ = 90;
const WHINE_END_HZ = 180;
const WHINE_CUTOFF_HZ = 500;
/** Six compression pulses over the crank, about 7.5 Hz. */
const PULSES = 6;
const PULSE_LOW = 0.25;
const PULSE_RISE = 0.35;
const CATCH_S = 0.15;
const CATCH_HZ = 300;
const CATCH_SCALE = 0.8;
const STOP_RAMP_S = 0.01;
const SILENT = 0.0001;

const SHUDDER_S = 0.35;
const SHUDDER_HZ = 120;
const SHUDDER_BODY_HZ = 45;
const SHUDDER_SCALE = 0.7;
const THUNK_S = 0.08;
const THUNK_HZ = 150;
const THUNK_BODY_HZ = 60;
const THUNK_SCALE = 0.3;

/**
 * Starter motor whine with six pulses and a catch burst. Built from its own nodes (not
 * kit.burst) so stop() can also cancel the pending catch.
 */
export function playIgnitionStart(kit: VoiceKit): { stop(): void } {
  const { context } = kit;
  const start = context.currentTime;
  const whineEnd = start + ENGINE_CRANK_S;
  const catchEnd = whineEnd + CATCH_S;
  const peak = IGNITION_CRANK_PEAK_GAIN;

  const whine = context.createOscillator();
  const whineFilter = context.createBiquadFilter();
  const pulseGain = context.createGain();
  whine.type = 'sawtooth';
  whine.frequency.setValueAtTime(WHINE_START_HZ, start);
  whine.frequency.linearRampToValueAtTime(WHINE_END_HZ, whineEnd);
  whineFilter.type = 'lowpass';
  whineFilter.frequency.setValueAtTime(WHINE_CUTOFF_HZ, start);
  const period = ENGINE_CRANK_S / PULSES;
  for (let i = 0; i < PULSES; i += 1) {
    const t = start + i * period;
    pulseGain.gain.setValueAtTime(peak * PULSE_LOW, t);
    pulseGain.gain.linearRampToValueAtTime(peak, t + period * PULSE_RISE);
    pulseGain.gain.linearRampToValueAtTime(i === PULSES - 1 ? 0 : peak * PULSE_LOW, t + period);
  }
  whine.connect(whineFilter);
  whineFilter.connect(pulseGain);
  pulseGain.connect(kit.bus);

  const catchSource = context.createBufferSource();
  const catchFilter = context.createBiquadFilter();
  const catchGain = context.createGain();
  catchSource.buffer = kit.noise;
  catchFilter.type = 'lowpass';
  catchFilter.frequency.setValueAtTime(CATCH_HZ, whineEnd);
  catchGain.gain.setValueAtTime(0, start);
  catchGain.gain.setValueAtTime(peak * CATCH_SCALE, whineEnd);
  catchGain.gain.exponentialRampToValueAtTime(SILENT, catchEnd);
  catchSource.connect(catchFilter);
  catchFilter.connect(catchGain);
  catchGain.connect(kit.bus);

  whine.onended = () => {
    whine.disconnect();
    whineFilter.disconnect();
    pulseGain.disconnect();
  };
  catchSource.onended = () => {
    catchSource.disconnect();
    catchFilter.disconnect();
    catchGain.disconnect();
  };
  whine.start(start);
  whine.stop(whineEnd);
  catchSource.start(whineEnd);
  catchSource.stop(catchEnd);
  kit.track(catchEnd);

  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      const t = context.currentTime;
      const end = t + STOP_RAMP_S;
      for (const gain of [pulseGain.gain, catchGain.gain]) {
        gain.cancelScheduledValues(t);
        gain.setValueAtTime(gain.value, t);
        gain.linearRampToValueAtTime(0, end);
      }
      // Stopping a source that has already ended, or not yet started, is harmless.
      whine.stop(end);
      catchSource.stop(end);
    },
  };
}

/** Engine shutdown: a low shudder and a dull thunk. */
export function playIgnitionStop(kit: VoiceKit): void {
  kit.burst({
    durationS: SHUDDER_S, peak: IGNITION_STOP_PEAK_GAIN * SHUDDER_SCALE, filter: 'lowpass',
    cutoffHz: SHUDDER_HZ, bodyHz: SHUDDER_BODY_HZ,
  });
  kit.burst({
    durationS: THUNK_S, peak: IGNITION_STOP_PEAK_GAIN * THUNK_SCALE, filter: 'lowpass',
    cutoffHz: THUNK_HZ, bodyHz: THUNK_BODY_HZ,
  });
}
