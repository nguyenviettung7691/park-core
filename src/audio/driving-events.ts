import { indicatorLit } from '../render/asset-scene';
import type { PhysicsSnapshot, TyreEdgeState } from '../runtime-types';

/**
 * One-shot feedback events derived from consecutive fixed-step snapshots. Audio plays ticks,
 * thumps and impacts; controller rumble also uses the thump detail and the operation events.
 */
export type DrivingEvent =
  | { readonly kind: 'tick'; readonly on: boolean }
  | {
    readonly kind: 'thump'; readonly strength: number;
    readonly edge: 'curb' | 'wheel-stop'; readonly to: TyreEdgeState;
  }
  | { readonly kind: 'impact'; readonly strength: number }
  | { readonly kind: 'gear' }
  | { readonly kind: 'parking-brake'; readonly on: boolean }
  | { readonly kind: 'stalk' }
  | {
    readonly kind: 'wipers' | 'headlights' | 'seatbelt' | 'hazard' | 'ignition';
    readonly on: boolean;
  };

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

/** Appends this step's indicator ticks, operation changes and edge thumps to `out`. */
export function collectStepEvents(
  state: DrivingEventState,
  previous: PhysicsSnapshot,
  current: PhysicsSnapshot,
  out: DrivingEvent[],
): void {
  // Hazard flips both sides in the same step: that is one tick, not two.
  const ticks = new Set<boolean>();
  for (const side of SIDES) {
    const after = indicatorLit(current.telemetry, side);
    if (indicatorLit(previous.telemetry, side) !== after) ticks.add(after);
  }
  for (const on of ticks) out.push({ kind: 'tick', on });
  const was = previous.telemetry;
  const now = current.telemetry;
  if (was.gear !== now.gear) out.push({ kind: 'gear' });
  if (was.parkingBrake !== now.parkingBrake) out.push({ kind: 'parking-brake', on: now.parkingBrake });
  if (was.indicator !== now.indicator) out.push({ kind: 'stalk' });
  for (const kind of ['wipers', 'headlights', 'seatbelt', 'hazard', 'ignition'] as const) {
    if (was[kind] !== now[kind]) out.push({ kind, on: now[kind] });
  }
  const timeS = current.telemetry.simulationTimeS;
  const speed = Math.abs(current.telemetry.signedSpeedMps);
  if (!(speed >= THUMP_MIN_SPEED_MPS)) return;
  for (let wheel = 0; wheel < 4; wheel += 1) {
    const before = previous.wheelEdges[wheel]!;
    const after = current.wheelEdges[wheel]!;
    const from = before.state;
    const to = after.state;
    const edge = after.kind ?? before.kind;
    if (from === to || edge === null || timeS - state.lastThumpS[wheel]! < THUMP_DEBOUNCE_S) continue;
    state.lastThumpS[wheel] = timeS;
    const strength = Math.min(1, 0.35 + speed / 1.5);
    out.push({
      kind: 'thump',
      strength: from === 'touching' && to === 'none' ? strength * 0.5 : strength,
      edge,
      to,
    });
  }
}
