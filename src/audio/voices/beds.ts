import type { VoiceKit } from './core';
import { CICADAS, CRICKETS, pulseEnvelope } from './insects';

/** One filtered copy of the bed's noise, mixed at `gain` into the bed output. */
export interface BedLayer {
  readonly filter: BiquadFilterType;
  readonly hz: number;
  readonly q: number;
  readonly gain: number;
}

/**
 * A slow sine added to one layer's gain (a swell) or filter frequency (a gust sweep). `depth`
 * stays under the layer's base value so the gain never inverts. The rate is jittered by
 * `random` at build so beds do not swell in step.
 */
export interface BedLfo {
  readonly layer: number;
  readonly param: 'gain' | 'frequency';
  readonly rateHz: number;
  readonly depth: number;
  /** The rate lands between 1 - jitter and 1 + jitter of `rateHz`; RATE_JITTER by default. */
  readonly jitter?: number;
}

/** Chops one layer into calls of pulses (see pulseEnvelope), which replace its steady gain. */
export interface BedPulses {
  readonly layer: number;
  readonly perCall: number;
  readonly pulseS: number;
  readonly stepS: number;
  readonly minGapS: number;
  readonly maxGapS: number;
  readonly loopS: number;
  /** Of the envelope buffer; low, since it only shapes a gain. */
  readonly sampleRate: number;
}

export interface BedSpec {
  readonly layers: readonly BedLayer[];
  readonly lfos: readonly BedLfo[];
  /** A steady sine mixed into the bed output. */
  readonly tone?: { readonly hz: number; readonly gain: number };
  readonly pulses?: BedPulses;
}

export type BedKind = 'rain' | 'wind' | 'air' | 'market' | 'room' | 'traffic' | 'fans' |
  'cicadas' | 'crickets' | 'leaves';

export const BED_SPECS: Readonly<Record<BedKind, BedSpec>> = {
  /** Broadband hiss plus a brighter patter band that swells. */
  rain: {
    layers: [
      { filter: 'lowpass', hz: 900, q: 0.5, gain: 0.6 },
      { filter: 'bandpass', hz: 2000, q: 1.2, gain: 0.4 },
    ],
    lfos: [{ layer: 1, param: 'gain', rateHz: 0.15, depth: 0.25 }],
  },
  /** Band-passed noise whose centre and level gust slowly. */
  wind: {
    layers: [{ filter: 'bandpass', hz: 400, q: 0.8, gain: 0.7 }],
    lfos: [
      { layer: 0, param: 'frequency', rateHz: 0.07, depth: 150 },
      { layer: 0, param: 'gain', rateHz: 0.11, depth: 0.3 },
    ],
  },
  /** Soft broadband outdoor air. */
  air: {
    layers: [{ filter: 'lowpass', hz: 600, q: 0.5, gain: 1 }],
    lfos: [],
  },
  /** Formant-ish murmur: three voice-like bands, two of them wobbling. */
  market: {
    layers: [
      { filter: 'bandpass', hz: 500, q: 4, gain: 0.4 },
      { filter: 'bandpass', hz: 1100, q: 5, gain: 0.35 },
      { filter: 'bandpass', hz: 2400, q: 6, gain: 0.25 },
    ],
    lfos: [
      { layer: 0, param: 'gain', rateHz: 0.3, depth: 0.2 },
      { layer: 1, param: 'gain', rateHz: 0.23, depth: 0.15 },
    ],
  },
  /** Hum of an enclosed space: a 100/200 Hz pair, both well under the cabin low-pass. */
  room: {
    layers: [
      { filter: 'bandpass', hz: 100, q: 2, gain: 0.6 },
      { filter: 'bandpass', hz: 200, q: 2, gain: 0.4 },
    ],
    lfos: [],
  },
  /** Low rumble of a busy street, swelling slowly as traffic comes and goes. */
  traffic: {
    // The layer's gain reaches 2.0 (1.5 + 0.5) and stays under the 0.03 peak (TRAFFIC_PEAK_GAIN)
    // only because of the 250 Hz low-pass (measured maximum 0.019).
    layers: [{ filter: 'lowpass', hz: 250, q: 0.5, gain: 1.5 }],
    lfos: [{ layer: 0, param: 'gain', rateHz: 0.09, depth: 0.5 }],
  },
  /** Ventilation fans: a steady low rush of air with the faint hum of their motors. */
  fans: {
    // Layer and tone together reach at most 0.87: the 180 Hz low-pass leaves a quarter of the noise.
    layers: [{ filter: 'lowpass', hz: 180, q: 0.5, gain: 3 }],
    lfos: [],
    tone: { hz: 100, gain: 0.1 },
  },
  cicadas: CICADAS,
  crickets: CRICKETS,
  /** Leaves in the wind: a rustling band that gusts. The layer stays under 0.9 after the cabin. */
  leaves: {
    layers: [{ filter: 'bandpass', hz: 1200, q: 0.8, gain: 1.1 }],
    lfos: [{ layer: 0, param: 'gain', rateHz: 0.13, depth: 0.4 }],
  },
};

const SILENCE_TIME_CONSTANT_S = 0.01;
/** LFO rates land between 0.7x and 1.3x of the spec rate. */
const RATE_JITTER = 0.3;

export interface Bed {
  /** Connect this to the destination; it starts silent. */
  readonly output: AudioNode;
  setLevel(gain: number, timeConstantS: number): void;
  silence(): void;
  dispose(): void;
}

const unit = (r: number) => (Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0.5);

/** A looping noise bed: one source through each layer's filter and gain into one output gain. */
export function createBed(kit: VoiceKit, spec: BedSpec, random: () => number = Math.random): Bed {
  const { context } = kit;
  const t0 = context.currentTime;
  const output = context.createGain();
  output.gain.setValueAtTime(0, t0);
  const source = context.createBufferSource();
  source.buffer = kit.noise;
  source.loop = true;
  const nodes: AudioNode[] = [source, output];
  const oscillators: OscillatorNode[] = [];
  const filters: BiquadFilterNode[] = [];
  const layerGains: GainNode[] = [];
  for (const layer of spec.layers) {
    const filter = context.createBiquadFilter();
    filter.type = layer.filter;
    filter.frequency.setValueAtTime(layer.hz, t0);
    filter.Q.setValueAtTime(layer.q, t0);
    const gain = context.createGain();
    gain.gain.setValueAtTime(layer.gain, t0);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    filters.push(filter);
    layerGains.push(gain);
    nodes.push(filter, gain);
  }
  for (const lfo of spec.lfos) {
    const osc = context.createOscillator();
    osc.type = 'sine';
    const jitter = lfo.jitter ?? RATE_JITTER;
    osc.frequency.setValueAtTime(lfo.rateHz * (1 + jitter * (2 * unit(random()) - 1)), t0);
    const depth = context.createGain();
    depth.gain.setValueAtTime(lfo.depth, t0);
    osc.connect(depth);
    depth.connect(lfo.param === 'gain' ? layerGains[lfo.layer]!.gain : filters[lfo.layer]!.frequency);
    osc.start(t0);
    oscillators.push(osc);
    nodes.push(osc, depth);
  }
  if (spec.tone) {
    const osc = context.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(spec.tone.hz, t0);
    const gain = context.createGain();
    gain.gain.setValueAtTime(spec.tone.gain, t0);
    osc.connect(gain);
    gain.connect(output);
    osc.start(t0);
    oscillators.push(osc);
    nodes.push(osc, gain);
  }
  const sources = [source];
  if (spec.pulses) {
    const layer = spec.layers[spec.pulses.layer]!;
    const gain = layerGains[spec.pulses.layer]!.gain;
    gain.setValueAtTime(0, t0);
    const envelope = context.createBufferSource();
    envelope.buffer = pulseEnvelope(context, spec.pulses, layer.gain, random);
    envelope.loop = true;
    envelope.connect(gain);
    envelope.start(t0);
    sources.push(envelope);
    nodes.push(envelope);
  }
  // A random start point so beds built in the same frame do not play correlated noise.
  const duration = kit.noise.duration;
  source.start(t0, Number.isFinite(duration) ? unit(random()) * duration : 0);
  let disposed = false;

  return {
    output,
    setLevel(gain, timeConstantS) {
      if (disposed) return;
      output.gain.setTargetAtTime(Number.isFinite(gain) ? Math.max(0, gain) : 0,
        context.currentTime, timeConstantS);
    },
    silence() {
      if (disposed) return;
      const t = context.currentTime;
      output.gain.cancelScheduledValues(t);
      output.gain.setTargetAtTime(0, t, SILENCE_TIME_CONSTANT_S);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const node of sources) node.stop();
      for (const osc of oscillators) osc.stop();
      for (const node of nodes) node.disconnect();
    },
  };
}
