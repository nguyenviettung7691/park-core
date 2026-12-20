import type { AmbienceOneShot } from '../ambience';

const BARK_S = 0.14;
const BARK_NOISE_HZ = 900;
/** The body glides down to 0.6x over the bark (kit.burst), so 480 Hz ends near 290 Hz. */
const BARK_BODY_HZ = 480;
const BARK_ATTACK_S = 0.01;

const level = (peak: number) => (Number.isFinite(peak) && peak > 0 ? peak : 0);
const offset = (delayS: number) => (Number.isFinite(delayS) && delayS > 0 ? delayS : 0);

/** One bark: a short low-passed noise with a voiced body, one kit.burst under the shared cap. */
export const synthBark: AmbienceOneShot = {
  play(kit, peak, delayS) {
    kit.burst({
      durationS: BARK_S, peak: level(peak), filter: 'lowpass', cutoffHz: BARK_NOISE_HZ,
      bodyHz: BARK_BODY_HZ, attackS: BARK_ATTACK_S, delayS: offset(delayS), destination: kit.bus,
    });
  },
};
