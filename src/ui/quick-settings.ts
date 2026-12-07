import type { SettingsSaveV1 } from '../runtime-types';

export type QuickSetting = 'camera' | 'overhead' | 'trajectory' | 'mute';

/** Flips one in-session quick setting; every other field is left untouched. */
export function toggleQuickSetting(settings: SettingsSaveV1, setting: QuickSetting): SettingsSaveV1 {
  switch (setting) {
    case 'camera':
      return { ...settings, cameraMode: settings.cameraMode === 'driver' ? 'chase' : 'driver' };
    case 'overhead':
      return { ...settings, overhead: !settings.overhead };
    case 'trajectory':
      return { ...settings, trajectory: !settings.trajectory };
    case 'mute':
      return { ...settings, muted: !settings.muted };
  }
}
