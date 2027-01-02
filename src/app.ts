import { vi } from './messages';
import { NO_BAY_PRACTICE } from './bay-practice';
import { CONTACT_STOP_KEYS, contactStopKey } from './contact-stop';
import type {
  AttemptSummary, ControllerCalibration, EnvironmentId, LessonRuntime, MessageKey, StageId,
  VehicleId,
} from './contracts';
import type {
  LeaveAction, OnboardingStore, ScreenAction, ScreenContext, ShellOrigin, ShellView,
} from './runtime-types';
import type {
  AttemptHistorySnapshot, AttemptHistoryStatus, AttemptHistoryStore, PersistenceRecord,
  PersistenceResult,
} from './runtime-types';
import {
  createPreview, PreviewStartError, type Preview, type PreviewSessionMode,
} from './render/preview';
import { createCarPreview, type CarPreview } from './render/car-preview';
import { AssetLoadError, loadSceneAssets, type AssetFailureCategory } from './world/assets';
import { npcCarModels, scheduleForMode } from './world/actor-schedules';
import type { AssetLoadProgress, SceneAssets } from './runtime-types';
import { mountHud } from './ui/hud';
import { lessonRowPlace, placeLessonRow } from './ui/lesson-path';

import { bindQuickSettingKeys, toggleQuickSetting } from './ui/quick-settings';
import { toggleFullscreen } from './ui/fullscreen';
import { formatControls, setDeviceContext } from './ui/control-text';
import { guideKindFor } from './ui/gamepad-guide';
import { mountCalibration, mountScreen, type InputSetup } from './ui/screens';
import { mountOnboarding } from './ui/onboarding';
import { refreshOfflineStatus } from './ui/offline-status';
import type { OfflineController } from './pwa/offline';
import { refreshInstallButton } from './ui/install-button';
import type { InstallController } from './pwa/install';
import { createGraphicsOffer, type GraphicsOffer } from './graphics-offer';
import { refreshGraphicsOffer } from './ui/graphics-offer';
import { createGraphicsOfferRecord } from './storage/graphics-offer';
import { createOnboarding } from './storage/onboarding';
import { createPersistence, unlockedStages, type PersistenceStore } from './storage/persistence';
import { createAttemptHistoryStore } from './storage/attempt-history';
import { scenarios } from './lessons/scenarios';
import { LAST_STAGE_ID } from './lessons/stage-ids';
import type { AppObservation, AppObservationPayload } from './app-observation';
import { claimedButtons, lampBinding } from './input/lamp-buttons';
import { switchBinding } from './input/switch-buttons';
import { controllerProfiles, findControllerProfile } from './input/profiles';
import {
  applyGraphicsPreset,
  DEFAULT_GRAPHICS_CAPABILITIES,
  parseGraphicsSettings,
  type GraphicsSettings,
} from './views/graphics-settings';
import { createPauseButtonWatch } from './input/pause-button';
import { MOVING_SPEED_MPS } from './lessons/observation';
import { LEAVE_LABELS } from './ui/confirm-dialog';
import { offsetsFromSaved, savedFromOffsets, ZERO_MIRROR_OFFSETS } from './views/mirror-adjust';
import { seatFromSaved, savedFromSeat } from './views/seat-position';
import { ZERO_SEAT } from './views/head-pose';
import { deriveVehicleAssetContract } from './vehicle/asset-contract';
import { profiles as vehicleProfiles } from './vehicle/profiles';


export interface AppDeps {
  createOnboarding: () => OnboardingStore;
  createGraphicsOffer: () => GraphicsOffer;
  createPreview: typeof createPreview;
  loadSceneAssets: typeof loadSceneAssets;
  /** The menu's turning car (#133). It outlives the menu, which is built anew after every choice. */
  carPreview: CarPreview;
  createPersistence: () => PersistenceStore;
  createAttemptHistoryStore: () => AttemptHistoryStore;
  getGamepads: () => readonly (Gamepad | null)[];
  onObservation?: (event: AppObservation) => void;
  /** Offline use and updates (#4); production only. */
  offline?: OfflineController;
  /** Installation (#4); production only. */
  install?: InstallController;
}

export interface AppHandle {
  dispose(): void;
  recordConfirmedStageSuccess(stageId: StageId): PersistenceResult;
}

function graphicsSettingsEqual(
  left: ScreenContext['settings'],
  right: ScreenContext['settings'],
): boolean {
  return left.preset === right.preset &&
    left.resolutionScale === right.resolutionScale &&
    left.frameRateCap === right.frameRateCap &&
    left.antialias === right.antialias &&
    left.mirrorQuality === right.mirrorQuality &&
    left.overheadQuality === right.overheadQuality;
}

export function createApp(root: HTMLElement, overrides: Partial<AppDeps> = {}): AppHandle {
  const deps: AppDeps = {
    createOnboarding: () => createOnboarding(() =>
      typeof localStorage === 'undefined' ? null : localStorage),
    createGraphicsOffer: () => createGraphicsOffer(createGraphicsOfferRecord(() =>
      typeof localStorage === 'undefined' ? null : localStorage)),
    createPreview,
    loadSceneAssets,
    carPreview: createCarPreview(),
    createPersistence: () => createPersistence(() =>
      typeof localStorage === 'undefined' ? null : localStorage),
    createAttemptHistoryStore: () => createAttemptHistoryStore(
      typeof indexedDB === 'undefined' ? null : indexedDB,
    ),
    getGamepads: () => typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [],
    ...overrides,
  };
  const persistence = deps.createPersistence();
  const onboarding = deps.createOnboarding();
  const graphicsOffer = deps.createGraphicsOffer();
  const attemptHistory = deps.createAttemptHistoryStore();
  const initial = persistence.snapshot();
  let context: ScreenContext = {
    onboarding: onboarding.snapshot(),
    onboardingResetRequested: false,
    progress: initial.progress,
    settings: initial.settings,
    selectedStageId: unlockedStages(initial.progress)
      .find((stage) => !initial.progress.completedStages.includes(stage)) ?? LAST_STAGE_ID,
    selectedVehicleId: initial.progress.lastVehicle,
    selectedFreeDriveMap: initial.progress.lastFreeDriveMap,
    selectedConditions: {
      timeOfDay: initial.progress.lastTimeOfDay, weather: initial.progress.lastWeather,
    },
    selectedWorldElements: initial.progress.lastWorldElements,
    previewStageId: null,
    unlockedStageIds: unlockedStages(initial.progress),
    recordStatus: initial.recordStatus,
    resetRequested: null,
  };
  let view: ShellView = { state: { kind: 'menu' }, preview: 'closed' };
  if (!context.onboarding.dismissed) {
    view = { ...view, overlay: { kind: 'onboarding', step: 0, origin: 'menu' } };
  }
  let preview: Preview | null = null;
  let retainedAssets: SceneAssets | null = null;
  let currentLesson: LessonRuntime | null = null;
  let activeLessonStageId: StageId | null = null;
  let activeLessonVehicleId: VehicleId | null = null;
  /** Vehicle of the open preview; its seat is the one the settings panel adjusts. */
  let previewVehicleId: VehicleId | null = null;
  /** The graphics the open preview was built with: a lower level chosen in its pause panel waits for the next one. */
  let previewGraphics: GraphicsSettings | null = null;
  /** Lamp switches of the open session, for the pause panel; toggles queued while paused show here. */
  let historySnapshot: AttemptHistorySnapshot | null = null;
  let historyRequest = 0;
  let canvas: HTMLCanvasElement | null = null;
  let canvasKeys: AbortController | null = null;
  let gamepadIndex: number | null = null;
  let devices: readonly Gamepad[] = [];
  const calibrations = new Map<string, ControllerCalibration>(
    initial.calibrations.map((value) => [value.deviceId, value]),
  );
  const verified = new Map<number, string>();
  const listeners = new AbortController();
  let generation = 0;
  let resumeAttempt = 0;
  let resumePending = false;
  let assetLoadController: AbortController | null = null;
  let disposed = false;
  let observedGeneration: number | null = null;
  let observationSequence = 0;
  let unmountScreen: (() => void) | undefined;
  const hud = mountHud(root, onAction);
  hud.updateSettings(context.settings);
  const layer = document.createElement('div');
  layer.id = 'screen-layer';
  root.append(layer);
  const status = root.querySelector<HTMLElement>('#status-message')!;
  let audioUnavailable = false;
  let persistenceNotice = '';
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  let overlayFocusLabel: string | null = null;
  let settingsFocusLabel: string | null = null;

  function notice(key: MessageKey) {
    if (key === 'gearRejected' && (audioUnavailable || persistenceNotice)) return;
    // Never claim a mirror save over a persistence warning; show that warning instead of
    // leaving the (untimed) mirror selection prompt on screen.
    if (key === 'mirrorAdjustDone' && persistenceNotice) {
      clearStatus();
      return;
    }
    clearTimeout(noticeTimer);
    if (key === 'audioUnavailable') audioUnavailable = true;
    status.setAttribute('aria-live', key === 'gearRejected' ? 'off' : 'polite');
    const shown = formatControls(vi[key]);
    if (status.textContent !== shown) status.textContent = shown;
    // The paused status pill turns rose for the contact stop.
    if (CONTACT_STOP_KEYS.has(key)) status.dataset.tone = 'danger';
    else delete status.dataset.tone;
    if (key === 'gearRejected' || key === 'mirrorAdjustBlocked' || key === 'mirrorAdjustDone') {
      noticeTimer = setTimeout(clearStatus, 5000);
    }
  }
  function setStatus(text: string) {
    delete status.dataset.tone;
    status.textContent = text;
  }
  function clearStatus() {
    clearTimeout(noticeTimer);
    setStatus(persistenceNotice || (audioUnavailable ? vi.audioUnavailable : ''));
  }
  function recordLabel(record: PersistenceRecord) {
    return record === 'progress' ? vi.progressRecord
      : record === 'settings' ? vi.settingsRecord : vi.calibrationRecord;
  }
  function reportPersistence(result: PersistenceResult) {
    if (result.status === 'persistent') {
      if (persistenceNotice.startsWith(`${recordLabel(result.record)}:`)) {
        persistenceNotice = '';
        clearStatus();
      }
      return;
    }
    clearTimeout(noticeTimer);
    persistenceNotice = `${recordLabel(result.record)}: ${
      result.status === 'session-only' ? vi.sessionOnlyNotice : vi.resetRequiredNotice
    }`;
    status.setAttribute('aria-live', 'polite');
    setStatus(persistenceNotice);
  }
  function refreshPersistence() {
    const saved = persistence.snapshot();
    const unlockedStageIds = unlockedStages(saved.progress);
    const selectedStageId = unlockedStageIds.includes(context.selectedStageId) ? context.selectedStageId : 1;
    context = {
      ...context,
      progress: saved.progress,
      settings: saved.settings,
      selectedStageId,
      selectedVehicleId: saved.progress.lastVehicle,
      selectedFreeDriveMap: saved.progress.lastFreeDriveMap,
      selectedConditions: {
        timeOfDay: saved.progress.lastTimeOfDay, weather: saved.progress.lastWeather,
      },
      selectedWorldElements: saved.progress.lastWorldElements,
      unlockedStageIds,
      recordStatus: saved.recordStatus,
    };
    calibrations.clear();
    for (const calibration of saved.calibrations) {
      calibrations.set(calibration.deviceId, calibration);
    }
  }
  function readDevices() {
    try {
      devices = deps.getGamepads().filter((pad): pad is Gamepad => pad !== null && pad.connected);
      for (const [index, id] of verified) {
        if (!devices.some((pad) => pad.index === index && pad.id === id)) verified.delete(index);
      }
      return true;
    } catch {
      devices = [];
      verified.clear();
      notice('controllerUnavailable');
      return false;
    }
  }
  function inputSetup(): InputSetup {
    const pad = devices.find((candidate) => candidate.index === gamepadIndex);
    const calibration = pad ? calibrations.get(pad.id) : undefined;
    const matchedProfile = pad ? findControllerProfile(pad) ?? undefined : undefined;
    const verifiedCalibration = pad !== undefined && verified.get(pad.index) === pad.id;
    return {
      source: context.settings.inputSource, index: gamepadIndex, devices,
      ready: context.settings.inputSource === 'keyboard' ||
        (pad !== undefined && verifiedCalibration && calibration !== undefined),
      savedCalibrationAvailable: calibration !== undefined && !verifiedCalibration,
      lookButtonsMissing: calibration !== undefined && calibration.lookLeftButton === undefined &&
        calibration.lookRightButton === undefined && calibration.lookBackButton === undefined &&
        calibration.recenterButton === undefined,
      profiles: controllerProfiles,
      matchedProfileId: matchedProfile?.id ?? null,
      guideKind: guideKindFor(matchedProfile?.kind, calibration),
    };
  }
  /** Tells every renderer which device the control text should name (#102). */
  function refreshDeviceContext() {
    const pad = devices.find((candidate) => candidate.index === gamepadIndex);
    const calibration = pad ? calibrations.get(pad.id) ?? null : null;
    const matchedProfile = pad ? findControllerProfile(pad) ?? undefined : undefined;
    const standard = pad?.mapping === 'standard';
    const claimed = calibration ? claimedButtons(calibration) : null;
    setDeviceContext({
      source: context.settings.inputSource,
      kind: guideKindFor(matchedProfile?.kind, calibration ?? undefined),
      calibration,
      lamps: calibration && claimed ? lampBinding(calibration, standard, claimed) : null,
      switches: calibration && claimed ? switchBinding(calibration, standard, claimed) : null,
    });
  }
  const pauseButton = createPauseButtonWatch(() => {
    // A pad press meant for another window must not start the drive.
    if (gamepadIndex === null || !document.hasFocus()) return null;
    try {
      const pad = deps.getGamepads()[gamepadIndex];
      const calibration = pad ? calibrations.get(pad.id) : undefined;
      if (!pad?.connected || verified.get(gamepadIndex) !== pad.id
        || calibration?.pauseButton === undefined) return null;
      return pad.buttons[calibration.pauseButton]?.pressed ?? null;
    } catch {
      return null;
    }
  }, () => onAction({
    type: view.leaving ? 'cancel-leave' : view.pauseReason === 'contact' ? 'put-back' : 'resume',
  }));
  /** The pause menu itself, or the collision stop, is showing: no popup, calibration or result over it. */
  function atPauseMenu() {
    return view.preview === 'paused' && (view.state.kind === 'menu' || view.state.kind === 'paused')
      && !view.overlay && !view.calibrating;
  }
  /** The screen with device controls that is drawn now, if any: the menu, the pause menu or a settings tab. */
  function controlsPlace() {
    const screen = layer.querySelector<HTMLElement>('[data-screen]');
    if (screen?.classList.contains('pause-dock')) return 'pause';
    if (screen?.dataset.screen === 'settings') return screen.querySelector('[role="tab"][aria-selected="true"]')!.id;
    return screen?.dataset.screen === 'menu' ? 'menu' : null;
  }
  function drawScreen() {
    pauseButton.setActive(!disposed && context.settings.inputSource === 'gamepad' && atPauseMenu());
    refreshDeviceContext();
    guardPage();
    hud.setSession(view.calibrating ? 'closed' : view.preview);
    hud.updateLesson(currentLesson);
    const covered = Boolean(view.overlay || view.calibrating || view.leaving);
    root.querySelector<HTMLElement>('#hud')!.inert = covered;
    root.querySelector<HTMLElement>('#session-controls')!.inert = covered;
    if (canvas) canvas.inert = view.preview !== 'running' || covered;
    // Keep focus on the control that caused this redraw (vehicle, input source, device).
    const focused = document.activeElement;
    const place = controlsPlace();
    const refocusId = place && focused instanceof HTMLElement &&
      layer.contains(focused) && focused.id && !focused.dataset.stageId ? focused.id : '';
    const menuScroll = layer.querySelector('[data-screen="menu"]') ? layer.scrollTop : 0;
    const lessonRow = lessonRowPlace(layer);
    unmountScreen?.();
    if (view.calibrating && gamepadIndex !== null) {
      const index = gamepadIndex;
      const profile = controllerProfiles.find((candidate) =>
        candidate.id === view.calibrationProfileId);
      const profileId = view.calibrationProfileId ?? null;
      unmountScreen = mountCalibration(layer, index, deps.getGamepads, (value) => {
        calibrations.set(value.deviceId, value);
        verified.set(index, value.deviceId);
        const result = persistence.saveCalibrations([...calibrations.values()]);
        refreshPersistence();
        reportPersistence(result);
        readDevices();
        preview?.setCalibration(value);
        preview?.selectSource('gamepad', index);
        view = { ...view, calibrating: false, calibrationProfileId: null };
        drawScreen();
      }, () => {
        view = { ...view, calibrating: false, calibrationProfileId: null };
        drawScreen();
        const trigger = profileId
          ? layer.querySelector<HTMLButtonElement>(
            `[data-controller-profile="${profileId}"]`,
          )
          : layer.querySelector<HTMLButtonElement>('#calibrate-device');
        trigger?.focus();
      }, profile, { paused: view.preview === 'paused' });
    } else if (view.overlay?.kind === 'onboarding') {
      unmountScreen = mountOnboarding(layer, view.overlay, context, inputSetup(), onAction);
    } else if (view.preview === 'running') {
      unmountScreen = undefined;
    } else {
      unmountScreen = mountScreen(
        layer, view.state, context, onAction,
        { ...view, seat: seatView(), viewCentred: preview?.viewCentred(), offline: deps.offline?.status(),
          installAvailable: deps.install?.available(), graphicsOffer: graphicsOffer.view() }, inputSetup(),
        () => context.settings,
      );
    }
    if (menuScroll > 0 && atMenu()) layer.scrollTop = menuScroll;
    placeLessonRow(layer, lessonRow);
    showCar();
    if (refocusId && place === controlsPlace()) {
      // A control that disappeared (e.g. verify saved calibration) hands focus to the next device control
      // instead of jumping back to the lesson cards. The pause menu goes on to its main button.
      const target = [`[id="${refocusId}"]`,
        ...(place === 'pause' ? [] : ['#calibrate-device', '#input-device', '#input-source input:checked'])]
        .map((selector) => layer.querySelector(selector))
        .find((node): node is HTMLElement => node instanceof HTMLElement &&
          !(node instanceof HTMLButtonElement && node.disabled));
      target?.focus();
    }
    followOfflineStatus();
  }
  function showCar() {
    const host = layer.querySelector<HTMLElement>('[data-car-preview]');
    if (host && atMenu() && !outdated()) deps.carPreview.show(host, context.selectedVehicleId);
    else deps.carPreview.hide();
  }
  /** The plain main menu: no session, popup or calibration. Only here may the page reload (#4). */
  function atMenu() {
    return view.state.kind === 'menu' && view.preview === 'closed' && !view.overlay && !view.calibrating;
  }
  /** The car of the open drive has moved: from then on there is something to lose. */
  let carMoved = false;
  /** A drive that has neither ended nor reached its goal, and whose car has moved (#234). */
  function driveAtStake() {
    return carMoved && preview !== null && view.pauseReason !== 'contact' && !view.parkedFacts
      && view.state.kind !== 'success' && view.state.kind !== 'fail';
  }
  /** True: the pause menu asks first, and the answer decides. */
  function asksFirst(action: LeaveAction): boolean {
    if (!driveAtStake()) return false;
    view = { ...view, leaving: action };
    drawScreen();
    return true;
  }
  function beforeUnload(event: BeforeUnloadEvent) { event.preventDefault(); }
  /** Closing or reloading the page would throw the drive away too: then the browser asks, in its own words. */
  function guardPage() {
    if (driveAtStake()) window.addEventListener('beforeunload', beforeUnload);
    else window.removeEventListener('beforeunload', beforeUnload);
  }
  let wasAtMenu = false;
  function followOfflineStatus() {
    const offline = deps.offline;
    if (!offline) return;
    const here = atMenu();
    const arrived = here && !wasAtMenu;
    wasAtMenu = here;
    if (here && offline.status().outdated) offline.reload();
    else if (arrived) offline.checkForUpdate();
  }
  /** A newer release took over this tab: it may not load models from that release (#4). */
  function outdated() {
    return deps.offline?.status().outdated === true;
  }
  function seatView() {
    return {
      vehicleId: preview && previewVehicleId ? previewVehicleId : context.selectedVehicleId,
      adjustable: preview?.seatAdjustAllowed() ?? true,
    };
  }
  function seatRange(vehicleId: VehicleId) {
    return deriveVehicleAssetContract(vehicleProfiles[vehicleId]).seatRangeM;
  }
  function restoreOverlayFocus(label: string | null) {
    if (!label) return;
    [...layer.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      .find((button) => button.textContent === label)?.focus();
  }
  function buildObservation(token: number, payload: AppObservationPayload): AppObservation {
    return structuredClone({
      generation: token,
      sequence: observationSequence++,
      capturedAtMs: performance.now(),
      ...payload,
    } as AppObservation);
  }
  function observe(token: number, payload: AppObservationPayload) {
    if (!deps.onObservation || disposed || observedGeneration !== token) return;
    const event = buildObservation(token, payload);
    try {
      deps.onObservation(event);
    } catch {
      if (token === generation) showError('runtimeError', false);
    }
  }
  const showGraphicsOffer = () => refreshGraphicsOffer(layer, graphicsOffer.view(), onAction);
  function updatePreviewSettings() {
    preview?.updateSettings({ ...context.settings, ...previewGraphics });
  }
  function closePreview() {
    clearTimeout(noticeTimer);
    graphicsOffer.endDrive();
    const closing = observedGeneration;
    const closedEvent = deps.onObservation && closing !== null
      ? buildObservation(closing, { kind: 'closed' }) : null;
    observedGeneration = null;
    resumeAttempt++;
    resumePending = false;
    generation++;
    historyRequest++;
    const loading = assetLoadController;
    assetLoadController = null;
    loading?.abort();
    const current = preview;
    preview = null;
    previewVehicleId = null;
    previewGraphics = null;
    carMoved = false;
    guardPage();
    current?.dispose();
    retainedAssets?.dispose();
    retainedAssets = null;
    currentLesson = null;
    canvasKeys?.abort();
    canvasKeys = null;
    canvas?.remove();
    canvas = null;
    hud.update(null, context.settings.inputSource);
    hud.updateSensors(null);
    hud.updateObservation(null, 'full');
    hud.updateParkingHints([]);
    hud.updateBayPractice(NO_BAY_PRACTICE);
    hud.updateSteeringCue(null);
    hud.updateWeatherHint(null);
    audioUnavailable = false;
    if (closedEvent) deps.onObservation!(closedEvent);
  }
  function showError(messageKey: MessageKey, retryable: boolean) {
    closePreview();
    view = { state: { kind: 'error', messageKey, retryable }, preview: 'closed' };
    clearTimeout(noticeTimer);
    setStatus('');
    drawScreen();
  }
  function ready() {
    if (context.settings.inputSource === 'gamepad' && !readDevices()) {
      drawScreen();
      return false;
    }
    if (inputSetup().ready) return true;
    notice('controllerNeedsSetup');
    drawScreen();
    return false;
  }
  function resumePreview() {
    // The recap of a parked bay is shown once: whatever keeps the drive from going on, the pause panel is next.
    if (view.parkedFacts) view = { ...view, parkedFacts: null };
    const current = preview;
    const token = generation;
    if (!current || resumePending || !ready() || view.pauseReason === 'contact') return;
    if (canvas) { canvas.inert = false; canvas.focus(); }
    current.unlockAudio();
    resumePending = true;
    const attempt = ++resumeAttempt;
    void current.requestPointerLock().then((locked) => {
      if (disposed || token !== generation || attempt !== resumeAttempt || current !== preview) return;
      resumePending = false;
      if (!locked) {
        view = { ...view, preview: 'paused' };
        drawScreen();
        notice('pointerLockDenied');
        return;
      }
      if (!current.resume()) {
        view = { ...view, preview: 'paused' };
        drawScreen();
        return;
      }
      view = {
        ...view,
        state: view.state.kind === 'paused' && currentLesson
          ? { kind: 'playing', lesson: currentLesson }
          : view.state,
        preview: 'running',
        pauseReason: null,
      };
      graphicsOffer.resumed();
      clearStatus();
      observe(token, { kind: 'resumed' });
      drawScreen();
    });
  }
  /** After a contact in free drive: the same drive goes on from a safe place nearby (#203). */
  function putBack() {
    if (!preview || view.pauseReason !== 'contact' || view.overlay || view.calibrating) return;
    // False only when the drive has failed; the error is on the screen then.
    if (!preview.putBack()) return;
    view = { ...view, pauseReason: null, contactWith: null };
    resumePreview();
  }
  function startPreview(
    assets: SceneAssets, token: number, environmentId: EnvironmentId, vehicleId: VehicleId,
    mode: PreviewSessionMode,
  ) {
    if (disposed || token !== generation) {
      assets.dispose();
      return;
    }
    canvas = document.createElement('canvas');
    canvas.id = 'simulation';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', mode.kind === 'lesson' ? vi[mode.scenario.titleKey] : vi.previewBadge);
    root.prepend(canvas);
    canvasKeys = new AbortController();
    bindQuickSettingKeys(
      canvas, (setting) => onAction({ type: 'quick-setting', setting }), canvasKeys.signal,
      () => { void toggleFullscreen(document); },
    );
    currentLesson = mode.kind === 'lesson' ? {
      stageId: mode.scenario.stageId,
      stepIndex: 0,
      stepDwellS: 0,
      parkingDwellS: 0,
      acknowledgedStepIds: [],
    } : null;
    let attemptRecorded = false;
    previewGraphics = parseGraphicsSettings(context.settings, DEFAULT_GRAPHICS_CAPABILITIES);
    graphicsOffer.startDrive(previewGraphics);
    view = {
      state: currentLesson
        ? { kind: 'paused', lesson: currentLesson, reason: 'focus' }
        : { kind: 'menu' },
      preview: 'paused',
      pauseReason: null,
    };
    audioUnavailable = false;
    setStatus('');
    drawScreen();
    observedGeneration = token;
    observationSequence = 0;
    observe(token, {
      kind: 'session',
      stageId: mode.kind === 'lesson' ? mode.scenario.stageId : null,
      vehicleId,
    });
    if (currentLesson) observe(token, { kind: 'lesson', lesson: currentLesson });
    const pad = devices.find((candidate) => candidate.index === gamepadIndex);
    try {
      const opened = deps.createPreview(canvas, root, {
        onLoop: graphicsOffer.loop,
        onPaused(reason, contactWith) {
          if (disposed || token !== generation) return;
          resumeAttempt++;
          resumePending = false;
          if (currentLesson && mode.kind === 'lesson') {
            view = {
              ...view,
              state: {
                kind: 'paused',
                lesson: currentLesson,
                reason: reason === 'contact' ? 'user' : reason,
              },
              preview: 'paused',
              pauseReason: reason,
              contactWith: contactWith ?? null,
            };
          } else {
            view = {
              ...view, preview: 'paused', pauseReason: reason, contactWith: contactWith ?? null,
            };
          }
          hud.update(null, context.settings.inputSource);
          observe(token, { kind: 'paused', reason });
          notice(reason === 'contact' ? contactStopKey(contactWith) : 'pausedNotice');
          drawScreen();
          // The alert after a contact stop is about the contact alone.
          if (reason !== 'contact') graphicsOffer.stopped(showGraphicsOffer);
        },
        onFault(kind) {
          if (disposed || token !== generation) return;
          showError(kind === 'context-lost' ? 'webglContextLost' : 'runtimeError', true);
        },
        onTelemetry(value) {
          if (!disposed && token === generation && view.preview === 'running') {
            if (!carMoved && value.totalSpeedMps > MOVING_SPEED_MPS) {
              carMoved = true;
              guardPage();
            }
            hud.update(value, context.settings.inputSource);
            observe(token, { kind: 'telemetry', telemetry: value });
          }
        },
        onWeatherHint(key) {
          if (disposed || token !== generation) return;
          hud.updateWeatherHint(key);
        },
        onViewSwitch(view) {
          if (disposed || token !== generation) return;
          onAction({ type: 'quick-setting', setting: view });
        },
        onSensors(value) {
          if (!disposed && token === generation) hud.updateSensors(value);
        },
        onLessonUpdate(runtime) {
          if (disposed || token !== generation || mode.kind !== 'lesson') return;
          currentLesson = runtime;
          view = { ...view, state: { kind: 'playing', lesson: runtime } };
          observe(token, { kind: 'lesson', lesson: runtime });
          hud.updateLesson(runtime);
        },
        onObservationPrompt(prompt) {
          if (disposed || token !== generation || mode.kind !== 'lesson') return;
          hud.updateObservation(prompt, mode.scenario.guidance);
        },
        onParkingHints(hints) {
          if (disposed || token !== generation || mode.kind !== 'lesson') return;
          hud.updateParkingHints(hints);
        },
        onBayPractice(practice) {
          if (disposed || token !== generation) return;
          hud.updateBayPractice(practice);
        },
        onBayParked(facts) {
          if (disposed || token !== generation) return;
          resumeAttempt++;
          resumePending = false;
          view = { ...view, preview: 'paused', pauseReason: null, parkedFacts: facts };
          hud.update(null, context.settings.inputSource);
          observe(token, { kind: 'bay-parked', facts });
          clearStatus();
          drawScreen();
          graphicsOffer.stopped(showGraphicsOffer);
        },
        onSteeringCue(cue) {
          if (disposed || token !== generation || mode.kind !== 'lesson') return;
          hud.updateSteeringCue(cue);
        },
        onActors(active) {
          if (disposed || token !== generation) return;
          observe(token, { kind: 'actors', active });
        },
        onAttemptOutcome(summary) {
          if (disposed || token !== generation || mode.kind !== 'lesson' || attemptRecorded) return;
          attemptRecorded = true;
          observe(token, { kind: 'outcome', summary });
          if (token !== generation) return;
          if (summary.outcome === 'success') {
            reportPersistence(persistence.recordConfirmedStageSuccess(summary.stageId));
            refreshPersistence();
            view = {
              ...view,
              state: { kind: 'success', summary, historyStatus: 'saving' },
              preview: 'paused',
            };
          } else {
            view = {
              ...view,
              state: { kind: 'fail', summary, historyStatus: 'saving' },
              preview: 'paused',
            };
          }
          drawScreen();
          graphicsOffer.stopped(showGraphicsOffer);
          void attemptHistory.append(summary).then(({ status }) => {
            if (disposed || token !== generation) return;
            if (view.state.kind !== 'success' && view.state.kind !== 'fail') return;
            view = { ...view, state: { ...view.state, historyStatus: status } };
            drawScreen();
          }, () => {
            if (disposed || token !== generation) return;
            showError('runtimeError', false);
          });
        },
        onNotice(key) {
          if (disposed || token !== generation) return;
          if (key === 'controllerDisconnected' || key === 'controllerReplaced') {
            if (gamepadIndex !== null) verified.delete(gamepadIndex);
            if (view.preview !== 'running') drawScreen();
          }
          notice(key);
        },
        onMirrorOffsets(savedVehicleId, offsets) {
          if (disposed || token !== generation) return;
          context = { ...context, settings: { ...context.settings, mirrorAdjustments: {
            ...context.settings.mirrorAdjustments, [savedVehicleId]: savedFromOffsets(offsets),
          } } };
          reportPersistence(persistence.saveSettings(context.settings));
          refreshPersistence();
        },
      }, {
        environmentId, vehicleId,
        sceneAssets: assets, source: context.settings.inputSource,
        gamepadIndex, calibration: pad ? calibrations.get(pad.id) ?? null : null,
        getGamepads: deps.getGamepads, settings: context.settings,
        // Lessons carry their own time and weather; free drive uses the saved choice.
        conditions: mode.kind === 'lesson' ? mode.scenario.conditions : context.selectedConditions,
        worldElements: context.selectedWorldElements,
      }, undefined, mode);
      if (disposed || token !== generation) opened.dispose();
      else {
        opened.setMirrorOffsets(offsetsFromSaved(context.settings.mirrorAdjustments?.[vehicleId]));
        opened.setSeatOffset(seatFromSaved(context.settings.seatPositions?.[vehicleId], seatRange(vehicleId)));
        preview = opened;
        previewVehicleId = vehicleId;
        void resumePreview();
      }
    } catch (error) {
      assets.dispose();
      if (disposed || token !== generation) return;
      const reason = error instanceof PreviewStartError ? error.reason : 'renderer-failed';
      showError(reason === 'webgl-unsupported' ? 'webglUnsupported' :
        reason === 'simulation-failed' ? 'physicsStartFailed' : 'rendererFailed',
      reason !== 'webgl-unsupported');
    }
  }
  /** An NPC car model failing never blames the learner's chosen car. */
  const ASSET_FAILURE_KEY: Readonly<Record<AssetFailureCategory, MessageKey>> = {
    vehicle: 'vehicleAssetFailed', environment: 'environmentAssetFailed',
    'npc-vehicle': 'npcVehicleAssetFailed',
  };
  function failAssetLoad(error: unknown, token: number, signal: AbortSignal) {
    if (disposed || token !== generation || signal.aborted) return;
    if (assetLoadController?.signal === signal) assetLoadController = null;
    const messageKey: MessageKey = error instanceof AssetLoadError
      ? ASSET_FAILURE_KEY[error.resource]
      : 'assetLoadFailed';
    showError(messageKey, true);
  }
  function backToMenu() {
    closePreview();
    view = { state: { kind: 'menu' }, preview: 'closed' };
    setStatus('');
    drawScreen();
  }
  /** The same lesson, or free drive, from its start. */
  function startOver() {
    context = { ...context, previewStageId: null };
    if (activeLessonStageId !== null) openPreview('lesson', activeLessonStageId);
    else openPreview('sandbox');
  }
  function openPreview(mode: 'lesson' | 'sandbox', stageId = context.selectedStageId) {
    if (!ready()) return;
    if (outdated()) {
      backToMenu();
      return;
    }
    closePreview();
    // The drive needs the graphics memory, and a browser allows only a few contexts.
    deps.carPreview.release();
    const token = generation;
    const controller = new AbortController();
    assetLoadController = controller;
    const scenario = mode === 'lesson' ? scenarios[stageId] : null;
    const environmentId: EnvironmentId = scenario?.environmentId ?? context.selectedFreeDriveMap;
    const vehicleId = context.selectedVehicleId;
    activeLessonStageId = mode === 'lesson' ? stageId : null;
    activeLessonVehicleId = mode === 'lesson' ? vehicleId : null;
    view = {
      state: { kind: 'loading', stageId, mode },
      preview: 'closed',
      assetLoadProgress: null,
    };
    audioUnavailable = false;
    setStatus('');
    drawScreen();
    const onProgress = (progress: AssetLoadProgress) => {
      if (disposed || token !== generation || controller.signal.aborted) return;
      view = { ...view, assetLoadProgress: progress };
      drawScreen();
    };
    // The other car model loads only when this session's NPC cars use it.
    const npcModels = npcCarModels(scheduleForMode(scenario
      ? { kind: 'lesson', scenario }
      : { kind: 'sandbox', environmentId, worldElements: context.selectedWorldElements }).schedule);
    let loading: Promise<SceneAssets>;
    try {
      loading = deps.loadSceneAssets(
        environmentId, vehicleId, controller.signal, onProgress, { npcModels },
      );
    } catch (error) {
      failAssetLoad(error, token, controller.signal);
      return;
    }
    void loading.then(
      (assets) => {
        if (disposed || token !== generation || controller.signal.aborted) {
          assets.dispose();
          return;
        }
        assetLoadController = null;
        if (outdated()) {
          assets.dispose();
          backToMenu();
          return;
        }
        if (mode === 'lesson' && scenario) {
          retainedAssets = assets;
          view = { state: { kind: 'briefing', stageId }, preview: 'closed' };
          drawScreen();
        } else {
          startPreview(assets, token, environmentId, vehicleId, { kind: 'sandbox' });
        }
      },
      (error: unknown) => failAssetLoad(error, token, controller.signal),
    );
  }
  function readHistory() {
    closePreview();
    const request = ++historyRequest;
    const token = generation;
    view = { state: { kind: 'history-loading' }, preview: 'closed' };
    drawScreen();
    void attemptHistory.list().then((snapshot) => {
      if (disposed || request !== historyRequest || token !== generation ||
          view.state.kind !== 'history-loading') return;
      historySnapshot = snapshot;
      view = {
        state: {
          kind: 'history-list',
          records: snapshot.records,
          status: snapshot.status === 'saving' ? 'session-only' : snapshot.status,
          resetRequested: false,
        },
        preview: 'closed',
      };
      drawScreen();
    }, () => {
      if (disposed || request !== historyRequest || token !== generation) return;
      showError('runtimeError', false);
    });
  }
  function confirmHistoryReset() {
    if (view.state.kind !== 'history-list' && view.state.kind !== 'history-detail') return;
    const request = ++historyRequest;
    const token = generation;
    void attemptHistory.reset().then(() => attemptHistory.list()).then((snapshot) => {
      if (disposed || request !== historyRequest || token !== generation) return;
      historySnapshot = snapshot;
      view = {
        state: {
          kind: 'history-list',
          records: snapshot.records,
          status: snapshot.status === 'saving' ? 'session-only' : snapshot.status,
          resetRequested: false,
        },
        preview: 'closed',
      };
      drawScreen();
    }, () => {
      if (disposed || request !== historyRequest || token !== generation) return;
      showError('runtimeError', false);
    });
  }
  function onAction(action: ScreenAction) {
    if (disposed) return;
    switch (action.type) {
      case 'tutorial-next':
      case 'tutorial-back': {
        const overlay = view.overlay;
        if (overlay?.kind !== 'onboarding') return;
        const step = overlay.step + (action.type === 'tutorial-next' ? 1 : -1);
        if (step !== 0 && step !== 1 && step !== 2) return;
        view = { ...view, overlay: { ...overlay, step } };
        drawScreen();
        break;
      }
      case 'tutorial-go': {
        const overlay = view.overlay;
        if (overlay?.kind !== 'onboarding') return;
        const step = action.step;
        if (step !== 0 && step !== 1 && step !== 2) return;
        view = { ...view, overlay: { ...overlay, step } };
        drawScreen();
        break;
      }
      case 'dismiss-tutorial': {
        if (view.overlay?.kind !== 'onboarding') return;
        context = { ...context, onboarding: onboarding.dismiss() };
        view = { ...view, overlay: undefined };
        drawScreen();
        restoreOverlayFocus(overlayFocusLabel);
        break;
      }
      case 'open-help':
      case 'replay-tutorial': {
        if (view.preview === 'running' || view.calibrating) return;
        const origin: ShellOrigin = view.preview === 'paused' ? 'paused' : 'menu';
        if (!view.overlay) overlayFocusLabel = document.activeElement?.textContent ?? null;
        view = { ...view, overlay: action.type === 'open-help'
          ? { kind: 'help', origin } : { kind: 'onboarding', step: 0, origin } };
        drawScreen();
        break;
      }
      case 'open-info':
        if (!atMenu()) return;
        overlayFocusLabel = document.activeElement?.textContent ?? null;
        view = { ...view, overlay: { kind: 'info', topic: action.topic } };
        drawScreen();
        break;
      case 'open-settings': {
        if (view.preview === 'running' || view.calibrating) return;
        const overlay = view.overlay;
        if (overlay?.kind !== 'settings') settingsFocusLabel = document.activeElement?.textContent ?? null;
        if (!overlay) overlayFocusLabel = settingsFocusLabel;
        view = { ...view, overlay: { kind: 'settings', tab: action.tab,
          returnTo: overlay?.kind === 'settings' ? overlay.returnTo : overlay?.kind === 'onboarding'
            ? { kind: 'onboarding', step: overlay.step, origin: overlay.origin }
            : { kind: view.preview === 'paused' ? 'paused' : 'menu' } } };
        drawScreen();
        break;
      }
      case 'close-overlay': {
        const overlay = view.overlay;
        view = { ...view, overlay: overlay?.kind === 'settings' &&
          overlay.returnTo.kind === 'onboarding'
          ? { kind: 'onboarding', step: overlay.returnTo.step, origin: overlay.returnTo.origin }
          : undefined };
        drawScreen();
        restoreOverlayFocus(overlay?.kind === 'settings' &&
          overlay.returnTo.kind === 'onboarding' ? settingsFocusLabel : overlayFocusLabel);
        break;
      }
      case 'request-onboarding-reset':
      case 'cancel-onboarding-reset':
        context = { ...context, onboardingResetRequested: action.type === 'request-onboarding-reset' };
        drawScreen();
        if (!context.onboardingResetRequested) restoreOverlayFocus(vi.tutorialRecordReset);
        break;
      case 'confirm-onboarding-reset':
        if (!context.onboardingResetRequested) return;
        context = { ...context, onboarding: onboarding.reset(), onboardingResetRequested: false };
        drawScreen();
        break;
      case 'select-free-drive-map':
        context = {
          ...context,
          selectedFreeDriveMap: action.environmentId,
          progress: { ...context.progress, lastFreeDriveMap: action.environmentId },
        };
        reportPersistence(persistence.saveProgress(context.progress));
        refreshPersistence();
        drawScreen();
        break;
      case 'select-conditions':
        context = {
          ...context,
          selectedConditions: action.conditions,
          progress: {
            ...context.progress,
            lastTimeOfDay: action.conditions.timeOfDay, lastWeather: action.conditions.weather,
          },
        };
        reportPersistence(persistence.saveProgress(context.progress));
        refreshPersistence();
        drawScreen();
        break;
      case 'select-world-elements':
        context = {
          ...context,
          selectedWorldElements: action.elements,
          progress: { ...context.progress, lastWorldElements: action.elements },
        };
        reportPersistence(persistence.saveProgress(context.progress));
        refreshPersistence();
        drawScreen();
        break;
      case 'select-vehicle':
        context = {
          ...context,
          selectedVehicleId: action.vehicleId,
          progress: { ...context.progress, lastVehicle: action.vehicleId },
        };
        reportPersistence(persistence.saveProgress(context.progress));
        refreshPersistence();
        drawScreen();
        break;
      case 'select-stage':
        if (!context.unlockedStageIds.includes(action.stageId)) return;
        context = { ...context, selectedStageId: action.stageId, previewStageId: null };
        drawScreen();
        break;
      case 'preview-stage':
        if (view.state.kind !== 'menu' || view.preview !== 'closed') return;
        context = context.unlockedStageIds.includes(action.stageId)
          ? { ...context, selectedStageId: action.stageId, previewStageId: null }
          : { ...context, previewStageId: action.stageId };
        drawScreen();
        break;
      case 'verify-saved-calibration': {
        if (view.preview === 'running' || view.calibrating || gamepadIndex === null) return;
        const pad = devices.find((candidate) => candidate.index === gamepadIndex);
        const calibration = pad ? calibrations.get(pad.id) : undefined;
        if (!pad || !calibration) return;
        verified.set(pad.index, pad.id);
        preview?.selectSource('gamepad', pad.index);
        preview?.setCalibration(calibration);
        setStatus(vi.savedCalibrationHelp);
        drawScreen();
        break;
      }
      case 'start':
        if (!context.unlockedStageIds.includes(action.stageId)) return;
        context = {
          ...context, selectedStageId: action.stageId, selectedVehicleId: action.vehicleId,
          previewStageId: null,
        };
        openPreview('lesson', action.stageId);
        break;
      case 'start-driving': {
        if (view.state.kind !== 'briefing' || !retainedAssets ||
            activeLessonStageId === null || activeLessonVehicleId === null || !ready()) return;
        const assets = retainedAssets;
        retainedAssets = null;
        const scenario = scenarios[activeLessonStageId];
        startPreview(assets, generation, scenario.environmentId, activeLessonVehicleId, {
          kind: 'lesson',
          scenario,
        });
        break;
      }
      case 'free-drive':
        context = { ...context, previewStageId: null };
        activeLessonStageId = null;
        activeLessonVehicleId = null;
        openPreview('sandbox');
        break;
      case 'open-history':
        readHistory();
        break;
      case 'select-attempt': {
        const snapshot = historySnapshot;
        const record = snapshot?.records.find((candidate) => candidate.id === action.id);
        if (!snapshot || !record || view.state.kind !== 'history-list') return;
        view = {
          state: {
            kind: 'history-detail',
            record,
            status: view.state.status,
            resetRequested: false,
          },
          preview: 'closed',
        };
        drawScreen();
        break;
      }
      case 'back-to-history':
        if (view.state.kind !== 'history-detail' || !historySnapshot) return;
        view = {
          state: {
            kind: 'history-list',
            records: historySnapshot.records,
            status: historySnapshot.status === 'saving' ? 'session-only' : historySnapshot.status,
            resetRequested: false,
          },
          preview: 'closed',
        };
        drawScreen();
        break;
      case 'request-history-reset':
        if (view.state.kind === 'history-list' || view.state.kind === 'history-detail') {
          view = {
            ...view,
            state: { ...view.state, resetRequested: true },
          };
          drawScreen();
        }
        break;
      case 'cancel-history-reset':
        if (view.state.kind === 'history-list' || view.state.kind === 'history-detail') {
          view = {
            ...view,
            state: { ...view.state, resetRequested: false },
          };
          drawScreen();
          restoreOverlayFocus(vi.historyReset);
        }
        break;
      case 'confirm-history-reset':
        if ((view.state.kind === 'history-list' || view.state.kind === 'history-detail') &&
            view.state.resetRequested) confirmHistoryReset();
        break;
      case 'request-reset':
        if (context.recordStatus[action.record] !== 'reset-required') return;
        context = { ...context, resetRequested: action.record };
        drawScreen();
        break;
      case 'cancel-reset': {
        const record = context.resetRequested;
        context = { ...context, resetRequested: null };
        drawScreen();
        layer.querySelector<HTMLButtonElement>(`[data-reset-record="${record}"]`)?.focus();
        break;
      }
      case 'confirm-reset':
        if (context.resetRequested !== action.record ||
            context.recordStatus[action.record] !== 'reset-required') return;
        context = { ...context, resetRequested: null };
        verified.clear();
        const reset = persistence.resetRecord(action.record);
        refreshPersistence();
        if (action.record === 'settings') {
          gamepadIndex = null;
          preview?.selectSource('keyboard');
          hud.updateSettings(context.settings);
        }
        reportPersistence(reset);
        drawScreen();
        break;
      case 'open-preview':
        openPreview('sandbox');
        break;
      case 'apply-update':
        deps.offline?.applyUpdate();
        break;
      case 'install-app':
        // The button hides once pressed; keep keyboard focus in the menu instead of the page body.
        if (document.activeElement?.id === 'install-app') {
          layer.querySelector<HTMLElement>('#start-stage')?.focus();
        }
        void deps.install?.prompt();
        break;
      case 'put-back':
        putBack();
        break;
      case 'reset-preview':
      case 'retry':
        // Without its controller no drive can start: it says so, and there is nothing to ask.
        if (ready() && !asksFirst(action.type)) startOver();
        break;
      case 'confirm-leave': {
        const { leaving } = view;
        if (!leaving) return;
        view = { ...view, leaving: undefined };
        if (leaving === 'menu') backToMenu();
        else startOver();
        break;
      }
      case 'cancel-leave': {
        const { leaving } = view;
        if (!leaving) return;
        view = { ...view, leaving: undefined };
        drawScreen();
        restoreOverlayFocus(LEAVE_LABELS[leaving]);
        break;
      }
      case 'continue':
        context = { ...context, previewStageId: null };
        if (view.state.kind === 'success') {
          context = { ...context, selectedStageId: context.unlockedStageIds
            .find((stage) => !context.progress.completedStages.includes(stage)) ?? LAST_STAGE_ID };
        }
        closePreview();
        view = { state: { kind: 'menu' }, preview: 'closed' };
        drawScreen();
        break;
      case 'close-preview':
      case 'menu':
        if (!asksFirst('menu')) backToMenu();
        break;
      case 'resume':
        if (view.overlay || view.calibrating) return;
        resumePreview();
        break;
      case 'select-input':
        if (view.preview === 'running' || view.calibrating) return;
        gamepadIndex = action.gamepadIndex;
        if (context.settings.inputSource !== action.source) {
          context = { ...context, settings: { ...context.settings, inputSource: action.source } };
          reportPersistence(persistence.saveSettings(context.settings));
          refreshPersistence();
        }
        hud.updateSettings(context.settings);
        if (action.source === 'gamepad') readDevices();
        preview?.selectSource(action.source, gamepadIndex ?? undefined);
        if (gamepadIndex !== null) {
          const id = devices.find((pad) => pad.index === gamepadIndex)?.id;
          const calibration = id && verified.get(gamepadIndex) === id ? calibrations.get(id) : undefined;
          if (calibration) preview?.setCalibration(calibration);
        }
        drawScreen();
        break;
      case 'update-settings': {
        // Mirror adjustments and seat positions are owned by the cockpit and their own panel
        // actions, never by the panel's possibly stale copy of the settings.
        const { mirrorAdjustments: _mirrorCopy, seatPositions: _seatCopy, ...panelSettings } =
          action.settings;
        const nextSettings: typeof context.settings = {
          ...panelSettings,
          ...parseGraphicsSettings(action.settings, DEFAULT_GRAPHICS_CAPABILITIES),
          ...(context.settings.mirrorAdjustments
            ? { mirrorAdjustments: context.settings.mirrorAdjustments } : {}),
          ...(context.settings.seatPositions ? { seatPositions: context.settings.seatPositions } : {}),
        };
        if (view.preview === 'running' ||
            (view.preview === 'paused' && !graphicsSettingsEqual(context.settings, nextSettings))) {
          return;
        }
        const previousStatus = context.recordStatus.settings;
        const focusedId = document.activeElement?.id;
        context = { ...context, settings: nextSettings };
        reportPersistence(persistence.saveSettings(nextSettings));
        refreshPersistence();
        updatePreviewSettings();
        hud.updateSettings(context.settings);
        if (previousStatus !== context.recordStatus.settings) {
          drawScreen();
          if (focusedId) root.querySelector<HTMLElement>(`#${focusedId}`)?.focus();
        }
        break;
      }
      case 'quick-setting': {
        // In-session toggles only; the preview ignores `update-settings` while running.
        // While a resume waits for pointer lock the canvas already has focus: a paused redraw would drop it.
        if (view.preview === 'closed' || view.calibrating || resumePending) return;
        context = { ...context, settings: toggleQuickSetting(context.settings, action.setting) };
        reportPersistence(persistence.saveSettings(context.settings));
        refreshPersistence();
        updatePreviewSettings();
        hud.updateSettings(context.settings);
        if (view.preview === 'paused') {
          drawScreen();
          // Keep keyboard focus on the chip that was used, not the panel's primary action.
          layer.querySelector<HTMLElement>(`[data-quick-setting="${action.setting}"]`)?.focus();
        }
        break;
      }
      case 'answer-graphics-offer': {
        const level = graphicsOffer.answer(action.accept);
        if (level) {
          context = { ...context, settings: {
            ...context.settings, ...applyGraphicsPreset(level, DEFAULT_GRAPHICS_CAPABILITIES),
          } };
          reportPersistence(persistence.saveSettings(context.settings));
          refreshPersistence();
        }
        showGraphicsOffer();
        break;
      }
      case 'show-controls':
        view = { ...view, controlsShown: action.shown };
        break;
      case 'recenter-view':
        preview?.recenterView();
        break;
      case 'reset-mirrors':
        if (preview) preview.resetMirrors();
        else {
          context = { ...context, settings: { ...context.settings, mirrorAdjustments: {
            ...context.settings.mirrorAdjustments,
            [context.selectedVehicleId]: savedFromOffsets(ZERO_MIRROR_OFFSETS),
          } } };
          reportPersistence(persistence.saveSettings(context.settings));
          refreshPersistence();
        }
        break;
      case 'set-seat':
      case 'reset-seat': {
        if (view.preview === 'running') return;
        const { vehicleId, adjustable } = seatView();
        if (!adjustable) return;
        const seat = action.type === 'reset-seat' ? ZERO_SEAT
          : seatFromSaved(action.seat, seatRange(vehicleId));
        preview?.setSeatOffset(seat);
        context = { ...context, settings: { ...context.settings, seatPositions: {
          ...context.settings.seatPositions, [vehicleId]: savedFromSeat(seat),
        } } };
        reportPersistence(persistence.saveSettings(context.settings));
        refreshPersistence();
        break;
      }
      case 'open-calibration':
        if (view.preview === 'running' || gamepadIndex === null || view.pauseReason === 'contact') return;
        view = { ...view, calibrating: true, calibrationProfileId: null };
        drawScreen();
        break;
      case 'open-profile-verification': {
        if (view.preview === 'running' || gamepadIndex === null || view.pauseReason === 'contact') return;
        const profile = controllerProfiles.find((candidate) => candidate.id === action.profileId);
        if (!profile) throw new RangeError(`Unknown controller profile: ${action.profileId}`);
        if (!readDevices() || !devices.some((pad) => pad.index === gamepadIndex)) {
          drawScreen();
          return;
        }
        view = { ...view, calibrating: true, calibrationProfileId: profile.id };
        drawScreen();
        break;
      }
      default:
        throw new Error('Unsupported app action');
    }
  }
  function onConnection(event: GamepadEvent) {
    verified.delete(event.gamepad.index);
    if (view.calibrating || context.settings.inputSource === 'keyboard') return;
    if (view.preview !== 'running') {
      readDevices();
      drawScreen();
    }
  }
  window.addEventListener('gamepaddisconnected', onConnection, { signal: listeners.signal });
  window.addEventListener('gamepadconnected', onConnection, { signal: listeners.signal });
  const unsubscribeOffline = deps.offline?.subscribe(() => {
    if (disposed) return;
    const status = deps.offline!.status();
    if (atMenu() && status.outdated) {
      deps.offline!.reload();
      return;
    }
    // Refresh in place: a redraw would move the learner's focus.
    refreshOfflineStatus(layer, status);
  });
  const unsubscribeInstall = deps.install?.subscribe(() => {
    if (disposed) return;
    // Refresh in place: a redraw would move the learner's focus.
    const button = layer.querySelector<HTMLButtonElement>('#install-app');
    if (button) refreshInstallButton(button, deps.install!.available());
  });
  drawScreen();
  return {
    recordConfirmedStageSuccess(stageId) {
      if (disposed) throw new Error('Cannot record stage success after app disposal');
      const result = persistence.recordConfirmedStageSuccess(stageId);
      refreshPersistence();
      reportPersistence(result);
      if (view.state.kind === 'menu' && view.preview === 'closed') drawScreen();
      return result;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pauseButton.setActive(false);
      listeners.abort();
      unsubscribeOffline?.();
      unsubscribeInstall?.();
      try {
        closePreview();
      } finally {
        deps.carPreview.release();
        unmountScreen?.();
        layer.remove();
        hud.dispose();
      }
    },
  };
}
