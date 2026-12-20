/**
 * Weather, time-of-day and map ambience: looping noise beds built lazily on the first frame that
 * needs each one, all heard through one shared cabin low-pass on the driving bus.
 */
import { ambienceLevels, type AmbienceFrame, type AmbienceLevels } from './ambience-model';
import {
  AIR_PEAK_GAIN, AMBIENCE_CABIN_CUTOFF_HZ, MARKET_PEAK_GAIN, RAIN_PEAK_GAIN, ROOM_PEAK_GAIN,
  WIND_PEAK_GAIN,
} from './mix';
import { BED_SPECS, createBed, type Bed, type BedKind } from './voices/beds';
import type { VoiceKit } from './voices/core';

/** Level changes, including shelter, glide with this time constant. */
const TIME_CONSTANT_S = 0.4;

const BED_KINDS: readonly BedKind[] = ['rain', 'wind', 'air', 'market', 'room'];

const PEAKS: Readonly<Record<BedKind, number>> = {
  rain: RAIN_PEAK_GAIN, wind: WIND_PEAK_GAIN, air: AIR_PEAK_GAIN,
  market: MARKET_PEAK_GAIN, room: ROOM_PEAK_GAIN,
};

export interface AmbienceSounds {
  update(frame: AmbienceFrame | undefined, dtS: number): void;
  silence(): void;
  dispose(): void;
}

/** A scheduled one-shot voice; the seam where a sample player could replace synthesis. */
export interface AmbienceOneShot {
  play(kit: VoiceKit, peak: number, delayS: number): void;
}

export interface AmbienceOneShots {
  thunder: AmbienceOneShot;
  rooster: AmbienceOneShot;
  bird: AmbienceOneShot;
  bark: AmbienceOneShot;
}

const SILENT_ONE_SHOT: AmbienceOneShot = { play() {} };
/** Placeholder until the synthesised one-shots exist. */
const NO_ONE_SHOTS: AmbienceOneShots = {
  thunder: SILENT_ONE_SHOT, rooster: SILENT_ONE_SHOT, bird: SILENT_ONE_SHOT, bark: SILENT_ONE_SHOT,
};

export function createAmbienceSounds(
  kit: VoiceKit, random: () => number = Math.random, oneShots: AmbienceOneShots = NO_ONE_SHOTS,
): AmbienceSounds {
  void oneShots; // Scheduled once one-shots are added.
  const { context } = kit;
  const levels: AmbienceLevels = { rain: 0, wind: 0, air: 0, market: 0, room: 0 };
  const beds: Record<BedKind, Bed | null> = { rain: null, wind: null, air: null, market: null, room: null };
  /** Beds feed the master, the master the cabin low-pass, the cabin the bus; built on first use. */
  let master: GainNode | null = null;
  let cabin: BiquadFilterNode | null = null;
  let disposed = false;

  function ensureMaster(): GainNode {
    if (master) return master;
    const t = context.currentTime;
    cabin = context.createBiquadFilter();
    cabin.type = 'lowpass';
    cabin.frequency.setValueAtTime(AMBIENCE_CABIN_CUTOFF_HZ, t);
    cabin.connect(kit.bus);
    master = context.createGain();
    master.gain.setValueAtTime(1, t);
    master.connect(cabin);
    return master;
  }

  return {
    update(frame, _dtS) {
      if (disposed) return;
      if (frame === undefined) {
        for (const kind of BED_KINDS) beds[kind]?.setLevel(0, TIME_CONSTANT_S);
        return;
      }
      ambienceLevels(frame, levels);
      for (const kind of BED_KINDS) {
        const level = levels[kind];
        let bed = beds[kind];
        if (!bed) {
          if (!(level > 0)) continue;
          bed = createBed(kit, BED_SPECS[kind], random);
          bed.output.connect(ensureMaster());
          beds[kind] = bed;
        }
        bed.setLevel(level * PEAKS[kind], TIME_CONSTANT_S);
      }
    },
    silence() {
      if (disposed) return;
      for (const kind of BED_KINDS) beds[kind]?.silence();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const kind of BED_KINDS) beds[kind]?.dispose();
      master?.disconnect();
      cabin?.disconnect();
    },
  };
}
