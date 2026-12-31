import type { AppState, AttemptSummary, CompletedAttemptRecord } from '../contracts';
import { vi } from '../messages';
import type { ScreenAction } from '../runtime-types';
import {
  failureText, historyStatusText, metricRows, observationChecks, recordLabel,
} from './attempt-summary';
import { besidePath, createPathView } from './attempt-path-view';
import { renderConfirmCard } from './help-popup';
import { createPopupFrame } from './popup-frame';

/* Game-style History popup (UI batch 03, #39). Not a dialog: an ordinary screen in the frame. */

export type HistoryState = Extract<AppState, { kind: 'history-loading' | 'history-list' | 'history-detail' }>;

export interface HistoryPopupDeps {
  onAction(action: ScreenAction): void;
  readonly signal: AbortSignal;
}

const PAGE_SIZE = 20;
const TITLE_ID = 'history-title';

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

function chevronIcon(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('action-icon');
  svg.innerHTML = '<path d="m9 6 6 6-6 6"/>';
  return svg;
}

function outcomeText(summary: AttemptSummary): string {
  return summary.outcome === 'success' ? vi.outcomeSuccess : vi.outcomeFail;
}

function statusLine(parent: HTMLElement, status: 'persistent' | 'session-only' | 'reset-required') {
  el('p', 'history-status', parent, historyStatusText(status))
    .setAttribute('role', status === 'reset-required' ? 'alert' : 'status');
}

function renderCard(list: HTMLElement, record: CompletedAttemptRecord, deps: HistoryPopupDeps) {
  const { summary } = record;
  const row = el('li', '', list);
  const card = actionButton(row, 'history-card', '',
    () => deps.onAction({ type: 'select-attempt', id: record.id }), deps.signal);
  card.dataset.attemptId = record.id;
  card.dataset.outcome = summary.outcome;
  card.setAttribute('aria-label', recordLabel(record));
  const main = el('span', 'history-card-main', card);
  const meta = el('span', 'history-card-meta', main);
  const date = el('time', '', meta, new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short', timeStyle: 'short',
  }).format(new Date(record.completedAt)));
  date.dateTime = record.completedAt;
  const badge = el('span', 'outcome-badge', meta, outcomeText(summary));
  badge.dataset.outcome = summary.outcome;
  badge.dataset.outcomeBadge = '';
  el('strong', '', main, vi[`stage${summary.stageId}`]);
  el('span', 'history-card-vehicle', main, vi[summary.vehicleId]);
  const detail = el('span', 'history-card-detail', card, vi.historyRowDetail);
  detail.append(chevronIcon());
}

/** Reset button, or the confirm card in its place, followed by the remaining actions. */
function resetAndActions(
  body: HTMLElement, resetRequested: boolean, disabled: boolean, deps: HistoryPopupDeps,
): HTMLDivElement {
  const { onAction, signal } = deps;
  if (resetRequested) {
    const confirm = renderConfirmCard(body, {
      title: vi.historyResetTitle, body: vi.historyResetBody,
      confirm: vi.confirmHistoryReset, cancel: vi.cancelHistoryReset, tone: 'danger',
      onConfirm: () => onAction({ type: 'confirm-history-reset' }),
      onCancel: () => onAction({ type: 'cancel-history-reset' }),
      signal,
    });
    confirm.dataset.confirmHistoryReset = '';
  }
  const actions = el('div', 'popup-actions', body);
  if (!resetRequested) {
    actionButton(actions, 'quiet-action history-reset-action', vi.historyReset,
      () => onAction({ type: 'request-history-reset' }), signal).disabled = disabled;
  }
  return actions;
}

function renderList(body: HTMLElement, state: Extract<HistoryState, { kind: 'history-list' }>,
  deps: HistoryPopupDeps) {
  const { records } = state;
  // No empty <ol>: an empty list still announces as a list to screen readers.
  const list = records.length ? el('ol', 'history-list', body) : null;
  if (!list) el('p', 'history-empty', body, vi.historyEmpty);
  let visible = 0;
  function appendRecords() {
    if (!list) return;
    for (const record of records.slice(visible, visible + PAGE_SIZE)) renderCard(list, record, deps);
    visible = Math.min(visible + PAGE_SIZE, records.length);
  }
  appendRecords();

  const footer = el('div', 'history-footer', body);
  const count = el('p', 'history-count', footer);
  count.setAttribute('role', 'status');
  const showCount = () => { count.textContent = `${vi.historyCount}: ${visible} / ${records.length}`; };
  showCount();
  if (records.length) el('p', 'history-hint', footer, vi.historyPickHint);
  const more = actionButton(footer, 'quiet-action', vi.showMoreHistory, () => {
    const firstNew = visible;
    appendRecords();
    showCount();
    more.hidden = visible >= records.length;
    list?.children.item(firstNew)?.querySelector('button')?.focus();
  }, deps.signal);
  more.hidden = visible >= records.length;

  // An unreadable store lists nothing but still needs the reset it asks for.
  const nothingToReset = records.length === 0 && state.status !== 'reset-required';
  const actions = resetAndActions(body, state.resetRequested, nothingToReset, deps);
  actionButton(actions, 'primary-action', vi.closePreview, () => deps.onAction({ type: 'menu' }), deps.signal);
}

function renderDetail(popup: HTMLElement, state: Extract<HistoryState, { kind: 'history-detail' }>,
  deps: HistoryPopupDeps) {
  const { summary } = state.record;
  const path = createPathView(summary, deps.signal);
  const body = path ? besidePath(popup, path) : popup;
  statusLine(body, state.status);
  const banner = el('section', 'popup-card history-banner', body);
  banner.dataset.outcome = summary.outcome;
  el('h2', 'popup-card-title', banner, recordLabel(state.record));
  el('p', 'history-banner-outcome', banner, summary.outcome === 'success' ? vi.recapSuccess
    : summary.failureReason ? failureText(summary) : vi.outcomeFail);

  if (path) body.append(path.words);

  const details = el('details', 'run-details', body);
  el('summary', '', details, vi.metricDetails);
  const grid = el('dl', 'metric-grid', details);
  for (const [label, value] of metricRows(summary)) {
    el('dt', '', grid, label);
    const description = el('dd', '', grid, value);
    if (label === vi.historyNearMisses && summary.nearMisses.length) description.dataset.warn = 'true';
  }

  const observations = observationChecks(summary);
  if (observations.length) {
    const section = el('section', 'history-observations', body);
    el('h3', '', section, vi.historyObservation);
    const list = el('dl', 'observation-list', section);
    for (const { moment, checks } of observations) {
      el('dt', '', list, moment);
      const chips = el('dd', '', list);
      checks.forEach(({ label, ok }, index) => {
        // Hidden separator keeps the row's text identical to the recap's "✓ a · ✗ b".
        if (index) el('span', 'check-chip-separator', chips, ' · ').setAttribute('aria-hidden', 'true');
        el('span', 'check-chip', chips, `${ok ? '✓' : '✗'} ${label}`).dataset.ok = String(ok);
      });
    }
  }

  const { onAction, signal } = deps;
  const actions = resetAndActions(body, state.resetRequested, false, deps);
  actions.prepend(actionButton(actions, 'accent-action', vi.backToHistory,
    () => onAction({ type: 'back-to-history' }), signal));
  actionButton(actions, 'quiet-action', vi.closePreview, () => onAction({ type: 'menu' }), signal);
}

export function renderHistoryPopup(screen: HTMLElement, state: HistoryState, deps: HistoryPopupDeps): void {
  const { body } = createPopupFrame(screen, {
    context: state.kind === 'history-detail' ? vi.historyDetailContext : vi.openHistory,
    onClose: () => deps.onAction({ type: 'menu' }),
    signal: deps.signal,
  });
  screen.setAttribute('aria-labelledby', TITLE_ID);
  el('h1', 'popup-title', body, vi.openHistory).id = TITLE_ID;

  if (state.kind === 'history-loading') {
    const status = el('p', 'history-status', body, vi.historyLoading);
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const actions = el('div', 'popup-actions', body);
    actionButton(actions, 'primary-action', vi.closePreview, () => deps.onAction({ type: 'menu' }), deps.signal);
  } else if (state.kind === 'history-list') {
    statusLine(body, state.status);
    renderList(body, state, deps);
  } else {
    renderDetail(body, state, deps);
  }
}
