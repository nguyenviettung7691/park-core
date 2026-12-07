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

const QUICK_SETTING_KEYS: Readonly<Record<string, QuickSetting>> = {
  KeyC: 'camera', KeyO: 'overhead', KeyT: 'trajectory', KeyN: 'mute',
};

/** C/O/T/N toggle a quick setting while `target` is the focused element. Never repeats. */
export function bindQuickSettingKeys(
  target: HTMLElement, onToggle: (setting: QuickSetting) => void, signal: AbortSignal,
): void {
  target.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Focus in an input/select/textarea/contenteditable means the target is not active.
    if (target.ownerDocument.activeElement !== target) return;
    const setting = QUICK_SETTING_KEYS[event.code];
    if (setting === undefined) return;
    event.preventDefault();
    if (event.repeat) return;
    onToggle(setting);
  }, { signal });
}
