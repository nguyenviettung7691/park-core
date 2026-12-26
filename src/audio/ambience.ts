/**
 * Weather, time-of-day and map ambience: looping noise beds built lazily on the first frame that
 * needs each one, plus scheduled one-shots (thunder, rooster, birds, barks, street horns,
 * motorbikes and vendor calls, the indoor maps' motorbikes, tyres, doors, lift and drips, and the
 * alley's kitchens and televisions, the school's bell and children, and the park's frogs), all
 * heard through one shared cabin low-pass on the driving bus.
 */
import {
  ambienceLevels, barkCount, indoorScale, nextGapS, oneShotPlan, shelterScale, type AmbienceFrame,
  type AmbienceLevels, type GapRange, type OneShotPlan,
} from './ambience-model';
import {
  AIR_PEAK_GAIN, AMBIENCE_CABIN_CUTOFF_HZ, BARK_PEAK_GAIN, BIRD_PEAK_GAIN, CHILDREN_PEAK_GAIN,
  CHIME_PEAK_GAIN, CICADAS_PEAK_GAIN, CRICKETS_PEAK_GAIN, FROG_PEAK_GAIN, KITCHEN_PEAK_GAIN,
  LEAVES_PEAK_GAIN, SCHOOL_BELL_PEAK_GAIN, TELEVISION_PEAK_GAIN,
  DOOR_PEAK_GAIN, DRIP_PEAK_GAIN, ECHO_BIKE_PEAK_GAIN, FANS_PEAK_GAIN, HORN_PEAK_GAIN,
  MARKET_PEAK_GAIN, MOTORBIKE_PEAK_GAIN, RAIN_PEAK_GAIN, ROOM_PEAK_GAIN, ROOSTER_PEAK_GAIN,
  SQUEAK_PEAK_GAIN, THUNDER_PEAK_GAIN, TRAFFIC_PEAK_GAIN, VENDOR_PEAK_GAIN, WIND_PEAK_GAIN,
} from './mix';
import { synthChime, synthDoor, synthDrip, synthEchoBike, synthSqueak } from './voices/basement';
import { BED_SPECS, createBed, type Bed, type BedKind } from './voices/beds';
import { synthBird } from './voices/birds';
import type { VoiceKit } from './voices/core';
import { synthBark } from './voices/dog';
import { synthFrogs } from './voices/insects';
import {
  synthChildren, synthKitchen, synthSchoolBell, synthTelevision,
} from './voices/neighbourhood';
import { synthRooster } from './voices/rooster';
import { synthHorn, synthMotorbike, synthVendor } from './voices/street';
import { synthThunder } from './voices/thunder';

/** Level changes, including shelter, glide with this time constant. */
const TIME_CONSTANT_S = 0.4;
/** silence() fades the one-shot path this fast. */
const SILENCE_TIME_CONSTANT_S = 0.01;

const BED_KINDS: readonly BedKind[] = [
  'rain', 'wind', 'air', 'market', 'room', 'traffic', 'fans', 'cicadas', 'crickets',
  'leaves',
];

const PEAKS: Readonly<Record<BedKind, number>> = {
  rain: RAIN_PEAK_GAIN, wind: WIND_PEAK_GAIN, air: AIR_PEAK_GAIN,
  market: MARKET_PEAK_GAIN, room: ROOM_PEAK_GAIN, traffic: TRAFFIC_PEAK_GAIN,
  fans: FANS_PEAK_GAIN, cicadas: CICADAS_PEAK_GAIN, crickets: CRICKETS_PEAK_GAIN,
  leaves: LEAVES_PEAK_GAIN,
};

export interface AmbienceSounds {
  update(frame: AmbienceFrame | undefined, dtS: number): void;
  silence(): void;
  dispose(): void;
}

/**
 * A scheduled one-shot voice; the seam where a sample player could replace synthesis. The `kit`
 * it receives is bound to the ambience one-shot path (its `bus` is the one-shot gain into the
 * cabin), and its `burst` defaults `destination` to that path, so a voice cannot bypass the cabin
 * by forgetting it. Nodes a voice builds itself must connect to `kit.bus`.
 */
export interface AmbienceOneShot {
  play(kit: VoiceKit, peak: number, delayS: number): void;
}

export interface AmbienceOneShots {
  thunder: AmbienceOneShot;
  rooster: AmbienceOneShot;
  bird: AmbienceOneShot;
  bark: AmbienceOneShot;
  horn: AmbienceOneShot;
  motorbike: AmbienceOneShot;
  vendor: AmbienceOneShot;
  echoBike: AmbienceOneShot;
  squeak: AmbienceOneShot;
  door: AmbienceOneShot;
  chime: AmbienceOneShot;
  drip: AmbienceOneShot;
  kitchen: AmbienceOneShot;
  television: AmbienceOneShot;
  schoolBell: AmbienceOneShot;
  children: AmbienceOneShot;
  frogs: AmbienceOneShot;
}

/** The default registry: every one-shot synthesised. A sample player would replace an entry. */
export const synthOneShots: AmbienceOneShots = {
  thunder: synthThunder, rooster: synthRooster, bird: synthBird, bark: synthBark,
  horn: synthHorn, motorbike: synthMotorbike, vendor: synthVendor,
  echoBike: synthEchoBike, squeak: synthSqueak, door: synthDoor, chime: synthChime,
  drip: synthDrip, kitchen: synthKitchen, television: synthTelevision,
  schoolBell: synthSchoolBell, children: synthChildren, frogs: synthFrogs,
};

/** One-shot timers advance at most this much per frame, so a long pause fires no backlog. */
const MAX_STEP_S = 0.1;
/** Barks in an outburst land this far apart: 0.25 s plus up to 0.15 s. */
const BARK_STEP_MIN_S = 0.25;
const BARK_STEP_SPREAD_S = 0.15;

type Scheduled = Exclude<keyof OneShotPlan, 'thunderLevel'>;

const unit = (r: number) => (Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0);

export function createAmbienceSounds(
  kit: VoiceKit, random: () => number = Math.random, oneShots: AmbienceOneShots = synthOneShots,
): AmbienceSounds {
  const { context } = kit;
  const levels: AmbienceLevels = {
    rain: 0, wind: 0, air: 0, market: 0, room: 0, traffic: 0, fans: 0,
    cicadas: 0, crickets: 0, leaves: 0,
  };
  const plan: OneShotPlan = {
    thunder: null, thunderLevel: 0, rooster: null, birds: null, barks: null,
    horns: null, motorbikes: null, vendor: null,
    echoBikes: null, squeaks: null, doors: null, chimes: null, drips: null,
    kitchens: null, televisions: null, schoolBells: null, children: null, frogs: null,
  };
  /** Seconds until each kind's next one-shot; NaN when not scheduled (next frame starts a gap). */
  const timers: Record<Scheduled, number> = {
    thunder: NaN, rooster: NaN, birds: NaN, barks: NaN, horns: NaN, motorbikes: NaN, vendor: NaN,
    echoBikes: NaN, squeaks: NaN, doors: NaN, chimes: NaN, drips: NaN,
    kitchens: NaN, televisions: NaN, schoolBells: NaN, children: NaN, frogs: NaN,
  };
  const beds: Record<BedKind, Bed | null> = {
    rain: null, wind: null, air: null, market: null, room: null, traffic: null,
    fans: null, cicadas: null, crickets: null, leaves: null,
  };
  /** Beds feed the master, the master the cabin low-pass, the cabin the bus; built on first use. */
  let master: GainNode | null = null;
  let cabin: BiquadFilterNode | null = null;
  /**
   * One-shots play through their own gain into the cabin so silence() can fade them without
   * touching the beds; the kit handed to them shares the cap and noise but plays into that gain.
   */
  let oneShotGain: GainNode | null = null;
  let oneShotKit: VoiceKit | null = null;
  /** True after silence() faded the one-shot gain; the next one-shot restores it to 1. */
  let oneShotsSilenced = false;
  let disposed = false;

  function clearTimers() {
    timers.thunder = NaN; timers.rooster = NaN; timers.birds = NaN; timers.barks = NaN;
    timers.horns = NaN; timers.motorbikes = NaN; timers.vendor = NaN;
    timers.echoBikes = NaN; timers.squeaks = NaN; timers.doors = NaN; timers.chimes = NaN;
    timers.drips = NaN; timers.kitchens = NaN; timers.televisions = NaN;
    timers.schoolBells = NaN; timers.children = NaN; timers.frogs = NaN;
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
    if (oneShotsSilenced) {
      // A fresh gap (at least 6 s) has passed since silence(), so the 10 ms fade is long done.
      const t = context.currentTime;
      oneShotGain!.gain.cancelScheduledValues(t);
      oneShotGain!.gain.setValueAtTime(1, t);
      oneShotsSilenced = false;
    }
    voice.play(oneShotKit!, Number.isFinite(peak) ? peak : 0, delayS);
  }

  function scheduleOneShots(frame: AmbienceFrame, dtS: number) {
    oneShotPlan(frame, plan);
    const stepS = dtS > 0 ? Math.min(dtS, MAX_STEP_S) : 0;
    // oneShotPlan ignores shelter; outdoor one-shots scale like the outdoor beds.
    const shelter = shelterScale(frame);
    if (due('thunder', plan.thunder, stepS)) {
      playOne(oneShots.thunder, THUNDER_PEAK_GAIN * plan.thunderLevel * shelter, 0);
    }
    if (due('rooster', plan.rooster, stepS)) playOne(oneShots.rooster, ROOSTER_PEAK_GAIN * shelter, 0);
    if (due('birds', plan.birds, stepS)) playOne(oneShots.bird, BIRD_PEAK_GAIN * shelter, 0);
    if (due('horns', plan.horns, stepS)) playOne(oneShots.horn, HORN_PEAK_GAIN * shelter, 0);
    if (due('motorbikes', plan.motorbikes, stepS)) {
      playOne(oneShots.motorbike, MOTORBIKE_PEAK_GAIN * shelter, 0);
    }
    if (due('vendor', plan.vendor, stepS)) playOne(oneShots.vendor, VENDOR_PEAK_GAIN * shelter, 0);
    if (due('barks', plan.barks, stepS)) {
      const count = barkCount(random);
      let delayS = 0;
      for (let i = 0; i < count; i += 1) {
        if (i > 0) delayS += BARK_STEP_MIN_S + BARK_STEP_SPREAD_S * unit(random());
        playOne(oneShots.bark, BARK_PEAK_GAIN * shelter, delayS);
      }
    }
    if (due('kitchens', plan.kitchens, stepS)) {
      playOne(oneShots.kitchen, KITCHEN_PEAK_GAIN * shelter, 0);
    }
    if (due('televisions', plan.televisions, stepS)) {
      playOne(oneShots.television, TELEVISION_PEAK_GAIN * shelter, 0);
    }
    if (due('schoolBells', plan.schoolBells, stepS)) {
      playOne(oneShots.schoolBell, SCHOOL_BELL_PEAK_GAIN * shelter, 0);
    }
    if (due('children', plan.children, stepS)) {
      playOne(oneShots.children, CHILDREN_PEAK_GAIN * shelter, 0);
    }
    if (due('frogs', plan.frogs, stepS)) playOne(oneShots.frogs, FROG_PEAK_GAIN * shelter, 0);
    // The indoor maps' own, heard indoors: shelter does not touch them, nearing the street does.
    const indoor = indoorScale(frame);
    if (due('echoBikes', plan.echoBikes, stepS)) {
      playOne(oneShots.echoBike, ECHO_BIKE_PEAK_GAIN * indoor, 0);
    }
    if (due('squeaks', plan.squeaks, stepS)) playOne(oneShots.squeak, SQUEAK_PEAK_GAIN * indoor, 0);
    if (due('doors', plan.doors, stepS)) playOne(oneShots.door, DOOR_PEAK_GAIN * indoor, 0);
    if (due('chimes', plan.chimes, stepS)) playOne(oneShots.chime, CHIME_PEAK_GAIN * indoor, 0);
    if (due('drips', plan.drips, stepS)) playOne(oneShots.drip, DRIP_PEAK_GAIN * indoor, 0);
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
    const path = context.createGain();
    path.gain.setValueAtTime(1, t);
    path.connect(cabin);
    oneShotGain = path;
    oneShotKit = {
      ...kit,
      bus: path,
      burst: (o) => kit.burst(o.destination ? o : { ...o, destination: path }),
    };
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
      if (oneShotGain) {
        // Long one-shots (thunder, rooster) must not freeze mid-envelope across a suspend.
        const t = context.currentTime;
        oneShotGain.gain.cancelScheduledValues(t);
        oneShotGain.gain.setTargetAtTime(0, t, SILENCE_TIME_CONSTANT_S);
        oneShotsSilenced = true;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const kind of BED_KINDS) beds[kind]?.dispose();
      master?.disconnect();
      oneShotGain?.disconnect();
      cabin?.disconnect();
    },
  };
}
