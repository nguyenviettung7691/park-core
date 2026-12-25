import { vi } from '../messages';
import type { ScreenAction, ScreenContext } from '../runtime-types';
import { renderControlsFor } from './controls-guide';
import { guideLink } from './guide-links';
import type { InputSetup } from './screens';

/* Game-style Help popup body (UI batch 03, #39). The frame is created by screens.ts. */

export interface HelpPopupDeps {
  onAction(action: ScreenAction): void;
  readonly signal: AbortSignal;
  readonly input?: InputSetup;
}

export interface ConfirmCardOptions {
  readonly title: string;
  readonly body: string;
  readonly confirm: string;
  readonly cancel: string;
  /** Confirm button style; 'danger' for irreversible deletes. Defaults to 'accent'. */
  readonly tone?: 'accent' | 'danger';
  onConfirm(): void;
  onCancel(): void;
  readonly signal: AbortSignal;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function actionButton(
  parent: HTMLElement, className: string, label: string, handler: () => void, signal: AbortSignal,
): HTMLButtonElement {
  const button = el('button', className, parent, label);
  button.type = 'button';
  button.addEventListener('click', handler, { signal });
  return button;
}

let confirmCardCount = 0;

/** Inline warning card shared by Help and History; returns the confirm button. */
export function renderConfirmCard(parent: HTMLElement, options: ConfirmCardOptions): HTMLButtonElement {
  const card = el('section', 'confirm-card', parent);
  const titleId = `confirm-card-title-${++confirmCardCount}`;
  card.setAttribute('aria-labelledby', titleId);
  el('p', 'eyebrow', card, vi.confirmEyebrow);
  el('h2', 'popup-card-title', card, options.title).id = titleId;
  el('p', '', card, options.body);
  const actions = el('div', 'popup-actions', card);
  const confirmClass = options.tone === 'danger' ? 'danger-action' : 'accent-action';
  const confirm = actionButton(actions, confirmClass, options.confirm, options.onConfirm, options.signal);
  actionButton(actions, 'quiet-action', options.cancel, options.onCancel, options.signal);
  return confirm;
}

export function renderHelpPopup(body: HTMLElement, context: ScreenContext, deps: HelpPopupDeps): void {
  const { onAction, signal } = deps;
  el('h1', 'popup-title', body, vi.help);

  const card = el('section', 'popup-card', body);
  const source = deps.input?.source ?? context.settings.inputSource;
  el('h2', 'popup-card-title', card,
    source === 'gamepad' ? vi.helpGamepadHeading : vi.helpControlsHeading);
  card.append(renderControlsFor(source, deps.input?.guideKind));

  el('p', 'popup-callout popup-callout--info', body, vi.sensorGuidance);
  el('p', 'popup-callout popup-callout--warn', body, vi.menuNotice);

  if (context.onboarding.status !== 'persistent') {
    const notice = el('p', 'popup-callout popup-callout--warn', body, `${vi.tutorialRecord}: ${
      context.onboarding.status === 'reset-required' ? vi.unreadableRecord : vi.sessionOnlyRecord}`);
    notice.setAttribute('role', 'status');
  }

  const actions = el('div', 'popup-actions popup-actions--stack', body);
  actionButton(actions, 'accent-action', vi.replayTutorial,
    () => onAction({ type: 'replay-tutorial' }), signal);
  if (context.onboardingResetRequested) {
    const confirm = renderConfirmCard(actions, {
      title: vi.onboardingResetTitle, body: vi.onboardingResetBody,
      confirm: vi.tutorialRecordConfirm, cancel: vi.cancel,
      onConfirm: () => onAction({ type: 'confirm-onboarding-reset' }),
      onCancel: () => onAction({ type: 'cancel-onboarding-reset' }),
      signal,
    });
    confirm.dataset.confirmOnboardingReset = '';
  } else {
    actionButton(actions, 'quiet-action', vi.tutorialRecordReset,
      () => onAction({ type: 'request-onboarding-reset' }), signal);
  }
  actions.append(guideLink('vi', 'quiet-action'), guideLink('en', 'quiet-action'));
  actionButton(actions, 'quiet-action', vi.tutorialBack, () => onAction({ type: 'close-overlay' }), signal);
}
