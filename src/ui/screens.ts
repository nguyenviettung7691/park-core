import type { AppState, AttemptSummary, FailureReason, InputSource } from '../contracts';
import { vi } from '../messages';
import type {
  PersistenceRecord, ScreenAction, ScreenContext, SettingsSaveV1, ShellView,
} from '../runtime-types';
import { failureText, historyStatusText, summaryRows } from './attempt-summary';
import { scenarios } from '../lessons/scenarios';
import { createParkingIllustration } from './illustrations';
import { renderMainMenu, spotlightStage } from './main-menu';
import { createPopupFrame, trapFocus } from './popup-frame';
import { renderHelpPopup } from './help-popup';
import { renderBriefingPopup, renderErrorPopup, renderLoadingPopup } from './session-prepare';
import { PAUSE_ALERT_ID, PAUSE_TITLE_ID, renderPausePanel, type PauseVariant } from './session-popups';
import { renderControlsFor } from './controls-guide';
import { renderHistoryPopup } from './history-popup';
import { renderSettingsPopup, settingsGraphicsDisabled } from './settings-popup';
import type { MountedViewSettings } from './view-settings';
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
  /** Which controller the gamepad controls guide draws. */
  readonly guideKind?: 'gamepad' | 'wheel';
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
      text('p', vi.deviceHelp, parent).className = 'helper-note';
      select('input-device', vi.device,
        [['', vi.controllerDisconnected], ...input.devices.map((device) =>
          [String(device.index), device.id] as const)], input.index === null ? '' : String(input.index),
        (value) => onAction({
          type: 'select-input', source: 'gamepad', gamepadIndex: value === '' ? null : Number(value),
        }));
      const matchStatus = text('p',
        input.matchedProfileId ? vi.profileMatchSuggested : vi.profileMatchNone, parent);
      matchStatus.className = input.matchedProfileId
        ? 'popup-callout popup-callout--accent' : 'popup-callout popup-callout--info';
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
        choice.setAttribute('aria-label', profile.name);
        choice.setAttribute('aria-describedby', matchStatus.id);
        if (profile.id === input.matchedProfileId) {
          choice.dataset.suggested = 'true';
          const tag = document.createElement('span');
          tag.className = 'profile-tag';
          tag.setAttribute('aria-hidden', 'true');
          tag.textContent = vi.profileSuggestedTag;
          choice.append(tag);
        }
        choice.disabled = input.index === null;
      }
      parent.append(choices);
      const discover = button(vi.discoverDevices, () => onAction({
        type: 'select-input', source: 'gamepad', gamepadIndex: input.index,
      }), parent);
      discover.id = 'discover-devices';
      discover.className = 'quiet-action';
      if (input.savedCalibrationAvailable) {
        text('p', vi.savedCalibrationHelp, parent).className = 'helper-note';
        const verify = button(vi.verifySavedCalibration, () =>
          onAction({ type: 'verify-saved-calibration' }), parent);
        verify.id = 'verify-saved-calibration';
        verify.className = 'quiet-action';
      }
      if (!input.ready) {
        text('p', vi.controllerNeedsSetup, parent).className = 'popup-callout popup-callout--info';
      }
      if (input.lookButtonsMissing) {
        const lookNotice = text('p', vi.lookButtonsNotice, parent);
        lookNotice.id = 'look-buttons-notice';
        lookNotice.className = 'popup-callout popup-callout--warn';
        lookNotice.setAttribute('role', 'status');
      }
      const setup = button(vi.calibrate, () => onAction({ type: 'open-calibration' }), parent);
      setup.id = 'calibrate-device';
      setup.className = 'primary-action';
      setup.disabled = input.index === null;
    }
  }

  function pausePanel(variant: PauseVariant) {
    const contact = variant.kind === 'drive' && variant.contact;
    screen.classList.add('pause-dock');
    screen.setAttribute('role', contact ? 'alertdialog' : 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-labelledby', PAUSE_TITLE_ID);
    if (contact) screen.setAttribute('aria-describedby', PAUSE_ALERT_ID);
    renderPausePanel(screen, variant, {
      onAction,
      signal: listeners.signal,
      settings: getSettings(),
      inputControls,
      controlsHelp: (parent) => parent.append(
        renderControlsFor(input?.source ?? context.settings.inputSource, input?.guideKind),
      ),
      resumeDisabled: input ? !input.ready : false,
    });
    // Escape cannot re-acquire pointer lock, so it does nothing while paused.
    trapFocus(screen, () => {}, listeners.signal);
  }

  if (view?.overlay) {
    const overlay = view.overlay;
    screen.dataset.screen = overlay.kind;
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-label', overlay.kind === 'help' ? vi.help : vi.settingsTitle);
    if (overlay.kind === 'help') {
      const { body } = createPopupFrame(screen, {
        context: vi.help, onClose: () => onAction({ type: 'close-overlay' }), signal: listeners.signal,
      });
      renderHelpPopup(body, context, { onAction, signal: listeners.signal, input });
    } else if (overlay.kind === 'settings') {
      settingsMount = renderSettingsPopup(screen, overlay, context, {
        onAction,
        signal: listeners.signal,
        seat: view?.seat ?? { vehicleId: context.selectedVehicleId, adjustable: true },
        inputControls,
        persistenceNotices,
        input,
      });
      if (overlay.tab !== 'input' && !settingsGraphicsDisabled(overlay.returnTo)) {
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
    // A pending reset card is cancelled by Escape; otherwise Escape closes the popup.
    trapFocus(screen, () => onAction(
      overlay.kind === 'settings' && context.resetRequested ? { type: 'cancel-reset' }
        : overlay.kind === 'help' && context.onboardingResetRequested
          ? { type: 'cancel-onboarding-reset' } : { type: 'close-overlay' },
    ), listeners.signal);
  } else if (state.kind === 'loading') {
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-label', vi.appTitle);
    renderLoadingPopup(screen, state.mode, view?.assetLoadProgress ?? null,
      { onAction, signal: listeners.signal });
  } else if (state.kind === 'briefing') {
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-label', vi[scenarios[state.stageId].titleKey]);
    renderBriefingPopup(screen, state.stageId, context, { onAction, signal: listeners.signal });
  } else if (state.kind === 'history-loading' || state.kind === 'history-list'
    || state.kind === 'history-detail') {
    renderHistoryPopup(screen, state, { onAction, signal: listeners.signal });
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
    pausePanel({ kind: 'lesson', stageId: state.lesson.stageId });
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
    screen.setAttribute('role', 'dialog');
    screen.setAttribute('aria-modal', 'true');
    screen.setAttribute('aria-label', vi.appTitle);
    renderErrorPopup(screen, state.messageKey, state.retryable, { onAction, signal: listeners.signal });
  } else if (state.kind === 'menu' && preview === 'paused') {
    pausePanel({
      kind: 'drive', vehicleId: context.selectedVehicleId, contact: view?.pauseReason === 'contact',
    });
  } else if (state.kind === 'menu' && preview !== 'closed') {
    const controls = document.createElement('div');
    controls.className = 'preview-controls';
    const badge = text('h1', vi.previewBadge);
    if (preview === 'running') badge.className = 'preview-badge';
    text('p', context.selectedVehicleId === 'sedan' ? vi.sedan : vi.cuv);
    text('p', vi.previewNotice);
    screen.append(controls);
  } else if (state.kind === 'menu') {
    renderMainMenu(screen, context, {
      onAction, input, signal: listeners.signal, button, inputControls, persistenceNotices,
    });
  }
  root.append(screen);
  if (preview !== 'running') {
    // Pending reset confirm, else the active settings tab, else the menu spotlight, else the
    // pause panel's primary action, else the first enabled, visible button (never the popup's
    // header close).
    const target = (context.resetRequested
      ? screen.querySelector<HTMLButtonElement>(`[data-confirm-reset="${context.resetRequested}"]`)
      : null)
      ?? screen.querySelector<HTMLButtonElement>('[data-confirm-onboarding-reset]')
      ?? screen.querySelector<HTMLButtonElement>('[data-confirm-history-reset]')
      ?? screen.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
      ?? (context.resetRequested ? null : screen.querySelector<HTMLButtonElement>(
        `[data-stage-id="${spotlightStage(context)}"]:not(:disabled)`,
      ))
      ?? screen.querySelector<HTMLButtonElement>('.pause-dock__actions .primary-action:not(:disabled)');
    (target ?? screen.querySelector<HTMLButtonElement>(
      'button:not(:disabled):not([hidden]):not(.popup-close)'))?.focus();
  }
  return () => {
    unmountBenchmark?.();
    settingsMount?.dispose();
    listeners.abort();
    screen.remove();
  };
}
