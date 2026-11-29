import { indicatorLit } from '../render/asset-scene';
import type { PhysicsSnapshot } from '../runtime-types';

/** One-shot sounds derived from consecutive fixed-step snapshots. */
export type DrivingEvent =
  | { readonly kind: 'tick'; readonly on: boolean }
  | { readonly kind: 'thump'; readonly strength: number }
  | { readonly kind: 'impact'; readonly strength: number };

export interface DrivingEventState {
  readonly lastThumpS: [number, number, number, number];
  lastImpactS: number;
}

export const THUMP_DEBOUNCE_S = 0.08;
export const IMPACT_DEBOUNCE_S = 0.2;
const THUMP_MIN_SPEED_MPS = 0.05;
const SIDES = ['left', 'right'] as const;

export function createDrivingEventState(): DrivingEventState {
  return { lastThumpS: [-Infinity, -Infinity, -Infinity, -Infinity], lastImpactS: -Infinity };
}

/** 0 at 0.1 m/s or slower, 1 at 3 m/s or faster. */
export function impactStrength(speedMps: number): number {
  const strength = (Math.abs(speedMps) - 0.1) / 2.9;
  return Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0;
}

export function queueImpact(
  state: DrivingEventState, speedMps: number, simulationTimeS: number, out: DrivingEvent[],
): void {
  const strength = impactStrength(speedMps);
  if (strength <= 0 || simulationTimeS - state.lastImpactS < IMPACT_DEBOUNCE_S) return;
  state.lastImpactS = simulationTimeS;
  out.push({ kind: 'impact', strength });
}

/** Appends this step's indicator ticks and edge thumps to `out`. */
export function collectStepEvents(
  state: DrivingEventState,
  previous: PhysicsSnapshot,
  current: PhysicsSnapshot,
  out: DrivingEvent[],
): void {
  for (const side of SIDES) {
    const before = indicatorLit(previous.telemetry, side);
    const after = indicatorLit(current.telemetry, side);
    if (before !== after) out.push({ kind: 'tick', on: after });
  }
  const timeS = current.telemetry.simulationTimeS;
  const speed = Math.abs(current.telemetry.signedSpeedMps);
  if (!(speed >= THUMP_MIN_SPEED_MPS)) return;
  for (let wheel = 0; wheel < 4; wheel += 1) {
    const from = previous.wheelEdges[wheel]!.state;
    const to = current.wheelEdges[wheel]!.state;
    if (from === to || timeS - state.lastThumpS[wheel]! < THUMP_DEBOUNCE_S) continue;
    state.lastThumpS[wheel] = timeS;
    const strength = Math.min(1, 0.35 + speed / 1.5);
    out.push({
      kind: 'thump',
      strength: from === 'touching' && to === 'none' ? strength * 0.5 : strength,
    });
  }
}
