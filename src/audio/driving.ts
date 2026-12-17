import type { PhysicsSnapshot } from '../runtime-types';
import type { DrivingEvent } from './driving-events';
import {
  ENGINE_IDLE_RPM, engineTargets, initialEngineState, scrubLevel, stepEngine, type EngineInput,
  type EngineTargets,
} from './engine-model';
import type { Gear } from '../contracts';
import {
  DUCK_ATTACK_S, DUCK_FACTOR, DUCK_RELEASE_S, IMPACT_PEAK_GAIN, SCRUB_PEAK_GAIN,
  THUMP_PEAK_GAIN, TICK_PEAK_GAIN,
} from './mix';

/** The one-shots that make a sound; thump detail and operation events are for rumble. */
type VoicedEvent =
  | { readonly kind: 'tick'; readonly on: boolean }
  | { readonly kind: 'thump' | 'impact'; readonly strength: number };

export interface DrivingFrame {
  /** Latest fixed-step snapshot: drives the continuous voices. */
  readonly snapshot: PhysicsSnapshot;
  /** One-shots collected since the previous frame, each played once. */
  readonly events: readonly DrivingEvent[];
}

export interface DrivingSounds {
  /** Bus gain before ducking: master volume x driving volume (0 when muted). */
  setLevel(gain: number): void;
  setDucked(ducked: boolean): void;
  update(frame: DrivingFrame): void;
  /** Silences engine and scrub at once; one-shots already playing ring out. */
  silenceContinuous(): void;
  /** Seconds until the last scheduled one-shot has finished. */
  tailS(): number;
  dispose(): void;
}

export type DrivingSoundsFactory = (context: AudioContext, destination: AudioNode) => DrivingSounds;

const PARAM_TIME_CONSTANT_S = 0.05;
const SILENCE_TIME_CONSTANT_S = 0.01;
const MAX_STEP_S = 0.1;
const SILENT = 0.0001;
/** Noise and sine body each reach full scale, so each branch gets half of the burst peak. */
const BURST_BRANCH_GAIN = 0.5;

/** Long enough that a looped scrub does not audibly repeat. */
const NOISE_SECONDS = 2.5;
/** Two full-scale oscillators drift into phase, so each gets half of the engine peak. */
const ENGINE_BRANCH_GAIN = 0.5;

/** Deterministic white noise (a small LCG) so the buffer is identical every run. */
function noiseBuffer(context: AudioContext): AudioBuffer {
  const length = Math.max(1, Math.round(context.sampleRate * NOISE_SECONDS));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x2545f491;
  for (let i = 0; i < length; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed / 0x80000000 - 1;
  }
  return buffer;
}

export function createDrivingSounds(context: AudioContext, destination: AudioNode): DrivingSounds {
  const now = () => context.currentTime;
  const bus = context.createGain();
  const engineGain = context.createGain();
  const scrubGain = context.createGain();
  bus.gain.setValueAtTime(0, now());
  engineGain.gain.setValueAtTime(0, now());
  scrubGain.gain.setValueAtTime(0, now());
  bus.connect(destination);

  const engineLow = context.createOscillator();
  const engineHigh = context.createOscillator();
  const engineFilter = context.createBiquadFilter();
  const engineLowBranch = context.createGain();
  const engineHighBranch = context.createGain();
  engineLow.type = 'sawtooth';
  engineHigh.type = 'triangle';
  // Start at idle pitch so the first update does not glide down from the 440 Hz default.
  const idleHz = ENGINE_IDLE_RPM / 30;
  engineLow.frequency.setValueAtTime(idleHz, now());
  engineHigh.frequency.setValueAtTime(idleHz * 1.005, now());
  engineLowBranch.gain.setValueAtTime(ENGINE_BRANCH_GAIN, now());
  engineHighBranch.gain.setValueAtTime(ENGINE_BRANCH_GAIN, now());
  engineFilter.type = 'lowpass';
  engineFilter.frequency.setValueAtTime(300, now());
  engineLow.connect(engineLowBranch);
  engineHigh.connect(engineHighBranch);
  engineLowBranch.connect(engineFilter);
  engineHighBranch.connect(engineFilter);
  engineFilter.connect(engineGain);
  engineGain.connect(bus);

  const noise = noiseBuffer(context);
  const scrubSource = context.createBufferSource();
  const scrubFilter = context.createBiquadFilter();
  scrubSource.buffer = noise;
  scrubSource.loop = true;
  scrubFilter.type = 'bandpass';
  scrubFilter.frequency.setValueAtTime(1200, now());
  scrubFilter.Q.setValueAtTime(0.8, now());
  scrubSource.connect(scrubFilter);
  scrubFilter.connect(scrubGain);
  scrubGain.connect(bus);

  engineLow.start();
  engineHigh.start();
  scrubSource.start();

  let level = 0;
  let ducked = false;
  const engine = initialEngineState();
  // Reused every frame so the driving update allocates nothing.
  const engineInput: { -readonly [K in keyof EngineInput]: EngineInput[K] } = {
    throttle: 0, speedMps: 0, gear: 'P' as Gear, parkingBrake: false, ignition: true,
  };
  const targets: EngineTargets = { frequencyHz: 0, cutoffHz: 0, gain: 0 };
  let lastTimeS: number | null = null;
  let oneShotEndS = -Infinity;
  let disposed = false;

  const busTarget = () => level * (ducked ? DUCK_FACTOR : 1);
  function applyBus(timeConstantS: number) {
    bus.gain.cancelScheduledValues(now());
    bus.gain.setTargetAtTime(busTarget(), now(), timeConstantS);
  }

  /** A filtered noise burst, optionally with a decaying sine body. */
  function burst(options: {
    durationS: number; peak: number; filter: BiquadFilterType; cutoffHz: number; bodyHz?: number;
  }) {
    const start = now();
    const end = start + options.durationS;
    const gain = context.createGain();
    gain.gain.setValueAtTime(options.peak, start);
    gain.gain.exponentialRampToValueAtTime(SILENT, end);
    gain.connect(bus);
    const hasBody = options.bodyHz !== undefined;
    const noiseBranch = context.createGain();
    noiseBranch.gain.setValueAtTime(hasBody ? BURST_BRANCH_GAIN : 1, start);
    noiseBranch.connect(gain);
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    source.buffer = noise;
    filter.type = options.filter;
    filter.frequency.setValueAtTime(options.cutoffHz, start);
    source.connect(filter);
    filter.connect(noiseBranch);
    const body = hasBody ? context.createOscillator() : null;
    const bodyBranch = hasBody ? context.createGain() : null;
    if (body && bodyBranch) {
      bodyBranch.gain.setValueAtTime(BURST_BRANCH_GAIN, start);
      bodyBranch.connect(gain);
      body.type = 'sine';
      body.frequency.setValueAtTime(options.bodyHz!, start);
      body.frequency.exponentialRampToValueAtTime(options.bodyHz! * 0.6, end);
      body.connect(bodyBranch);
      body.start(start);
      body.stop(end);
    }
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      noiseBranch.disconnect();
      body?.disconnect();
      bodyBranch?.disconnect();
      gain.disconnect();
    };
    source.start(start);
    source.stop(end);
    oneShotEndS = Math.max(oneShotEndS, end);
  }

  function play(event: VoicedEvent) {
    if (event.kind === 'tick') {
      burst({
        durationS: 0.015, peak: TICK_PEAK_GAIN * (event.on ? 1 : 0.6),
        filter: 'highpass', cutoffHz: event.on ? 2500 : 1500,
      });
    } else if (event.kind === 'thump') {
      burst({
        durationS: 0.12, peak: THUMP_PEAK_GAIN * event.strength,
        filter: 'lowpass', cutoffHz: 200, bodyHz: 70,
      });
    } else {
      burst({
        durationS: 0.3 + 0.2 * event.strength, peak: IMPACT_PEAK_GAIN * event.strength,
        filter: 'lowpass', cutoffHz: 400 + 3600 * event.strength, bodyHz: 55,
      });
    }
  }

  return {
    setLevel(gain) {
      if (!Number.isFinite(gain) || gain < 0) throw new RangeError('Driving level must be >= 0');
      level = gain;
      applyBus(0.02);
    },
    setDucked(value) {
      if (value === ducked) return;
      ducked = value;
      if (value) {
        // Duck in almost at once (a short ramp avoids a click), then recover slowly.
        const t = now();
        bus.gain.cancelScheduledValues(t);
        bus.gain.setValueAtTime(bus.gain.value, t);
        bus.gain.linearRampToValueAtTime(busTarget(), t + DUCK_ATTACK_S);
      } else {
        // setTargetAtTime reaches ~95% after three time constants.
        applyBus(DUCK_RELEASE_S / 3);
      }
    },
    update({ snapshot, events }) {
      if (disposed) return;
      const telemetry = snapshot.telemetry;
      const timeS = telemetry.simulationTimeS;
      const speedMps = Math.abs(telemetry.signedSpeedMps);
      const throttle = telemetry.throttle ?? 0;
      // Bad telemetry must never end the drive through audio: keep the last continuous targets.
      if (Number.isFinite(timeS) && Number.isFinite(speedMps) && Number.isFinite(throttle)) {
        const dtS = lastTimeS === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, timeS - lastTimeS));
        lastTimeS = timeS;
        engineInput.throttle = throttle;
        engineInput.speedMps = speedMps;
        engineInput.gear = telemetry.gear;
        engineInput.parkingBrake = telemetry.parkingBrake;
        engineInput.ignition = telemetry.ignition;
        stepEngine(engine, engineInput, dtS, engine);
        engineTargets(engine, targets);
        const t = now();
        engineLow.frequency.setTargetAtTime(targets.frequencyHz, t, PARAM_TIME_CONSTANT_S);
        engineHigh.frequency.setTargetAtTime(targets.frequencyHz * 1.005, t, PARAM_TIME_CONSTANT_S);
        engineFilter.frequency.setTargetAtTime(targets.cutoffHz, t, PARAM_TIME_CONSTANT_S);
        engineGain.gain.setTargetAtTime(targets.gain, t, PARAM_TIME_CONSTANT_S);
        scrubGain.gain.setTargetAtTime(
          scrubLevel(snapshot.wheelEdges, speedMps) * SCRUB_PEAK_GAIN, t, PARAM_TIME_CONSTANT_S,
        );
      }
      // Same-kind one-shots in one frame (e.g. both rear wheels meeting a wheel stop) would
      // add in phase; play one per kind at the strongest strength instead.
      let thump = 0;
      let impact = 0;
      for (const event of events) {
        if (event.kind === 'tick') play(event);
        else if (event.kind === 'thump') thump = Math.max(thump, event.strength);
        else if (event.kind === 'impact') impact = Math.max(impact, event.strength);
      }
      if (thump > 0) play({ kind: 'thump', strength: thump });
      if (impact > 0) play({ kind: 'impact', strength: impact });
    },
    silenceContinuous() {
      const t = now();
      for (const gain of [engineGain.gain, scrubGain.gain]) {
        gain.cancelScheduledValues(t);
        gain.setTargetAtTime(0, t, SILENCE_TIME_CONSTANT_S);
      }
      // The next drive starts its engine step from zero instead of a stale gap.
      lastTimeS = null;
    },
    tailS() {
      return Math.max(0, oneShotEndS - now());
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const node of [engineLow, engineHigh, scrubSource]) {
        node.stop();
        node.disconnect();
      }
      for (const node of [
        engineLowBranch, engineHighBranch, engineFilter, scrubFilter, engineGain, scrubGain, bus,
      ]) node.disconnect();
    },
  };
}
