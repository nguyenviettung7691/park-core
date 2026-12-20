import { describe, expect, it } from 'vitest';
import type { EnvironmentId } from '../contracts';
import { RecordingContext } from '../test/fake-audio';
import type { TimeOfDay, Weather } from '../world/weather/conditions';
import { createAmbienceSounds } from './ambience';
import type { AmbienceFrame } from './ambience-model';
import {
  AIR_PEAK_GAIN, AMBIENCE_CABIN_CUTOFF_HZ, MARKET_PEAK_GAIN, RAIN_PEAK_GAIN, ROOM_PEAK_GAIN,
  SHELTER_OUTDOOR_SCALE, WIND_PEAK_GAIN,
} from './mix';
import { createVoiceKit } from './voices/core';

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

/** Bed output gains, in creation order: gains feeding the node that feeds the cabin. */
function bedOutputs(ctx: Ctx, bus: unknown) {
  const [filter] = cabin(ctx, bus);
  if (!filter) return [];
  const masters = ctx.gains.filter((g) => g.connect.mock.calls.some((c) => c[0] === filter));
  return ctx.gains.filter((g) => g.connect.mock.calls.some((c) => masters.includes(c[0] as never)));
}

const bedTargets = (ctx: Ctx, bus: unknown) => bedOutputs(ctx, bus).map((g) => last(g.gain));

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

  it('builds air and wind but no rain or market for a clear daytime park', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('park', 'clear', 'daytime'), 0.016);
    const targets = bedTargets(ctx, bus);
    expect(targets).toHaveLength(2);
    expect(hasTarget(targets, AIR_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, 0.1 * WIND_PEAK_GAIN)).toBe(true);
  });

  it('builds rain, wind, air and market for a two-way storm', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('two-way', 'storm', 'noon'), 0.016);
    const targets = bedTargets(ctx, bus);
    expect(targets).toHaveLength(4);
    expect(hasTarget(targets, RAIN_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, WIND_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, AIR_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, MARKET_PEAK_GAIN)).toBe(true);
  });

  it('scales the rain target with strength', () => {
    const rainTarget = (weather: Weather) => {
      const { ctx, bus, sounds } = setup();
      sounds.update(frame('roadside', weather), 0.016);
      // Rain is the first bed built.
      return bedTargets(ctx, bus)[0]!;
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

  it('keeps the room tone at full in a covered garage', () => {
    const { ctx, bus, sounds } = setup();
    sounds.update(frame('garage', 'storm', 'noon', true), 0.016);
    const targets = bedTargets(ctx, bus);
    expect(hasTarget(targets, ROOM_PEAK_GAIN)).toBe(true);
    expect(hasTarget(targets, RAIN_PEAK_GAIN * SHELTER_OUTDOOR_SCALE)).toBe(true);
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
    // rain, wind, air, market, then room for the garage.
    expect(bedOutputs(ctx, bus)).toHaveLength(5);
    for (const g of ctx.gains.slice(1)) {
      for (const c of g.connect.mock.calls) expect(c[0]).not.toBe(bus);
    }
  });
});
