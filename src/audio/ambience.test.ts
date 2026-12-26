import { describe, expect, it } from 'vitest';
import type { EnvironmentId } from '../contracts';
import { RecordingContext } from '../test/fake-audio';
import type { TimeOfDay, Weather } from '../world/weather/conditions';
import {
  createAmbienceSounds, synthOneShots, type AmbienceOneShot, type AmbienceOneShots,
} from './ambience';
import { barkCount, nextGapS, type AmbienceFrame } from './ambience-model';
import {
  AIR_PEAK_GAIN, AMBIENCE_CABIN_CUTOFF_HZ, BARK_PEAK_GAIN, BIRD_PEAK_GAIN, MARKET_PEAK_GAIN,
  RAIN_PEAK_GAIN, ROOM_PEAK_GAIN, ROOSTER_PEAK_GAIN, SHELTER_OUTDOOR_SCALE, THUNDER_PEAK_GAIN,
  HORN_PEAK_GAIN, MOTORBIKE_PEAK_GAIN, TRAFFIC_PEAK_GAIN, VENDOR_PEAK_GAIN, WIND_PEAK_GAIN,
  CHIME_PEAK_GAIN, DOOR_PEAK_GAIN, DRIP_PEAK_GAIN, ECHO_BIKE_PEAK_GAIN, FANS_PEAK_GAIN,
  SHELTER_GATE_SCALE, SQUEAK_PEAK_GAIN, CHILDREN_PEAK_GAIN, CICADAS_PEAK_GAIN, CRICKETS_PEAK_GAIN,
  FROG_PEAK_GAIN, KITCHEN_PEAK_GAIN, LEAVES_PEAK_GAIN, SCHOOL_BELL_PEAK_GAIN, TELEVISION_PEAK_GAIN,
} from './mix';
import { synthChime, synthDoor, synthDrip, synthEchoBike, synthSqueak } from './voices/basement';
import { synthBird } from './voices/birds';
import { BED_SPECS } from './voices/beds';
import { createVoiceKit, type VoiceKit } from './voices/core';
import { synthBark } from './voices/dog';
import { synthFrogs } from './voices/insects';
import {
  synthChildren, synthKitchen, synthSchoolBell, synthTelevision,
} from './voices/neighbourhood';
import { synthRooster } from './voices/rooster';
import { synthHorn, synthMotorbike, synthVendor } from './voices/street';
import { synthThunder } from './voices/thunder';

type Ctx = RecordingContext;
type Param = { setTargetAtTime: { mock: { calls: unknown[][] } } };

function setup() {
  const ctx = new RecordingContext();
  const bus = ctx.createGain();
  const kit = createVoiceKit(ctx as unknown as AudioContext, bus as unknown as AudioNode);
  const sounds = createAmbienceSounds(kit, () => 0.5);
  return { ctx, bus, sounds };
}

const frame = (
  environmentId: EnvironmentId, weather: Weather = 'clear', timeOfDay: TimeOfDay = 'noon',
  covered = false,
): AmbienceFrame => ({ environmentId, conditions: { timeOfDay, weather }, covered });

const last = (p: Param) => {
  const calls = p.setTargetAtTime.mock.calls;
  return calls.length ? (calls[calls.length - 1]![0] as number) : NaN;
};

/** The shared cabin low-pass: the filter connected straight to the bus. */
function cabin(ctx: Ctx, bus: unknown) {
  return ctx.filters.filter((f) => f.connect.mock.calls.some((c) => c[0] === bus));
}

/** Gains feeding the cabin: the bed master first, then the one-shot gain (built together). */
function cabinInputs(ctx: Ctx, bus: unknown) {
  const [filter] = cabin(ctx, bus);
  if (!filter) return [];
  return ctx.gains.filter((g) => g.connect.mock.calls.some((c) => c[0] === filter));
}

/** Bed output gains, in creation order: gains feeding the bed master. */
function bedOutputs(ctx: Ctx, bus: unknown) {
  const [master] = cabinInputs(ctx, bus);
  if (!master) return [];
  return ctx.gains.filter((g) => g.connect.mock.calls.some((c) => c[0] === master));
}

const bedTargets = (ctx: Ctx, bus: unknown) => bedOutputs(ctx, bus).map((g) => last(g.gain));

/** Rain's patter band: only the rain bed has a layer filter at this frequency. */
const RAIN_PATTER_HZ = BED_SPECS.rain.layers[1]!.hz;

/** The bed output fed (through a layer gain) by a filter set to `hz`, whatever the build order. */
function bedWithBand(ctx: Ctx, bus: unknown, hz: number) {
  const layerGains = ctx.gains.filter((g) => ctx.filters.some((f) =>
    f.frequency.value === hz && f.connect.mock.calls.some((c) => c[0] === g)));
  return bedOutputs(ctx, bus).find((out) =>
    layerGains.some((g) => g.connect.mock.calls.some((c) => c[0] === out)));
}

function allTargets(ctx: Ctx): number[] {
  const out: number[] = [];
  const params = [
    ...ctx.gains.map((g) => g.gain), ...ctx.filters.map((f) => f.frequency),
    ...ctx.oscillators.map((o) => o.frequency),
  ];
  for (const p of params) {
    for (const c of p.setTargetAtTime.mock.calls) out.push(c[0] as number);
    for (const c of p.setValueAtTime.mock.calls) out.push(c[0] as number);
  }
  return out;
}

const counts = (ctx: Ctx) => [ctx.gains.length, ctx.filters.length, ctx.sources.length, ctx.oscillators.length];

function hasTarget(targets: number[], value: number) {
  return targets.some((t) => Math.abs(t - value) < 1e-9);
}

describe('createAmbienceSounds beds', () => {
  it('builds nothing for undefined frames', () => {
    const { ctx, sounds } = setup();
    const before = counts(ctx);
    sounds.update(undefined, 0.016);
    sounds.update(undefined, 0.016);
    expect(counts(ctx)).toEqual(before);
  });

  it('builds air, wind, traffic and leaves but no rain or market for a clear daytime park', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('park', 'clear', 'daytime'), 0.016);
    const targets = bedTargets(ctx, bus);
    expect(targets).toHaveLength(4);
    expect(hasTarget(targets, 0.2 * TRAFFIC_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, 0.2 * LEAVES_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, AIR_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, 0.1 * WIND_PEAK_GAIN)).toBe(true);
  });

  it('builds rain, wind, air, market and traffic for a two-way storm', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('two-way', 'storm', 'noon'), 0.016);
    const targets = bedTargets(ctx, bus);
    expect(targets).toHaveLength(5);
    expect(hasTarget(targets, 0.8 * TRAFFIC_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, RAIN_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, WIND_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, AIR_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, MARKET_PEAK_GAIN)).toBe(true);
  });

  it('builds traffic and market beds on the roadside', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('roadside', 'clear', 'noon'), 0.016);
    const targets = bedTargets(ctx, bus);
    expect(targets).toHaveLength(4);
    expect(hasTarget(targets, TRAFFIC_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, MARKET_PEAK_GAIN)).toBe(true);
  });

  it('scales the rain target with strength', () => {
    const rainTarget = (weather: Weather) => {
      const { ctx, bus, sounds } = setup();
      sounds.update(frame('roadside', weather), 0.016);
      return last(bedWithBand(ctx, bus, RAIN_PATTER_HZ)!.gain);
    };
    const light = rainTarget('light-rain');
    const heavy = rainTarget('heavy-rain');
    const storm = rainTarget('storm');
    expect(light).toBeCloseTo(0.35 * RAIN_PEAK_GAIN, 9);
    expect(heavy).toBeCloseTo(0.7 * RAIN_PEAK_GAIN, 9);
    expect(storm).toBeCloseTo(RAIN_PEAK_GAIN, 9);
    expect(light).toBeLessThan(heavy);
    expect(heavy).toBeLessThan(storm);
  });

  it('glides outdoor targets to the shelter scale when covered', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('two-way', 'storm'), 0.016);
    const open = bedTargets(ctx, bus);
    const outputs = bedOutputs(ctx, bus);
    const jumps = outputs.map((g) => g.gain.setValueAtTime.mock.calls.length);
    sounds.update(frame('two-way', 'storm', 'noon', true), 0.016);
    const covered = bedTargets(ctx, bus);
    expect(covered).toHaveLength(open.length);
    covered.forEach((t, i) => expect(t).toBeCloseTo(open[i]! * SHELTER_OUTDOOR_SCALE, 9));
    outputs.forEach((g, i) => {
      expect(g.gain.setValueAtTime.mock.calls.length).toBe(jumps[i]);
      const calls = g.gain.setTargetAtTime.mock.calls as unknown[][];
      expect(calls[calls.length - 1]![2]).toBeGreaterThan(0);
    });
  });

  it('covered toggling every frame glides, builds nothing and never jumps a bed gain', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('two-way', 'storm'), 0.016);
    const before = counts(ctx);
    const outputs = bedOutputs(ctx, bus);
    const jumps = outputs.map((g) => g.gain.setValueAtTime.mock.calls.length);
    // 300 frames of 16 ms stay inside the first thunder gap, so no one-shot builds nodes.
    for (let i = 0; i < 300; i += 1) {
      sounds.update(frame('two-way', 'storm', 'noon', i % 2 === 0), 0.016);
    }
    expect(counts(ctx)).toEqual(before);
    expect(bedOutputs(ctx, bus)).toEqual(outputs);
    outputs.forEach((g, i) => {
      expect(g.gain.setValueAtTime.mock.calls.length).toBe(jumps[i]);
      for (const c of g.gain.setTargetAtTime.mock.calls as unknown[][]) {
        expect(c[2] as number).toBeGreaterThan(0);
      }
    });
  });

  it('keeps the room tone at full in a covered garage', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('garage', 'storm', 'noon', true), 0.016);
    const targets = bedTargets(ctx, bus);
    expect(hasTarget(targets, ROOM_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, RAIN_PEAK_GAIN * SHELTER_OUTDOOR_SCALE)).toBe(true);
  });

  it('pitches the room hum high enough to hear yet under the cabin cutoff', () => {
    const hz = BED_SPECS.room.layers.map((l) => l.hz);
    expect(Math.max(...hz)).toBeGreaterThanOrEqual(200);
    for (const h of hz) expect(h).toBeLessThan(AMBIENCE_CABIN_CUTOFF_HZ);
  });

  it('keeps the room tone low in an open garage', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('garage', 'clear', 'noon', false), 0.016);
    expect(hasTarget(bedTargets(ctx, bus), ROOM_PEAK_GAIN * 0.3)).toBe(true);
  });

  it('creates no nodes on dtS = 0 frames or repeated identical frames', () => {
    const { ctx, sounds } = setup();
    const f = frame('two-way', 'storm', 'daybreak');
    sounds.update(f, 0.016);
    const before = counts(ctx);
    for (let i = 0; i < 200; i += 1) sounds.update(f, i % 2 === 0 ? 0 : 0.016);
    sounds.update(frame('two-way', 'storm', 'daybreak', true), 0);
    expect(counts(ctx)).toEqual(before);
  });

  it('never writes a non-finite value to any param', () => {
    const { ctx, sounds } = setup();
    sounds.update(frame('park', 'storm'), NaN);
    sounds.update({
      environmentId: 'nowhere' as EnvironmentId,
      conditions: { weather: 'hail' as Weather, timeOfDay: 'noon' }, covered: false,
    }, 0.016);
    sounds.update({
      environmentId: 'park', conditions: { weather: NaN as unknown as Weather, timeOfDay: 'noon' },
      covered: NaN as unknown as boolean,
    }, Infinity);
    for (const v of allTargets(ctx)) expect(Number.isFinite(v)).toBe(true);
  });

  it('treats unknown input as silence', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('park', 'storm'), 0.016);
    sounds.update({
      environmentId: 'nowhere' as EnvironmentId,
      conditions: { weather: 'storm', timeOfDay: 'noon' }, covered: false,
    }, 0.016);
    for (const t of bedTargets(ctx, bus)) expect(t).toBe(0);
  });

  it('fades every bed out when ambience goes absent', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('two-way', 'storm'), 0.016);
    sounds.update(undefined, 0.016);
    for (const t of bedTargets(ctx, bus)) expect(t).toBe(0);
  });

  it('silence() zeroes bed gains and update() restores them', () => {
    const { ctx, bus, sounds } = setup();
    const f = frame('two-way', 'storm');
    sounds.update(f, 0.016);
    const open = bedTargets(ctx, bus);
    sounds.silence();
    for (const g of bedOutputs(ctx, bus)) {
      expect(g.gain.cancelScheduledValues).toHaveBeenCalled();
      expect(last(g.gain)).toBe(0);
    }
    const before = counts(ctx);
    sounds.update(f, 0.016);
    expect(bedTargets(ctx, bus)).toEqual(open);
    expect(counts(ctx)).toEqual(before);
  });

  it('dispose() stops and disconnects every node once and later updates do nothing', () => {
    const { ctx, sounds } = setup();
    sounds.update(frame('two-way', 'storm'), 0.016);
    sounds.update(frame('garage', 'storm'), 0.016);
    const before = counts(ctx);
    sounds.dispose();
    sounds.dispose();
    for (const s of ctx.sources) {
      expect(s.start).toHaveBeenCalledTimes(1);
      expect(s.stop).toHaveBeenCalledTimes(1);
      expect(s.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const o of ctx.oscillators) {
      expect(o.stop).toHaveBeenCalledTimes(1);
      expect(o.disconnect).toHaveBeenCalledTimes(1);
    }
    for (const f of ctx.filters) expect(f.disconnect).toHaveBeenCalledTimes(1);
    // Every gain except the bus is ambience-owned.
    for (const g of ctx.gains.slice(1)) expect(g.disconnect).toHaveBeenCalledTimes(1);
    const targets = allTargets(ctx).length;
    sounds.update(frame('park', 'storm'), 0.016);
    sounds.silence();
    expect(counts(ctx)).toEqual(before);
    expect(allTargets(ctx).length).toBe(targets);
  });

  it('routes every bed through one shared cabin low-pass into the bus', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('two-way', 'storm'), 0.016);
    sounds.update(frame('garage', 'storm'), 0.016);
    const filters = cabin(ctx, bus);
    expect(filters).toHaveLength(1);
    expect(filters[0]!.type).toBe('lowpass');
    expect(filters[0]!.frequency.value).toBe(AMBIENCE_CABIN_CUTOFF_HZ);
    // rain, wind, air, market and traffic, then room for the garage.
    expect(bedOutputs(ctx, bus)).toHaveLength(6);
    for (const g of ctx.gains.slice(1)) {
      for (const c of g.connect.mock.calls) expect(c[0]).not.toBe(bus);
    }
  });
});

describe('basement beds', () => {
  const inBasement = (nearOutside: number): AmbienceFrame =>
    ({ ...frame('garage', 'storm', 'noon', true), nearOutside });

  it('runs the fans with a steady 100 Hz tone, and trades them for the street up the ramp', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(inBasement(0), 0.016);
    const below = bedTargets(ctx, bus);
    // rain, wind, air, room, traffic, fans.
    expect(below).toHaveLength(6);
    expect(below[5]).toBeCloseTo(FANS_PEAK_GAIN, 12);
    expect(below[4]).toBeCloseTo(TRAFFIC_PEAK_GAIN * SHELTER_OUTDOOR_SCALE, 12);
    expect(ctx.oscillators.filter((o) => o.frequency.value === 100)).toHaveLength(1);
    const before = counts(ctx);
    sounds.update(inBasement(1), 0.016);
    const above = bedTargets(ctx, bus);
    expect(above[5]).toBeCloseTo(FANS_PEAK_GAIN * 0.3, 12);
    expect(above[4]).toBeCloseTo(TRAFFIC_PEAK_GAIN * SHELTER_GATE_SCALE, 12);
    expect(above[0]).toBeCloseTo(RAIN_PEAK_GAIN * SHELTER_GATE_SCALE, 12);
    expect(counts(ctx)).toEqual(before);
  });

  it('dispose() stops the fans and their tone', () => {
    const { ctx, sounds } = setup();
    sounds.update(inBasement(0), 0.016);
    sounds.dispose();
    for (const n of [...ctx.sources, ...ctx.oscillators]) {
      expect(n.stop).toHaveBeenCalledTimes(1);
      expect(n.disconnect).toHaveBeenCalledTimes(1);
    }
  });
});

describe('insect and leaf beds', () => {
  /** A varying stand-in for Math.random, the same every run. */
  function seeded(seed = 1) {
    let s = seed;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 0x100000000;
    };
  }

  function build(f: AmbienceFrame) {
    const ctx = new RecordingContext();
    const bus = ctx.createGain();
    const kit = createVoiceKit(ctx as unknown as AudioContext, bus as unknown as AudioNode);
    const sounds = createAmbienceSounds(kit, seeded());
    sounds.update(f, 0.016);
    return { ctx, bus, sounds };
  }

  it.each([
    ['cicadas', frame('park', 'clear', 'noon'), 'cicadas', CICADAS_PEAK_GAIN],
    ['crickets in the park', frame('park', 'clear', 'night'), 'crickets', CRICKETS_PEAK_GAIN],
    ['crickets in the alley', frame('alley', 'clear', 'night'), 'crickets', 0.6 * CRICKETS_PEAK_GAIN],
    ['leaves', frame('park', 'storm', 'noon'), 'leaves', LEAVES_PEAK_GAIN],
  ] as const)('plays %s at its level of the peak, and silence() stops it', (_name, f, kind, target) => {
    const { ctx, bus, sounds } = build(f);
    const out = bedWithBand(ctx, bus, BED_SPECS[kind].layers[0]!.hz)!;
    expect(last(out.gain)).toBeCloseTo(target, 12);
    sounds.silence();
    expect(last(out.gain)).toBe(0);
  });

  it('swells the cicadas once in 6 to 9 s, whatever the random', () => {
    const lfo = BED_SPECS.cicadas.lfos[0]!;
    for (const factor of [1 - lfo.jitter!, 1, 1 + lfo.jitter!]) {
      const periodS = 1 / (lfo.rateHz * factor);
      expect(periodS).toBeGreaterThanOrEqual(6);
      expect(periodS).toBeLessThanOrEqual(9);
    }
  });

  it('chirps the crickets in triples with uneven gaps, from a looped envelope', () => {
    const { ctx, sounds } = build(frame('alley', 'clear', 'night'));
    // The noise buffer swings both ways; the envelope never goes below zero.
    const envelope = ctx.sources.find((source) =>
      (source.buffer as AudioBuffer).getChannelData(0).every((v) => v >= 0))!;
    expect(envelope.loop).toBe(true);
    const data = (envelope.buffer as AudioBuffer).getChannelData(0);
    const rate = BED_SPECS.crickets.pulses!.sampleRate;
    const onsets: number[] = [];
    data.forEach((v, i) => { if (v > 0 && !(data[i - 1]! > 0)) onsets.push(i / rate); });
    expect(onsets.length % 3).toBe(0);
    const calls = onsets.filter((_, i) => i % 3 === 0);
    expect(calls.length).toBeGreaterThan(10);
    onsets.forEach((t, i) => { if (i % 3 !== 0) expect(t - onsets[i - 1]!).toBeLessThan(0.1); });
    const gaps = calls.slice(1).map((t, i) => t - calls[i]!);
    expect(new Set(gaps.map((g) => g.toFixed(2))).size).toBeGreaterThan(gaps.length / 2);
    sounds.dispose();
    expect(envelope.stop).toHaveBeenCalledTimes(1);
    expect(envelope.disconnect).toHaveBeenCalledTimes(1);
  });
});

type Kind = keyof AmbienceOneShots;
interface Play { kind: Kind; peak: number; delayS: number }

/** Stub one-shots that only record their calls: the seam a sample player would use. */
function recorder(random: () => number = () => 0) {
  const ctx = new RecordingContext();
  const bus = ctx.createGain();
  const kit = createVoiceKit(ctx as unknown as AudioContext, bus as unknown as AudioNode);
  const plays: Play[] = [];
  const kits: VoiceKit[] = [];
  const stub = (kind: Kind): AmbienceOneShot => ({
    play(k, peak, delayS) { plays.push({ kind, peak, delayS }); kits.push(k); },
  });
  const oneShots: AmbienceOneShots = {
    thunder: stub('thunder'), rooster: stub('rooster'), bird: stub('bird'), bark: stub('bark'),
    horn: stub('horn'), motorbike: stub('motorbike'), vendor: stub('vendor'),
    echoBike: stub('echoBike'), squeak: stub('squeak'), door: stub('door'), chime: stub('chime'),
    drip: stub('drip'), kitchen: stub('kitchen'), television: stub('television'),
    schoolBell: stub('schoolBell'), children: stub('children'), frogs: stub('frogs'),
  };
  const sounds = createAmbienceSounds(kit, random, oneShots);
  const of = (kind: Kind) => plays.filter((p) => p.kind === kind);
  /** Advance `seconds` of 50 ms frames. */
  const run = (f: AmbienceFrame, seconds: number, dtS = 0.05) => {
    const n = Math.round(seconds / dtS);
    for (let i = 0; i < n; i += 1) sounds.update(f, dtS);
  };
  return { ctx, bus, kit, sounds, plays, kits, of, run };
}

/** With random () => 0 every gap is its range minimum: storm thunder every 10 s. */
const STORM = frame('roadside', 'storm', 'noon');

describe('createAmbienceSounds one-shots', () => {
  it('defaults to the synthesised voices', () => {
    expect(synthOneShots).toEqual({
      thunder: synthThunder, rooster: synthRooster, bird: synthBird, bark: synthBark,
      horn: synthHorn, motorbike: synthMotorbike, vendor: synthVendor,
      echoBike: synthEchoBike, squeak: synthSqueak, door: synthDoor, chime: synthChime,
      drip: synthDrip, kitchen: synthKitchen, television: synthTelevision,
      schoolBell: synthSchoolBell, children: synthChildren, frogs: synthFrogs,
    });
  });

  it.each([
    ['kitchen', frame('alley', 'clear', 'noon'), 25, KITCHEN_PEAK_GAIN],
    ['television', frame('alley', 'clear', 'night'), 20, TELEVISION_PEAK_GAIN],
    ['schoolBell', frame('two-way', 'clear', 'noon'), 120, SCHOOL_BELL_PEAK_GAIN],
    ['children', frame('two-way', 'clear', 'noon'), 20, CHILDREN_PEAK_GAIN],
    ['frogs', frame('park', 'clear', 'night'), 6, FROG_PEAK_GAIN],
  ] as const)('%s plays each gap at its peak, less under cover, and silence() restarts the gap',
    (kind, f, gapS, peak) => {
      const { sounds, of, run } = recorder();
      sounds.update(f, 0.05);
      run(f, gapS - 0.5);
      expect(of(kind)).toHaveLength(0);
      run(f, 1);
      expect(of(kind)).toHaveLength(1);
      expect(of(kind)[0]!.peak).toBeCloseTo(peak, 12);
      run(f, gapS - 1);
      sounds.silence();
      sounds.update(f, 0.05);
      run(f, gapS - 0.5);
      expect(of(kind)).toHaveLength(1);
      run({ ...f, covered: true }, 1);
      expect(of(kind)).toHaveLength(2);
      expect(of(kind)[1]!.peak).toBeCloseTo(peak * SHELTER_OUTDOOR_SCALE, 12);
    });

  it('the first frame schedules a gap and plays nothing; thunder then fires once per gap', () => {
    const { sounds, of, run } = recorder();
    sounds.update(STORM, 0.05);
    expect(of('thunder')).toHaveLength(0);
    run(STORM, 9.5);
    expect(of('thunder')).toHaveLength(0);
    run(STORM, 1);
    expect(of('thunder')).toHaveLength(1);
    run(STORM, 20);
    expect(of('thunder')).toHaveLength(3);
  });

  it('the first gap comes from nextGapS with the injected random', () => {
    const { sounds, of, run } = recorder(() => 1);
    sounds.update(STORM, 0.05);
    const gap = nextGapS([10, 30], () => 1);
    expect(gap).toBe(30);
    run(STORM, gap - 0.5);
    expect(of('thunder')).toHaveLength(0);
    run(STORM, 1);
    expect(of('thunder')).toHaveLength(1);
  });

  it('dtS = 0, negative and NaN frames advance no timer', () => {
    const { sounds, of, run } = recorder();
    sounds.update(STORM, 0.05);
    for (let i = 0; i < 1000; i += 1) sounds.update(STORM, 0);
    sounds.update(STORM, -50);
    sounds.update(STORM, NaN);
    expect(of('thunder')).toHaveLength(0);
    run(STORM, 9.5);
    expect(of('thunder')).toHaveLength(0);
  });

  it('a huge dtS after resume plays at most one and fires no backlog', () => {
    const { sounds, plays, run } = recorder();
    sounds.update(STORM, 0.05);
    sounds.update(STORM, 600);
    expect(plays).toHaveLength(0);
    run(STORM, 9.9);
    sounds.update(STORM, 600);
    sounds.update(STORM, Infinity);
    expect(plays.filter((p) => p.kind === 'thunder').length).toBeLessThanOrEqual(1);
    const before = plays.length;
    sounds.update(STORM, 600);
    expect(plays.length - before).toBeLessThanOrEqual(1);
  });

  it('never plays a kind twice in one frame', () => {
    // Every kind scheduled at once: alley at daybreak (rooster, barks), heavy rain (thunder).
    const { sounds, plays } = recorder(() => 0);
    const f = frame('alley', 'heavy-rain', 'daybreak');
    for (let i = 0; i < 2000; i += 1) {
      const before = plays.length;
      sounds.update(f, i % 7 === 0 ? 600 : 0.05);
      const fresh = plays.slice(before);
      for (const kind of ['thunder', 'rooster', 'bird'] as const) {
        expect(fresh.filter((p) => p.kind === kind).length).toBeLessThanOrEqual(1);
      }
      // One bark outburst per frame: 2 to 4 barks, the first at no delay.
      expect(fresh.filter((p) => p.kind === 'bark' && p.delayS === 0).length).toBeLessThanOrEqual(1);
    }
    expect(plays.some((p) => p.kind === 'thunder')).toBe(true);
    expect(plays.some((p) => p.kind === 'rooster')).toBe(true);
    expect(plays.some((p) => p.kind === 'bark')).toBe(true);
  });

  it('silence() resets timers so the next update starts a fresh gap', () => {
    const { sounds, of, run } = recorder();
    sounds.update(STORM, 0.05);
    run(STORM, 9.5);
    sounds.silence();
    sounds.update(STORM, 0.05);
    run(STORM, 9.5);
    expect(of('thunder')).toHaveLength(0);
    run(STORM, 1);
    expect(of('thunder')).toHaveLength(1);
  });

  it('a kind whose plan goes null, or an absent frame, clears its timer', () => {
    const { sounds, of, run } = recorder();
    sounds.update(STORM, 0.05);
    run(STORM, 9.5);
    sounds.update(frame('roadside', 'clear', 'noon'), 0.05);
    run(STORM, 9.5);
    expect(of('thunder')).toHaveLength(0);
    sounds.update(undefined, 0.05);
    run(STORM, 9.5);
    expect(of('thunder')).toHaveLength(0);
    run(STORM, 1);
    expect(of('thunder')).toHaveLength(1);
  });

  it('passes the peak constants, scaled for shelter, and always finite', () => {
    const peakOf = (f: AmbienceFrame, kind: Kind) => {
      const { of, run } = recorder();
      run(f, 100);
      const p = of(kind);
      expect(p.length).toBeGreaterThan(0);
      for (const x of p) {
        expect(Number.isFinite(x.peak)).toBe(true);
        expect(Number.isFinite(x.delayS)).toBe(true);
      }
      return p[0]!.peak;
    };
    expect(peakOf(STORM, 'thunder')).toBeCloseTo(THUNDER_PEAK_GAIN, 12);
    expect(peakOf(frame('roadside', 'storm', 'noon', true), 'thunder'))
      .toBeCloseTo(THUNDER_PEAK_GAIN * SHELTER_OUTDOOR_SCALE, 12);
    expect(peakOf(frame('roadside', 'heavy-rain'), 'thunder')).toBeCloseTo(THUNDER_PEAK_GAIN * 0.6, 12);
    expect(peakOf(frame('roadside', 'clear', 'daybreak'), 'rooster')).toBeCloseTo(ROOSTER_PEAK_GAIN, 12);
    expect(peakOf(frame('roadside', 'clear', 'daybreak', true), 'rooster'))
      .toBeCloseTo(ROOSTER_PEAK_GAIN * SHELTER_OUTDOOR_SCALE, 12);
    expect(peakOf(frame('park', 'clear', 'daytime'), 'bird')).toBeCloseTo(BIRD_PEAK_GAIN, 12);
    expect(peakOf(frame('park', 'clear', 'daytime', true), 'bird'))
      .toBeCloseTo(BIRD_PEAK_GAIN * SHELTER_OUTDOOR_SCALE, 12);
    expect(peakOf(frame('alley', 'clear', 'night'), 'bark')).toBeCloseTo(BARK_PEAK_GAIN, 12);
    expect(peakOf(frame('alley', 'clear', 'night', true), 'bark'))
      .toBeCloseTo(BARK_PEAK_GAIN * SHELTER_OUTDOOR_SCALE, 12);
  });

  const STREET = frame('roadside', 'clear', 'noon');

  it.each([
    ['horn', 25, HORN_PEAK_GAIN],
    ['motorbike', 12, MOTORBIKE_PEAK_GAIN],
    ['vendor', 45, VENDOR_PEAK_GAIN],
  ] as const)('%s plays each gap at its peak, and silence() restarts the gap', (kind, gapS, peak) => {
    const { sounds, of, run } = recorder();
    sounds.update(STREET, 0.05);
    run(STREET, gapS - 0.5);
    expect(of(kind)).toHaveLength(0);
    run(STREET, 1);
    expect(of(kind)).toHaveLength(1);
    expect(of(kind)[0]!.peak).toBeCloseTo(peak, 12);
    run(STREET, gapS - 1);
    sounds.silence();
    sounds.update(STREET, 0.05);
    run(STREET, gapS - 0.5);
    expect(of(kind)).toHaveLength(1);
    run(STREET, 1);
    expect(of(kind)).toHaveLength(2);

    const covered = recorder();
    covered.run(frame('roadside', 'clear', 'noon', true), gapS + 1);
    expect(covered.of(kind)[0]!.peak).toBeCloseTo(peak * SHELTER_OUTDOOR_SCALE, 12);
  });

  const BASEMENT: AmbienceFrame = { ...frame('garage', 'clear', 'noon', true), nearOutside: 0 };

  it.each([
    ['echoBike', 20, ECHO_BIKE_PEAK_GAIN],
    ['squeak', 30, SQUEAK_PEAK_GAIN],
    ['door', 25, DOOR_PEAK_GAIN],
    ['chime', 40, CHIME_PEAK_GAIN],
    ['drip', 8, DRIP_PEAK_GAIN],
  ] as const)('%s plays each gap at full peak below, 0.3 of it at street level, and silence() restarts it',
    (kind, gapS, peak) => {
      const { sounds, of, run } = recorder();
      sounds.update(BASEMENT, 0.05);
      run(BASEMENT, gapS - 0.5);
      expect(of(kind)).toHaveLength(0);
      run(BASEMENT, 1);
      expect(of(kind)).toHaveLength(1);
      expect(of(kind)[0]!.peak).toBeCloseTo(peak, 12);
      sounds.silence();
      sounds.update(BASEMENT, 0.05);
      run(BASEMENT, gapS - 0.5);
      expect(of(kind)).toHaveLength(1);
      run(BASEMENT, 1);
      expect(of(kind)).toHaveLength(2);

      const above = recorder();
      above.run({ ...BASEMENT, nearOutside: 1 }, gapS + 1);
      expect(above.of(kind)[0]!.peak).toBeCloseTo(peak * 0.3, 12);
    });

  it('lets thunder in up the ramp', () => {
    for (const [nearOutside, scale] of [[0, SHELTER_OUTDOOR_SCALE], [1, SHELTER_GATE_SCALE]] as const) {
      const { of, run } = recorder();
      run({ ...frame('garage', 'storm', 'noon', true), nearOutside }, 11);
      expect(of('thunder')[0]!.peak).toBeCloseTo(THUNDER_PEAK_GAIN * scale, 12);
    }
  });

  // A new kind must not draw from the shared random stream on a map that does not play it. The
  // roadside and carpark rows were recorded before the basement's sounds were added; the alley,
  // two-way and park rows again when those maps gained sounds of their own.
  it.each([
    ['roadside', 'heavy-rain', 20, 'bird@16.8 rooster@42.7 bird@45.1 thunder@61.3 horn@69.3 bird@73.8 ' +
      'motorbike@88.7 rooster@105.3 bird@108.3'],
    ['alley', 'heavy-rain', 25, 'bark@22.2 bark@22.2+0.32 bark@22.2+0.65 kitchen@28.1 thunder@47.3 ' +
      'motorbike@58.1 kitchen@80.4 bark@81.2 bark@81.2+0.30 bark@81.2+0.63 bark@81.2+0.89 rooster@82.8 ' +
      'television@99.1'],
    ['two-way', 'storm', 20, 'thunder@17.3 horn@28.1 rooster@42.7 thunder@46.8 thunder@67.8 horn@77.1 ' +
      'motorbike@89.2 thunder@90.0 rooster@105.3 thunder@108.4'],
    ['park', 'heavy-rain', 23, 'frogs@7.0 bird@16.4 frogs@26.8 frogs@40.3 frogs@52.7 bird@55.8 ' +
      'rooster@58.1 frogs@66.4 frogs@83.4 thunder@83.6 bird@86.0 frogs@95.3 frogs@106.4 frogs@119.2'],
    ['carpark', 'storm', 24, 'thunder@11.0 door@28.1 echoBike@30.9 squeak@32.7 thunder@40.5 ' +
      'thunder@62.7 echoBike@64.5 door@77.1 rooster@82.8 thunder@88.3 chime@89.2 squeak@90.1 ' +
      'echoBike@107.9 thunder@115.4'],
  ] as const)('keeps the random sequence of %s', (environmentId, weather, draws, sequence) => {
    let seed = 7;
    let drawn = 0;
    const { sounds, plays } = recorder(() => {
      drawn += 1;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    });
    // As the preview sends it: every map's frame carries a height.
    const f = { ...frame(environmentId, weather, 'daybreak', environmentId === 'carpark'), nearOutside: 0 };
    const heard: string[] = [];
    for (let i = 0; i < 1200; i += 1) {
      const before = plays.length;
      sounds.update(f, 0.1);
      for (const { kind, delayS } of plays.slice(before)) {
        heard.push(`${kind}@${(i / 10).toFixed(1)}${delayS ? `+${delayS.toFixed(2)}` : ''}`);
      }
    }
    expect(heard.join(' ')).toBe(sequence);
    expect(drawn).toBe(draws);
  });

  it('a bark event plays barkCount barks 0.25 to 0.4 s apart', () => {
    for (const r of [0, 0.5, 0.99]) {
      const { of, run } = recorder(() => r);
      run(frame('alley', 'clear', 'night'), 40);
      const barks = of('bark');
      const firsts = barks.map((b, i) => (b.delayS === 0 ? i : -1)).filter((i) => i >= 0);
      expect(firsts.length).toBeGreaterThan(0);
      const outburst = barks.slice(firsts[0]!, firsts[1] ?? barks.length);
      expect(outburst).toHaveLength(barkCount(() => r));
      for (let i = 1; i < outburst.length; i += 1) {
        const step = outburst[i]!.delayS - outburst[i - 1]!.delayS;
        expect(step).toBeGreaterThanOrEqual(0.25);
        expect(step).toBeLessThanOrEqual(0.4);
      }
    }
  });

  it('hands one-shots a kit that plays into the shared cabin, not straight to the bus', () => {
    const { ctx, bus, kits, run } = recorder();
    run(STORM, 11);
    expect(kits.length).toBeGreaterThan(0);
    const [master, oneShotGain] = cabinInputs(ctx, bus);
    expect(oneShotGain).toBeDefined();
    expect(oneShotGain).not.toBe(master);
    for (const k of kits) expect(k.bus).toBe(oneShotGain);
  });

  it('silence() fades the one-shot path to 0 and the next one-shot restores it', () => {
    const { ctx, bus, sounds, of, run } = recorder();
    sounds.update(STORM, 0.05);
    run(STORM, 11);
    expect(of('thunder')).toHaveLength(1);
    const [, oneShotGain] = cabinInputs(ctx, bus);
    const g = oneShotGain!.gain;
    sounds.silence();
    expect(g.cancelScheduledValues).toHaveBeenCalled();
    const fade = g.setTargetAtTime.mock.calls.at(-1)! as unknown as number[];
    expect(fade[0]).toBe(0);
    expect(fade[2]).toBeCloseTo(0.01);
    expect(g.value).toBe(0);
    sounds.update(STORM, 0.05);
    run(STORM, 11);
    expect(of('thunder')).toHaveLength(2);
    expect(g.value).toBe(1);
    expect(g.setValueAtTime.mock.invocationCallOrder.at(-1)!)
      .toBeGreaterThan(g.setTargetAtTime.mock.invocationCallOrder.at(-1)!);
  });

  it('a burst without a destination lands on the one-shot path, not the raw bus', () => {
    const ctx = new RecordingContext();
    const bus = ctx.createGain();
    const kit = createVoiceKit(ctx as unknown as AudioContext, bus as unknown as AudioNode);
    const careless: AmbienceOneShot = {
      play(k, peak) { k.burst({ durationS: 0.1, peak, filter: 'lowpass', cutoffHz: 500 }); },
    };
    const sounds = createAmbienceSounds(kit, () => 0, {
      thunder: careless, rooster: careless, bird: careless, bark: careless,
      horn: careless, motorbike: careless, vendor: careless,
      echoBike: careless, squeak: careless, door: careless, chime: careless, drip: careless,
      kitchen: careless, television: careless, schoolBell: careless, children: careless,
      frogs: careless,
    });
    sounds.update(STORM, 0.05);
    for (let i = 0; i < 220; i += 1) sounds.update(STORM, 0.05);
    expect(ctx.sources.some((s) => !s.loop)).toBe(true);
    const [, oneShotGain] = cabinInputs(ctx, bus);
    const toBus = ctx.gains.filter((g) => g.connect.mock.calls.some((c) => c[0] === bus));
    expect(toBus).toHaveLength(0);
    expect(ctx.gains.some((g) => g.connect.mock.calls.some((c) => c[0] === oneShotGain))).toBe(true);
  });

  it('dispose() releases the one-shot gain exactly once', () => {
    const { ctx, bus, sounds, run } = recorder();
    run(STORM, 11);
    const [, oneShotGain] = cabinInputs(ctx, bus);
    sounds.dispose();
    sounds.dispose();
    expect(oneShotGain!.disconnect).toHaveBeenCalledTimes(1);
  });

  it('synthesised one-shots on RecordingContext all stop and only the cabin reaches the bus', () => {
    const { ctx, bus, sounds } = setup();
    const frames = [STORM, frame('alley', 'clear', 'daybreak'), frame('park', 'clear', 'daytime')];
    // Build every bed first (dtS = 0 plays nothing); what is created afterwards is one-shots.
    for (const f of frames) sounds.update(f, 0);
    const [sources0, oscillators0] = [ctx.sources.length, ctx.oscillators.length];
    for (const f of frames) {
      for (let i = 0; i < 2400; i += 1) sounds.update(f, 0.05);
    }
    const played = [...ctx.sources.slice(sources0), ...ctx.oscillators.slice(oscillators0)];
    expect(ctx.sources.length).toBeGreaterThan(sources0);
    expect(ctx.oscillators.length).toBeGreaterThan(oscillators0);
    for (const n of played) {
      expect(n.stop).toHaveBeenCalledTimes(1);
      expect(Number.isFinite(n.stop.mock.calls[0]![0] as number)).toBe(true);
    }
    const toBus = [...ctx.gains, ...ctx.filters, ...ctx.sources, ...ctx.oscillators]
      .filter((n) => n.connect.mock.calls.some((c) => c[0] === bus));
    expect(toBus).toEqual(cabin(ctx, bus));
    for (const v of allTargets(ctx)) expect(Number.isFinite(v)).toBe(true);
  });
});
