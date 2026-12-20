// @vitest-environment jsdom
import { formatControls } from './control-text';
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen, type InputSetup } from './screens';
import type { ScreenContext, SettingsTab, ShellView } from '../runtime-types';
import { vi as messages } from '../messages';

afterEach(() => document.body.replaceChildren());

const context: ScreenContext = {
  onboarding: { dismissed: true, status: 'persistent' },
  onboardingResetRequested: false,
  progress: { version: 2, completedStages: [], lastVehicle: 'sedan', lastFreeDriveMap: 'garage', lastTimeOfDay: 'noon', lastWeather: 'clear', lastWorldElements: DEFAULT_WORLD_ELEMENTS },
  settings: {
    version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
    cameraMode: 'driver', overhead: false, trajectory: false,
    inputSource: 'keyboard', preset: 'high', resolutionScale: 1,
    frameRateCap: 'display', antialias: true,
    mirrorQuality: 'high', overheadQuality: 'high',
  },
  selectedStageId: 1,
  selectedVehicleId: 'sedan',
  selectedFreeDriveMap: 'garage',
  selectedConditions: { timeOfDay: 'noon', weather: 'clear' },
  selectedWorldElements: DEFAULT_WORLD_ELEMENTS,
  unlockedStageIds: [1],
  recordStatus: { progress: 'persistent', settings: 'persistent', calibration: 'persistent' },
  resetRequested: null,
};

const keyboardSetup = {
  source: 'keyboard' as const, index: null, devices: [], ready: true,
  savedCalibrationAvailable: false, lookButtonsMissing: false, profiles: [], matchedProfileId: null,
};

function mountSettings(
  tab: SettingsTab, screenContext: ScreenContext = context, input: InputSetup = keyboardSetup,
) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const view: ShellView = {
    state: { kind: 'menu' }, preview: 'closed',
    overlay: { kind: 'settings', tab, returnTo: { kind: 'menu' } },
  };
  const unmount = mountScreen(element, view.state, screenContext, action, view, input);
  return { element, action, unmount };
}

it('renders tabs as a tablist', () => {
  const { element } = mountSettings('view');
  const tablist = element.querySelector('[role="tablist"]');
  expect(tablist?.getAttribute('aria-label')).toBe(messages.settingsTabsLabel);
  const tabs = [...element.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  expect(tabs.map((tab) => tab.textContent)).toEqual([messages.viewTab, messages.audioTab, messages.inputTab]);
  expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
  expect(tabs.some((tab) => tab.hasAttribute('aria-pressed'))).toBe(false);
  expect(document.activeElement).toBe(tabs[0]);
  const panel = element.querySelector('[role="tabpanel"]')!;
  expect(panel.getAttribute('aria-labelledby')).toBe(tabs[0]!.id);
  expect(tabs[0]!.getAttribute('aria-controls')).toBe(panel.id);
  expect(element.querySelector('.popup-context')?.textContent).toBe('Cài đặt · Góc nhìn');
  const screen = element.querySelector('main')!;
  expect(screen.getAttribute('role')).toBe('dialog');
  expect(screen.getAttribute('aria-modal')).toBe('true');
  expect(screen.getAttribute('aria-label')).toBe(messages.settingsTitle);
  expect(screen.querySelectorAll('h1')).toHaveLength(1);
  expect(screen.querySelector('h1')?.textContent).toBe(messages.settingsTitle);
});

it('focuses the active tab and labels the badge for another tab', () => {
  const { element } = mountSettings('audio');
  const active = element.querySelector('[role="tab"][aria-selected="true"]');
  expect(active?.textContent).toBe(messages.audioTab);
  expect(document.activeElement).toBe(active);
  expect(element.querySelector('.popup-context')?.textContent).toBe(`Cài đặt · ${messages.audioTab}`);
});

it('arrow keys switch tabs', () => {
  const { element, action } = mountSettings('view');
  const view = element.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')!;
  view.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(action).toHaveBeenLastCalledWith({ type: 'open-settings', tab: 'audio' });
  view.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  expect(action).toHaveBeenLastCalledWith({ type: 'open-settings', tab: 'input' });
  element.querySelectorAll<HTMLButtonElement>('[role="tab"]')[1]!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'open-settings', tab: 'audio' });
});

it('groups the view tab', () => {
  const { element } = mountSettings('view');
  const cards = [...element.querySelectorAll('[role="tabpanel"] .popup-card')];
  expect(cards).toHaveLength(2);
  expect(cards.map((card) => card.querySelector('.popup-card-title')?.textContent))
    .toEqual([messages.settingsGroupView, messages.settingsGroupGraphics]);
  expect(cards[0]!.querySelector('#view-controls')).not.toBeNull();
  expect(cards[1]!.querySelector('#graphics-controls')).not.toBeNull();
});

it('switches keep checkbox semantics', () => {
  const { element } = mountSettings('view');
  const overhead = element.querySelector<HTMLInputElement>('#overhead-view')!;
  expect(overhead.matches('input[type="checkbox"][role="switch"]')).toBe(true);
  expect(element.querySelector('label[for="overhead-view"]')?.textContent).toBe(messages.overheadView);
  expect(overhead.labels?.[0]?.textContent).toBe(messages.overheadView);
  expect(overhead.closest('.setting-row.setting-switch')?.querySelector('.switch-track')).not.toBeNull();
  expect(element.querySelector('#camera-mode')?.closest('.setting-row')).not.toBeNull();
});

it('slider readout updates on input and saves on change', () => {
  const { element, action } = mountSettings('view');
  const fov = element.querySelector<HTMLInputElement>('#driver-fov')!;
  const readout = element.querySelector<HTMLOutputElement>('output[for="driver-fov"]')!;
  expect(fov.closest('.setting-slider')).not.toBeNull();
  expect(readout.textContent).toBe('60°');
  expect(fov.style.getPropertyValue('--fill')).toBe('33.33%');
  action.mockClear();
  fov.value = '72';
  fov.dispatchEvent(new Event('input'));
  expect(readout.textContent).toBe('72°');
  expect(fov.style.getPropertyValue('--fill')).toBe('73.33%');
  expect(action).not.toHaveBeenCalled();
  fov.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenCalledTimes(1);
  expect(action).toHaveBeenCalledWith({
    type: 'update-settings', settings: expect.objectContaining({ driverFovDeg: 72 }),
  });
});

it('formats seat readouts with a sign and follows reset', () => {
  const { element } = mountSettings('view', {
    ...context,
    settings: { ...context.settings, seatPositions: { sedan: { foreAftCm: 4, heightCm: -2 } } },
  });
  const foreAft = element.querySelector('output[for="seat-fore-aft"]')!;
  const height = element.querySelector('output[for="seat-height"]')!;
  expect(foreAft.textContent).toBe('+4 cm');
  expect(height.textContent).toBe('−2 cm');
  element.querySelector<HTMLButtonElement>('#reset-seat')!.click();
  expect(foreAft.textContent).toBe('0 cm');
  expect(height.textContent).toBe('0 cm');
});

it('shows percent readouts and dims the audio card when muted', () => {
  const { element, action } = mountSettings('audio');
  const cards = element.querySelectorAll('[role="tabpanel"] .popup-card');
  expect(cards).toHaveLength(1);
  const card = cards[0]!;
  expect(card.querySelector('.popup-card-title')?.textContent).toBe(messages.settingsGroupAudio);
  expect(element.querySelector('output[for="volume"]')?.textContent).toBe('50%');
  expect(card.hasAttribute('data-muted')).toBe(false);
  const mute = element.querySelector<HTMLInputElement>('#mute-audio')!;
  mute.checked = true;
  mute.dispatchEvent(new Event('change'));
  expect(card.hasAttribute('data-muted')).toBe(true);
  expect(element.querySelector<HTMLInputElement>('#volume')!.disabled).toBe(false);
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings', settings: expect.objectContaining({ muted: true }),
  });
});

it('input tab has the controls guide', () => {
  const { element } = mountSettings('input');
  const card = element.querySelector('[role="tabpanel"] .popup-card')!;
  expect(card.querySelector('.popup-card-title')?.textContent).toBe(messages.settingsGroupInput);
  expect(card.querySelector('#input-source')).not.toBeNull();
  const guide = card.querySelector('details.controls-guide')!;
  expect(guide.querySelector('summary')?.textContent).toBe(messages.fullControls);
  expect(guide.querySelector('ul.controls-guide-list')?.textContent).toBe(formatControls(messages.controlsHelp));
});

it('escape cancels a pending record reset', () => {
  const { element, action } = mountSettings('view', {
    ...context,
    recordStatus: { ...context.recordStatus, settings: 'reset-required' },
    resetRequested: 'settings',
  });
  const confirm = element.querySelector('[data-confirm-reset="settings"]');
  expect(confirm).not.toBeNull();
  expect(document.activeElement).toBe(confirm);
  element.querySelector('main')!.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
  expect(action).toHaveBeenCalledWith({ type: 'cancel-reset' });
  expect(action).not.toHaveBeenCalledWith({ type: 'close-overlay' });
});

it('escape closes the popup when nothing is pending', () => {
  const { element, action } = mountSettings('view');
  element.querySelector('main')!.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
  expect(action).toHaveBeenCalledWith({ type: 'close-overlay' });
});

it('header close and back both close the overlay', () => {
  const { element, action } = mountSettings('view');
  const close = element.querySelector<HTMLButtonElement>(`button[aria-label="${messages.popupClose}"]`)!;
  close.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'close-overlay' });
  action.mockClear();
  const back = [...element.querySelectorAll<HTMLButtonElement>('button')]
    .find((button) => button.textContent === messages.tutorialBack)!;
  expect(back.classList.contains('quiet-action')).toBe(true);
  back.click();
  expect(action).toHaveBeenCalledWith({ type: 'close-overlay' });
});

it('mounts help in the same frame with its own badge', () => {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const view: ShellView = {
    state: { kind: 'menu' }, preview: 'closed', overlay: { kind: 'help', origin: 'menu' },
  };
  mountScreen(element, view.state, context, action, view);
  const screen = element.querySelector('main')!;
  expect(screen.classList.contains('app-popup')).toBe(true);
  expect(screen.getAttribute('aria-label')).toBe(messages.help);
  expect(element.querySelector('.popup-context')?.textContent).toBe(messages.help);
  expect(document.activeElement?.classList.contains('popup-close')).toBe(false);
  element.querySelector<HTMLButtonElement>('.popup-close')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'close-overlay' });
});

it('escape cancels a pending onboarding reset in help', () => {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const view: ShellView = {
    state: { kind: 'menu' }, preview: 'closed', overlay: { kind: 'help', origin: 'menu' },
  };
  mountScreen(element, view.state, { ...context, onboardingResetRequested: true }, action, view);
  expect(document.activeElement?.textContent).toBe(messages.tutorialRecordConfirm);
  element.querySelector('main')!.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
  expect(action).toHaveBeenCalledWith({ type: 'cancel-onboarding-reset' });
  expect(action).not.toHaveBeenCalledWith({ type: 'close-overlay' });
});

it('input tab shows the gamepad guide for the gamepad source', () => {
  const { element } = mountSettings('input', context, { ...keyboardSetup, source: 'gamepad' });
  expect(element.querySelector('details.controls-guide .gamepad-guide')).not.toBeNull();
});
