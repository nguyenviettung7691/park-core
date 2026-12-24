import { describe, expect, it } from 'vitest';
import { RecordingContext } from '../../test/fake-audio';
import type { AmbienceOneShot } from '../ambience';
import {
  AMBIENCE_CABIN_CUTOFF_HZ, BARK_PEAK_GAIN, BIRD_PEAK_GAIN, HORN_PEAK_GAIN, MAX_ONE_SHOTS,
  MOTORBIKE_PEAK_GAIN, ROOSTER_PEAK_GAIN, THUNDER_PEAK_GAIN, VENDOR_PEAK_GAIN,
  CHIME_PEAK_GAIN, DOOR_PEAK_GAIN, DRIP_PEAK_GAIN, ECHO_BIKE_PEAK_GAIN, SQUEAK_PEAK_GAIN,
  CHILDREN_PEAK_GAIN, FROG_PEAK_GAIN, KITCHEN_PEAK_GAIN, SCHOOL_BELL_PEAK_GAIN,
  TELEVISION_PEAK_GAIN,
} from '../mix';
import { synthChime, synthDoor, synthDrip, synthEchoBike, synthSqueak } from './basement';
import { synthBird } from './birds';
import { createVoiceKit, type VoiceKit } from './core';
import { synthBark } from './dog';
import { synthFrogs } from './insects';
import { synthChildren, synthKitchen, synthSchoolBell, synthTelevision } from './neighbourhood';
import { synthRooster } from './rooster';
import { synthHorn, synthMotorbike, synthVendor } from './street';
import { synthThunder } from './thunder';

/** A kit whose bus is a stand-in cabin, as ambience.ts hands the one-shots. */
function setup() {
  const ctx = new RecordingContext();
  const bus = ctx.createGain();
  const base = createVoiceKit(ctx as unknown as AudioContext, bus as unknown as AudioNode);
  const cabin = ctx.createGain();
  const kit: VoiceKit = { ...base, bus: cabin as unknown as AudioNode };
  return { ctx, bus, cabin, kit };
}

const VOICES: ReadonlyArray<[string, AmbienceOneShot, number]> = [
  ['thunder', synthThunder, THUNDER_PEAK_GAIN],
  ['rooster', synthRooster, ROOSTER_PEAK_GAIN],
  ['bird', synthBird, BIRD_PEAK_GAIN],
  ['bark', synthBark, BARK_PEAK_GAIN],
  ['horn', synthHorn, HORN_PEAK_GAIN],
  ['motorbike', synthMotorbike, MOTORBIKE_PEAK_GAIN],
  ['vendor', synthVendor, VENDOR_PEAK_GAIN],
  ['echo bike', synthEchoBike, ECHO_BIKE_PEAK_GAIN],
  ['squeak', synthSqueak, SQUEAK_PEAK_GAIN],
  ['door', synthDoor, DOOR_PEAK_GAIN],
  ['chime', synthChime, CHIME_PEAK_GAIN],
  ['drip', synthDrip, DRIP_PEAK_GAIN],
  ['kitchen', synthKitchen, KITCHEN_PEAK_GAIN],
  ['television', synthTelevision, TELEVISION_PEAK_GAIN],
  ['school bell', synthSchoolBell, SCHOOL_BELL_PEAK_GAIN],
  ['children', synthChildren, CHILDREN_PEAK_GAIN],
  ['frogs', synthFrogs, FROG_PEAK_GAIN],
];

type Ctx = RecordingContext;

function allValues(ctx: Ctx): number[] {
  const out: number[] = [];
  const params = [
    ...ctx.gains.map((g) => g.gain), ...ctx.filters.map((f) => f.frequency),
    ...ctx.filters.map((f) => f.Q), ...ctx.oscillators.map((o) => o.frequency),
  ];
  for (const p of params) {
    for (const fn of [p.setValueAtTime, p.linearRampToValueAtTime, p.exponentialRampToValueAtTime,
      p.setTargetAtTime]) {
      for (const c of fn.mock.calls) out.push(c[0] as number, c[1] as number);
    }
  }
  return out;
}

const playing = (ctx: Ctx) => [...ctx.sources, ...ctx.oscillators];

describe.each(VOICES)('%s one-shot', (_name, voice, peak) => {
  it('schedules sources that all start, stop after starting and disconnect when ended', () => {
    const { ctx, kit } = setup();
    ctx.currentTime = 2;
    voice.play(kit, peak, 0.3);
    const nodes = playing(ctx);
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) {
      expect(n.start).toHaveBeenCalledTimes(1);
      expect(n.stop).toHaveBeenCalledTimes(1);
      const startS = n.start.mock.calls[0]![0] as number;
      const stopS = n.stop.mock.calls[0]![0] as number;
      expect(startS).toBeGreaterThanOrEqual(2.3 - 1e-9);
      expect(Number.isFinite(stopS)).toBe(true);
      expect(stopS).toBeGreaterThan(startS);
      expect(kit.endS()).toBeGreaterThanOrEqual(stopS - 1e-9);
    }
    const ended = nodes.filter((n) => typeof (n as { onended?: unknown }).onended === 'function');
    expect(ended.length).toBeGreaterThan(0);
    for (const n of ended) (n as unknown as { onended: () => void }).onended();
    for (const n of [...nodes, ...ctx.filters]) expect(n.disconnect).toHaveBeenCalled();
    // Every gain but the bus and the stand-in cabin belongs to the voice.
    for (const g of ctx.gains.slice(2)) expect(g.disconnect).toHaveBeenCalled();
  });

  it('plays into the kit bus (the cabin), never past it', () => {
    const { ctx, bus, cabin, kit } = setup();
    voice.play(kit, peak, 0);
    const all = [...ctx.gains, ...ctx.filters, ...ctx.sources, ...ctx.oscillators];
    expect(all.some((n) => n.connect.mock.calls.some((c) => c[0] === bus))).toBe(false);
    expect(all.some((n) => n.connect.mock.calls.some((c) => c[0] === cabin))).toBe(true);
  });

  it('writes only finite values, even for non-finite peak or delay', () => {
    const { ctx, kit } = setup();
    voice.play(kit, peak, 0);
    voice.play(kit, peak * 0.1, 1);
    voice.play(kit, NaN, NaN);
    voice.play(kit, Infinity, -Infinity);
    for (const v of allValues(ctx)) expect(Number.isFinite(v)).toBe(true);
    for (const n of playing(ctx)) {
      for (const c of [...n.start.mock.calls, ...n.stop.mock.calls]) {
        expect(Number.isFinite(c[0] as number)).toBe(true);
      }
    }
  });

  it('never reaches past the peak', () => {
    const { ctx, kit } = setup();
    voice.play(kit, peak, 0);
    const voiceGains = ctx.gains.slice(2);
    // Burst branch gains are 0.5 or 1 (a mix, not a level); the envelope gains carry the peak.
    const envelopes = voiceGains.filter((g) =>
      g.gain.exponentialRampToValueAtTime.mock.calls.length > 0);
    expect(envelopes.length).toBeGreaterThan(0);
    for (const g of envelopes) {
      for (const fn of [g.gain.setValueAtTime, g.gain.linearRampToValueAtTime]) {
        for (const c of fn.mock.calls) expect(c[0] as number).toBeLessThanOrEqual(peak + 1e-12);
      }
    }
  });
});

describe('ambience one-shot voices under the shared cap', () => {
  it('thunder, bark, horn and kitchen (kit.burst voices) add nothing once MAX_ONE_SHOTS are playing', () => {
    const { ctx, kit } = setup();
    for (let i = 0; i < MAX_ONE_SHOTS; i += 1) {
      kit.burst({ durationS: 1, peak: 0.01, filter: 'lowpass', cutoffHz: 500 });
    }
    const before = ctx.sources.length;
    synthThunder.play(kit, THUNDER_PEAK_GAIN, 0);
    synthBark.play(kit, BARK_PEAK_GAIN, 0);
    synthHorn.play(kit, HORN_PEAK_GAIN, 0);
    synthKitchen.play(kit, KITCHEN_PEAK_GAIN, 0);
    expect(ctx.sources).toHaveLength(before);
  });

  it('oscillator-envelope voices are tracked so tailS covers them', () => {
    for (const voice of [synthRooster, synthBird, synthMotorbike, synthVendor, synthEchoBike, synthChime,
      synthDrip, synthTelevision, synthSchoolBell, synthChildren, synthFrogs]) {
      const { ctx, kit } = setup();
      voice.play(kit, 0.02, 0.5);
      const stops = ctx.oscillators.map((o) => o.stop.mock.calls[0]![0] as number);
      expect(kit.endS()).toBeCloseTo(Math.max(...stops), 9);
    }
  });
});

describe('voice shapes', () => {
  /** Plays storm-level thunder in fresh contexts until one has a crack (they alternate). */
  function crackingThunder() {
    for (let i = 0; i < 2; i += 1) {
      const { ctx, kit } = setup();
      synthThunder.play(kit, THUNDER_PEAK_GAIN, 0);
      if (ctx.filters.some((f) => f.type !== 'lowpass')) return ctx;
    }
    throw new Error('no crack in two storm calls');
  }

  it('thunder: a bright crack then a low-passed rumble of 2 to 5 s', () => {
    const ctx = crackingThunder();
    const lows = ctx.filters.filter((f) => f.type === 'lowpass');
    const brights = ctx.filters.filter((f) => f.type !== 'lowpass');
    expect(brights.length).toBe(1);
    expect(lows.length).toBe(1);
    const rumble = ctx.sources.find((s) => s.connect.mock.calls.some((c) => c[0] === lows[0]))!;
    const crack = ctx.sources.find((s) => s.connect.mock.calls.some((c) => c[0] === brights[0]))!;
    const rumbleS = (rumble.stop.mock.calls[0]![0] as number) - (rumble.start.mock.calls[0]![0] as number);
    expect(rumbleS).toBeGreaterThanOrEqual(2);
    expect(rumbleS).toBeLessThanOrEqual(5);
    expect(rumble.start.mock.calls[0]![0] as number)
      .toBeGreaterThan(crack.start.mock.calls[0]![0] as number);
  });

  it('storm thunder alternates crack and no crack; heavy-rain thunder never cracks', () => {
    const cracks = (level: number) => {
      const { ctx, kit } = setup();
      synthThunder.play(kit, THUNDER_PEAK_GAIN * level, 0);
      return ctx.filters.some((f) => f.type !== 'lowpass');
    };
    const storm = [cracks(1), cracks(1), cracks(1), cracks(1)];
    expect(storm.filter(Boolean)).toHaveLength(2);
    for (let i = 1; i < storm.length; i += 1) expect(storm[i]).not.toBe(storm[i - 1]);
    // Heavy rain plays thunder at 0.6 of the peak: always distant, never a crack.
    for (let i = 0; i < 4; i += 1) expect(cracks(0.6)).toBe(false);
  });

  it('distant (quiet) thunder skips the crack and rumbles for at least 2 s', () => {
    const { ctx, kit } = setup();
    synthThunder.play(kit, THUNDER_PEAK_GAIN * 0.1, 0);
    expect(ctx.sources).toHaveLength(1);
    const s = ctx.sources[0]!;
    expect((s.stop.mock.calls[0]![0] as number) - (s.start.mock.calls[0]![0] as number))
      .toBeGreaterThanOrEqual(2);
  });

  it('rooster: one saw glide through filters with three rising/falling segments', () => {
    const { ctx, kit } = setup();
    synthRooster.play(kit, ROOSTER_PEAK_GAIN, 0);
    expect(ctx.oscillators).toHaveLength(1);
    const osc = ctx.oscillators[0]!;
    expect(osc.type).toBe('sawtooth');
    expect(osc.frequency.linearRampToValueAtTime).toHaveBeenCalledTimes(3);
    expect(ctx.filters.length).toBeGreaterThanOrEqual(1);
    const hz = osc.frequency.linearRampToValueAtTime.mock.calls.map((c) => c[0] as number);
    const from = osc.frequency.setValueAtTime.mock.calls.map((c) => c[0] as number);
    expect(hz[0]!).toBeGreaterThan(from[0]!); // rises
    expect(hz[2]!).toBeLessThan(from[2]!); // falls
  });

  it('bird: chirp fundamentals stay in the cabin passband (at most 1.3x the cutoff)', () => {
    for (let i = 0; i < 6; i += 1) {
      const { ctx, kit } = setup();
      synthBird.play(kit, BIRD_PEAK_GAIN, 0);
      const f = ctx.oscillators[0]!.frequency;
      const hz = [...f.setValueAtTime.mock.calls, ...f.exponentialRampToValueAtTime.mock.calls]
        .map((c) => c[0] as number);
      expect(hz.length).toBeGreaterThan(0);
      for (const h of hz) expect(h).toBeLessThanOrEqual(AMBIENCE_CABIN_CUTOFF_HZ * 1.3);
    }
  });

  it('bird: two to four short triangle chirps, and repeated calls vary', () => {
    const shapes = new Set<string>();
    for (let i = 0; i < 6; i += 1) {
      const { ctx, kit } = setup();
      synthBird.play(kit, BIRD_PEAK_GAIN, 0);
      expect(ctx.oscillators).toHaveLength(1);
      const osc = ctx.oscillators[0]!;
      expect(osc.type).toBe('triangle');
      const chirps = osc.frequency.exponentialRampToValueAtTime.mock.calls.length;
      expect(chirps).toBeGreaterThanOrEqual(2);
      expect(chirps).toBeLessThanOrEqual(4);
      const from = osc.frequency.setValueAtTime.mock.calls[0]![0] as number;
      const to = osc.frequency.exponentialRampToValueAtTime.mock.calls[0]![0] as number;
      shapes.add(`${chirps}:${to > from ? 'up' : 'down'}`);
    }
    expect(shapes.size).toBeGreaterThan(1);
  });

  it('horn: two short steady square tones, one after the other', () => {
    const { ctx, kit } = setup();
    synthHorn.play(kit, HORN_PEAK_GAIN, 0);
    expect(ctx.oscillators).toHaveLength(2);
    const [first, second] = ctx.oscillators;
    for (const osc of ctx.oscillators) {
      expect(osc.type).toBe('square');
      const hz = osc.frequency.setValueAtTime.mock.calls[0]![0] as number;
      expect(osc.frequency.exponentialRampToValueAtTime.mock.calls[0]![0]).toBe(hz);
    }
    expect(second!.start.mock.calls[0]![0] as number)
      .toBeGreaterThan(first!.stop.mock.calls[0]![0] as number);
    expect(second!.stop.mock.calls[0]![0] as number).toBeLessThan(0.6);
  });

  it('motorbike: level and pitch rise then fall over 1.8 s', () => {
    const { ctx, kit } = setup();
    synthMotorbike.play(kit, MOTORBIKE_PEAK_GAIN, 0);
    expect(ctx.oscillators).toHaveLength(1);
    const osc = ctx.oscillators[0]!;
    expect(osc.stop.mock.calls[0]![0]).toBeCloseTo(1.8);
    const from = osc.frequency.setValueAtTime.mock.calls[0]![0] as number;
    const [top, to] = osc.frequency.linearRampToValueAtTime.mock.calls.map((c) => c[0] as number);
    expect(top).toBeGreaterThan(from);
    expect(to).toBeLessThan(top!);
    const envelope = ctx.gains[2]!.gain;
    // Below the peak: the filtered sawtooth overshoots its envelope.
    expect(envelope.linearRampToValueAtTime.mock.calls[0]![0]).toBeCloseTo(MOTORBIKE_PEAK_GAIN * 0.75);
    expect(envelope.exponentialRampToValueAtTime.mock.calls[0]![1]).toBeCloseTo(1.8);
  });

  it('vendor: the same three gliding notes every call', () => {
    const phrase = () => {
      const { ctx, kit } = setup();
      synthVendor.play(kit, VENDOR_PEAK_GAIN, 0);
      expect(ctx.oscillators).toHaveLength(1);
      const f = ctx.oscillators[0]!.frequency;
      return [f.setValueAtTime.mock.calls, f.linearRampToValueAtTime.mock.calls];
    };
    const first = phrase();
    expect(first[1]).toHaveLength(3);
    first[1]!.forEach((c, i) => expect(c[0]).not.toBe(first[0]![i]![0]));
    expect(phrase()).toEqual(first);
  });

  /** Highest level of each envelope a voice builds, in creation order. */
  const envelopePeaks = (ctx: Ctx) => ctx.gains.slice(2)
    .filter((g) => g.gain.exponentialRampToValueAtTime.mock.calls.length > 0)
    .map((g) => Math.max(...[...g.gain.setValueAtTime.mock.calls,
      ...g.gain.linearRampToValueAtTime.mock.calls].map((c) => c[0] as number)));
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const startsS = (nodes: ReadonlyArray<{ start: { mock: { calls: unknown[][] } } }>) =>
    nodes.map((n) => n.start.mock.calls[0]![0] as number);
  /** Every pitch an oscillator is set or glides to. */
  const pitches = (ctx: Ctx) => ctx.oscillators.flatMap(({ frequency: f }) =>
    [f.setValueAtTime, f.linearRampToValueAtTime, f.exponentialRampToValueAtTime]
      .flatMap((fn) => fn.mock.calls.map((c) => c[0] as number)));

  it('echo bike: a pass and two quieter repeats 0.16 and 0.34 s later, together within the peak', () => {
    const { ctx, kit } = setup();
    synthEchoBike.play(kit, ECHO_BIKE_PEAK_GAIN, 1);
    const starts = startsS(ctx.oscillators);
    expect(starts).toHaveLength(3);
    [1, 1.16, 1.34].forEach((t, i) => expect(starts[i]).toBeCloseTo(t, 9));
    const [first, second, third] = envelopePeaks(ctx);
    expect(second).toBeLessThan(first!);
    expect(third).toBeLessThan(second!);
    // Three quarters of the peak: the filtered sawtooth overshoots its envelope.
    expect(sum(envelopePeaks(ctx))).toBeCloseTo(ECHO_BIKE_PEAK_GAIN * 0.75, 9);
  });

  it('squeak: one 0.25 s glide from 640 to 520 Hz with noise', () => {
    const { ctx, kit } = setup();
    synthSqueak.play(kit, SQUEAK_PEAK_GAIN, 0);
    expect(ctx.oscillators).toHaveLength(1);
    expect(ctx.sources).toHaveLength(1);
    const osc = ctx.oscillators[0]!;
    expect(osc.type).toBe('sine');
    expect(osc.stop.mock.calls[0]![0]).toBeCloseTo(0.25, 9);
    expect(osc.frequency.setValueAtTime.mock.calls[0]![0]).toBe(640);
    expect(osc.frequency.exponentialRampToValueAtTime.mock.calls[0]![0]).toBeCloseTo(520, 9);
  });

  it('door: a low thump and a shorter click, together within the peak', () => {
    const { ctx, kit } = setup();
    synthDoor.play(kit, DOOR_PEAK_GAIN, 0);
    expect(ctx.sources).toHaveLength(2);
    const [thumpS, clickS] = ctx.sources.map((s) =>
      (s.stop.mock.calls[0]![0] as number) - (s.start.mock.calls[0]![0] as number));
    expect(clickS).toBeLessThan(thumpS! / 3);
    expect(Math.max(...pitches(ctx))).toBeLessThanOrEqual(120);
    expect(sum(envelopePeaks(ctx))).toBeLessThanOrEqual(DOOR_PEAK_GAIN + 1e-12);
  });

  it('chime: two soft sine notes, 523 then 392 Hz, one after the other', () => {
    const { ctx, kit } = setup();
    synthChime.play(kit, CHIME_PEAK_GAIN, 0);
    expect(ctx.oscillators.map((o) => o.type)).toEqual(['sine', 'sine']);
    expect([...new Set(pitches(ctx))]).toEqual([523, 392]);
    expect(Math.max(...pitches(ctx))).toBeLessThanOrEqual(530);
    expect(startsS(ctx.oscillators)[1]!)
      .toBeGreaterThanOrEqual(ctx.oscillators[0]!.stop.mock.calls[0]![0] as number);
  });

  it('drip: a 60 ms sine falling 700 to 450 Hz and one faint repeat', () => {
    const { ctx, kit } = setup();
    synthDrip.play(kit, DRIP_PEAK_GAIN, 0);
    expect(ctx.oscillators).toHaveLength(2);
    for (const osc of ctx.oscillators) {
      const startS = osc.start.mock.calls[0]![0] as number;
      expect((osc.stop.mock.calls[0]![0] as number) - startS).toBeCloseTo(0.06, 9);
      expect(osc.frequency.setValueAtTime.mock.calls[0]![0]).toBe(700);
      expect(osc.frequency.exponentialRampToValueAtTime.mock.calls[0]![0]).toBe(450);
    }
    const [first, repeat] = envelopePeaks(ctx);
    expect(repeat).toBeLessThan(first! / 2);
    expect(startsS(ctx.oscillators)[1]!).toBeGreaterThan(0.06);
  });

  it('no basement voice has a tone near the 880 Hz sensor beep', () => {
    for (const voice of [synthEchoBike, synthSqueak, synthDoor, synthChime, synthDrip]) {
      const { ctx, kit } = setup();
      voice.play(kit, 0.01, 0);
      for (const hz of pitches(ctx)) expect(hz).toBeLessThan(780);
    }
  });

  /** Start and stop of every oscillator, in creation order. */
  const spans = (ctx: Ctx) => ctx.oscillators.map((o) =>
    [o.start.mock.calls[0]![0] as number, o.stop.mock.calls[0]![0] as number] as const);

  it('kitchen: two to four short clinks, one after another, and a low thud', () => {
    const counts = new Set<number>();
    for (let i = 0; i < 6; i += 1) {
      const { ctx, kit } = setup();
      synthKitchen.play(kit, KITCHEN_PEAK_GAIN, 0);
      const [thud, ...clinks] = spans(ctx);
      expect(ctx.oscillators[0]!.frequency.setValueAtTime.mock.calls[0]![0]).toBeLessThan(150);
      expect(clinks.length).toBeGreaterThanOrEqual(2);
      expect(clinks.length).toBeLessThanOrEqual(4);
      counts.add(clinks.length);
      clinks.forEach(([start, stop], n) => {
        expect(stop - start).toBeLessThan(0.1);
        if (n > 0) expect(start).toBeGreaterThan(clinks[n - 1]![1]);
      });
      expect(thud![1]).toBeGreaterThan(thud![0]);
      const [thudPeak, ...clinkPeaks] = envelopePeaks(ctx);
      expect(thudPeak! + Math.max(...clinkPeaks)).toBeLessThanOrEqual(KITCHEN_PEAK_GAIN + 1e-12);
    }
    expect(counts.size).toBeGreaterThan(1);
  });

  it('television: a murmur of 3 to 6 s held between 300 and 900 Hz', () => {
    for (let i = 0; i < 6; i += 1) {
      const { ctx, kit } = setup();
      synthTelevision.play(kit, TELEVISION_PEAK_GAIN, 0);
      expect(ctx.filters.map((f) => [f.type, f.frequency.value]).sort())
        .toEqual([['highpass', 300], ['lowpass', 900]]);
      for (const [start, stop] of spans(ctx)) {
        expect(stop - start).toBeGreaterThanOrEqual(3);
        expect(stop - start).toBeLessThanOrEqual(6);
      }
      for (const hz of pitches(ctx)) {
        expect(hz).toBeGreaterThanOrEqual(300);
        expect(hz).toBeLessThan(780);
      }
      expect(sum(envelopePeaks(ctx))).toBeLessThanOrEqual(TELEVISION_PEAK_GAIN + 1e-12);
    }
  });

  it('school bell: three strokes 1.2 s apart, 520 Hz with inharmonic partials below', () => {
    const { ctx, kit } = setup();
    synthSchoolBell.play(kit, SCHOOL_BELL_PEAK_GAIN, 0);
    expect(Math.max(...pitches(ctx))).toBe(520);
    expect(Math.max(...pitches(ctx))).toBeLessThanOrEqual(620);
    const starts = [...new Set(startsS(ctx.oscillators))];
    expect(starts).toHaveLength(3);
    starts.forEach((t, i) => expect(t).toBeCloseTo(i * 1.2, 9));
    // Strokes do not run into each other, so one stroke's partials bound the level.
    for (const [start, stop] of spans(ctx)) expect(stop - start).toBeLessThanOrEqual(1.2);
    const partials = new Set(pitches(ctx));
    expect(partials.size).toBeGreaterThan(1);
    for (const hz of partials) {
      if (hz !== 520) expect(Math.abs(520 / hz - Math.round(520 / hz))).toBeGreaterThan(0.1);
    }
    expect(sum(envelopePeaks(ctx).slice(0, partials.size)))
      .toBeLessThanOrEqual(SCHOOL_BELL_PEAK_GAIN + 1e-12);
  });

  it('children: three to six gliding notes at 350 to 600 Hz, unevenly spaced', () => {
    const counts = new Set<number>();
    for (let i = 0; i < 8; i += 1) {
      const { ctx, kit } = setup();
      synthChildren.play(kit, CHILDREN_PEAK_GAIN, 0);
      const notes = spans(ctx);
      expect(notes.length).toBeGreaterThanOrEqual(3);
      expect(notes.length).toBeLessThanOrEqual(6);
      counts.add(notes.length);
      for (const osc of ctx.oscillators) {
        const from = osc.frequency.setValueAtTime.mock.calls[0]![0];
        expect(osc.frequency.exponentialRampToValueAtTime.mock.calls[0]![0]).not.toBe(from);
      }
      for (const hz of pitches(ctx)) {
        expect(hz).toBeGreaterThanOrEqual(350);
        expect(hz).toBeLessThanOrEqual(600);
      }
      notes.slice(1).forEach(([start], n) => expect(start).toBeGreaterThanOrEqual(notes[n]![1]));
      const gaps = notes.slice(1).map(([start], n) => (start - notes[n]![0]).toFixed(3));
      expect(new Set(gaps).size).toBe(gaps.length);
    }
    expect(counts.size).toBeGreaterThan(2);
  });

  it('frogs: a 180 Hz croak in unevenly spaced pulses that differ from call to call', () => {
    const call = () => {
      const { ctx, kit } = setup();
      synthFrogs.play(kit, FROG_PEAK_GAIN, 0);
      expect(ctx.oscillators).toHaveLength(1);
      expect(ctx.oscillators[0]!.frequency.setValueAtTime.mock.calls[0]![0]).toBe(180);
      return ctx.gains[2]!.gain.setValueAtTime.mock.calls.map((c) => (c as unknown as number[])[1]!);
    };
    const first = call();
    expect(first.length).toBeGreaterThanOrEqual(4);
    const steps = first.slice(1).map((t, i) => (t - first[i]!).toFixed(3));
    expect(new Set(steps).size).toBeGreaterThan(1);
    expect(call()).not.toEqual(first);
  });

  it('no neighbourhood or frog voice has a steady tone near the 880 Hz sensor beep', () => {
    for (const voice of [synthTelevision, synthSchoolBell, synthChildren, synthFrogs]) {
      const { ctx, kit } = setup();
      voice.play(kit, 0.01, 0);
      for (const hz of pitches(ctx)) expect(hz).toBeLessThan(780);
    }
    const { ctx, kit } = setup();
    synthKitchen.play(kit, 0.01, 0);
    for (const hz of pitches(ctx)) expect(Math.abs(hz - 880)).toBeGreaterThan(400);
  });

  it('bark: short low-passed noise with a 300 to 500 Hz body', () => {
    const { ctx, kit } = setup();
    synthBark.play(kit, BARK_PEAK_GAIN, 0.25);
    expect(ctx.sources).toHaveLength(1);
    expect(ctx.filters[0]!.type).toBe('lowpass');
    expect(ctx.oscillators).toHaveLength(1);
    const body = ctx.oscillators[0]!.frequency.setValueAtTime.mock.calls[0]![0] as number;
    expect(body).toBeGreaterThanOrEqual(300);
    expect(body).toBeLessThanOrEqual(500);
    const s = ctx.sources[0]!;
    expect(s.start).toHaveBeenCalledWith(0.25);
    expect((s.stop.mock.calls[0]![0] as number) - 0.25).toBeLessThan(0.3);
  });
});
