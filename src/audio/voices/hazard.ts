import { HAZARD_TICK_PEAK_GAIN } from '../mix';
import type { VoiceKit } from './core';

const TICK_S = 0.015;
const TICK_HZ = 3200;
const CLICK_S = 0.03;
const CLICK_HZ = 900;
const CLICK_DELAY_S = 0.035;
const CLICK_SCALE = 0.7;
const OFF_SCALE = 0.6;

/** The hazard relay: a tick then a hollow click; the off beat is lower and shorter. */
export function playHazardTick(kit: VoiceKit, on: boolean): void {
  const scale = on ? 1 : OFF_SCALE;
  kit.burst({
    durationS: TICK_S * scale, peak: HAZARD_TICK_PEAK_GAIN * scale,
    filter: 'highpass', cutoffHz: TICK_HZ,
  });
  kit.burst({
    durationS: CLICK_S * scale, peak: HAZARD_TICK_PEAK_GAIN * CLICK_SCALE * scale,
    filter: 'bandpass', cutoffHz: CLICK_HZ, delayS: CLICK_DELAY_S,
  });
}
