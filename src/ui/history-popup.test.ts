// @vitest-environment jsdom
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen } from './screens';
import { pathOf } from '../lessons/attempt-path-test-utils';
import { recordLabel } from './attempt-summary';
import type { AppState, AttemptSummary, CompletedAttemptRecord } from '../contracts';
import type { ScreenContext } from '../runtime-types';
import { vi as messages } from '../messages';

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

const success: AttemptSummary = {
  stageId: 2, vehicleId: 'sedan', outcome: 'success', failureReason: null, obstacleId: null,
  elapsedSimulationS: 40, closestSampledClearanceM: 0.4, peakSpeedMps: 1.2,
  directionChanges: 2, curbTouches: 0, nearMisses: [], observations: [],
  acknowledgedStepIds: [], usedAids: [],
};
const fail: AttemptSummary = {
  ...success, vehicleId: 'cuv', outcome: 'fail', failureReason: 'collision',
  obstacleId: 'stage2-parked-left',
  nearMisses: [{ actorId: 'ped-1', atS: 3 }],
  observations: [
    { moment: 'reverse', atS: 5, side: null, performed: ['mirror-rear'], missed: ['rear-window'] },
  ],
};
const record = (id: string, summary: AttemptSummary): CompletedAttemptRecord => ({
  id, completedAt: '2026-11-04T10:00:00.000Z', summary,
});

function mount(state: AppState) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  mountScreen(element, state, context, action);
  return { element, action, screen: element.querySelector('main')! };
}

const buttons = (element: HTMLElement) => [...element.querySelectorAll<HTMLButtonElement>('button')];
const byLabel = (element: HTMLElement, label: string) =>
  buttons(element).find((button) => button.textContent === label);

it('list cards', () => {
  const records = [record('a', success), record('b', fail)];
  const { element, action, screen } = mount({
    kind: 'history-list', records, status: 'persistent', resetRequested: false,
  });
  expect(screen.getAttribute('role')).toBeNull();
  const title = screen.querySelector('h1')!;
  expect(title.textContent).toBe(messages.openHistory);
  expect(screen.getAttribute('aria-labelledby')).toBe(title.id);
  expect(title.id).not.toBe('');
  expect(screen.querySelector('.popup-context')?.textContent).toBe(messages.openHistory);
  const cards = [...element.querySelectorAll<HTMLButtonElement>('[data-attempt-id]')];
  expect(cards).toHaveLength(2);
  records.forEach((entry, index) => {
    const card = cards[index]!;
    expect(card.tagName).toBe('BUTTON');
    expect(card.getAttribute('aria-label')).toBe(recordLabel(entry));
    expect(card.dataset.outcome).toBe(entry.summary.outcome);
    expect(card.querySelector('time')?.getAttribute('datetime')).toBe(entry.completedAt);
    expect(card.querySelector('[data-outcome-badge]')?.textContent)
      .toBe(entry.summary.outcome === 'success' ? messages.outcomeSuccess : messages.outcomeFail);
    expect(card.querySelector('strong')?.textContent).toBe(messages.stage2);
    expect(card.textContent).toContain(entry.summary.vehicleId === 'sedan' ? messages.sedan : messages.cuv);
    expect(card.textContent).toContain(messages.historyRowDetail);
  });
  cards[1]!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'select-attempt', id: 'b' });
  expect(element.textContent).toContain(messages.historyPickHint);
  expect(byLabel(element, messages.historyReset)?.disabled).toBe(false);
  element.querySelector<HTMLButtonElement>('.popup-close')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'menu' });
  byLabel(element, messages.closePreview)!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'menu' });
});

it('empty state', () => {
  const { element } = mount({ kind: 'history-list', records: [], status: 'persistent', resetRequested: false });
  expect(element.querySelector('.history-empty')?.textContent).toBe(messages.historyEmpty);
  expect(byLabel(element, messages.historyReset)?.disabled).toBe(true);
  expect(element.textContent).not.toContain(messages.historyPickHint);
  expect(element.querySelectorAll('[data-attempt-id]')).toHaveLength(0);
  expect(element.querySelector('ol')).toBeNull();
  expect(byLabel(element, messages.showMoreHistory)?.hidden).toBe(true);
  expect(element.querySelector('.history-count')?.textContent).toBe(`${messages.historyCount}: 0 / 0`);
  expect(document.activeElement).toBe(byLabel(element, messages.closePreview));
});

it('an unreadable store with no records keeps the reset enabled', () => {
  const { element, action } = mount({ kind: 'history-list', records: [], status: 'reset-required', resetRequested: false });
  const reset = byLabel(element, messages.historyReset)!;
  expect(reset.disabled).toBe(false);
  reset.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'request-history-reset' });
});

it('pages records and focuses the first new card', () => {
  const records = Array.from({ length: 45 }, (_, index) => record(`attempt-${index}`, success));
  const { element } = mount({ kind: 'history-list', records, status: 'persistent', resetRequested: false });
  const count = () => [...element.querySelectorAll('[role="status"]')]
    .find((node) => node.textContent?.startsWith(messages.historyCount))?.textContent;
  expect(element.querySelectorAll('[data-attempt-id]')).toHaveLength(20);
  expect(count()).toBe('Số lượt đang hiển thị: 20 / 45');
  const more = byLabel(element, messages.showMoreHistory)!;
  more.click();
  expect(element.querySelectorAll('[data-attempt-id]')).toHaveLength(40);
  expect(count()).toBe('Số lượt đang hiển thị: 40 / 45');
  expect(document.activeElement).toBe(element.querySelector('[data-attempt-id="attempt-20"]'));
  more.click();
  expect(element.querySelectorAll('[data-attempt-id]')).toHaveLength(45);
  expect(more.hidden).toBe(true);
});

it('detail', () => {
  const entry = record('b', fail);
  const { element, action, screen } = mount({
    kind: 'history-detail', record: entry, status: 'persistent', resetRequested: false,
  });
  expect(screen.getAttribute('role')).toBeNull();
  expect(screen.getAttribute('aria-labelledby')).toBe(screen.querySelector('h1')!.id);
  expect(screen.querySelector('.popup-context')?.textContent).toBe(messages.historyDetailContext);
  const banner = element.querySelector('.history-banner')!;
  expect(banner.getAttribute('data-outcome')).toBe('fail');
  expect(banner.querySelector('h2')?.textContent).toBe(recordLabel(entry));
  expect(banner.textContent).toContain(messages.failureCollision);
  const details = element.querySelector<HTMLDetailsElement>('details.run-details')!;
  expect(details.open).toBe(false);
  expect(details.querySelector('summary')?.textContent).toBe(messages.metricDetails);
  const grid = details.querySelector('dl')!;
  expect(grid.textContent).toContain(messages.historyPeakSpeed);
  const nearMissTerm = [...grid.querySelectorAll('dt')].find((node) => node.textContent === messages.historyNearMisses)!;
  expect((nearMissTerm.nextElementSibling as HTMLElement).dataset.warn).toBe('true');
  const peakTerm = [...grid.querySelectorAll('dt')].find((node) => node.textContent === messages.historyPeakSpeed)!;
  expect((peakTerm.nextElementSibling as HTMLElement).dataset.warn).toBeUndefined();
  const heading = [...element.querySelectorAll('h3')].find((node) => node.textContent === messages.historyObservation);
  expect(heading).toBeDefined();
  const chips = [...element.querySelectorAll<HTMLElement>('[data-ok]')];
  expect(chips.map((chip) => [chip.dataset.ok, chip.textContent])).toEqual([
    ['true', `✓ ${messages.observationMirrorRear}`],
    ['false', `✗ ${messages.observationRearWindow}`],
  ]);
  for (const [label, type] of [
    [messages.backToHistory, 'back-to-history'],
    [messages.historyReset, 'request-history-reset'],
    [messages.closePreview, 'menu'],
  ] as const) {
    byLabel(element, label)!.click();
    expect(action).toHaveBeenLastCalledWith({ type });
  }
});

it('detail shows the attempt from above, and older attempts open without it', () => {
  const state = { kind: 'history-detail', status: 'persistent', resetRequested: false } as const;
  const path = pathOf(2, 'cuv', [{ speedMps: -1, forS: 4 }], { failedAt: [-2, 5] });
  const { element } = mount({ ...state, record: record('b', { ...fail, path }) });
  const figure = element.querySelector('.path-view')!;
  expect(figure.previousElementSibling).toBe(element.querySelector('h1'));
  // Beside the picture is all the rest, with what it shows in words under the result.
  const main = figure.nextElementSibling!;
  const words = main.querySelector('.history-banner')!.nextElementSibling!;
  expect(words.classList).toContain('path-legend');
  expect(words.textContent).toContain(messages.pathCollision);
  expect(main.querySelectorAll('.popup-actions button')).toHaveLength(3);
  document.body.replaceChildren();
  expect(mount({ ...state, record: record('b', fail) }).element.querySelector('.path-view')).toBeNull();
});

it('detail of a success has no near-miss warning', () => {
  const { element } = mount({
    kind: 'history-detail', record: record('a', success), status: 'persistent', resetRequested: false,
  });
  expect(element.querySelector('.history-banner')?.getAttribute('data-outcome')).toBe('success');
  expect(element.querySelector('.history-banner')?.textContent).toContain(messages.recapSuccess);
  expect(element.querySelector('[data-warn]')).toBeNull();
  expect(element.querySelector('[data-ok]')).toBeNull();
});

it.each([
  { kind: 'history-list', records: [record('a', success)], status: 'persistent', resetRequested: true },
  { kind: 'history-detail', record: record('a', success), status: 'persistent', resetRequested: true },
] as const)('reset card on $kind', (state) => {
  const { element, action } = mount(state);
  expect(byLabel(element, messages.historyReset)).toBeUndefined();
  const card = element.querySelector('.confirm-card')!;
  expect(card.querySelector('h2')?.textContent).toBe(messages.historyResetTitle);
  expect(card.textContent).toContain(messages.historyResetBody);
  const confirm = byLabel(element, messages.confirmHistoryReset)!;
  expect(document.activeElement).toBe(confirm);
  expect(confirm.classList.contains('danger-action')).toBe(true);
  expect(confirm.classList.contains('accent-action')).toBe(false);
  confirm.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'confirm-history-reset' });
  byLabel(element, messages.cancelHistoryReset)!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'cancel-history-reset' });
});

it('loading', () => {
  const { element, action, screen } = mount({ kind: 'history-loading' });
  expect(screen.getAttribute('aria-labelledby')).toBe(screen.querySelector('h1')!.id);
  expect(screen.querySelector('.popup-context')?.textContent).toBe(messages.openHistory);
  expect(element.querySelector('[role="status"]')?.textContent).toBe(messages.historyLoading);
  byLabel(element, messages.closePreview)!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'menu' });
});
