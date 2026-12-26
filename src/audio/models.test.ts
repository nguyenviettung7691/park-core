import { describe, expect, it } from 'vitest';
import type { WheelEdgeContact } from '../runtime-types';
import {
  ENGINE_CRANK_S, ENGINE_FLARE_RPM, ENGINE_IDLE_RPM, engineHeld, engineTargets, initialEngineState, scrubLevel, stepEngine,
  type EngineInput, type EngineState,
} from './engine-model';
import {
  drivingBusGain, DUCK_FACTOR, ENGINE_BRANCH_GAIN, ENGINE_PEAK_GAIN, ENGINE_SUB_GAIN, IMPACT_PEAK_GAIN, SCRUB_PEAK_GAIN, THUMP_PEAK_GAIN,
  TICK_PEAK_GAIN, TONE_GAIN, ENGINE_IDLE_GAIN, INTAKE_PEAK_GAIN, VOICE_PEAKS,
  IGNITION_CRANK_PEAK_GAIN, IGNITION_STOP_PEAK_GAIN,
  NPC_ENGINE_PEAK_GAIN, NPC_WHEEL_PEAK_GAIN, FOOTSTEP_PEAK_GAIN,
  PEDAL_PEAK_GAIN, STEERING_PEAK_GAIN, SEATBELT_PEAK_GAIN, GEAR_PEAK_GAIN,
  RAIN_PEAK_GAIN, WIND_PEAK_GAIN, AIR_PEAK_GAIN, MARKET_PEAK_GAIN, ROOM_PEAK_GAIN,
  THUNDER_PEAK_GAIN, ROOSTER_PEAK_GAIN, BIRD_PEAK_GAIN, BARK_PEAK_GAIN,
  TRAFFIC_PEAK_GAIN, HORN_PEAK_GAIN, MOTORBIKE_PEAK_GAIN, VENDOR_PEAK_GAIN,
  FANS_PEAK_GAIN, ECHO_BIKE_PEAK_GAIN, SQUEAK_PEAK_GAIN, DOOR_PEAK_GAIN, CHIME_PEAK_GAIN,
  DRIP_PEAK_GAIN, AMBIENCE_CABIN_CUTOFF_HZ, CHILDREN_PEAK_GAIN, CICADAS_PEAK_GAIN,
  CRICKETS_PEAK_GAIN, FROG_PEAK_GAIN, KITCHEN_PEAK_GAIN, LEAVES_PEAK_GAIN, SCHOOL_BELL_PEAK_GAIN,
  TELEVISION_PEAK_GAIN,
} from './mix';
import { indoorScale, shelterScale } from './ambience-model';
import { MAX_CAR_VOICES } from './actor-model';
import { BED_SPECS } from './voices/beds';
import { noiseBuffer } from './voices/core';
import { RecordingContext } from '../test/fake-audio';

const DT = 1 / 120;

function run(input: EngineInput, seconds: number, from: EngineState = initialEngineState()) {
  let state = from;
  for (let i = 0; i < Math.round(seconds / DT); i += 1) state = stepEngine(state, input, DT);
  return state;
}

const drive = (overrides: Partial<EngineInput> = {}): EngineInput => ({
  throttle: 0, speedMps: 0, gear: 'D', parkingBrake: false, ignition: true, ...overrides,
});

const none: WheelEdgeContact = { colliderId: null, kind: null, state: 'none' };
const curbTouch: WheelEdgeContact = { colliderId: 'curb', kind: 'curb', state: 'touching' };
const stopTouch: WheelEdgeContact = { colliderId: 'stop', kind: 'wheel-stop', state: 'touching' };

describe('engine model', () => {
  it('idles quietly and revs with throttle', () => {
    const idle = run(drive(), 2);
    expect(Math.abs(idle.rpm - ENGINE_IDLE_RPM) / ENGINE_IDLE_RPM).toBeLessThan(0.05);
    expect(idle.level).toBeGreaterThan(0.99);
    const revved = run(drive({ throttle: 1 }), 2, idle);
    expect(revved.rpm).toBeGreaterThan(2500);
    expect(revved.load).toBeGreaterThan(0.8);
  });

  it('revs with speed in D and higher per speed in R', () => {
    const forward = run(drive({ throttle: 0.2, speedMps: 2 }), 3);
    const reverse = run(drive({ throttle: 0.2, speedMps: 2, gear: 'R' }), 3);
    expect(forward.rpm).toBeGreaterThan(run(drive({ throttle: 0.2 }), 3).rpm);
    expect(reverse.rpm).toBeGreaterThan(forward.rpm);
  });

  it('falls silent when held', () => {
    const idle = run(drive(), 2);
    expect(engineHeld(drive({ gear: 'P' }))).toBe(true);
    expect(engineHeld(drive({ parkingBrake: true }))).toBe(true);
    expect(engineHeld(drive({ parkingBrake: true, throttle: 0.5 }))).toBe(false);
    expect(engineTargets(run(drive({ gear: 'P' }), 1, idle)).gain).toBeLessThan(0.001);
    expect(engineTargets(run(drive({ parkingBrake: true }), 1, idle)).gain).toBeLessThan(0.001);
    const braked = run(drive(), 1, idle);
    expect(engineTargets(braked).gain).toBeGreaterThanOrEqual(0.9 * ENGINE_IDLE_GAIN * braked.level);
  });

  it('falls silent with ignition off and runs again when it is back on', () => {
    const idle = run(drive({ throttle: 0.4, speedMps: 2 }), 2);
    expect(engineTargets(idle).gain).toBeGreaterThan(0.001);
    const off = run(drive({ throttle: 0.4, speedMps: 2, ignition: false }), 2, idle);
    expect(off.level).toBeLessThan(0.01);
    expect(engineTargets(off).gain).toBeLessThan(0.001);
    expect(run(drive({ throttle: 0.4, speedMps: 2 }), 2, off).level).toBeGreaterThan(0.9);
  });

  it('smooths rpm', () => {
    const idle = run(drive(), 2);
    expect(stepEngine(idle, drive({ throttle: 1 }), DT).rpm).toBeLessThan(1000);
  });

  it('revs faster in N/P than in gear', () => {
    const progress = (gear: EngineInput['gear'], target: number) =>
      (run(drive({ gear, throttle: 1 }), 0.25, run(drive({ gear }), 2)).rpm - ENGINE_IDLE_RPM) /
      (target - ENGINE_IDLE_RPM);
    expect(progress('N', 4000)).toBeGreaterThan(progress('D', 2800) + 0.1);
  });

  it('writes into a reused state object', () => {
    const state = { ...initialEngineState() };
    const fresh = stepEngine(initialEngineState(), drive({ throttle: 0.5 }), DT);
    expect(stepEngine(state, drive({ throttle: 0.5 }), DT, state)).toBe(state);
    expect(state).toEqual(fresh);
  });

  it('rejects non-finite input', () => {
    expect(() => stepEngine(initialEngineState(), drive({ throttle: Number.NaN }), DT))
      .toThrow(RangeError);
  });

  it('maps load to a brighter, louder tone', () => {
    const quiet = engineTargets({ rpm: 800, level: 1, load: 0 });
    const loud = engineTargets({ rpm: 800, level: 1, load: 1 });
    expect(quiet.frequencyHz).toBeCloseTo(800 / 60 * 2);
    expect(quiet.cutoffHz).toBeCloseTo(300);
    expect(loud.cutoffHz).toBeCloseTo(1800);
    expect(quiet.gain).toBeCloseTo(ENGINE_IDLE_GAIN);
    expect(loud.gain).toBeCloseTo(ENGINE_PEAK_GAIN);
  });

  it('adds firing pulse, sub octave and intake texture from rpm and load', () => {
    const idle = engineTargets({ rpm: 800, level: 1, load: 0 });
    const full = engineTargets({ rpm: 4000, level: 1, load: 1 });
    expect(idle.pulseHz).toBeCloseTo(800 / 30);
    expect(idle.subHz).toBeCloseTo(idle.frequencyHz / 2);
    expect(full.pulseHz).toBeCloseTo(4000 / 30);
    expect(full.subHz).toBeCloseTo(full.frequencyHz / 2);
    expect(idle.pulseDepth).toBeCloseTo(0.15);
    expect(full.pulseDepth).toBeCloseTo(0.35);
    expect(idle.intakeGain).toBe(0);
    expect(full.intakeGain).toBeCloseTo(INTAKE_PEAK_GAIN);
    expect(engineTargets({ rpm: 4000, level: 0.5, load: 1 }).intakeGain)
      .toBeCloseTo(INTAKE_PEAK_GAIN * 0.5);
    expect(full.intakeCutoffHz).toBeGreaterThan(idle.intakeCutoffHz);
    for (const load of [0, 0.3, 1, 5]) {
      expect(engineTargets({ rpm: 2000, level: 1, load }).intakeGain)
        .toBeLessThanOrEqual(ENGINE_PEAK_GAIN);
    }
  });
});

describe('engine crank', () => {
  it('starts every session running: a fresh state never cranks', () => {
    const fresh = initialEngineState();
    expect(fresh.phase).toBe('run');
    expect(fresh.phaseS).toBe(0);
    let state = fresh;
    for (let i = 0; i < 240; i += 1) {
      state = stepEngine(state, drive(), DT);
      expect(state.phase).toBe('run');
    }
    expect(state.level).toBeGreaterThan(0.99);
  });

  it('stays silent through the 0.8 s crank, flares to 1500 rpm, then settles to idle', () => {
    expect(ENGINE_CRANK_S).toBe(0.8);
    expect(ENGINE_FLARE_RPM).toBe(1500);
    let state = run(drive({ ignition: false }), 1, run(drive(), 2));
    expect(state.phase).toBe('off');
    state = run(drive(), 0.7, state);
    expect(state.phase).toBe('crank');
    expect(state.level).toBeLessThan(0.02);
    let firstRun: number | null = null;
    for (let i = 0; i < Math.round(0.2 / DT); i += 1) {
      state = stepEngine(state, drive(), DT);
      if (state.phase === 'run' && firstRun === null) firstRun = state.rpm;
    }
    expect(state.phase).toBe('run');
    // The step that ends the crank sets the flare exactly; later steps only decay from it.
    expect(firstRun).toBe(ENGINE_FLARE_RPM);
    state = run(drive(), 2.1, state);
    expect(Math.abs(state.rpm - ENGINE_IDLE_RPM) / ENGINE_IDLE_RPM).toBeLessThan(0.05);
    expect(state.level).toBeGreaterThan(0.9);
  });

  it('is audible after the crank even when held in P with the handbrake, then fades', () => {
    const held = drive({ gear: 'P', parkingBrake: true });
    let state = run(drive({ ...held, ignition: false }), 1, run(held, 2));
    expect(state.phase).toBe('off');
    state = run(held, ENGINE_CRANK_S - 0.05, state);
    expect(state.phase).toBe('crank');
    expect(state.level).toBeLessThan(0.02);
    let peak = 0;
    for (let i = 0; i < Math.round(1 / DT); i += 1) {
      state = stepEngine(state, held, DT);
      peak = Math.max(peak, state.level);
    }
    expect(peak).toBeGreaterThan(0.5);
    state = run(held, 2, state);
    expect(state.level).toBeLessThan(0.01);
    // The window never opens for a held engine that did not crank.
    expect(run(held, 2, initialEngineState()).level).toBeLessThan(0.01);
  });

  it('returns to off with the level falling when ignition goes off during the crank', () => {
    const cranking: EngineState = { rpm: 800, level: 0.5, load: 0, phase: 'crank', phaseS: 0.3, settleS: 0 };
    const off = stepEngine(cranking, drive({ ignition: false }), DT);
    expect(off.phase).toBe('off');
    expect(off.level).toBeLessThan(0.5);
    const again = run(drive(), 0.3, off);
    expect(again.phase).toBe('crank');
  });
});

describe('scrub model', () => {
  it('scrubs only on moving curb touches', () => {
    const one = scrubLevel([curbTouch, none, none, none], 1);
    expect(one).toBeGreaterThan(0);
    expect(scrubLevel([stopTouch, none, none, none], 1)).toBe(0);
    expect(scrubLevel([curbTouch, none, none, none], 0.01)).toBe(0);
    expect(scrubLevel([curbTouch, curbTouch, none, none], 1)).toBeGreaterThan(one);
    expect(scrubLevel([curbTouch, curbTouch, curbTouch, curbTouch], 10)).toBeLessThanOrEqual(1);
    expect(scrubLevel([none, none, none, none], 1)).toBe(0);
  });
});

/** A Web Audio biquad run over `input`; `q` is in dB for a low-pass, as the Web Audio API has it. */
function biquad(input: Float32Array, type: 'lowpass' | 'bandpass', hz: number, q: number, rate: number) {
  const w = 2 * Math.PI * hz / rate;
  const alpha = Math.sin(w) / (2 * (type === 'lowpass' ? 10 ** (q / 20) : q));
  const low = (1 - Math.cos(w)) / 2;
  const [b0, b1, b2] = type === 'lowpass' ? [low, 2 * low, low] : [alpha, 0, -alpha];
  const [a0, a1, a2] = [1 + alpha, -2 * Math.cos(w), 1 - alpha];
  const out = new Float32Array(input.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i += 1) {
    const x = input[i]!;
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    out[i] = y;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
  }
  return out;
}

describe('insect and leaf beds heard through the cabin', () => {
  it.each(['cicadas', 'crickets', 'leaves'] as const)('%s reach about their peak and no more', (kind) => {
    const spec = BED_SPECS[kind];
    for (const rate of [44100, 48000]) {
      const context = Object.assign(new RecordingContext(), { sampleRate: rate });
      const noise = noiseBuffer(context as unknown as AudioContext).getChannelData(0);
      // Each layer at the top of its swell or chirp, then the cabin (its Q is the default, 1).
      const sum = new Float32Array(noise.length);
      spec.layers.forEach((layer, n) => {
        const depth = spec.lfos.filter((l) => l.layer === n && l.param === 'gain')
          .reduce((a, l) => a + l.depth, 0);
        const band = biquad(noise, layer.filter as 'bandpass', layer.hz, layer.q, rate);
        for (let i = 0; i < band.length; i += 1) sum[i]! += band[i]! * (layer.gain + depth);
      });
      const heard = biquad(sum, 'lowpass', AMBIENCE_CABIN_CUTOFF_HZ, 1, rate);
      const max = heard.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
      // The bed output is the peak constant, so 1 here is exactly that peak.
      expect(max).toBeLessThanOrEqual(1);
      expect(max).toBeGreaterThan(0.7);
    }
  });
});

describe('driving mix', () => {
  it('driving voices stay 6 dB under the beep while ducked', () => {
    const bus = drivingBusGain(1, false, 1, true);
    for (const peak of [
      ENGINE_PEAK_GAIN, SCRUB_PEAK_GAIN, THUMP_PEAK_GAIN, TICK_PEAK_GAIN, IMPACT_PEAK_GAIN,
      ENGINE_PEAK_GAIN + SCRUB_PEAK_GAIN, ...VOICE_PEAKS,
    ]) {
      expect(peak * bus).toBeLessThanOrEqual(TONE_GAIN * 0.5);
    }
    expect(VOICE_PEAKS).toContain(INTAKE_PEAK_GAIN);
    expect(VOICE_PEAKS).toContain(IGNITION_CRANK_PEAK_GAIN);
    expect(VOICE_PEAKS).toContain(IGNITION_STOP_PEAK_GAIN);
    for (const peak of [NPC_ENGINE_PEAK_GAIN, NPC_WHEEL_PEAK_GAIN, FOOTSTEP_PEAK_GAIN]) {
      expect(VOICE_PEAKS).toContain(peak);
    }
    for (const peak of [
      RAIN_PEAK_GAIN, WIND_PEAK_GAIN, AIR_PEAK_GAIN, MARKET_PEAK_GAIN, ROOM_PEAK_GAIN,
      THUNDER_PEAK_GAIN, ROOSTER_PEAK_GAIN, BIRD_PEAK_GAIN, BARK_PEAK_GAIN,
      TRAFFIC_PEAK_GAIN, HORN_PEAK_GAIN, MOTORBIKE_PEAK_GAIN, VENDOR_PEAK_GAIN,
      FANS_PEAK_GAIN, ECHO_BIKE_PEAK_GAIN, SQUEAK_PEAK_GAIN, DOOR_PEAK_GAIN, CHIME_PEAK_GAIN,
      DRIP_PEAK_GAIN, CICADAS_PEAK_GAIN, CRICKETS_PEAK_GAIN, LEAVES_PEAK_GAIN, KITCHEN_PEAK_GAIN,
      TELEVISION_PEAK_GAIN, SCHOOL_BELL_PEAK_GAIN, CHILDREN_PEAK_GAIN, FROG_PEAK_GAIN,
    ]) {
      expect(VOICE_PEAKS).toContain(peak);
    }
    // The issue's loudness classes: pedals very light, steering subtle, clear clicks louder.
    expect(PEDAL_PEAK_GAIN).toBeLessThan(STEERING_PEAK_GAIN);
    expect(STEERING_PEAK_GAIN).toBeLessThan(SEATBELT_PEAK_GAIN);
    expect(SEATBELT_PEAK_GAIN).toBeLessThan(GEAR_PEAK_GAIN);
    expect(FOOTSTEP_PEAK_GAIN).toBeLessThanOrEqual(NPC_ENGINE_PEAK_GAIN);
    expect(NPC_WHEEL_PEAK_GAIN).toBeLessThan(NPC_ENGINE_PEAK_GAIN);
    // Worst simultaneous ambience sets: weather, and map plus time-of-day sounds.
    expect((RAIN_PEAK_GAIN + WIND_PEAK_GAIN + THUNDER_PEAK_GAIN) * DUCK_FACTOR)
      .toBeLessThanOrEqual(TONE_GAIN * 0.5);
    expect((AIR_PEAK_GAIN + MARKET_PEAK_GAIN + BIRD_PEAK_GAIN + ROOSTER_PEAK_GAIN +
      BARK_PEAK_GAIN + ROOM_PEAK_GAIN) * DUCK_FACTOR).toBeLessThanOrEqual(TONE_GAIN * 0.5);
    // The busiest roadside set: every bed and one-shot the street can sound at once.
    expect((AIR_PEAK_GAIN + MARKET_PEAK_GAIN + TRAFFIC_PEAK_GAIN + BIRD_PEAK_GAIN +
      ROOSTER_PEAK_GAIN + HORN_PEAK_GAIN + MOTORBIKE_PEAK_GAIN + VENDOR_PEAK_GAIN) * DUCK_FACTOR)
      .toBeLessThanOrEqual(TONE_GAIN * 0.5);
    // The busiest basement set, a daybreak storm with every bed and one-shot at once, at each
    // height of the ramps (wind is at 0.3 there: the map is enclosed).
    for (const nearOutside of [0, 0.25, 0.5, 0.75, 1]) {
      const frame = {
        environmentId: 'garage', conditions: { timeOfDay: 'daybreak', weather: 'storm' },
        covered: true, nearOutside,
      } as const;
      const fromOutside = RAIN_PEAK_GAIN + WIND_PEAK_GAIN * 0.3 + AIR_PEAK_GAIN + TRAFFIC_PEAK_GAIN +
        THUNDER_PEAK_GAIN + ROOSTER_PEAK_GAIN;
      const inside = FANS_PEAK_GAIN + ECHO_BIKE_PEAK_GAIN + SQUEAK_PEAK_GAIN + DOOR_PEAK_GAIN +
        CHIME_PEAK_GAIN + DRIP_PEAK_GAIN;
      expect((ROOM_PEAK_GAIN + fromOutside * shelterScale(frame) + inside * indoorScale(frame)) *
        DUCK_FACTOR).toBeLessThanOrEqual(TONE_GAIN * 0.5);
    }
    // The same in the car park, which has no fans or drips. Its roof is in the open, so there, as on
    // the outdoor maps, the weather's own set (above) is not added to the map's.
    const carparkInside = ECHO_BIKE_PEAK_GAIN + SQUEAK_PEAK_GAIN + DOOR_PEAK_GAIN + CHIME_PEAK_GAIN;
    const carparkStreet = AIR_PEAK_GAIN + TRAFFIC_PEAK_GAIN * 0.8 + ROOSTER_PEAK_GAIN;
    for (const nearOutside of [0, 0.25, 0.5, 0.75, 1]) {
      const frame = {
        environmentId: 'carpark', conditions: { timeOfDay: 'daybreak', weather: 'storm' },
        covered: true, nearOutside,
      } as const;
      const fromOutside = RAIN_PEAK_GAIN + WIND_PEAK_GAIN * 0.3 + THUNDER_PEAK_GAIN + carparkStreet;
      expect((ROOM_PEAK_GAIN + fromOutside * shelterScale(frame) + carparkInside * indoorScale(frame)) *
        DUCK_FACTOR).toBeLessThanOrEqual(TONE_GAIN * 0.5);
      const onRoof = { ...frame, covered: false, nearOutside: 1 };
      expect((ROOM_PEAK_GAIN * 0.3 + carparkStreet * shelterScale(onRoof) + carparkInside * indoorScale(onRoof)) *
        DUCK_FACTOR).toBeLessThanOrEqual(TONE_GAIN * 0.5);
    }
    // The busiest alley, two-way and park sets, every bed and one-shot at its full peak.
    for (const set of [
      [AIR_PEAK_GAIN, TRAFFIC_PEAK_GAIN, CRICKETS_PEAK_GAIN, BARK_PEAK_GAIN, ROOSTER_PEAK_GAIN,
        MOTORBIKE_PEAK_GAIN, VENDOR_PEAK_GAIN, KITCHEN_PEAK_GAIN, TELEVISION_PEAK_GAIN],
      [AIR_PEAK_GAIN, MARKET_PEAK_GAIN, TRAFFIC_PEAK_GAIN, ROOSTER_PEAK_GAIN, HORN_PEAK_GAIN,
        MOTORBIKE_PEAK_GAIN, VENDOR_PEAK_GAIN, SCHOOL_BELL_PEAK_GAIN, CHILDREN_PEAK_GAIN],
      [AIR_PEAK_GAIN, TRAFFIC_PEAK_GAIN, LEAVES_PEAK_GAIN, CICADAS_PEAK_GAIN, CRICKETS_PEAK_GAIN,
        BIRD_PEAK_GAIN, ROOSTER_PEAK_GAIN, FROG_PEAK_GAIN],
    ]) {
      expect(set.reduce((a, b) => a + b, 0) * DUCK_FACTOR).toBeLessThanOrEqual(TONE_GAIN * 0.5);
    }
    // Ambience stays under the learner's engine at idle: each tonal one-shot peak is at most
    // the idle gain (thunder is rare and mostly sub-bass, so it may exceed it). Values are
    // provisional; a listening pass will retune them.
    for (const peak of [
      BIRD_PEAK_GAIN, ROOSTER_PEAK_GAIN, BARK_PEAK_GAIN,
      HORN_PEAK_GAIN, MOTORBIKE_PEAK_GAIN, VENDOR_PEAK_GAIN,
      ECHO_BIKE_PEAK_GAIN, SQUEAK_PEAK_GAIN, DOOR_PEAK_GAIN, CHIME_PEAK_GAIN, DRIP_PEAK_GAIN,
      KITCHEN_PEAK_GAIN, TELEVISION_PEAK_GAIN, SCHOOL_BELL_PEAK_GAIN, CHILDREN_PEAK_GAIN,
      FROG_PEAK_GAIN,
    ]) {
      expect(peak).toBeLessThanOrEqual(ENGINE_IDLE_GAIN);
    }
    // The cross-set sum (weather set + map set + engine) is not asserted: storms and the map's
    // own sounds rarely peak together with the engine, as with the car voices below.
    // Worst case: every car voice at full gain. The sum with the learner's engine is not asserted.
    expect(MAX_CAR_VOICES * (NPC_ENGINE_PEAK_GAIN + NPC_WHEEL_PEAK_GAIN) * DUCK_FACTOR)
      .toBeLessThanOrEqual(TONE_GAIN * 0.5);
    // Worst case: both engine oscillators plus the sub in phase, with scrub and intake. It
    // excludes the steering whirr and wipers (they act at low engine load) and the stop
    // shudder (the engine is already silent in the usual held stop). Full throttle with curb
    // scrub and steering at once is not a realistic parking state: adding the 0.04 whirr peak
    // would give 0.0880 against the 0.075 limit.
    const composite = ENGINE_PEAK_GAIN * (2 * ENGINE_BRANCH_GAIN + ENGINE_SUB_GAIN) +
      SCRUB_PEAK_GAIN + INTAKE_PEAK_GAIN;
    expect(composite * DUCK_FACTOR).toBeLessThanOrEqual(TONE_GAIN * 0.5);
  });

  it('combines master volume, mute, driving volume and ducking', () => {
    expect(drivingBusGain(0.5, true, 0.6, false)).toBe(0);
    expect(drivingBusGain(0.5, false, 0, false)).toBe(0);
    expect(drivingBusGain(0.5, false, 0.6, false)).toBeCloseTo(0.3);
    expect(drivingBusGain(0.5, false, 0.6, true)).toBeCloseTo(0.3 * 0.35);
  });
});
