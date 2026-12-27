// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ControllerCalibration } from '../contracts';
import { normalizePedal, normalizeSteering, validateCalibration } from './calibration';
import { createInputController, type InputController } from './controller';
import {
  calibrationForProfile, controllerProfiles, findControllerProfile, XBOX_BUTTONS,
} from './profiles';
import { testGamepad } from '../test/gamepad';

const wheel = { version: 3, deviceId: 'w', steeringAxis: 0, steeringLeft: -0.6,
  steeringCenter: 0.1, steeringRight: 0.9,
  throttle: { kind: 'axis', index: 1, released: 1, pressed: -1 },
  brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
  reverseButton: 4, driveButton: 5 } as const;

const combined: ControllerCalibration = { ...wheel,
  throttle: { kind: 'axis', index: 2, released: 0, pressed: 1 },
  brake: { kind: 'axis', index: 2, released: 0, pressed: -1 } };

describe('controller profiles', () => {
  it('provides valid device-bound profiles for the supported model list', () => {
    expect(controllerProfiles.map(({ id }) => id).sort()).toEqual([
      '8bitdo-ultimate-2c', 'logitech-g29', 'logitech-g920', 'logitech-g923',
      'thrustmaster-t300-rs-gt', 'xbox-series-x',
    ]);

    for (const { id } of controllerProfiles) {
      const calibration = calibrationForProfile(id, 'device-17');
      expect(calibration.deviceId).toBe('device-17');
      expect(validateCalibration(calibration)).toEqual(calibration);
    }

    for (const profile of controllerProfiles) {
      const calibration = calibrationForProfile(profile.id, 'd');
      if (profile.kind === 'gamepad') expect(calibration.lookStick).toEqual({ xAxis: 2, yAxis: 3 });
      else expect(calibration).not.toHaveProperty('lookStick');
      if (profile.kind === 'wheel') {
        for (const key of Object.keys(XBOX_BUTTONS)) expect(calibration).not.toHaveProperty(key);
      }
    }
    const first = calibrationForProfile('xbox-series-x', 'a');
    const second = calibrationForProfile('xbox-series-x', 'b');
    expect(first.lookStick).not.toBe(second.lookStick);

    expect(calibrationForProfile('xbox-series-x', 'xbox-pad').throttle)
      .toEqual({ kind: 'button', index: 7, released: 0, pressed: 1 });
    expect(calibrationForProfile('logitech-g29', 'wheel').brake)
      .toEqual({ kind: 'axis', index: 2, released: -1, pressed: 1 });
  });

  it('gamepad profiles bind the Xbox layout without R/D', () => {
    for (const id of ['xbox-series-x', '8bitdo-ultimate-2c'] as const) {
      const calibration = calibrationForProfile(id, 'pad');
      expect(calibration).toMatchObject(XBOX_BUTTONS);
      expect(calibration).not.toHaveProperty('reverseButton');
      expect(calibration).not.toHaveProperty('driveButton');
    }
    for (const id of ['logitech-g29', 'thrustmaster-t300-rs-gt'] as const) {
      const calibration = calibrationForProfile(id, 'wheel');
      expect(calibration).toMatchObject({ reverseButton: 4, driveButton: 5 });
      for (const key of Object.keys(XBOX_BUTTONS)) expect(calibration).not.toHaveProperty(key);
    }
  });

  it('matches named gamepads only with the standard mapping', () => {
    expect(findControllerProfile({
      id: 'Xbox Wireless Controller Series X', mapping: 'standard',
    })?.id).toBe('xbox-series-x');
    expect(findControllerProfile({
      id: '8BitDo Ultimate 2C Wireless Controller', mapping: 'standard',
    })?.id).toBe('8bitdo-ultimate-2c');
    expect(findControllerProfile({
      id: 'Xbox Wireless Controller Series X', mapping: '',
    })).toBeNull();
    expect(findControllerProfile({ id: 'Unknown standard pad', mapping: 'standard' }))
      .toBeNull();
  });

  it('matches candidate wheels by exact model token without adjacent models', () => {
    expect(findControllerProfile({
      id: 'Logitech G29 Driving Force Racing Wheel', mapping: '',
    })?.id).toBe('logitech-g29');
    expect(findControllerProfile({
      id: 'Thrustmaster T300 RS GT', mapping: '',
    })?.id).toBe('thrustmaster-t300-rs-gt');
    expect(findControllerProfile({ id: 'Logitech G27 Racing Wheel', mapping: '' }))
      .toBeNull();
    expect(findControllerProfile({ id: 'Logitech G290 Racing Wheel', mapping: '' }))
      .toBeNull();
    expect(findControllerProfile({ id: 'Logitech G9230 Racing Wheel', mapping: '' }))
      .toBeNull();
  });
});

describe('calibration', () => {
  it('maps inverted axis pedals and asymmetric steering', () => {
    expect(normalizePedal(1, wheel.throttle)).toBe(0);
    expect(normalizePedal(-1, wheel.throttle)).toBe(1);
    expect(normalizePedal(0, wheel.throttle)).toBeCloseTo(0.5, 6);
    expect(normalizeSteering(-0.25, wheel)).toBeCloseTo(0.4898, 3);
    expect(normalizeSteering(0.1, wheel)).toBe(0);
    expect(normalizeSteering(0.5, wheel)).toBeCloseTo(-0.4898, 3);
    expect(normalizeSteering(-0.6, wheel)).toBeCloseTo(1, 6);
    expect(normalizeSteering(0.1 + 0.7 * 0.015, wheel)).toBe(0);
  });

  it('handles either raw ordering of the steering endpoints', () => {
    const flipped = { ...wheel, steeringLeft: 0.9, steeringRight: -0.6 };
    expect(normalizeSteering(0.5, flipped)).toBeCloseTo(0.4898, 3);
    expect(normalizeSteering(-0.25, flipped)).toBeCloseTo(-0.4898, 3);
  });

  it('rejects unsafe samples visibly', () => {
    expect(() => normalizePedal(Number.NaN, wheel.brake)).toThrow(RangeError);
    expect(() => normalizePedal(Infinity, wheel.brake)).toThrow(RangeError);
    expect(() => normalizePedal(1.01, wheel.brake)).toThrow(RangeError);
    expect(() => normalizeSteering(1.5, wheel)).toThrow(RangeError);
    expect(() => normalizeSteering(Number.NaN, wheel)).toThrow(RangeError);
  });

  it('accepts a valid calibration and a shared-axis combined-pedal layout', () => {
    expect(validateCalibration(wheel)).toEqual(wheel);
    expect(validateCalibration(combined)).toEqual(combined);
    expect(validateCalibration(JSON.parse(JSON.stringify(wheel)))).toEqual(wheel);
  });

  it('upgrades a stored v1 entry to v2 with no look fields', () => {
    const upgraded = validateCalibration({ ...wheel, version: 1 });
    expect(upgraded).toEqual(wheel);
    expect(upgraded).not.toHaveProperty('lookStick');
    expect(upgraded).not.toHaveProperty('lookLeftButton');
  });

  it('keeps valid look buttons and stick', () => {
    const look = { ...wheel, lookLeftButton: 8, lookRightButton: 9, lookBackButton: 10,
      recenterButton: 11, lookStick: { xAxis: 3, yAxis: 4 } };
    expect(validateCalibration(look)).toEqual(look);
  });

  it('drops conflicting look buttons individually and keeps the calibration', () => {
    const base = { ...wheel, lookStick: undefined };
    expect(validateCalibration({ ...base, lookLeftButton: 0 })).toEqual(wheel);
    expect(validateCalibration({ ...base, lookLeftButton: 4, lookRightButton: 5 })).toEqual(wheel);
    expect(validateCalibration({ ...base, lookBackButton: 64, recenterButton: 1.5 })).toEqual(wheel);
    expect(validateCalibration({ ...base, lookLeftButton: 8, lookRightButton: 8,
      lookBackButton: 8, recenterButton: 9 }))
      .toEqual({ ...wheel, lookLeftButton: 8, recenterButton: 9 });
  });

  it('keeps valid seatbelt, hazard and ignition buttons and drops clashing ones (#100)', () => {
    const switches = { ...wheel, seatbeltButton: 8, hazardButton: 9, ignitionButton: 10 };
    expect(validateCalibration(switches)).toEqual(switches);
    expect(validateCalibration(JSON.parse(JSON.stringify(switches)))).toEqual(switches);
    // A duplicate index, a taken index (R/D, A) and a non-index are dropped one by one.
    expect(validateCalibration({ ...wheel, seatbeltButton: 8, hazardButton: 8, ignitionButton: 4 }))
      .toEqual({ ...wheel, seatbeltButton: 8 });
    expect(validateCalibration({ ...wheel, hazardButton: 0, ignitionButton: 1.5 })).toEqual(wheel);
    // Records saved before the switches existed stay valid and unchanged.
    expect(validateCalibration(wheel)).toEqual(wheel);
    expect(validateCalibration(wheel)).not.toHaveProperty('seatbeltButton');
  });

  it('keeps valid confirm and view buttons and drops clashing ones (#141)', () => {
    const base = calibrationForProfile('logitech-g29', 'w');
    const captured = { acknowledgeButton: 8, cameraViewButton: 9, camera360Button: 10, trajectoryButton: 11, sensorsButton: 12 };
    expect(validateCalibration({ ...base, ...captured })).toEqual({ ...base, ...captured });
    const clash = validateCalibration({ ...base, ...captured, ignitionButton: 8, sensorsButton: 9, camera360Button: -1 });
    expect(clash).toMatchObject({ ignitionButton: 8, cameraViewButton: 9, trajectoryButton: 11 });
    for (const key of ['acknowledgeButton', 'sensorsButton', 'camera360Button']) expect(clash).not.toHaveProperty(key);
  });

  it('leaves an older setup its buttons when the reversing camera claims one of them (#164)', () => {
    const base = calibrationForProfile('logitech-g29', 'w');
    expect(validateCalibration({ ...base, sensorsButton: 12, reversingCameraButton: 13 })).toMatchObject({ reversingCameraButton: 13 });
    const clash = validateCalibration({ ...base, sensorsButton: 12, reversingCameraButton: 12 });
    expect(clash).toMatchObject({ sensorsButton: 12 });
    expect(clash).not.toHaveProperty('reversingCameraButton');
  });

  it('a record saved before the confirm and view buttons loads unchanged (#141)', () => {
    for (const id of ['xbox-series-x', 'logitech-g29'] as const) {
      const saved = JSON.parse(JSON.stringify({ ...calibrationForProfile(id, 'old'), wipersButton: 16, seatbeltButton: 17 }));
      expect(validateCalibration(saved)).toEqual(saved);
    }
  });

  it('drops look buttons that clash with button-kind pedals', () => {
    expect(validateCalibration({ ...wheel, lookLeftButton: 6, lookRightButton: 8 }))
      .toEqual({ ...wheel, lookRightButton: 8 });
  });

  it('drops a conflicting look stick and keeps the calibration', () => {
    const base = { ...wheel, brake: { kind: 'axis', index: 2, released: -1, pressed: 1 } } as const;
    const withStick = (lookStick: unknown) => validateCalibration({ ...base, lookStick });
    expect(withStick({ xAxis: 3, yAxis: 4 })).toEqual({ ...base, lookStick: { xAxis: 3, yAxis: 4 } });
    for (const stick of [{ xAxis: 0, yAxis: 3 }, { xAxis: 3, yAxis: 0 }, { xAxis: 2, yAxis: 3 },
      { xAxis: 3, yAxis: 2 }, { xAxis: 3, yAxis: 3 }, { xAxis: 64, yAxis: 3 },
      { xAxis: 3, yAxis: 1.5 }, { xAxis: 3 }, 'x']) {
      expect(withStick(stick)).toEqual(base);
    }
    // button-kind pedals do not occupy axes
    expect(validateCalibration({ ...wheel, lookStick: { xAxis: 2, yAxis: 6 } }))
      .toEqual({ ...wheel, lookStick: { xAxis: 2, yAxis: 6 } });
    expect(validateCalibration({ ...wheel, lookStick: { xAxis: 1, yAxis: 3 } })).toEqual(wheel);
  });

  const bad: [string, unknown][] = [
    ['null', null], ['string', 'x'], ['array', []], ['empty object', {}],
    ['wrong version', { ...wheel, version: 4 }],
    ['numeric device id', { ...wheel, deviceId: 7 }],
    ['empty device id', { ...wheel, deviceId: '' }],
    ['missing brake', { ...wheel, brake: undefined }],
    ['centre at endpoint', { ...wheel, steeringCenter: -0.6 }],
    ['centre outside span', { ...wheel, steeringCenter: 0.95 }],
    ['NaN endpoint', { ...wheel, steeringRight: Number.NaN }],
    ['endpoint above 1', { ...wheel, steeringRight: 1.2 }],
    ['string endpoint', { ...wheel, steeringLeft: '-0.6' }],
    ['fractional steering axis', { ...wheel, steeringAxis: 1.5 }],
    ['negative axis', { ...wheel, steeringAxis: -1 }],
    ['axis 64', { ...wheel, steeringAxis: 64 }],
    ['same reverse and drive', { ...wheel, driveButton: 4 }],
    ['button 64', { ...wheel, reverseButton: 64 }],
    ['unknown pedal kind', { ...wheel, brake: { ...wheel.brake, kind: 'pad' } }],
    ['pedal span too small', { ...wheel, brake: { ...wheel.brake, pressed: 0.05 } }],
    ['pedal pin out of range', { ...wheel, throttle: { ...wheel.throttle, pressed: -1.5 } }],
    ['button pedal below 0', { ...wheel, brake: { ...wheel.brake, released: -0.5 } }],
    ['pedal index fractional', { ...wheel, brake: { ...wheel.brake, index: 6.5 } }],
  ];
  it.each(bad)('rejects malformed calibration: %s', (_name, value) => {
    expect(validateCalibration(value)).toBeNull();
  });

  it('upgrades v2 to v3 keeping R/D', () => {
    const result = validateCalibration({ ...wheel, version: 2 });
    expect(result).toEqual({ ...wheel });
    expect(result?.version).toBe(3);
  });

  it('accepts v3 without R/D and rejects only one of the pair', () => {
    const { reverseButton: _r, driveButton: _d, ...bare } = wheel;
    expect(validateCalibration(bare)).toEqual(bare);
    expect(validateCalibration({ ...bare, reverseButton: 4 })).toBeNull();
    expect(validateCalibration({ ...bare, driveButton: 5 })).toBeNull();
    expect(validateCalibration({ ...bare, reverseButton: 4, driveButton: 4 })).toBeNull();
  });

  it('keeps the optional buttons and drops later clashes in priority order', () => {
    const result = validateCalibration({ ...wheel, indicatorLeftButton: 2, lookLeftButton: 2,
      pauseButton: 0, mirrorButton: 9, indicatorRightButton: 5, headlightsButton: 7,
      wipersButton: 7 });
    expect(result?.indicatorLeftButton).toBe(2);
    expect(result).not.toHaveProperty('lookLeftButton');
    expect(result).not.toHaveProperty('pauseButton');
    expect(result).not.toHaveProperty('indicatorRightButton');
    expect(result?.mirrorButton).toBe(9);
    expect(result?.headlightsButton).toBe(7);
    expect(result).not.toHaveProperty('wipersButton');
  });

  const legacyPad = (deviceId: string, extra: Record<string, unknown> = {}) => ({
    version: 2, deviceId, steeringAxis: 0, steeringLeft: -1, steeringCenter: 0,
    steeringRight: 1,
    throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
    brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
    reverseButton: 4, driveButton: 5, ...extra });
  const XBOX_ID = 'Xbox Wireless Controller (Series X) (STANDARD GAMEPAD Vendor: 045e)';

  it('migrates old Xbox defaults', () => {
    const result = validateCalibration(legacyPad(XBOX_ID));
    expect(result?.version).toBe(3);
    expect(result).not.toHaveProperty('reverseButton');
    expect(result).not.toHaveProperty('driveButton');
    expect(result).toMatchObject(XBOX_BUTTONS);
  });

  it('migrates 8BitDo Ultimate 2C defaults the same way', () => {
    const result = validateCalibration(
      legacyPad('8BitDo Ultimate 2C Wireless Controller (STANDARD GAMEPAD)'));
    expect(result).not.toHaveProperty('reverseButton');
    expect(result).toMatchObject(XBOX_BUTTONS);
  });

  it('migration keeps captured look buttons and skips taken defaults', () => {
    const result = validateCalibration(legacyPad(XBOX_ID, { lookLeftButton: 3 }));
    expect(result?.lookLeftButton).toBe(3);
    expect(result).not.toHaveProperty('lookBackButton');
    expect(result).toMatchObject({ lookRightButton: 1, indicatorLeftButton: 4,
      indicatorRightButton: 5, pauseButton: 8, mirrorButton: 9, recenterButton: 11 });
  });

  it('does not migrate unknown pads or non-default R/D', () => {
    const generic = validateCalibration(legacyPad('Generic USB pad'));
    expect(generic).toMatchObject({ reverseButton: 4, driveButton: 5 });
    expect(generic).not.toHaveProperty('pauseButton');
    const custom = validateCalibration(legacyPad(XBOX_ID, { reverseButton: 2, driveButton: 3 }));
    expect(custom).toMatchObject({ reverseButton: 2, driveButton: 3 });
    expect(custom).not.toHaveProperty('pauseButton');
  });

  it('never migrates axis-pedal records', () => {
    const result = validateCalibration(legacyPad(XBOX_ID, {
      throttle: { kind: 'axis', index: 1, released: -1, pressed: 1 },
      brake: { kind: 'axis', index: 2, released: -1, pressed: 1 } }));
    expect(result).toMatchObject({ reverseButton: 4, driveButton: 5 });
    expect(result).not.toHaveProperty('pauseButton');
  });
});

interface World { pads: (Gamepad | null)[] }
const targets: HTMLElement[] = [];
let controllers: InputController[] = [];

function makePad(over: { id?: string; connected?: boolean; axes?: number[];
  buttons?: number[]; index?: number; mapping?: GamepadMappingType } = {}): Gamepad {
  const axes = over.axes ?? [0.1, 1, 0, 0];
  const buttons = (over.buttons ?? [0, 0, 0, 0, 0, 0, 0, 0]).map((value) =>
    ({ value, pressed: value > 0.5, touched: value > 0 }));
  return { ...testGamepad(), id: over.id ?? 'w', index: over.index ?? 0,
    connected: over.connected ?? true, axes, buttons, mapping: over.mapping ?? '' };
}

function setup(pad: Gamepad | null = makePad()) {
  const target = document.createElement('div');
  target.tabIndex = 0;
  const field = document.createElement('input');
  target.append(field);
  document.body.append(target);
  targets.push(target);
  target.focus();
  const world: World = { pads: [pad] };
  const getGamepads = vi.fn((): (Gamepad | null)[] => world.pads);
  const controller = createInputController(target, getGamepads);
  controllers.push(controller);
  return { target, field, world, getGamepads, controller };
}

function key(el: EventTarget, type: 'keydown' | 'keyup', code: string,
  init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event;
}

function gamepadController(pad: Gamepad | null = makePad()) {
  const ctx = setup(pad);
  ctx.controller.selectSource('gamepad', 0);
  ctx.controller.setCalibration(wheel);
  return ctx;
}

afterEach(() => {
  controllers.forEach((c) => c.dispose());
  controllers = [];
  targets.splice(0).forEach((t) => t.remove());
});

describe('keyboard source', () => {
  it('cancels steering and reports a normalized frame without querying gamepads', () => {
    const { target, controller, getGamepads } = setup();
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'KeyA');
    key(target, 'keydown', 'KeyD');
    expect(controller.poll()).toEqual({
      frame: { source: 'keyboard', throttle: 1, brake: 0, steering: 0 },
      actions: [], issue: null });
    key(target, 'keyup', 'KeyD');
    key(target, 'keyup', 'KeyW');
    key(target, 'keydown', 'KeyS');
    expect(controller.poll().frame).toEqual(
      { source: 'keyboard', throttle: 0, brake: 1, steering: 1 });
    expect(getGamepads).not.toHaveBeenCalled();
  });

  it('emits one toggle for held Space, shift moves and prevents default only for driving keys', () => {
    const { target, controller } = setup();
    expect(key(target, 'keydown', 'Space').defaultPrevented).toBe(true);
    key(target, 'keydown', 'Space', { repeat: true });
    expect(key(target, 'keydown', 'ArrowRight').defaultPrevented).toBe(true);
    expect(key(target, 'keydown', 'KeyZ').defaultPrevented).toBe(false);
    expect(key(target, 'keydown', 'Escape').defaultPrevented).toBe(false);
    expect(controller.poll().actions).toEqual([
      { type: 'toggle-parking-brake' }, { type: 'shift', move: 'right' }]);
    expect(controller.poll().actions).toEqual([]);
  });

  it('maps arrows to shift moves and never to driving', () => {
    const { target, controller } = setup();
    const moves = [['ArrowRight', 'right'], ['ArrowDown', 'down'], ['ArrowUp', 'up'],
      ['ArrowLeft', 'left']] as const;
    for (const [code, move] of moves) {
      expect(key(target, 'keydown', code).defaultPrevented).toBe(true);
      expect(controller.poll()).toEqual({
        frame: { source: 'keyboard', throttle: 0, brake: 0, steering: 0 },
        actions: [{ type: 'shift', move }], issue: null });
    }
    // All four still held: still no driving and no further shifts.
    expect(controller.poll()).toEqual({
      frame: { source: 'keyboard', throttle: 0, brake: 0, steering: 0 },
      actions: [], issue: null });
  });

  it('drives only with WASD', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyW');
    expect(controller.poll().frame).toEqual(
      { source: 'keyboard', throttle: 1, brake: 0, steering: 0 });
    key(target, 'keyup', 'KeyW');
    key(target, 'keydown', 'KeyS');
    expect(controller.poll().frame).toEqual(
      { source: 'keyboard', throttle: 0, brake: 1, steering: 0 });
    key(target, 'keyup', 'KeyS');
    key(target, 'keydown', 'KeyA');
    expect(controller.poll().frame).toEqual(
      { source: 'keyboard', throttle: 0, brake: 0, steering: 1 });
    key(target, 'keyup', 'KeyA');
    key(target, 'keydown', 'KeyD');
    expect(controller.poll().frame).toEqual(
      { source: 'keyboard', throttle: 0, brake: 0, steering: -1 });
  });

  it('emits one shift per physical press', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'ArrowDown');
    expect(key(target, 'keydown', 'ArrowDown', { repeat: true }).defaultPrevented).toBe(true);
    expect(controller.poll().actions).toEqual([{ type: 'shift', move: 'down' }]);
    key(target, 'keydown', 'ArrowDown', { repeat: true });
    expect(controller.poll().actions).toEqual([]);
    key(target, 'keyup', 'ArrowDown');
    key(target, 'keydown', 'ArrowDown');
    expect(controller.poll().actions).toEqual([{ type: 'shift', move: 'down' }]);
  });

  it('leaves Digit1-4 inert', () => {
    const { target, controller } = setup();
    for (const code of ['Digit1', 'Digit2', 'Digit3', 'Digit4']) {
      expect(key(target, 'keydown', code).defaultPrevented).toBe(false);
    }
    expect(controller.poll().actions).toEqual([]);
  });

  it('carries the desired indicator from internal intent', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyQ');
    key(target, 'keyup', 'KeyQ');
    key(target, 'keydown', 'KeyQ');
    key(target, 'keyup', 'KeyQ');
    key(target, 'keydown', 'KeyQ');
    key(target, 'keydown', 'KeyE');
    expect(controller.poll().actions).toEqual([
      { type: 'set-indicator', indicator: 'left' },
      { type: 'set-indicator', indicator: 'off' },
      { type: 'set-indicator', indicator: 'left' },
      { type: 'set-indicator', indicator: 'right' }]);
    controller.enqueue({ type: 'set-indicator', indicator: 'right' });
    key(target, 'keydown', 'KeyE');
    expect(controller.poll().actions).toEqual([
      { type: 'set-indicator', indicator: 'right' },
      { type: 'set-indicator', indicator: 'off' }]);
  });

  it('keeps indicator intent across clear()', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyQ');
    controller.clear();
    key(target, 'keydown', 'KeyQ');
    expect(controller.poll().actions).toEqual([{ type: 'set-indicator', indicator: 'off' }]);
  });

  it('ignores editable targets and modified shortcuts', () => {
    const { target, field, controller } = setup();
    const typed = key(field, 'keydown', 'KeyW');
    expect(typed.defaultPrevented).toBe(false);
    key(field, 'keydown', 'Space');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    target.append(editable);
    key(editable, 'keydown', 'KeyW');
    expect(key(target, 'keydown', 'KeyW', { ctrlKey: true }).defaultPrevented).toBe(false);
    key(target, 'keydown', 'ArrowRight', { metaKey: true });
    key(target, 'keydown', 'KeyQ', { altKey: true });
    expect(controller.poll()).toEqual({
      frame: { source: 'keyboard', throttle: 0, brake: 0, steering: 0 },
      actions: [], issue: null });
  });

  it('releases a tracked key even if its keyup carries a modifier or is typed in a field', () => {
    const { target, field, controller } = setup();
    key(target, 'keydown', 'KeyW');
    key(target, 'keyup', 'KeyW', { ctrlKey: true });
    expect(controller.poll().frame.throttle).toBe(0);
    expect(controller.checkNeutral()).toBeNull();
    key(target, 'keydown', 'KeyS');
    key(field, 'keyup', 'KeyS');
    expect(controller.checkNeutral()).toBeNull();
  });

  it('reports focus loss without a frame when the canvas is not focused', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyW');
    target.blur();
    target.dispatchEvent(new Event('blur'));
    expect(controller.poll()).toEqual({
      frame: { source: 'keyboard', throttle: 0, brake: 0, steering: 0 },
      actions: [], issue: 'keyboardFocusLost' });
    const bare = document.createElement('div');
    bare.tabIndex = 0;
    document.body.append(bare);
    targets.push(bare);
    const own = createInputController(bare, () => []);
    controllers.push(own);
    expect(own.poll().issue).toBe('keyboardFocusLost');
  });

  it('suppresses a key held across blur until release or a fresh press', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyW');
    controller.enqueue({ type: 'help' });
    target.dispatchEvent(new Event('blur'));
    target.focus();
    expect(controller.poll().issue).toBe('keyboardFocusLost');
    expect(controller.poll()).toEqual({
      frame: { source: 'keyboard', throttle: 0, brake: 0, steering: 0 },
      actions: [], issue: null });
    key(target, 'keydown', 'KeyW', { repeat: true });
    expect(controller.poll().frame.throttle).toBe(0);
    expect(controller.checkNeutral()).toBe('keysNotReleased');
    key(target, 'keyup', 'KeyW');
    expect(controller.checkNeutral()).toBeNull();

    key(target, 'keydown', 'KeyW');
    target.dispatchEvent(new Event('blur'));
    target.focus();
    expect(controller.checkNeutral()).toBe('keysNotReleased');
    expect(controller.poll().issue).toBe('keyboardFocusLost');
    key(target, 'keydown', 'KeyW');
    expect(controller.poll().frame.throttle).toBe(1);
  });

  it('neutralizes a suppressed key released while another DOM control or the document has focus', () => {
    const { target, controller } = setup();
    const resume = document.createElement('button');
    document.body.append(resume);
    targets.push(resume);
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'KeyS');
    key(target, 'keydown', 'KeyA');
    target.dispatchEvent(new Event('blur'));
    resume.focus();
    expect(controller.poll().issue).toBe('keyboardFocusLost');
    expect(controller.checkNeutral()).toBe('keysNotReleased');
    expect(key(resume, 'keyup', 'KeyW').defaultPrevented).toBe(false);
    key(document, 'keyup', 'KeyS', { shiftKey: true });
    expect(controller.checkNeutral()).toBe('keysNotReleased');
    key(resume, 'keyup', 'KeyA', { ctrlKey: true });
    expect(controller.checkNeutral()).toBeNull();
  });

  it('never activates driving from keys pressed outside the canvas', () => {
    const { controller } = setup();
    const resume = document.createElement('button');
    document.body.append(resume);
    targets.push(resume);
    expect(key(resume, 'keydown', 'KeyW').defaultPrevented).toBe(false);
    key(resume, 'keydown', 'Space');
    resume.dispatchEvent(new Event('blur'));
    expect(controller.checkNeutral()).toBeNull();
    expect(controller.poll().actions).toEqual([]);
  });

  it('recovers a key released outside the window without replaying held-key repeats', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyW');
    target.dispatchEvent(new Event('blur'));
    controller.clear();
    window.dispatchEvent(new Event('blur'));
    expect(controller.checkNeutral()).toBe('keysNotReleased');
    window.dispatchEvent(new Event('focus'));
    expect(controller.checkNeutral()).toBeNull();
    key(target, 'keydown', 'KeyW', { repeat: true });
    expect(controller.poll()).toEqual({
      frame: { source: 'keyboard', throttle: 0, brake: 0, steering: 0 },
      actions: [], issue: null });
    key(target, 'keydown', 'KeyW');
    expect(controller.poll().frame.throttle).toBe(1);
  });

  it('does not clear suppression in clear() and drops the queue', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyS');
    controller.enqueue({ type: 'toggle-parking-brake' });
    controller.clear();
    controller.clear();
    expect(controller.checkNeutral()).toBe('keysNotReleased');
    expect(controller.poll()).toEqual({
      frame: { source: 'keyboard', throttle: 0, brake: 0, steering: 0 },
      actions: [], issue: null });
    key(target, 'keyup', 'KeyS');
    expect(controller.checkNeutral()).toBeNull();
  });

  it('does not let a reset queue repeat old actions', () => {
    const { controller } = setup();
    controller.enqueue({ type: 'request-gear', gear: 'D' });
    controller.clear();
    expect(controller.poll().actions).toEqual([]);
  });
});

describe('shared discrete learner controls', () => {
  it('emits one acknowledge-step per non-repeat F press in keyboard mode', () => {
    const { target, controller } = setup();
    expect(key(target, 'keydown', 'KeyF').defaultPrevented).toBe(true);
    key(target, 'keydown', 'KeyF', { repeat: true });
    expect(controller.poll().actions).toEqual([{ type: 'acknowledge-step' }]);
    expect(controller.poll().actions).toEqual([]);
  });

  it('maps L to headlights and K to wipers, ignoring repeats', () => {
    const { target, controller } = setup();
    expect(key(target, 'keydown', 'KeyL').defaultPrevented).toBe(true);
    key(target, 'keydown', 'KeyL', { repeat: true });
    key(target, 'keydown', 'KeyK');
    key(target, 'keydown', 'KeyK', { repeat: true });
    expect(controller.poll().actions).toEqual([
      { type: 'toggle-headlights' }, { type: 'toggle-wipers' }]);
    expect(controller.poll().actions).toEqual([]);
  });

  it('maps B to seatbelt, H to hazard and I to ignition, ignoring repeats and text fields', () => {
    const { target, field, controller } = setup();
    expect(key(target, 'keydown', 'KeyB').defaultPrevented).toBe(true);
    key(target, 'keydown', 'KeyB', { repeat: true });
    key(target, 'keydown', 'KeyH');
    key(target, 'keydown', 'KeyH', { repeat: true });
    key(target, 'keydown', 'KeyI');
    key(target, 'keydown', 'KeyI', { repeat: true });
    for (const code of ['KeyB', 'KeyH', 'KeyI']) key(field, 'keydown', code);
    expect(controller.poll().actions).toEqual([
      { type: 'toggle-seatbelt' }, { type: 'toggle-hazard' }, { type: 'toggle-ignition' }]);
    expect(controller.poll().actions).toEqual([]);
  });

  it('accepts F, ArrowUp, Space and E in calibrated gamepad mode without keyboard movement', () => {
    const { target, controller, world } = gamepadController();
    world.pads = [makePad({ axes: [-0.25, 0, 0, 0] })];
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'KeyF');
    key(target, 'keydown', 'ArrowUp');
    key(target, 'keydown', 'Space');
    key(target, 'keydown', 'KeyE');
    const poll = controller.poll();
    expect(poll.actions).toEqual([
      { type: 'acknowledge-step' }, { type: 'shift', move: 'up' },
      { type: 'toggle-parking-brake' }, { type: 'set-indicator', indicator: 'right' }]);
    expect(poll.frame.source).toBe('gamepad');
    expect(poll.frame.throttle).toBeCloseTo(0.5, 6);
    expect(poll.frame.steering).toBeCloseTo(0.4898, 3);
  });

  it('shifts from arrows in calibrated gamepad mode too', () => {
    const { target, controller } = gamepadController();
    expect(key(target, 'keydown', 'ArrowRight').defaultPrevented).toBe(true);
    key(target, 'keydown', 'ArrowRight', { repeat: true });
    key(target, 'keydown', 'ArrowLeft');
    const poll = controller.poll();
    expect(poll.actions).toEqual([
      { type: 'shift', move: 'right' }, { type: 'shift', move: 'left' }]);
    expect(poll.frame).toEqual({ source: 'gamepad', throttle: 0, brake: 0, steering: 0 });
  });

  it.each(['keyboard', 'gamepad'] as const)(
    'ignores modified, repeated, editable and unfocused discrete keys in %s mode', (mode) => {
      const { target, field, controller } = mode === 'keyboard' ? setup() : gamepadController();
      key(target, 'keydown', 'KeyF', { ctrlKey: true });
      key(target, 'keydown', 'ArrowUp', { ctrlKey: true });
      key(target, 'keydown', 'ArrowRight', { repeat: true });
      key(field, 'keydown', 'KeyF');
      key(field, 'keydown', 'KeyE');
      key(field, 'keydown', 'ArrowDown');
      field.focus();
      key(target, 'keydown', 'KeyF');
      key(target, 'keydown', 'ArrowLeft');
      key(target, 'keydown', 'Space');
      target.focus();
      expect(controller.poll().actions).toEqual([]);
    });
});

describe('gamepad source', () => {
  it('reads only the selected calibrated pad and ignores keyboard', () => {
    const { target, controller, world, getGamepads } = gamepadController();
    world.pads = [makePad({ axes: [-0.25, 0, 0, 0], buttons: [0, 0, 0, 0, 0, 0, 0.5, 0] }),
      makePad({ id: 'other' })];
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'KeyQ');
    const poll = controller.poll();
    expect(getGamepads).toHaveBeenCalledTimes(1);
    expect(poll.issue).toBeNull();
    expect(poll.actions).toEqual([{ type: 'set-indicator', indicator: 'left' }]);
    expect(poll.frame.source).toBe('gamepad');
    expect(poll.frame.steering).toBeCloseTo(0.4898, 3);
    expect(poll.frame.throttle).toBeCloseTo(0.5, 6);
    expect(poll.frame.brake).toBe(0.5);
  });

  it('toggles the parking brake on a gamepad button press edge', () => {
    const { controller, world } = gamepadController();
    world.pads = [makePad()];
    expect(controller.poll().actions).toEqual([]);
    world.pads = [makePad({ buttons: [1, 0, 0, 0, 0, 0, 0, 0] })];
    expect(controller.poll().actions).toEqual([{ type: 'toggle-parking-brake' }]);
    expect(controller.poll().actions).toEqual([]);
    world.pads = [makePad()];
    controller.poll();
    world.pads = [makePad({ buttons: [1, 0, 0, 0, 0, 0, 0, 0] })];
    expect(controller.poll().actions).toEqual([{ type: 'toggle-parking-brake' }]);
  });

  it('keeps gamepad state when the canvas blurs to a HUD control', () => {
    const { target, controller } = gamepadController();
    controller.enqueue({ type: 'toggle-parking-brake' });
    target.dispatchEvent(new Event('blur'));
    document.body.focus();
    expect(controller.poll()).toEqual({
      frame: { source: 'gamepad', throttle: 0, brake: 0, steering: 0 },
      actions: [{ type: 'toggle-parking-brake' }], issue: null });
  });

  const zero = { source: 'gamepad', throttle: 0, brake: 0, steering: 0 };
  it('requires setup before any read', () => {
    const { controller, getGamepads } = setup();
    controller.selectSource('gamepad', 0);
    expect(controller.poll()).toEqual({ frame: zero, actions: [], issue: 'controllerNeedsSetup' });
    expect(controller.checkNeutral()).toBe('controllerNeedsSetup');
    expect(getGamepads).not.toHaveBeenCalled();
  });

  it('reports an invalid calibration instead of driving', () => {
    const { controller } = setup();
    controller.selectSource('gamepad', 0);
    controller.setCalibration({ ...wheel, driveButton: 4 });
    expect(controller.poll().issue).toBe('invalidCalibration');
  });

  it.each([-1, 1.5, 64, Number.NaN])('treats gamepad index %s as invalid', (index) => {
    const { controller, getGamepads } = setup();
    controller.selectSource('gamepad', index);
    controller.setCalibration(wheel);
    expect(controller.poll()).toEqual({ frame: zero, actions: [], issue: 'controllerInvalid' });
    expect(getGamepads).not.toHaveBeenCalled();
  });

  it('maps each failure to its specific issue with zero frame and no keyboard fallback', () => {
    const { target, controller, world, getGamepads } = gamepadController();
    key(target, 'keydown', 'KeyW');
    const cases: [string, () => void, string][] = [
      ['absent', () => { world.pads = []; }, 'controllerDisconnected'],
      ['null slot', () => { world.pads = [null]; }, 'controllerDisconnected'],
      ['disconnected', () => { world.pads = [makePad({ connected: false })]; },
        'controllerDisconnected'],
      ['replaced', () => { world.pads = [makePad({ id: 'other' })]; }, 'controllerReplaced'],
      ['wrong slot, same id', () => { world.pads = [null, makePad({ index: 1 })]; },
        'controllerDisconnected'],
      ['provider throws', () => { getGamepads.mockImplementationOnce(() => { throw new Error('x'); }); },
        'controllerUnavailable'],
      ['NaN steering', () => { world.pads = [makePad({ axes: [Number.NaN, 1] })]; },
        'controllerInvalid'],
      ['Infinity button', () => { world.pads = [makePad({ buttons: [0, 0, 0, 0, 0, 0, Infinity, 0] })]; },
        'controllerInvalid'],
      ['out-of-range axis', () => { world.pads = [makePad({ axes: [0.1, 1.5] })]; },
        'controllerInvalid'],
      ['missing steering axis', () => { world.pads = [makePad({ axes: [] })]; },
        'controllerControlsMissing'],
      ['missing pedal axis', () => { world.pads = [makePad({ axes: [0.1] })]; },
        'controllerControlsMissing'],
      ['missing brake button', () => { world.pads = [makePad({ buttons: [0, 0, 0] })]; },
        'controllerControlsMissing'],
      ['short button list', () => { world.pads = [makePad({ buttons: [0, 0, 0, 0, 0] })]; },
        'controllerControlsMissing'],
    ];
    for (const [name, arrange, issue] of cases) {
      world.pads = [makePad()];
      arrange();
      controller.enqueue({ type: 'help' });
      expect(controller.poll(), name).toEqual({ frame: zero, actions: [], issue });
      world.pads = [makePad()];
      expect(controller.poll(), name).toMatchObject({ issue: null });
    }
  });

  it('reports pad faults from checkNeutral', () => {
    const { controller, world } = gamepadController();
    world.pads = [];
    expect(controller.checkNeutral()).toBe('controllerDisconnected');
    world.pads = [makePad({ id: 'z' })];
    expect(controller.checkNeutral()).toBe('controllerReplaced');
    world.pads = [makePad({ axes: [Number.NaN, 1] })];
    expect(controller.checkNeutral()).toBe('controllerInvalid');
  });

  it('checkNeutral reads live pedals, with 0.02 still neutral', () => {
    const { controller, world } = gamepadController();
    world.pads = [makePad({ buttons: [0, 0, 0, 0, 0, 0, 0.03, 0] })];
    expect(controller.checkNeutral()).toBe('pedalsNotReleased');
    world.pads = [makePad({ buttons: [0, 0, 0, 0, 0, 0, 0.02, 0] })];
    expect(controller.checkNeutral()).toBeNull();
    world.pads = [makePad({ axes: [0.1, 0.9] })];
    expect(controller.checkNeutral()).toBe('pedalsNotReleased');
    world.pads = [makePad()];
    expect(controller.checkNeutral()).toBeNull();
  });

  it('emits R/D only on a rising edge and treats an initially held shoulder as held', () => {
    const { controller, world } = gamepadController(makePad({ buttons: [0, 0, 0, 0, 1, 0, 0, 0] }));
    expect(controller.poll().actions).toEqual([]);
    expect(controller.poll().actions).toEqual([]);
    world.pads = [makePad()];
    expect(controller.poll().actions).toEqual([]);
    world.pads = [makePad({ buttons: [0, 0, 0, 0, 1, 0, 0, 0] })];
    expect(controller.poll().actions).toEqual([{ type: 'request-gear', gear: 'R' }]);
    expect(controller.poll().actions).toEqual([]);
    world.pads = [makePad({ buttons: [0, 0, 0, 0, 0, 1, 0, 0] })];
    expect(controller.poll().actions).toEqual([{ type: 'request-gear', gear: 'D' }]);
  });

  it('does not turn a shoulder held through a fault or clear into an edge', () => {
    const { controller, world } = gamepadController();
    controller.poll();
    world.pads = [];
    expect(controller.poll().issue).toBe('controllerDisconnected');
    world.pads = [makePad({ buttons: [0, 0, 0, 0, 0, 1, 0, 0] })];
    expect(controller.poll().actions).toEqual([]);
    controller.clear();
    expect(controller.poll().actions).toEqual([]);
    world.pads = [makePad()];
    controller.poll();
    world.pads = [makePad({ buttons: [0, 0, 0, 0, 0, 1, 0, 0] })];
    expect(controller.poll().actions).toEqual([{ type: 'request-gear', gear: 'D' }]);
  });

  it('wheel calibration without lamp keys ignores button 10', () => {
    const pad = (pressed: boolean) => makePad({ buttons: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, pressed ? 1 : 0] });
    const { controller, world } = gamepadController(pad(false));
    expect(controller.poll().actions).toEqual([]);
    world.pads = [pad(true)];
    expect(controller.poll().actions).toEqual([]);
    world.pads = [pad(false)];
    expect(controller.poll().actions).toEqual([]);
  });

  describe('lamp buttons', () => {
    const xbox = calibrationForProfile('xbox-series-x', 'w');
    const l3 = (pressed: boolean, extra: number[] = []) => {
      const buttons = new Array<number>(16).fill(0);
      buttons[10] = pressed ? 1 : 0;
      extra.forEach((index) => { buttons[index] = 1; });
      return makePad({ buttons, mapping: 'standard' });
    };
    function lampSetup(cal: ControllerCalibration, pad: Gamepad) {
      const target = document.createElement('div');
      target.tabIndex = 0;
      document.body.append(target);
      targets.push(target);
      target.focus();
      const world: World = { pads: [pad] };
      let t = 0;
      const controller = createInputController(target, () => world.pads, () => t);
      controllers.push(controller);
      controller.selectSource('gamepad', 0);
      controller.setCalibration(cal);
      return { controller, world, at: (ms: number) => { t = ms; } };
    }
    const { headlightsButton: _unused, ...xboxNoLamps } = xbox;

    it('L3 tap then hold produces headlights then wipers actions', () => {
      const { controller, world, at } = lampSetup(xboxNoLamps, l3(false));
      controller.poll();
      world.pads = [l3(true)]; at(1000);
      expect(controller.poll().actions).toEqual([]);
      world.pads = [l3(false)]; at(1100);
      expect(controller.poll().actions).toEqual([{ type: 'toggle-headlights' }]);
      world.pads = [l3(true)]; at(2000);
      expect(controller.poll().actions).toEqual([]);
      at(2400);
      expect(controller.poll().actions).toEqual([]);
      at(2600);
      expect(controller.poll().actions).toEqual([{ type: 'toggle-wipers' }]);
      at(3000);
      expect(controller.poll().actions).toEqual([]);
      world.pads = [l3(false)]; at(3100);
      expect(controller.poll().actions).toEqual([]);
    });

    it('a lamp button already held at clear() stays inert until released', () => {
      const { controller, world, at } = lampSetup(xboxNoLamps, l3(false));
      controller.poll();
      world.pads = [l3(true)]; at(1000);
      controller.poll();
      controller.clear();
      at(1100);
      expect(controller.poll().actions).toEqual([]);
      at(2000);
      expect(controller.poll().actions).toEqual([]);
      world.pads = [l3(false)]; at(2100);
      expect(controller.poll().actions).toEqual([]);
      world.pads = [l3(true)]; at(3000);
      controller.poll();
      world.pads = [l3(false)]; at(3100);
      expect(controller.poll().actions).toEqual([{ type: 'toggle-headlights' }]);
    });

    it('fallback L3 is ignored when recenter claims it', () => {
      const { headlightsButton: _h, ...rest } = xbox;
      const cal: ControllerCalibration = { ...rest, recenterButton: 10 };
      const { controller, world, at } = lampSetup(cal, l3(false));
      controller.poll();
      world.pads = [l3(true)]; at(1000);
      expect(controller.poll().actions).toEqual([]);
      world.pads = [l3(false)]; at(1100);
      expect(controller.poll().actions).toEqual([]);
    });

    it('calibrated wipersButton toggles wipers on press', () => {
      const cal: ControllerCalibration = { ...wheel, headlightsButton: 7, wipersButton: 8 };
      const pad = (pressed: number[]) => {
        const buttons = new Array<number>(12).fill(0);
        pressed.forEach((index) => { buttons[index] = 1; });
        return makePad({ buttons, mapping: 'standard' });
      };
      const { controller, world, at } = lampSetup(cal, pad([]));
      controller.poll();
      world.pads = [pad([8])]; at(1000);
      expect(controller.poll().actions).toEqual([{ type: 'toggle-wipers' }]);
      world.pads = [pad([])]; at(1100);
      expect(controller.poll().actions).toEqual([]);
      world.pads = [pad([7])]; at(1200);
      expect(controller.poll().actions).toEqual([{ type: 'toggle-headlights' }]);
    });
  });

  it('ignores button 10 when the calibration maps it to another action', () => {
    const mapped: ControllerCalibration = { ...wheel, pauseButton: 10 };
    const { controller, world } = gamepadController(makePad({ buttons: new Array<number>(11).fill(0) }));
    controller.setCalibration(mapped);
    controller.poll();
    world.pads = [makePad({ buttons: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] })];
    expect(controller.poll().actions).toEqual([{ type: 'pause' }]);
  });

  const dpadPad = (pressed: number[] = [], over: { mapping?: GamepadMappingType } = {}) => {
    const buttons = new Array<number>(16).fill(0);
    pressed.forEach((index) => { buttons[index] = 1; });
    return makePad({ buttons, mapping: over.mapping ?? 'standard' });
  };

  it('maps standard D-pad edges to shift moves', () => {
    expect(testGamepad().buttons).toHaveLength(16);
    const { controller, world } = gamepadController(dpadPad());
    expect(controller.poll().actions).toEqual([]);
    world.pads = [dpadPad([15])];
    expect(controller.poll().actions).toEqual([{ type: 'shift', move: 'right' }]);
    expect(controller.poll().actions).toEqual([]);
    world.pads = [dpadPad()];
    expect(controller.poll().actions).toEqual([]);
    world.pads = [dpadPad([15])];
    expect(controller.poll().actions).toEqual([{ type: 'shift', move: 'right' }]);
    for (const [index, move] of [[12, 'up'], [13, 'down'], [14, 'left']] as const) {
      world.pads = [dpadPad()];
      controller.poll();
      world.pads = [dpadPad([index])];
      expect(controller.poll().actions).toEqual([{ type: 'shift', move }]);
    }
  });

  it('does not shift from a D-pad button held through a fault or clear', () => {
    const { controller, world } = gamepadController(dpadPad([13]));
    expect(controller.poll().actions).toEqual([]);
    controller.clear();
    expect(controller.poll().actions).toEqual([]);
    world.pads = [];
    controller.poll();
    world.pads = [dpadPad([13])];
    expect(controller.poll().actions).toEqual([]);
  });

  it('ignores the D-pad on non-standard mappings and on indices claimed by calibration', () => {
    const { controller, world } = gamepadController(dpadPad([], { mapping: '' }));
    controller.poll();
    world.pads = [dpadPad([15], { mapping: '' })];
    expect(controller.poll().actions).toEqual([]);

    const claimed: ControllerCalibration = { ...wheel, lookLeftButton: 14 };
    controller.setCalibration(claimed);
    world.pads = [dpadPad()];
    controller.poll();
    world.pads = [dpadPad([14])];
    expect(controller.poll().actions).toEqual([]);
    expect(controller.lookInput().glance).toBe('left');
  });

  it('disables all D-pad shifting when any D-pad button is claimed by calibration', () => {
    const { controller, world } = gamepadController(dpadPad());
    controller.setCalibration({ ...wheel, lookLeftButton: 14 });
    for (const index of [12, 13, 15]) {
      world.pads = [dpadPad()];
      expect(controller.poll().actions).toEqual([]);
      world.pads = [dpadPad([index])];
      expect(controller.poll().actions).toEqual([]);
    }

    controller.setCalibration({ ...wheel, reverseButton: 12, driveButton: 13,
      brake: { kind: 'button', index: 15, released: 0, pressed: 1 }, recenterButton: 14 });
    world.pads = [dpadPad()];
    controller.poll();
    world.pads = [dpadPad([12])];
    expect(controller.poll().actions).toEqual([{ type: 'request-gear', gear: 'R' }]);
    world.pads = [dpadPad([12, 13, 14, 15])];
    expect(controller.poll().actions).toEqual([{ type: 'request-gear', gear: 'D' }]);
  });

  it('selectSource clears queued actions and switching back to keyboard suppresses held keys', () => {
    const { target, controller } = setup();
    controller.enqueue({ type: 'toggle-parking-brake' });
    controller.selectSource('gamepad', 0);
    controller.selectSource('keyboard');
    expect(controller.poll().actions).toEqual([]);
    controller.selectSource('gamepad', 0);
    key(target, 'keydown', 'KeyW');
    controller.selectSource('keyboard');
    expect(controller.checkNeutral()).toBe('keysNotReleased');
    expect(controller.poll().frame.throttle).toBe(0);
  });
  describe('xbox buttons', () => {
    const xbox = () => {
      const cal = calibrationForProfile('xbox-series-x', 'w');
      if (cal === null) throw new Error('no profile');
      return cal;
    };
    const xboxController = () => {
      const ctx = setup(dpadPad());
      ctx.controller.selectSource('gamepad', 0);
      ctx.controller.setCalibration(xbox());
      ctx.controller.setMirrorAdjustAllowed(true);
      ctx.controller.poll();
      return ctx;
    };
    const press = (ctx: ReturnType<typeof xboxController>, ...buttons: number[]) => {
      ctx.world.pads = [dpadPad(buttons)];
      return ctx.controller.poll();
    };

    it('LB and RB toggle signals like Q / E', () => {
      const ctx = xboxController();
      expect(press(ctx, 4).actions).toEqual([{ type: 'set-indicator', indicator: 'left' }]);
      press(ctx);
      expect(press(ctx, 4).actions).toEqual([{ type: 'set-indicator', indicator: 'off' }]);
      press(ctx);
      press(ctx, 4);
      press(ctx);
      expect(press(ctx, 5).actions).toEqual([{ type: 'set-indicator', indicator: 'right' }]);
    });

    it('View emits one pause per press', () => {
      const ctx = xboxController();
      expect(press(ctx, 8).actions).toEqual([{ type: 'pause' }]);
      expect(press(ctx, 8).actions).toEqual([]);
    });

    it('Menu cycles mirrors when allowed', () => {
      const ctx = xboxController();
      const cycle: (string | null)[] = [];
      for (let i = 0; i < 4; i += 1) {
        press(ctx, 9);
        press(ctx);
        cycle.push(ctx.controller.mirrorInput().selected);
      }
      expect(cycle).toEqual(['left', 'right', 'rear', null]);
    });

    it('mirror button while not allowed raises blocked and D-pad still shifts', () => {
      const ctx = xboxController();
      ctx.controller.setMirrorAdjustAllowed(false);
      press(ctx, 9);
      press(ctx);
      expect(ctx.controller.mirrorInput().blocked).toBe(true);
      expect(ctx.controller.mirrorInput().blocked).toBe(false);
      expect(press(ctx, 12).actions).toEqual([{ type: 'shift', move: 'up' }]);
    });

    it('D-pad tilts the selected mirror instead of shifting', () => {
      const ctx = xboxController();
      press(ctx, 9);
      press(ctx);
      expect(press(ctx, 12).actions).toEqual([]);
      expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 1 });
      expect(press(ctx, 14).actions).toEqual([]);
      expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: -1, pitch: 0 });
      press(ctx);
      expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 0 });
    });

    it('D-pad held across mirror deselect stays inert until released', () => {
      const ctx = xboxController();
      press(ctx, 9);
      press(ctx);
      press(ctx, 13);
      // cycle to the end: rear then none while holding down
      press(ctx, 13, 9);
      press(ctx, 13);
      press(ctx, 13, 9);
      press(ctx, 13);
      press(ctx, 13, 9);
      expect(press(ctx, 13).actions).toEqual([]);
      expect(ctx.controller.mirrorInput().selected).toBeNull();
      expect(press(ctx, 13).actions).toEqual([]);
      // Re-selecting while still holding the button stays inert until released.
      press(ctx, 13, 9);
      press(ctx, 13);
      expect(ctx.controller.mirrorInput().selected).toBe('left');
      expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 0 });
      press(ctx);
      press(ctx, 13);
      expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: -1 });
    });

    it('a D-pad press held when a mirror is selected shifts but does not tilt', () => {
      const ctx = xboxController();
      expect(press(ctx, 12).actions).toEqual([{ type: 'shift', move: 'up' }]);
      press(ctx, 12, 9);
      press(ctx, 12);
      expect(ctx.controller.mirrorInput().selected).toBe('left');
      expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 0 });
      press(ctx);
      press(ctx, 12);
      expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 1 });
    });

    it('R/D fire only when bound', () => {
      const ctx = xboxController();
      expect(press(ctx, 4, 5).actions).toEqual([
        { type: 'set-indicator', indicator: 'left' },
        { type: 'set-indicator', indicator: 'right' },
      ]);
      expect(press(ctx, 4, 5).actions).toEqual([]);
      ctx.controller.setCalibration(wheel);
      ctx.controller.poll();
      press(ctx);
      expect(press(ctx, 4).actions).toEqual([{ type: 'request-gear', gear: 'R' }]);
    });

    describe('secondary switches (#100)', () => {
      const R3 = 11, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

      it('R3 + D-pad toggles the seatbelt, hazard and ignition, and Down confirms a step', () => {
        const ctx = xboxController();
        press(ctx, R3);
        expect(press(ctx, R3, LEFT).actions).toEqual([{ type: 'toggle-seatbelt' }]);
        press(ctx, R3);
        expect(press(ctx, R3, UP).actions).toEqual([{ type: 'toggle-hazard' }]);
        press(ctx, R3);
        expect(press(ctx, R3, RIGHT).actions).toEqual([{ type: 'toggle-ignition' }]);
        press(ctx, R3);
        expect(press(ctx, R3, DOWN).actions).toEqual([{ type: 'acknowledge-step' }]);
        // Holding a direction toggles once, not every poll.
        press(ctx, R3);
        press(ctx, R3, LEFT);
        expect(press(ctx, R3, LEFT).actions).toEqual([]);
      });

      it('without R3 the D-pad still shifts', () => {
        const ctx = xboxController();
        expect(press(ctx, LEFT).actions).toEqual([{ type: 'shift', move: 'left' }]);
      });

      it('a chord press does not tilt a selected mirror', () => {
        const ctx = xboxController();
        press(ctx, 9);
        press(ctx);
        expect(ctx.controller.mirrorInput().selected).toBe('left');
        press(ctx, R3);
        expect(press(ctx, R3, UP).actions).toEqual([{ type: 'toggle-hazard' }]);
        expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 0 });
        // Still held after R3 goes up: inert until released, so it does not tilt either.
        press(ctx, UP);
        expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 0 });
      });

      it('a direction held before R3 went down is inert, and one held after R3 goes up does not shift', () => {
        const ctx = xboxController();
        expect(press(ctx, LEFT).actions).toEqual([{ type: 'shift', move: 'left' }]);
        expect(press(ctx, LEFT, R3).actions).toEqual([]);
        press(ctx, R3);
        expect(press(ctx, R3, LEFT).actions).toEqual([{ type: 'toggle-seatbelt' }]);
        press(ctx, R3);
        press(ctx, R3, UP);
        expect(press(ctx, UP).actions).toEqual([]);
        expect(press(ctx).actions).toEqual([]);
      });

      it('R3 alone recenters once, on release', () => {
        const ctx = xboxController();
        press(ctx, R3);
        expect(ctx.controller.lookInput().recenter).toBe(false);
        press(ctx, R3);
        expect(ctx.controller.lookInput().recenter).toBe(false);
        press(ctx);
        expect(ctx.controller.lookInput().recenter).toBe(true);
        press(ctx);
        expect(ctx.controller.lookInput().recenter).toBe(false);
      });

      it('R3 used as a chord modifier does not recenter', () => {
        const ctx = xboxController();
        press(ctx, R3);
        press(ctx, R3, LEFT);
        press(ctx);
        expect(ctx.controller.lookInput().recenter).toBe(false);
        // The next plain tap recenters again.
        press(ctx, R3);
        press(ctx);
        expect(ctx.controller.lookInput().recenter).toBe(true);
      });

      it('R3 held at a reset recenters nothing when released', () => {
        const ctx = xboxController();
        press(ctx, R3);
        ctx.controller.clear();
        press(ctx, R3);
        press(ctx);
        expect(ctx.controller.lookInput().recenter).toBe(false);
      });

      it('recenter bound to another button fires on press and R3 still chords', () => {
        const ctx = xboxController();
        const { lookBackButton: _freed, recenterButton: _old, ...rest } = xbox();
        ctx.controller.setCalibration({ ...rest, recenterButton: 3 });
        ctx.controller.poll();
        press(ctx);
        press(ctx, 3);
        expect(ctx.controller.lookInput().recenter).toBe(true);
        press(ctx);
        press(ctx, R3);
        expect(press(ctx, R3, RIGHT).actions).toEqual([{ type: 'toggle-ignition' }]);
      });

      it('no chord when R3 or the D-pad is claimed by another control', () => {
        const ctx = xboxController();
        const { recenterButton: _recenter, pauseButton: _pause, ...rest } = xbox();
        ctx.controller.setCalibration({ ...rest, pauseButton: R3 });
        ctx.controller.poll();
        press(ctx);
        press(ctx, R3);
        expect(press(ctx, R3, LEFT).actions).toEqual([{ type: 'shift', move: 'left' }]);

        const { mirrorButton: _mirror, ...others } = xbox();
        ctx.controller.setCalibration({ ...others, mirrorButton: UP });
        ctx.controller.poll();
        press(ctx);
        press(ctx, R3);
        expect(press(ctx, R3, LEFT).actions).toEqual([]);
      });

      it('a calibrated button toggles once per press and replaces the chord for that switch only', () => {
        const ctx = xboxController();
        const { lookBackButton: _freed, ...rest } = xbox();
        ctx.controller.setCalibration({ ...rest, seatbeltButton: 3 });
        ctx.controller.poll();
        press(ctx);
        expect(press(ctx, 3).actions).toEqual([{ type: 'toggle-seatbelt' }]);
        expect(press(ctx, 3).actions).toEqual([]);
        press(ctx);
        press(ctx, R3);
        expect(press(ctx, R3, LEFT).actions).toEqual([]);
        press(ctx, R3);
        expect(press(ctx, R3, UP).actions).toEqual([{ type: 'toggle-hazard' }]);
      });

      it('a calibrated button held across a reset stays inert until released', () => {
        const ctx = xboxController();
        const { lookBackButton: _freed, ...rest } = xbox();
        ctx.controller.setCalibration({ ...rest, ignitionButton: 3 });
        ctx.controller.poll();
        press(ctx, 3);
        ctx.controller.clear();
        expect(press(ctx, 3).actions).toEqual([]);
        press(ctx);
        expect(press(ctx, 3).actions).toEqual([{ type: 'toggle-ignition' }]);
      });
    });

    describe('views on Menu + D-pad (#141)', () => {
      const R3 = 11, MENU = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;
      const VIEWS = [[UP, 'camera'], [RIGHT, 'overhead'], [LEFT, 'trajectory'], [DOWN, 'sensors']] as const;
      const selected = (ctx: ReturnType<typeof xboxController>) => ctx.controller.mirrorInput().selected;

      it('each direction switches its view once per press', () => {
        const ctx = xboxController();
        for (const [direction, view] of VIEWS) {
          press(ctx, MENU);
          expect(press(ctx, MENU, direction).actions, view).toEqual([{ type: 'toggle-view', view }]);
          expect(press(ctx, MENU, direction).actions, view).toEqual([]);
        }
      });

      it('works while no mirror may be selected, and reports no blocked selection', () => {
        const ctx = xboxController();
        ctx.controller.setMirrorAdjustAllowed(false);
        press(ctx, MENU);
        expect(press(ctx, MENU, UP).actions).toEqual([{ type: 'toggle-view', view: 'camera' }]);
        press(ctx, MENU);
        press(ctx);
        expect(ctx.controller.mirrorInput().blocked).toBe(false);
      });

      it('a tap selects a mirror on release, not on press', () => {
        const ctx = xboxController();
        press(ctx, MENU);
        expect(selected(ctx)).toBeNull();
        press(ctx);
        expect(selected(ctx)).toBe('left');
        press(ctx);
        expect(selected(ctx)).toBe('left');
      });

      it('used in a combination, Menu selects nothing; the next tap does', () => {
        const ctx = xboxController();
        press(ctx, MENU);
        press(ctx, MENU, LEFT);
        press(ctx, MENU);
        press(ctx);
        expect(selected(ctx)).toBeNull();
        press(ctx, MENU);
        press(ctx);
        expect(selected(ctx)).toBe('left');
      });

      it('does not tilt the selected mirror or shift, even when the direction outlasts Menu', () => {
        const ctx = xboxController();
        press(ctx, MENU);
        press(ctx);
        press(ctx, MENU);
        expect(press(ctx, MENU, UP).actions).toEqual([{ type: 'toggle-view', view: 'camera' }]);
        expect(ctx.controller.mirrorInput()).toMatchObject({ selected: 'left', intent: { yaw: 0, pitch: 0 } });
        expect(press(ctx, UP).actions).toEqual([]);
        expect(ctx.controller.mirrorInput()).toMatchObject({ selected: 'left', intent: { yaw: 0, pitch: 0 } });
        press(ctx);
        press(ctx, UP);
        expect(ctx.controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 1 });
      });

      it('a tilt already held stops when Menu goes down', () => {
        const ctx = xboxController();
        press(ctx, MENU);
        press(ctx);
        press(ctx, UP);
        expect(ctx.controller.mirrorInput().intent.pitch).toBe(1);
        expect(press(ctx, UP, MENU).actions).toEqual([]);
        expect(ctx.controller.mirrorInput().intent.pitch).toBe(0);
      });

      it('Menu or a direction held through a reset, a new calibration or a lost pad does not fire', () => {
        const resets: ((ctx: ReturnType<typeof xboxController>) => void)[] = [
          (ctx) => ctx.controller.clear(),
          (ctx) => ctx.controller.setCalibration(xbox()),
          (ctx) => { ctx.world.pads = []; ctx.controller.poll(); },
        ];
        for (const reset of resets) {
          const ctx = xboxController();
          press(ctx, MENU);
          reset(ctx);
          press(ctx, MENU);
          press(ctx);
          expect(selected(ctx)).toBeNull();

          press(ctx, MENU);
          press(ctx, MENU, DOWN);
          reset(ctx);
          expect(press(ctx, MENU, DOWN).actions).toEqual([]);
          expect(press(ctx, MENU, DOWN).actions).toEqual([]);
          expect(press(ctx, DOWN).actions).toEqual([]);
        }
      });

      it('R3 + down held through a reset does not confirm', () => {
        const ctx = xboxController();
        press(ctx, R3);
        press(ctx, R3, DOWN);
        ctx.controller.clear();
        expect(press(ctx, R3, DOWN).actions).toEqual([]);
        expect(press(ctx, DOWN).actions).toEqual([]);
      });

      it('with both held R3 wins, and neither does its own job on release', () => {
        const ctx = xboxController();
        press(ctx, MENU, R3);
        expect(press(ctx, MENU, R3, DOWN).actions).toEqual([{ type: 'acknowledge-step' }]);
        press(ctx, MENU, R3);
        press(ctx);
        expect(selected(ctx)).toBeNull();
        expect(ctx.controller.lookInput().recenter).toBe(false);
      });

      it('a mirror button captured elsewhere acts on press, and Menu still switches views', () => {
        const ctx = xboxController();
        const { lookBackButton: _freed, mirrorButton: _old, ...rest } = xbox();
        ctx.controller.setCalibration({ ...rest, mirrorButton: 3 });
        ctx.controller.poll();
        press(ctx);
        press(ctx, 3);
        expect(selected(ctx)).toBe('left');
        press(ctx);
        press(ctx, MENU);
        expect(press(ctx, MENU, UP).actions).toEqual([{ type: 'toggle-view', view: 'camera' }]);
        press(ctx, MENU);
        press(ctx);
        expect(selected(ctx)).toBe('left');
      });

      it('a captured button replaces the combination for that action only', () => {
        const ctx = xboxController();
        const { lookBackButton: _y, lookLeftButton: _x, ...rest } = xbox();
        ctx.controller.setCalibration({ ...rest, cameraViewButton: 3, acknowledgeButton: 2 });
        ctx.controller.poll();
        press(ctx);
        expect(press(ctx, 3).actions).toEqual([{ type: 'toggle-view', view: 'camera' }]);
        expect(press(ctx, 3).actions).toEqual([]);
        expect(press(ctx, 2).actions).toEqual([{ type: 'acknowledge-step' }]);
        press(ctx, MENU);
        expect(press(ctx, MENU, UP).actions).toEqual([]);
        press(ctx, MENU);
        expect(press(ctx, MENU, DOWN).actions).toEqual([{ type: 'toggle-view', view: 'sensors' }]);
        press(ctx);
        press(ctx, R3);
        expect(press(ctx, R3, DOWN).actions).toEqual([]);
        press(ctx, R3);
        expect(press(ctx, R3, LEFT).actions).toEqual([{ type: 'toggle-seatbelt' }]);
      });

      it('a wheel uses its captured buttons, inert when held across a reset', () => {
        const ctx = xboxController();
        ctx.controller.setCalibration({ ...wheel, deviceId: 'w', throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
          acknowledgeButton: 8, cameraViewButton: 9, camera360Button: 10, trajectoryButton: 11, sensorsButton: 12, reversingCameraButton: 13 });
        ctx.controller.poll();
        press(ctx);
        expect(press(ctx, 8).actions).toEqual([{ type: 'acknowledge-step' }]);
        expect(press(ctx, 9).actions).toEqual([{ type: 'toggle-view', view: 'camera' }]);
        expect(press(ctx, 10).actions).toEqual([{ type: 'toggle-view', view: 'overhead' }]);
        expect(press(ctx, 11).actions).toEqual([{ type: 'toggle-view', view: 'trajectory' }]);
        expect(press(ctx, 12).actions).toEqual([{ type: 'toggle-view', view: 'sensors' }]);
        expect(press(ctx, 13).actions).toEqual([{ type: 'toggle-view', view: 'reversing-camera' }]);
        press(ctx, 8);
        ctx.controller.clear();
        expect(press(ctx, 8).actions).toEqual([]);
      });
    });

    describe('the reversing camera on Menu + Y (#164)', () => {
      const MENU = 9, Y = 3;
      const glance = (ctx: ReturnType<typeof xboxController>) => ctx.controller.lookInput().glance;
      const ready = () => {
        const ctx = xboxController();
        ctx.controller.setMirrorAdjustAllowed(true);
        press(ctx);
        return ctx;
      };

      it('switches once, without looking back or choosing a mirror, whichever is let go first', () => {
        for (const last of [MENU, Y]) {
          const ctx = ready();
          press(ctx, MENU);
          expect(press(ctx, MENU, Y).actions).toEqual([{ type: 'toggle-view', view: 'reversing-camera' }]);
          expect(glance(ctx)).toBeNull();
          expect(press(ctx, MENU, Y).actions).toEqual([]);
          expect(press(ctx, last).actions).toEqual([]);
          expect(glance(ctx)).toBeNull();
          press(ctx);
          expect(ctx.controller.mirrorInput()).toMatchObject({ selected: null, blocked: false });
          press(ctx, Y);
          expect(glance(ctx)).toBe('back');
          press(ctx);
          press(ctx, MENU);
          press(ctx);
          expect(ctx.controller.mirrorInput().selected).toBe('left');
        }
      });

      it('leaves Y alone to look back, also when Menu follows', () => {
        const ctx = ready();
        expect(press(ctx, Y).actions).toEqual([]);
        expect(glance(ctx)).toBe('back');
        expect(press(ctx, MENU, Y).actions).toEqual([]);
        expect(glance(ctx)).toBe('back');
      });

      it('does not move a mirror that is being adjusted', () => {
        const ctx = ready();
        press(ctx, MENU);
        press(ctx);
        expect(ctx.controller.mirrorInput().selected).toBe('left');
        press(ctx, MENU);
        press(ctx, MENU, Y);
        press(ctx);
        expect(ctx.controller.mirrorInput()).toMatchObject({ selected: 'left', intent: { yaw: 0, pitch: 0 } });
      });

      it('does nothing when both were held through a reset, or the camera has its own button', () => {
        const ctx = ready();
        press(ctx, MENU, Y);
        ctx.controller.clear();
        expect(press(ctx, MENU, Y).actions).toEqual([]);
        expect(glance(ctx)).toBeNull();
        ctx.controller.setCalibration({ ...xbox(), reversingCameraButton: 16 });
        ctx.controller.poll();
        press(ctx);
        press(ctx, MENU);
        expect(press(ctx, MENU, Y).actions).toEqual([]);
        expect(glance(ctx)).toBeNull();
        press(ctx);
        expect(press(ctx, 16).actions).toEqual([{ type: 'toggle-view', view: 'reversing-camera' }]);
      });
    });

    it('the claimed set includes new buttons', () => {
      const ctx = xboxController();
      ctx.controller.setCalibration({ ...xbox(), pauseButton: 8, mirrorButton: 12 });
      ctx.controller.poll();
      press(ctx);
      expect(press(ctx, 13).actions).toEqual([]);
    });
  });
});

describe('dispose', () => {
  it('is idempotent and makes later events unable to mutate input', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyW');
    controller.enqueue({ type: 'help' });
    controller.dispose();
    controller.dispose();
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'Space');
    target.dispatchEvent(new Event('blur'));
    controller.enqueue({ type: 'pause' });
    controller.selectSource('keyboard');
    controller.setCalibration(wheel);
    controller.clear();
    expect(controller.poll()).toEqual({
      frame: { source: 'keyboard', throttle: 0, brake: 0, steering: 0 },
      actions: [], issue: 'controllerUnavailable' });
    expect(controller.checkNeutral()).toBe('controllerUnavailable');
  });
});

describe('mirror adjustment mode', () => {
  function allowed() {
    const ctx = setup();
    ctx.controller.setMirrorAdjustAllowed(true);
    return ctx;
  }

  it('cycles left, right, rear and off with KeyM', () => {
    const { target, controller } = allowed();
    const seen: (string | null)[] = [];
    for (let i = 0; i < 4; i++) {
      expect(key(target, 'keydown', 'KeyM').defaultPrevented).toBe(true);
      seen.push(controller.mirrorInput().selected);
    }
    expect(seen).toEqual(['left', 'right', 'rear', null]);
  });

  it('turns arrows into mirror intent instead of steering while selected', () => {
    const { target, controller } = allowed();
    key(target, 'keydown', 'KeyM');
    key(target, 'keydown', 'ArrowLeft');
    key(target, 'keydown', 'ArrowUp');
    expect(controller.poll().frame).toEqual(
      { source: 'keyboard', throttle: 0, brake: 0, steering: 0 });
    expect(controller.mirrorInput()).toEqual(
      { selected: 'left', intent: { yaw: -1, pitch: 1 }, blocked: false });
    key(target, 'keyup', 'ArrowLeft');
    key(target, 'keyup', 'ArrowUp');
    key(target, 'keydown', 'ArrowRight');
    key(target, 'keydown', 'ArrowDown');
    expect(controller.mirrorInput().intent).toEqual({ yaw: 1, pitch: -1 });
  });

  it('keeps WASD driving while a mirror is selected', () => {
    const { target, controller } = allowed();
    key(target, 'keydown', 'KeyM');
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'KeyA');
    expect(controller.poll().frame).toEqual(
      { source: 'keyboard', throttle: 1, brake: 0, steering: 1 });
  });

  it('reports a blocked selection once when adjustment is not allowed', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyM');
    expect(controller.mirrorInput()).toEqual(
      { selected: null, intent: { yaw: 0, pitch: 0 }, blocked: true });
    expect(controller.mirrorInput().blocked).toBe(false);
    key(target, 'keydown', 'ArrowLeft');
    expect(controller.poll().actions).toEqual([{ type: 'shift', move: 'left' }]);
  });

  it('refuses a selection the next verdict does not allow, but only ends one it had allowed (#170)', () => {
    const { target, controller } = allowed();
    key(target, 'keydown', 'KeyM');
    controller.setMirrorAdjustAllowed(false);
    expect(controller.mirrorInput()).toMatchObject({ selected: null, blocked: true });

    controller.setMirrorAdjustAllowed(true);
    key(target, 'keydown', 'KeyM');
    controller.setMirrorAdjustAllowed(true);
    controller.setMirrorAdjustAllowed(false);
    expect(controller.mirrorInput()).toMatchObject({ selected: null, blocked: false });
  });

  it('selects after all when the next verdict allows it (#170)', () => {
    const { target, controller } = setup();
    key(target, 'keydown', 'KeyM');
    controller.setMirrorAdjustAllowed(true);
    expect(controller.mirrorInput()).toMatchObject({ selected: 'left', blocked: false });
  });

  it('deselects when disallowed and a still-held arrow does not shift until re-pressed', () => {
    const { target, controller } = allowed();
    key(target, 'keydown', 'KeyM');
    key(target, 'keydown', 'ArrowLeft');
    controller.setMirrorAdjustAllowed(false);
    expect(controller.mirrorInput().selected).toBeNull();
    key(target, 'keydown', 'ArrowLeft', { repeat: true });
    expect(controller.poll().actions).toEqual([]);
    expect(controller.checkNeutral()).toBe('keysNotReleased');
    key(target, 'keyup', 'ArrowLeft');
    key(target, 'keydown', 'ArrowLeft');
    expect(controller.poll().actions).toEqual([{ type: 'shift', move: 'left' }]);
  });

  it('gives arrows to the selected mirror, and a held arrow does not shift after leaving mirror mode', () => {
    const { target, controller } = allowed();
    key(target, 'keydown', 'KeyM');
    expect(key(target, 'keydown', 'ArrowLeft').defaultPrevented).toBe(true);
    expect(controller.poll().actions).toEqual([]);
    expect(controller.mirrorInput().intent).toEqual({ yaw: -1, pitch: 0 });
    while (controller.mirrorInput().selected !== null) key(target, 'keydown', 'KeyM');
    key(target, 'keydown', 'ArrowLeft', { repeat: true });
    key(target, 'keydown', 'ArrowLeft');
    expect(controller.poll().actions).toEqual([]);
    key(target, 'keyup', 'ArrowLeft');
    key(target, 'keydown', 'ArrowLeft');
    expect(controller.poll().actions).toEqual([{ type: 'shift', move: 'left' }]);
  });

  it('keeps an arrow pressed before a mirror is selected as a shift, not a mirror tilt', () => {
    const { target, controller } = allowed();
    key(target, 'keydown', 'ArrowLeft');
    key(target, 'keydown', 'KeyM');
    expect(controller.poll().actions).toEqual([{ type: 'shift', move: 'left' }]);
    expect(controller.mirrorInput().intent).toEqual({ yaw: 0, pitch: 0 });
  });

  it('deselects on blur and clear', () => {
    const { target, controller } = allowed();
    key(target, 'keydown', 'KeyM');
    target.dispatchEvent(new Event('blur'));
    expect(controller.mirrorInput().selected).toBeNull();
    target.focus();
    key(target, 'keydown', 'KeyM');
    controller.clear();
    expect(controller.mirrorInput().selected).toBeNull();
  });
});

describe('controller look input', () => {
  const neutral = { glance: null, recenter: false, stickX: 0, stickY: 0 };
  const lookCal: ControllerCalibration = { ...wheel, lookLeftButton: 8, lookRightButton: 9,
    lookBackButton: 10, recenterButton: 11, lookStick: { xAxis: 2, yAxis: 3 } };
  const padWith = (pressed: number[] = [], axes: number[] = [0.1, 1, 0, 0]) => {
    const buttons = new Array<number>(12).fill(0);
    pressed.forEach((index) => { buttons[index] = 1; });
    return makePad({ axes, buttons });
  };
  function lookController(pad: Gamepad = padWith()) {
    const ctx = gamepadController(pad);
    ctx.controller.setCalibration(lookCal);
    return ctx;
  }

  it('is neutral before any poll and for the keyboard source', () => {
    const { controller } = setup();
    expect(controller.lookInput()).toEqual(neutral);
    controller.poll();
    expect(controller.lookInput()).toEqual(neutral);
  });

  it('reports a held look button as a glance', () => {
    const { controller, world } = lookController();
    controller.poll(); // released at the reset, so the next press counts
    world.pads = [padWith([8])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('left');
    world.pads = [padWith([9])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('right');
  });

  it('lets the latest pressed button win and falls back to a still-held one', () => {
    const { controller, world } = lookController();
    controller.poll(); // released at the reset, so the next press counts
    world.pads = [padWith([8])];
    controller.poll();
    world.pads = [padWith([8, 10])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('back');
    world.pads = [padWith([8, 10, 9])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('right');
    world.pads = [padWith([8, 10])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('back');
    world.pads = [padWith([8])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('left');
    world.pads = [padWith()];
    controller.poll();
    expect(controller.lookInput().glance).toBeNull();
  });

  it('reports recenter once per press and not for a button held at start', () => {
    const { controller, world } = lookController(padWith([11]));
    controller.poll();
    expect(controller.lookInput().recenter).toBe(false);
    world.pads = [padWith()];
    controller.poll();
    world.pads = [padWith([11])];
    controller.poll();
    expect(controller.lookInput().recenter).toBe(true);
    controller.poll();
    expect(controller.lookInput().recenter).toBe(false);
  });

  it.each([
    ['clear', (c: ReturnType<typeof lookController>['controller']) => c.clear()],
    ['setCalibration', (c: ReturnType<typeof lookController>['controller']) => c.setCalibration(lookCal)],
    ['selectSource', (c: ReturnType<typeof lookController>['controller']) => c.selectSource('gamepad', 0)],
  ] as const)('does not glance from a button held across %s until it is released and pressed again', (_name, reset) => {
    const { controller, world } = lookController();
    controller.poll();
    world.pads = [padWith([8])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('left');
    reset(controller);
    controller.poll();
    expect(controller.lookInput().glance).toBeNull();
    world.pads = [padWith([8, 9])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('right'); // a fresh press still works
    world.pads = [padWith([9])];
    controller.poll();
    world.pads = [padWith([])];
    controller.poll();
    world.pads = [padWith([8])];
    controller.poll();
    expect(controller.lookInput().glance).toBe('left');
  });

  it('passes raw stick axes through, treating missing and non-finite as 0', () => {
    const { controller, world } = lookController();
    world.pads = [padWith([], [0.1, 1, 0.05, -0.8])];
    controller.poll();
    expect(controller.lookInput()).toMatchObject({ stickX: 0.05, stickY: -0.8 });
    world.pads = [padWith([], [0.1, 1, Number.NaN])];
    controller.poll();
    expect(controller.lookInput()).toMatchObject({ stickX: 0, stickY: 0 });
  });

  it('resets on a poll fault, clear, selectSource and setCalibration', () => {
    const { controller, world } = lookController();
    const look = padWith([8], [0.1, 1, 0.5, 0.5]);
    world.pads = [look];
    controller.poll();
    world.pads = [];
    expect(controller.poll().issue).toBe('controllerDisconnected');
    expect(controller.lookInput()).toEqual(neutral);
    world.pads = [look];
    controller.poll();
    controller.clear();
    expect(controller.lookInput()).toEqual(neutral);
    controller.poll();
    controller.setCalibration(lookCal);
    expect(controller.lookInput()).toEqual(neutral);
    controller.poll();
    controller.selectSource('gamepad', 0);
    expect(controller.lookInput()).toEqual(neutral);
  });

  it('is neutral for a calibration without look fields', () => {
    const { controller, world } = gamepadController();
    world.pads = [padWith([8, 9, 10, 11], [0.1, 1, 0.5, 0.5])];
    controller.poll();
    controller.poll();
    expect(controller.lookInput()).toEqual(neutral);
  });
});

describe('active pad for output', () => {
  it('exposes the active pad only when selected, calibrated and matching', () => {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const pad = { ...testGamepad(), id: 'w' };
    let pads: readonly (Gamepad | null)[] = [pad as unknown as Gamepad];
    let throws = false;
    const input = createInputController(canvas, () => {
      if (throws) throw new Error('blocked');
      return pads;
    });
    expect(input.activePad()).toBeNull();
    input.selectSource('gamepad', 0);
    expect(input.activePad()).toBeNull();
    input.setCalibration(wheel);
    expect(input.activePad()).toBe(pad);
    pad.connected = false;
    expect(input.activePad()).toBeNull();
    pad.connected = true;
    pads = [{ ...pad, id: 'other' } as unknown as Gamepad];
    expect(input.activePad()).toBeNull();
    pads = [pad as unknown as Gamepad];
    throws = true;
    expect(input.activePad()).toBeNull();
    throws = false;
    input.selectSource('keyboard');
    expect(input.activePad()).toBeNull();
    input.dispose();
    canvas.remove();
  });
});
