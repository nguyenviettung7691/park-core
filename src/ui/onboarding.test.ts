// @vitest-environment jsdom
import { formatControls } from './control-text';
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import { mountOnboarding } from './onboarding';
import type { ScreenContext } from '../runtime-types';
import type { InputSetup } from './screens';
import { controllerProfiles } from '../input/profiles';
import { vi as messages } from '../messages';

afterEach(() => document.body.replaceChildren());
const context: ScreenContext = {
  progress: { version: 2, completedStages: [], lastVehicle: 'sedan', lastFreeDriveMap: 'garage', lastTimeOfDay: 'noon', lastWeather: 'clear', lastWorldElements: DEFAULT_WORLD_ELEMENTS },
  settings: { version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
    cameraMode: 'driver', overhead: false, trajectory: false,
    inputSource: 'keyboard', preset: 'high', resolutionScale: 1,
    frameRateCap: 'display', antialias: true,
    mirrorQuality: 'high', overheadQuality: 'high' },
  selectedStageId: 1, selectedVehicleId: 'sedan', selectedFreeDriveMap: 'garage',
  selectedConditions: { timeOfDay: 'noon', weather: 'clear' },
  selectedWorldElements: DEFAULT_WORLD_ELEMENTS, unlockedStageIds: [1],
  recordStatus: { progress: 'persistent', settings: 'persistent', calibration: 'persistent' },
  resetRequested: null, onboarding: { dismissed: false, status: 'persistent' },
  onboardingResetRequested: false,
};

it.each([0, 1, 2] as const)('offers skip and bounded navigation on tutorial step %s', (step) => {
  const action = vi.fn();
  mountOnboarding(document.body, { kind: 'onboarding', step, origin: 'menu' }, context,
    undefined, action);
  const skip = document.querySelector<HTMLButtonElement>('[data-action="dismiss-tutorial"]')!;
  skip.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'dismiss-tutorial' });
  const next = document.querySelector<HTMLButtonElement>('.primary-action')!;
  next.click();
  expect(action).toHaveBeenLastCalledWith({ type: step === 2 ? 'dismiss-tutorial' : 'tutorial-next' });
  expect(document.querySelector('[data-action="tutorial-back"]') === null).toBe(step === 0);
  expect(document.querySelector('svg[role="img"]')).not.toBeNull();
});

it.each(['session-only', 'reset-required'] as const)('does not conceal onboarding save failures: %s', (status) => {
  mountOnboarding(document.body, { kind: 'onboarding', step: 0, origin: 'menu' },
    { ...context, onboarding: { dismissed: false, status } }, undefined, vi.fn());
  expect(document.querySelector('[role="status"], [role="alert"]')?.textContent).toMatch(/phiên|đặt lại/i);
  expect(document.querySelector<HTMLButtonElement>('[data-action="dismiss-tutorial"]')?.disabled).toBe(false);
});

it('explains braking rather than reversing and does not claim an unverified gamepad is ready', () => {
  const unmount = mountOnboarding(document.body, { kind: 'onboarding', step: 1, origin: 'menu' },
    context, undefined, vi.fn());
  expect(document.body.textContent).toContain('không phải lùi');
  unmount();
  mountOnboarding(document.body, { kind: 'onboarding', step: 1, origin: 'menu' },
    { ...context, settings: { ...context.settings, inputSource: 'gamepad' } },
    {
      source: 'gamepad', index: null, devices: [], ready: false, savedCalibrationAvailable: false, lookButtonsMissing: false,
      profiles: controllerProfiles, matchedProfileId: null,
    }, vi.fn());
  expect(document.body.textContent).toContain('chưa được hiệu chỉnh');
});

const keyboardInput: InputSetup = {
  source: 'keyboard', index: null, devices: [], ready: false,
  savedCalibrationAvailable: false, lookButtonsMissing: false, profiles: controllerProfiles, matchedProfileId: null,
};
const gamepadContext = { ...context, settings: { ...context.settings, inputSource: 'gamepad' as const } };
function mount(step: 0 | 1 | 2, options: {
  ctx?: ScreenContext; input?: InputSetup; origin?: 'menu' | 'paused';
} = {}) {
  const action = vi.fn();
  const unmount = mountOnboarding(document.body, { kind: 'onboarding', step, origin: options.origin ?? 'menu' },
    options.ctx ?? context, options.input, action);
  return { action, unmount };
}
const buttonTexts = () => [...document.querySelectorAll('button')].map((node) => node.textContent);
const key = (code: string, init: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true, ...init }));

it('is a labelled dialog with the P emblem header', () => {
  const { action } = mount(0);
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  const label = document.getElementById(dialog.getAttribute('aria-labelledby')!);
  expect(label?.textContent).toBe(messages.tutorialGoal);
  const emblem = dialog.querySelector('header img')!;
  expect(emblem.getAttribute('src')).toBe('/park-core-mark.svg');
  expect(emblem.getAttribute('alt')).toBe('');
  document.querySelector<HTMLButtonElement>(`button[aria-label="${messages.tutorialClose}"]`)!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'dismiss-tutorial' });
});

it('button text equals vi labels', () => {
  const { unmount } = mount(1);
  for (const label of [messages.tutorialBack, messages.tutorialNext, messages.inputSetup, messages.skipTutorial]) {
    expect(buttonTexts()).toContain(label);
  }
  unmount();
  mount(2);
  expect(buttonTexts()).toContain(messages.finishTutorial);
});

it('stepper marks done, current and upcoming steps', () => {
  const { action } = mount(1);
  const nav = document.querySelector<HTMLElement>(`nav[aria-label="${messages.tutorialStepsLabel}"]`)!;
  expect(nav.querySelector('[role="tab"], [role="tablist"]')).toBeNull();
  const tabs = [...nav.querySelectorAll<HTMLButtonElement>('button[data-step-tab]')];
  expect(tabs).toHaveLength(3);
  expect(tabs[0]!.textContent).toContain(messages.tutorialStepDone);
  expect(tabs[1]!.getAttribute('aria-current')).toBe('step');
  expect(tabs[1]!.textContent).toContain(messages.tutorialStepCurrent);
  expect(tabs[0]!.hasAttribute('aria-current')).toBe(false);
  expect(tabs[2]!.hasAttribute('aria-current')).toBe(false);
  expect(tabs[2]!.textContent).toContain(messages.tutorialStepReady);
  expect(tabs[2]!.querySelector('.stepper-number')?.textContent).toBe('03 · ');
  tabs[2]!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'tutorial-go', step: 2 });
});

it('gives the first-visit page a top-level heading', () => {
  mount(0);
  expect(document.querySelector('h1')?.textContent).toBe(messages.appTitle);
});

it('arrow keys are bounded and ignore modifiers', () => {
  let { action, unmount } = mount(1);
  key('ArrowRight');
  expect(action).toHaveBeenLastCalledWith({ type: 'tutorial-next' });
  key('ArrowLeft');
  expect(action).toHaveBeenLastCalledWith({ type: 'tutorial-back' });
  action.mockClear();
  key('ArrowLeft', { altKey: true });
  expect(action).not.toHaveBeenCalled();
  unmount();
  key('ArrowRight');
  expect(action).not.toHaveBeenCalled();
  ({ action, unmount } = mount(0));
  key('ArrowLeft');
  expect(action).not.toHaveBeenCalled();
  unmount();
  ({ action } = mount(2));
  key('ArrowRight');
  expect(action).not.toHaveBeenCalled();
});

it('device switch selects the real input', () => {
  const { action } = mount(1, { input: { ...keyboardInput, devices: [{ index: 3, id: 'x' }] } });
  expect(document.querySelector('[data-input-source="keyboard"]')?.getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('[data-input-source="gamepad"]')?.getAttribute('aria-pressed')).toBe('false');
  document.querySelector<HTMLButtonElement>('[data-input-source="gamepad"]')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'select-input', source: 'gamepad', gamepadIndex: 3 });
});

it('device switch with no devices', () => {
  const { action } = mount(1, { input: keyboardInput });
  document.querySelector<HTMLButtonElement>('[data-input-source="gamepad"]')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'select-input', source: 'gamepad', gamepadIndex: null });
});

it('controller banner reflects calibration', () => {
  let { unmount } = mount(1, { ctx: gamepadContext, input: { ...keyboardInput, source: 'gamepad', ready: true } });
  expect(document.querySelector('[data-controller-status="ready"]')?.textContent).toContain(messages.tutorialControllerReady);
  unmount();
  ({ unmount } = mount(1, { ctx: gamepadContext, input: { ...keyboardInput, source: 'gamepad' } }));
  expect(document.querySelector('[data-controller-status="needs-setup"]')?.textContent).toContain(messages.controllerNeedsSetup);
  unmount();
  mount(1);
  expect(document.querySelector('[data-controller-status]')).toBeNull();
});

it('onboarding step 2 shows gamepad art by default with a switch to wheel', () => {
  mount(1, { ctx: gamepadContext, input: { ...keyboardInput, source: 'gamepad', ready: true } });
  const artLabel = () => document.querySelector('.stage-art svg')?.getAttribute('aria-label');
  expect(artLabel()).toBe(messages.tutorialGamepadArt);
  document.querySelector<HTMLButtonElement>('[data-guide-kind="wheel"]')!.click();
  expect(artLabel()).toBe(messages.tutorialWheelArt);
  expect(document.querySelector('[data-guide-kind="wheel"]')!.getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('[data-guide-kind="gamepad"]')!.getAttribute('aria-pressed')).toBe('false');
});

it('onboarding switch updates the stage label and caption', () => {
  mount(1, { ctx: gamepadContext, input: { ...keyboardInput, source: 'gamepad', ready: true } });
  const label = () => document.querySelector('.stage-label')?.textContent;
  const caption = () => document.querySelector('.stage-caption, figcaption')?.textContent;
  expect(label()).toBe(messages.tutorialGamepadStage);
  expect(caption()).toBe(messages.tutorialGamepadCaption);
  document.querySelector<HTMLButtonElement>('[data-guide-kind="wheel"]')!.click();
  expect(label()).toBe(messages.tutorialWheelStage);
  expect(caption()).toBe(messages.tutorialWheelCaption);
  document.querySelector<HTMLButtonElement>('[data-guide-kind="gamepad"]')!.click();
  expect(label()).toBe(messages.tutorialGamepadStage);
  expect(caption()).toBe(messages.tutorialGamepadCaption);
});

it('onboarding starts on the wheel when guideKind is wheel', () => {
  mount(1, { ctx: gamepadContext, input: { ...keyboardInput, source: 'gamepad', ready: true, guideKind: 'wheel' } });
  expect(document.querySelector('.stage-art svg')?.getAttribute('aria-label')).toBe(messages.tutorialWheelArt);
  expect(document.querySelector('[data-guide-kind="wheel"]')!.getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('.stage-label')?.textContent).toBe(messages.tutorialWheelStage);
});

it('gamepad step shows a short keycapped summary of the Xbox buttons', () => {
  mount(1, { ctx: gamepadContext, input: { ...keyboardInput, source: 'gamepad', ready: true } });
  const list = document.querySelector('.control-row--text .controls-guide-list')!;
  const caps = [...list.querySelectorAll('kbd')].map((node) => node.textContent);
  for (const key of ['D-pad', 'A', 'LB', 'RB', 'X', 'Y', 'B', 'View', 'Menu']) {
    expect(caps).toContain(key);
  }
  expect(caps).not.toContain('P');
  expect(list.textContent).toContain(messages.help);
});

it('keyboard step teaches the real extras', () => {
  mount(1);
  expect(document.body.textContent).toContain(formatControls(messages.keyboardExtra));
});

it('backdrop follows origin', () => {
  const { unmount } = mount(0);
  expect(document.querySelector('.sim-floor')).not.toBeNull();
  expect(document.querySelector('.onboarding-scrim')).toBeNull();
  unmount();
  expect(document.querySelector('.sim-floor')).toBeNull();
  mount(0, { origin: 'paused' });
  expect(document.querySelector('.sim-floor')).toBeNull();
  expect(document.querySelector('.onboarding-scrim')).not.toBeNull();
});

it('ready step keeps the experimental notice', () => {
  mount(2);
  expect(document.body.textContent).toContain(messages.menuNotice);
  expect(document.body.textContent).toContain(messages.tutorialNoticeTitle);
});

it('keeps Tab inside the dialog and Escape still does nothing', () => {
  const action = vi.fn();
  mountOnboarding(document.body, { kind: 'onboarding', step: 1, origin: 'menu' }, context, undefined, action);
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled)')];
  const first = focusable[0]!; const last = focusable[focusable.length - 1]!;
  last.focus();
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(first);
  first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(last);
  first.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
  expect(action).not.toHaveBeenCalled();
});

it('focuses the primary action on mount', () => {
  mount(0);
  expect(document.activeElement).toBe(document.querySelector('.primary-action'));
});

it('is the page main landmark carrying the screen hooks', () => {
  mount(1);
  const main = document.querySelector('main[data-screen="onboarding"]');
  expect(main?.getAttribute('data-onboarding-step')).toBe('1');
  expect(main?.querySelector('[role="dialog"]')).not.toBeNull();
});
