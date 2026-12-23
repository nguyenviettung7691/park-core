import type { AmbienceOneShot } from '../ambience';
import type { VoiceKit } from './core';
import { synthMotorbike } from './street';

const SILENT = 0.0001;

const level = (peak: number) => (Number.isFinite(peak) && peak > 0 ? peak : 0);
const offset = (delayS: number) => (Number.isFinite(delayS) && delayS > 0 ? delayS : 0);

/** The pass and its repeats off the walls; the shares add up to 1, so they stay under the peak. */
const ECHOES: ReadonlyArray<{ atS: number; share: number }> = [
  { atS: 0, share: 0.6 }, { atS: 0.16, share: 0.25 }, { atS: 0.34, share: 0.15 },
];

/** A motorbike somewhere on the floor: the street's passing motorbike with two quieter repeats. */
export const synthEchoBike: AmbienceOneShot = {
  play(kit, peak, delayS) {
    for (const { atS, share } of ECHOES) {
      synthMotorbike.play(kit, level(peak) * share, offset(delayS) + atS);
    }
  },
};

// The glide stays well below the sensor's 880 Hz beep, and there is one only, so neither its pitch
// nor its rhythm is like the beep's.
const SQUEAK_FROM_HZ = 640;
const SQUEAK_TO_HZ = 520;

/** Tyres turning on the smooth floor, far off: one kit.burst under the shared cap. */
export const synthSqueak: AmbienceOneShot = {
  play(kit, peak, delayS) {
    kit.burst({
      durationS: 0.25, peak: level(peak), filter: 'bandpass', cutoffHz: 500,
      bodyHz: SQUEAK_FROM_HZ, bodyGlide: SQUEAK_TO_HZ / SQUEAK_FROM_HZ, attackS: 0.05,
      delayS: offset(delayS), destination: kit.bus,
    });
  },
};

/** A car door closing: a low thump with the short click of its latch, both under the shared cap. */
export const synthDoor: AmbienceOneShot = {
  play(kit, peak, delayS) {
    const p = level(peak);
    const at = offset(delayS);
    kit.burst({
      durationS: 0.2, peak: p * 0.75, filter: 'lowpass', cutoffHz: 250, bodyHz: 95,
      delayS: at, destination: kit.bus,
    });
    kit.burst({
      durationS: 0.03, peak: p * 0.25, filter: 'bandpass', cutoffHz: 1800,
      delayS: at + 0.02, destination: kit.bus,
    });
  },
};

interface Note {
  readonly fromHz: number;
  readonly toHz: number;
  readonly peak: number;
  readonly delayS: number;
  readonly attackS: number;
  readonly durationS: number;
}

/** One sine note with its own envelope, so not counted against MAX_ONE_SHOTS. */
function sineNote(kit: VoiceKit, { fromHz, toHz, peak, delayS, attackS, durationS }: Note) {
  const { context } = kit;
  const start = context.currentTime + delayS;
  const end = start + durationS;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(fromHz, start);
  osc.frequency.exponentialRampToValueAtTime(toHz, end);
  gain.gain.setValueAtTime(SILENT, start);
  gain.gain.linearRampToValueAtTime(peak, start + attackS);
  gain.gain.exponentialRampToValueAtTime(SILENT, end);
  osc.connect(gain);
  gain.connect(kit.bus);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
  osc.start(start);
  osc.stop(end);
  kit.track(end);
}

const CHIME_HZ = [523, 392] as const;
const CHIME_NOTE_S = 0.7;

/** The lift arriving: two soft falling notes, one after the other, far below the sensor's beep. */
export const synthChime: AmbienceOneShot = {
  play(kit, peak, delayS) {
    CHIME_HZ.forEach((hz, i) => sineNote(kit, {
      fromHz: hz, toHz: hz, peak: level(peak), delayS: offset(delayS) + i * CHIME_NOTE_S,
      attackS: 0.03, durationS: CHIME_NOTE_S,
    }));
  },
};

const DRIP_ECHO_S = 0.17;
const DRIP_ECHO_SHARE = 0.3;

/** A drop of water and its faint repeat off the walls. */
export const synthDrip: AmbienceOneShot = {
  play(kit, peak, delayS) {
    for (let i = 0; i < 2; i += 1) {
      sineNote(kit, {
        fromHz: 700, toHz: 450, peak: level(peak) * (i === 0 ? 1 : DRIP_ECHO_SHARE),
        delayS: offset(delayS) + i * DRIP_ECHO_S, attackS: 0.004, durationS: 0.06,
      });
    }
  },
};
