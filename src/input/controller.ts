import type {
  ControllerCalibration, InputAction, InputFrame, InputSource, Indicator, MessageKey, ShiftMove,
} from '../contracts';
import { KEYBOARD_BINDINGS as K } from './bindings';
import type { InputPoll } from '../runtime-types';
import { LAMP_PRESS_IDLE, claimedButtons, lampBinding, stepLampPress, type LampPressState } from './lamp-buttons';
import {
  CHORD_DIRECTIONS, CHORD_MODIFIER_BUTTON, COMBO_ACTIONS, COMBO_NAMES, switchBinding,
  REVERSING_CHORD_BUTTON, VIEW_DIRECTIONS, VIEW_MODIFIER_BUTTON, type ComboName,
} from './switch-buttons';
import { normalizePedal, normalizeSteering, validateCalibration } from './calibration';
import type { MirrorId } from '../vehicle/asset-contract';
import type { Glance } from '../views/look';
import type { MirrorIntent } from '../views/mirror-adjust';

export interface MirrorInput {
  readonly selected: MirrorId | null;
  readonly intent: MirrorIntent;
  /** True once after KeyM was pressed while adjustment is not allowed. */
  readonly blocked: boolean;
}

export interface LookInput {
  readonly glance: Glance | null;
  /** True only on the poll where the recenter button went from released to pressed. */
  readonly recenter: boolean;
  /** Raw look-stick axes; deadzone is applied by the view layer. */
  readonly stickX: number;
  readonly stickY: number;
}

export interface InputController {
  poll(): InputPoll;
  enqueue(action: InputAction): void;
  selectSource(source: InputSource, index?: number): void;
  setCalibration(value: ControllerCalibration): void;
  clear(): void;
  checkNeutral(): MessageKey | null;
  /**
   * Adjustment is only allowed when the car is held (gear P or parking brake). Call it once the car
   * has carried out every action polled so far: it also settles a mirror press made since the last call.
   */
  setMirrorAdjustAllowed(allowed: boolean): void;
  mirrorInput(): MirrorInput;
  /** Look state from the most recent poll; neutral for keyboard or after any reset. */
  lookInput(): LookInput;
  /**
   * The selected pad for output (rumble): only when the source is gamepad, the calibration is
   * valid and the pad is connected with the calibrated id. Never throws.
   */
  activePad(): Gamepad | null;
  dispose(): void;
}

const MIRROR_CYCLE: readonly (MirrorId | null)[] = ['left', 'right', 'rear', null];
const mirrorArrows: Readonly<Record<string, { readonly yaw: -1 | 0 | 1; readonly pitch: -1 | 0 | 1 }>> = {
  ArrowLeft: { yaw: -1, pitch: 0 }, ArrowRight: { yaw: 1, pitch: 0 },
  ArrowUp: { yaw: 0, pitch: 1 }, ArrowDown: { yaw: 0, pitch: -1 },
};

const NEUTRAL_LOOK: LookInput = { glance: null, recenter: false, stickX: 0, stickY: 0 };
const NEUTRAL_PEDAL = 0.02;
const MAX_GAMEPAD_INDEX = 63;

type Movement = 'throttle' | 'brake' | 'left' | 'right';
const movementKeys: Readonly<Record<string, Movement>> = {
  KeyW: 'throttle', KeyS: 'brake', KeyA: 'left', KeyD: 'right',
};
const shiftArrows: Readonly<Record<string, ShiftMove>> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
};
/** Standard-mapping D-pad buttons 12-15. */
const DPAD: readonly { readonly index: number; readonly move: ShiftMove }[] = [
  { index: 12, move: 'up' }, { index: 13, move: 'down' },
  { index: 14, move: 'left' }, { index: 15, move: 'right' },
];
const DPAD_ARROW: Readonly<Record<number, string>> = {
  12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight',
};
const indicatorKeys: Readonly<Record<string, Exclude<Indicator, 'off'>>> = {
  KeyQ: 'left', KeyE: 'right',
};

type GamepadRead =
  | { readonly issue: MessageKey }
  | { readonly issue: null; readonly frame: InputFrame;
      readonly reverse: boolean; readonly drive: boolean; readonly parkingBrake: boolean;
      readonly indicatorLeft: boolean; readonly indicatorRight: boolean;
      readonly headlights: boolean; readonly wipers: boolean; readonly holdForWipers: boolean;
      readonly pause: boolean; readonly mirror: boolean;
      /** Pressed calibrated buttons of the switches and views. */
      readonly switches: ReadonlySet<ComboName>;
      /** What each D-pad direction does while R3 or Menu is held; null while neither is. */
      readonly combination: Readonly<Record<number, ComboName>> | null;
      /** Y is down, where Menu + Y switches the reversing camera; and whether Y alone looks back. */
      readonly chordY: boolean; readonly chordLooksBack: boolean;
      /** Actions with a calibrated button, which replaces their combination. */
      readonly captured: ReadonlySet<ComboName>;
      /** R3 doubles as the chord modifier and recenter: recenter fires on release. */
      readonly deferRecenter: boolean;
      /** Menu doubles as the view modifier and the mirror button: it selects on release. */
      readonly deferMirror: boolean;
      readonly glances: readonly Glance[]; readonly recenter: boolean;
      readonly stickX: number; readonly stickY: number;
      /** Pressed state of D-pad buttons 12-15; false when non-standard or claimed. */
      readonly dpad: readonly boolean[] };

function isEditable(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  if (target.closest('input, select, textarea') !== null) return true;
  return target instanceof HTMLElement && target.isContentEditable
    || target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

export function createInputController(
  target: HTMLElement,
  getGamepads: () => readonly (Gamepad | null)[],
  now: () => number = () => performance.now(),
): InputController {
  const abort = new AbortController();
  let disposed = false;
  let source: InputSource = 'keyboard';
  let gamepadIndex = 0;
  let calibration: ControllerCalibration | null = null;
  let calibrationInvalid = false;
  let queue: InputAction[] = [];
  let indicatorIntent: Indicator = 'off';
  let pendingIssue: MessageKey | null = null;
  const held = new Set<string>();
  const suppressed = new Set<string>();
  let gamepadEdges: {
    reverse: boolean; drive: boolean; parkingBrake: boolean;
    indicatorLeft: boolean; indicatorRight: boolean; wipers: boolean; pause: boolean;
    mirror: boolean; dpad: readonly boolean[]; switches: ReadonlySet<ComboName>; chordY: boolean;
  } | null = null;
  let lampPress: LampPressState = LAMP_PRESS_IDLE;
  let look: LookInput = NEUTRAL_LOOK;
  let lookOrder: Glance[] = [];
  let recenterHeld: boolean | null = null;
  /** R3 was pressed fresh and has not yet released or been used as a chord modifier. */
  let recenterPending = false;
  /** Menu was pressed fresh and has not yet released or been used to switch a view. */
  let mirrorPending = false;
  /** Glance buttons held at the last reset; null until the first poll after it records them. */
  let glanceBlocked: Set<Glance> | null = null;
  let mirrorAllowed = false;
  let mirrorSelected: MirrorId | null = null;
  let mirrorBlocked = false;
  /** Selected since the last verdict, so an action made just before the press may still release the car. */
  let mirrorUnsettled = false;
  const mirrorHeld = new Set<string>();
  /** D-pad button indices steering the selected mirror from the gamepad. */
  const mirrorDpad = new Set<number>();
  /** D-pad buttons held across a mirror deselect or reset; inert until released. */
  const dpadSuppressed = new Set<number>();

  function releaseMirrorDpad(): void {
    for (const index of mirrorDpad) dpadSuppressed.add(index);
    mirrorDpad.clear();
  }

  /** Leaves mirror mode; arrows still held stay inert until released and re-pressed. */
  function deselectMirror(): void {
    mirrorSelected = null;
    mirrorUnsettled = false;
    for (const code of mirrorHeld) suppressed.add(code);
    mirrorHeld.clear();
    releaseMirrorDpad();
  }

  function selectNextMirror(): void {
    const next = MIRROR_CYCLE[(MIRROR_CYCLE.indexOf(mirrorSelected) + 1) % MIRROR_CYCLE.length] ?? null;
    if (next === null) {
      deselectMirror();
      return;
    }
    mirrorSelected = next;
  }

  function pressMirrorButton(): void {
    if (!mirrorAllowed) {
      mirrorBlocked = true;
      return;
    }
    if (mirrorSelected === null) mirrorUnsettled = true;
    selectNextMirror();
  }

  const zeroFrame = (): InputFrame =>
    ({ source, throttle: 0, brake: 0, steering: 0 });
  function resetLook(): void {
    look = NEUTRAL_LOOK;
    lookOrder = [];
    recenterHeld = null;
    recenterPending = false;
    glanceBlocked = null;
  }
  /** After this, a button still held counts as already pressed and does nothing until released. */
  function forgetPad(): void {
    gamepadEdges = null;
    mirrorPending = false;
    resetLook();
  }
  const fail = (issue: MessageKey): InputPoll => {
    queue = [];
    releaseMirrorDpad();
    forgetPad();
    return { frame: zeroFrame(), actions: [], issue };
  };

  function clearState(): void {
    deselectMirror();
    mirrorBlocked = false;
    queue = [];
    pendingIssue = null;
    lampPress = LAMP_PRESS_IDLE;
    forgetPad();
    for (const code of held) suppressed.add(code);
    held.clear();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (disposed || isEditable(event.target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { code } = event;
    if (mirrorSelected !== null && mirrorArrows[code] !== undefined) {
      event.preventDefault();
      if (!event.repeat) {
        suppressed.delete(code);
        mirrorHeld.add(code);
      }
      return;
    }
    const movement = movementKeys[code];
    if (movement !== undefined) {
      if (source !== 'keyboard') {
        // Track physical state so a later switch to keyboard can suppress it.
        if (!event.repeat) held.add(code);
        return;
      }
      event.preventDefault();
      if (!event.repeat) {
        suppressed.delete(code);
        held.add(code);
      }
      return;
    }
    if (target.ownerDocument.activeElement !== target) return;
    const move = shiftArrows[code];
    if (move !== undefined) {
      event.preventDefault();
      if (!event.repeat && !suppressed.has(code)) enqueue({ type: 'shift', move });
      return;
    }
    const indicator = indicatorKeys[code];
    const single = [K.handbrake, K.mirror, K.acknowledge, K.headlights, K.wipers, K.seatbelt, K.hazard, K.ignition];
    if (!single.some((binding) => binding.code === code) && indicator === undefined) return;
    event.preventDefault();
    if (event.repeat) return;
    if (code === K.mirror.code) {
      pressMirrorButton();
    } else if (code === K.acknowledge.code) {
      enqueue({ type: 'acknowledge-step' });
    } else if (code === K.headlights.code) {
      enqueue({ type: 'toggle-headlights' });
    } else if (code === K.wipers.code) {
      enqueue({ type: 'toggle-wipers' });
    } else if (code === K.seatbelt.code) {
      enqueue({ type: 'toggle-seatbelt' });
    } else if (code === K.hazard.code) {
      enqueue({ type: 'toggle-hazard' });
    } else if (code === K.ignition.code) {
      enqueue({ type: 'toggle-ignition' });
    } else if (code === K.handbrake.code) {
      enqueue({ type: 'toggle-parking-brake' });
    } else if (indicator !== undefined) {
      enqueue({ type: 'set-indicator', indicator: indicatorIntent === indicator ? 'off' : indicator });
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    if (disposed) return;
    mirrorHeld.delete(event.code);
    held.delete(event.code);
    suppressed.delete(event.code);
  }

  function onBlur(): void {
    if (disposed) return;
    deselectMirror();
    if (source !== 'keyboard') return;
    pendingIssue = 'keyboardFocusLost';
    queue = [];
    for (const code of held) suppressed.add(code);
    held.clear();
  }

  target.addEventListener('keydown', onKeyDown, { signal: abort.signal });
  // Keyup anywhere only neutralizes tracked keys; it never activates or intercepts controls.
  target.addEventListener('keyup', onKeyUp, { signal: abort.signal });
  target.ownerDocument.addEventListener('keyup', onKeyUp, { signal: abort.signal });
  target.addEventListener('blur', onBlur, { signal: abort.signal });
  target.ownerDocument.defaultView?.addEventListener('focus', () => {
    // Keyup may have gone to another app; repeats still cannot reactivate a held key.
    suppressed.clear();
  }, { signal: abort.signal });

  function enqueue(action: InputAction): void {
    if (disposed) return;
    if (action.type === 'set-indicator') indicatorIntent = action.indicator;
    queue.push(action);
  }

  /** The selected, connected pad that matches the calibration, or why there is none. */
  function lookupPad():
    | { readonly pad: Gamepad; readonly cal: ControllerCalibration; readonly issue: null }
    | { readonly issue: MessageKey } {
    if (calibrationInvalid) return { issue: 'invalidCalibration' };
    if (calibration === null) return { issue: 'controllerNeedsSetup' };
    if (!Number.isInteger(gamepadIndex) || gamepadIndex < 0 || gamepadIndex > MAX_GAMEPAD_INDEX) {
      return { issue: 'controllerInvalid' };
    }
    let pads: readonly (Gamepad | null)[];
    try {
      pads = getGamepads();
    } catch {
      return { issue: 'controllerUnavailable' };
    }
    const pad = pads[gamepadIndex];
    if (!pad || !pad.connected) return { issue: 'controllerDisconnected' };
    if (pad.id !== calibration.deviceId) return { issue: 'controllerReplaced' };
    return { pad, cal: calibration, issue: null };
  }

  function readGamepad(): GamepadRead {
    const found = lookupPad();
    if (found.issue !== null) return { issue: found.issue };
    const { pad, cal } = found;
    const axes = pad.axes;
    const padButtons = pad.buttons;
    const pedalRaw = (binding: ControllerCalibration['throttle']): number | undefined =>
      binding.kind === 'axis' ? axes[binding.index] : padButtons[binding.index]?.value;
    const steeringRaw = axes[cal.steeringAxis];
    const throttleRaw = pedalRaw(cal.throttle);
    const brakeRaw = pedalRaw(cal.brake);
    // R/D are optional on gamepads; an unbound one reads as unpressed.
    const reverse = cal.reverseButton === undefined ? null : padButtons[cal.reverseButton];
    const drive = cal.driveButton === undefined ? null : padButtons[cal.driveButton];
    const parkingBrake = padButtons[0];
    if (steeringRaw === undefined || throttleRaw === undefined || brakeRaw === undefined
      || (cal.reverseButton !== undefined && reverse === undefined)
      || (cal.driveButton !== undefined && drive === undefined) || parkingBrake === undefined) {
      return { issue: 'controllerControlsMissing' };
    }
    const pressedAt = (index: number | undefined): boolean =>
      index !== undefined && padButtons[index]?.pressed === true;
    const axisAt = (index: number | undefined): number => {
      const value = index === undefined ? undefined : axes[index];
      return value !== undefined && Number.isFinite(value) ? value : 0;
    };
    const glances: Glance[] = [];
    if (pressedAt(cal.lookLeftButton)) glances.push('left');
    if (pressedAt(cal.lookRightButton)) glances.push('right');
    if (pressedAt(cal.lookBackButton)) glances.push('back');
    const claimed = claimedButtons(cal);
    // All-or-nothing: if calibration claims any D-pad button, a partial D-pad could push the
    // stick into the channel but never seat it, so D-pad shifting is disabled entirely.
    const lamps = lampBinding(cal, pad.mapping === 'standard', claimed);
    const bindings = switchBinding(cal, pad.mapping === 'standard', claimed);
    const dpadEnabled = pad.mapping === 'standard' && !DPAD.some(({ index }) => claimed.has(index));
    const dpad = DPAD.map(({ index }) => dpadEnabled && pressedAt(index));
    try {
      const frame: InputFrame = {
        source: 'gamepad',
        steering: normalizeSteering(steeringRaw, cal),
        throttle: normalizePedal(throttleRaw, cal.throttle),
        brake: normalizePedal(brakeRaw, cal.brake),
      };
      return {
        issue: null,
        frame,
        reverse: reverse?.pressed === true,
        drive: drive?.pressed === true,
        parkingBrake: parkingBrake.pressed === true,
        indicatorLeft: pressedAt(cal.indicatorLeftButton),
        indicatorRight: pressedAt(cal.indicatorRightButton),
        headlights: pressedAt(lamps.headlights ?? undefined),
        wipers: pressedAt(lamps.wipers ?? undefined),
        holdForWipers: lamps.holdForWipers,
        pause: pressedAt(cal.pauseButton),
        mirror: pressedAt(cal.mirrorButton),
        switches: new Set(COMBO_NAMES.filter((name) => pressedAt(bindings[name] ?? undefined))),
        combination: bindings.chord && pressedAt(CHORD_MODIFIER_BUTTON) ? CHORD_DIRECTIONS
          : bindings.viewChord && pressedAt(VIEW_MODIFIER_BUTTON) ? VIEW_DIRECTIONS : null,
        chordY: bindings.reversingChord && pressedAt(REVERSING_CHORD_BUTTON),
        chordLooksBack: cal.lookBackButton === REVERSING_CHORD_BUTTON,
        captured: new Set(COMBO_NAMES.filter((name) => bindings[name] !== null)),
        deferRecenter: bindings.chord && cal.recenterButton === CHORD_MODIFIER_BUTTON,
        deferMirror: bindings.viewChord && cal.mirrorButton === VIEW_MODIFIER_BUTTON,
        glances,
        recenter: pressedAt(cal.recenterButton),
        stickX: axisAt(cal.lookStick?.xAxis),
        stickY: axisAt(cal.lookStick?.yAxis),
        dpad,
      };
    } catch (error) {
      if (error instanceof RangeError) return { issue: 'controllerInvalid' };
      throw error;
    }
  }

  function poll(): InputPoll {
    if (disposed) return fail('controllerUnavailable');
    if (source === 'keyboard') {
      const unfocused = target.ownerDocument.activeElement !== target;
      if (pendingIssue !== null || unfocused) {
        pendingIssue = null;
        return fail('keyboardFocusLost');
      }
      const active = (movement: Movement): number =>
        [...held].some((code) => movementKeys[code] === movement) ? 1 : 0;
      const frame: InputFrame = { source, throttle: active('throttle'), brake: active('brake'),
        steering: active('left') - active('right') };
      const actions = queue;
      queue = [];
      return { frame, actions, issue: null };
    }
    const read = readGamepad();
    if (read.issue !== null) return fail(read.issue);
    const actions = queue;
    queue = [];
    if (gamepadEdges !== null) {
      if (read.reverse && !gamepadEdges.reverse) actions.push({ type: 'request-gear', gear: 'R' });
      if (read.drive && !gamepadEdges.drive) actions.push({ type: 'request-gear', gear: 'D' });
      if (read.parkingBrake && !gamepadEdges.parkingBrake) {
        actions.push({ type: 'toggle-parking-brake' });
      }
      for (const [pressed, was, indicator] of [
        [read.indicatorLeft, gamepadEdges.indicatorLeft, 'left'],
        [read.indicatorRight, gamepadEdges.indicatorRight, 'right'],
      ] as const) {
        if (pressed && !was) {
          indicatorIntent = indicatorIntent === indicator ? 'off' : indicator;
          actions.push({ type: 'set-indicator', indicator: indicatorIntent });
        }
      }
      if (read.wipers && !gamepadEdges.wipers) actions.push({ type: 'toggle-wipers' });
      if (read.pause && !gamepadEdges.pause) actions.push({ type: 'pause' });
      for (const name of read.switches) {
        if (!gamepadEdges.switches.has(name)) actions.push(COMBO_ACTIONS[name]);
      }
      if (read.mirror && !gamepadEdges.mirror) {
        if (read.deferMirror) mirrorPending = true;
        else pressMirrorButton();
      }
      if (mirrorPending && !read.mirror) {
        mirrorPending = false;
        pressMirrorButton();
      }
    }
    // A lamp button already held at a reset stays inert until released.
    if (gamepadEdges === null) {
      lampPress = read.headlights ? { ...LAMP_PRESS_IDLE, blocked: true } : LAMP_PRESS_IDLE;
    } else {
      const stepped = stepLampPress(lampPress, read.headlights, now() / 1000, read.holdForWipers);
      lampPress = stepped.state;
      if (stepped.action !== null) actions.push({ type: stepped.action });
    }
    const wasDpad = gamepadEdges?.dpad ?? [];
    const { combination } = read;
    let combinationUsed = false;
    DPAD.forEach(({ index, move }, i) => {
      if (read.dpad[i] !== true) {
        dpadSuppressed.delete(index);
        mirrorDpad.delete(index);
      } else if (combination !== null) {
        // While R3 or Menu is held the D-pad only combines: a fresh press does its action, and
        // every direction stays inert (no shift, no mirror tilt) until released.
        const fresh = gamepadEdges !== null && wasDpad[i] !== true && !dpadSuppressed.has(index);
        const name = combination[index];
        if (fresh && name !== undefined && !read.captured.has(name)) actions.push(COMBO_ACTIONS[name]);
        if (fresh) combinationUsed = true;
        mirrorDpad.delete(index);
        dpadSuppressed.add(index);
      } else if (mirrorSelected !== null) {
        // Only a fresh press tilts; one already held when the mirror was selected stays inert.
        const fresh = gamepadEdges !== null && wasDpad[i] !== true;
        if (mirrorDpad.has(index)) return;
        if (fresh && !dpadSuppressed.has(index)) mirrorDpad.add(index);
        else dpadSuppressed.add(index);
      } else if (gamepadEdges !== null && wasDpad[i] !== true && !dpadSuppressed.has(index)) {
        actions.push({ type: 'shift', move });
      }
    });
    // Y pressed while Menu is held combines too; it does not look back until it is pressed again.
    if (combination === VIEW_DIRECTIONS && read.chordY && gamepadEdges?.chordY === false) {
      if (!read.captured.has('reversingCamera')) actions.push(COMBO_ACTIONS.reversingCamera);
      if (read.chordLooksBack) glanceBlocked?.add('back');
      combinationUsed = true;
    }
    // Menu selects a mirror on release, unless a combination used it meanwhile.
    if (combinationUsed) mirrorPending = false;
    gamepadEdges = {
      reverse: read.reverse, drive: read.drive, parkingBrake: read.parkingBrake,
      indicatorLeft: read.indicatorLeft, indicatorRight: read.indicatorRight,
      wipers: read.wipers, pause: read.pause, mirror: read.mirror, dpad: read.dpad,
      switches: read.switches, chordY: read.chordY,
    };
    // Like recenter, a glance button already held at a reset stays inert until released.
    if (glanceBlocked === null) glanceBlocked = new Set(read.glances);
    for (const glance of glanceBlocked) if (!read.glances.includes(glance)) glanceBlocked.delete(glance);
    const blocked = glanceBlocked;
    const glances = read.glances.filter((glance) => !blocked.has(glance));
    // Latest pressed wins: keep still-held glances in press order, append new ones.
    lookOrder = lookOrder.filter((glance) => glances.includes(glance));
    for (const glance of glances) if (!lookOrder.includes(glance)) lookOrder.push(glance);
    let recenter = recenterHeld === false && read.recenter;
    if (read.deferRecenter) {
      // R3 recenters on release, unless it was used as the chord modifier meanwhile.
      if (recenter) recenterPending = true;
      if (combinationUsed) recenterPending = false;
      recenter = recenterPending && !read.recenter;
      if (!read.recenter) recenterPending = false;
    } else {
      recenterPending = false;
    }
    look = {
      glance: lookOrder[lookOrder.length - 1] ?? null,
      recenter,
      stickX: read.stickX,
      stickY: read.stickY,
    };
    recenterHeld = read.recenter;
    return { frame: read.frame, actions, issue: null };
  }

  function checkNeutral(): MessageKey | null {
    if (disposed) return 'controllerUnavailable';
    if (source === 'keyboard') {
      return held.size > 0 || suppressed.size > 0 ? 'keysNotReleased' : null;
    }
    const read = readGamepad();
    if (read.issue !== null) return read.issue;
    return read.frame.throttle > NEUTRAL_PEDAL || read.frame.brake > NEUTRAL_PEDAL
      ? 'pedalsNotReleased' : null;
  }

  return {
    poll,
    enqueue,
    selectSource(next, index) {
      if (disposed) return;
      source = next;
      gamepadIndex = index ?? 0;
      clearState();
    },
    setCalibration(value) {
      if (disposed) return;
      const valid = validateCalibration(value);
      calibration = valid;
      calibrationInvalid = valid === null;
      forgetPad();
    },
    clear() {
      if (!disposed) clearState();
    },
    checkNeutral,
    setMirrorAdjustAllowed(allowed) {
      if (disposed) return;
      mirrorAllowed = allowed;
      if (!allowed) {
        if (mirrorUnsettled) mirrorBlocked = true;
        deselectMirror();
      } else if (mirrorBlocked) {
        mirrorBlocked = false;
        selectNextMirror();
      }
      mirrorUnsettled = false;
    },
    mirrorInput() {
      const blocked = mirrorBlocked;
      mirrorBlocked = false;
      let yaw = 0;
      let pitch = 0;
      for (const code of mirrorHeld) {
        yaw += mirrorArrows[code]?.yaw ?? 0;
        pitch += mirrorArrows[code]?.pitch ?? 0;
      }
      for (const index of mirrorDpad) {
        const arrow = mirrorArrows[DPAD_ARROW[index] ?? ''];
        yaw += arrow?.yaw ?? 0;
        pitch += arrow?.pitch ?? 0;
      }
      return {
        selected: mirrorSelected,
        intent: { yaw: Math.sign(yaw) as -1 | 0 | 1, pitch: Math.sign(pitch) as -1 | 0 | 1 },
        blocked,
      };
    },
    lookInput() {
      return look;
    },
    activePad() {
      if (disposed || source !== 'gamepad') return null;
      try {
        const found = lookupPad();
        return found.issue === null ? found.pad : null;
      } catch {
        return null;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      resetLook();
      abort.abort();
      queue = [];
      held.clear();
      suppressed.clear();
      gamepadEdges = null;
      pendingIssue = null;
    },
  };
}
