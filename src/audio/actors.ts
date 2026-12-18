import type { ActorPose } from '../world/actors';
import {
  MAX_CAR_VOICES, actorDistanceM, actorGain, actorPan, actorSpeedMps,
  npcEngineTargets, selectNearestCars, stepsDue, type Listener, type NpcEngineTargets,
} from './actor-model';
import {
  FOOTSTEP_PEAK_GAIN, NPC_CABIN_CUTOFF_HZ, NPC_ENGINE_PEAK_GAIN, NPC_WHEEL_PEAK_GAIN,
} from './mix';
import type { BurstOptions, VoiceKit } from './voices/core';

const TIME_CONSTANT_S = 0.05;
const BRANCH_GAIN = 0.5;
const WHEEL_HZ = 900;
const SECOND_STEP_DELAY_S = 0.1;

export interface ActorSounds {
  update(listener: Listener, poses: readonly ActorPose[], dtS: number): void;
  silence(): void;
  dispose(): void;
}

interface CarVoice {
  id: string | null;
  /** Fading out; the voice is freed on the next frame. */
  fading: boolean;
  speedMps: number;
  engineFilter: BiquadFilterNode;
  engineGain: GainNode;
  wheelGain: GainNode;
  panner: StereoPannerNode | null;
  oscillators: OscillatorNode[];
  source: AudioBufferSourceNode;
  nodes: AudioNode[];
}

const finiteOr0 = (v: number) => (Number.isFinite(v) ? v : 0);

/** A pool of car voices (engine plus wheel roll), each driven by one nearby NPC car. */
export function createActorSounds(kit: VoiceKit): ActorSounds {
  const { context } = kit;
  const now = () => context.currentTime;
  const cabin = context.createBiquadFilter();
  cabin.type = 'lowpass';
  cabin.frequency.setValueAtTime(NPC_CABIN_CUTOFF_HZ, now());
  cabin.connect(kit.bus);

  const voices: CarVoice[] = [];
  for (let i = 0; i < MAX_CAR_VOICES; i += 1) voices.push(createVoice());

  function createVoice(): CarVoice {
    const engineFilter = context.createBiquadFilter();
    const engineGain = context.createGain();
    const wheelFilter = context.createBiquadFilter();
    const wheelGain = context.createGain();
    const saw = context.createOscillator();
    const tri = context.createOscillator();
    const sawBranch = context.createGain();
    const triBranch = context.createGain();
    const source = context.createBufferSource();
    const panner = typeof context.createStereoPanner === 'function' ? context.createStereoPanner() : null;
    saw.type = 'sawtooth';
    tri.type = 'triangle';
    sawBranch.gain.setValueAtTime(BRANCH_GAIN, now());
    triBranch.gain.setValueAtTime(BRANCH_GAIN, now());
    engineFilter.type = 'lowpass';
    engineFilter.frequency.setValueAtTime(250, now());
    engineGain.gain.setValueAtTime(0, now());
    wheelFilter.type = 'bandpass';
    wheelFilter.frequency.setValueAtTime(WHEEL_HZ, now());
    wheelGain.gain.setValueAtTime(0, now());
    source.buffer = kit.noise;
    source.loop = true;
    saw.connect(sawBranch);
    tri.connect(triBranch);
    sawBranch.connect(engineFilter);
    triBranch.connect(engineFilter);
    engineFilter.connect(engineGain);
    source.connect(wheelFilter);
    wheelFilter.connect(wheelGain);
    if (panner) {
      engineGain.connect(panner);
      wheelGain.connect(panner);
      panner.connect(cabin);
    } else {
      engineGain.connect(cabin);
      wheelGain.connect(cabin);
    }
    saw.start();
    tri.start();
    source.start();
    return {
      id: null, fading: false, speedMps: 0, engineFilter, engineGain, wheelGain, panner,
      oscillators: [saw, tri], source,
      nodes: [
        saw, tri, sawBranch, triBranch, engineFilter, engineGain, wheelFilter, wheelGain, source,
        ...(panner ? [panner] : []),
      ],
    };
  }

  /** Previous positions by pose index (x, y, z) and whether one is stored. */
  let prev = new Float64Array(0);
  let hasPrev = new Uint8Array(0);
  const selected: ActorPose[] = [];
  const targets: NpcEngineTargets = { frequencyHz: 0, cutoffHz: 0, gain: 0, wheelGain: 0 };
  /** Last stride by pose index and whether one is stored (footsteps). */
  let prevStride = new Float64Array(0);
  let hasStride = new Uint8Array(0);
  const stepOptions: BurstOptions = {
    durationS: 0.05, peak: 0, filter: 'lowpass', cutoffHz: 400, bodyHz: 120, delayS: 0,
  };
  const previousScratch: [number, number, number] = [0, 0, 0];
  let disposed = false;

  function ensureCapacity(count: number) {
    if (hasPrev.length >= count) return;
    const nextPrev = new Float64Array(count * 3);
    nextPrev.set(prev);
    const nextHas = new Uint8Array(count);
    nextHas.set(hasPrev);
    const nextStride = new Float64Array(count);
    nextStride.set(prevStride);
    const nextHasStride = new Uint8Array(count);
    nextHasStride.set(hasStride);
    prevStride = nextStride;
    hasStride = nextHasStride;
    prev = nextPrev;
    hasPrev = nextHas;
  }

  function fadeOut(voice: CarVoice) {
    const t = now();
    voice.engineGain.gain.setTargetAtTime(0, t, TIME_CONSTANT_S);
    voice.wheelGain.gain.setTargetAtTime(0, t, TIME_CONSTANT_S);
  }

  function playSteps(listener: Listener, pose: ActorPose, index: number) {
    if (!hasStride[index] || !pose.visible) return;
    const peak = FOOTSTEP_PEAK_GAIN * actorGain(actorDistanceM(listener, pose.positionM), 'pedestrian');
    if (!(peak > 0) || !Number.isFinite(peak)) return;
    const count = stepsDue(prevStride[index]!, pose.strideM);
    for (let n = 0; n < count; n += 1) {
      stepOptions.peak = peak;
      stepOptions.delayS = n * SECOND_STEP_DELAY_S;
      kit.burst(stepOptions);
    }
  }

  function drive(voice: CarVoice, listener: Listener, pose: ActorPose, poseIndex: number, dtS: number) {
    if (dtS > 0 && Number.isFinite(dtS)) {
      previousScratch[0] = prev[poseIndex * 3]!;
      previousScratch[1] = prev[poseIndex * 3 + 1]!;
      previousScratch[2] = prev[poseIndex * 3 + 2]!;
      voice.speedMps = hasPrev[poseIndex]
        ? actorSpeedMps(previousScratch, pose.positionM, dtS)
        : 0;
    }
    npcEngineTargets(voice.speedMps, pose.braking, targets);
    const level = actorGain(actorDistanceM(listener, pose.positionM), 'car');
    const t = now();
    voice.engineFilter.frequency.setTargetAtTime(finiteOr0(targets.cutoffHz), t, TIME_CONSTANT_S);
    for (const osc of voice.oscillators) {
      osc.frequency.setTargetAtTime(finiteOr0(targets.frequencyHz), t, TIME_CONSTANT_S);
    }
    voice.engineGain.gain.setTargetAtTime(
      finiteOr0(NPC_ENGINE_PEAK_GAIN * level * targets.gain), t, TIME_CONSTANT_S);
    voice.wheelGain.gain.setTargetAtTime(
      finiteOr0(NPC_WHEEL_PEAK_GAIN * level * targets.wheelGain), t, TIME_CONSTANT_S);
    voice.panner?.pan.setTargetAtTime(finiteOr0(actorPan(listener, pose.positionM)), t, TIME_CONSTANT_S);
  }

  return {
    update(listener, poses, dtS) {
      if (disposed) return;
      ensureCapacity(poses.length);
      selectNearestCars(poses, listener, MAX_CAR_VOICES, selected);
      // Voices fading since the last frame are free now.
      for (const voice of voices) {
        if (voice.fading) { voice.fading = false; voice.id = null; voice.speedMps = 0; }
      }
      // Voices whose car left the selected set fade out.
      for (const voice of voices) {
        if (voice.id === null) continue;
        let stillSelected = false;
        for (let i = 0; i < selected.length; i += 1) {
          if (selected[i]!.id === voice.id) { stillSelected = true; break; }
        }
        if (!stillSelected) { voice.fading = true; fadeOut(voice); }
      }
      // New ids take a free voice (one that was not fading this frame).
      for (let i = 0; i < selected.length; i += 1) {
        const pose = selected[i]!;
        let held = false;
        let free: CarVoice | null = null;
        for (const v of voices) {
          if (v.id === pose.id) held = true;
          else if (v.id === null && free === null) free = v;
        }
        if (!held && free) { free.id = pose.id; free.speedMps = 0; }
      }
      for (const voice of voices) {
        if (voice.id === null || voice.fading) continue;
        let pose: ActorPose | null = null;
        for (let i = 0; i < selected.length; i += 1) {
          if (selected[i]!.id === voice.id) { pose = selected[i]!; break; }
        }
        if (!pose) continue;
        drive(voice, listener, pose, poses.indexOf(pose), dtS);
      }
      if (dtS > 0 && Number.isFinite(dtS)) {
        for (let i = 0; i < poses.length; i += 1) {
          const p = poses[i]!.positionM;
          const ok = Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);
          hasPrev[i] = ok ? 1 : 0;
          if (ok) { prev[i * 3] = p[0]; prev[i * 3 + 1] = p[1]; prev[i * 3 + 2] = p[2]; }
          const pose = poses[i]!;
          if (pose.kind === 'pedestrian') {
            playSteps(listener, pose, i);
            const stride = pose.strideM;
            hasStride[i] = Number.isFinite(stride) ? 1 : 0;
            if (hasStride[i]) prevStride[i] = stride;
          }
        }
      }
    },
    silence() {
      if (disposed) return;
      for (const voice of voices) {
        const t = now();
        voice.engineGain.gain.cancelScheduledValues(t);
        voice.wheelGain.gain.cancelScheduledValues(t);
        voice.engineGain.gain.setTargetAtTime(0, t, TIME_CONSTANT_S);
        voice.wheelGain.gain.setTargetAtTime(0, t, TIME_CONSTANT_S);
        voice.id = null;
        voice.fading = false;
        voice.speedMps = 0;
      }
      hasPrev.fill(0);
      hasStride.fill(0);
      selected.length = 0;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const voice of voices) {
        for (const osc of voice.oscillators) osc.stop();
        voice.source.stop();
        for (const node of voice.nodes) node.disconnect();
      }
      cabin.disconnect();
    },
  };
}
