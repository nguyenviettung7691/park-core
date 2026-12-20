import type { MessageKey, StageId } from '../contracts';
import { formatControls } from './control-text';
import { scenarios } from '../lessons/scenarios';
import { LAST_STAGE_ID } from '../lessons/stage-ids';
import { vi } from '../messages';
import type { AssetLoadProgress, ScreenAction, ScreenContext } from '../runtime-types';
import { TIME_NAMES, WEATHER_NAMES } from './condition-labels';
import { createLessonIllustration } from './lesson-illustrations';
import { createPopupFrame, trapFocus } from './popup-frame';

/* Lesson briefing, loading and error popups on the shared frame (UI batch 05, #45). */

export interface PrepareDeps {
  readonly onAction: (action: ScreenAction) => void;
  readonly signal: AbortSignal;
}

const ICONS = {
  car: '<path d="M5 16V11l2-5h10l2 5v5M3 16h18M7 19v-3M17 19v-3"/><circle cx="8" cy="13" r="0.8"/><circle cx="16" cy="13" r="0.8"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  warning: '<path d="M12 3 2 20h20L12 3ZM12 10v4M12 17v.5"/>',
} as const;

export function prepareIcon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '24');
  svg.setAttribute('height', '24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('action-icon');
  svg.innerHTML = ICONS[name];
  return svg;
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

export function renderBriefingPopup(
  screen: HTMLElement, stageId: StageId, context: ScreenContext, deps: PrepareDeps,
): void {
  const { onAction, signal } = deps;
  const menu = () => onAction({ type: 'menu' });
  screen.classList.add('prepare-popup', 'briefing');
  const { body } = createPopupFrame(screen, { context: vi.briefingContext, onClose: menu, signal });
  trapFocus(screen, menu, signal);

  const scenario = scenarios[stageId];
  el('p', 'eyebrow', body, `${vi.briefingEyebrow} ${stageId} / ${LAST_STAGE_ID}`);
  el('h1', 'popup-title', body, vi[scenario.titleKey]);
  el('div', 'briefing-diagram', body).append(createLessonIllustration(stageId, context.selectedVehicleId));
  el('p', 'lead', body, vi[`goal${stageId}`]);

  const meta = el('div', 'briefing-meta', body);
  const chips = el('div', 'briefing-chips', meta);
  const chip = el('span', 'vehicle-chip', chips);
  chip.append(prepareIcon('car'), context.selectedVehicleId === 'sedan' ? vi.sedan : vi.cuv);
  el('span', 'meta-chip', chips, TIME_NAMES[scenario.conditions.timeOfDay]);
  el('span', 'meta-chip', chips, WEATHER_NAMES[scenario.conditions.weather]);
  el('p', 'briefing-notice', meta, vi.briefingNotice).setAttribute('role', 'status');

  const firstStep = scenario.steps[0];
  if (firstStep) {
    const card = el('section', 'objective-card', body);
    const heading = el('h2', 'objective-title', card);
    heading.append(prepareIcon('target'), vi.briefingStep);
    el('p', '', card, formatControls(vi[firstStep.instructionKey]));
  }

  const actions = el('div', 'popup-actions popup-actions--stack', body);
  actionButton(actions, 'primary-action', vi.startDriving, () => onAction({ type: 'start-driving' }), signal);
  actionButton(actions, 'quiet-action', vi.closePreview, menu, signal);
}

const LOADING_KEY = {
  vehicle: 'loadingVehicle', environment: 'loadingEnvironment', 'npc-vehicle': 'loadingNpcVehicle',
} as const satisfies Record<AssetLoadProgress['resource'], MessageKey>;

export function renderLoadingPopup(
  screen: HTMLElement, mode: 'lesson' | 'sandbox', progress: AssetLoadProgress | null, deps: PrepareDeps,
): void {
  const { onAction, signal } = deps;
  const menu = () => onAction({ type: 'menu' });
  screen.classList.add('prepare-popup', 'loading-popup');
  const { body } = createPopupFrame(screen, {
    context: mode === 'lesson' ? vi.loadingContextLesson : vi.loadingContextSandbox,
    onClose: menu, signal,
  });
  trapFocus(screen, menu, signal);

  el('h1', 'sr-only', body, vi.appTitle);
  const status = el('p', 'loading-status', body, progress
    ? vi[LOADING_KEY[progress.resource]]
    : mode === 'lesson' ? vi.loadingLesson : vi.loadingAssets);
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  const bar = el('progress', '', body);
  bar.setAttribute('aria-label', status.textContent ?? vi.loadingAssets);
  if (progress?.totalBytes !== null && progress?.totalBytes !== undefined) {
    bar.max = progress.totalBytes;
    bar.value = Math.min(progress.loadedBytes, progress.totalBytes);
  }
  const actions = el('div', 'popup-actions popup-actions--stack', body);
  actionButton(actions, 'primary-action', vi.closePreview, menu, signal);
}

export function renderErrorPopup(
  screen: HTMLElement, messageKey: MessageKey, retryable: boolean, deps: PrepareDeps,
): void {
  const { onAction, signal } = deps;
  const menu = () => onAction({ type: 'menu' });
  screen.classList.add('prepare-popup', 'error-popup');
  const { body } = createPopupFrame(screen, { context: vi.errorContext, onClose: menu, signal });
  trapFocus(screen, menu, signal);

  el('h1', 'sr-only', body, vi.appTitle);
  const callout = el('div', 'popup-callout popup-callout--danger error-callout', body);
  callout.append(prepareIcon('warning'));
  el('p', '', callout, vi[messageKey]).setAttribute('role', 'alert');

  const actions = el('div', 'popup-actions popup-actions--stack', body);
  if (retryable) {
    if (messageKey === 'webglContextLost') {
      actionButton(actions, 'primary-action', vi.reload, () => window.location.reload(), signal);
    } else actionButton(actions, 'primary-action', vi.retry, () => onAction({ type: 'retry' }), signal);
  }
  actionButton(actions, retryable ? 'quiet-action' : 'primary-action', vi.closePreview, menu, signal);
}
