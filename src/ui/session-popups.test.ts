// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen, type InputSetup } from './screens';
import { PAUSE_TITLE_ID, renderPausePanel, type PauseDeps } from './session-popups';
import type { ScreenContext, ShellView } from '../runtime-types';
import { vi as messages } from '../messages';
import { scenarios } from '../lessons/scenarios';

afterEach(() => document.body.replaceChildren());

const context: ScreenContext = {
  onboarding: { dismissed: true, status: 'persistent' },
  onboardingResetRequested: false,
  progress: { version: 1, completedStages: [], lastVehicle: 'sedan' },
  settings: {
    version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
    cameraMode: 'driver', overhead: false, trajectory: false,
    inputSource: 'keyboard', preset: 'high', resolutionScale: 1,
    frameRateCap: 'display', antialias: true,
    mirrorQuality: 'high', overheadQuality: 'high',
  },
  selectedStageId: 1,
  selectedVehicleId: 'sedan',
  unlockedStageIds: [1],
  recordStatus: { progress: 'persistent', settings: 'persistent', calibration: 'persistent' },
  resetRequested: null,
};

const keyboard: InputSetup = {
  source: 'keyboard', index: null, devices: [], ready: true, savedCalibrationAvailable: false,
  lookButtonsMissing: false, profiles: [], matchedProfileId: null,
};

const lesson = { stageId: 2 as const, stepIndex: 0, stepDwellS: 0, parkingDwellS: 0,
  acknowledgedStepIds: [] };

const CHIP_NAMES = [
  `${messages.viewTab}: ${messages.driverCamera}`, messages.quickOverhead, messages.aidTrajectory,
  messages.audioTab,
];

function mountLessonPause(input: InputSetup | undefined = keyboard) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const state = { kind: 'paused', lesson, reason: 'user' } as const;
  mountScreen(element, state, context, action, { state, preview: 'paused' }, input);
  return { element, action, screen: element.querySelector<HTMLElement>('main')! };
}

function mountDrivePause(pauseReason?: 'contact', input: InputSetup | undefined = keyboard) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const state = { kind: 'menu' } as const;
  const view: ShellView = { state, preview: 'paused', ...(pauseReason ? { pauseReason } : {}) };
  mountScreen(element, state, { ...context, selectedVehicleId: 'cuv' }, action, view, input);
  return { element, action, screen: element.querySelector<HTMLElement>('main')! };
}

const buttonNames = (element: HTMLElement) =>
  [...element.querySelectorAll<HTMLButtonElement>('button')]
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);

it('lesson pause: eyebrow, lesson title, actions, chips and controls in order', () => {
  const { screen } = mountLessonPause();
  expect(screen.dataset.screen).toBe('paused');
  expect(screen.classList.contains('pause-dock')).toBe(true);
  expect(screen.querySelector('.eyebrow')?.textContent).toBe(messages.pauseLessonEyebrow);
  expect(screen.querySelector('h1')?.textContent).toBe(messages[scenarios[2].titleKey]);
  expect(buttonNames(screen)).toEqual([
    messages.resumeLesson, messages.settingsTitle, messages.help, ...CHIP_NAMES,
    messages.retryLesson, messages.closePreview,
  ]);
  // Chips come before the input controls, which come before retry.
  const chips = screen.querySelector('.quick-settings')!;
  const source = screen.querySelector('#input-source')!;
  const guide = screen.querySelector('.controls-guide-list')!;
  expect(chips.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(source.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.textContent).not.toContain(messages.pausedNotice);
  expect(document.activeElement?.textContent).toBe(messages.resumeLesson);
});

it('free-drive pause: badge title, vehicle chip, controls before resume, chips last', () => {
  const { screen } = mountDrivePause();
  expect(screen.dataset.screen).toBe('menu');
  expect(screen.classList.contains('preview-paused')).toBe(true);
  expect(screen.classList.contains('pause-dock')).toBe(true);
  expect(screen.querySelector('.eyebrow')?.textContent).toBe(messages.pauseDriveEyebrow);
  expect(screen.querySelector('h1')?.textContent).toBe(messages.previewBadge);
  expect(screen.querySelector('.vehicle-chip')?.textContent).toBe(messages.cuv);
  expect(buttonNames(screen)).toEqual([
    messages.resumePreview, messages.settingsTitle, messages.help, messages.resetPreview,
    messages.closePreview, ...CHIP_NAMES,
  ]);
  const source = screen.querySelector('#input-source')!;
  const resume = [...screen.querySelectorAll('button')].find((b) => b.textContent === messages.resumePreview)!;
  expect(source.compareDocumentPosition(resume) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.textContent).not.toContain(messages.pausedNotice);
  expect(document.activeElement).toBe(resume);
});

it('free-drive resume is disabled while the input is not ready', () => {
  const { screen } = mountDrivePause(undefined, { ...keyboard, ready: false });
  const resume = [...screen.querySelectorAll('button')].find((b) => b.textContent === messages.resumePreview)!;
  expect(resume.disabled).toBe(true);
});

it('contact stop: alertdialog with danger callout, reset first, no resume, chips or input', () => {
  const { screen } = mountDrivePause('contact');
  expect(screen.getAttribute('role')).toBe('alertdialog');
  expect(screen.querySelector('.eyebrow')?.textContent).toBe(messages.contactStopEyebrow);
  expect(screen.querySelector('h1')?.textContent).toBe(messages.previewBadge);
  expect(screen.querySelector('.vehicle-chip')?.textContent).toBe(messages.cuv);
  expect(screen.querySelector('.popup-callout--danger')?.textContent).toBe(messages.contactStop);
  expect(buttonNames(screen)).toEqual([
    messages.resetPreview, messages.settingsTitle, messages.help, messages.closePreview,
  ]);
  expect(screen.querySelector('[data-quick-setting]')).toBeNull();
  expect(screen.querySelector('select')).toBeNull();
  expect(screen.querySelector('.controls-guide-list')).toBeNull();
  expect(document.activeElement?.textContent).toBe(messages.resetPreview);
});

it('labels each pause variant as a modal dialog by its title', () => {
  for (const { screen, role } of [
    { ...mountLessonPause(), role: 'dialog' },
    { ...mountDrivePause(), role: 'dialog' },
    { ...mountDrivePause('contact'), role: 'alertdialog' },
  ]) {
    expect(screen.getAttribute('role')).toBe(role);
    expect(screen.getAttribute('aria-modal')).toBe('true');
    expect(screen.getAttribute('aria-labelledby')).toBe(PAUSE_TITLE_ID);
    expect(screen.querySelector(`#${PAUSE_TITLE_ID}`)?.tagName).toBe('H1');
    document.body.replaceChildren();
  }
});

it('dispatches the pause actions', () => {
  const { screen, action } = mountLessonPause();
  const click = (name: string) =>
    [...screen.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
  click(messages.resumeLesson);
  click(messages.settingsTitle);
  click(messages.help);
  click(messages.retryLesson);
  click(messages.closePreview);
  expect(action.mock.calls.map(([value]) => value)).toEqual([
    { type: 'resume' }, { type: 'open-settings', tab: 'view' }, { type: 'open-help' },
    { type: 'retry' }, { type: 'menu' },
  ]);
  const contact = mountDrivePause('contact');
  [...contact.screen.querySelectorAll('button')]
    .find((b) => b.textContent === messages.resetPreview)!.click();
  expect(contact.action).toHaveBeenCalledWith({ type: 'reset-preview' });
});

it('a chip click dispatches the quick setting and chips reflect the settings', () => {
  const { screen, action } = mountLessonPause();
  const overhead = screen.querySelector<HTMLButtonElement>('[data-quick-setting="overhead"]')!;
  expect(overhead.getAttribute('aria-pressed')).toBe('false');
  overhead.click();
  expect(action).toHaveBeenCalledWith({ type: 'quick-setting', setting: 'overhead' });
});

it('renders the chips from deps.settings and the controls through the deps', () => {
  const screen = document.createElement('main');
  document.body.append(screen);
  const signal = new AbortController().signal;
  const deps: PauseDeps = {
    onAction: vi.fn(), signal, settings: { ...context.settings, trajectory: true },
    inputControls: vi.fn((parent: HTMLElement) => { parent.append('input-controls'); }),
    controlsHelp: vi.fn((parent: HTMLElement) => { parent.append('controls-help'); }),
    resumeDisabled: false,
  };
  renderPausePanel(screen, { kind: 'lesson', stageId: 1 }, deps);
  expect(screen.querySelector('[data-quick-setting="trajectory"]')?.getAttribute('aria-pressed'))
    .toBe('true');
  expect(deps.inputControls).toHaveBeenCalledOnce();
  expect(deps.controlsHelp).toHaveBeenCalledOnce();
  expect(screen.textContent).toContain('input-controlscontrols-help');
});

it('keeps Tab inside the panel and Escape dispatches nothing', () => {
  const { screen, action } = mountLessonPause();
  const focusable = [...screen.querySelectorAll<HTMLElement>('button, select')];
  const first = focusable[0]!; const last = focusable[focusable.length - 1]!;
  last.focus();
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  expect(document.activeElement).toBe(first);
  first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
  expect(document.activeElement).toBe(last);
  const escape = new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true });
  first.dispatchEvent(escape);
  expect(action).not.toHaveBeenCalled();
});

it('renders the gamepad guide when the gamepad is the input source', () => {
  const { screen } = mountLessonPause({ ...keyboard, source: 'gamepad', guideKind: 'wheel' });
  expect(screen.querySelector('.gamepad-guide')).not.toBeNull();
});
