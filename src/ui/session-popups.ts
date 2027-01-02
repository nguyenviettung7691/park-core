import { contactStopKey, type ContactWith } from '../contact-stop';
import type { AppState, DriveFacts, FailureReason, StageId, VehicleId } from '../contracts';
import type { GraphicsOfferView } from '../graphics-offer';
import { scenarios } from '../lessons/scenarios';
import { vi } from '../messages';
import type { ScreenAction, SettingsSaveV1 } from '../runtime-types';
import { factRows, failureText, historyStatusText, summaryRows } from './attempt-summary';
import { besidePath, createPathView } from './attempt-path-view';
import { renderGraphicsOffer } from './graphics-offer';
import { createLessonIllustration } from './lesson-illustrations';
import { createPopupFrame, trapFocus } from './popup-frame';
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
  /** The controls guide as the learner left it in this drive; until then it is closed on a low window. */
  readonly controlsShown?: boolean;
  readonly graphicsOffer?: GraphicsOfferView | null;
}

export type PauseVariant =
  | { readonly kind: 'lesson'; readonly stageId: StageId }
  | {
    readonly kind: 'drive'; readonly vehicleId: VehicleId; readonly contact: boolean;
    /** The NPC traffic or map end a contact stop hit, if any. */
    readonly contactWith?: ContactWith | null;
  };

/** The panel title; the pause screen is labelled by it. */
export const PAUSE_TITLE_ID = 'pause-dock-title';
/** The collapsible controls guide the toggle button shows and hides. */
export const PAUSE_GUIDE_ID = 'pause-dock-guide';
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

/** Up to this height a window shows only a few lines of the controls guide under the buttons (#235). */
const LOW_WINDOW_PX = 900;

function showGuide(toggle: HTMLButtonElement, guide: HTMLElement, show: boolean) {
  guide.hidden = !show;
  toggle.textContent = show ? vi.controlsToggleHide : vi.controlsToggleShow;
  toggle.setAttribute('aria-expanded', String(show));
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
  function controls() {
    const section = el('section', 'pause-dock__controls', screen);
    deps.inputControls(section);
    const toggle = el('button', 'quiet-action pause-dock__controls-toggle', section);
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', PAUSE_GUIDE_ID);
    const guide = el('div', 'pause-dock__guide', section);
    guide.id = PAUSE_GUIDE_ID;
    deps.controlsHelp(guide);
    showGuide(toggle, guide, deps.controlsShown ?? window.innerHeight > LOW_WINDOW_PX);
    toggle.addEventListener('click', () => {
      showGuide(toggle, guide, Boolean(guide.hidden));
      onAction({ type: 'show-controls', shown: !guide.hidden });
    }, { signal });
  }

  el('p', contact ? 'eyebrow pause-dock__eyebrow--danger' : 'eyebrow',
    screen, variant.kind === 'lesson' ? vi.pauseLessonEyebrow
      : contact ? vi.contactStopEyebrow : vi.pauseDriveEyebrow);
  const title = el('h1', 'pause-dock__title', screen,
    variant.kind === 'lesson' ? vi[scenarios[variant.stageId].titleKey] : vi.previewBadge);
  title.id = PAUSE_TITLE_ID;

  if (variant.kind === 'drive') {
    el('span', 'vehicle-chip', screen)
      .append(prepareIcon('car'), variant.vehicleId === 'sedan' ? vi.sedan : vi.cuv);
  }

  if (variant.kind === 'drive' && variant.contact) {
    const callout = el('div', 'popup-callout popup-callout--danger pause-dock__alert', screen);
    callout.append(prepareIcon('warning'));
    el('p', '', callout, vi[contactStopKey(variant.contactWith)]).id = PAUSE_ALERT_ID;
    const list = el('div', 'pause-dock__actions', screen);
    action(list, vi.putBack, { type: 'put-back' }, true);
    action(list, vi.resetPreview, { type: 'reset-preview' });
    action(list, vi.settingsTitle, { type: 'open-settings', tab: 'view' });
    action(list, vi.help, { type: 'open-help' });
    action(list, vi.closePreview, { type: 'menu' });
    return;
  }

  // The buttons come first, whatever the window's height: the guide below them is long.
  const lesson = variant.kind === 'lesson';
  const startOver = lesson ? vi.retryLesson : vi.resetPreview;
  const list = el('div', 'pause-dock__actions', screen);
  action(list, lesson ? vi.resumeLesson : vi.resumePreview, { type: 'resume' }, true).disabled = deps.resumeDisabled;
  action(list, vi.settingsTitle, { type: 'open-settings', tab: 'view' });
  action(list, vi.help, { type: 'open-help' });
  action(list, startOver, { type: lesson ? 'retry' : 'reset-preview' });
  action(list, vi.closePreview, { type: 'menu' });
  renderGraphicsOffer(screen, deps.graphicsOffer ?? null, onAction, startOver);
  controls();
}

const PRACTICE_MESSAGES: Readonly<Record<FailureReason, keyof typeof vi>> = {
  collision: 'practiceCollision',
  'curb-contact': 'practiceCurbContact',
  'out-of-bounds': 'practiceOutOfBounds',
  tipped: 'practiceTipped',
  'speed-envelope': 'practiceSpeedEnvelope',
  'wheel-stop-mounted': 'practiceWheelStopMounted',
  'missed-observation': 'practiceMissedObservation',
};

export interface RecapDeps {
  readonly onAction: (action: ScreenAction) => void;
  readonly signal: AbortSignal;
  readonly graphicsOffer?: GraphicsOfferView | null;
}

/** The recap title; the recap screen is labelled by it. */
export const RECAP_TITLE_ID = 'recap-title';

const CHECK_ICON = '<path d="m5 12.5 4.5 4.5L19 7.5"/>';

function recapCheckBadge(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '3');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('recap-check');
  svg.innerHTML = CHECK_ICON;
  return svg;
}

export function renderRecapPopup(
  screen: HTMLElement, state: Extract<AppState, { kind: 'success' | 'fail' }>, deps: RecapDeps,
): void {
  const { onAction, signal } = deps;
  const { summary } = state;
  const success = state.kind === 'success';
  const menu = () => onAction({ type: 'menu' });
  screen.classList.add('recap-popup');
  const stageLabel = vi[`stage${summary.stageId}`];
  const { body } = createPopupFrame(screen, { context: stageLabel, onClose: menu, signal });
  trapFocus(screen, menu, signal);
  screen.setAttribute('aria-labelledby', RECAP_TITLE_ID);

  function action(parent: HTMLElement, label: string, next: ScreenAction, primary = false) {
    const button = el('button', primary ? 'primary-action' : 'quiet-action', parent, label);
    button.type = 'button';
    button.addEventListener('click', () => onAction(next), { signal });
    return button;
  }

  const head = el('div', `recap-head ${success ? 'recap-head--ok' : 'recap-head--fail'}`, body);
  el('h1', 'popup-title', head, success ? vi.successTitle : vi.failTitle).id = RECAP_TITLE_ID;
  el('p', 'eyebrow', head, `${stageLabel} · ${vi[summary.vehicleId]}`);

  const path = createPathView(summary, signal);
  const main = path ? besidePath(body, path) : body;
  if (success && !path) {
    const figure = el('div', 'recap-figure', main);
    figure.append(createLessonIllustration(summary.stageId, summary.vehicleId));
    const badge = el('span', 'recap-badge recap-badge--ok', figure);
    badge.setAttribute('aria-hidden', 'true');
    badge.append(recapCheckBadge());
  }
  el('p', '', main, state.historyStatus === 'saving'
    ? vi.historyLoading : historyStatusText(state.historyStatus)).setAttribute('role', 'status');

  const reasoned = !success && summary.failureReason !== null;
  const outcome = el('p', reasoned ? 'lead failure-reason-badge' : 'lead', main, success
    ? vi.recapSuccess : reasoned ? failureText(summary) : vi.outcomeFail);
  if (reasoned) outcome.prepend(prepareIcon('warning'));
  outcome.dataset.recapOutcome = summary.outcome;

  if (summary.failureReason) {
    const tip = el('aside', 'practice-tip coaching-box', main);
    tip.dataset.practiceTip = '';
    el('h2', '', tip, vi.practiceLabel);
    el('p', '', tip, vi[PRACTICE_MESSAGES[summary.failureReason]]);
  }

  if (path) main.append(path.words);

  const details = el('details', 'recap-details', main);
  el('summary', '', details, vi.metricDetails);
  let list = el('dl', 'metric-grid', details);
  for (const row of summaryRows(summary)) {
    if (typeof row === 'string') {
      el('h3', '', details, row);
      list = el('dl', 'metric-grid', details);
      continue;
    }
    el('dt', '', list, row[0]);
    el('dd', '', list, row[1]);
  }

  renderGraphicsOffer(main, deps.graphicsOffer ?? null, onAction);
  const actions = el('div', 'popup-actions popup-actions--stack', main);
  if (success) action(actions, vi.continue, { type: 'continue' }, true);
  action(actions, vi.retryLesson, { type: 'retry' }, !success);
  action(actions, vi.closePreview, { type: 'menu' });
}

/** The learner has parked in the bay marked in free drive (#204): the facts, shown once. */
export function renderParkedPopup(screen: HTMLElement, facts: DriveFacts, deps: RecapDeps): void {
  const { onAction, signal } = deps;
  const driveOn = () => onAction({ type: 'resume' });
  screen.classList.add('recap-popup');
  const { body } = createPopupFrame(screen, { context: vi.freeDrive, onClose: driveOn, signal });
  trapFocus(screen, driveOn, signal);
  screen.setAttribute('aria-labelledby', RECAP_TITLE_ID);

  const head = el('div', 'recap-head recap-head--ok', body);
  el('h1', 'popup-title', head, vi.bayParkedTitle).id = RECAP_TITLE_ID;
  el('p', 'eyebrow', head, `${vi.bayTitle} · ${vi[facts.vehicleId]}`);
  el('p', 'lead', body, vi.bayParkedLead);
  const list = el('dl', 'metric-grid', el('div', 'recap-details', body));
  for (const [label, value] of factRows(facts)) {
    el('dt', '', list, label);
    el('dd', '', list, value);
  }
  el('p', 'helper-note', body, vi.bayParkedNote);

  renderGraphicsOffer(body, deps.graphicsOffer ?? null, onAction, vi.resetPreview);
  const actions = el('div', 'popup-actions popup-actions--stack', body);
  for (const [label, next, primary] of [
    [vi.bayDriveOn, { type: 'resume' }, true], [vi.closePreview, { type: 'menu' }, false],
  ] as const) {
    const button = el('button', primary ? 'primary-action' : 'quiet-action', actions, label);
    button.type = 'button';
    button.addEventListener('click', () => onAction(next), { signal });
  }
}
