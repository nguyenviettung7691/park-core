// @vitest-environment jsdom
import { describe, expect, it, vi as spy } from 'vitest';
import { KEYBOARD_BINDINGS, type ControlAction, type DeviceContext } from '../input/bindings';
import { claimedButtons, lampBinding } from '../input/lamp-buttons';
import { calibrationForProfile } from '../input/profiles';
import { switchBinding } from '../input/switch-buttons';
import { vi } from '../messages';
import {
  controlTokens, DEFAULT_DEVICE_CONTEXT, formatControls, getDeviceContext, onDeviceContextChange,
  renderControls, setDeviceContext,
} from './control-text';

const calibration = calibrationForProfile('xbox-series-x', 'xbox');
const claimed = claimedButtons(calibration);
const gamepad: DeviceContext = {
  source: 'gamepad', kind: 'gamepad', calibration,
  lamps: lampBinding(calibration, true, claimed), switches: switchBinding(calibration, true, claimed),
};
const wheelCal = calibrationForProfile('logitech-g29', 'g29');
const wheel: DeviceContext = { source: 'gamepad', kind: 'wheel', calibration: wheelCal, lamps: null, switches: null };

describe('formatControls', () => {
  it('names the key for each device', () => {
    const template = 'Thắt dây an toàn ({seatbelt})';
    expect(formatControls(template, DEFAULT_DEVICE_CONTEXT)).toBe('Thắt dây an toàn (B)');
    expect(formatControls(template, gamepad)).toBe('Thắt dây an toàn (R3 + D-pad Trái)');
  });

  it('names the keyboard key without a note for {kb:action}', () => {
    expect(formatControls('{kb:acknowledge}', gamepad)).toBe('F');
    const holder = document.createElement('p');
    holder.append(renderControls('{kb:acknowledge}', gamepad));
    expect(holder.textContent).toBe('F');
  });

  it('leaves text without tokens and foreign placeholders unchanged', () => {
    expect(formatControls('Tiến (D) vào ô', gamepad)).toBe('Tiến (D) vào ô');
    expect(formatControls('Nhấn {button} để xác nhận', gamepad)).toBe('Nhấn {button} để xác nhận');
  });

  it('reads the stored context by default', () => {
    setDeviceContext(gamepad);
    expect(formatControls('{handbrake}')).toBe('A');
    setDeviceContext(DEFAULT_DEVICE_CONTEXT);
    expect(formatControls('{handbrake}')).toBe('Space');
  });

  it('emits plain text with no markup for any action on any device', () => {
    for (const ctx of [DEFAULT_DEVICE_CONTEXT, gamepad, wheel]) {
      for (const action of Object.keys(KEYBOARD_BINDINGS) as ControlAction[]) {
        const text = formatControls(`{${action}}`, ctx);
        expect(text, action).not.toMatch(/[<>]/);
        expect(text, action).not.toMatch(/\(\s*\)/);
        expect(text.length, action).toBeGreaterThan(0);
      }
    }
  });
});

describe('renderControls', () => {
  it('turns each cap into a keycap and keeps the text equal to the plain output', () => {
    const template = 'Bật ({ignition}) rồi chạy';
    const holder = document.createElement('p');
    holder.append(renderControls(template, gamepad));
    expect([...holder.querySelectorAll('kbd.keycap')].map((k) => k.textContent)).toEqual(['R3', 'D-pad Phải']);
    expect(holder.textContent).toBe(formatControls(template, gamepad));
  });

  it('puts the keyboard note outside the keycap', () => {
    const holder = document.createElement('p');
    holder.append(renderControls('{sound}', gamepad));
    expect(holder.querySelector('kbd')?.textContent).toBe('N');
    expect(holder.textContent).toBe('N (bàn phím)');
  });
});

describe('device context store', () => {
  it('notifies only when the resolved labels change', () => {
    setDeviceContext(DEFAULT_DEVICE_CONTEXT);
    const listener = spy.fn();
    const abort = new AbortController();
    onDeviceContextChange(listener, abort.signal);
    setDeviceContext({ ...DEFAULT_DEVICE_CONTEXT });
    expect(listener).not.toHaveBeenCalled();
    setDeviceContext(gamepad);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getDeviceContext().source).toBe('gamepad');
    abort.abort();
    setDeviceContext(DEFAULT_DEVICE_CONTEXT);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('message templates', () => {
  it('only use known control actions (or the placeholders {button} and {level}, and those of the attempt from above)', () => {
    const known = new Set<string>([...Object.keys(KEYBOARD_BINDINGS), 'button', 'level']);
    // Filled in by src/ui/attempt-path-view.ts.
    const ofPath = new Set(['seconds', 'metres', 'side', 'what', 'count']);
    for (const [key, value] of Object.entries(vi)) {
      if (typeof value !== 'string') continue;
      for (const match of value.matchAll(/\{(?:kb:)?([A-Za-z0-9]+)\}/g)) {
        expect(known.has(match[1]!) || (key.startsWith('path') && ofPath.has(match[1]!)), `${key}: {${match[1]}}`).toBe(true);
      }
    }
  });

  it('has no hard-coded key letters in parentheses (gear letters D and R and the keyboard-only S pedal excepted)', () => {
    for (const [key, value] of Object.entries(vi)) {
      if (typeof value !== 'string') continue;
      const letters = [...value.matchAll(/\(([A-Z])\)/g)].map((m) => m[1]!).filter((l) => l !== 'D' && l !== 'R' && l !== 'S');
      expect(letters, key).toEqual([]);
    }
  });

  it('controlTokens lists the actions a template uses', () => {
    expect(controlTokens('{seatbelt} và {hazard}, {button}')).toEqual(['seatbelt', 'hazard']);
  });
});
