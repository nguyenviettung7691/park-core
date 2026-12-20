import type { AmbienceOneShot } from '../ambience';
import { THUNDER_PEAK_GAIN } from '../mix';

/** Near thunder (at least this fraction of the full peak) opens with a bright crack. */
const CRACK_FROM = 0.5;
const CRACK_S = 0.3;
const CRACK_HZ = 600;
const CRACK_SCALE = 0.6;
/** The rumble rolls in this long after the crack. */
const RUMBLE_AFTER_CRACK_S = 0.12;
/** Near thunder rolls longer: 2 s when faint up to 5 s at the full peak. */
const RUMBLE_MIN_S = 2;
const RUMBLE_MAX_S = 5;
const RUMBLE_HZ = 180;
const RUMBLE_BODY_HZ = 45;
const RUMBLE_ATTACK_S = 0.35;

const level = (peak: number) => (Number.isFinite(peak) && peak > 0 ? peak : 0);
const offset = (delayS: number) => (Number.isFinite(delayS) && delayS > 0 ? delayS : 0);

/** Two kit.burst calls: an optional crack, then a long low-passed rumble that swells in. */
export const synthThunder: AmbienceOneShot = {
  play(kit, peak, delayS) {
    const p = level(peak);
    const d = offset(delayS);
    // `near` comes from the shelter-scaled peak, so covered thunder is deliberately the distant,
    // no-crack shape.
    const near = Math.min(1, p / THUNDER_PEAK_GAIN);
    const crack = near >= CRACK_FROM;
    if (crack) {
      kit.burst({
        durationS: CRACK_S, peak: p * CRACK_SCALE, filter: 'highpass', cutoffHz: CRACK_HZ,
        delayS: d, destination: kit.bus,
      });
    }
    kit.burst({
      durationS: RUMBLE_MIN_S + (RUMBLE_MAX_S - RUMBLE_MIN_S) * near, peak: p, filter: 'lowpass',
      cutoffHz: RUMBLE_HZ, bodyHz: RUMBLE_BODY_HZ, attackS: RUMBLE_ATTACK_S,
      delayS: d + (crack ? RUMBLE_AFTER_CRACK_S : 0), destination: kit.bus,
    });
  },
};
