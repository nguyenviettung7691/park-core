import type { StageId, VehicleId } from '../contracts';
import { scenarios } from '../lessons/scenarios';
import { vi } from '../messages';
import type { ScreenAction, SettingsSaveV1 } from '../runtime-types';
import { renderQuickSettings } from './quick-settings';
import { prepareIcon } from './session-prepare';

/* Left-docked pause panel for lesson and free-drive sessions (UI batch 06, #48). */

export interface PauseDeps {
  readonly onAction: (action: ScreenAction) => void;
  readonly signal: AbortSignal;
  readonly settings: SettingsSaveV1;
  /** Input-source selector (and gamepad device setup) from `screens.ts`. */
  inputControls(parent: HTMLElement): void;
  /** Controls guide for the selected input source. */
  controlsHelp(parent: HTMLElement): void;
  readonly resumeDisabled: boolean;
}

export type PauseVariant =
  | { readonly kind: 'lesson'; readonly stageId: StageId }
  | { readonly kind: 'drive'; readonly vehicleId: VehicleId; readonly contact: boolean };

/** The panel title; the pause screen is labelled by it. */
export const PAUSE_TITLE_ID = 'pause-dock-title';
/** The contact-stop callout; the alert dialog is described by it. */
export const PAUSE_ALERT_ID = 'pause-dock-alert';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

export function renderPausePanel(screen: HTMLElement, variant: PauseVariant, deps: PauseDeps): void {
  const { onAction, signal } = deps;
  const contact = variant.kind === 'drive' && variant.contact;

  function action(parent: HTMLElement, label: string, next: ScreenAction, primary = false) {
    const button = el('button', primary ? 'primary-action' : 'quiet-action', parent, label);
    button.type = 'button';
    button.addEventListener('click', () => onAction(next), { signal });
    return button;
  }
  function chips() {
    screen.append(renderQuickSettings(deps.settings, {
      interactive: true, signal, onToggle: (setting) => onAction({ type: 'quick-setting', setting }),
    }).element);
  }
  function controls() {
    const section = el('section', 'pause-dock__controls', screen);
    deps.inputControls(section);
    deps.controlsHelp(section);
  }
  function actions() {
    return el('div', 'pause-dock__actions', screen);
  }

  el('p', contact ? 'eyebrow pause-dock__eyebrow--danger' : 'eyebrow',
    screen, variant.kind === 'lesson' ? vi.pauseLessonEyebrow
      : contact ? vi.contactStopEyebrow : vi.pauseDriveEyebrow);
  const title = el('h1', 'pause-dock__title', screen,
    variant.kind === 'lesson' ? vi[scenarios[variant.stageId].titleKey] : vi.previewBadge);
  title.id = PAUSE_TITLE_ID;

  if (variant.kind === 'lesson') {
    const top = actions();
    action(top, vi.resumeLesson, { type: 'resume' }, true);
    action(top, vi.settingsTitle, { type: 'open-settings', tab: 'view' });
    action(top, vi.help, { type: 'open-help' });
    chips();
    controls();
    const bottom = actions();
    action(bottom, vi.retryLesson, { type: 'retry' });
    action(bottom, vi.closePreview, { type: 'menu' });
    return;
  }

  el('span', 'vehicle-chip', screen)
    .append(prepareIcon('car'), variant.vehicleId === 'sedan' ? vi.sedan : vi.cuv);

  if (variant.contact) {
    const callout = el('div', 'popup-callout popup-callout--danger pause-dock__alert', screen);
    callout.append(prepareIcon('warning'));
    el('p', '', callout, vi.contactStop).id = PAUSE_ALERT_ID;
    const list = actions();
    action(list, vi.resetPreview, { type: 'reset-preview' }, true);
    action(list, vi.settingsTitle, { type: 'open-settings', tab: 'view' });
    action(list, vi.help, { type: 'open-help' });
    action(list, vi.closePreview, { type: 'menu' });
    return;
  }

  controls();
  const list = actions();
  action(list, vi.resumePreview, { type: 'resume' }, true).disabled = deps.resumeDisabled;
  action(list, vi.settingsTitle, { type: 'open-settings', tab: 'view' });
  action(list, vi.help, { type: 'open-help' });
  action(list, vi.resetPreview, { type: 'reset-preview' });
  action(list, vi.closePreview, { type: 'menu' });
  chips();
}
