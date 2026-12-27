import { vi } from '../messages';
import type { SettingsSaveV1 } from '../runtime-types';
import type { ViewSwitch } from '../contracts';
import { controlShortLabel, type ControlAction } from '../input/bindings';
import { getDeviceContext, onDeviceContextChange } from './control-text';

export type QuickSetting = ViewSwitch | 'mute';

/** Sensors default to on: only an explicit `false` turns them off. */
export function sensorsOn(settings: SettingsSaveV1): boolean {
  return settings.sensors !== false;
}

/** So do the steering cues. */
export function steeringCuesOn(settings: SettingsSaveV1): boolean {
  return settings.steeringCues !== false;
}

/** The reversing camera, like the 360° one, is off until the learner switches it on. */
export function reversingCameraOn(settings: SettingsSaveV1): boolean {
  return settings.reversingCamera === true;
}

/** Flips one in-session quick setting; every other field is left untouched. */
export function toggleQuickSetting(settings: SettingsSaveV1, setting: QuickSetting): SettingsSaveV1 {
  switch (setting) {
    case 'camera':
      return { ...settings, cameraMode: settings.cameraMode === 'driver' ? 'chase' : 'driver' };
    case 'overhead':
      return { ...settings, overhead: !settings.overhead };
    case 'reversing-camera':
      return { ...settings, reversingCamera: !reversingCameraOn(settings) };
    case 'trajectory':
      return { ...settings, trajectory: !settings.trajectory };
    case 'sensors':
      return { ...settings, sensors: !sensorsOn(settings) };
    case 'mute':
      return { ...settings, muted: !settings.muted };
  }
}

/** V toggles full screen; it is a browser action, not a saved setting. */
const FULLSCREEN_KEY = 'KeyV';

const QUICK_SETTING_KEYS: Readonly<Record<string, QuickSetting>> = {
  KeyC: 'camera', KeyO: 'overhead', KeyU: 'reversing-camera', KeyT: 'trajectory', KeyR: 'sensors', KeyN: 'mute',
};

/** C/O/U/T/R/N toggle a quick setting and V full screen while `target` is the focused element. Never repeats. */
export function bindQuickSettingKeys(
  target: HTMLElement, onToggle: (setting: QuickSetting) => void, signal: AbortSignal,
  onFullscreen?: () => void,
): void {
  target.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Focus in an input/select/textarea/contenteditable means the target is not active.
    if (target.ownerDocument.activeElement !== target) return;
    const setting = QUICK_SETTING_KEYS[event.code];
    if (setting === undefined && !(event.code === FULLSCREEN_KEY && onFullscreen)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (setting === undefined) onFullscreen?.();
    else onToggle(setting);
  }, { signal });
}

export interface QuickSettingsStrip {
  readonly element: HTMLElement;
  update(settings: SettingsSaveV1): void;
  /** Marks the full-screen chip, when the strip has one. */
  setFullscreen(active: boolean): void;
}

const CHIPS: ReadonlyArray<{ setting: QuickSetting; action: ControlAction }> = [
  { setting: 'camera', action: 'cameraView' },
  { setting: 'overhead', action: 'camera360' },
  { setting: 'reversing-camera', action: 'reversingCamera' },
  { setting: 'trajectory', action: 'trajectory' },
  { setting: 'sensors', action: 'sensors' },
  { setting: 'mute', action: 'sound' },
];

function chipLabel(setting: QuickSetting, settings: SettingsSaveV1): string {
  switch (setting) {
    case 'camera':
      return `${vi.viewTab}: ${settings.cameraMode === 'driver' ? vi.driverCamera : vi.chaseCamera}`;
    case 'overhead': return vi.quickOverhead;
    case 'reversing-camera': return vi.quickReversingCamera;
    case 'trajectory': return vi.aidTrajectory;
    case 'sensors': return vi.quickSensors;
    case 'mute': return vi.audioTab;
  }
}

/** Camera has no on/off state, so it is never "pressed"; mute reads as on while sound is on. */
function chipOn(setting: QuickSetting, settings: SettingsSaveV1): boolean | null {
  switch (setting) {
    case 'camera': return null;
    case 'overhead': return settings.overhead;
    case 'reversing-camera': return reversingCameraOn(settings);
    case 'trajectory': return settings.trajectory;
    case 'sensors': return sensorsOn(settings);
    case 'mute': return !settings.muted;
  }
}

/**
 * Chip strip for the quick settings, each with its control on the device in use.
 * Non-interactive (HUD) chips only show state.
 */
export function renderQuickSettings(
  settings: SettingsSaveV1,
  options: {
    interactive: boolean; onToggle?: (setting: QuickSetting) => void; onFullscreen?: () => void;
    signal: AbortSignal;
  },
): QuickSettingsStrip {
  const element = document.createElement('div');
  element.className = 'quick-settings';
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', vi.quickSettings);
  if (!options.interactive) element.setAttribute('aria-hidden', 'true');

  const tag = document.createElement('span');
  tag.className = 'quick-settings__tag';
  tag.textContent = vi.quickSettings;
  element.append(tag);

  const keycaps: { readonly node: HTMLElement; readonly action: ControlAction }[] = [];
  function addKeycap(action: ControlAction): HTMLElement {
    const node = document.createElement('kbd');
    node.className = 'keycap';
    keycaps.push({ node, action });
    return node;
  }
  const nameControls = (): void => keycaps.forEach(({ node, action }) => {
    node.textContent = controlShortLabel(action, getDeviceContext());
  });

  const refreshers = CHIPS.map(({ setting, action }) => {
    const chip = document.createElement(options.interactive ? 'button' : 'span');
    chip.className = 'quick-chip';
    chip.dataset.quickSetting = setting;
    const label = document.createElement('span');
    label.className = 'quick-chip__label';
    chip.append(label, addKeycap(action));
    if (chip instanceof HTMLButtonElement) {
      chip.type = 'button';
      chip.addEventListener('click', () => options.onToggle?.(setting), { signal: options.signal });
    }
    element.append(chip);
    return (next: SettingsSaveV1): void => {
      const text = chipLabel(setting, next);
      const on = chipOn(setting, next);
      label.textContent = text;
      if (options.interactive) {
        chip.setAttribute('aria-label', text);
        if (on !== null) chip.setAttribute('aria-pressed', String(on));
      } else {
        chip.dataset.active = String(on === true);
      }
    };
  });

  // Full screen has no saved state: the HUD strip shows it, an interactive strip only when it can act.
  let fullscreenChip: HTMLElement | null = null;
  if (!options.interactive || options.onFullscreen) {
    const chip = document.createElement(options.interactive ? 'button' : 'span');
    chip.className = 'quick-chip';
    chip.dataset.quickSetting = 'fullscreen';
    const label = document.createElement('span');
    label.className = 'quick-chip__label';
    label.textContent = vi.quickFullscreen;
    chip.append(label, addKeycap('fullscreen'));
    if (chip instanceof HTMLButtonElement) {
      chip.type = 'button';
      chip.setAttribute('aria-label', vi.quickFullscreen);
      chip.addEventListener('click', () => options.onFullscreen?.(), { signal: options.signal });
    } else chip.dataset.active = 'false';
    element.append(chip);
    fullscreenChip = chip;
  }
  const setFullscreen = (active: boolean): void => {
    if (!fullscreenChip) return;
    if (options.interactive) fullscreenChip.setAttribute('aria-pressed', String(active));
    else fullscreenChip.dataset.active = String(active);
  };

  const update = (next: SettingsSaveV1): void => refreshers.forEach((refresh) => refresh(next));
  update(settings);
  nameControls();
  onDeviceContextChange(nameControls, options.signal);
  return { element, update, setFullscreen };
}
