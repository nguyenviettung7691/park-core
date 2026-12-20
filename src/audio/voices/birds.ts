import type { AmbienceOneShot } from '../ambience';

const SILENT = 0.0001;
const CHIRP_S = 0.07;
const CHIRP_GAP_S = 0.05;
const ATTACK_S = 0.008;
/** Fundamentals sit in the cabin low-pass passband (AMBIENCE_CABIN_CUTOFF_HZ); a triangle's odd
 * partials keep the chirp bright. */
const LOW_HZ = 900;
const HIGH_HZ = 1500;
/** Calls cycle through 2, 3 and 4 chirps, alternately rising and falling, so a park varies. */
const MIN_CHIRPS = 2;
const CHIRP_KINDS = 3;

const level = (peak: number) => (Number.isFinite(peak) && peak > 0 ? peak : 0);
const offset = (delayS: number) => (Number.isFinite(delayS) && delayS > 0 ? delayS : 0);

/**
 * A short triangle chirp phrase on one oscillator. Built from its own envelope (kit.burst has no
 * rising glide), so it is not counted against MAX_ONE_SHOTS; kit.track(end) keeps tailS covering
 * it. The schedule (6 s gaps or more for a phrase under 0.5 s) bounds it to one at a time.
 */
function createBird(): AmbienceOneShot {
  let call = 0;
  return {
    play(kit, peak, delayS) {
      const { context } = kit;
      const p = level(peak);
      const start = context.currentTime + offset(delayS);
      const chirps = MIN_CHIRPS + (call % CHIRP_KINDS);
      const rising = call % 2 === 0;
      call = (call + 1) % (CHIRP_KINDS * 2);
      const [fromHz, toHz] = rising ? [LOW_HZ, HIGH_HZ] : [HIGH_HZ, LOW_HZ];

      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = 'triangle';
      let end = start;
      for (let i = 0; i < chirps; i += 1) {
        const t = start + i * (CHIRP_S + CHIRP_GAP_S);
        end = t + CHIRP_S;
        osc.frequency.setValueAtTime(fromHz, t);
        osc.frequency.exponentialRampToValueAtTime(toHz, end);
        gain.gain.setValueAtTime(SILENT, t);
        gain.gain.linearRampToValueAtTime(p, t + ATTACK_S);
        gain.gain.exponentialRampToValueAtTime(SILENT, end);
      }
      osc.connect(gain);
      gain.connect(kit.bus);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(start);
      osc.stop(end);
      kit.track(end);
    },
  };
}

export const synthBird: AmbienceOneShot = createBird();
