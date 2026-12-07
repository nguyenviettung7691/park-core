import { describe, expect, it } from 'vitest';
import type { SettingsSaveV1 } from '../runtime-types';
import { toggleQuickSetting, type QuickSetting } from './quick-settings';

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
