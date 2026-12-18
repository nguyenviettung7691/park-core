/**
 * Mixing constants for the soundscape. The beep keeps its own gain (volume x TONE_GAIN);
 * driving sounds run on a separate bus so they can be turned down without losing the beep.
 */

/** Peak gain of the parking-sensor beep at volume 1. */
export const TONE_GAIN = 0.15;
export const DEFAULT_DRIVING_VOLUME = 0.6;

/** Driving bus factor while a sensor warning is active, so the beep is never masked. */
export const DUCK_FACTOR = 0.35;
/** Short linear duck-in, so a one-shot starting in the same frame as a warning is lowered. */
export const DUCK_ATTACK_S = 0.005;
export const DUCK_RELEASE_S = 0.3;

/** Voice peaks at bus gain 1. Ducked, each stays at least 6 dB under TONE_GAIN. */
export const ENGINE_IDLE_GAIN = 0.03;
export const ENGINE_PEAK_GAIN = 0.09;
export const SCRUB_PEAK_GAIN = 0.06;
export const THUMP_PEAK_GAIN = 0.18;
export const TICK_PEAK_GAIN = 0.06;
export const IMPACT_PEAK_GAIN = 0.2;

/** Most one-shot bursts scheduled at once; the rest of a crowded frame is dropped. */
export const MAX_ONE_SHOTS = 12;

export function drivingBusGain(
  volume: number, muted: boolean, drivingVolume: number, ducked: boolean,
): number {
  if (muted) return 0;
  return volume * drivingVolume * (ducked ? DUCK_FACTOR : 1);
}
