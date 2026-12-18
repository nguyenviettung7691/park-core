import { WIPER_PEAK_GAIN } from '../mix';
import type { VoiceKit } from './core';

const SWISH_S = 0.55;
const SWISH_HZ = 3000;
const SWISH_ATTACK_S = 0.2;
const THUD_S = 0.06;
const THUD_HZ = 150;
const THUD_SCALE = 0.8;

/** One wiper stroke: a rubber swish and a soft thud as the blade turns round. */
export function playWiperSweep(kit: VoiceKit): void {
  kit.burst({
    durationS: SWISH_S, peak: WIPER_PEAK_GAIN, filter: 'bandpass', cutoffHz: SWISH_HZ,
    attackS: SWISH_ATTACK_S,
  });
  kit.burst({
    durationS: THUD_S, peak: WIPER_PEAK_GAIN * THUD_SCALE, filter: 'lowpass', cutoffHz: THUD_HZ,
    delayS: SWISH_S,
  });
}
