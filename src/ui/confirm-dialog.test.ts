// @vitest-environment jsdom
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import type { AppState } from '../contracts';
import { vi as messages } from '../messages';
import type { ScreenAction, ScreenContext, ShellView } from '../runtime-types';
import { mountScreen } from './screens';

/* The one dialog that asks before something is thrown away (#234), wherever it is asked. */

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
const menu: AppState = { kind: 'menu' };
const lesson: AppState = {
  kind: 'paused', reason: 'user',
  lesson: { stageId: 2, stepIndex: 0, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] },
};

interface Place {
  readonly state: AppState;
  readonly context?: Partial<ScreenContext>;
  readonly view?: Partial<ShellView>;
  readonly title: string;
  readonly body: string;
  readonly buttons: readonly [action: string, stay: string];
  readonly confirm: ScreenAction;
  readonly cancel: ScreenAction;
}
const leave = { confirm: { type: 'confirm-leave' }, cancel: { type: 'cancel-leave' } } as const;

const places: Readonly<Record<string, Place>> = {
  'the menu from a lesson': {
    state: lesson, view: { preview: 'paused', leaving: 'menu' }, ...leave,
    title: 'Quay lại menu?', body: 'Bài học đang lái sẽ dừng và không được tính.', buttons: ['Quay lại menu', 'Ở lại'],
  },
  'a lesson again': {
    state: lesson, view: { preview: 'paused', leaving: 'retry' }, ...leave,
    title: 'Thử lại bài học?', body: messages.retryLessonBody, buttons: ['Thử lại bài học', 'Ở lại'],
  },
  'the menu from free drive': {
    state: menu, view: { preview: 'paused', leaving: 'menu' }, ...leave,
    title: 'Quay lại menu?', body: messages.leaveDriveBody, buttons: ['Quay lại menu', 'Ở lại'],
  },
  'the car back at the start': {
    state: menu, view: { preview: 'paused', leaving: 'reset-preview' }, ...leave,
    title: 'Đặt lại xe?', body: messages.resetDriveBody, buttons: ['Đặt lại xe', 'Ở lại'],
  },
  'the history': {
    state: { kind: 'history-list', records: [], status: 'persistent', resetRequested: true },
    title: messages.historyResetTitle, body: messages.historyResetBody,
    buttons: [messages.confirmHistoryReset, messages.cancelHistoryReset],
    confirm: { type: 'confirm-history-reset' }, cancel: { type: 'cancel-history-reset' },
  },
  'the tutorial': {
    state: menu, context: { onboardingResetRequested: true }, view: { overlay: { kind: 'help', origin: 'menu' } },
    title: messages.onboardingResetTitle, body: messages.onboardingResetBody,
    buttons: [messages.tutorialRecordConfirm, messages.cancel],
    confirm: { type: 'confirm-onboarding-reset' }, cancel: { type: 'cancel-onboarding-reset' },
  },
  'saved data that cannot be read': {
    state: menu, context: {
      recordStatus: { ...context.recordStatus, settings: 'reset-required' }, resetRequested: 'settings',
    },
    title: messages.resetSettingsTitle, body: messages.resetRecordBody,
    buttons: [messages.confirmResetRecord, messages.cancelReset],
    confirm: { type: 'confirm-reset', record: 'settings' }, cancel: { type: 'cancel-reset' },
  },
};

function mount({ state, context: more, view }: Place) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const unmount = mountScreen(element, state, { ...context, ...more }, action, { state, preview: 'closed', ...view });
  const dialog = element.querySelector<HTMLElement>('.confirm-dialog')!;
  return { element, action, unmount, dialog, screen: element.querySelector('main')! };
}
const press = (key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, ...init });
  document.activeElement!.dispatchEvent(event);
  return event;
};

it.each(Object.entries(places))('asks before it throws away: %s', (_name, place) => {
  const { action, unmount, dialog, screen, element } = mount(place);
  expect(dialog.getAttribute('role')).toBe('alertdialog');
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(place.title);
  expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toBe(place.body);
  // The screen it was asked from stays in view, out of reach.
  expect(screen.isConnected).toBe(true);
  expect(screen.inert).toBe(true);

  const [go, stay] = dialog.querySelectorAll('button');
  expect([go!.textContent, stay!.textContent]).toEqual(place.buttons);
  expect(dialog.querySelectorAll('button')).toHaveLength(2);
  expect(go!.className).toBe('danger-action');
  expect(stay!.className).toBe('primary-action');
  expect(document.activeElement).toBe(stay);

  go!.click();
  expect(action).toHaveBeenLastCalledWith(place.confirm);
  stay!.click();
  expect(action).toHaveBeenLastCalledWith(place.cancel);
  action.mockClear();
  press('Escape');
  expect(action).toHaveBeenCalledExactlyOnceWith(place.cancel);

  unmount();
  expect(element.childElementCount).toBe(0);
});

it('keeps Tab, a click beside it and a held key in the dialog', () => {
  const { action, dialog } = mount(places['the menu from a lesson']!);
  const [go, stay] = dialog.querySelectorAll('button');
  press('Tab');
  expect(document.activeElement).toBe(go);
  press('Tab', { shiftKey: true });
  expect(document.activeElement).toBe(stay);
  // A press on no button would take the focus, and Escape with it.
  const beside = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  dialog.parentElement!.dispatchEvent(beside);
  expect(beside.defaultPrevented).toBe(true);
  // The Enter that opened it, still held, must not answer it.
  expect(press('Enter', { repeat: true }).defaultPrevented).toBe(true);
  expect(press('Enter').defaultPrevented).toBe(false);
  expect(action).not.toHaveBeenCalled();
});

it('has no dialog where nothing is asked', () => {
  const { element, screen } = mount({ ...places['the menu from a lesson']!, view: { preview: 'paused' } });
  expect(element.querySelector('.confirm-dialog')).toBeNull();
  expect(screen.inert).toBeFalsy();
  expect(document.activeElement?.textContent).toBe(messages.resumeLesson);
});
