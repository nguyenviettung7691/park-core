import { PEDAL_PEAK_GAIN } from '../mix';
import type { VoiceKit } from './core';

export interface PedalEdge {
  readonly kind: 'press' | 'release';
  readonly strength: number;
}

const PEDAL_THRESHOLD = 0.05;
/** Pedal travel per second that counts as a full-strength press. */
const FULL_STRENGTH_RATE = 4;
const MIN_STRENGTH = 0.2;
const PEDAL_S = 0.06;
const PEDAL_HZ = 180;
const PEDAL_BODY_HZ = 90;
const RELEASE_SCALE = 0.6;

/** A press or release when the pedal crosses the threshold; null for any other change or bad input. */
export function pedalEdge(prev: number, next: number, dtS: number): PedalEdge | null {
  if (!Number.isFinite(prev) || !Number.isFinite(next) || !Number.isFinite(dtS) || dtS <= 0) {
    return null;
  }
  const up = prev < PEDAL_THRESHOLD && next >= PEDAL_THRESHOLD;
  const down = prev >= PEDAL_THRESHOLD && next < PEDAL_THRESHOLD;
  if (!up && !down) return null;
  const strength = Math.min(1, Math.max(MIN_STRENGTH, Math.abs(next - prev) / dtS / FULL_STRENGTH_RATE));
  return { kind: up ? 'press' : 'release', strength };
}

export function playPedal(kit: VoiceKit, edge: PedalEdge): void {
  kit.burst({
    durationS: PEDAL_S,
    peak: PEDAL_PEAK_GAIN * edge.strength * (edge.kind === 'release' ? RELEASE_SCALE : 1),
    filter: 'lowpass', cutoffHz: PEDAL_HZ, bodyHz: PEDAL_BODY_HZ,
  });
}
