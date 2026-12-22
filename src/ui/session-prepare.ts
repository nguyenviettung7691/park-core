import type { MessageKey, StageId } from '../contracts';
import { formatControls } from './control-text';
import { scenarios } from '../lessons/scenarios';
import { LAST_STAGE_ID } from '../lessons/stage-ids';
import { vi } from '../messages';
import type { AssetLoadProgress, ScreenAction, ScreenContext } from '../runtime-types';
import type { TimeOfDay, Weather } from '../world/weather/conditions';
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
  // Times of day: the sun's place over the horizon, then the moon.
  daybreak: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 9V3M9.5 5.5 12 3l2.5 2.5M4 11l1.5 1.5M20 11l-1.5 1.5"/>',
  daytime: '<path d="M3 20h18M9 3v1.5M3 9h1.5M4.8 4.8l1 1M13.2 4.8l-1 1M4.8 13.2l1-1"/><circle cx="9" cy="9" r="2.8"/>',
  noon: '<path d="M3 20h18M12 2v1.5M5 9h1.5M17.5 9H19M7 4l1 1M17 4l-1 1M12 14.5V17"/><circle cx="12" cy="9" r="3"/>',
  afternoon: '<path d="M3 20h18M20 8.5V10M14 15h1.5M19.2 10.8l-1 1M10.8 10.8l1 1M15 8v1.5"/><circle cx="15" cy="15" r="2.8"/>',
  sunset: '<path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 3v6M9.5 6.5 12 9l2.5-2.5M4 11l1.5 1.5M20 11l-1.5 1.5"/>',
  night: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
  // Weather: a full sun, or a cloud with what falls from it.
  clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19"/>',
  cloudy: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18Z"/>',
  fog: '<path d="M7 12h10a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7 4.6 3.8 3.8 0 0 0 7 12ZM4 16h16M6 20h12"/>',
  'light-rain': '<path d="M7 14h10a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7 6.6 3.8 3.8 0 0 0 7 14ZM10 18l-.8 2M15 18l-.8 2"/>',
  'heavy-rain': '<path d="M7 13h10a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7 5.6 3.8 3.8 0 0 0 7 13ZM8 16l-2 5M12 16l-2 5M16 16l-2 5M20 16l-2 5"/>',
  storm: '<path d="M7 13h10a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7 5.6 3.8 3.8 0 0 0 7 13ZM13 12l-3 5h4l-3 5"/>',
} as const satisfies Readonly<Record<'car' | 'target' | 'warning' | TimeOfDay | Weather, string>>;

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
  const { timeOfDay, weather } = scenario.conditions;
  el('span', 'meta-chip', chips).append(prepareIcon(timeOfDay), TIME_NAMES[timeOfDay]);
  el('span', 'meta-chip', chips).append(prepareIcon(weather), WEATHER_NAMES[weather]);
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
