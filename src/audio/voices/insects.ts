/**
 * Cicadas, crickets and frogs: two looping beds and one scheduled croak.
 *
 * The cabin low-pass (AMBIENCE_CABIN_CUTOFF_HZ) takes some 23 dB off a 4 to 5 kHz band, so the
 * two insect layers have gains far above 1: with them a bed at its peak constant is heard at about
 * that peak after the cabin. models.test.ts holds them to it; a cabin filter that opened would
 * make the insects some ten times louder.
 */
import type { AmbienceOneShot } from '../ambience';
import type { BedPulses, BedSpec } from './beds';

/** A band of noise at 4 to 5 kHz that swells and falls once in 6 to 9 s. */
export const CICADAS: BedSpec = {
  layers: [{ filter: 'bandpass', hz: 4500, q: 4.5, gain: 10 }],
  lfos: [{ layer: 0, param: 'gain', rateHz: 1 / 7.5, depth: 3.5, jitter: 0.16 }],
};

/** A narrow 4.2 kHz band, heard only in soft triple pulses with uneven gaps between them. */
export const CRICKETS: BedSpec = {
  layers: [{ filter: 'bandpass', hz: 4200, q: 12, gain: 25 }],
  lfos: [],
  pulses: {
    layer: 0, perCall: 3, pulseS: 0.03, stepS: 0.055, minGapS: 0.35, maxGapS: 1.1, loopS: 20,
    sampleRate: 8000,
  },
};

const unit = (r: number) => (Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0.5);

/**
 * A loop of at least `loopS` seconds of gain for a pulsed layer: calls of `perCall` rounded pulses
 * reaching `gain`, each call followed by its own gap drawn from `random`.
 */
export function pulseEnvelope(
  context: BaseAudioContext, pulses: BedPulses, gain: number, random: () => number,
): AudioBuffer {
  const { perCall, pulseS, stepS, minGapS, maxGapS, loopS, sampleRate } = pulses;
  const callS = (perCall - 1) * stepS + pulseS;
  const starts: number[] = [];
  let endS = 0;
  while (endS < loopS) {
    starts.push(endS);
    endS += callS + minGapS + (maxGapS - minGapS) * unit(random());
  }
  const buffer = context.createBuffer(1, Math.ceil(endS * sampleRate), sampleRate);
  const data = buffer.getChannelData(0);
  const length = Math.round(pulseS * sampleRate);
  for (const startS of starts) {
    for (let p = 0; p < perCall; p += 1) {
      const from = Math.round((startS + p * stepS) * sampleRate);
      for (let i = 0; i < length; i += 1) data[from + i] = gain * Math.sin(Math.PI * i / length) ** 2;
    }
  }
  return buffer;
}

const SILENT = 0.0001;
const CROAK_HZ = 180;
const CROAK_CUTOFF_HZ = 900;
const CROAK_ATTACK_S = 0.012;
const CROAK_PULSE_S = 0.05;
/** A filtered sawtooth overshoots its envelope by about a quarter; this keeps it under the peak. */
const CROAK_HEADROOM = 0.75;
/** When each pulse of a croak starts, in seconds; calls take these in turn. */
const CROAKS: ReadonlyArray<readonly number[]> = [
  [0, 0.07, 0.15, 0.21, 0.3],
  [0, 0.09, 0.15, 0.26, 0.33, 0.45, 0.52],
  [0, 0.06, 0.14, 0.2],
];

const level = (peak: number) => (Number.isFinite(peak) && peak > 0 ? peak : 0);
const offset = (delayS: number) => (Number.isFinite(delayS) && delayS > 0 ? delayS : 0);

/**
 * One frog's croak: a low sawtooth chopped into uneven pulses. Its own envelope, so not counted
 * against MAX_ONE_SHOTS; gaps of 6 s or more bound it to one at a time.
 */
function createFrogs(): AmbienceOneShot {
  let call = 0;
  return {
    play(kit, peak, delayS) {
      const { context } = kit;
      const p = level(peak) * CROAK_HEADROOM;
      const start = context.currentTime + offset(delayS);
      const pulses = CROAKS[call]!;
      call = (call + 1) % CROAKS.length;
      const end = start + pulses[pulses.length - 1]! + CROAK_PULSE_S;

      const osc = context.createOscillator();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(CROAK_HZ, start);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(CROAK_CUTOFF_HZ, start);
      for (const atS of pulses) {
        const t = start + atS;
        gain.gain.setValueAtTime(SILENT, t);
        gain.gain.linearRampToValueAtTime(p, t + CROAK_ATTACK_S);
        gain.gain.exponentialRampToValueAtTime(SILENT, t + CROAK_PULSE_S);
      }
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
}

export const synthFrogs: AmbienceOneShot = createFrogs();
