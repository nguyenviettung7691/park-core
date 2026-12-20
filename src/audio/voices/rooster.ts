import type { AmbienceOneShot } from '../ambience';

const SILENT = 0.0001;
const ATTACK_S = 0.03;
const RELEASE_S = 0.08;
/** "Cock-a-doodle-doo": a short rise, a held rise, then a long falling glide. */
const SEGMENTS: ReadonlyArray<{ atS: number; durS: number; fromHz: number; toHz: number }> = [
  { atS: 0, durS: 0.18, fromHz: 480, toHz: 720 },
  { atS: 0.24, durS: 0.36, fromHz: 700, toHz: 820 },
  { atS: 0.66, durS: 0.75, fromHz: 800, toHz: 430 },
];
const FORMANT_HZ = 1000;
const FORMANT_Q = 2.5;
const TOP_CUT_HZ = 2400;

const level = (peak: number) => (Number.isFinite(peak) && peak > 0 ? peak : 0);
const offset = (delayS: number) => (Number.isFinite(delayS) && delayS > 0 ? delayS : 0);

/**
 * One crow: a sawtooth through a formant band-pass and a top low-pass, with three glides. Built
 * from its own oscillator envelope (kit.burst has no rising glide), so it is not counted against
 * MAX_ONE_SHOTS; kit.track(end) keeps tailS covering it. The schedule (40 s gaps or more for a
 * 1.4 s crow) bounds it to one at a time.
 */
export const synthRooster: AmbienceOneShot = {
  play(kit, peak, delayS) {
    const { context } = kit;
    const p = level(peak);
    const start = context.currentTime + offset(delayS);
    const last = SEGMENTS[SEGMENTS.length - 1]!;
    const end = start + last.atS + last.durS;

    const osc = context.createOscillator();
    const formant = context.createBiquadFilter();
    const top = context.createBiquadFilter();
    const gain = context.createGain();
    osc.type = 'sawtooth';
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(FORMANT_HZ, start);
    formant.Q.setValueAtTime(FORMANT_Q, start);
    top.type = 'lowpass';
    top.frequency.setValueAtTime(TOP_CUT_HZ, start);
    for (const s of SEGMENTS) {
      const t = start + s.atS;
      const tEnd = t + s.durS;
      osc.frequency.setValueAtTime(s.fromHz, t);
      osc.frequency.linearRampToValueAtTime(s.toHz, tEnd);
      gain.gain.setValueAtTime(SILENT, t);
      gain.gain.linearRampToValueAtTime(p, t + ATTACK_S);
      gain.gain.linearRampToValueAtTime(p, tEnd - RELEASE_S);
      gain.gain.exponentialRampToValueAtTime(SILENT, tEnd);
    }
    osc.connect(formant);
    formant.connect(top);
    top.connect(gain);
    gain.connect(kit.bus);
    osc.onended = () => {
      osc.disconnect();
      formant.disconnect();
      top.disconnect();
      gain.disconnect();
    };
    osc.start(start);
    osc.stop(end);
    kit.track(end);
  },
};
