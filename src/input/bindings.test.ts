// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { ControllerCalibration } from '../contracts';
import {
  controlLabel, controlShortLabel, KEYBOARD_BINDINGS, KEYBOARD_NOTE, type ControlAction, type DeviceContext,
} from './bindings';
import { createInputController, type InputController } from './controller';
import { claimedButtons, lampBinding } from './lamp-buttons';
import { calibrationForProfile } from './profiles';
import { switchBinding } from './switch-buttons';

function pad(calibration: ControllerCalibration, kind: 'gamepad' | 'wheel'): DeviceContext {
  const standard = kind === 'gamepad';
  const claimed = claimedButtons(calibration);
  return {
    source: 'gamepad', kind, calibration,
    lamps: lampBinding(calibration, standard, claimed),
    switches: switchBinding(calibration, standard, claimed),
  };
}

const keyboard: DeviceContext = { source: 'keyboard', kind: 'gamepad', calibration: null, lamps: null, switches: null };
const xbox = (): DeviceContext => pad(calibrationForProfile('xbox-series-x', 'xbox'), 'gamepad');
const g29 = (extra: Partial<ControllerCalibration> = {}): DeviceContext =>
  pad({ ...calibrationForProfile('logitech-g29', 'g29'), ...extra }, 'wheel');

const ALL_ACTIONS = Object.keys(KEYBOARD_BINDINGS) as ControlAction[];

describe('keyboard labels', () => {
  it('names the keyboard keys', () => {
    expect(controlLabel('seatbelt', keyboard)).toEqual({ text: 'B', caps: ['B'], keyboardOnly: false });
    expect(controlLabel('handbrake', keyboard).caps).toEqual(['Space']);
    expect(controlLabel('acknowledge', keyboard).caps).toEqual(['F']);
    expect(controlLabel('pause', keyboard).caps).toEqual(['Escape']);
  });
});

describe('gamepad labels', () => {
  it('uses Xbox names for the default layout', () => {
    const ctx = xbox();
    expect(controlLabel('handbrake', ctx).caps).toEqual(['A']);
    expect(controlLabel('indicatorLeft', ctx).caps).toEqual(['LB']);
    expect(controlLabel('pause', ctx).caps).toEqual(['View']);
    expect(controlLabel('mirror', ctx).caps).toEqual(['Menu']);
    expect(controlLabel('headlights', ctx).caps).toEqual(['L3']);
    expect(controlLabel('wipers', ctx).text).toContain('giữ L3');
  });

  it('names the R3 chord for switches without a calibrated button', () => {
    const ctx = xbox();
    expect(controlLabel('seatbelt', ctx).caps).toEqual(['R3', 'D-pad Trái']);
    expect(controlLabel('hazard', ctx).caps).toEqual(['R3', 'D-pad Lên']);
    expect(controlLabel('ignition', ctx).caps).toEqual(['R3', 'D-pad Phải']);
    expect(controlLabel('ignition', ctx).text).toBe('R3 + D-pad Phải');
  });

  it('assumes the Xbox defaults before any calibration exists', () => {
    const ctx: DeviceContext = { source: 'gamepad', kind: 'gamepad', calibration: null, lamps: null, switches: null };
    expect(controlLabel('headlights', ctx).caps).toEqual(['L3']);
    expect(controlLabel('seatbelt', ctx).caps).toEqual(['R3', 'D-pad Trái']);
    expect(controlLabel('mirror', ctx).caps).toEqual(['Menu']);
  });

  it('names the combinations that confirm and switch views, calibrated or not (#141)', () => {
    const uncalibrated: DeviceContext = { source: 'gamepad', kind: 'gamepad', calibration: null, lamps: null, switches: null };
    for (const ctx of [xbox(), uncalibrated, { ...xbox(), switches: null }]) {
      expect(controlLabel('acknowledge', ctx)).toEqual({ text: 'R3 + D-pad Xuống', caps: ['R3', 'D-pad Xuống'], keyboardOnly: false });
      expect(controlLabel('cameraView', ctx).caps).toEqual(['Menu', 'D-pad Lên']);
      expect(controlLabel('camera360', ctx).caps).toEqual(['Menu', 'D-pad Phải']);
      expect(controlLabel('reversingCamera', ctx).caps).toEqual(['Menu', 'Y']);
      expect(controlLabel('trajectory', ctx).caps).toEqual(['Menu', 'D-pad Trái']);
      expect(controlLabel('sensors', ctx).caps).toEqual(['Menu', 'D-pad Xuống']);
    }
  });

  it('keeps sound and full screen on the keyboard with a note', () => {
    expect(controlLabel('sound', xbox())).toEqual({ text: `N ${KEYBOARD_NOTE}`, caps: ['N'], keyboardOnly: true });
    expect(controlLabel('fullscreen', xbox())).toMatchObject({ caps: ['V'], keyboardOnly: true });
  });

  it('names the key again when a combination is lost to another control', () => {
    const { mirrorButton: _freed, ...rest } = calibrationForProfile('xbox-series-x', 'xbox');
    const ctx = pad({ ...rest, wipersButton: 9 }, 'gamepad');
    expect(controlLabel('cameraView', ctx)).toMatchObject({ caps: ['C'], keyboardOnly: true });
    expect(controlLabel('acknowledge', ctx).keyboardOnly).toBe(false);
    expect(controlLabel('reversingCamera', ctx)).toMatchObject({ caps: ['U'], keyboardOnly: true });
  });

  it('shortens a combination to an arrow where there is little room', () => {
    expect(controlShortLabel('cameraView', xbox())).toBe('Menu ↑');
    expect(controlShortLabel('camera360', xbox())).toBe('Menu →');
    expect(controlShortLabel('trajectory', xbox())).toBe('Menu ←');
    expect(controlShortLabel('sensors', xbox())).toBe('Menu ↓');
    expect(controlShortLabel('reversingCamera', xbox())).toBe('Menu Y');
    expect(controlShortLabel('sound', xbox())).toBe('N');
    expect(controlShortLabel('cameraView', keyboard)).toBe('C');
    expect(controlShortLabel('cameraView', g29({ cameraViewButton: 9 }))).toBe('nút 9');
  });

  it('prefers a calibrated button over the chord', () => {
    const ctx = pad({ ...calibrationForProfile('xbox-series-x', 'xbox'), ignitionButton: 9 }, 'gamepad');
    expect(controlLabel('ignition', ctx).caps).toEqual(['nút 9']);
  });

  it('falls back to the keyboard when L3 is claimed elsewhere', () => {
    const ctx = pad({ ...calibrationForProfile('xbox-series-x', 'xbox'), headlightsButton: undefined, recenterButton: 10 }, 'gamepad');
    expect(ctx.lamps?.headlights).toBeNull();
    expect(controlLabel('headlights', ctx)).toEqual({ text: `L ${KEYBOARD_NOTE}`, caps: ['L'], keyboardOnly: true });
  });

  it('names a rebound button by its index', () => {
    const ctx = pad({ ...calibrationForProfile('xbox-series-x', 'xbox'), pauseButton: 6 }, 'gamepad');
    expect(controlLabel('pause', ctx).caps).toEqual(['nút 6']);
  });
});

describe('wheel labels', () => {
  it('names assigned buttons by index', () => {
    expect(controlLabel('indicatorLeft', g29({ indicatorLeftButton: 3 })).caps).toEqual(['nút 3']);
  });

  it('names the buttons that confirm and switch views (#141)', () => {
    const ctx = g29({ acknowledgeButton: 8, cameraViewButton: 9, camera360Button: 10, trajectoryButton: 11, sensorsButton: 12, reversingCameraButton: 13 });
    expect((['acknowledge', 'cameraView', 'camera360', 'trajectory', 'sensors', 'reversingCamera'] as const)
      .map((action) => controlLabel(action, ctx).text)).toEqual(['nút 8', 'nút 9', 'nút 10', 'nút 11', 'nút 12', 'nút 13']);
    expect(controlLabel('acknowledge', g29())).toMatchObject({ caps: ['F'], keyboardOnly: true });
  });

  it('falls back to the keyboard for unassigned buttons', () => {
    expect(controlLabel('seatbelt', g29())).toEqual({ text: `B ${KEYBOARD_NOTE}`, caps: ['B'], keyboardOnly: true });
  });

  it('describes the R / D gear buttons', () => {
    expect(controlLabel('gearShift', g29()).text).toContain('R / D');
  });
});

describe('every action', () => {
  it('has a non-empty label on all devices', () => {
    for (const ctx of [keyboard, xbox(), g29()]) {
      for (const action of ALL_ACTIONS) {
        const label = controlLabel(action, ctx);
        expect(label.text.length, action).toBeGreaterThan(0);
        expect(label.caps.length, action).toBeGreaterThan(0);
        expect(label.text, action).not.toMatch(/undefined|null/);
      }
    }
  });
});

describe('keyboard table matches the controller', () => {
  let controllers: InputController[] = [];
  afterEach(() => {
    controllers.forEach((c) => c.dispose());
    controllers = [];
  });

  const expected: readonly [ControlAction, string][] = [
    ['seatbelt', 'toggle-seatbelt'], ['hazard', 'toggle-hazard'], ['ignition', 'toggle-ignition'],
    ['headlights', 'toggle-headlights'], ['wipers', 'toggle-wipers'],
    ['acknowledge', 'acknowledge-step'], ['handbrake', 'toggle-parking-brake'],
  ];
  it.each(expected)('%s key triggers %s', (action, type) => {
    const target = document.createElement('div');
    target.tabIndex = 0;
    document.body.append(target);
    target.focus();
    const controller = createInputController(target, () => []);
    controllers.push(controller);
    target.dispatchEvent(new KeyboardEvent('keydown', {
      code: KEYBOARD_BINDINGS[action].code, bubbles: true, cancelable: true,
    }));
    expect(controller.poll().actions).toEqual([{ type }]);
    target.remove();
  });
});
