import type {
  AppState, AttemptSummary, CompletedAttemptRecord, FailureReason, InputSource, ObservationRecord,
  ObservationTarget,
} from '../contracts';
import { vi } from '../messages';
import type {
  AttemptHistoryStatus, PersistenceRecord, ScreenAction, ScreenContext, SettingsSaveV1, ShellView,
} from '../runtime-types';
import { OBSERVATION_TARGET_MESSAGES } from './observation-labels';
import { requiredTargets } from '../lessons/observation';
import { scenarios } from '../lessons/scenarios';
import { createParkingIllustration } from './illustrations';
import { renderMainMenu, spotlightStage } from './main-menu';
import { mountViewSettings, type MountedViewSettings } from './view-settings';
import type { ControllerProfile, ControllerProfileId } from '../input/profiles';
export { mountCalibration } from './calibration';

export interface InputSetup {
  readonly source: InputSource;
  readonly index: number | null;
  readonly devices: readonly { readonly index: number; readonly id: string }[];
  readonly ready: boolean;
  readonly savedCalibrationAvailable: boolean;
  /** The selected device has a saved calibration without any of the four look buttons. */
  readonly lookButtonsMissing: boolean;
  readonly profiles: readonly ControllerProfile[];
  readonly matchedProfileId: ControllerProfileId | null;
}

const FAILURE_MESSAGES: Readonly<Record<FailureReason, keyof typeof vi>> = {
  collision: 'failureCollision',
  'curb-contact': 'failureCurbContact',
  'out-of-bounds': 'failureOutOfBounds',
  tipped: 'failureTipped',
  'speed-envelope': 'failureSpeedEnvelope',
  'wheel-stop-mounted': 'failureWheelStopMounted',
  'missed-observation': 'failureMissedObservation',
};
const PRACTICE_MESSAGES: Readonly<Record<FailureReason, keyof typeof vi>> = {
  collision: 'practiceCollision',
  'curb-contact': 'practiceCurbContact',
  'out-of-bounds': 'practiceOutOfBounds',
  tipped: 'practiceTipped',
  'speed-envelope': 'practiceSpeedEnvelope',
  'wheel-stop-mounted': 'practiceWheelStopMounted',
  'missed-observation': 'practiceMissedObservation',
};
const STEP_LABELS = new Map(
  Object.values(scenarios).flatMap(({ steps }) =>
    steps.map((step) => [step.id, vi[step.instructionKey]] as const)),
);
const OBSTACLE_MESSAGES: Readonly<Record<string, keyof typeof vi>> = {
  ground: 'obstacleGround',
  'roadside-curb-left': 'obstacleRoadsideCurb',
  'roadside-curb-right': 'obstacleRoadsideCurb',
  'stage1-wheel-stop': 'obstacleWheelStop',
  'stage2-wheel-stop': 'obstacleWheelStop',
  'stage4-wheel-stop': 'obstacleWheelStop',
  'stage1-parked-left': 'obstacleStage1Left',
  'stage1-parked-right': 'obstacleStage1Right',
  'stage2-parked-left': 'obstacleStage2Left',
  'stage2-parked-right': 'obstacleStage2Right',
  'stage3-parked-rear': 'obstacleStage3Rear',
  'stage3-parked-front': 'obstacleStage3Front',
  'stage4-adjacent-vehicle': 'obstacleStage4Vehicle',
  'stage5-parked-rear': 'obstacleStage5Rear',
  'stage5-parked-front': 'obstacleStage5Front',
};

function historyStatusText(status: AttemptHistoryStatus): string {
  if (status === 'persistent') return vi.historyPersistent;
  if (status === 'reset-required') return vi.historyResetRequired;
  return vi.historySessionOnly;
}

function momentLabel(record: ObservationRecord, reverseNumber: number): string {
  if (record.moment === 'reverse') return `${vi.observationMomentReverse} ${reverseNumber}`;
  if (record.moment === 'moving-off') return vi.observationMomentMoveOff;
  return record.moment === 'signal-left'
    ? vi.observationMomentSignalLeft : vi.observationMomentSignalRight;
}

/** Required targets of a record, in the order the check lists them. */
function recordTargets(record: ObservationRecord): readonly ObservationTarget[] {
  const all = new Set([...record.performed, ...record.missed]);
  return requiredTargets(record.moment, record.side).filter((target) => all.has(target));
}

/** A [label, value] row, or a bare string for a section heading. */
type SummaryRow = readonly [string, string] | string;

function observationRows(summary: AttemptSummary): readonly SummaryRow[] {
  let reverses = 0;
  if (!summary.observations.length) return [];
  const records = summary.observations.map((record) => {
    const label = momentLabel(record, record.moment === 'reverse' ? ++reverses : 0);
    const value = recordTargets(record).map((target) =>
      `${record.performed.includes(target) ? '✓' : '✗'} ${vi[OBSERVATION_TARGET_MESSAGES[target]]}`).join(' · ');
    return [label, value] as const;
  });
  return [vi.historyObservation, ...records];
}

function failureText(summary: AttemptSummary): string {
  const message = vi[FAILURE_MESSAGES[summary.failureReason!]];
  if (summary.failureReason !== 'missed-observation') return message;
  const last = [...summary.observations].reverse().find((record) => record.moment === 'reverse');
  if (!last?.missed.length) return message;
  const missed = recordTargets(last).filter((target) => last.missed.includes(target));
  return `${message}: ${missed.map((target) => vi[OBSERVATION_TARGET_MESSAGES[target]]).join(', ')}`;
}

function summaryRows(summary: AttemptSummary): readonly SummaryRow[] {
  const clearances = summary.closestSampledClearanceM === null
    ? vi.noRecordedValue
    : `${summary.closestSampledClearanceM.toFixed(2)} m`;
  const steps = summary.acknowledgedStepIds.length
    ? summary.acknowledgedStepIds
      .map((id) => STEP_LABELS.get(id) ?? vi.historyUnknownStep).join('; ')
    : vi.noRecordedValue;
  const aids = summary.usedAids.length
    ? summary.usedAids.map((aid) => vi[aid === 'chase' ? 'aidChase'
      : aid === '360' ? 'aid360' : aid === 'trajectory' ? 'aidTrajectory' : 'aidHelp']).join(', ')
    : vi.noRecordedValue;
  const kinds = [...new Set(summary.nearMisses.map((miss) =>
    miss.actorId.startsWith('car-') ? vi.nearMissCar : vi.nearMissPedestrian))];
  const nearMisses = summary.nearMisses.length
    ? `${summary.nearMisses.length} (${kinds.join(', ')})`
    : vi.noRecordedValue;
  const rows: SummaryRow[] = [
    [vi.historyElapsed, `${summary.elapsedSimulationS.toFixed(1)} giây`],
    [vi.historyClosestClearance, clearances],
    [vi.historyPeakSpeed, `${(summary.peakSpeedMps * 3.6).toFixed(1)} km/h`],
    [vi.historyDirectionChanges, String(summary.directionChanges)],
    [vi.metricCurbTouches, String(summary.curbTouches)],
    [vi.historyNearMisses, nearMisses],
    [vi.historyAcknowledged, steps],
    [vi.historyAids, aids],
  ];
  if (summary.failureReason) {
    rows.push([vi.historyFailure, failureText(summary)]);
  }
  if (summary.obstacleId) {
    const message = OBSTACLE_MESSAGES[summary.obstacleId]
      ?? (summary.obstacleId.startsWith('ped-') ? 'obstaclePedestrian'
        : summary.obstacleId.startsWith('car-') ? 'obstacleMovingCar'
          : 'historyObstacleGeneric');
    rows.push([vi.historyObstacle, vi[message]]);
  }
  rows.push(...observationRows(summary));
  return rows;
}

function recordLabel(record: CompletedAttemptRecord): string {
  const date = new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(record.completedAt));
  const vehicle = record.summary.vehicleId === 'sedan' ? vi.sedan : vi.cuv;
  const result = record.summary.outcome === 'success' ? vi.outcomeSuccess : vi.outcomeFail;
  return `${date} — ${vi[`stage${record.summary.stageId}`]} — ${vehicle} — ${result}`;
}

export function mountScreen(
  root: HTMLElement,
  state: AppState,
  context: ScreenContext,
  onAction: (action: ScreenAction) => void,
  view?: ShellView,
  input?: InputSetup,
  getSettings: () => SettingsSaveV1 = () => context.settings,
): () => void {
  const screen = document.createElement('main');
  const preview = view?.preview ?? 'closed';
  screen.className = preview === 'running' ? 'preview-shell panel' : 'screen panel';
  screen.dataset.screen = state.kind;
  if (preview === 'paused') screen.classList.add('preview-paused');
  const listeners = new AbortController();
  let settingsMount: MountedViewSettings | undefined;
  let unmountBenchmark: (() => void) | undefined;

  function text(tag: 'h1' | 'h2' | 'p', value: string, parent: HTMLElement = screen) {
    const element = document.createElement(tag);
    element.textContent = value;
    parent.append(element);
    return element;
  }

  function button(label: string, handler: () => void, parent: HTMLElement = screen) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', handler, { signal: listeners.signal });
    parent.append(element);
    return element;
  }

  function persistenceNotices(parent: HTMLElement = screen) {
    if (context.onboarding.status !== 'persistent') {
      text('p', `${vi.tutorialRecord}: ${context.onboarding.status === 'reset-required'
        ? vi.unreadableRecord : vi.sessionOnlyRecord}`, parent).setAttribute('role',
        context.onboarding.status === 'reset-required' ? 'alert' : 'status');
    }
    const records: readonly PersistenceRecord[] = ['progress', 'settings', 'calibration'];
    for (const record of records) {
      const label = record === 'progress' ? vi.progressRecord
        : record === 'settings' ? vi.settingsRecord : vi.calibrationRecord;
      if (context.recordStatus[record] === 'session-only') {
        const notice = text('p', `${label}: ${vi.sessionOnlyRecord}`, parent);
        notice.className = 'storage-notice';
        notice.setAttribute('role', 'status');
      } else if (context.recordStatus[record] === 'reset-required') {
        const notice = text('p', `${label}: ${vi.unreadableRecord}`, parent);
        notice.className = 'storage-notice';
        notice.setAttribute('role', 'alert');
        if (context.resetRequested === record) {
          const confirm = button(vi.confirmResetRecord, () =>
            onAction({ type: 'confirm-reset', record }), parent);
          confirm.dataset.confirmReset = record;
          button(vi.cancelReset, () => onAction({ type: 'cancel-reset' }), parent);
        } else {
          const request = button(vi.requestResetRecord, () =>
            onAction({ type: 'request-reset', record }), parent);
          request.dataset.resetRecord = record;
        }
      }
    }
  }

  function renderSummary(summary: AttemptSummary) {
    const outcome = text('p', summary.outcome === 'success' ? vi.recapSuccess
      : summary.failureReason ? failureText(summary) : vi.outcomeFail);
    outcome.dataset.recapOutcome = summary.outcome;
    outcome.className = 'lead';
    if (summary.failureReason) {
      const tip = document.createElement('aside');
      tip.dataset.practiceTip = '';
      tip.className = 'practice-tip';
      text('h2', vi.practiceLabel, tip);
      text('p', vi[PRACTICE_MESSAGES[summary.failureReason]], tip);
      screen.append(tip);
    }
    const details = document.createElement('details');
    const heading = document.createElement('summary');
    heading.textContent = vi.metricDetails;
    let list = document.createElement('dl');
    details.append(heading, list);
    for (const row of summaryRows(summary)) {
      if (typeof row === 'string') {
        const sectionHeading = document.createElement('h3');
        sectionHeading.textContent = row;
        details.append(sectionHeading);
        list = document.createElement('dl');
        details.append(list);
        continue;
      }
      const [label, value] = row;
      const term = document.createElement('dt');
      term.textContent = label;
      const description = document.createElement('dd');
      description.textContent = value;
      list.append(term, description);
    }
    screen.append(details);
  }

  function historyResetControls(resetRequested: boolean) {
    if (resetRequested) {
      button(vi.confirmHistoryReset, () => onAction({ type: 'confirm-history-reset' }));
      button(vi.cancelHistoryReset, () => onAction({ type: 'cancel-history-reset' }));
    } else {
      button(vi.historyReset, () => onAction({ type: 'request-history-reset' }));
    }
  }

  function inputControls(parent: HTMLElement = screen) {
    if (!input) return;
    function select(
      name: string, labelText: string, options: readonly (readonly [string, string])[],
      value: string, onChange: (value: string) => void,
    ) {
      const label = document.createElement('label');
      label.textContent = labelText;
      const node = document.createElement('select');
      node.id = name;
      label.htmlFor = name;
      for (const [key, text] of options) {
        const option = document.createElement('option');
        option.value = key; option.textContent = text;
        node.append(option);
      }
      node.value = value;
      node.addEventListener('change', () => onChange(node.value), { signal: listeners.signal });
      parent.append(label, node);
    }
    select('input-source', vi.inputSource, [['keyboard', vi.keyboard], ['gamepad', vi.gamepad]],
      input.source, (source) => {
        if (source !== 'keyboard' && source !== 'gamepad') throw new RangeError('Invalid input source');
        onAction({ type: 'select-input', source, gamepadIndex: input.index });
      });
    if (input.source === 'gamepad') {
      text('p', vi.deviceHelp, parent);
      select('input-device', vi.device,
        [['', vi.controllerDisconnected], ...input.devices.map((device) =>
          [String(device.index), device.id] as const)], input.index === null ? '' : String(input.index),
        (value) => onAction({
          type: 'select-input', source: 'gamepad', gamepadIndex: value === '' ? null : Number(value),
        }));
      const matchStatus = text('p',
        input.matchedProfileId ? vi.profileMatchSuggested : vi.profileMatchNone, parent);
      matchStatus.dataset.profileMatchStatus = '';
      matchStatus.id = 'profile-match-status';
      const choices = document.createElement('div');
      choices.className = 'controller-profile-list';
      choices.setAttribute('role', 'group');
      choices.setAttribute('aria-label', vi.controllerProfiles);
      for (const profile of input.profiles) {
        const choice = button(profile.name, () => onAction({
          type: 'open-profile-verification', profileId: profile.id,
        }), choices);
        choice.dataset.controllerProfile = profile.id;
        choice.setAttribute('aria-describedby', matchStatus.id);
        if (profile.id === input.matchedProfileId) choice.dataset.suggested = 'true';
        choice.disabled = input.index === null;
      }
      parent.append(choices);
      button(vi.discoverDevices, () => onAction({
        type: 'select-input', source: 'gamepad', gamepadIndex: input.index,
      }), parent).id = 'discover-devices';
      if (input.savedCalibrationAvailable) {
        text('p', vi.savedCalibrationHelp, parent);
        const verify = button(vi.verifySavedCalibration, () =>
          onAction({ type: 'verify-saved-calibration' }), parent);
        verify.id = 'verify-saved-calibration';
      }
      if (!input.ready) text('p', vi.controllerNeedsSetup, parent);
      if (input.lookButtonsMissing) {
        const lookNotice = text('p', vi.lookButtonsNotice, parent);
        lookNotice.id = 'look-buttons-notice';
        lookNotice.setAttribute('role', 'status');
      }
      const setup = button(vi.calibrate, () => onAction({ type: 'open-calibration' }), parent);
      setup.id = 'calibrate-device';
      setup.disabled = input.index === null;
    }
  }

  if (view?.overlay) {
    const overlay = view.overlay;
    screen.dataset.screen = overlay.kind;
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-label', overlay.kind === 'help' ? vi.help : vi.settingsTitle);
    text('h1', overlay.kind === 'help' ? vi.help : vi.settingsTitle);
    if (overlay.kind === 'help') {
      text('p', vi.controlsHelp);
      text('p', vi.sensorGuidance);
      text('p', vi.menuNotice);
      button(vi.replayTutorial, () => onAction({ type: 'replay-tutorial' }));
      if (context.onboarding.status !== 'persistent') {
        text('p', `${vi.tutorialRecord}: ${context.onboarding.status === 'reset-required'
          ? vi.unreadableRecord : vi.sessionOnlyRecord}`).setAttribute('role', 'status');
      }
      if (context.onboardingResetRequested) {
        button(vi.tutorialRecordConfirm, () => onAction({ type: 'confirm-onboarding-reset' }));
        button(vi.cancel, () => onAction({ type: 'cancel-onboarding-reset' }));
      } else button(vi.tutorialRecordReset, () => onAction({ type: 'request-onboarding-reset' }));
    } else if (overlay.kind === 'settings') {
      const tabs = document.createElement('nav');
      tabs.className = 'action-row';
      for (const [tab, label] of [['view', vi.viewTab], ['audio', vi.audioTab], ['input', vi.inputTab]] as const) {
        const choice = button(label, () => onAction({ type: 'open-settings', tab }), tabs);
        choice.setAttribute('aria-pressed', String(overlay.tab === tab));
      }
      screen.append(tabs);
      if (overlay.tab === 'input') inputControls();
      else {
        const graphicsDisabled = overlay.returnTo.kind === 'paused' ||
          (overlay.returnTo.kind === 'onboarding' && overlay.returnTo.origin === 'paused');
        settingsMount = mountViewSettings(screen, context.settings, overlay.tab, onAction, {
          graphicsDisabled,
          seat: view?.seat ?? { vehicleId: context.selectedVehicleId, adjustable: true },
        });
        if (!graphicsDisabled) {
          const benchmarkRoot = screen.querySelector<HTMLElement>('#graphics-benchmark-root');
          const benchmarkToggle = screen.querySelector<HTMLButtonElement>('#graphics-benchmark-toggle');
          if (benchmarkRoot && benchmarkToggle) {
            let loading = false;
            benchmarkToggle.addEventListener('click', () => {
              if (benchmarkRoot.hidden || loading || benchmarkRoot.childElementCount > 0) return;
              loading = true;
              void import('../benchmark/page').then(({ mountBenchmarkPanel }) => {
                if (listeners.signal.aborted) return;
                unmountBenchmark = mountBenchmarkPanel(
                  benchmarkRoot, getSettings,
                  (locked) => settingsMount?.setGraphicsDisabled(locked),
                ).dispose;
              }).catch(() => {
                if (listeners.signal.aborted) return;
                const error = document.createElement('p');
                error.className = 'bm-alert';
                error.setAttribute('role', 'alert');
                error.textContent = 'Không thể tải công cụ đo hiệu năng. Hãy tải lại trang rồi thử lại.';
                benchmarkRoot.replaceChildren(error);
              });
            }, { signal: listeners.signal });
          }
        }
      }
      persistenceNotices();
    }
    button(vi.tutorialBack, () => onAction({ type: 'close-overlay' }));
    screen.addEventListener('keydown', (event) => {
      if (event.code === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        onAction({ type: 'close-overlay' });
      } else if (event.key === 'Tab') {
        const focusable = [...screen.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), summary',
        )];
        const first = focusable[0]; const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault(); last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first?.focus();
        }
      }
    }, { signal: listeners.signal });
  } else if (state.kind === 'loading') {
    text('h1', vi.appTitle);
    const progressState = view?.assetLoadProgress ?? null;
    const status = text('p', progressState
      ? vi[progressState.resource === 'vehicle' ? 'loadingVehicle' : 'loadingEnvironment']
      : vi.loadingAssets);
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const progress = document.createElement('progress');
    progress.setAttribute('aria-label', status.textContent ?? vi.loadingAssets);
    if (progressState?.totalBytes !== null && progressState?.totalBytes !== undefined) {
      progress.max = progressState.totalBytes;
      progress.value = Math.min(progressState.loadedBytes, progressState.totalBytes);
    }
    screen.append(progress);
    button(vi.closePreview, () => onAction({ type: 'menu' })).className = 'primary-action';
  } else if (state.kind === 'briefing') {
    screen.classList.add('briefing');
    const scenario = scenarios[state.stageId];
    text('h1', vi[scenario.titleKey]);
    screen.append(createParkingIllustration(state.stageId));
    text('p', vi[`goal${state.stageId}`]).className = 'lead';
    text('p', context.selectedVehicleId === 'sedan' ? vi.sedan : vi.cuv);
    text('p', vi.briefingNotice).setAttribute('role', 'status');
    text('h2', vi.briefingStep);
    const firstStep = scenario.steps[0];
    if (firstStep) text('p', vi[firstStep.instructionKey]);
    button(vi.startDriving, () => onAction({ type: 'start-driving' })).className = 'primary-action';
    button(vi.closePreview, () => onAction({ type: 'menu' }));
  } else if (state.kind === 'history-loading') {
    text('h1', vi.openHistory);
    const status = text('p', vi.historyLoading);
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    button(vi.closePreview, () => onAction({ type: 'menu' }));
  } else if (state.kind === 'history-list') {
    text('h1', vi.openHistory);
    const status = text('p', historyStatusText(state.status));
    status.setAttribute('role', state.status === 'reset-required' ? 'alert' : 'status');
    const list = document.createElement('ol');
    list.className = 'history-list';
    if (state.records.length === 0) text('p', vi.historyEmpty);
    let visible = 0;
    function appendRecords() {
      if (state.kind !== 'history-list') return;
      for (const record of state.records.slice(visible, visible + 20)) {
        const row = document.createElement('li');
        const item = button('', () => onAction({ type: 'select-attempt', id: record.id }), row);
        item.dataset.attemptId = record.id;
        item.dataset.outcome = record.summary.outcome;
        item.setAttribute('aria-label', recordLabel(record));
        const date = document.createElement('time');
        date.dateTime = record.completedAt;
        date.textContent = new Intl.DateTimeFormat('vi-VN', {
          dateStyle: 'short', timeStyle: 'short',
        }).format(new Date(record.completedAt));
        const lesson = document.createElement('strong');
        lesson.textContent = vi[`stage${record.summary.stageId}`];
        const metadata = document.createElement('span');
        metadata.textContent = `${vi[record.summary.vehicleId]} — ${record.summary.outcome === 'success'
          ? vi.outcomeSuccess : vi.outcomeFail}`;
        item.append(date, lesson, metadata);
        list.append(row);
      }
      visible = Math.min(visible + 20, state.records.length);
    }
    appendRecords();
    screen.append(list);
    const count = text('p', `${vi.historyCount}: ${visible} / ${state.records.length}`);
    count.setAttribute('role', 'status');
    const more = button(vi.showMoreHistory, () => {
      const firstNew = visible;
      appendRecords();
      count.textContent = `${vi.historyCount}: ${visible} / ${state.records.length}`;
      more.hidden = visible >= state.records.length;
      list.children.item(firstNew)?.querySelector('button')?.focus();
    });
    more.hidden = visible >= state.records.length;
    historyResetControls(state.resetRequested);
    button(vi.closePreview, () => onAction({ type: 'menu' }));
  } else if (state.kind === 'history-detail') {
    text('h1', vi.openHistory);
    const status = text('p', historyStatusText(state.status));
    status.setAttribute('role', state.status === 'reset-required' ? 'alert' : 'status');
    text('h2', recordLabel(state.record));
    renderSummary(state.record.summary);
    button(vi.backToHistory, () => onAction({ type: 'back-to-history' }));
    historyResetControls(state.resetRequested);
    button(vi.closePreview, () => onAction({ type: 'menu' }));
  } else if (state.kind === 'success' || state.kind === 'fail') {
    screen.classList.add('recap');
    text('h1', state.kind === 'success' ? vi.successTitle : vi.failTitle);
    text('p', `${vi[`stage${state.summary.stageId}`]} · ${vi[state.summary.vehicleId]}`).className = 'eyebrow';
    if (state.kind === 'success') screen.append(createParkingIllustration(state.summary.stageId));
    const result = text('p', state.historyStatus === 'saving'
      ? vi.historyLoading : historyStatusText(state.historyStatus));
    result.setAttribute('role', 'status');
    renderSummary(state.summary);
    if (state.kind === 'success') {
      button(vi.continue, () => onAction({ type: 'continue' })).className = 'primary-action';
      button(vi.retryLesson, () => onAction({ type: 'retry' }));
    } else button(vi.retryLesson, () => onAction({ type: 'retry' })).className = 'primary-action';
    button(vi.closePreview, () => onAction({ type: 'menu' }));
  } else if (state.kind === 'paused') {
    text('h1', vi.pausedNotice);
    button(vi.resumePreview, () => onAction({ type: 'resume' }));
    button(vi.settingsTitle, () => onAction({ type: 'open-settings', tab: 'view' }));
    button(vi.help, () => onAction({ type: 'open-help' }));
    inputControls();
    text('p', vi.controlsHelp);
    button(vi.retryLesson, () => onAction({ type: 'retry' }));
    button(vi.closePreview, () => onAction({ type: 'menu' }));
  } else if (state.kind === 'playing') {
    const step = scenarios[state.lesson.stageId].steps[state.lesson.stepIndex];
    const instruction = step?.instructionKey;
    if (instruction) {
      const status = text('p', vi[instruction]);
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
    }
    if (step?.required.some((checkpoint) => checkpoint.kind === 'acknowledgement')
      && !state.lesson.acknowledgedStepIds.includes(step.id)) {
      text('p', vi.acknowledgeHint);
    }
  } else if (state.kind === 'error') {
    text('h1', vi.appTitle);
    text('p', vi[state.messageKey]).setAttribute('role', 'alert');
    if (state.retryable) {
      if (state.messageKey === 'webglContextLost') {
        button(vi.reload, () => window.location.reload()).className = 'primary-action';
      } else button(vi.retry, () => onAction({ type: 'retry' })).className = 'primary-action';
    }
    const back = button(vi.closePreview, () => onAction({ type: 'menu' }));
    if (!state.retryable) back.className = 'primary-action';
  } else if (state.kind === 'menu' && preview !== 'closed') {
    const controls = document.createElement('div');
    controls.className = 'preview-controls';
    const badge = text('h1', vi.previewBadge);
    if (preview === 'running') badge.className = 'preview-badge';
    text('p', context.selectedVehicleId === 'sedan' ? vi.sedan : vi.cuv);
    text('p', preview === 'paused' ? vi.pausedNotice : vi.previewNotice);
    if (preview === 'paused') {
      if (view?.pauseReason === 'contact') text('p', vi.contactStop);
      else {
        const resume = button(vi.resumePreview, () => onAction({ type: 'resume' }));
        controls.append(resume);
        resume.disabled = input ? !input.ready : false;
        inputControls();
        text('p', vi.controlsHelp);
      }
    }
    screen.append(controls);
    if (preview === 'paused') {
      button(vi.settingsTitle, () => onAction({ type: 'open-settings', tab: 'view' }));
      button(vi.help, () => onAction({ type: 'open-help' }));
      button(vi.resetPreview, () => onAction({ type: 'reset-preview' }));
      button(vi.closePreview, () => onAction({ type: 'menu' }));
    }
  } else if (state.kind === 'menu') {
    renderMainMenu(screen, context, {
      onAction, input, signal: listeners.signal, button, inputControls, persistenceNotices,
    });
  }
  root.append(screen);
  if (preview !== 'running') {
    const target = context.resetRequested
      ? screen.querySelector<HTMLButtonElement>(`[data-confirm-reset="${context.resetRequested}"]`)
      : screen.querySelector<HTMLButtonElement>(
        `[data-stage-id="${spotlightStage(context)}"]:not(:disabled)`,
      );
    (target ?? screen.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
  }
  return () => {
    unmountBenchmark?.();
    settingsMount?.dispose();
    listeners.abort();
    screen.remove();
  };
}
