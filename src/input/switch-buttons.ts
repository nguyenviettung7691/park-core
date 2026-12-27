import type { ControllerCalibration, InputAction } from '../contracts';
import { claimedButtons } from './lamp-buttons';

/** Standard-mapping R3: hold it, then press a D-pad direction. Tapped alone it re-centres the view. */
export const CHORD_MODIFIER_BUTTON = 11;
/** Standard-mapping Menu: hold it, then press a D-pad direction or Y. Tapped alone it selects a mirror. */
export const VIEW_MODIFIER_BUTTON = 9;

/** Standard-mapping Y: with Menu held it switches the reversing camera (#164). Alone it looks back. */
export const REVERSING_CHORD_BUTTON = 3;

export type SwitchName = 'seatbelt' | 'hazard' | 'ignition' | 'acknowledge';
export type ViewName = 'cameraView' | 'camera360' | 'reversingCamera' | 'trajectory' | 'sensors';
/** An action that a combination or its own calibrated button serves. */
export type ComboName = SwitchName | ViewName;

/** D-pad button index (12 up, 13 down, 14 left, 15 right) to what it does while R3 is held. */
export const CHORD_DIRECTIONS: Readonly<Record<number, SwitchName>> = {
  14: 'seatbelt', 12: 'hazard', 15: 'ignition', 13: 'acknowledge',
};
/** The same while Menu is held (#141). */
export const VIEW_DIRECTIONS: Readonly<Record<number, ViewName>> = {
  12: 'cameraView', 15: 'camera360', 14: 'trajectory', 13: 'sensors',
};

export const COMBO_ACTIONS: Readonly<Record<ComboName, InputAction>> = {
  seatbelt: { type: 'toggle-seatbelt' },
  hazard: { type: 'toggle-hazard' },
  ignition: { type: 'toggle-ignition' },
  acknowledge: { type: 'acknowledge-step' },
  cameraView: { type: 'toggle-view', view: 'camera' },
  camera360: { type: 'toggle-view', view: 'overhead' },
  reversingCamera: { type: 'toggle-view', view: 'reversing-camera' },
  trajectory: { type: 'toggle-view', view: 'trajectory' },
  sensors: { type: 'toggle-view', view: 'sensors' },
};
export const COMBO_NAMES = Object.keys(COMBO_ACTIONS) as readonly ComboName[];

const DPAD_BUTTONS = [12, 13, 14, 15] as const;

/** Calibrated button per action; null when it has none (its combination serves it). */
export type SwitchBinding = Readonly<Record<ComboName, number | null>> & {
  /** R3 + D-pad is available for every switch without a calibrated button. */
  readonly chord: boolean;
  /** Menu + D-pad is available for every view without a calibrated button. */
  readonly viewChord: boolean;
  /** So is Menu + Y for the reversing camera. */
  readonly reversingChord: boolean;
};

/**
 * Resolves the buttons of the switches and views. A combination needs a standard-mapping pad
 * without wheel R/D buttons, an unclaimed D-pad, and its holding button free or in its usual role:
 * R3 for recenter, Menu for the mirrors. Y, too, is free or looks back.
 */
export function switchBinding(
  cal: ControllerCalibration,
  standardGamepad: boolean,
  claimed: ReadonlySet<number>,
): SwitchBinding {
  const { recenterButton: _recenter, ...withoutRecenter } = cal;
  const { mirrorButton: _mirror, ...withoutMirror } = cal;
  const { lookBackButton: _lookBack, ...withoutLookBack } = cal;
  const combinations = standardGamepad && cal.reverseButton === undefined
    && cal.driveButton === undefined && DPAD_BUTTONS.every((index) => !claimed.has(index));
  const viewChord = combinations && !claimedButtons(withoutMirror).has(VIEW_MODIFIER_BUTTON);
  return {
    seatbelt: cal.seatbeltButton ?? null,
    hazard: cal.hazardButton ?? null,
    ignition: cal.ignitionButton ?? null,
    acknowledge: cal.acknowledgeButton ?? null,
    cameraView: cal.cameraViewButton ?? null,
    camera360: cal.camera360Button ?? null,
    reversingCamera: cal.reversingCameraButton ?? null,
    trajectory: cal.trajectoryButton ?? null,
    sensors: cal.sensorsButton ?? null,
    chord: combinations && !claimedButtons(withoutRecenter).has(CHORD_MODIFIER_BUTTON),
    viewChord,
    reversingChord: viewChord && !claimedButtons(withoutLookBack).has(REVERSING_CHORD_BUTTON),
  };
}
