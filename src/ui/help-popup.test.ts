// @vitest-environment jsdom
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen, type InputSetup } from './screens';
import type { ScreenContext, ShellView } from '../runtime-types';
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

function mountHelp(screenContext: ScreenContext = context, input: InputSetup = keyboardSetup) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const view: ShellView = {
    state: { kind: 'menu' }, preview: 'closed', overlay: { kind: 'help', origin: 'menu' },
  };
  const unmount = mountScreen(element, view.state, screenContext, action, view, input);
  return { element, action, unmount };
}

const buttons = (element: HTMLElement) => [...element.querySelectorAll<HTMLButtonElement>('button')];
const byLabel = (element: HTMLElement, label: string) =>
  buttons(element).find((button) => button.textContent === label);

it('renders help', () => {
  const { element } = mountHelp();
  expect(element.querySelector('.popup-context')?.textContent).toBe(messages.help);
  expect(element.querySelector('h1')?.textContent).toBe(messages.help);
  const card = element.querySelector('.popup-card')!;
  expect(card.querySelector('.popup-card-title')?.textContent).toBe(messages.helpControlsHeading);
  expect(card.querySelector('ul.controls-guide-list')).not.toBeNull();
  expect(element.querySelector('.popup-callout--info')?.textContent).toBe(messages.sensorGuidance);
  expect(element.querySelector('.popup-callout--warn')?.textContent).toBe(messages.menuNotice);
  for (const label of [messages.replayTutorial, messages.tutorialRecordReset, messages.tutorialBack]) {
    expect(byLabel(element, label)).toBeDefined();
  }
  expect(byLabel(element, messages.replayTutorial)!.classList.contains('accent-action')).toBe(true);
});

it('shows the onboarding record status when not persistent', () => {
  const { element } = mountHelp({ ...context, onboarding: { dismissed: true, status: 'session-only' } });
  expect(element.querySelector('[role="status"]')?.textContent)
    .toBe(`${messages.tutorialRecord}: ${messages.sessionOnlyRecord}`);
});

it('request button asks for the reset', () => {
  const { element, action } = mountHelp();
  byLabel(element, messages.tutorialRecordReset)!.click();
  expect(action).toHaveBeenCalledWith({ type: 'request-onboarding-reset' });
});

it('escape closes help', () => {
  const { element, action } = mountHelp();
  element.querySelector('main')!.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
  expect(action).toHaveBeenCalledWith({ type: 'close-overlay' });
});

it('gamepad source shows the gamepad heading and guide', () => {
  const { element } = mountHelp(context, { ...keyboardSetup, source: 'gamepad', guideKind: 'wheel' });
  const card = element.querySelector('.popup-card')!;
  expect(card.querySelector('.popup-card-title')?.textContent).toBe(messages.helpGamepadHeading);
  expect(card.querySelector('.gamepad-guide svg[data-controller-kind="wheel"]')).not.toBeNull();
});

it('keyboard source keeps the keyboard guide', () => {
  const { element } = mountHelp();
  expect(element.querySelector('.popup-card-title')?.textContent).toBe(messages.helpControlsHeading);
  expect(element.querySelector('.gamepad-guide')).toBeNull();
});

it('links to the Vietnamese guide without changing the app', () => {
  const { element, action } = mountHelp();
  const links = [...element.querySelectorAll('a')];
  expect(links.map((link) => [link.getAttribute('href'), link.target, link.getAttribute('lang')])).toEqual([
    ['/guide/park-core-huong-dan-su-dung.pdf', '_blank', null],
  ]);
  for (const link of links) {
    expect(link.classList.contains('quiet-action')).toBe(true);
    // jsdom cannot open a tab.
    link.addEventListener('click', (event) => event.preventDefault());
    link.click();
  }
  expect(action).not.toHaveBeenCalled();
});
