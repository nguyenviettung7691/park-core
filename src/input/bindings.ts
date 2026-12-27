import type { ControllerCalibration, InputSource } from '../contracts';
import type { GuideKind } from '../ui/gamepad-guide';
import { claimedButtons, L3_BUTTON, lampBinding, type LampBinding } from './lamp-buttons';
import type { OptionalButtonKey } from './calibration';
import { XBOX_BUTTONS } from './profiles';
import {
  CHORD_DIRECTIONS, switchBinding, VIEW_DIRECTIONS, type ComboName, type SwitchBinding,
} from './switch-buttons';

/* One table of what the player presses per action on each device (#102). */

export type ControlAction =
  | 'throttle' | 'brake' | 'steer' | 'gearShift' | 'handbrake'
  | 'indicatorLeft' | 'indicatorRight' | 'lookLeft' | 'lookRight' | 'lookBack' | 'recenter'
  | 'pause' | 'mirror' | 'headlights' | 'wipers' | 'seatbelt' | 'hazard' | 'ignition'
  | 'acknowledge' | 'cameraView' | 'camera360' | 'reversingCamera' | 'trajectory' | 'sound' | 'sensors' | 'fullscreen';

export interface DeviceContext {
  readonly source: InputSource;
  readonly kind: GuideKind;
  readonly calibration: ControllerCalibration | null;
  readonly lamps: LampBinding | null;
  readonly switches: SwitchBinding | null;
}

export interface ControlLabel {
  /** Plain text, including the keyboard note when the label falls back to the keyboard. */
  readonly text: string;
  readonly caps: readonly string[];
  /** The label is a keyboard key shown to a gamepad or wheel player. */
  readonly keyboardOnly: boolean;
}

export const KEYBOARD_NOTE = '(bàn phím)';

/** Keyboard code (for key handling) and the label shown to the player. */
export const KEYBOARD_BINDINGS: Readonly<Record<ControlAction, { readonly code: string; readonly label: string }>> = {
  throttle: { code: 'KeyW', label: 'W' },
  brake: { code: 'KeyS', label: 'S' },
  steer: { code: 'KeyA', label: 'A / D' },
  gearShift: { code: 'ArrowUp', label: 'phím mũi tên' },
  handbrake: { code: 'Space', label: 'Space' },
  indicatorLeft: { code: 'KeyQ', label: 'Q' },
  indicatorRight: { code: 'KeyE', label: 'E' },
  lookLeft: { code: '', label: 'chuột' },
  lookRight: { code: '', label: 'chuột' },
  lookBack: { code: '', label: 'chuột' },
  recenter: { code: '', label: 'chuột' },
  pause: { code: 'Escape', label: 'Escape' },
  mirror: { code: 'KeyM', label: 'M' },
  headlights: { code: 'KeyL', label: 'L' },
  wipers: { code: 'KeyK', label: 'K' },
  seatbelt: { code: 'KeyB', label: 'B' },
  hazard: { code: 'KeyH', label: 'H' },
  ignition: { code: 'KeyI', label: 'I' },
  acknowledge: { code: 'KeyF', label: 'F' },
  cameraView: { code: 'KeyC', label: 'C' },
  camera360: { code: 'KeyO', label: 'O' },
  reversingCamera: { code: 'KeyU', label: 'U' },
  trajectory: { code: 'KeyT', label: 'T' },
  sound: { code: 'KeyN', label: 'N' },
  sensors: { code: 'KeyR', label: 'R' },
  fullscreen: { code: 'KeyV', label: 'V' },
};

/** Calibrated buttons whose gamepad default is an Xbox button, with its short name. */
const PAD_BUTTONS: Readonly<Partial<Record<ControlAction, { key: OptionalButtonKey; name: string }>>> = {
  indicatorLeft: { key: 'indicatorLeftButton', name: 'LB' },
  indicatorRight: { key: 'indicatorRightButton', name: 'RB' },
  lookLeft: { key: 'lookLeftButton', name: 'X' },
  lookRight: { key: 'lookRightButton', name: 'B' },
  lookBack: { key: 'lookBackButton', name: 'Y' },
  recenter: { key: 'recenterButton', name: 'R3' },
  pause: { key: 'pauseButton', name: 'View' },
  mirror: { key: 'mirrorButton', name: 'Menu' },
};

const DIRECTIONS: Readonly<Record<number, { readonly cap: string; readonly arrow: string }>> = {
  12: { cap: 'D-pad Lên', arrow: '↑' }, 13: { cap: 'D-pad Xuống', arrow: '↓' },
  14: { cap: 'D-pad Trái', arrow: '←' }, 15: { cap: 'D-pad Phải', arrow: '→' },
};

/** The held button and the press that serve an action without a button of its own. */
const COMBINATIONS = Object.fromEntries([
  ...Object.entries(CHORD_DIRECTIONS).map(([index, name]) => [name, ['R3', DIRECTIONS[Number(index)]!.cap]]),
  ...Object.entries(VIEW_DIRECTIONS).map(([index, name]) => [name, ['Menu', DIRECTIONS[Number(index)]!.cap]]),
  ['reversingCamera', ['Menu', 'Y']],
]) as Readonly<Record<ComboName, readonly [held: 'R3' | 'Menu', pressed: string]>>;

function label(caps: readonly string[]): ControlLabel {
  return { text: caps.join(' + '), caps, keyboardOnly: false };
}

function keyboardLabel(action: ControlAction, foreign: boolean): ControlLabel {
  const key = KEYBOARD_BINDINGS[action].label;
  return foreign
    ? { text: `${key} ${KEYBOARD_NOTE}`, caps: [key], keyboardOnly: true }
    : { text: key, caps: [key], keyboardOnly: false };
}

function buttonCap(index: number): string {
  return `nút ${index}`;
}

function padButton(action: ControlAction, ctx: DeviceContext): ControlLabel | null {
  const known = PAD_BUTTONS[action];
  if (!known) return null;
  const index = ctx.calibration?.[known.key];
  if (ctx.kind === 'gamepad' && ctx.calibration === null) return label([known.name]);
  if (index === undefined) return null;
  const isDefault = ctx.kind === 'gamepad' && XBOX_BUTTONS[known.key as keyof typeof XBOX_BUTTONS] === index;
  return label([isDefault ? known.name : buttonCap(index)]);
}

/** A standard gamepad with no calibration yet: the Xbox defaults the controller would resolve. */
const DEFAULT_LAMPS: LampBinding = { headlights: L3_BUTTON, wipers: null, holdForWipers: true };
const DEFAULT_SWITCHES: SwitchBinding = {
  seatbelt: null, hazard: null, ignition: null, acknowledge: null,
  cameraView: null, camera360: null, reversingCamera: null, trajectory: null, sensors: null,
  chord: true, viewChord: true, reversingChord: true,
};
const isUncalibratedPad = (ctx: DeviceContext): boolean => ctx.kind === 'gamepad' && ctx.calibration === null;

/** Resolves a binding from the calibration when the context did not carry one. */
function derived<T>(
  ctx: DeviceContext,
  resolve: (cal: ControllerCalibration, standard: boolean, claimed: ReadonlySet<number>) => T,
): T | null {
  return ctx.calibration ? resolve(ctx.calibration, ctx.kind === 'gamepad', claimedButtons(ctx.calibration)) : null;
}

function lampLabel(action: 'headlights' | 'wipers', ctx: DeviceContext): ControlLabel | null {
  const lamps = ctx.lamps ?? derived(ctx, lampBinding) ?? (isUncalibratedPad(ctx) ? DEFAULT_LAMPS : null);
  if (lamps === null) return null;
  const nameOf = (index: number) => (ctx.kind === 'gamepad' && index === L3_BUTTON ? 'L3' : buttonCap(index));
  if (action === 'headlights') return lamps.headlights === null ? null : label([nameOf(lamps.headlights)]);
  if (lamps.wipers !== null) return label([nameOf(lamps.wipers)]);
  if (lamps.holdForWipers && lamps.headlights !== null) return label([`giữ ${nameOf(lamps.headlights)}`]);
  return null;
}

function switchLabel(action: ComboName, ctx: DeviceContext): ControlLabel | null {
  const switches = ctx.switches ?? derived(ctx, switchBinding) ?? (isUncalibratedPad(ctx) ? DEFAULT_SWITCHES : null);
  if (switches === null) return null;
  const index = switches[action];
  if (index !== null) return label([buttonCap(index)]);
  const combination = COMBINATIONS[action];
  const available = combination[0] === 'R3' ? switches.chord
    : action === 'reversingCamera' ? switches.reversingChord : switches.viewChord;
  return available ? label(combination) : null;
}

function deviceLabel(action: ControlAction, ctx: DeviceContext): ControlLabel | null {
  const pad = ctx.kind === 'gamepad';
  switch (action) {
    case 'throttle': return label([pad ? 'RT' : 'bàn đạp ga']);
    case 'brake': return label([pad ? 'LT' : 'bàn đạp phanh']);
    case 'steer': return label([pad ? 'cần analog trái' : 'vô lăng']);
    case 'gearShift':
      if (pad) return label(['D-pad']);
      return ctx.calibration?.reverseButton !== undefined || ctx.calibration?.driveButton !== undefined
        ? label(['nút R / D']) : null;
    case 'handbrake': return pad ? label(['A']) : null;
    case 'headlights': case 'wipers': return lampLabel(action, ctx);
    case 'seatbelt': case 'hazard': case 'ignition': case 'acknowledge':
    case 'cameraView': case 'camera360': case 'reversingCamera': case 'trajectory': case 'sensors':
      return switchLabel(action, ctx);
    case 'sound': case 'fullscreen': return null;
    default: return padButton(action, ctx);
  }
}

/** What the player presses for `action` on the current device. */
export function controlLabel(action: ControlAction, ctx: DeviceContext): ControlLabel {
  if (ctx.source === 'keyboard') return keyboardLabel(action, false);
  return deviceLabel(action, ctx) ?? keyboardLabel(action, true);
}

/** The same control where there is little room: "Menu ↑", and a key without its keyboard note. */
export function controlShortLabel(action: ControlAction, ctx: DeviceContext): string {
  const arrow = (cap: string) => Object.values(DIRECTIONS).find((direction) => direction.cap === cap)?.arrow ?? cap;
  return controlLabel(action, ctx).caps.map(arrow).join(' ');
}
