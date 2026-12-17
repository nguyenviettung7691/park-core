import type { ControllerCalibration } from '../contracts';
import { claimedButtons } from './lamp-buttons';

/** Standard-mapping R3: hold it, then press a D-pad direction to toggle a secondary switch. */
export const CHORD_MODIFIER_BUTTON = 11;

export type SwitchName = 'seatbelt' | 'hazard' | 'ignition';

/** D-pad button index (12 up, 14 left, 15 right) to the switch it toggles while R3 is held. */
export const CHORD_DIRECTIONS: Readonly<Record<number, SwitchName>> = {
  14: 'seatbelt', 12: 'hazard', 15: 'ignition',
};

const DPAD_BUTTONS = [12, 13, 14, 15] as const;

export interface SwitchBinding {
  /** Calibrated button per switch; null when the switch has none (the chord serves it). */
  readonly seatbelt: number | null;
  readonly hazard: number | null;
  readonly ignition: number | null;
  /** The R3 + D-pad chord is available for every switch without a calibrated button. */
  readonly chord: boolean;
}

/**
 * Resolves the seatbelt, hazard and ignition buttons. The chord needs a standard-mapping pad
 * without wheel R/D buttons, an unclaimed D-pad, and R3 free or claimed only by recenter.
 */
export function switchBinding(
  cal: ControllerCalibration,
  standardGamepad: boolean,
  claimed: ReadonlySet<number>,
): SwitchBinding {
  const { recenterButton: _recenter, ...withoutRecenter } = cal;
  const otherClaims = claimedButtons(withoutRecenter);
  const chord = standardGamepad && cal.reverseButton === undefined && cal.driveButton === undefined
    && DPAD_BUTTONS.every((index) => !claimed.has(index))
    && !otherClaims.has(CHORD_MODIFIER_BUTTON);
  return {
    seatbelt: cal.seatbeltButton ?? null,
    hazard: cal.hazardButton ?? null,
    ignition: cal.ignitionButton ?? null,
    chord,
  };
}
