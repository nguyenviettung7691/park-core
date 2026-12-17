import type { ControllerCalibration } from '../contracts';

/** Seconds a lamp button must be held to toggle the wipers when no wiper button is bound. */
export const LAMP_HOLD_S = 0.5;

/** Standard-mapping L3, the headlight fallback for gamepads without lamp calibration. */
const FALLBACK_HEADLIGHTS_BUTTON = 10;

export interface LampBinding {
  readonly headlights: number | null;
  readonly wipers: number | null;
  /** One button does both: tap for headlights, hold for wipers. */
  readonly holdForWipers: boolean;
}

/**
 * Resolves the lamp buttons. Only a standard-mapping pad without wheel R/D buttons falls back
 * to L3, and only when no other binding claims it.
 */
export function lampBinding(
  cal: ControllerCalibration,
  standardGamepad: boolean,
  claimed: ReadonlySet<number>,
): LampBinding {
  const fallback = standardGamepad && cal.reverseButton === undefined
    && cal.driveButton === undefined && !claimed.has(FALLBACK_HEADLIGHTS_BUTTON)
    ? FALLBACK_HEADLIGHTS_BUTTON : null;
  const headlights = cal.headlightsButton ?? fallback;
  const wipers = cal.wipersButton ?? null;
  return { headlights, wipers, holdForWipers: wipers === null && headlights !== null };
}

/** Every button index the calibration binds to a control (including button pedals). */
export function claimedButtons(cal: ControllerCalibration): Set<number> {
  const claimed = new Set<number>([0]);
  for (const index of [cal.reverseButton, cal.driveButton, cal.recenterButton,
    cal.lookLeftButton, cal.lookRightButton, cal.lookBackButton, cal.indicatorLeftButton,
    cal.indicatorRightButton, cal.pauseButton, cal.mirrorButton, cal.headlightsButton,
    cal.wipersButton, cal.seatbeltButton, cal.hazardButton, cal.ignitionButton]) {
    if (index !== undefined) claimed.add(index);
  }
  for (const pedal of [cal.throttle, cal.brake]) if (pedal.kind === 'button') claimed.add(pedal.index);
  return claimed;
}

/** The standard-mapping L3 button: the HUD hints only name it when it really is the lamp button. */
export const L3_BUTTON = FALLBACK_HEADLIGHTS_BUTTON;

export interface LampPressState {
  /** When the current press began; null while released. */
  readonly downS: number | null;
  /** The hold already toggled the wipers. */
  readonly fired: boolean;
  /** Held at a reset: inert until released. */
  readonly blocked: boolean;
}

export const LAMP_PRESS_IDLE: LampPressState = { downS: null, fired: false, blocked: false };

export function stepLampPress(
  state: LampPressState,
  pressed: boolean,
  nowS: number,
  holdForWipers: boolean,
): { state: LampPressState; action: 'toggle-headlights' | 'toggle-wipers' | null } {
  if (state.blocked) {
    return { state: pressed ? state : LAMP_PRESS_IDLE, action: null };
  }
  if (!pressed) {
    if (!holdForWipers || state.downS === null || state.fired) {
      return { state: LAMP_PRESS_IDLE, action: null };
    }
    // A slow poll may first see a long hold on release; it still counts as a hold.
    const held = nowS - state.downS >= LAMP_HOLD_S;
    return { state: LAMP_PRESS_IDLE, action: held ? 'toggle-wipers' : 'toggle-headlights' };
  }
  if (state.downS === null) {
    return {
      state: { downS: nowS, fired: false, blocked: false },
      action: holdForWipers ? null : 'toggle-headlights',
    };
  }
  if (holdForWipers && !state.fired && nowS - state.downS >= LAMP_HOLD_S) {
    return { state: { ...state, fired: true }, action: 'toggle-wipers' };
  }
  return { state, action: null };
}
