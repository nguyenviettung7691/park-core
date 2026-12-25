import type { AmbienceOneShot } from '../ambience';

const SILENT = 0.0001;

const level = (peak: number) => (Number.isFinite(peak) && peak > 0 ? peak : 0);
const offset = (delayS: number) => (Number.isFinite(delayS) && delayS > 0 ? delayS : 0);

const HORN_HZ = 420;
const HORN_S = 0.18;
/** Second beep starts this long after the first. */
const HORN_STEP_S = 0.26;
const HORN_ATTACK_S = 0.12;
/** A burst always mixes in noise; a low-pass this low leaves only the tone. */
const HORN_NOISE_HZ = 20;

/** "Beep beep": two short steady square tones, each one kit.burst under the shared cap. */
export const synthHorn: AmbienceOneShot = {
  play(kit, peak, delayS) {
    for (let i = 0; i < 2; i += 1) {
      kit.burst({
        durationS: HORN_S, peak: level(peak), filter: 'lowpass', cutoffHz: HORN_NOISE_HZ,
        bodyHz: HORN_HZ, bodyType: 'square', bodyGlide: 1, attackS: HORN_ATTACK_S,
        delayS: offset(delayS) + i * HORN_STEP_S, destination: kit.bus,
      });
    }
  },
};

const PASS_S = 1.8;
const PASS_FROM_HZ = 80;
const PASS_TOP_HZ = 125;
const PASS_TO_HZ = 65;
const PASS_CUTOFF_HZ = 700;
/** A filtered sawtooth overshoots its envelope by about a quarter; this keeps it under the peak. */
const PASS_HEADROOM = 0.75;

/**
 * One motorbike going by: a sawtooth engine note whose level and pitch rise to the middle and fall
 * away. Its own envelope, so not counted against MAX_ONE_SHOTS; gaps of 12 s or more for a 1.8 s
 * pass bound the street to one at a time. The basement's synthEchoBike plays three overlapping, the
 * pass and two quieter repeats, whose peaks add up to no more than one pass.
 */
export const synthMotorbike: AmbienceOneShot = {
  play(kit, peak, delayS) {
    const { context } = kit;
    const start = context.currentTime + offset(delayS);
    const middle = start + PASS_S / 2;
    const end = start + PASS_S;

    const osc = context.createOscillator();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(PASS_FROM_HZ, start);
    osc.frequency.linearRampToValueAtTime(PASS_TOP_HZ, middle);
    osc.frequency.linearRampToValueAtTime(PASS_TO_HZ, end);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(PASS_CUTOFF_HZ, start);
    gain.gain.setValueAtTime(SILENT, start);
    gain.gain.linearRampToValueAtTime(level(peak) * PASS_HEADROOM, middle);
    gain.gain.exponentialRampToValueAtTime(SILENT, end);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(kit.bus);
    osc.onended = () => {
      osc.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    osc.start(start);
    osc.stop(end);
    kit.track(end);
  },
};

const NOTE_ATTACK_S = 0.06;
/** A rising call, a high held note and a long falling tail; the same every time, no words. */
const PHRASE: ReadonlyArray<{ atS: number; durS: number; fromHz: number; toHz: number }> = [
  { atS: 0, durS: 0.45, fromHz: 440, toHz: 554 },
  { atS: 0.55, durS: 0.4, fromHz: 660, toHz: 622 },
  { atS: 1.05, durS: 0.85, fromHz: 587, toHz: 370 },
];

/**
 * A street vendor's call: one triangle voice gliding through three notes. Its own envelope, so not
 * counted against MAX_ONE_SHOTS; gaps of 45 s or more bound it to one at a time.
 */
export const synthVendor: AmbienceOneShot = {
  play(kit, peak, delayS) {
    const { context } = kit;
    const p = level(peak);
    const start = context.currentTime + offset(delayS);
    const last = PHRASE[PHRASE.length - 1]!;
    const end = start + last.atS + last.durS;

    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'triangle';
    for (const note of PHRASE) {
      const t = start + note.atS;
      const tEnd = t + note.durS;
      osc.frequency.setValueAtTime(note.fromHz, t);
      osc.frequency.linearRampToValueAtTime(note.toHz, tEnd);
      gain.gain.setValueAtTime(SILENT, t);
      gain.gain.linearRampToValueAtTime(p, t + NOTE_ATTACK_S);
      gain.gain.exponentialRampToValueAtTime(SILENT, tEnd);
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
