import { MAX_ONE_SHOTS } from '../mix';

const SILENT = 0.0001;
/** Noise and sine body each reach full scale, so each branch gets half of the burst peak. */
const BURST_BRANCH_GAIN = 0.5;
/** Long enough that a looped scrub does not audibly repeat. */
const NOISE_SECONDS = 2.5;

export interface BurstOptions {
  durationS: number;
  peak: number;
  filter: BiquadFilterType;
  cutoffHz: number;
  bodyHz?: number;
  /** Waveform of the body; a sine by default. */
  bodyType?: OscillatorType;
  /** Body pitch at the end as a ratio of bodyHz; 0.6 by default, 1 holds it. */
  bodyGlide?: number;
  /** Seconds from now until the burst starts. */
  delayS?: number;
  /** Linear rise from silence to peak over this long, before the exponential decay. */
  attackS?: number;
  /** Where the burst plays; the kit's bus by default. */
  destination?: AudioNode;
}

export interface VoiceKit {
  readonly context: AudioContext;
  readonly bus: AudioNode;
  readonly noise: AudioBuffer;
  /** A filtered noise burst, optionally with a decaying tonal body; dropped at the one-shot cap. */
  burst(o: BurstOptions): void;
  /** Records the end time of a sequenced voice so tailS() covers it. */
  track(endS: number): void;
  /** Latest end time of anything scheduled through the kit. */
  endS(): number;
}

/** Deterministic white noise (a small LCG) so the buffer is identical every run. */
export function noiseBuffer(context: AudioContext): AudioBuffer {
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

export function createVoiceKit(context: AudioContext, bus: AudioNode): VoiceKit {
  const noise = noiseBuffer(context);
  let latestEndS = -Infinity;
  /** End times of scheduled bursts; entries not after the current time are pruned. */
  let burstEnds: number[] = [];

  function burst(options: BurstOptions) {
    const nowS = context.currentTime;
    burstEnds = burstEnds.filter((e) => e > nowS);
    if (burstEnds.length >= MAX_ONE_SHOTS) return;
    const start = nowS + (options.delayS ?? 0);
    const end = start + options.durationS;
    const gain = context.createGain();
    if (options.attackS !== undefined && options.attackS > 0) {
      gain.gain.setValueAtTime(SILENT, start);
      gain.gain.linearRampToValueAtTime(options.peak, start + options.attackS);
    } else {
      gain.gain.setValueAtTime(options.peak, start);
    }
    gain.gain.exponentialRampToValueAtTime(SILENT, end);
    gain.connect(options.destination ?? bus);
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
      body.type = options.bodyType ?? 'sine';
      body.frequency.setValueAtTime(options.bodyHz!, start);
      const glide = options.bodyGlide ?? 0.6;
      body.frequency.exponentialRampToValueAtTime(options.bodyHz! * glide, end);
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
    burstEnds.push(end);
    latestEndS = Math.max(latestEndS, end);
  }

  return {
    context, bus, noise, burst,
    track(endS) { latestEndS = Math.max(latestEndS, endS); },
    endS() { return latestEndS; },
  };
}

export interface ToneNote {
  /** A sine by default. */
  readonly type?: OscillatorType;
  readonly fromHz: number;
  readonly toHz: number;
  readonly peak: number;
  readonly delayS: number;
  readonly attackS: number;
  readonly durationS: number;
}

/** One gliding note with its own envelope, so not counted against MAX_ONE_SHOTS. */
export function toneNote(
  kit: VoiceKit, { type = 'sine', fromHz, toHz, peak, delayS, attackS, durationS }: ToneNote,
) {
  const { context } = kit;
  const start = context.currentTime + delayS;
  const end = start + durationS;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(fromHz, start);
  osc.frequency.exponentialRampToValueAtTime(toHz, end);
  gain.gain.setValueAtTime(SILENT, start);
  gain.gain.linearRampToValueAtTime(peak, start + attackS);
  gain.gain.exponentialRampToValueAtTime(SILENT, end);
  osc.connect(gain);
  gain.connect(kit.bus);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
  osc.start(start);
  osc.stop(end);
  kit.track(end);
}
