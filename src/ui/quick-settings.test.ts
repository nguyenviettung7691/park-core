// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SettingsSaveV1 } from '../runtime-types';
import { vi as copy } from '../messages';
import { calibrationForProfile } from '../input/profiles';
import { DEFAULT_DEVICE_CONTEXT, setDeviceContext } from './control-text';
import {
  bindQuickSettingKeys, renderQuickSettings, sensorsOn, toggleQuickSetting, type QuickSetting,
} from './quick-settings';

const base: SettingsSaveV1 = {
  version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
  cameraMode: 'driver', overhead: false, trajectory: false,
  inputSource: 'keyboard', resolutionScale: 1,
} as SettingsSaveV1;

const changed: Record<QuickSetting, Partial<SettingsSaveV1>> = {
  camera: { cameraMode: 'chase' },
  overhead: { overhead: true },
  'reversing-camera': { reversingCamera: true },
  trajectory: { trajectory: true },
  sensors: { sensors: false },
  mute: { muted: true },
};

describe('toggleQuickSetting', () => {
  for (const setting of ['camera', 'overhead', 'reversing-camera', 'trajectory', 'sensors', 'mute'] as const) {
    it(`${setting} flips only its own field and toggles back`, () => {
      const once = toggleQuickSetting(base, setting);
      expect(once).toEqual({ ...base, ...changed[setting] });
      // Some are absent by default (sensors on, reversing camera off); toggling back writes them out.
      const back = setting === 'sensors' ? { ...base, sensors: true }
        : setting === 'reversing-camera' ? { ...base, reversingCamera: false } : base;
      expect(toggleQuickSetting(once, setting)).toEqual(back);
    });
  }

  it('sensors reads as on while absent and toggles from there', () => {
    expect(sensorsOn(base)).toBe(true);
    expect(sensorsOn({ ...base, sensors: false })).toBe(false);
    expect(toggleQuickSetting(base, 'sensors').sensors).toBe(false);
    expect(toggleQuickSetting({ ...base, sensors: false }, 'sensors').sensors).toBe(true);
  });

  it('camera toggles chase back to driver', () => {
    expect(toggleQuickSetting({ ...base, cameraMode: 'chase' }, 'camera').cameraMode).toBe('driver');
  });
});

describe('bindQuickSettingKeys', () => {
  let canvas: HTMLElement;
  let controller: AbortController;
  let toggled: QuickSetting[];

  beforeEach(() => {
    document.body.innerHTML = '<canvas id="c" tabindex="0"></canvas><input id="i">';
    canvas = document.getElementById('c')!;
    canvas.focus();
    controller = new AbortController();
    toggled = [];
    bindQuickSettingKeys(canvas, (setting) => toggled.push(setting), controller.signal);
  });
  afterEach(() => { controller.abort(); document.body.innerHTML = ''; });

  const press = (code: string, init: KeyboardEventInit = {}, target: HTMLElement = canvas) => {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  for (const [code, setting] of [
    ['KeyC', 'camera'], ['KeyO', 'overhead'], ['KeyU', 'reversing-camera'], ['KeyT', 'trajectory'], ['KeyR', 'sensors'], ['KeyN', 'mute'],
  ] as const) {
    it(`${code} toggles ${setting} once and prevents default`, () => {
      const event = press(code);
      expect(toggled).toEqual([setting]);
      expect(event.defaultPrevented).toBe(true);
    });
  }

  it('KeyV calls onFullscreen once, not onToggle, and ignores repeats', () => {
    const onFullscreen = vi.fn();
    controller.abort();
    controller = new AbortController();
    bindQuickSettingKeys(canvas, (setting) => toggled.push(setting), controller.signal, onFullscreen);
    const event = press('KeyV');
    press('KeyV', { repeat: true });
    expect(onFullscreen).toHaveBeenCalledOnce();
    expect(event.defaultPrevented).toBe(true);
    expect(toggled).toEqual([]);
  });

  it('ignores repeats and modifier chords', () => {
    press('KeyO', { repeat: true });
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      expect(press('KeyO', init).defaultPrevented).toBe(false);
    }
    expect(toggled).toEqual([]);
  });

  it('ignores a target that is not the focused element', () => {
    document.getElementById('i')!.focus();
    press('KeyO');
    expect(toggled).toEqual([]);
  });

  it('ignores the key while an input elsewhere has focus', () => {
    document.getElementById('i')!.focus();
    const event = press('KeyC');
    expect(toggled).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores other keys without preventing default', () => {
    for (const code of ['KeyW', 'KeyF', 'KeyM', 'Space', 'KeyQ', 'ArrowUp']) {
      expect(press(code).defaultPrevented).toBe(false);
    }
    expect(toggled).toEqual([]);
  });

  it('stops after the signal aborts', () => {
    controller.abort();
    press('KeyO');
    expect(toggled).toEqual([]);
  });
});

describe('renderQuickSettings', () => {
  const order: QuickSetting[] = ['camera', 'overhead', 'reversing-camera', 'trajectory', 'sensors', 'mute'];
  const chip = (el: HTMLElement, s: QuickSetting) => el.querySelector<HTMLElement>(`[data-quick-setting="${s}"]`)!;

  it('renders the tag then six chips in order with keycaps', () => {
    const ctl = new AbortController();
    const { element } = renderQuickSettings(base, { interactive: true, signal: ctl.signal });
    expect(element.getAttribute('role')).toBe('group');
    expect(element.getAttribute('aria-label')).toBe(copy.quickSettings);
    expect(element.children[0].textContent).toBe(copy.quickSettings);
    const chips = [...element.querySelectorAll('[data-quick-setting]')];
    expect(chips.map((c) => c.getAttribute('data-quick-setting'))).toEqual(order);
    expect(chips.map((c) => c.querySelector('kbd.keycap')?.textContent)).toEqual(['C', 'O', 'U', 'T', 'R', 'N']);
    expect(chip(element, 'camera').textContent).toContain(`${copy.viewTab}: ${copy.driverCamera}`);
  });

  it('keycaps follow the device, also while the strip is on screen (#141)', () => {
    const ctl = new AbortController();
    const { element } = renderQuickSettings(base, { interactive: false, signal: ctl.signal });
    const caps = () => [...element.querySelectorAll('kbd.keycap')].map((cap) => cap.textContent);
    expect(caps()).toEqual(['C', 'O', 'U', 'T', 'R', 'N', 'V']);
    const pad = { ...DEFAULT_DEVICE_CONTEXT, source: 'gamepad' as const };
    setDeviceContext(pad);
    expect(caps()).toEqual(['Menu ↑', 'Menu →', 'Menu Y', 'Menu ←', 'Menu ↓', 'N', 'V']);
    setDeviceContext({ ...pad, kind: 'wheel', calibration: { ...calibrationForProfile('logitech-g29', 'g29'), camera360Button: 10 } });
    expect(caps()).toEqual(['C', 'nút 10', 'U', 'T', 'R', 'N', 'V']);
    ctl.abort();
    setDeviceContext(DEFAULT_DEVICE_CONTEXT);
    expect(caps()).toEqual(['C', 'nút 10', 'U', 'T', 'R', 'N', 'V']);
  });

  it('interactive chips are buttons that call onToggle and reflect aria-pressed', () => {
    const ctl = new AbortController();
    const onToggle = vi.fn();
    const on = { ...base, overhead: true, trajectory: false, muted: true };
    const { element } = renderQuickSettings(on, { interactive: true, onToggle, signal: ctl.signal });
    for (const s of order) {
      const el = chip(element, s);
      expect(el.tagName).toBe('BUTTON');
      el.click();
      expect(onToggle).toHaveBeenLastCalledWith(s);
    }
    expect(chip(element, 'camera').hasAttribute('aria-pressed')).toBe(false);
    expect(chip(element, 'overhead').getAttribute('aria-pressed')).toBe('true');
    expect(chip(element, 'reversing-camera').getAttribute('aria-pressed')).toBe('false');
    expect(chip(element, 'trajectory').getAttribute('aria-pressed')).toBe('false');
    expect(chip(element, 'sensors').getAttribute('aria-pressed')).toBe('true');
    expect(chip(element, 'mute').getAttribute('aria-pressed')).toBe('false');
    expect(chip(element, 'mute').getAttribute('aria-label')).toContain(copy.audioTab);
  });

  it('update() changes state in place without replacing elements', () => {
    const ctl = new AbortController();
    const strip = renderQuickSettings(base, { interactive: true, signal: ctl.signal });
    const before = order.map((s) => chip(strip.element, s));
    strip.update({ ...base, cameraMode: 'chase', overhead: true, muted: true });
    expect(order.map((s) => chip(strip.element, s))).toEqual(before);
    expect(before[0].textContent).toContain(`${copy.viewTab}: ${copy.chaseCamera}`);
    expect(before[1].getAttribute('aria-pressed')).toBe('true');
    expect(before[2].getAttribute('aria-pressed')).toBe('false');
    expect(before[5].getAttribute('aria-pressed')).toBe('false');
  });

  it('non-interactive strip ends with a full-screen chip that follows setFullscreen', () => {
    const ctl = new AbortController();
    const strip = renderQuickSettings(base, { interactive: false, signal: ctl.signal });
    const fullscreen = chip(strip.element, 'fullscreen' as QuickSetting);
    expect(fullscreen.querySelector('kbd.keycap')?.textContent).toBe('V');
    expect(fullscreen.textContent).toContain(copy.quickFullscreen);
    expect(fullscreen.dataset.active).toBe('false');
    strip.setFullscreen(true);
    expect(fullscreen.dataset.active).toBe('true');
    strip.setFullscreen(false);
    expect(fullscreen.dataset.active).toBe('false');
  });

  it('interactive strip has no full-screen chip unless asked for', () => {
    const ctl = new AbortController();
    const { element } = renderQuickSettings(base, { interactive: true, signal: ctl.signal });
    expect(element.querySelector('[data-quick-setting="fullscreen"]')).toBeNull();
  });

  it('non-interactive strip has no buttons, is aria-hidden and marks data-active', () => {
    const ctl = new AbortController();
    const strip = renderQuickSettings({ ...base, trajectory: true }, { interactive: false, signal: ctl.signal });
    expect(strip.element.querySelector('button')).toBeNull();
    expect(strip.element.getAttribute('aria-hidden')).toBe('true');
    expect(chip(strip.element, 'trajectory').dataset.active).toBe('true');
    expect(chip(strip.element, 'overhead').dataset.active).toBe('false');
    strip.update({ ...base, overhead: true });
    expect(chip(strip.element, 'overhead').dataset.active).toBe('true');
  });
});
