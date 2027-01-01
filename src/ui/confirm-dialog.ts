import type { AppState } from '../contracts';
import { vi } from '../messages';
import type { LeaveAction, PersistenceRecord, ScreenAction, ScreenContext, ShellView } from '../runtime-types';
import { trapFocus } from './popup-frame';

/* The one dialog that asks before something is thrown away (#234): a drive, the history, or saved data. */

export interface Question {
  readonly title: string;
  /** What will be lost. */
  readonly body: string;
  /** The action by its own name. */
  readonly action: string;
  readonly stay: string;
  readonly confirm: ScreenAction;
  readonly cancel: ScreenAction;
}

/** The button of the pause menu that asks, by its name: it gets the focus back. */
export const LEAVE_LABELS: Readonly<Record<LeaveAction, string>> = {
  menu: vi.closePreview, retry: vi.retryLesson, 'reset-preview': vi.resetPreview,
};
const RECORD_TITLES: Readonly<Record<PersistenceRecord, string>> = {
  progress: vi.resetProgressTitle, settings: vi.resetSettingsTitle, calibration: vi.resetCalibrationTitle,
};

/** What the screen asks now, if anything. */
export function pendingQuestion(state: AppState, context: ScreenContext, view?: ShellView): Question | null {
  if (view?.leaving) {
    const action = LEAVE_LABELS[view.leaving];
    return {
      title: `${action}?`, action, stay: vi.stay,
      body: view.leaving === 'reset-preview' ? vi.resetDriveBody
        : view.leaving === 'retry' ? vi.retryLessonBody
          : state.kind === 'paused' ? vi.leaveLessonBody : vi.leaveDriveBody,
      confirm: { type: 'confirm-leave' }, cancel: { type: 'cancel-leave' },
    };
  }
  if ((state.kind === 'history-list' || state.kind === 'history-detail') && state.resetRequested) {
    return {
      title: vi.historyResetTitle, body: vi.historyResetBody,
      action: vi.confirmHistoryReset, stay: vi.cancelHistoryReset,
      confirm: { type: 'confirm-history-reset' }, cancel: { type: 'cancel-history-reset' },
    };
  }
  if (view?.overlay?.kind === 'help' && context.onboardingResetRequested) {
    return {
      title: vi.onboardingResetTitle, body: vi.onboardingResetBody,
      action: vi.tutorialRecordConfirm, stay: vi.cancel,
      confirm: { type: 'confirm-onboarding-reset' }, cancel: { type: 'cancel-onboarding-reset' },
    };
  }
  if (context.resetRequested) {
    return {
      title: RECORD_TITLES[context.resetRequested], body: vi.resetRecordBody,
      action: vi.confirmResetRecord, stay: vi.cancelReset,
      confirm: { type: 'confirm-reset', record: context.resetRequested }, cancel: { type: 'cancel-reset' },
    };
  }
  return null;
}

/** Puts the dialog over `screen`, which stays in view but out of reach, and gives the focus to the way back. */
export function askOver(
  screen: HTMLElement, question: Question, onAction: (action: ScreenAction) => void, signal: AbortSignal,
): void {
  const layer = document.createElement('div');
  layer.className = 'confirm-layer';
  const dialog = document.createElement('section');
  dialog.className = 'confirm-dialog';
  dialog.setAttribute('role', 'alertdialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'confirm-dialog-title');
  dialog.setAttribute('aria-describedby', 'confirm-dialog-body');
  const eyebrow = document.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = vi.confirmEyebrow;
  const title = document.createElement('h2');
  title.id = 'confirm-dialog-title';
  title.textContent = question.title;
  const body = document.createElement('p');
  body.id = 'confirm-dialog-body';
  body.textContent = question.body;
  const actions = document.createElement('div');
  actions.className = 'confirm-dialog__actions';
  const button = (className: string, label: string, next: ScreenAction) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = className;
    element.textContent = label;
    element.addEventListener('click', () => onAction(next), { signal });
    actions.append(element);
    return element;
  };
  button('danger-action', question.action, question.confirm);
  const stay = button('primary-action', question.stay, question.cancel);
  dialog.append(eyebrow, title, body, actions);
  layer.append(dialog);

  trapFocus(layer, () => onAction(question.cancel), signal);
  layer.addEventListener('keydown', (event) => {
    // Enter repeats while it is held: the one that asked must not also answer.
    if (event.repeat && event.key === 'Enter') event.preventDefault();
  }, { signal });
  layer.addEventListener('mousedown', (event) => {
    // Beside the buttons a press would take the focus away, and Escape and Tab with it.
    if (!(event.target as Element).closest('button')) event.preventDefault();
  }, { signal });
  signal.addEventListener('abort', () => layer.remove(), { once: true });

  screen.inert = true;
  screen.after(layer);
  stay.focus();
}
