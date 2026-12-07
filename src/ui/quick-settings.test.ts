// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SettingsSaveV1 } from '../runtime-types';
import { bindQuickSettingKeys, toggleQuickSetting, type QuickSetting } from './quick-settings';

const base: SettingsSaveV1 = {
  version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
  cameraMode: 'driver', overhead: false, trajectory: false,
  inputSource: 'keyboard', resolutionScale: 1,
} as SettingsSaveV1;

const changed: Record<QuickSetting, Partial<SettingsSaveV1>> = {
  camera: { cameraMode: 'chase' },
  overhead: { overhead: true },
  trajectory: { trajectory: true },
  mute: { muted: true },
};

describe('toggleQuickSetting', () => {
  for (const setting of ['camera', 'overhead', 'trajectory', 'mute'] as const) {
    it(`${setting} flips only its own field and toggles back`, () => {
      const once = toggleQuickSetting(base, setting);
      expect(once).toEqual({ ...base, ...changed[setting] });
      expect(toggleQuickSetting(once, setting)).toEqual(base);
    });
  }

  it('camera toggles chase back to driver', () => {
    expect(toggleQuickSetting({ ...base, cameraMode: 'chase' }, 'camera').cameraMode).toBe('driver');
  });
});

describe('bindQuickSettingKeys', () => {
  let canvas: HTMLElement;
  let controller: AbortController;
  let toggled: QuickSetting[];

  beforeEach(() => {
    document.body.innerHTML = '<canvas id="c" tabindex="0"></canvas><input id="i"><div id="e" contenteditable="true"></div>';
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
    ['KeyC', 'camera'], ['KeyO', 'overhead'], ['KeyT', 'trajectory'], ['KeyN', 'mute'],
  ] as const) {
    it(`${code} toggles ${setting} once and prevents default`, () => {
      const event = press(code);
      expect(toggled).toEqual([setting]);
      expect(event.defaultPrevented).toBe(true);
    });
  }

  it('ignores repeats and modifier chords', () => {
    press('KeyO', { repeat: true });
    press('KeyO', { ctrlKey: true });
    press('KeyO', { metaKey: true });
    press('KeyO', { altKey: true });
    expect(toggled).toEqual([]);
  });

  it('ignores a target that is not the focused element', () => {
    document.getElementById('i')!.focus();
    press('KeyO');
    expect(toggled).toEqual([]);
  });

  it('ignores editable targets', () => {
    const input = document.getElementById('i') as HTMLInputElement;
    const editable = document.getElementById('e')!;
    input.focus();
    press('KeyO', {}, input);
    editable.focus();
    press('KeyO', {}, editable);
    expect(toggled).toEqual([]);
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
