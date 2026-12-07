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

function isEditable(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  if (target.closest('input, select, textarea') !== null) return true;
  return target instanceof HTMLElement && target.isContentEditable
    || target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

/** C/O/T/N toggle a quick setting while `target` is the focused element. Never repeats. */
export function bindQuickSettingKeys(
  target: HTMLElement, onToggle: (setting: QuickSetting) => void, signal: AbortSignal,
): void {
  target.addEventListener('keydown', (event) => {
    if (isEditable(event.target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (target.ownerDocument.activeElement !== target) return;
    const setting = QUICK_SETTING_KEYS[event.code];
    if (setting === undefined) return;
    event.preventDefault();
    if (event.repeat) return;
    onToggle(setting);
  }, { signal });
}
