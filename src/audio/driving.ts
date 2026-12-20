import type { PhysicsSnapshot } from '../runtime-types';
import type { DrivingEvent } from './driving-events';
import {
  ENGINE_IDLE_RPM, engineTargets, initialEngineState, scrubLevel, stepEngine, type EngineInput,
  type EngineTargets,
} from './engine-model';
import type { Gear } from '../contracts';
import {
  DUCK_ATTACK_S, DUCK_FACTOR, DUCK_RELEASE_S, ENGINE_BRANCH_GAIN, ENGINE_SUB_GAIN, IMPACT_PEAK_GAIN, SCRUB_PEAK_GAIN,
  THUMP_PEAK_GAIN, TICK_PEAK_GAIN,
} from './mix';
import type { ActorPose } from '../world/actors';
import { createActorSounds } from './actors';
import { createAmbienceSounds } from './ambience';
import type { AmbienceFrame } from './ambience-model';
import { createVoiceKit } from './voices/core';
import { playHazardTick } from './voices/hazard';
import { playIgnitionStart, playIgnitionStop } from './voices/ignition';
import { createWiperClock, steeringWhirrLevel, wiperSweepDue } from './voices/loop-model';
import { pedalEdge, playPedal } from './voices/pedal';
import { createSteeringWhirr } from './voices/steering';
import { isSwitchEvent, playSwitch, type SwitchEvent } from './voices/switches';
import { playWiperSweep } from './voices/wipers';

/**
 * The events voiced here directly (ticks, thumps, impacts); switch, wiper and ignition events
 * are voiced by their own functions, and thump detail is for rumble.
 */
type VoicedEvent =
  | { readonly kind: 'tick'; readonly on: boolean }
  | { readonly kind: 'thump' | 'impact'; readonly strength: number };

export interface DrivingFrame {
  /** Latest fixed-step snapshot: drives the continuous voices. */
  readonly snapshot: PhysicsSnapshot;
  /** One-shots collected since the previous frame, each played once. */
  readonly events: readonly DrivingEvent[];
  /** Actor poses for pedestrian and NPC car sounds; absent means none. */
  readonly actors?: readonly ActorPose[];
  /** Weather, time of day and map for the ambience beds; absent means none. */
  readonly ambience?: AmbienceFrame;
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
  // Sub octave joins the engine tone; a pulse oscillator wobbles the level (tremolo) between the
  // filter and the engine gain: gain = (1 - depth) + depth * sine, so it never exceeds 1.
  const engineSub = context.createOscillator();
  const engineSubBranch = context.createGain();
  const pulse = context.createOscillator();
  const pulseDepth = context.createGain();
  const tremolo = context.createGain();
  engineSub.type = 'sine';
  pulse.type = 'sine';
  engineSub.frequency.setValueAtTime(idleHz / 2, now());
  pulse.frequency.setValueAtTime(ENGINE_IDLE_RPM / 30, now());
  engineSubBranch.gain.setValueAtTime(ENGINE_SUB_GAIN, now());
  pulseDepth.gain.setValueAtTime(0.15, now());
  tremolo.gain.setValueAtTime(0.85, now());
  engineSub.connect(engineSubBranch);
  engineSubBranch.connect(engineFilter);
  pulse.connect(pulseDepth);
  pulseDepth.connect(tremolo.gain);
  engineFilter.connect(tremolo);
  tremolo.connect(engineGain);
  engineGain.connect(bus);

  const kit = createVoiceKit(context, bus);
  const noise = kit.noise;
  const intakeSource = context.createBufferSource();
  const intakeFilter = context.createBiquadFilter();
  const intakeGain = context.createGain();
  intakeSource.buffer = noise;
  intakeSource.loop = true;
  intakeFilter.type = 'bandpass';
  intakeFilter.frequency.setValueAtTime(900, now());
  intakeFilter.Q.setValueAtTime(0.7, now());
  intakeGain.gain.setValueAtTime(0, now());
  intakeSource.connect(intakeFilter);
  intakeFilter.connect(intakeGain);
  intakeGain.connect(bus);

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

  const whirr = createSteeringWhirr(kit);
  const actorSounds = createActorSounds(kit);
  const ambienceSounds = createAmbienceSounds(kit);
  const noActors: readonly ActorPose[] = [];
  const listener = { positionM: [0, 0, 0] as [number, number, number], headingRad: 0 };

  engineLow.start();
  engineHigh.start();
  engineSub.start();
  pulse.start();
  intakeSource.start();
  scrubSource.start();

  let level = 0;
  let ducked = false;
  const engine = initialEngineState();
  // Reused every frame so the driving update allocates nothing.
  const engineInput: { -readonly [K in keyof EngineInput]: EngineInput[K] } = {
    throttle: 0, speedMps: 0, gear: 'P' as Gear, parkingBrake: false, ignition: true,
  };
  const targets: EngineTargets = {
    frequencyHz: 0, cutoffHz: 0, gain: 0, pulseHz: 0, pulseDepth: 0, subHz: 0, intakeGain: 0,
    intakeCutoffHz: 0,
  };
  let lastTimeS: number | null = null;
  let lastBrake: number | null = null;
  let lastBrakeTimeS = 0;
  let lastSteer: number | null = null;
  let lastSteerTimeS = 0;
  const wiperClock = createWiperClock();
  // Last switch event of each kind this frame; reused so the update allocates nothing.
  const switches = new Map<SwitchEvent['kind'], SwitchEvent>();
  let crank: { stop(): void } | null = null;
  let disposed = false;

  const busTarget = () => level * (ducked ? DUCK_FACTOR : 1);
  function applyBus(timeConstantS: number) {
    bus.gain.cancelScheduledValues(now());
    bus.gain.setTargetAtTime(busTarget(), now(), timeConstantS);
  }

  function play(event: VoicedEvent, hazard: boolean) {
    if (event.kind === 'tick' && hazard) {
      playHazardTick(kit, event.on);
    } else if (event.kind === 'tick') {
      kit.burst({
        durationS: 0.015, peak: TICK_PEAK_GAIN * (event.on ? 1 : 0.6),
        filter: 'highpass', cutoffHz: event.on ? 2500 : 1500,
      });
    } else if (event.kind === 'thump') {
      kit.burst({
        durationS: 0.12, peak: THUMP_PEAK_GAIN * event.strength,
        filter: 'lowpass', cutoffHz: 200, bodyHz: 70,
      });
    } else {
      kit.burst({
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
    update({ snapshot, events, actors, ambience }) {
      if (disposed) return;
      const telemetry = snapshot.telemetry;
      const timeS = telemetry.simulationTimeS;
      const speedMps = Math.abs(telemetry.signedSpeedMps);
      const throttle = telemetry.throttle ?? 0;
      let actorDtS = 0;
      // Bad telemetry must never end the drive through audio: keep the last continuous targets.
      if (Number.isFinite(timeS) && Number.isFinite(speedMps) && Number.isFinite(throttle)) {
        const dtS = lastTimeS === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, timeS - lastTimeS));
        lastTimeS = timeS;
        actorDtS = dtS;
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
        engineSub.frequency.setTargetAtTime(targets.subHz, t, PARAM_TIME_CONSTANT_S);
        pulse.frequency.setTargetAtTime(targets.pulseHz, t, PARAM_TIME_CONSTANT_S);
        pulseDepth.gain.setTargetAtTime(targets.pulseDepth, t, PARAM_TIME_CONSTANT_S);
        tremolo.gain.setTargetAtTime(1 - targets.pulseDepth, t, PARAM_TIME_CONSTANT_S);
        intakeFilter.frequency.setTargetAtTime(targets.intakeCutoffHz, t, PARAM_TIME_CONSTANT_S);
        intakeGain.gain.setTargetAtTime(targets.intakeGain, t, PARAM_TIME_CONSTANT_S);
        scrubGain.gain.setTargetAtTime(
          scrubLevel(snapshot.wheelEdges, speedMps) * SCRUB_PEAK_GAIN, t, PARAM_TIME_CONSTANT_S,
        );
      }
      listener.positionM = telemetry.pose.positionM as [number, number, number];
      listener.headingRad = telemetry.headingRad;
      // Same-kind one-shots in one frame (e.g. both rear wheels meeting a wheel stop) would
      // add in phase; play one per kind at the strongest strength instead.
      let thump = 0;
      let impact = 0;
      switches.clear();
      let ignitionEvent: boolean | null = null;
      for (const event of events) {
        if (event.kind === 'ignition') ignitionEvent = event.on;
        else if (event.kind === 'tick') play(event, telemetry.hazard);
        else if (isSwitchEvent(event)) switches.set(event.kind, event);
        else if (event.kind === 'thump') thump = Math.max(thump, event.strength);
        else if (event.kind === 'impact') impact = Math.max(impact, event.strength);
      }
      if (thump > 0) play({ kind: 'thump', strength: thump }, false);
      if (impact > 0) play({ kind: 'impact', strength: impact }, false);
      for (const event of switches.values()) playSwitch(kit, event, telemetry.gear);
      if (ignitionEvent !== null) {
        // One crank at a time: any new ignition event ends the one in progress.
        crank?.stop();
        crank = null;
        if (ignitionEvent) crank = playIgnitionStart(kit);
        else playIgnitionStop(kit);
      }
      if (Number.isFinite(timeS) && wiperSweepDue(wiperClock, timeS, telemetry.wipers && telemetry.ignition)) {
        playWiperSweep(kit);
      }
      const steer = telemetry.steeringWheelRad;
      if (Number.isFinite(steer) && Number.isFinite(timeS)) {
        if (!telemetry.ignition) {
          whirr.setLevel(0);
        } else if (lastSteer !== null && timeS > lastSteerTimeS) {
          whirr.setLevel(
            steeringWhirrLevel((steer - lastSteer) / (timeS - lastSteerTimeS), telemetry.ignition),
          );
        }
        lastSteer = steer;
        lastSteerTimeS = timeS;
      }
      const brake = telemetry.brake;
      if (Number.isFinite(brake)) {
        if (lastBrake !== null && Number.isFinite(timeS)) {
          const edge = pedalEdge(lastBrake, brake, timeS - lastBrakeTimeS);
          if (edge) playPedal(kit, edge);
        }
        lastBrake = brake;
        lastBrakeTimeS = timeS;
      }
      // After the learner's own one-shots, so footsteps never take their shared slots.
      actorSounds.update(listener, actors ?? noActors, actorDtS);
      // Last, after the one-shots and actors, so within a frame ambience never takes their shared
      // slots. Across frames a long thunder or a bark outburst can still hold up to about 6 of
      // the MAX_ONE_SHOTS slots.
      ambienceSounds.update(ambience, actorDtS);
    },
    silenceContinuous() {
      const t = now();
      for (const gain of [engineGain.gain, scrubGain.gain, intakeGain.gain]) {
        gain.cancelScheduledValues(t);
        gain.setTargetAtTime(0, t, SILENCE_TIME_CONSTANT_S);
      }
      // The next drive starts its engine step from zero instead of a stale gap.
      lastTimeS = null;
      crank?.stop();
      crank = null;
      // Nothing cranks after a silence; the next step runs or turns off by its ignition.
      engine.phase = 'run';
      engine.phaseS = 0;
      engine.settleS = 0;
      lastBrake = null;
      lastSteer = null;
      whirr.silence();
      actorSounds.silence();
      ambienceSounds.silence();
      wiperSweepDue(wiperClock, 0, false);
    },
    tailS() {
      return Math.max(0, kit.endS() - now());
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      crank?.stop();
      crank = null;
      whirr.dispose();
      actorSounds.dispose();
      ambienceSounds.dispose();
      for (const node of [engineLow, engineHigh, engineSub, pulse, scrubSource, intakeSource]) {
        node.stop();
        node.disconnect();
      }
      for (const node of [
        engineLowBranch, engineHighBranch, engineSubBranch, pulseDepth, tremolo, engineFilter,
        scrubFilter, intakeFilter, engineGain, scrubGain, intakeGain, bus,
      ]) node.disconnect();
    },
  };
}
