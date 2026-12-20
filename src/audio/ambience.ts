/**
 * Weather, time-of-day and map ambience: looping noise beds built lazily on the first frame that
 * needs each one, plus scheduled one-shots (thunder, rooster, birds, barks), all heard through one
 * shared cabin low-pass on the driving bus.
 */
import {
  ambienceLevels, barkCount, nextGapS, oneShotPlan, type AmbienceFrame, type AmbienceLevels,
  type GapRange, type OneShotPlan,
} from './ambience-model';
import {
  AIR_PEAK_GAIN, AMBIENCE_CABIN_CUTOFF_HZ, BARK_PEAK_GAIN, BIRD_PEAK_GAIN, MARKET_PEAK_GAIN,
  RAIN_PEAK_GAIN, ROOM_PEAK_GAIN, ROOSTER_PEAK_GAIN, SHELTER_OUTDOOR_SCALE, THUNDER_PEAK_GAIN,
  WIND_PEAK_GAIN,
} from './mix';
import { BED_SPECS, createBed, type Bed, type BedKind } from './voices/beds';
import { synthBird } from './voices/birds';
import type { VoiceKit } from './voices/core';
import { synthBark } from './voices/dog';
import { synthRooster } from './voices/rooster';
import { synthThunder } from './voices/thunder';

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

/**
 * A scheduled one-shot voice; the seam where a sample player could replace synthesis. The `kit`
 * it receives is bound to the ambience cabin (its `bus` is the cabin input): a voice that calls
 * `kit.burst` must pass `destination: kit.bus`, or the burst plays on the raw driving bus.
 */
export interface AmbienceOneShot {
  play(kit: VoiceKit, peak: number, delayS: number): void;
}

export interface AmbienceOneShots {
  thunder: AmbienceOneShot;
  rooster: AmbienceOneShot;
  bird: AmbienceOneShot;
  bark: AmbienceOneShot;
}

/** The default registry: every one-shot synthesised. A sample player would replace an entry. */
export const synthOneShots: AmbienceOneShots = {
  thunder: synthThunder, rooster: synthRooster, bird: synthBird, bark: synthBark,
};

/** One-shot timers advance at most this much per frame, so a long pause fires no backlog. */
const MAX_STEP_S = 0.1;
/** Barks in an outburst land this far apart: 0.25 s plus up to 0.15 s. */
const BARK_STEP_MIN_S = 0.25;
const BARK_STEP_SPREAD_S = 0.15;

type Scheduled = 'thunder' | 'rooster' | 'birds' | 'barks';

const unit = (r: number) => (Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0);

export function createAmbienceSounds(
  kit: VoiceKit, random: () => number = Math.random, oneShots: AmbienceOneShots = synthOneShots,
): AmbienceSounds {
  const { context } = kit;
  const levels: AmbienceLevels = { rain: 0, wind: 0, air: 0, market: 0, room: 0 };
  const plan: OneShotPlan = { thunder: null, thunderLevel: 0, rooster: null, birds: null, barks: null };
  /** Seconds until each kind's next one-shot; NaN when not scheduled (next frame starts a gap). */
  const timers: Record<Scheduled, number> = { thunder: NaN, rooster: NaN, birds: NaN, barks: NaN };
  const beds: Record<BedKind, Bed | null> = { rain: null, wind: null, air: null, market: null, room: null };
  /** Beds feed the master, the master the cabin low-pass, the cabin the bus; built on first use. */
  let master: GainNode | null = null;
  let cabin: BiquadFilterNode | null = null;
  /** The kit handed to one-shots: same cap and noise, but its bus is the master (the cabin). */
  let oneShotKit: VoiceKit | null = null;
  let disposed = false;

  function clearTimers() {
    timers.thunder = NaN; timers.rooster = NaN; timers.birds = NaN; timers.barks = NaN;
  }

  /** Counts one kind down by `stepS`; true (at most once per frame) when it is due. */
  function due(kind: Scheduled, range: GapRange, stepS: number): boolean {
    if (range === null) {
      timers[kind] = NaN;
      return false;
    }
    if (Number.isNaN(timers[kind])) {
      timers[kind] = nextGapS(range, random);
      return false;
    }
    timers[kind] -= stepS;
    if (timers[kind] > 0) return false;
    timers[kind] = nextGapS(range, random);
    return true;
  }

  function playOne(voice: AmbienceOneShot, peak: number, delayS: number) {
    ensureMaster();
    voice.play(oneShotKit!, Number.isFinite(peak) ? peak : 0, delayS);
  }

  function scheduleOneShots(frame: AmbienceFrame, dtS: number) {
    oneShotPlan(frame, plan);
    const stepS = dtS > 0 ? Math.min(dtS, MAX_STEP_S) : 0;
    // oneShotPlan ignores shelter; outdoor one-shots scale like the outdoor beds.
    const shelter = frame.covered === true ? SHELTER_OUTDOOR_SCALE : 1;
    if (due('thunder', plan.thunder, stepS)) {
      playOne(oneShots.thunder, THUNDER_PEAK_GAIN * plan.thunderLevel * shelter, 0);
    }
    if (due('rooster', plan.rooster, stepS)) playOne(oneShots.rooster, ROOSTER_PEAK_GAIN * shelter, 0);
    if (due('birds', plan.birds, stepS)) playOne(oneShots.bird, BIRD_PEAK_GAIN * shelter, 0);
    if (due('barks', plan.barks, stepS)) {
      const count = barkCount(random);
      let delayS = 0;
      for (let i = 0; i < count; i += 1) {
        if (i > 0) delayS += BARK_STEP_MIN_S + BARK_STEP_SPREAD_S * unit(random());
        playOne(oneShots.bark, BARK_PEAK_GAIN * shelter, delayS);
      }
    }
  }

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
    oneShotKit = { ...kit, bus: master };
    return master;
  }

  return {
    update(frame, dtS) {
      if (disposed) return;
      if (frame === undefined) {
        for (const kind of BED_KINDS) beds[kind]?.setLevel(0, TIME_CONSTANT_S);
        clearTimers();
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
      scheduleOneShots(frame, dtS);
    },
    silence() {
      if (disposed) return;
      for (const kind of BED_KINDS) beds[kind]?.silence();
      clearTimers();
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
