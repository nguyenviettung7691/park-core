import type { VehicleId } from '../contracts';
import { reversingCameraOn, steeringCuesOn } from './quick-settings';
import { vi } from '../messages';
import { DEFAULT_DRIVING_VOLUME } from '../audio/mix';
import { DEFAULT_RUMBLE_INTENSITY } from '../haptics/rumble-model';
import { DEFAULT_DRIVER_FOV_DEG } from '../storage/persistence';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import type { ScreenAction, SettingsSaveV1 } from '../runtime-types';
import {
  applyGraphicsPreset,
  DEFAULT_GRAPHICS_CAPABILITIES,
  getGraphicsOptions,
  updateGraphicsSettings,
  type GraphicsOptions,
  type GraphicsPreset,
  type GraphicsSettings,
} from '../views/graphics-settings';

interface MountedGraphicsSettings {
  setDisabled(disabled: boolean): void;
  dispose(): void;
}

export interface MountedViewSettings {
  setGraphicsDisabled(disabled: boolean): void;
  dispose(): void;
}

const degrees = (value: number) => `${Math.round(value)}°`;
const percent = (value: number) => `${Math.round(value * 100)}%`;
/** Seat offset with an explicit sign: `+N cm`, `0 cm`, `−N cm` (U+2212). */
const centimetres = (value: number) =>
  value > 0 ? `+${value} cm` : value < 0 ? `\u2212${-value} cm` : '0 cm';

/** A titled settings card (`.popup-card`) appended to `parent`. */
function settingsCard(parent: HTMLElement, title: string): HTMLElement {
  const card = document.createElement('section');
  card.className = 'popup-card';
  const heading = document.createElement('h2');
  heading.className = 'popup-card-title';
  heading.textContent = title;
  card.append(heading);
  parent.append(card);
  return card;
}

function labelFor(id: string, text: string): HTMLLabelElement {
  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = text;
  return label;
}

/** Label left, select right. */
function settingRow(parent: HTMLElement, id: string, text: string, control: HTMLSelectElement) {
  const row = document.createElement('div');
  row.className = 'setting-row';
  control.id = id;
  control.name = id;
  row.append(labelFor(id, text), control);
  parent.append(row);
}

/** A native checkbox styled as a switch; the whole row is its label. */
function settingSwitch(parent: HTMLElement, id: string, text: string, input: HTMLInputElement) {
  const label = document.createElement('label');
  label.className = 'setting-row setting-switch';
  label.htmlFor = id;
  input.id = id;
  input.name = id;
  input.className = 'switch-input';
  input.setAttribute('role', 'switch');
  const name = document.createElement('span');
  name.className = 'setting-label';
  name.textContent = text;
  const track = document.createElement('span');
  track.className = 'switch-track';
  track.setAttribute('aria-hidden', 'true');
  label.append(name, input, track);
  parent.append(label);
}

/** Label and live readout on one line, full-width range below; returns the readout sync. */
function settingSlider(
  parent: HTMLElement, id: string, text: string, input: HTMLInputElement,
  format: (value: number) => string, signal: AbortSignal,
): () => void {
  const wrapper = document.createElement('div');
  wrapper.className = 'setting-slider';
  const head = document.createElement('div');
  head.className = 'setting-slider-head';
  const readout = document.createElement('output');
  readout.className = 'setting-value';
  readout.setAttribute('for', id);
  readout.setAttribute('aria-hidden', 'true');
  input.id = id;
  input.name = id;
  function sync() {
    const value = input.valueAsNumber;
    const min = Number(input.min);
    const span = Number(input.max) - min;
    const fill = span > 0 ? ((value - min) / span) * 100 : 0;
    const text = format(value);
    readout.textContent = text;
    input.setAttribute('aria-valuetext', text);
    input.style.setProperty('--fill', `${Number(fill.toFixed(2))}%`);
  }
  input.addEventListener('input', sync, { signal });
  sync();
  head.append(labelFor(id, text), readout);
  wrapper.append(head, input);
  parent.append(wrapper);
  return sync;
}

interface ResetButton {
  readonly button: HTMLButtonElement;
  /** Whether there is something to reset now. */
  readonly needed: () => boolean;
}

/**
 * A button that puts one setting back. It is off while there is nothing to put back, but stays in the keyboard's way:
 * a focused button that is `disabled` loses the focus, and with it the popup (#233).
 */
function resetButton(
  parent: HTMLElement, id: string, text: string, needed: () => boolean, reset: () => void, signal: AbortSignal,
): ResetButton {
  const button = document.createElement('button');
  button.type = 'button'; button.id = id; button.textContent = text;
  button.className = 'quiet-action';
  button.addEventListener('click', () => { if (needed()) reset(); }, { signal });
  parent.append(button);
  return { button, needed };
}

/** One settings copy shared by the view and graphics cards, so each sends the other's edits too. */
interface SharedSettings {
  current: SettingsSaveV1;
}

function mountGraphicsSettings(
  root: HTMLElement,
  shared: SharedSettings,
  onAction: (action: ScreenAction) => void,
  disabled: boolean,
): MountedGraphicsSettings {
  const listeners = new AbortController();
  const card = settingsCard(root, vi.settingsGroupGraphics);
  const group = document.createElement('div');
  group.id = 'graphics-controls';
  group.className = 'settings-controls';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', vi.graphicsSettings);
  const capabilities = DEFAULT_GRAPHICS_CAPABILITIES;
  const options: GraphicsOptions = getGraphicsOptions(capabilities);

  function select(
    id: string,
    text: string,
    choices: readonly { readonly value: string; readonly label: string; readonly disabled?: boolean }[],
    value: string,
    update: (value: string) => void,
  ) {
    const control = document.createElement('select');
    for (const choice of choices) {
      const option = document.createElement('option');
      option.value = choice.value;
      option.textContent = choice.label;
      option.disabled = choice.disabled ?? false;
      control.append(option);
    }
    control.value = value;
    control.disabled = disabled;
    control.addEventListener('change', () => update(control.value), { signal: listeners.signal });
    settingRow(group, id, text, control);
    return control;
  }
  function syncControls() {
    preset.value = shared.current.preset;
    scale.value = String(shared.current.resolutionScale);
    frameRate.value = String(shared.current.frameRateCap);
    antialias.checked = shared.current.antialias;
    mirror.value = shared.current.mirrorQuality;
    overhead.value = shared.current.overheadQuality;
  }
  function saveGraphics(graphics: GraphicsSettings) {
    shared.current = { ...shared.current, ...graphics };
    syncControls();
    onAction({ type: 'update-settings', settings: shared.current });
  }
  function changeGraphics(patch: Partial<Omit<GraphicsSettings, 'preset'>>) {
    saveGraphics(updateGraphicsSettings(shared.current, patch, capabilities));
  }

  const preset = select('graphics-preset', vi.graphicsPreset, [
    { value: 'custom', label: vi.graphicsPresetCustom, disabled: true },
    { value: 'high', label: vi.graphicsPresetHigh },
    { value: 'balanced', label: vi.graphicsPresetBalanced },
    { value: 'performance', label: vi.graphicsPresetPerformance },
  ], shared.current.preset, (value) => {
    if (value === 'high' || value === 'balanced' || value === 'performance') {
      saveGraphics(applyGraphicsPreset(value as Exclude<GraphicsPreset, 'custom'>, capabilities));
    } else syncControls();
  });
  const scale = select('resolution-scale', vi.renderScale,
    options.resolutionScales.map((value) => ({
      value: String(value), label: `${Math.round(value * 100)}%`,
    })),
    String(shared.current.resolutionScale),
    (value) => {
      const next = options.resolutionScales.find((candidate) => String(candidate) === value);
      if (next !== undefined) changeGraphics({ resolutionScale: next });
      else syncControls();
    });
  const frameRate = select('frame-rate-cap', vi.frameRateCap,
    options.frameRateCaps.map((value) => ({
      value: String(value),
      label: value === 'display' ? vi.displaySync : `${value} FPS`,
    })),
    String(shared.current.frameRateCap),
    (value) => {
      const next = options.frameRateCaps.find((candidate) => String(candidate) === value);
      if (next !== undefined) changeGraphics({ frameRateCap: next });
      else syncControls();
    });
  const antialias = document.createElement('input');
  antialias.type = 'checkbox';
  antialias.checked = shared.current.antialias;
  antialias.disabled = disabled || !options.antialiasSupported;
  antialias.addEventListener('change', () => changeGraphics({ antialias: antialias.checked }), {
    signal: listeners.signal,
  });
  settingSwitch(group, 'anti-aliasing', vi.antialiasing, antialias);
  const qualityChoices = (values: GraphicsOptions['mirrorQualities']) => values.map((value) => ({
    value,
    label: value === 'high' ? vi.graphicsHigh : vi.graphicsLow,
  }));
  const mirror = select('mirror-quality', vi.mirrorQuality, qualityChoices(options.mirrorQualities),
    shared.current.mirrorQuality, (value) => {
      if (value === 'high' || value === 'low') changeGraphics({ mirrorQuality: value });
      else syncControls();
    });
  const overhead = select(
    'overhead-quality',
    vi.overheadQuality,
    qualityChoices(options.overheadQualities),
    shared.current.overheadQuality,
    (value) => {
      if (value === 'high' || value === 'low') changeGraphics({ overheadQuality: value });
      else syncControls();
    },
  );
  const benchmarkRoot = document.createElement('div');
  benchmarkRoot.id = 'graphics-benchmark-root';
  benchmarkRoot.hidden = true;
  const benchmarkToggle = document.createElement('button');
  benchmarkToggle.id = 'graphics-benchmark-toggle';
  benchmarkToggle.type = 'button';
  benchmarkToggle.className = 'quiet-action';
  benchmarkToggle.textContent = vi.graphicsBenchmarkTitle;
  benchmarkToggle.disabled = disabled;
  benchmarkToggle.setAttribute('aria-controls', benchmarkRoot.id);
  benchmarkToggle.setAttribute('aria-expanded', 'false');
  benchmarkToggle.addEventListener('click', () => {
    benchmarkRoot.hidden = !benchmarkRoot.hidden;
    benchmarkToggle.setAttribute('aria-expanded', String(!benchmarkRoot.hidden));
  }, { signal: listeners.signal });
  group.append(benchmarkToggle, benchmarkRoot);
  card.append(group);
  const controls: { disabled: boolean }[] = [
    preset, scale, frameRate, antialias, mirror, overhead, benchmarkToggle,
  ];
  function setDisabled(value: boolean) {
    for (const control of controls) control.disabled = disabled || value;
  }
  syncControls();
  return {
    setDisabled,
    dispose() { listeners.abort(); card.remove(); },
  };
}

export function mountViewSettings(
  root: HTMLElement, initial: SettingsSaveV1, tab: 'view' | 'audio',
  onAction: (action: ScreenAction) => void,
  options: {
    readonly graphicsDisabled?: boolean;
    /** Driver seat controls for this vehicle; adjustable only while the car is held. */
    readonly seat?: { readonly vehicleId: VehicleId; readonly adjustable: boolean };
    /** Whether the paused drive's view is straight ahead; without it there is no drive, and no view to recenter. */
    readonly viewCentred?: boolean;
  } = {},
): MountedViewSettings {
  const shared: SharedSettings = { current: { ...initial } };
  const listeners = new AbortController();
  const card = settingsCard(root, tab === 'view' ? vi.settingsGroupView : vi.settingsGroupAudio);
  const group = document.createElement('div');
  group.id = 'view-controls';
  group.className = 'settings-controls';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', vi.viewSettings);
  const resets: ResetButton[] = [];
  const resetStatus = document.createElement('p');
  resetStatus.id = 'view-reset-status';
  resetStatus.setAttribute('role', 'status');
  /** `done` says what was reset. Any other change takes the line back: it may not be true any more. */
  function syncResets(done = '') {
    for (const { button, needed } of resets) button.setAttribute('aria-disabled', String(!needed()));
    resetStatus.textContent = done;
  }
  function change(patch: Partial<SettingsSaveV1>) {
    shared.current = { ...shared.current, ...patch };
    syncResets();
    onAction({ type: 'update-settings', settings: shared.current });
  }
  function checkbox(id: string, text: string, checked: boolean, update: (value: boolean) => void) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.addEventListener('change', () => update(input.checked), { signal: listeners.signal });
    settingSwitch(group, id, text, input);
    return input;
  }
  function range(id: string, text: string, value: number, min: number, max: number, step: number,
    format: (value: number) => string, update: (value: number) => void) {
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(value);
    input.addEventListener('change', () => update(input.valueAsNumber), { signal: listeners.signal });
    settingSlider(group, id, text, input, format, listeners.signal);
    return input;
  }
  function seatControls(vehicleId: VehicleId, adjustable: boolean) {
    const rangeM = deriveVehicleAssetContract(profiles[vehicleId]).seatRangeM;
    const saved = initial.seatPositions?.[vehicleId];
    const hint = document.createElement('p');
    hint.id = 'seat-adjust-hint';
    hint.textContent = vi.seatAdjustBlocked;
    hint.setAttribute('role', 'status');
    hint.hidden = adjustable;
    function slider(id: string, text: string, [minM, maxM]: readonly [number, number], valueCm: number) {
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(Math.round(minM * 100)); input.max = String(Math.round(maxM * 100));
      input.step = '1';
      input.value = String(valueCm);
      input.disabled = !adjustable;
      input.setAttribute('aria-describedby', hint.id);
      input.addEventListener('change', commit, { signal: listeners.signal });
      return { input, sync: settingSlider(group, id, text, input, centimetres, listeners.signal) };
    }
    function commit() {
      syncResets();
      onAction({ type: 'set-seat', seat: {
        foreAftCm: foreAft.input.valueAsNumber, heightCm: height.input.valueAsNumber,
      } });
    }
    const foreAft = slider('seat-fore-aft', vi.seatForeAft, rangeM.foreAft, saved?.foreAftCm ?? 0);
    const height = slider('seat-height', vi.seatHeight, rangeM.height, saved?.heightCm ?? 0);
    group.append(hint);
    return (parent: HTMLElement) => {
      const reset = resetButton(parent, 'reset-seat', vi.resetSeat,
        () => foreAft.input.valueAsNumber !== 0 || height.input.valueAsNumber !== 0, () => {
          foreAft.input.value = '0';
          height.input.value = '0';
          foreAft.sync();
          height.sync();
          onAction({ type: 'reset-seat' });
          syncResets(vi.resetSeatDone);
        }, listeners.signal);
      reset.button.disabled = !adjustable;
      reset.button.setAttribute('aria-describedby', hint.id);
      resets.push(reset);
    };
  }
  /** What puts the view, the angle, the mirrors and the seat back, with one line that says what was done. */
  function resetControls(fov: HTMLInputElement, seatReset?: (parent: HTMLElement) => void) {
    const row = document.createElement('div');
    row.className = 'setting-actions';
    if (options.viewCentred !== undefined) {
      let centred = options.viewCentred;
      resets.push(resetButton(row, 'recenter-view', vi.recenterView, () => !centred, () => {
        centred = true;
        onAction({ type: 'recenter-view' });
        syncResets(vi.recenterViewDone);
      }, listeners.signal));
    }
    const offsets = options.seat && initial.mirrorAdjustments?.[options.seat.vehicleId];
    let tilted = Object.values(offsets ?? {}).some(({ yawDeg, pitchDeg }) => yawDeg !== 0 || pitchDeg !== 0);
    resets.push(resetButton(row, 'reset-mirrors', vi.resetMirrors, () => tilted, () => {
      tilted = false;
      onAction({ type: 'reset-mirrors' });
      syncResets(vi.resetMirrorsDone);
    }, listeners.signal));
    resets.push(resetButton(row, 'reset-driver-fov', vi.resetDriverFov,
      () => shared.current.driverFovDeg !== DEFAULT_DRIVER_FOV_DEG, () => {
        // As if moved by hand: the readout follows the one event, the picture and the saved settings the other.
        fov.value = String(DEFAULT_DRIVER_FOV_DEG);
        fov.dispatchEvent(new Event('input'));
        fov.dispatchEvent(new Event('change'));
        syncResets(vi.resetDriverFovDone);
      }, listeners.signal));
    seatReset?.(row);
    group.append(row, resetStatus);
    syncResets();
  }
  if (tab === 'view') {
    const camera = document.createElement('select');
    for (const [value, text] of [['driver', vi.driverCamera], ['chase', vi.chaseCamera]]) {
      const option = document.createElement('option');
      option.value = value!; option.textContent = text!;
      camera.append(option);
    }
    camera.value = initial.cameraMode;
    camera.addEventListener('change', () => {
      if (camera.value !== 'driver' && camera.value !== 'chase') throw new RangeError('Invalid camera');
      change({ cameraMode: camera.value });
    }, { signal: listeners.signal });
    settingRow(group, 'camera-mode', vi.cameraMode, camera);
    checkbox('overhead-view', vi.overheadView, initial.overhead, (overhead) => change({ overhead }));
    checkbox('reversing-camera', vi.reversingCameraView, reversingCameraOn(initial), (reversingCamera) => change({ reversingCamera }));
    checkbox('trajectory-view', vi.trajectoryView, initial.trajectory, (trajectory) => change({ trajectory }));
    checkbox('steering-cues', vi.steeringCues, steeringCuesOn(initial), (steeringCues) => change({ steeringCues }));
    const fov = range('driver-fov', vi.driverFov, initial.driverFovDeg, 50, 80, 1, degrees,
      (driverFovDeg) => change({ driverFovDeg }));
    resetControls(fov, options.seat && seatControls(options.seat.vehicleId, options.seat.adjustable));
  } else {
    range('volume', vi.masterVolume, initial.volume, 0, 1, 0.05, percent, (volume) => change({ volume }));
    // Muted keeps the volume sliders usable; the card only dims them.
    card.toggleAttribute('data-muted', initial.muted);
    checkbox('mute-audio', vi.muteAll, initial.muted, (muted) => {
      card.toggleAttribute('data-muted', muted);
      change({ muted });
    });
    range('driving-volume', vi.drivingSoundsVolume, initial.drivingVolume ?? DEFAULT_DRIVING_VOLUME,
      0, 1, 0.05, percent, (drivingVolume) => change({ drivingVolume }));
    const rumbleOn = initial.rumbleEnabled ?? true;
    let intensity: HTMLInputElement | null = null;
    checkbox('rumble-enabled', vi.controllerRumble, rumbleOn, (rumbleEnabled) => {
      if (intensity) intensity.disabled = !rumbleEnabled;
      change({ rumbleEnabled });
    });
    intensity = range('rumble-intensity', vi.rumbleIntensity,
      initial.rumbleIntensity ?? DEFAULT_RUMBLE_INTENSITY, 0, 1, 0.05, percent,
      (rumbleIntensity) => change({ rumbleIntensity }));
    intensity.disabled = !rumbleOn;
    const note = document.createElement('p');
    note.id = 'rumble-note';
    note.textContent = vi.rumbleNote;
    group.append(note);
  }
  card.append(group);
  const graphics = tab === 'view'
    ? mountGraphicsSettings(root, shared, onAction, options.graphicsDisabled ?? false)
    : undefined;
  return {
    setGraphicsDisabled(disabled) { graphics?.setDisabled(disabled); },
    dispose() {
      listeners.abort();
      card.remove();
      graphics?.dispose();
    },
  };
}
