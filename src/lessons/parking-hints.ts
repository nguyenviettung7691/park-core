import type { MessageKey, VehicleTelemetry } from '../contracts';
import { LINEAR_SPEED_LIMIT_MPS, type ParkingReason, type ParkingUpdate } from './parking';

/** What the step card tells a learner whose car stands in the bay (#139). */
export type ParkingHint = ParkingReason | 'hold';

export const PARKING_HINT_MESSAGES = {
  'front-outside': 'parkingFrontOutside',
  'rear-outside': 'parkingRearOutside',
  'left-outside': 'parkingLeftOutside',
  'right-outside': 'parkingRightOutside',
  'front-near-line': 'parkingFrontNearLine',
  'rear-near-line': 'parkingRearNearLine',
  'left-near-line': 'parkingLeftNearLine',
  'right-near-line': 'parkingRightNearLine',
  crooked: 'parkingCrooked',
  'kerb-near': 'parkingKerbNear',
  'kerb-far': 'parkingKerbFar',
  hold: 'parkingHold',
} as const satisfies Record<ParkingHint, MessageKey>;

/**
 * Everything that is wrong with where the car stands; `hold` once the lesson only waits for the two
 * seconds; nothing while the car moves or is not in the bay. `stepsDone`: every lesson step is ticked.
 */
export function parkingHints(
  parking: ParkingUpdate,
  { totalSpeedMps }: Pick<VehicleTelemetry, 'totalSpeedMps'>,
  stepsDone: boolean,
): readonly ParkingHint[] {
  if (!parking.inBay || !(totalSpeedMps < LINEAR_SPEED_LIMIT_MPS)) return [];
  if (parking.reasons.length > 0) return parking.reasons;
  return parking.eligible && stepsDone ? ['hold'] : [];
}

/** Simulated time a new list must hold before it shows: the car rocks for a moment as it stops. */
const STEADY_S = 0.3;

export interface ParkingHintState {
  /** What the card shows. The same array for as long as it does not change. */
  readonly shown: readonly ParkingHint[];
  readonly next: readonly ParkingHint[];
  readonly heldS: number;
}

export const NO_PARKING_HINTS: ParkingHintState = { shown: [], next: [], heldS: 0 };

const same = (a: readonly ParkingHint[], b: readonly ParkingHint[]) =>
  a.length === b.length && a.every((hint, index) => hint === b[index]);

/** Shows a new list once it has held for `STEADY_S`, and an empty one at once. */
export function steadyHints(
  state: ParkingHintState, hints: readonly ParkingHint[], deltaS: number,
): ParkingHintState {
  if (hints.length === 0) return NO_PARKING_HINTS;
  if (same(hints, state.shown)) return { shown: state.shown, next: state.shown, heldS: 0 };
  const heldS = same(hints, state.next) ? state.heldS + deltaS : deltaS;
  return heldS >= STEADY_S
    ? { shown: hints, next: hints, heldS: 0 }
    : { shown: state.shown, next: hints, heldS };
}
