/**
 * The alley's kitchens and televisions and the two-way street's school. Voices are gliding tones:
 * no words and no vowel formants. Every pitch stays far from the sensor's 880 Hz beep.
 */
import type { AmbienceOneShot } from '../ambience';
import { toneNote } from './core';

const SILENT = 0.0001;

const level = (peak: number) => (Number.isFinite(peak) && peak > 0 ? peak : 0);
const offset = (delayS: number) => (Number.isFinite(delayS) && delayS > 0 ? delayS : 0);

const THUD_HZ = 110;
const THUD_SHARE = 0.4;
/** The clinks do not overlap each other, so one clink and the thud add up to the peak. */
const CLINK_SHARE = 0.6;
/** When each clink lands and the metal's ring; a call takes the first two to four. */
const CLINKS: ReadonlyArray<{ atS: number; hz: number }> = [
  { atS: 0.02, hz: 2100 }, { atS: 0.19, hz: 2600 }, { atS: 0.47, hz: 1750 },
  { atS: 0.62, hz: 2350 },
];
const CLINK_COUNTS = [3, 2, 4] as const;

/** Kitchen clatter: a low thud and a few short metallic clinks, each one kit.burst. */
function createKitchen(): AmbienceOneShot {
  let call = 0;
  return {
    play(kit, peak, delayS) {
      const p = level(peak);
      const at = offset(delayS);
      const count = CLINK_COUNTS[call]!;
      call = (call + 1) % CLINK_COUNTS.length;
      kit.burst({
        durationS: 0.16, peak: p * THUD_SHARE, filter: 'lowpass', cutoffHz: 250, bodyHz: THUD_HZ,
        delayS: at, destination: kit.bus,
      });
      for (const { atS, hz } of CLINKS.slice(0, count)) {
        kit.burst({
          durationS: 0.05, peak: p * CLINK_SHARE, filter: 'bandpass', cutoffHz: 3000, bodyHz: hz,
          bodyGlide: 1, delayS: at + atS, destination: kit.bus,
        });
      }
    },
  };
}

export const synthKitchen: AmbienceOneShot = createKitchen();

const TV_LOW_HZ = 300;
const TV_HIGH_HZ = 900;
/** Flat (Butterworth) edges, in dB, so neither filter rings above the envelope. */
const TV_EDGE_Q_DB = -3;
const TV_LENGTHS_S = [4.2, 5.6, 3.4] as const;
/** Syllable-like stretches, taken in turn: how long, where the pitch goes and how loud. */
const TV_SYLLABLES: ReadonlyArray<{ durS: number; hz: number; level: number }> = [
  { durS: 0.22, hz: 420, level: 0.9 }, { durS: 0.13, hz: 350, level: 0.2 },
  { durS: 0.34, hz: 610, level: 1 }, { durS: 0.18, hz: 480, level: 0.5 },
  { durS: 0.27, hz: 330, level: 0.8 }, { durS: 0.11, hz: 560, level: 0.1 },
  { durS: 0.39, hz: 450, level: 0.7 },
];
/** Two murmuring tones, each with half the peak; the second starts elsewhere in the table. */
const TV_TONES = [{ from: 0, ratio: 1 }, { from: 3, ratio: 1.12 }] as const;

/**
 * A television through a wall: two wandering tones in the 300 to 900 Hz band. Their own envelopes,
 * so not counted against MAX_ONE_SHOTS; gaps of 20 s or more bound it to one at a time.
 */
function createTelevision(): AmbienceOneShot {
  let call = 0;
  return {
    play(kit, peak, delayS) {
      const { context } = kit;
      const share = level(peak) / TV_TONES.length;
      const start = context.currentTime + offset(delayS);
      const end = start + TV_LENGTHS_S[call]!;
      call = (call + 1) % TV_LENGTHS_S.length;

      const high = context.createBiquadFilter();
      const low = context.createBiquadFilter();
      high.type = 'highpass';
      high.frequency.setValueAtTime(TV_LOW_HZ, start);
      high.Q.setValueAtTime(TV_EDGE_Q_DB, start);
      low.type = 'lowpass';
      low.frequency.setValueAtTime(TV_HIGH_HZ, start);
      low.Q.setValueAtTime(TV_EDGE_Q_DB, start);
      high.connect(low);
      low.connect(kit.bus);

      TV_TONES.forEach(({ from, ratio }, tone) => {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(TV_SYLLABLES[from]!.hz * ratio, start);
        gain.gain.setValueAtTime(SILENT, start);
        let t = start;
        for (let i = from; ; i += 1) {
          const syllable = TV_SYLLABLES[i % TV_SYLLABLES.length]!;
          t += syllable.durS;
          if (t >= end) break;
          osc.frequency.linearRampToValueAtTime(syllable.hz * ratio, t);
          gain.gain.linearRampToValueAtTime(share * syllable.level, t);
        }
        gain.gain.exponentialRampToValueAtTime(SILENT, end);
        osc.connect(gain);
        gain.connect(high);
        osc.onended = () => {
          osc.disconnect();
          gain.disconnect();
          // The tones end together; the last one takes the shared filters with it.
          if (tone === TV_TONES.length - 1) {
            high.disconnect();
            low.disconnect();
          }
        };
        osc.start(start);
        osc.stop(end);
      });
      kit.track(end);
    },
  };
}

export const synthTelevision: AmbienceOneShot = createTelevision();

/** The struck tone and the inharmonic partials under it; shares add up to 1. */
const BELL_PARTIALS = [
  { hz: 520, share: 0.6 }, { hz: 369, share: 0.25 }, { hz: 217, share: 0.15 },
] as const;
const BELL_STROKES = 3;
const BELL_STEP_S = 1.2;
/** Under BELL_STEP_S, so one stroke has died before the next. */
const BELL_RING_S = 1.15;

/** The school bell: three soft, low strokes. */
export const synthSchoolBell: AmbienceOneShot = {
  play(kit, peak, delayS) {
    for (let stroke = 0; stroke < BELL_STROKES; stroke += 1) {
      for (const { hz, share } of BELL_PARTIALS) {
        toneNote(kit, {
          fromHz: hz, toHz: hz, peak: level(peak) * share,
          delayS: offset(delayS) + stroke * BELL_STEP_S, attackS: 0.005, durationS: BELL_RING_S,
        });
      }
    }
  },
};

/** Calls in the school yard, one after another at uneven spacing; a call takes the first few. */
const SHOUTS: ReadonlyArray<{ atS: number; durS: number; fromHz: number; toHz: number }> = [
  { atS: 0, durS: 0.28, fromHz: 420, toHz: 540 },
  { atS: 0.34, durS: 0.33, fromHz: 560, toHz: 430 },
  { atS: 0.79, durS: 0.22, fromHz: 380, toHz: 470 },
  { atS: 1.03, durS: 0.3, fromHz: 500, toHz: 590 },
  { atS: 1.42, durS: 0.2, fromHz: 590, toHz: 450 },
  { atS: 1.69, durS: 0.36, fromHz: 450, toHz: 360 },
];
const SHOUT_COUNTS = [4, 6, 3, 5] as const;

/**
 * Children far off: three to six gliding murmurs. Their own envelopes, so not counted against
 * MAX_ONE_SHOTS; gaps of 20 s or more bound them to one group at a time.
 */
function createChildren(): AmbienceOneShot {
  let call = 0;
  return {
    play(kit, peak, delayS) {
      const count = SHOUT_COUNTS[call]!;
      call = (call + 1) % SHOUT_COUNTS.length;
      for (const { atS, durS, fromHz, toHz } of SHOUTS.slice(0, count)) {
        toneNote(kit, {
          type: 'triangle', fromHz, toHz, peak: level(peak), delayS: offset(delayS) + atS,
          attackS: 0.07, durationS: durS,
        });
      }
    },
  };
}

export const synthChildren: AmbienceOneShot = createChildren();
