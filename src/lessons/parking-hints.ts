import type { MessageKey, VehicleTelemetry } from '../contracts';
import { LINEAR_SPEED_LIMIT_MPS, type ParkingReason, type ParkingUpdate } from './parking';

/** What the step card tells a learner whose car stands in the bay (#139). */
export type ParkingHint = ParkingReason | 'gear-p' | 'parking-brake' | 'engine-off' | 'hold';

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
  backwards: 'parkingBackwards',
  'kerb-near': 'parkingKerbNear',
  'kerb-far': 'parkingKerbFar',
  // The words of the check items, which are gone once every step is ticked.
  'gear-p': 'checkItemGearP',
  'parking-brake': 'checkItemBrakeOn',
  'engine-off': 'checkItemIgnitionOff',
  hold: 'parkingHold',
} as const satisfies Record<ParkingHint, MessageKey>;

/**
 * Everything that is wrong with where the car stands; `hold` once the lesson only waits for the two
 * seconds; nothing while the car moves or is not in the bay. `stepsDone`: every lesson step is ticked.
 * Until then the last step's check items name a missing P, parking brake or engine-off; after that a
 * learner who parks again reads it here.
 */
export function parkingHints(
  parking: ParkingUpdate,
  car: Pick<VehicleTelemetry, 'totalSpeedMps' | 'gear' | 'parkingBrake' | 'ignition'>,
  stepsDone: boolean,
): readonly ParkingHint[] {
  if (!parking.inBay || !(car.totalSpeedMps < LINEAR_SPEED_LIMIT_MPS)) return [];
  if (!stepsDone) return parking.reasons;
  if (parking.eligible) return ['hold'];
  return [
    ...parking.reasons,
    ...(car.gear === 'P' ? [] : ['gear-p' as const]),
    ...(car.parkingBrake ? [] : ['parking-brake' as const]),
    ...(car.ignition ? ['engine-off' as const] : []),
  ];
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
