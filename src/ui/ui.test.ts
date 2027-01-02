// @vitest-environment jsdom
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountCalibration, mountScreen } from './screens';
import { gearLabel, mountHud } from './hud';
import { mountViewSettings } from './view-settings';
import type { ScreenContext, ShellView } from '../runtime-types';
import type {
  AttemptSummary, CompletedAttemptRecord, SensorSnapshot, StageId, VehicleTelemetry,
} from '../contracts';
import { testGamepad } from '../test/gamepad';
import { choose } from '../test/menu-choices';
import { vi as messages } from '../messages';
import type { DeviceContext } from '../input/bindings';
import type { SwitchBinding } from '../input/switch-buttons';
import { DEFAULT_DEVICE_CONTEXT, formatControls, setDeviceContext } from './control-text';
import { calibrationForProfile, controllerProfiles } from '../input/profiles';
import { scenarios } from '../lessons/scenarios';
import { CUE_ACTION_MESSAGES, CUE_GO_MESSAGES, CUE_WATCH_MESSAGES } from '../lessons/steering-cues';
import { STAGE_IDS } from '../lessons/stage-ids';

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

function root() {
  const element = document.createElement('div');
  document.body.append(element);
  return element;
}

function animationClock() {
  const callbacks = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callbacks.set(++next, callback);
    return next;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    callbacks.delete(id);
  });
  return {
    tick(count = 1) {
      for (let frame = 0; frame < count; frame++) {
        const entry = callbacks.entries().next().value as
          [number, FrameRequestCallback] | undefined;
        if (!entry) throw new Error('Animation frame was not scheduled');
        callbacks.delete(entry[0]);
        entry[1](16);
      }
    },
  };
}

function profileGamepad() {
  const pad = testGamepad();
  pad.axes.splice(0, pad.axes.length, 0, 0, 0);
  return pad;
}

it('renders a decorative parking mark beside the accessible menu heading', () => {
  const element = root();
  mountScreen(element, { kind: 'menu' }, context, vi.fn());

  const heading = element.querySelector('h1');
  const mark = element.querySelector<HTMLImageElement>('.brand-mark');
  expect(heading?.textContent).toBe('Park-Core');
  expect(mark?.getAttribute('src')).toBe('/park-core-mark.svg');
  expect(mark?.getAttribute('alt')).toBe('');
  expect(mark?.getAttribute('aria-hidden')).toBe('true');
  expect(mark?.parentElement?.contains(heading)).toBe(true);
});

it('renders nine stages, marks locked stages and starts Stage 1 with the selected vehicle', () => {
  const element = root();
  const action = vi.fn();
  const unmount = mountScreen(element, { kind: 'menu' }, context, action);
  expect(element.querySelector('#vehicle legend')?.textContent).toBe(messages.vehicleLabel);
  const stages = [...element.querySelectorAll<HTMLButtonElement>('[data-stage-id]')];
  expect(stages).toHaveLength(9);
  expect(stages.map((stage) => stage.disabled)).toEqual(Array(9).fill(false));
  expect(stages.map((stage) => stage.dataset.locked))
    .toEqual([undefined, ...Array(8).fill('true')]);
  expect(stages.slice(1).every((stage) => stage.textContent?.includes('Đã khóa'))).toBe(true);
  choose(element, 'vehicle', 'cuv');
  expect(action).toHaveBeenLastCalledWith({ type: 'select-vehicle', vehicleId: 'cuv' });
  unmount();
  expect(element.children.length).toBe(0);
  // The app redraws the menu with the saved vehicle; Start launches with it.
  mountScreen(element, { kind: 'menu' }, { ...context, selectedVehicleId: 'cuv' }, action);
  element.querySelector<HTMLButtonElement>('#start-stage')?.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'start', stageId: 1, vehicleId: 'cuv' });
});

it('shows the F stopped hint only on the current acknowledgement step', () => {
  const lesson = { stageId: 2 as const, stepIndex: 1, stepDwellS: 0, parkingDwellS: 0,
    acknowledgedStepIds: [] };
  const element = root();
  mountScreen(element, { kind: 'playing', lesson }, context, vi.fn());
  expect(element.textContent).toContain(formatControls(messages.acknowledgeHint));
  expect(formatControls(messages.acknowledgeHint)).toContain('F');
  element.replaceChildren();
  mountScreen(element, { kind: 'playing', lesson: { ...lesson, stepIndex: 0 } }, context, vi.fn());
  expect(element.textContent).not.toContain(formatControls(messages.acknowledgeHint));
});

it('offers lesson, free-drive, and history entry points from the main menu', () => {
  const element = root();
  mountScreen(element, { kind: 'menu' }, context, vi.fn());

  const labels = [...element.querySelectorAll('button')].map((button) => button.textContent);
  expect(labels).toContain('Bắt đầu bài học');
  expect(labels).toContain('Bắt đầu lái tự do');
  expect(labels).toContain('Lịch sử lượt lái');
});

it('explains the parking goal visually before accepting an explicit lesson start', () => {
  const element = root();
  const action = vi.fn();
  mountScreen(element, { kind: 'briefing', stageId: 4 }, context, action);
  expect(element.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toBe(messages.menuArtLabel4);
  expect(element.textContent).toContain('song song');
  expect(action).not.toHaveBeenCalled();
});

it.each([
  ['wheel-stop-mounted', 'stage1-wheel-stop', 'Cục chặn bánh'],
  ['wheel-stop-mounted', 'stage2-wheel-stop', 'Cục chặn bánh'],
  ['wheel-stop-mounted', 'stage4-wheel-stop', 'Cục chặn bánh'],
  ['curb-contact', 'roadside-curb-left', 'Lề đường'],
  ['curb-contact', 'roadside-curb-right', 'Lề đường'],
] as const)('labels a %s failure on %s as %s', (failureReason, obstacleId, label) => {
  const element = root();
  const summary: AttemptSummary = {
    stageId: 1, vehicleId: 'sedan', outcome: 'fail', failureReason, obstacleId,
    elapsedSimulationS: 1, closestSampledClearanceM: null, peakSpeedMps: 0.2,
    directionChanges: 0, curbTouches: 0, nearMisses: [], observations: [], acknowledgedStepIds: [], usedAids: [],
  };
  mountScreen(element, {
    kind: 'history-detail', record: { id: 'a', completedAt: '2026-11-04T10:00:00.000Z', summary },
    status: 'persistent', resetRequested: false,
  }, context, vi.fn());
  expect(element.textContent).toContain(`${messages.historyObstacle}${label}`);
  expect(element.textContent).not.toContain(obstacleId);
});

it('localizes acknowledged steps and obstacle labels in history details', () => {
  const element = root();
  const summary: AttemptSummary = {
    stageId: 1,
    vehicleId: 'sedan',
    outcome: 'fail',
    failureReason: 'collision',
    obstacleId: 'stage1-parked-left',
    elapsedSimulationS: 1,
    closestSampledClearanceM: null,
    peakSpeedMps: 0.2,
    directionChanges: 0,
    curbTouches: 4,
    nearMisses: [],
    observations: [],
    acknowledgedStepIds: ['survey-space'],
    usedAids: [],
  };
  const record: CompletedAttemptRecord = {
    id: 'attempt',
    completedAt: '2026-11-04T10:00:00.000Z',
    summary,
  };
  mountScreen(element, {
    kind: 'history-detail', record, status: 'persistent', resetRequested: false,
  }, context, vi.fn());

  expect(element.textContent).toContain(formatControls(messages.lessonSurveySpace));
  expect(element.textContent).toContain('Xe đỗ bên trái');
  expect(element.textContent).toContain(`${messages.metricCurbTouches}4`);
  expect(element.textContent).not.toContain('survey-space');
  expect(element.textContent).not.toContain('stage1-parked-left');
});

it('history step labels name the controls of the device in use, not the one at load', () => {
  const element = root();
  const summary: AttemptSummary = {
    stageId: 1, vehicleId: 'sedan', outcome: 'success', failureReason: null, obstacleId: null,
    elapsedSimulationS: 1, closestSampledClearanceM: null, peakSpeedMps: 0.2, directionChanges: 0,
    curbTouches: 0, nearMisses: [], observations: [], acknowledgedStepIds: ['survey-space'], usedAids: [],
  };
  const record: CompletedAttemptRecord = { id: 'a', completedAt: '2026-11-04T10:00:00.000Z', summary };
  setDeviceContext(gamepadContext());
  mountScreen(element, { kind: 'history-detail', record, status: 'persistent', resetRequested: false },
    context, vi.fn());
  expect(element.textContent).toContain('Thắt dây an toàn (R3 + D-pad Trái)');
  setDeviceContext(DEFAULT_DEVICE_CONTEXT);
});

const recap: AttemptSummary = {
  stageId: 9, vehicleId: 'sedan', outcome: 'success', failureReason: null, obstacleId: null,
  elapsedSimulationS: 40, closestSampledClearanceM: null, peakSpeedMps: 0.4,
  directionChanges: 2, curbTouches: 3, nearMisses: [], observations: [], acknowledgedStepIds: [], usedAids: [],
};

it.each([
  ['collision', 'Va chạm', 'hai đầu xe'],
  ['curb-contact', 'Chạm lề', 'lề đường'],
  ['out-of-bounds', 'Ra khỏi khu vực lái', 'ranh giới'],
  ['tipped', 'Xe nghiêng quá giới hạn', 'giảm tốc'],
  ['speed-envelope', 'Vượt tốc độ an toàn kéo dài', 'chân phanh'],
  ['wheel-stop-mounted', 'Bánh xe vượt qua cục chặn', 'cục chặn'],
] as const)('offers a specific practice tip for %s without hiding the recorded metrics', (failureReason, reason, tip) => {
  const element = root();
  mountScreen(element, { kind: 'fail', summary: { ...recap, outcome: 'fail', failureReason },
    historyStatus: 'persistent' }, context, vi.fn());
  expect(element.querySelector('[data-practice-tip]')?.textContent).toContain(tip);
  expect(element.textContent).toContain(reason);
  expect(element.querySelector('details')?.open).toBe(false);
  expect(element.querySelector('details dl')?.textContent).toContain(messages.historyPeakSpeed);
  expect(element.querySelector('details dl')?.textContent).toContain(`${messages.metricCurbTouches}3`);
  expect(element.querySelector('.primary-action')?.textContent).toBe(messages.retryLesson);
});

it('pages all history records in batches without dropping older attempts', () => {
  const element = root();
  const records = Array.from({ length: 45 }, (_, index): CompletedAttemptRecord => ({
    id: `attempt-${index}`, completedAt: '2026-11-04T10:00:00.000Z', summary: recap,
  }));
  const action = vi.fn();
  mountScreen(element, { kind: 'history-list', records, status: 'persistent', resetRequested: false }, context, action);
  expect(element.querySelectorAll('[data-attempt-id]')).toHaveLength(20);
  const more = [...element.querySelectorAll('button')].find((node) => node.textContent === 'Xem thêm lượt lái')!;
  more.click();
  expect(element.querySelectorAll('[data-attempt-id]')).toHaveLength(40);
  more.click();
  expect(element.querySelectorAll('[data-attempt-id]')).toHaveLength(45);
  expect(more.hidden).toBe(true);
  element.querySelector<HTMLButtonElement>('[data-attempt-id="attempt-44"]')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'select-attempt', id: 'attempt-44' });
});

it('returns from Stage 9 to the journey without suggesting a further lesson', () => {
  const element = root();
  const action = vi.fn();
  mountScreen(element, { kind: 'success', summary: recap, historyStatus: 'persistent' }, context, action);
  expect(element.querySelector('[data-recap-outcome]')?.textContent).toContain('mục tiêu');
  element.querySelector<HTMLButtonElement>('.primary-action')!.click();
  expect(action).toHaveBeenCalledWith({ type: 'continue' });
  for (const stageId of STAGE_IDS.filter((id) => id !== recap.stageId)) {
    expect(element.textContent).not.toContain(messages[`stage${stageId}`]);
  }
});

it('unlocks only stages derived from the unlocked context and lets the learner select them', () => {
  const element = root();
  const action = vi.fn();
  const unlocked = {
    ...context,
    progress: { ...context.progress, completedStages: [1] as const },
    unlockedStageIds: [1, 2] as const,
  };
  mountScreen(element, { kind: 'menu' }, unlocked, action);
  expect(element.querySelector('[data-stage-id="1"]')?.textContent).toContain('Đã hoàn thành');
  const stage2 = element.querySelector<HTMLButtonElement>('[data-stage-id="2"]')!;
  expect(stage2.disabled).toBe(false);
  expect(stage2.dataset.locked).toBeUndefined();
  expect(element.querySelector<HTMLElement>('[data-stage-id="4"]')?.dataset.locked).toBe('true');
  stage2.click();
  expect(action).toHaveBeenCalledWith({ type: 'preview-stage', stageId: 2 });
});

it('shows storage recovery and session-only states in Vietnamese without color-only cues', () => {
  const element = root();
  const action = vi.fn();
  const state = {
    ...context,
    recordStatus: { progress: 'session-only', settings: 'reset-required', calibration: 'persistent' } as const,
  };
  mountScreen(element, { kind: 'menu' }, state, action);

  expect(element.querySelector('.menu-notices [role="status"]')?.textContent?.toLocaleLowerCase('vi'))
    .toContain('chỉ lưu trong phiên này');
  expect(element.querySelector('[role="alert"]')?.textContent?.toLocaleLowerCase('vi'))
    .toContain('không đọc được');
  const request = element.querySelector<HTMLButtonElement>('[data-reset-record="settings"]')!;
  request.click();
  expect(action).toHaveBeenCalledWith({ type: 'request-reset', record: 'settings' });
});

it('requires confirmation for the matching reset record before emitting a reset action', () => {
  const element = root();
  const action = vi.fn();
  const state = {
    ...context,
    recordStatus: { progress: 'persistent', settings: 'reset-required', calibration: 'persistent' } as const,
    resetRequested: 'settings' as const,
  };
  mountScreen(element, { kind: 'menu' }, state, action);
  expect(element.querySelector('[data-confirm-reset="settings"]')).not.toBeNull();
  expect(element.querySelector('[data-confirm-reset="progress"]')).toBeNull();
  element.querySelector<HTMLButtonElement>('[data-confirm-reset="settings"]')?.click();
  expect(action).toHaveBeenCalledWith({ type: 'confirm-reset', record: 'settings' });
});

it('offers explicit verification for a saved calibration matching the selected device', () => {
  const element = root();
  const action = vi.fn();
  mountScreen(element, { kind: 'menu' }, {
    ...context,
    settings: { ...context.settings, inputSource: 'gamepad' },
  }, action, undefined, {
    source: 'gamepad', index: 0, devices: [{ index: 0, id: 'wheel' }],
    ready: false, savedCalibrationAvailable: true,
    lookButtonsMissing: false, profiles: controllerProfiles, matchedProfileId: null,
  });

  expect(element.querySelector('#verify-saved-calibration')?.classList.contains('quiet-action')).toBe(true);
  expect([...element.querySelectorAll('p.helper-note')].map((note) => note.textContent))
    .toContain(messages.savedCalibrationHelp);
  element.querySelector<HTMLButtonElement>('#verify-saved-calibration')?.click();
  expect(action).toHaveBeenCalledWith({ type: 'verify-saved-calibration' });
});

it('offers named profiles, marks an exact match as a suggestion, and keeps manual calibration available', () => {
  const element = root();
  const action = vi.fn();
  const setup = {
    source: 'gamepad' as const, index: 0,
    devices: [{ index: 0, id: 'Xbox Wireless Controller Series X' }],
    ready: false, savedCalibrationAvailable: false,
    lookButtonsMissing: false, profiles: controllerProfiles, matchedProfileId: 'xbox-series-x' as const,
  };
  const view: ShellView = {
    state: { kind: 'menu' }, preview: 'closed',
    overlay: { kind: 'settings', tab: 'input', returnTo: { kind: 'menu' } },
  };
  mountScreen(element, view.state, {
    ...context, settings: { ...context.settings, inputSource: 'gamepad' },
  }, action, view, setup);

  expect(element.querySelector('[data-profile-match-status]')?.textContent)
    .toContain('Khớp với thiết bị hiện tại');
  const choices = [...element.querySelectorAll<HTMLButtonElement>('[data-controller-profile]')];
  expect(choices).toHaveLength(6);
  expect(choices.map((choice) => choice.getAttribute('aria-label')))
    .toContain('Xbox Wireless Controller (Series X)');
  const status = element.querySelector('#profile-match-status')!;
  expect(status.classList.contains('popup-callout')).toBe(true);
  expect(status.classList.contains('popup-callout--accent')).toBe(true);
  expect(status.classList.contains('popup-callout--info')).toBe(false);
  const suggested = element.querySelector('[data-controller-profile="xbox-series-x"]')!;
  const tag = suggested.querySelector('span.profile-tag');
  expect(tag?.textContent).toBe(messages.profileSuggestedTag);
  expect(tag?.getAttribute('aria-hidden')).toBe('true');
  expect(suggested.getAttribute('aria-label')).toBe(
    controllerProfiles.find((profile) => profile.id === 'xbox-series-x')!.name);
  expect(element.querySelectorAll('.profile-tag')).toHaveLength(1);
  expect(element.querySelector('[data-controller-profile]:not([data-suggested])')
    ?.getAttribute('aria-label')).not.toBeNull();
  expect(element.querySelector('#calibrate-device')?.classList.contains('primary-action')).toBe(true);
  expect(element.querySelector('#discover-devices')?.classList.contains('quiet-action')).toBe(true);
  expect([...element.querySelectorAll('p.helper-note')].map((note) => note.textContent))
    .toContain(messages.deviceHelp);
  const needsSetup = [...element.querySelectorAll('p')]
    .find((note) => note.textContent === messages.controllerNeedsSetup)!;
  expect(needsSetup.classList.contains('popup-callout')).toBe(true);
  expect(needsSetup.classList.contains('popup-callout--info')).toBe(true);
  element.querySelector<HTMLButtonElement>('[data-controller-profile="xbox-series-x"]')!.click();
  expect(action).toHaveBeenCalledWith({
    type: 'open-profile-verification', profileId: 'xbox-series-x',
  });
});

it('keeps named profile choice and manual calibration available for an unmatched device', () => {
  const element = root();
  const action = vi.fn();
  const setup = {
    source: 'gamepad' as const, index: 0,
    devices: [{ index: 0, id: 'Unknown Controller' }],
    ready: false, savedCalibrationAvailable: false,
    lookButtonsMissing: false, profiles: controllerProfiles, matchedProfileId: null,
  };
  const view: ShellView = {
    state: { kind: 'menu' }, preview: 'closed',
    overlay: { kind: 'settings', tab: 'input', returnTo: { kind: 'menu' } },
  };
  mountScreen(element, view.state, {
    ...context, settings: { ...context.settings, inputSource: 'gamepad' },
  }, action, view, setup);

  expect(element.querySelector('[data-profile-match-status]')?.textContent)
    .toContain('Chưa nhận diện chính xác');
  const status = element.querySelector('#profile-match-status')!;
  expect(status.classList.contains('popup-callout--info')).toBe(true);
  expect(status.classList.contains('popup-callout--accent')).toBe(false);
  expect(element.querySelector('.profile-tag')).toBeNull();
  expect(element.querySelectorAll('[data-controller-profile]')).toHaveLength(6);
  const manual = element.querySelector<HTMLButtonElement>('#calibrate-device');
  expect(manual?.disabled).toBe(false);
  manual?.click();
  expect(action).toHaveBeenCalledWith({ type: 'open-calibration' });
});

it('shows accessible indeterminate asset progress and lets the learner cancel to the menu', () => {
  const element = root();
  const action = vi.fn();
  const view: ShellView = {
    state: { kind: 'loading', stageId: 1, mode: 'sandbox' },
    preview: 'closed',
    assetLoadProgress: { resource: 'vehicle', loadedBytes: 120, totalBytes: null },
  };
  mountScreen(element, view.state, context, action, view);

  const status = element.querySelector('[role="status"]');
  const progress = element.querySelector('progress');
  expect(status?.textContent?.toLocaleLowerCase('vi')).toContain('đang tải');
  expect(progress).not.toBeNull();
  expect(progress?.hasAttribute('value')).toBe(false);
  [...element.querySelectorAll<HTMLButtonElement>('button')]
    .find((node) => node.textContent === messages.closePreview)?.click();
  expect(action).toHaveBeenCalledWith({ type: 'menu' });
});

it('keeps unavailable HUD features empty and hidden with a discrete live status', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  for (const id of [
    'lesson-strip', 'proximity', 'telemetry',
  ]) {
    const node = element.querySelector<HTMLElement>('#' + id);
    expect(node?.hidden).toBe(true);
    expect(node?.textContent).toBe('');
  }
  expect(element.querySelector('#status-message')?.getAttribute('aria-live')).toBe('polite');
  hud.dispose();
  expect(element.children.length).toBe(0);
});

it('keeps the proximity silhouette hidden until a real sample, then shows the nearest distance', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  const node = element.querySelector<HTMLElement>('#proximity')!;
  expect(node.hidden).toBe(true);
  expect(node.textContent).toBe('');

  hud.updateSensors({
    sampledAtS: 1,
    readings: [
      { id: 'front-left-outer', distanceM: 0.8, obstacleId: 'barrier-1', band: 'yellow' },
      { id: 'front-center', distanceM: 0.55, obstacleId: 'barrier-2', band: 'red' },
      { id: 'rear-center', distanceM: null, obstacleId: null, band: 'clear' },
    ],
  });
  expect(node.hidden).toBe(false);
  expect(node.textContent).toBe('0.6m');
  expect(node.className).toBe('proximity-warning sensor-red');

  hud.updateSensors({
    sampledAtS: 2,
    readings: [{ id: 'rear-center', distanceM: null, obstacleId: null, band: 'clear' }],
  });
  expect(node.hidden).toBe(false);
  expect(node.textContent).toBe('2.5m+');
  expect(node.className).toBe('proximity-warning sensor-clear');

  hud.updateSensors(null);
  expect(node.hidden).toBe(true);
  expect(node.textContent).toBe('');
  hud.dispose();
});

it('colours the card by the most severe band of either end', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  hud.updateSensors({
    sampledAtS: 1,
    readings: [
      { id: 'front-center', distanceM: 0.2, obstacleId: 'near', band: 'red' },
      { id: 'front-left', distanceM: 0.3, obstacleId: 'latched', band: 'stop' },
    ],
  });
  expect(element.querySelector<HTMLElement>('#proximity')!.className).toContain('sensor-stop');
  hud.dispose();
});

it('hides the silhouette while sensors are off and restores it when back on', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  const node = element.querySelector<HTMLElement>('#proximity')!;
  hud.updateSensors({
    sampledAtS: 1,
    readings: [{ id: 'front-center', distanceM: 0.55, obstacleId: 'wall', band: 'red' }],
  });
  hud.updateSettings({ ...context.settings, sensors: false });
  expect(node.hidden).toBe(true);
  expect(element.querySelector('#sensor-announcement')!.textContent).toBe('');
  hud.updateSensors({
    sampledAtS: 2,
    readings: [{ id: 'front-center', distanceM: 0.5, obstacleId: 'wall', band: 'red' }],
  });
  expect(node.hidden).toBe(true);
  hud.updateSettings({ ...context.settings, sensors: true });
  expect(node.hidden).toBe(false);
  expect(node.textContent).toBe('0.5m');
  hud.dispose();
});

it('announces sensor severity and direction changes without repeating distance samples', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    const update = (distanceM: number, id: 'front-center' | 'front-left' = 'front-center') =>
      hud.updateSensors({ sampledAtS: 1, readings: [{ id, distanceM, obstacleId: 'wall', band: 'red' }] });
    update(0.55);
    const announcement = element.querySelector<HTMLElement>('#sensor-announcement')!;
    expect(announcement?.getAttribute('aria-live')).toBe('polite');
    expect(announcement?.textContent).toContain('ĐỎ');
    const original = announcement.firstChild;
    update(0.54);
    expect(announcement.firstChild).toBe(original);
    update(0.53, 'front-left');
    expect(announcement.firstChild).not.toBe(original);
    hud.updateSensors(null);
    expect(announcement.textContent).toBe('');
    hud.dispose();
});

it('keeps the sensor reminder out of the HUD', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  hud.updateSensors({
    sampledAtS: 1,
    readings: [{ id: 'front-center', distanceM: 1.8, obstacleId: 'barrier', band: 'green' }],
  });
  expect(element.querySelector('#hud')!.textContent).not.toContain('bỏ sót');
  expect(element.querySelector('.sensor-guidance')).toBeNull();
  hud.dispose();
});


it('lights the headlight and wiper lamps and shows the weather hint', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  const telemetry: VehicleTelemetry = {
    simulationTimeS: 1, vehicleId: 'sedan',
    pose: { positionM: [0, 0.52, 4], rotation: [0, 0, 0, 1] },
    headingRad: 0, signedSpeedMps: 0, totalSpeedMps: 0, angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'P',
    parkingBrake: true, headlights: true, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 0,
  };
  hud.update(telemetry, 'keyboard');
  expect(element.querySelector<HTMLElement>('[data-lamp="headlights"]')?.dataset.on).toBe('true');
  expect(element.querySelector<HTMLElement>('[data-lamp="wipers"]')?.dataset.on).toBe('false');
  const hint = element.querySelector<HTMLElement>('.weather-hint')!;
  expect(hint.hidden).toBe(true);
  hud.updateWeatherHint('wipersHint');
  expect(hint.hidden).toBe(false);
  expect(hint.textContent).toBe('Trời mưa: bật gạt mưa (K)');
  hud.updateWeatherHint(null);
  expect(hint.hidden).toBe(true);
  hud.dispose();
});

it('keeps the weather hint out of the telemetry panel so showing it moves nothing', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  const hint = element.querySelector<HTMLElement>('#weather-hint')!;
  expect(hint.hidden).toBe(true);
  expect(hint.getAttribute('role')).toBe('status');
  expect(element.querySelector('#telemetry')!.contains(hint)).toBe(false);
  expect(hint.parentElement!.firstElementChild).toBe(hint);
  hud.updateWeatherHint('headlightsHint');
  expect(hint.hidden).toBe(false);
  expect(element.querySelector('#telemetry')!.textContent).toBe('');
  hud.dispose();
});

const NO_BUTTONS: SwitchBinding = {
  seatbelt: null, hazard: null, ignition: null, acknowledge: null, cameraView: null, camera360: null,
  reversingCamera: null, trajectory: null, sensors: null, chord: true, viewChord: true, reversingChord: true,
};
const gamepadContext = (over: Partial<DeviceContext> = {}): DeviceContext => ({
  ...DEFAULT_DEVICE_CONTEXT, source: 'gamepad', kind: 'gamepad', ...over,
});
afterEach(() => setDeviceContext(DEFAULT_DEVICE_CONTEXT));

it('words the weather hint for the device in use', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  const hint = element.querySelector<HTMLElement>('.weather-hint')!;
  setDeviceContext(gamepadContext({ lamps: { headlights: 10, wipers: null, holdForWipers: true } }));
  hud.updateWeatherHint('headlightsHint');
  expect(hint.textContent).toBe('Trời tối hoặc sương mù: bật đèn pha (L3)');
  hud.updateWeatherHint('wipersHint');
  expect(hint.textContent).toBe('Trời mưa: bật gạt mưa (giữ L3)');
  // Switching device rewords the hint already showing.
  setDeviceContext(DEFAULT_DEVICE_CONTEXT);
  expect(hint.textContent).toBe('Trời mưa: bật gạt mưa (K)');
  hud.dispose();
});

it('names the keyboard key when L3 is not the lamp button', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  const hint = element.querySelector<HTMLElement>('.weather-hint')!;
  // No lamp button resolved (wheel, claimed or rebound L3).
  setDeviceContext(gamepadContext({ lamps: { headlights: null, wipers: null, holdForWipers: false } }));
  hud.updateWeatherHint('headlightsHint');
  expect(hint.textContent).toBe('Trời tối hoặc sương mù: bật đèn pha (L (bàn phím))');
  hud.updateWeatherHint('wipersHint');
  expect(hint.textContent).toBe('Trời mưa: bật gạt mưa (K (bàn phím))');
  // Headlights on L3 with a separate wipers button: the wipers hint names that button.
  setDeviceContext(gamepadContext({ lamps: { headlights: 10, wipers: 3, holdForWipers: false } }));
  expect(hint.textContent).toBe('Trời mưa: bật gạt mưa (nút 3)');
  hud.updateWeatherHint('headlightsHint');
  expect(hint.textContent).toBe('Trời tối hoặc sương mù: bật đèn pha (L3)');
  hud.dispose();
});

it('shows separate gas and brake bars from pedal telemetry', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  const base: VehicleTelemetry = {
    simulationTimeS: 1, vehicleId: 'sedan',
    pose: { positionM: [0, 0.52, 4], rotation: [0, 0, 0, 1] },
    headingRad: 0, signedSpeedMps: 0, totalSpeedMps: 0, angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'D',
    parkingBrake: false, headlights: false, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 0.4, throttle: 0.7,
  };
  hud.update(base, 'gamepad');
  const meter = (name: string) => element.querySelector<HTMLMeterElement>(`meter[data-telemetry="${name}"]`)!;
  expect(meter('throttle').value).toBeCloseTo(0.7);
  expect(meter('brake').value).toBeCloseTo(0.4);
  expect(meter('throttle').getAttribute('aria-label')).toBe(messages.throttle);
  expect(meter('brake').getAttribute('aria-label')).toBe(messages.brake);
  for (const name of ['throttle', 'brake']) {
    const row = element.querySelector<HTMLElement>(`[data-pedal="${name}"]`)!;
    expect(row.querySelector('svg.hud-icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(row.querySelector('.pedal-label')).toBeNull();
    expect(row.textContent).toBe('');
  }
  hud.update({ ...base, throttle: undefined }, 'keyboard');
  expect(meter('throttle').value).toBe(0);
  hud.update(null, 'keyboard');
  expect(meter('brake').value).toBe(0);
  hud.dispose();
});

it('labels the gear by stick position', () => {
  const base = { gear: 'D' } as VehicleTelemetry;
  expect(gearLabel({ ...base, shifter: { row: 3, seated: true } })).toBe('D');
  expect(gearLabel({ ...base, gear: 'N', shifter: { row: 1, seated: false } })).toBe('R…');
  expect(gearLabel(base)).toBe('D');
});

it('shows the transit label while the stick is between gates', () => {
  const element = root();
  const hud = mountHud(element, vi.fn());
  hud.update({
    simulationTimeS: 1, vehicleId: 'sedan',
    pose: { positionM: [0, 0.52, 4], rotation: [0, 0, 0, 1] },
    headingRad: 0, signedSpeedMps: 0, totalSpeedMps: 0, angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'N',
    shifter: { row: 3, seated: false },
    parkingBrake: false, headlights: false, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 0.5,
  }, 'keyboard');
  expect(element.querySelector('[data-telemetry="gear"]')?.textContent).toBe('D…');
  hud.dispose();
});

describe('batch 06 HUD corners', () => {
  const telemetry: VehicleTelemetry = {
    simulationTimeS: 1, vehicleId: 'sedan',
    pose: { positionM: [0, 0.52, 4], rotation: [0, 0, 0, 1] },
    headingRad: 0, signedSpeedMps: 0.83, totalSpeedMps: 0.83, angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'R',
    parkingBrake: false, headlights: false, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'right', brake: 0.25,
  };

  it('hud groups panels into corners', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    const hudNode = element.querySelector('#hud')!;
    const corner = (id: string) => element.querySelector(`#${id}`)!.parentElement!;
    for (const [id, name] of [
      ['lesson-strip', 'tl'], ['observation-checklist', 'tl'],
      ['weather-hint', 'bl'], ['proximity', 'bl'], ['telemetry', 'bl'],
    ] as const) {
      expect(corner(id).classList.contains(`hud-corner--${name}`), id).toBe(true);
      expect(corner(id).parentElement).toBe(hudNode);
    }
    // Read in the order they stand in: the hint on top, then the speed panel and the sensors on its right.
    expect([...element.querySelector('.hud-corner--bl')!.children].map((child) => child.id))
      .toEqual(['weather-hint', 'telemetry', 'proximity']);
    expect(corner('status-message')).toBe(hudNode);
    expect(corner('sensor-announcement')).toBe(hudNode);
    expect(corner('session-controls')).toBe(element);
    expect([...hudNode.children].map((child) => child.id || child.className)).toEqual([
      'hud-corner hud-corner--tl', 'hud-corner hud-corner--bl',
      'status-message', 'sensor-announcement', 'lesson-announcement',
    ]);
    hud.dispose();
  });

  it('step card and checklist name the controls of the device and follow a device change', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    hud.updateLesson({ stageId: 1, stepIndex: 0, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
    expect(coach.querySelector('p.step-instruction')?.textContent).toContain('Thắt dây an toàn (B)');
    expect(coach.querySelector('.step-item-label')?.textContent).toBe('Thắt dây an toàn (B)');
    setDeviceContext(gamepadContext());
    expect(coach.querySelector('p.step-instruction')?.textContent).toContain('Thắt dây an toàn (R3 + D-pad Trái)');
    expect(coach.querySelector('.step-item-label')?.textContent).toBe('Thắt dây an toàn (R3 + D-pad Trái)');
    expect(coach.querySelector('.hud-hint kbd.keycap')?.textContent).toBe('View');
    setDeviceContext(DEFAULT_DEVICE_CONTEXT);
    expect(coach.querySelector('.step-item-label')?.textContent).toBe('Thắt dây an toàn (B)');
    hud.dispose();
  });

  it('free-drive pause keycap follows a device change', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    hud.updateLesson(null);
    expect(coach.querySelector('kbd.keycap')?.textContent).toBe('Escape');
    setDeviceContext(gamepadContext());
    expect(coach.querySelector('kbd.keycap')?.textContent).toBe('View');
    setDeviceContext(DEFAULT_DEVICE_CONTEXT);
    expect(coach.querySelector('kbd.keycap')?.textContent).toBe('Escape');
    hud.dispose();
  });

  it('acknowledge hint names the control of a gamepad and of a wheel (#141)', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    setDeviceContext(gamepadContext());
    hud.updateLesson({ stageId: 2, stepIndex: 1, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
    expect(element.querySelector('.step-acknowledge')?.textContent)
      .toBe('Khi xe đã dừng hẳn, nhấn R3 + D-pad Xuống để xác nhận bước này.');
    setDeviceContext(gamepadContext({ kind: 'wheel', switches: { ...NO_BUTTONS, chord: false, viewChord: false } }));
    expect(element.querySelector('.step-acknowledge')?.textContent)
      .toBe('Khi xe đã dừng hẳn, nhấn F (bàn phím) để xác nhận bước này.');
    setDeviceContext(gamepadContext({ kind: 'wheel', switches: { ...NO_BUTTONS, chord: false, acknowledge: 8 } }));
    expect(element.querySelector('.step-acknowledge')?.textContent)
      .toBe('Khi xe đã dừng hẳn, nhấn nút 8 để xác nhận bước này.');
    hud.dispose();
  });

  it('mirror messages name the calibrated mirror button', () => {
    const calibration = { ...calibrationForProfile('xbox-series-x', 'xbox'), mirrorButton: 5 };
    const ctx = gamepadContext({ calibration });
    expect(formatControls(messages.mirrorAdjustLeft, ctx)).toContain('nhấn nút 5 để chuyển gương');
    expect(formatControls(messages.mirrorAdjustLeft, DEFAULT_DEVICE_CONTEXT)).toContain('nhấn M để chuyển gương');
  });

  it('lesson step card shows the current step', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    hud.updateLesson(null);
    expect(coach.querySelector('.live-dot')?.getAttribute('aria-hidden')).toBe('true');
    expect(coach.textContent).toContain(messages.previewBadge);
    expect(coach.querySelector('kbd.keycap')?.textContent).toBe('Escape');
    expect(coach.textContent).toContain(messages.pauseHintShort);

    hud.updateLesson({ stageId: 1, stepIndex: 1, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
    const total = scenarios[1].steps.length;
    expect(coach.querySelector('p.step-eyebrow')?.textContent).toBe(`Thao tác 2 / ${total}`);
    expect(coach.querySelector('.step-segments')).toBeNull();
    expect(coach.querySelector('p.step-instruction')?.textContent)
      .toBe(formatControls(messages[scenarios[1].steps[1].instructionKey]));
    expect(coach.textContent).toContain(messages.pauseHintShort);
    hud.dispose();
  });

  const lessonTelemetry = (overrides: Partial<VehicleTelemetry> = {}): VehicleTelemetry => ({
    simulationTimeS: 1, vehicleId: 'sedan',
    pose: { positionM: [0, 0.52, 0], rotation: [0, 0, 0, 1] },
    headingRad: 0, signedSpeedMps: 0, totalSpeedMps: 0, angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'P',
    parkingBrake: true, headlights: false, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 1,
    ...overrides,
  });
  const stage2Step2 = { stageId: 2, stepIndex: 2, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] } as const;

  it('lesson card lists every step with live sub-items', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    hud.updateLesson(stage2Step2);
    hud.update(lessonTelemetry({ gear: 'R', parkingBrake: true }), 'keyboard');
    expect(coach.querySelector('p.step-eyebrow')?.textContent).toBe('Thao tác 3 / 4');
    const rows = [...coach.querySelectorAll<HTMLElement>('ol.step-list > li.step-row')];
    expect(rows.map((row) => row.dataset.state)).toEqual(['done', 'done', 'current', 'upcoming']);
    expect(rows[0].querySelector('.step-title')?.textContent).toBe(messages.stepTitleApproachStart);
    expect(rows[0].querySelector('.sr-only')?.textContent).toBe(messages.checklistStateDone);
    expect(rows[2].querySelector('.sr-only')?.textContent).toBe(messages.checklistStateCurrent);
    expect(rows[3].querySelector('.sr-only')).toBeNull();
    expect(rows[2].querySelector('p.step-instruction')?.textContent).toBe(messages.lessonConfirmSurroundings);
    expect(rows[0].querySelector('p.step-instruction')).toBeNull();
    const items = [...rows[2].querySelectorAll<HTMLElement>('ul.step-items > li.step-item')];
    expect(items.map((item) => [item.querySelector('.step-item-label')?.textContent, item.dataset.done]))
      .toEqual([[messages.checkItemGearR, 'true'], [messages.checkItemBrakeOff, 'false']]);
    expect(coach.querySelectorAll('button, [tabindex]')).toHaveLength(0);
    hud.dispose();
  });

  it('ticks update when telemetry changes', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    hud.updateLesson(stage2Step2);
    hud.update(lessonTelemetry({ gear: 'R', parkingBrake: true }), 'keyboard');
    hud.update(lessonTelemetry({ gear: 'R', parkingBrake: false }), 'keyboard');
    const done = [...coach.querySelectorAll<HTMLElement>('li.step-item')].map((item) => item.dataset.done);
    expect(done).toEqual(['true', 'true']);
    hud.dispose();
  });

  it('coach DOM is reused when ticks do not change', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    hud.updateLesson(stage2Step2);
    hud.update(lessonTelemetry({ gear: 'R' }), 'keyboard');
    const list = coach.querySelector('ol.step-list');
    hud.update(lessonTelemetry({ gear: 'R', totalSpeedMps: 1, pose: { positionM: [1, 0.52, 2], rotation: [0, 0, 0, 1] } }), 'keyboard');
    expect(coach.querySelector('ol.step-list')).toBe(list);
    hud.dispose();
  });

  it('on-request lessons show titles and ticks only', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    hud.updateLesson({ stageId: 9, stepIndex: 1, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
    hud.update(lessonTelemetry(), 'keyboard');
    expect(coach.querySelectorAll('li.step-row')).toHaveLength(scenarios[9].steps.length);
    expect(coach.querySelector('p.step-instruction')).toBeNull();
    expect(coach.querySelector('ul.step-items')).toBeNull();
    hud.dispose();
  });

  it('lesson card keeps the all-done list after the last step', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    const total = scenarios[2].steps.length;
    hud.updateLesson({ stageId: 2, stepIndex: total, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
    hud.update(lessonTelemetry(), 'keyboard');
    const rows = [...coach.querySelectorAll<HTMLElement>('li.step-row')];
    expect(rows.map((row) => row.dataset.state)).toEqual(Array<string>(total).fill('done'));
    expect(coach.querySelector('p.step-eyebrow')?.textContent).toBe(`Thao tác ${total} / ${total}`);
    hud.dispose();
  });

  describe('steering cue (#140)', () => {
    function mounted(stageId: StageId = 4) {
      const element = root();
      const hud = mountHud(element, vi.fn());
      hud.setSession('running');
      hud.updateLesson({
        stageId, stepIndex: scenarios[stageId].steps.length - 1, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [],
      });
      hud.update(lessonTelemetry(), 'keyboard');
      const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
      const block = () => coach.querySelector<HTMLElement>('.steering-cue')!;
      return { hud, coach, block, lines: () => [...block().children].map((node) => node.textContent) };
    }

    it('says what to do and what to watch for, and is gone without a cue', () => {
      const { hud, block, lines } = mounted();
      expect(block().hidden).toBe(true);
      hud.updateSteeringCue({ action: 'full-right', go: null, watch: 'angle-kerb' });
      expect(block().hidden).toBe(false);
      expect(lines()).toEqual([messages.cueFullRight, messages.cueWatchAngleKerb]);
      hud.updateSteeringCue(null);
      expect(block().hidden).toBe(true);
      expect(lines()).toEqual([]);
      hud.dispose();
    });

    it('adds when and which way to drive off from a standstill', () => {
      const { hud, lines } = mounted();
      hud.updateSteeringCue({ action: 'full-right', go: 'R', watch: 'angle-kerb' });
      expect(lines()[0]).toBe('Đánh hết lái sang phải, rồi lùi khi phía sau trống');
      hud.updateSteeringCue({ action: 'full-right', go: 'D', watch: 'angle-kerb' });
      expect(lines()[0]).toBe('Đánh hết lái sang phải, rồi tiến khi phía trước trống');
      hud.dispose();
    });

    it('reads out only a new cue, once', () => {
      const { hud, coach, block } = mounted();
      expect(block().getAttribute('role')).toBe('status');
      expect(block().getAttribute('aria-live')).toBe('polite');
      expect(block().getAttribute('aria-atomic')).toBe('true');
      const list = coach.querySelector('ol.step-list');
      hud.updateSteeringCue({ action: 'straighten', go: null, watch: 'cross-kerb' });
      expect(coach.querySelector('ol.step-list')).toBe(list);
      const observer = new MutationObserver(() => undefined);
      observer.observe(coach, { subtree: true, childList: true, characterData: true, attributes: true });
      for (let time = 2; time < 20; time++) {
        hud.updateSteeringCue({ action: 'straighten', go: null, watch: 'cross-kerb' });
        hud.update(lessonTelemetry({ simulationTimeS: time }), 'keyboard');
      }
      expect(observer.takeRecords()).toEqual([]);
      observer.disconnect();
      hud.dispose();
    });

    it('has short words for every cue, and none names a control', () => {
      const texts = [...Object.values(CUE_ACTION_MESSAGES), ...Object.values(CUE_WATCH_MESSAGES), ...Object.values(CUE_GO_MESSAGES)]
        .map((key) => messages[key]);
      for (const text of texts) {
        expect(text).not.toMatch(/[{}]/);
        expect(text.length, text).toBeLessThanOrEqual(75);
      }
    });

    it('stands above the parking messages', () => {
      const { hud, coach } = mounted();
      hud.updateSteeringCue({ action: 'gear-d', go: null, watch: 'look-ahead' });
      hud.updateParkingHints(['kerb-far']);
      const order = [...coach.children].map((node) => node.className);
      expect(order.indexOf('steering-cue')).toBeGreaterThan(order.indexOf('step-list'));
      expect(order.indexOf('steering-cue')).toBeLessThan(order.indexOf('parking-hints'));
      hud.dispose();
    });
  });

  describe('parking hints (#139)', () => {
    const allDone = (stageId: StageId) => ({
      stageId, stepIndex: scenarios[stageId].steps.length, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [],
    });
    function mounted(stageId: StageId, stepIndex = scenarios[stageId].steps.length) {
      const element = root();
      const hud = mountHud(element, vi.fn());
      hud.setSession('running');
      hud.updateLesson({ ...allDone(stageId), stepIndex });
      hud.update(lessonTelemetry(), 'keyboard');
      const block = () => element.querySelector<HTMLElement>('#lesson-strip .parking-hints')!;
      return {
        hud, block, coach: element.querySelector<HTMLElement>('#lesson-strip')!,
        texts: () => [...block().querySelectorAll('p.parking-hint')].map((node) => node.textContent),
      };
    }

    it('shows them in every lesson, during the last step and after every step is ticked', () => {
      for (const stageId of STAGE_IDS) {
        for (const stepIndex of [scenarios[stageId].steps.length - 1, scenarios[stageId].steps.length]) {
          const { hud, texts, block } = mounted(stageId, stepIndex);
          expect(block().hidden).toBe(true);
          hud.updateParkingHints(['left-near-line', 'crooked']);
          expect(block().hidden, `lesson ${stageId}`).toBe(false);
          expect(texts(), `lesson ${stageId}`).toEqual([messages.parkingLeftNearLine, messages.parkingCrooked]);
          hud.updateParkingHints([]);
          expect(block().hidden).toBe(true);
          expect(texts()).toEqual([]);
          hud.dispose();
        }
      }
    });

    it('reads out only the hints when only they change, and nothing when nothing changes', async () => {
      const { hud, block, coach } = mounted(4);
      expect(block().getAttribute('role')).toBe('status');
      expect(block().getAttribute('aria-live')).toBe('polite');
      const list = coach.querySelector('ol.step-list');
      hud.updateParkingHints(['kerb-far']);
      expect(coach.querySelector('ol.step-list')).toBe(list);
      const changes = vi.fn();
      const observer = new MutationObserver(changes);
      observer.observe(coach, { subtree: true, childList: true, characterData: true, attributes: true });
      for (let time = 2; time < 20; time++) {
        hud.updateParkingHints(['kerb-far']);
        hud.update(lessonTelemetry({ simulationTimeS: time }), 'keyboard');
      }
      expect(observer.takeRecords()).toEqual([]);
      observer.disconnect();
      hud.dispose();
    });

    it('sets the hold-still message apart from the problems', () => {
      const { hud, block, texts } = mounted(1);
      hud.updateParkingHints(['crooked']);
      expect(block().dataset.state).toBe('fix');
      hud.updateParkingHints(['hold']);
      expect(block().dataset.state).toBe('hold');
      expect(texts()).toEqual([messages.parkingHold]);
      hud.dispose();
    });

    it('names the engine key of the device in use', () => {
      const { hud, texts } = mounted(1);
      hud.updateParkingHints(['engine-off']);
      expect(texts()).toEqual(['Tắt động cơ (I)']);
      setDeviceContext(gamepadContext());
      expect(texts()).toEqual(['Tắt động cơ (R3 + D-pad Phải)']);
      setDeviceContext(DEFAULT_DEVICE_CONTEXT);
      hud.dispose();
    });

    it('drops them with the lesson', () => {
      const { hud, coach } = mounted(1);
      hud.updateParkingHints(['crooked']);
      hud.updateLesson(null);
      expect(coach.querySelector('.parking-hint')).toBeNull();
      hud.dispose();
    });
  });

  it('lesson checklist tolerates missing telemetry', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.setSession('running');
    const coach = element.querySelector<HTMLElement>('#lesson-strip')!;
    expect(() => {
      hud.updateLesson({ stageId: 1, stepIndex: 1, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
      hud.update(null, 'keyboard');
    }).not.toThrow();
    const rows = [...coach.querySelectorAll<HTMLElement>('li.step-row')];
    expect(rows[1].dataset.state).toBe('current');
    expect([...coach.querySelectorAll<HTMLElement>('li.step-item')].every((item) => item.dataset.done === 'false'))
      .toBe(true);
    hud.dispose();
  });

  it('checklist chips show progress', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.updateObservation({
      moment: 'reverse', side: null,
      required: ['mirror-rear', 'mirror-left', 'shoulder-left'], done: ['mirror-left'],
    }, 'full');
    const node = element.querySelector<HTMLElement>('#observation-checklist')!;
    const count = node.querySelector<HTMLElement>('.obs-count')!;
    expect(count.dataset.count).toBe('1 / 3');
    expect(count.getAttribute('aria-hidden')).toBe('true');
    const chips = [...node.querySelectorAll<HTMLElement>('span.obs-chip')];
    expect(chips).toHaveLength(3);
    expect(node.querySelectorAll('.obs-chip[data-done="true"]')).toHaveLength(1);
    expect(chips[1].dataset.done).toBe('true');
    expect(chips[1].textContent).toContain('✓');
    expect(chips[0].textContent).not.toContain('✓');
    expect(chips[0].textContent).toContain(messages.observationMirrorRear);
    hud.dispose();
  });

  it('telemetry gear rack lights the seated gear', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.update(telemetry, 'keyboard');
    const node = element.querySelector<HTMLElement>('#telemetry')!;
    const rack = node.querySelector<HTMLElement>('div.gear-rack')!;
    expect(rack.getAttribute('aria-hidden')).toBe('true');
    const active = () => [...rack.querySelectorAll<HTMLElement>('[data-active="true"]')]
      .map((cell) => cell.dataset.gear);
    expect([...rack.querySelectorAll<HTMLElement>('[data-gear]')].map((cell) => cell.dataset.gear))
      .toEqual(['P', 'R', 'N', 'D']);
    expect(active()).toEqual(['R']);
    expect(node.querySelector('[data-telemetry="speed"]')?.textContent).toBe('3 km/h');
    expect(node.querySelector('[data-telemetry="gear"]')?.textContent).toBe('R');
    const brake = node.querySelector<HTMLElement>('[data-telemetry="parking-brake"]')!;
    expect(brake.textContent).toBe('');
    expect(brake.querySelector('svg.hud-icon')).not.toBeNull();
    expect(brake.getAttribute('role')).toBe('img');
    expect(brake.getAttribute('aria-label')).toBe('Phanh tay: Tắt');
    expect(brake.title).toBe('Phanh tay: Tắt');
    expect(brake.dataset.on).toBe('false');
    hud.update({ ...telemetry, parkingBrake: true }, 'keyboard');
    expect(brake.getAttribute('aria-label')).toBe('Phanh tay: Bật');
    expect(brake.dataset.on).toBe('true');
    hud.update(telemetry, 'keyboard');
    // The arrow lamps say it all: no text names the signal (#116).
    expect(node.querySelector('[data-telemetry="indicator"]')).toBeNull();
    expect(node.textContent).not.toMatch(/xi.nhan/i);
    expect(node.querySelector('[data-telemetry="brake"]')?.tagName).toBe('METER');
    expect(node.querySelector('[data-lamp="right"]')?.getAttribute('data-on')).toBe('true');
    expect(node.querySelector('[data-lamp="left"]')?.getAttribute('data-on')).toBe('false');
    hud.update({ ...telemetry, gear: 'N', shifter: { row: 3, seated: false } }, 'keyboard');
    expect(active()).toEqual([]);
    expect(node.querySelector('[data-telemetry="gear"]')?.textContent).toBe('D…');
    hud.update(null, 'keyboard');
    expect(node.hidden).toBe(true);
    expect(node.textContent).toBe('');
    hud.dispose();
  });

  it('sensor card lights the arc zone of the warning', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.updateSensors({
      sampledAtS: 1,
      readings: [
        { id: 'front-left', distanceM: 0.5, obstacleId: 'wall', band: 'red' },
        { id: 'front-right-outer', distanceM: 1.5, obstacleId: 'cone', band: 'green' },
        { id: 'rear-center', distanceM: null, obstacleId: null, band: 'clear' },
      ],
    });
    const node = element.querySelector<HTMLElement>('#proximity')!;
    const bands = (end: string) => Object.fromEntries(
      [...node.querySelectorAll<SVGPathElement>(`svg.sensor-car g[data-end="${end}"] path[data-zone]`)]
        .map((path) => [path.dataset.zone, path.dataset.band]));
    expect(bands('front')).toEqual({
      'left-outer': 'clear', left: 'red', center: 'clear', right: 'clear', 'right-outer': 'clear',
    });
    expect(Object.values(bands('rear')).every((band) => band === 'clear')).toBe(true);
    expect(node.className).toBe('proximity-warning sensor-red');
    hud.updateSensors(null);
    expect(node.hidden).toBe(true);
    expect(node.textContent).toBe('');
    expect(Object.values(bands('front')).every((band) => band === 'clear')).toBe(true);
    hud.dispose();
  });

  it('HUD full-screen chip follows fullscreenchange', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    hud.updateSettings(context.settings);
    const chip = element.querySelector<HTMLElement>('[data-quick-setting="fullscreen"]')!;
    expect(chip.dataset.active).toBe('false');
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.body });
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(chip.dataset.active).toBe('true');
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => null });
    document.dispatchEvent(new Event('fullscreenchange'));
    expect(chip.dataset.active).toBe('false');
    hud.dispose();
  });

  it('HUD quick-settings strip follows updateSettings', () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    const session = element.querySelector<HTMLElement>('#session-controls')!;
    expect(session.querySelector('.quick-settings')).toBeNull();
    hud.updateSettings(context.settings);
    const strip = session.querySelector<HTMLElement>('.quick-settings')!;
    expect(strip.getAttribute('aria-hidden')).toBe('true');
    expect(strip.querySelector('button')).toBeNull();
    const overhead = () => strip.querySelector<HTMLElement>('[data-quick-setting="overhead"]')!.dataset.active;
    expect(overhead()).toBe('false');
    expect(session.querySelectorAll('button')).toHaveLength(0);
    hud.updateSettings({ ...context.settings, overhead: true });
    expect(session.querySelectorAll('.quick-settings')).toHaveLength(1);
    expect(session.querySelector('.quick-settings')).toBe(strip);
    expect(overhead()).toBe('true');
    expect(element.querySelector('#hud')?.getAttribute('data-overhead')).toBe('true');
    hud.dispose();
  });
});

it('view and graphics cards share one settings copy, so neither reverts the other', () => {
  const element = root();
  const action = vi.fn();
  const mounted = mountViewSettings(element, context.settings, 'view', action);
  const overhead = element.querySelector<HTMLInputElement>('#overhead-view')!;
  overhead.checked = true;
  overhead.dispatchEvent(new Event('change'));
  const preset = element.querySelector<HTMLSelectElement>('#graphics-preset')!;
  preset.value = 'performance';
  preset.dispatchEvent(new Event('change'));
  const afterPreset = action.mock.lastCall![0].settings;
  expect(afterPreset.overhead).toBe(true);
  expect(afterPreset.preset).toBe('performance');
  const trajectory = element.querySelector<HTMLInputElement>('#trajectory-view')!;
  trajectory.checked = true;
  trajectory.dispatchEvent(new Event('change'));
  expect(action.mock.lastCall![0].settings).toMatchObject({ overhead: true, trajectory: true, preset: 'performance' });
  mounted.dispose();
});

it('switches the reversing camera beside the 360° one, off for a save that does not mention it (#164)', () => {
  const element = root();
  const action = vi.fn();
  const mounted = mountViewSettings(element, context.settings, 'view', action);
  const camera = element.querySelector<HTMLInputElement>('#reversing-camera')!;
  const switches = [...element.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(({ id }) => id);
  expect(switches.indexOf('reversing-camera')).toBe(switches.indexOf('overhead-view') + 1);
  expect(camera.checked).toBe(false);
  expect(camera.labels?.[0]?.textContent).toBe(messages.reversingCameraView);
  camera.checked = true;
  camera.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings', settings: { ...context.settings, reversingCamera: true },
  });
  mounted.dispose();
});

it('switches the steering cues, on for a save that does not mention them (#140)', () => {
  const element = root();
  const action = vi.fn();
  const mounted = mountViewSettings(element, context.settings, 'view', action);
  const cues = element.querySelector<HTMLInputElement>('#steering-cues')!;
  expect(cues.checked).toBe(true);
  expect(cues.labels?.[0]?.textContent).toBe(messages.steeringCues);
  cues.checked = false;
  cues.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings', settings: { ...context.settings, steeringCues: false },
  });
  mounted.dispose();
});

it('keeps moved settings labeled and preserves edits across view and audio tabs', () => {
  const element = root();
  const action = vi.fn();
  const unmountView = mountViewSettings(element, context.settings, 'view', action);
  const controls = element.querySelector<HTMLElement>('#view-controls')!;
  expect(controls.getAttribute('role')).toBe('group');
  expect(controls.hidden).toBe(false);

  const mode = element.querySelector<HTMLSelectElement>('#camera-mode')!;
  expect(element.querySelector('label[for="camera-mode"]')?.textContent).not.toBe('');
  mode.value = 'chase';
  mode.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings', settings: { ...context.settings, cameraMode: 'chase' },
  });

  const overhead = element.querySelector<HTMLInputElement>('#overhead-view')!;
  overhead.checked = true;
  overhead.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings', settings: { ...context.settings, cameraMode: 'chase', overhead: true },
  });

  const trajectory = element.querySelector<HTMLInputElement>('#trajectory-view')!;
  trajectory.checked = true;
  trajectory.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings',
    settings: { ...context.settings, cameraMode: 'chase', overhead: true, trajectory: true },
  });

  const fov = element.querySelector<HTMLInputElement>('#driver-fov')!;
  fov.value = '75';
  fov.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings',
    settings: { ...context.settings, cameraMode: 'chase', overhead: true, trajectory: true, driverFovDeg: 75 },
  });

  element.querySelector<HTMLButtonElement>('#recenter-view')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'recenter-view' });
  element.querySelector<HTMLButtonElement>('#reset-mirrors')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'reset-mirrors' });
  unmountView.dispose();
  const unmountAudio = mountViewSettings(element, { ...context.settings, cameraMode: 'chase',
    overhead: true, trajectory: true, driverFovDeg: 75 }, 'audio', action);
  const volume = element.querySelector<HTMLInputElement>('#volume')!;
  volume.value = '0.25';
  volume.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings',
    settings: { ...context.settings, cameraMode: 'chase', overhead: true, trajectory: true,
      driverFovDeg: 75, volume: 0.25 },
  });

  const muted = element.querySelector<HTMLInputElement>('#mute-audio')!;
  muted.checked = true;
  muted.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings',
    settings: { ...context.settings, cameraMode: 'chase', overhead: true, trajectory: true,
      driverFovDeg: 75, volume: 0.25, muted: true },
  });

  expect(element.querySelector('label[for="volume"]')?.textContent).toBe(messages.masterVolume);
  expect(element.querySelector('label[for="mute-audio"]')?.textContent).toBe(messages.muteAll);
  const driving = element.querySelector<HTMLInputElement>('#driving-volume')!;
  expect(driving.valueAsNumber).toBe(0.6);
  expect(element.querySelector('label[for="driving-volume"]')?.textContent)
    .toBe(messages.drivingSoundsVolume);
  driving.value = '0.3';
  driving.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings',
    settings: { ...context.settings, cameraMode: 'chase', overhead: true, trajectory: true,
      driverFovDeg: 75, volume: 0.25, muted: true, drivingVolume: 0.3 },
  });
  const rumble = element.querySelector<HTMLInputElement>('#rumble-enabled')!;
  const intensity = element.querySelector<HTMLInputElement>('#rumble-intensity')!;
  expect(rumble.checked).toBe(true);
  expect(intensity.valueAsNumber).toBe(0.7);
  expect(intensity.disabled).toBe(false);
  expect(element.querySelector('label[for="rumble-enabled"]')?.textContent).toBe(messages.controllerRumble);
  expect(element.querySelector('label[for="rumble-intensity"]')?.textContent).toBe(messages.rumbleIntensity);
  expect(element.querySelector('#rumble-note')?.textContent).toBe(messages.rumbleNote);
  intensity.value = '0.4';
  intensity.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings',
    settings: expect.objectContaining({ drivingVolume: 0.3, rumbleIntensity: 0.4 }),
  });
  rumble.checked = false;
  rumble.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings',
    settings: expect.objectContaining({ rumbleIntensity: 0.4, rumbleEnabled: false }),
  });
  expect(intensity.disabled).toBe(true);
  rumble.checked = true;
  rumble.dispatchEvent(new Event('change'));
  expect(intensity.disabled).toBe(false);
  unmountAudio.dispose();
  const offAudio = mountViewSettings(element, { ...context.settings, rumbleEnabled: false }, 'audio', action);
  expect(element.querySelector<HTMLInputElement>('#rumble-intensity')!.disabled).toBe(true);
  offAudio.dispose();
  expect(element.children.length).toBe(0);
});

it('shows all graphics controls together, applies presets, and marks manual edits custom', () => {
  const element = root();
  const action = vi.fn();
  mountViewSettings(element, context.settings, 'view', action);

  const ids = [
    'graphics-preset',
    'resolution-scale',
    'frame-rate-cap',
    'anti-aliasing',
    'mirror-quality',
    'overhead-quality',
  ];
  for (const id of ids) {
    expect(element.querySelector(`#${id}`)).not.toBeNull();
    expect(element.querySelector(`label[for="${id}"]`)?.textContent).not.toBe('');
  }
  expect(element.querySelector('#graphics-benchmark-root')).not.toBeNull();

  const preset = element.querySelector<HTMLSelectElement>('#graphics-preset')!;
  const scale = element.querySelector<HTMLSelectElement>('#resolution-scale')!;
  const cap = element.querySelector<HTMLSelectElement>('#frame-rate-cap')!;
  const antialias = element.querySelector<HTMLInputElement>('#anti-aliasing')!;
  const mirror = element.querySelector<HTMLSelectElement>('#mirror-quality')!;
  const overhead = element.querySelector<HTMLSelectElement>('#overhead-quality')!;
  expect(preset.value).toBe('high');
  expect(scale.value).toBe('1');
  expect(cap.value).toBe('display');
  expect(antialias.checked).toBe(true);
  expect(mirror.value).toBe('high');
  expect(overhead.value).toBe('high');

  preset.value = 'balanced';
  preset.dispatchEvent(new Event('change'));
  const balanced = {
    ...context.settings,
    preset: 'balanced',
    resolutionScale: 0.75,
    frameRateCap: 60,
    mirrorQuality: 'low',
    overheadQuality: 'low',
  } as const;
  expect(action).toHaveBeenLastCalledWith({ type: 'update-settings', settings: balanced });
  expect(scale.value).toBe('0.75');
  expect(cap.value).toBe('60');
  expect(antialias.checked).toBe(true);
  expect(mirror.value).toBe('low');
  expect(overhead.value).toBe('low');

  scale.value = '1';
  scale.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'update-settings',
    settings: { ...balanced, preset: 'custom', resolutionScale: 1 },
  });
  expect(preset.value).toBe('custom');
});

it('locks learner graphics controls during a benchmark suite', () => {
  const element = root();
  const mounted = mountViewSettings(element, context.settings, 'view', vi.fn());
  const ids = [
    'graphics-preset',
    'resolution-scale',
    'frame-rate-cap',
    'anti-aliasing',
    'mirror-quality',
    'overhead-quality',
    'graphics-benchmark-toggle',
  ];

  mounted.setGraphicsDisabled(true);
  for (const id of ids) {
    expect(element.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)?.disabled)
      .toBe(true);
  }
  mounted.setGraphicsDisabled(false);
  for (const id of ids) {
    expect(element.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)?.disabled)
      .toBe(false);
  }
  mounted.dispose();
});

it('shows the optional benchmark only after the learner opens it', async () => {
  const element = root();
  const state = { kind: 'menu' } as const;
  const view: ShellView = {
    state, preview: 'closed',
    overlay: { kind: 'settings', tab: 'view', returnTo: { kind: 'menu' } },
  };
  const unmount = mountScreen(element, state, context, vi.fn(), view, undefined, () => context.settings);
  const toggle = element.querySelector<HTMLButtonElement>('#graphics-benchmark-toggle');
  const benchmarkRoot = element.querySelector<HTMLElement>('#graphics-benchmark-root');
  expect(toggle?.textContent).toBe(messages.graphicsBenchmarkTitle);
  expect(benchmarkRoot?.hidden).toBe(true);

  toggle?.click();
  expect(benchmarkRoot?.hidden).toBe(false);
  await vi.waitFor(() => expect(benchmarkRoot?.querySelector('#benchmark-start')).not.toBeNull());
  expect(benchmarkRoot?.querySelector('#benchmark-start')).not.toBeNull();
  expect(benchmarkRoot?.querySelector<HTMLElement>('#benchmark-export')?.hidden).toBe(true);
  unmount();
});

it('disables graphics controls when the settings overlay returns to a paused preview', () => {
  const element = root();
  const action = vi.fn();
  const state = { kind: 'menu' } as const;
  const view: ShellView = {
    state,
    preview: 'paused',
    overlay: { kind: 'settings', tab: 'view', returnTo: { kind: 'paused' } },
  };
  mountScreen(element, state, context, action, view);
  const screen = element.querySelector('main')!;
  expect(screen.classList.contains('preview-paused')).toBe(true);
  expect(screen.classList.contains('app-popup')).toBe(true);

  for (const id of [
    'graphics-preset',
    'resolution-scale',
    'frame-rate-cap',
    'anti-aliasing',
    'mirror-quality',
    'overhead-quality',
    'graphics-benchmark-toggle',
  ]) {
    expect(element.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)?.disabled)
      .toBe(true);
  }
});

it('updates a stable coach without stealing driving focus or showing running settings', () => {
  const element = root();
  const focus = document.createElement('canvas');
  focus.tabIndex = 0;
  element.append(focus);
  const action = vi.fn();
  const hud = mountHud(element, action);
  focus.focus();
  const coach = element.querySelector('#lesson-strip');
  hud.setSession('running');
  hud.updateLesson({ stageId: 1, stepIndex: 1, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
  expect(element.querySelector('#lesson-strip')).toBe(coach);
  expect(coach?.textContent).toContain(messages.lessonApproachForward);
  expect(document.activeElement).toBe(focus);
  expect(element.querySelector('#camera-mode')).toBeNull();
  expect(action).not.toHaveBeenCalled();
  hud.dispose();
});

it('keeps calibration captures invalid until verified and cancels its polling without saving', () => {
  const element = root();
  let next = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const request = vi.spyOn(window, 'requestAnimationFrame')
    .mockImplementation((callback) => { frames.set(++next, callback); return next; });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { frames.delete(id); });
  const complete = vi.fn();
  const cancel = vi.fn();
  const unmount = mountCalibration(element, 0, () => [], complete, cancel);
  const save = [...element.querySelectorAll('button')].find((button) => button.textContent === 'Lưu hiệu chuẩn')!;
  expect(save.disabled).toBe(true);
  expect(element.querySelector('[role="alert"]')?.textContent).not.toBe('');
  element.querySelector('[role="dialog"]')!.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }),
  );
  expect(cancel).toHaveBeenCalledOnce();
  expect(complete).not.toHaveBeenCalled();
  unmount();
  expect(frames.size).toBe(0);
  expect(request).toHaveBeenCalled();
  vi.restoreAllMocks();
});

it('guides manual gamepad calibration one illustrated capture at a time in the seven-control order', () => {
  animationClock();
  const element = root();
  const previousFocus = document.createElement('button');
  document.body.append(previousFocus);
  previousFocus.focus();
  const pad = testGamepad();
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
  const expected = [
    ['steering-left', 'steering'],
    ['steering-center', 'steering'],
    ['steering-right', 'steering'],
    ['throttle-released', 'throttle'],
    ['throttle-pressed', 'throttle'],
    ['brake-released', 'brake'],
    ['brake-pressed', 'brake'],
  ] as const;
  const samples = [
    () => { pad.axes[0] = -1; },
    () => { pad.axes[0] = 0; },
    () => { pad.axes[0] = 1; },
    () => { pad.buttons[7]!.value = 0; },
    () => { pad.buttons[7]!.value = 1; },
    () => { pad.buttons[6]!.value = 0; },
    () => { pad.buttons[6]!.value = 1; },
  ];
  const kind = element.querySelector<HTMLSelectElement>('[data-illustration-kind]');
  expect(kind?.value).toBe('gamepad');
  kind!.value = 'wheel';
  kind!.dispatchEvent(new Event('change'));
  const wheelIllustration = element.querySelector('svg[role="img"]');
  expect(wheelIllustration?.getAttribute('data-controller-kind')).toBe('wheel');
  expect(wheelIllustration?.getAttribute('aria-label')).toContain('vô lăng');
  kind!.value = 'gamepad';
  kind!.dispatchEvent(new Event('change'));
  expect(element.querySelector('details')?.open).toBe(false);

  expected.forEach(([step, part], index) => {
    expect(element.querySelector('[data-calibration-step]')?.getAttribute('data-calibration-step'))
      .toBe(step);
    expect(element.querySelector('svg[role="img"]')?.getAttribute('data-highlighted-part')).toBe(part);
    expect(element.querySelector(`svg [data-part="${part}"][data-active="true"]`)).not.toBeNull();
    expect(element.querySelector('[data-capture-progress]')?.textContent)
      .toContain(`${index} / 7`);
    samples[index]!();
    const capture = element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!;
    if (index === expected.length - 1) capture.focus();
    capture.click();
    if (index === expected.length - 1) {
      // The optional button steps follow; saving is already possible.
      expect(document.activeElement).toBe(element.querySelector('[data-look-skip]'));
      expect([...element.querySelectorAll('button')]
        .find((button) => button.textContent === messages.saveCalibration)?.disabled).toBe(false);
    }
  });
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('7 / 7');
  expect(element.querySelector<HTMLButtonElement>('[data-calibration-capture]')?.hidden).toBe(true);
  expect(element.querySelector('[data-calibration-step]')?.getAttribute('data-calibration-step'))
    .toBe('signal-left');
  unmount();
  expect(document.activeElement).toBe(previousFocus);
  vi.restoreAllMocks();
});

describe('manual kind default without a profile', () => {
  const kindOf = (element: HTMLElement) =>
    element.querySelector<HTMLSelectElement>('[data-illustration-kind]')!;
  const progress = (element: HTMLElement) =>
    element.querySelector('[data-capture-progress]')?.textContent;
  const choose = (select: HTMLSelectElement, value: string) => {
    select.value = value;
    select.dispatchEvent(new Event('change'));
  };

  it('defaults a non-standard pad to wheel with R/D steps and shows the hint', () => {
    animationClock();
    const element = root();
    const pad = { ...testGamepad(), mapping: '' as GamepadMappingType };
    const unmount = mountCalibration(element, 0, () => [pad as Gamepad], vi.fn(), vi.fn());
    expect(kindOf(element).value).toBe('wheel');
    expect(progress(element)).toContain('0 / 9');
    expect(element.textContent).toContain(messages.calibrationKindHint);
    unmount();
    vi.restoreAllMocks();
  });

  it('keeps gamepad for a standard pad', () => {
    animationClock();
    const element = root();
    const pad = testGamepad();
    const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
    expect(kindOf(element).value).toBe('gamepad');
    expect(progress(element)).toContain('0 / 7');
    unmount();
    vi.restoreAllMocks();
  });

  it('respects a choice made after the first sample', () => {
    animationClock();
    const element = root();
    const pad = { ...testGamepad(), mapping: '' as GamepadMappingType };
    const unmount = mountCalibration(element, 0, () => [pad as Gamepad], vi.fn(), vi.fn());
    choose(kindOf(element), 'gamepad');
    expect(kindOf(element).value).toBe('gamepad');
    expect(progress(element)).toContain('0 / 7');
    unmount();
    vi.restoreAllMocks();
  });

  it('respects a choice made before the first sample', () => {
    const clock = animationClock();
    const element = root();
    let connected: Gamepad | null = null;
    const pad = { ...testGamepad(), mapping: '' as GamepadMappingType };
    const unmount = mountCalibration(element, 0, () => [connected], vi.fn(), vi.fn());
    choose(kindOf(element), 'gamepad');
    connected = pad as Gamepad;
    clock.tick(2);
    expect(kindOf(element).value).toBe('gamepad');
    expect(progress(element)).toContain('0 / 7');
    unmount();
    vi.restoreAllMocks();
  });
});

it('manual gamepad kind skips R/D; wheel kind requires them', () => {
  animationClock();
  const element = root();
  const pad = testGamepad();
  const complete = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn());
  const progress = () => element.querySelector('[data-capture-progress]')?.textContent;
  const capture = () => element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
  expect(progress()).toContain('0 / 7');
  pad.axes[0] = -1; capture();
  expect(progress()).toContain('1 / 7');
  const kind = element.querySelector<HTMLSelectElement>('[data-illustration-kind]')!;
  kind.value = 'wheel';
  kind.dispatchEvent(new Event('change'));
  // Changing the kind starts the manual capture again.
  expect(progress()).toContain('0 / 9');
  expect(calibrationStep(element)).toBe('steering-left');
  captureManualRequired(element, pad, 'wheel');
  expect(progress()).toContain('9 / 9');
  [...element.querySelectorAll('button')]
    .find((button) => button.textContent === messages.saveCalibration)!.click();
  expect(complete).toHaveBeenLastCalledWith(expect.objectContaining({ reverseButton: 4, driveButton: 5 }));
  kind.value = 'gamepad';
  kind.dispatchEvent(new Event('change'));
  expect(progress()).toContain('0 / 7');
  captureManualRequired(element, pad);
  expect(progress()).toContain('7 / 7');
  [...element.querySelectorAll('button')]
    .find((button) => button.textContent === messages.saveCalibration)!.click();
  expect(complete.mock.lastCall![0]).not.toHaveProperty('reverseButton');
  expect(complete.mock.lastCall![0]).not.toHaveProperty('driveButton');
  unmount();
  vi.restoreAllMocks();
});

it('wheel kind walks R and D with the wheel paddles highlighted', () => {
  animationClock();
  const element = root();
  const pad = testGamepad();
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
  const kind = element.querySelector<HTMLSelectElement>('[data-illustration-kind]')!;
  kind.value = 'wheel';
  kind.dispatchEvent(new Event('change'));
  const capture = () => element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
  for (const value of [-1, 0, 1]) { pad.axes[0] = value; capture(); }
  for (const [index, value] of [[7, 0], [7, 1], [6, 0], [6, 1]] as const) {
    pad.buttons[index]!.value = value; capture();
  }
  for (const [step, index] of [['reverse', 4], ['drive', 5]] as const) {
    expect(calibrationStep(element)).toBe(step);
    expect(element.querySelector('svg[role="img"]')?.getAttribute('data-highlighted-part')).toBe(step);
    pad.buttons[index]!.value = 1; capture();
  }
  expect(calibrationStep(element)).toBe('signal-left');
  unmount();
  vi.restoreAllMocks();
});

it('clears the current manual step when the connected device is replaced', () => {
  const clock = animationClock();
  const element = root();
  const pad = testGamepad();
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
  pad.axes[0] = -1;
  element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('1 / 7');
  pad.id = 'replacement';
  clock.tick();
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 7');
  expect(element.querySelector('[role="alert"]')?.textContent).toContain('thiết bị khác');
  expect(element.querySelector<HTMLButtonElement>('[data-calibration-capture]')?.disabled).toBe(true);
  unmount();
  vi.restoreAllMocks();
});

it('allows restarting manual capture when completed endpoints are invalid', () => {
  animationClock();
  const element = root();
  const pad = testGamepad();
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
  const samples = [
    () => { pad.axes[0] = 0; },
    () => { pad.axes[0] = 0; },
    () => { pad.axes[0] = 1; },
    () => { pad.buttons[7]!.value = 0; },
    () => { pad.buttons[7]!.value = 1; },
    () => { pad.buttons[6]!.value = 0; },
    () => { pad.buttons[6]!.value = 1; },
  ];
  for (const setSample of samples) {
    setSample();
    element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
  }
  const save = [...element.querySelectorAll('button')]
    .find((button) => button.textContent === messages.saveCalibration);
  const restart = element.querySelector<HTMLButtonElement>('[data-calibration-capture]');
  expect(save?.disabled).toBe(true);
  expect(restart?.hidden).toBe(false);
  expect(restart?.textContent).toBe('Bắt đầu lại');
  restart?.click();
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 7');
  expect(element.querySelector('[data-calibration-step]')?.getAttribute('data-calibration-step'))
    .toBe('steering-left');
  unmount();
  vi.restoreAllMocks();
});

it('uses a selected profile kind for the verification illustration', () => {
  animationClock();
  const element = root();
  const profile = controllerProfiles.find(({ id }) => id === 'logitech-g29')!;
  const unmount = mountCalibration(element, 0, () => [testGamepad()], vi.fn(), vi.fn(), profile);
  const illustration = element.querySelector('svg[role="img"]');
  expect(illustration?.getAttribute('data-controller-kind')).toBe('wheel');
  expect(illustration?.getAttribute('data-highlighted-part')).toBe('steering');
  expect(illustration?.getAttribute('aria-label')).toContain('vô lăng');
  const fallback = element.querySelector<HTMLButtonElement>('[data-manual-fallback]')!;
  fallback.focus();
  fallback.click();
  expect(document.activeElement).toBe(element.querySelector('[data-calibration-capture]'));
  expect(element.querySelector('[data-calibration-step]')?.getAttribute('data-calibration-step'))
    .toBe('steering-left');
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 9');
  expect(element.querySelector('svg[role="img"]')?.getAttribute('data-controller-kind')).toBe('wheel');
  unmount();
  vi.restoreAllMocks();
});

it('allows fresh manual calibration after a preset device is replaced', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn(), profile);
  pad.id = 'replacement';
  clock.tick();
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 4');
  element.querySelector<HTMLButtonElement>('[data-manual-fallback]')!.click();
  clock.tick();
  const capture = element.querySelector<HTMLButtonElement>('[data-calibration-capture]');
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 7');
  expect(capture?.disabled).toBe(false);
  pad.axes[0] = -1;
  capture?.click();
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('1 / 7');
  unmount();
  vi.restoreAllMocks();
});

it('groups device setup, keeps diagnostics optional, and contains keyboard focus', () => {
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  const element = root();
  const pad = testGamepad();
  pad.id = 'Long wheel device '.repeat(24);
  const cancel = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), cancel);
  expect([...element.querySelectorAll('legend')].map((node) => node.textContent))
    .toEqual(['Vô lăng']);
  expect(element.querySelector('details')?.open).toBe(false);
  expect(element.querySelector('details pre')).not.toBeNull();
  expect(element.querySelector('[data-calibration-device]')?.textContent).toBe(pad.id);
  expect(element.querySelector<HTMLSelectElement>('[data-illustration-kind]')?.value).toBe('gamepad');
  expect(element.querySelector('svg[role="img"]')?.getAttribute('data-highlighted-part')).toBe('steering');
  const buttons = [...element.querySelectorAll('button')];
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 7');
  expect(buttons.some((node) => node.dataset.calibrationCapture !== undefined)).toBe(true);
  const last = element.querySelector<HTMLElement>('summary')!;
  last.focus();
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  // The shared popup frame puts its close button first in the focus order.
  expect(document.activeElement).toBe(element.querySelector('.popup-close'));
  last.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
  expect(cancel).toHaveBeenCalledOnce();
  unmount();
  vi.restoreAllMocks();
});

it('saves explicitly captured endpoints and invalidates them on rebinding or device replacement', () => {
  const element = root();
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.set(++next, callback); return next;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => { frames.delete(id); });
  const pad = testGamepad();
  const complete = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn());
  function capture(step: string, setSample: () => void) {
    expect(element.querySelector('[data-calibration-step]')?.getAttribute('data-calibration-step'))
      .toBe(step);
    setSample();
    element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
  }
  function captureAll() {
    capture('steering-left', () => { pad.axes[0] = -1; });
    capture('steering-center', () => { pad.axes[0] = 0; });
    capture('steering-right', () => { pad.axes[0] = 1; });
    capture('throttle-released', () => { pad.buttons[7]!.value = 0; });
    capture('throttle-pressed', () => { pad.buttons[7]!.value = 1; });
    capture('brake-released', () => { pad.buttons[6]!.value = 0; });
    capture('brake-pressed', () => { pad.buttons[6]!.value = 1; });
  }
  capture('steering-left', () => { pad.axes[0] = -1; });
  const axis = element.querySelector<HTMLInputElement>('input')!;
  axis.value = '1'; axis.dispatchEvent(new Event('change'));
  expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 7');
  const resetAxis = element.querySelector<HTMLInputElement>('input')!;
  resetAxis.value = '0'; resetAxis.dispatchEvent(new Event('change'));
  captureAll();
  const save = [...element.querySelectorAll('button')].find((button) => button.textContent === 'Lưu hiệu chuẩn')!;
  expect(save.disabled).toBe(false);
  save.click();
  expect(complete).toHaveBeenLastCalledWith({
    version: 3, deviceId: 'wheel', steeringAxis: 0, steeringLeft: -1, steeringCenter: 0,
    steeringRight: 1, throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
    brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
  });
  pad.id = 'replacement';
  const [id, callback] = frames.entries().next().value!;
  frames.delete(id); callback(16);
  expect(save.disabled).toBe(true);
  expect(element.querySelector('[role="alert"]')?.textContent).toContain('thiết bị khác');
  pad.axes[0] = NaN;
  const [nextId, nextCallback] = frames.entries().next().value!;
  frames.delete(nextId); nextCallback(32);
  expect(save.disabled).toBe(true);
  expect(element.querySelector('[role="alert"]')?.textContent).toContain('không hợp lệ');
  unmount();
  expect(frames.size).toBe(0);
  vi.restoreAllMocks();
});

it('auto-verifies each profile control and waits for neutral before advancing', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const complete = vi.fn();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  const progress = element.querySelector<HTMLElement>('[data-capture-progress]');
  expect(progress?.textContent).toContain('0 / 4');
  clock.tick();

  function checkAxis(index: number, value: number, neutral: number) {
    clock.tick();
    pad.axes[index] = value;
    clock.tick(3);
    expect(progress?.textContent).toContain(`${verified} / 4`);
    pad.axes[index] = neutral;
    clock.tick();
    verified++;
    expect(progress?.textContent).toContain(`${verified} / 4`);
  }
  function checkButton(index: number) {
    clock.tick();
    pad.buttons[index]!.value = 1;
    pad.buttons[index]!.pressed = true;
    clock.tick(3);
    expect(progress?.textContent).toContain(`${verified} / 4`);
    pad.buttons[index]!.value = 0;
    pad.buttons[index]!.pressed = false;
    clock.tick();
    verified++;
    expect(progress?.textContent).toContain(`${verified} / 4`);
  }

  let verified = 0;
  checkAxis(0, -1, 0);
  checkAxis(0, 1, 0);
  checkButton(7);
  checkButton(6);
  expect(complete).not.toHaveBeenCalled();

  const save = [...element.querySelectorAll('button')]
    .find((button) => button.textContent === messages.saveCalibration);
  expect(save?.disabled).toBe(false);
  save?.click();
  expect(complete).toHaveBeenCalledWith(calibrationForProfile('xbox-series-x', pad.id));
  unmount();
  vi.restoreAllMocks();
});

it('does not verify preset movement from a reversed direction or short spike', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const complete = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  const progress = element.querySelector<HTMLElement>('[data-capture-progress]');

  clock.tick();
  pad.axes[0] = 1;
  clock.tick(3);
  expect(progress?.textContent).toContain('0 / 4');
  pad.axes[0] = 0;
  clock.tick();
  pad.axes[0] = -1;
  clock.tick();
  pad.axes[0] = 0;
  clock.tick(3);
  expect(progress?.textContent).toContain('0 / 4');
  expect(complete).not.toHaveBeenCalled();
  unmount();
  vi.restoreAllMocks();
});

it('does not verify a pedal whose preset axis is active at rest and reversed when pressed', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const profile = controllerProfiles.find(({ id }) => id === 'logitech-g29')!;
  const complete = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  const progress = element.querySelector<HTMLElement>('[data-capture-progress]');

  clock.tick();
  pad.axes[0] = -1;
  clock.tick(3);
  pad.axes[0] = 0;
  clock.tick();
  clock.tick();
  pad.axes[0] = 1;
  clock.tick(3);
  pad.axes[0] = 0;
  clock.tick();
  expect(progress?.textContent).toContain('2 / 6');

  pad.axes[1] = 1;
  clock.tick(3);
  pad.axes[1] = -1;
  clock.tick();
  expect(progress?.textContent).toContain('2 / 6');
  expect(complete).not.toHaveBeenCalled();
  unmount();
  vi.restoreAllMocks();
});

it('invalidates preset verification on missing samples and device replacement', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const complete = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  const progress = element.querySelector<HTMLElement>('[data-capture-progress]');

  clock.tick();
  pad.axes[0] = -1;
  clock.tick(3);
  pad.axes[0] = 0;
  clock.tick();
  expect(progress?.textContent).toContain('1 / 4');
  pad.axes.length = 0;
  clock.tick();
  expect(progress?.textContent).toContain('0 / 4');
  expect(complete).not.toHaveBeenCalled();

  pad.axes.splice(0, 0, 0, 0, 0);
  clock.tick();
  pad.axes[0] = -1;
  clock.tick(3);
  pad.axes[0] = 0;
  clock.tick();
  expect(progress?.textContent).toContain('1 / 4');
  pad.id = 'replacement';
  clock.tick();
  expect(progress?.textContent).toContain('0 / 4');
  expect(element.querySelector('[role="alert"]')?.textContent)
    .toContain(messages.controllerReplaced);
  expect(complete).not.toHaveBeenCalled();
  unmount();
  vi.restoreAllMocks();
});

function captureManualRequired(
  element: HTMLElement, pad: ReturnType<typeof testGamepad>, kind: 'gamepad' | 'wheel' = 'gamepad',
) {
  const samples = [
    () => { pad.axes[0] = -1; },
    () => { pad.axes[0] = 0; },
    () => { pad.axes[0] = 1; },
    () => { pad.buttons[7]!.value = 0; },
    () => { pad.buttons[7]!.value = 1; },
    () => { pad.buttons[6]!.value = 0; },
    () => { pad.buttons[6]!.value = 1; },
    ...(kind === 'wheel' ? [
      () => { pad.buttons[4]!.value = 1; },
      () => { pad.buttons[5]!.value = 1; },
    ] : []),
  ];
  for (const setSample of samples) {
    setSample();
    element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
  }
  pad.axes[0] = 0;
  for (const value of pad.buttons) value.value = 0;
}

function calibrationStep(element: HTMLElement) {
  return element.querySelector('[data-calibration-step]')?.getAttribute('data-calibration-step');
}

const OPTIONAL_STEP_IDS = ['signal-left', 'signal-right', 'look-left', 'look-right', 'look-back',
  'recenter', 'pause', 'mirror', 'headlights', 'wipers', 'seatbelt', 'hazard', 'ignition',
  'acknowledge', 'view-camera', 'view-360', 'view-trajectory', 'view-sensors',
  'view-reversing'] as const;
const OPTIONAL_KEYS = ['indicatorLeftButton', 'indicatorRightButton', 'lookLeftButton',
  'lookRightButton', 'lookBackButton', 'recenterButton', 'pauseButton', 'mirrorButton', 'headlightsButton',
  'wipersButton', 'seatbeltButton', 'hazardButton', 'ignitionButton', 'acknowledgeButton',
  'cameraViewButton', 'camera360Button', 'trajectoryButton', 'sensorsButton', 'reversingCameraButton'] as const;

/** The steps a standard pad already serves with a combination, and what each says. */
const COMBO_STEPS = [
  ['seatbelt', messages.checkSeatbelt, 'R3 + D-pad Trái'], ['hazard', messages.checkHazard, 'R3 + D-pad Lên'],
  ['ignition', messages.checkIgnition, 'R3 + D-pad Phải'], ['acknowledge', messages.checkAcknowledge, 'R3 + D-pad Xuống'],
  ['view-camera', messages.checkViewCamera, 'Menu + D-pad Lên'], ['view-360', messages.checkView360, 'Menu + D-pad Phải'],
  ['view-trajectory', messages.checkViewTrajectory, 'Menu + D-pad Trái'],
  ['view-sensors', messages.checkViewSensors, 'Menu + D-pad Xuống'],
  ['view-reversing', messages.checkViewReversing, 'Menu + Y'],
] as const;
const comboPrompt = (name: string, combination: string) =>
  `${name}: ${messages.comboButtonStep.replaceAll('{button}', combination)}`;

function saveButton(element: HTMLElement) {
  return [...element.querySelectorAll('button')]
    .find((button) => button.textContent === messages.saveCalibration)!;
}

/** Presses and releases one button across two frames so the optional capture sees it. */
function pressButton(clock: ReturnType<typeof animationClock>, pad: ReturnType<typeof testGamepad>, index: number) {
  pad.buttons[index]!.value = 0;
  clock.tick();
  pad.buttons[index]!.value = 1;
  clock.tick();
  pad.buttons[index]!.value = 0;
}

it('captures optional buttons and the look stick, rejecting controls already in use', () => {
  const clock = animationClock();
  const element = root();
  const pad = testGamepad();
  pad.axes.splice(0, pad.axes.length, 0, 0, 0, 0);
  const complete = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn());
  const alert = () => element.querySelector('[role="alert"]')?.textContent;
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  expect(skip.hidden).toBe(true);
  captureManualRequired(element, pad);
  expect(calibrationStep(element)).toBe('signal-left');
  expect(skip.hidden).toBe(false);
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.signalLeftStep);

  pressButton(clock, pad, 0);
  expect(alert()).toBe(messages.lookButtonParkingBrake);
  expect(calibrationStep(element)).toBe('signal-left');
  for (const used of [6, 7]) {
    pressButton(clock, pad, used);
    expect(alert()).toBe(messages.lookButtonInUse);
    expect(calibrationStep(element)).toBe('signal-left');
  }
  pressButton(clock, pad, 4);
  expect(alert()).toBe('');
  expect(calibrationStep(element)).toBe('signal-right');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.signalRightStep);
  pressButton(clock, pad, 4);
  expect(alert()).toBe(messages.lookButtonInUse);
  expect(calibrationStep(element)).toBe('signal-right');
  pressButton(clock, pad, 5);
  expect(calibrationStep(element)).toBe('look-left');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.lookLeftStep);
  pressButton(clock, pad, 1);
  expect(calibrationStep(element)).toBe('look-right');
  pressButton(clock, pad, 2);
  expect(calibrationStep(element)).toBe('look-back');
  skip.click();
  expect(calibrationStep(element)).toBe('recenter');
  pressButton(clock, pad, 3);
  expect(calibrationStep(element)).toBe('pause');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.pauseStep);
  skip.click();
  expect(calibrationStep(element)).toBe('mirror');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.mirrorStep);
  skip.click();
  expect(calibrationStep(element)).toBe('headlights');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.headlightsStep);
  skip.click();
  expect(calibrationStep(element)).toBe('wipers');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.wipersStep);
  skip.click();
  for (const [step, name, combination] of COMBO_STEPS) {
    expect(calibrationStep(element)).toBe(step);
    // Y re-centres the view on this pad, so Menu + Y does not serve the reversing camera (#164).
    expect(element.querySelector('[data-calibration-step]')?.textContent)
      .toBe(step === 'view-reversing' ? messages.viewReversingStep : comboPrompt(name, combination));
    skip.click();
  }
  expect(calibrationStep(element)).toBe('look-stick');
  expect(element.querySelector('[data-calibration-step]')?.textContent)
    .toBe(messages.lookStickHorizontal);

  clock.tick(2);
  pad.axes[0] = 1;
  clock.tick();
  expect(alert()).toBe(messages.lookAxisInUse);
  expect(element.querySelector('[data-calibration-step]')?.textContent)
    .toBe(messages.lookStickHorizontal);
  pad.axes[0] = 0;
  clock.tick();
  pad.axes[2] = 1;
  clock.tick();
  expect(element.querySelector('[data-calibration-step]')?.textContent)
    .toBe(messages.lookStickVertical);
  pad.axes[2] = 0;
  clock.tick();
  pad.axes[3] = -1;
  clock.tick();
  pad.axes[3] = 0;
  expect(calibrationStep(element)).toBe('complete');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.lookSetupComplete);
  expect(skip.hidden).toBe(true);
  const save = saveButton(element);
  expect(document.activeElement).toBe(save);
  save.click();
  expect(complete).toHaveBeenCalledWith(expect.objectContaining({
    indicatorLeftButton: 4, indicatorRightButton: 5, lookLeftButton: 1, lookRightButton: 2,
    recenterButton: 3, lookStick: { xAxis: 2, yAxis: 3 },
  }));
  for (const key of ['lookBackButton', 'pauseButton', 'mirrorButton']) {
    expect(complete.mock.lastCall![0]).not.toHaveProperty(key);
  }
  unmount();
  vi.restoreAllMocks();
});

it('manual Skip leaves the button unbound', () => {
  animationClock();
  const element = root();
  const pad = testGamepad();
  const complete = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn());
  captureManualRequired(element, pad);
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  for (const step of [...OPTIONAL_STEP_IDS, 'look-stick']) {
    expect(calibrationStep(element)).toBe(step);
    skip.click();
  }
  expect(calibrationStep(element)).toBe('complete');
  saveButton(element).click();
  const saved = complete.mock.lastCall![0];
  for (const key of [...OPTIONAL_KEYS, 'lookStick', 'reverseButton', 'driveButton']) {
    expect(saved).not.toHaveProperty(key);
  }
  unmount();
  vi.restoreAllMocks();
});

it('pause step binds the pressed button', () => {
  const clock = animationClock();
  const element = root();
  const pad = testGamepad();
  const complete = vi.fn();
  const cancel = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad], complete, cancel);
  captureManualRequired(element, pad);
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  for (let step = 0; step < 6; step++) skip.click();
  expect(calibrationStep(element)).toBe('pause');
  expect(element.querySelector('svg[role="img"]')?.getAttribute('data-highlighted-part')).toBe('pause');
  pressButton(clock, pad, 8);
  expect(calibrationStep(element)).toBe('mirror');
  expect(cancel).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
  expect(element.querySelector('.calibration')).not.toBeNull();
  saveButton(element).click();
  expect(complete).toHaveBeenCalledOnce();
  expect(complete.mock.lastCall![0]).toMatchObject({ pauseButton: 8 });
  for (const key of OPTIONAL_KEYS.filter((key) => key !== 'pauseButton')) {
    expect(complete.mock.lastCall![0]).not.toHaveProperty(key);
  }
  unmount();
  vi.restoreAllMocks();
});

it('rejects D-pad buttons on a standard pad', () => {
  const clock = animationClock();
  const element = root();
  const pad = testGamepad();
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
  captureManualRequired(element, pad);
  for (const index of [12, 13, 14, 15]) {
    pressButton(clock, pad, index);
    expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.buttonDpadReserved);
    expect(calibrationStep(element)).toBe('signal-left');
  }
  unmount();
  vi.restoreAllMocks();
});

it('allows D-pad buttons on a non-standard pad', () => {
  const clock = animationClock();
  const element = root();
  const pad = { ...testGamepad(), mapping: '' as GamepadMappingType };
  const complete = vi.fn();
  const unmount = mountCalibration(element, 0, () => [pad as Gamepad], complete, vi.fn());
  // A non-standard pad defaults to wheel; this test picks the gamepad flow explicitly.
  const kind = element.querySelector<HTMLSelectElement>('[data-illustration-kind]')!;
  kind.value = 'gamepad';
  kind.dispatchEvent(new Event('change'));
  captureManualRequired(element, pad as ReturnType<typeof testGamepad>);
  pressButton(clock, pad as ReturnType<typeof testGamepad>, 12);
  expect(element.querySelector('[role="alert"]')?.textContent).toBe('');
  expect(calibrationStep(element)).toBe('signal-right');
  saveButton(element).click();
  expect(complete.mock.lastCall![0]).toMatchObject({ indicatorLeftButton: 12 });
  unmount();
  vi.restoreAllMocks();
});

it('maps each optional step to its illustration part', () => {
  animationClock();
  const element = root();
  const pad = testGamepad();
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
  captureManualRequired(element, pad);
  const parts = ['signal-left', 'signal-right', 'look', 'look', 'look', 'recenter', 'pause', 'mirror',
    'headlights', 'wipers', 'seatbelt', 'hazard', 'ignition', 'acknowledge', 'view-camera', 'view-360',
    'view-trajectory', 'view-sensors', 'view-reversing', 'look-stick'];
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  for (const [index, step] of [...OPTIONAL_STEP_IDS, 'look-stick'].entries()) {
    expect(calibrationStep(element)).toBe(step);
    expect(element.querySelector('svg[role="img"]')?.getAttribute('data-highlighted-part')).toBe(parts[index]);
    skip.click();
  }
  unmount();
  vi.restoreAllMocks();
});

it('gamepad profile verifies steering and pedals only', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn(), profile);
  const progress = () => element.querySelector('[data-capture-progress]')?.textContent;
  expect(progress()).toContain('0 / 4');
  const ids = [...element.querySelectorAll<HTMLElement>('[data-check-step]')].map((row) => row.dataset.checkStep);
  expect(ids).not.toContain('reverse');
  expect(ids).not.toContain('drive');
  verifyProfileRequired(clock, pad);
  expect(progress()).toContain('4 / 4');
  expect(calibrationStep(element)).toBe('signal-left');
  unmount();
  vi.restoreAllMocks();
});

it('wheel profile still requires R/D', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  pad.axes.splice(0, pad.axes.length, 0, -1, -1);
  const complete = vi.fn();
  const profile = controllerProfiles.find(({ id }) => id === 'logitech-g29')!;
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  const progress = () => element.querySelector('[data-capture-progress]')?.textContent;
  expect(progress()).toContain('0 / 6');
  const ids = [...element.querySelectorAll<HTMLElement>('[data-check-step]')].map((row) => row.dataset.checkStep);
  expect(ids.slice(0, 6)).toEqual(['steering-left', 'steering-right', 'throttle', 'brake', 'reverse', 'drive']);
  clock.tick();
  for (const [axis, value, neutral] of [[0, -1, 0], [0, 1, 0], [1, 1, -1], [2, 1, -1]] as const) {
    clock.tick();
    pad.axes[axis] = value;
    clock.tick(3);
    pad.axes[axis] = neutral;
    clock.tick();
  }
  expect(progress()).toContain('4 / 6');
  expect(calibrationStep(element)).toBe('reverse');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.profileReverse);
  for (const index of [4, 5]) {
    clock.tick();
    pad.buttons[index]!.value = 1;
    pad.buttons[index]!.pressed = true;
    clock.tick(3);
    pad.buttons[index]!.value = 0;
    pad.buttons[index]!.pressed = false;
    clock.tick();
  }
  expect(progress()).toContain('6 / 6');
  // Wheels have no optional defaults: the first optional step asks without naming one.
  expect(calibrationStep(element)).toBe('signal-left');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.signalLeftStep);
  saveButton(element).click();
  expect(complete).toHaveBeenCalledWith(calibrationForProfile('logitech-g29', pad.id));
  unmount();
  vi.restoreAllMocks();
});

it('profile optional steps name the default and Skip keeps it', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const complete = vi.fn();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  verifyProfileRequired(clock, pad);
  expect(calibrationStep(element)).toBe('signal-left');
  const instruction = () => element.querySelector('[data-calibration-step]')?.textContent;
  expect(instruction()).toContain('LB');
  expect(instruction()).toBe(`${messages.checkSignalLeft}: ${messages.defaultButtonStep.replaceAll('{button}', 'LB')}`);
  expect(instruction()).toContain(messages.checkSignalLeft);
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  const names = ['LB', 'RB', 'X', 'B', 'Y', 'R3', 'View (Back)', 'Menu (Start)', 'L3'];
  for (const [index, step] of OPTIONAL_STEP_IDS.slice(0, names.length).entries()) {
    expect(calibrationStep(element)).toBe(step);
    expect(instruction()).toMatch(/^[^:]+: /);
    expect(instruction()!.endsWith(messages.defaultButtonStep.replaceAll('{button}', names[index]!))).toBe(true);
    skip.click();
  }
  // The wiper step has no default: it shows the plain prompt and Skip leaves it unbound.
  expect(calibrationStep(element)).toBe('wipers');
  expect(instruction()).toBe(messages.wipersStep);
  for (const [step, name, combination] of COMBO_STEPS) {
    skip.click();
    expect(calibrationStep(element)).toBe(step);
    expect(instruction()).toBe(comboPrompt(name, combination));
  }
  skip.click();
  expect(calibrationStep(element)).toBe('complete');
  expect(instruction()).toBe(messages.lookSetupComplete);
  saveButton(element).click();
  expect(complete).toHaveBeenCalledWith(calibrationForProfile('xbox-series-x', pad.id));
  expect(complete.mock.lastCall![0]).toMatchObject({ headlightsButton: 10 });
  expect(complete.mock.lastCall![0]).not.toHaveProperty('wipersButton');
  unmount();
  vi.restoreAllMocks();
});

it('gamepad profile offers headlight and wiper steps with L3 as the headlight default', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn(), profile);
  verifyProfileRequired(clock, pad);
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  for (let step = 0; step < 8; step++) skip.click();
  expect(calibrationStep(element)).toBe('headlights');
  const text = () => element.querySelector('[data-calibration-step]')?.textContent;
  expect(text()).toBe(`${messages.checkHeadlights}: ${messages.defaultButtonStep.replaceAll('{button}', 'L3')}`);
  expect(element.querySelector('svg[role="img"]')?.getAttribute('data-highlighted-part')).toBe('headlights');
  skip.click();
  expect(calibrationStep(element)).toBe('wipers');
  expect(text()).toBe(messages.wipersStep);
  expect(element.querySelector('svg[role="img"]')?.getAttribute('data-highlighted-part')).toBe('wipers');
  for (let step = 0; step < 10; step++) skip.click();
  expect(calibrationStep(element)).toBe('complete');
  unmount();
  vi.restoreAllMocks();
});

it('wheel calibration offers headlight and wiper steps with no default', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  pad.axes.splice(0, pad.axes.length, 0, -1, -1);
  const complete = vi.fn();
  const profile = controllerProfiles.find(({ id }) => id === 'logitech-g29')!;
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  clock.tick();
  for (const [axis, value, neutral] of [[0, -1, 0], [0, 1, 0], [1, 1, -1], [2, 1, -1]] as const) {
    clock.tick();
    pad.axes[axis] = value;
    clock.tick(3);
    pad.axes[axis] = neutral;
    clock.tick();
  }
  for (const index of [4, 5]) {
    clock.tick();
    pad.buttons[index]!.value = 1;
    pad.buttons[index]!.pressed = true;
    clock.tick(3);
    pad.buttons[index]!.value = 0;
    pad.buttons[index]!.pressed = false;
    clock.tick();
  }
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  for (let step = 0; step < 8; step++) skip.click();
  expect(calibrationStep(element)).toBe('headlights');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.headlightsStep);
  skip.click();
  expect(calibrationStep(element)).toBe('wipers');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.wipersStep);
  // A wheel has no combinations: each step asks for a button, and confirming and the views save theirs (#141).
  for (let step = 0; step < 4; step++) skip.click();
  for (const [step, prompt, index] of [
    ['acknowledge', messages.acknowledgeStep, 8], ['view-camera', messages.viewCameraStep, 9],
    ['view-360', messages.view360Step, 10], ['view-trajectory', messages.viewTrajectoryStep, 11],
    ['view-sensors', messages.viewSensorsStep, 1], ['view-reversing', messages.viewReversingStep, 2],
  ] as const) {
    expect(calibrationStep(element)).toBe(step);
    expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(prompt);
    pressButton(clock, pad, index);
    expect(element.querySelector('[role="alert"]')?.textContent).toBe('');
  }
  expect(calibrationStep(element)).toBe('complete');
  saveButton(element).click();
  expect(complete).toHaveBeenCalledWith({ ...calibrationForProfile('logitech-g29', pad.id),
    acknowledgeButton: 8, cameraViewButton: 9, camera360Button: 10, trajectoryButton: 11, sensorsButton: 1,
    reversingCameraButton: 2 });
  unmount();
  vi.restoreAllMocks();
});

it('pressing another free button rebinds', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const complete = vi.fn();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  verifyProfileRequired(clock, pad);
  expect(calibrationStep(element)).toBe('signal-left');
  pressButton(clock, pad, 10);
  expect(calibrationStep(element)).toBe('signal-right');
  // The default LB (4) was released by the rebind and is free for the next step.
  pressButton(clock, pad, 4);
  expect(calibrationStep(element)).toBe('look-left');
  // Button 10 moved to the left signal, so the headlights step has lost its L3 default: it asks
  // plainly, refuses button 10 (now in use) and Skip leaves it unbound.
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  for (let step = 0; step < 6; step++) skip.click();
  expect(calibrationStep(element)).toBe('headlights');
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.headlightsStep);
  pressButton(clock, pad, 10);
  expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.lookButtonInUse);
  skip.click();
  saveButton(element).click();
  const { headlightsButton: _l3, ...base } = calibrationForProfile('xbox-series-x', pad.id);
  expect(complete).toHaveBeenCalledWith({ ...base, indicatorLeftButton: 10, indicatorRightButton: 4 });
  unmount();
  vi.restoreAllMocks();
});

it('keeps R3 for the chord at the seatbelt, hazard and ignition steps (#100)', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn(), profile);
  verifyProfileRequired(clock, pad);
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  for (let step = 0; step < 9; step++) skip.click();
  expect(calibrationStep(element)).toBe('wipers');
  skip.click();
  expect(calibrationStep(element)).toBe('seatbelt');
  pressButton(clock, pad, 11);
  expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.buttonChordReserved);
  expect(calibrationStep(element)).toBe('seatbelt');
  pressButton(clock, pad, 13);
  expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.buttonDpadReserved);
  // The same holds for confirming and the views, and Menu is kept for the view combination (#141).
  for (const [step] of COMBO_STEPS) {
    expect(calibrationStep(element)).toBe(step);
    pressButton(clock, pad, 11);
    expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.buttonChordReserved);
    pressButton(clock, pad, 9);
    expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.buttonViewChordReserved);
    skip.click();
  }
  unmount();
  vi.restoreAllMocks();
});

it('pressing the default confirms it; earlier bindings stay in use', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const complete = vi.fn();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  verifyProfileRequired(clock, pad);
  pressButton(clock, pad, 4);
  expect(calibrationStep(element)).toBe('signal-right');
  pressButton(clock, pad, 4);
  expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.lookButtonInUse);
  expect(calibrationStep(element)).toBe('signal-right');
  for (const used of [6, 7]) {
    pressButton(clock, pad, used);
    expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.lookButtonInUse);
  }
  pressButton(clock, pad, 12);
  expect(element.querySelector('[role="alert"]')?.textContent).toBe(messages.buttonDpadReserved);
  expect(calibrationStep(element)).toBe('signal-right');
  unmount();
  vi.restoreAllMocks();
});

it('rebinding to a later step\'s default displaces that default', () => {
  const clock = animationClock();
  const element = root();
  const pad = profileGamepad();
  const complete = vi.fn();
  const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
  const unmount = mountCalibration(element, 0, () => [pad], complete, vi.fn(), profile);
  verifyProfileRequired(clock, pad);
  // B (1) is the look-right default; the earlier signal-left step takes it.
  pressButton(clock, pad, 1);
  expect(element.querySelector('[role="alert"]')?.textContent).toBe('');
  expect(calibrationStep(element)).toBe('signal-right');
  const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
  skip.click();
  skip.click();
  expect(calibrationStep(element)).toBe('look-right');
  // No default is left to name, so the plain prompt is shown.
  expect(element.querySelector('[data-calibration-step]')?.textContent).toBe(messages.lookRightStep);
  for (let step = 0; step < 16; step++) skip.click();
  expect(calibrationStep(element)).toBe('complete');
  saveButton(element).click();
  const { lookRightButton: _displaced, ...rest } = calibrationForProfile('xbox-series-x', pad.id);
  expect(complete).toHaveBeenCalledWith({ ...rest, indicatorLeftButton: 1 });
  unmount();
  vi.restoreAllMocks();
});

function verifyProfileRequired(clock: ReturnType<typeof animationClock>, pad: ReturnType<typeof testGamepad>) {
  clock.tick();
  for (const value of [-1, 1]) {
    clock.tick();
    pad.axes[0] = value;
    clock.tick(3);
    pad.axes[0] = 0;
    clock.tick();
  }
  for (const index of [7, 6]) {
    clock.tick();
    pad.buttons[index]!.value = 1;
    pad.buttons[index]!.pressed = true;
    clock.tick(3);
    pad.buttons[index]!.value = 0;
    pad.buttons[index]!.pressed = false;
    clock.tick();
  }
}

function captureOnce(element: HTMLElement) {
  element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
}

describe('calibration popup', () => {
  afterEach(() => vi.restoreAllMocks());

  it('calibration sits in the popup frame', () => {
    animationClock();
    const element = root();
    const cancel = vi.fn();
    const unmount = mountCalibration(element, 0, () => [testGamepad()], vi.fn(), cancel);
    const screen = element.querySelector<HTMLElement>('.calibration.game-popup.app-popup')!;
    expect(screen).not.toBeNull();
    expect(screen.getAttribute('role')).toBe('dialog');
    expect(screen.getAttribute('aria-label')).toBe(messages.calibrationTitle);
    const headings = element.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0]!.textContent).toBe(messages.calibrationTitle);
    const close = element.querySelector<HTMLButtonElement>('.popup-close')!;
    expect(close.getAttribute('aria-label')).toBe(messages.popupClose);
    expect(element.querySelector('.popup-context')?.textContent).toBe(messages.calibrationModeManual);
    close.click();
    expect(cancel).toHaveBeenCalledOnce();
    unmount();

    const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
    const unmountProfile = mountCalibration(element, 0, () => [profileGamepad()], vi.fn(), vi.fn(), profile);
    expect(element.querySelector('.popup-context')?.textContent).toBe(messages.calibrationModeProfile);
    element.querySelector<HTMLButtonElement>('[data-manual-fallback]')!.click();
    expect(element.querySelector('.popup-context')?.textContent).toBe(messages.calibrationModeManual);
    unmountProfile();
  });

  it('device pill keeps the full id in title', () => {
    animationClock();
    const element = root();
    const pad = testGamepad();
    pad.id = 'Long wheel device '.repeat(24);
    const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
    expect(element.querySelector('[data-calibration-device]')?.getAttribute('title')).toBe(pad.id);
    expect(element.querySelector('.calibration-device [data-state]')?.getAttribute('data-state')).toBe('ok');
    unmount();
  });

  it('disconnect shows amber pill, error callout and resets progress', () => {
    const clock = animationClock();
    const element = root();
    const pad = testGamepad();
    const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
    pad.axes[0] = -1;
    captureOnce(element);
    pad.axes[0] = 0;
    captureOnce(element);
    expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('2 / 7');
    pad.connected = false;
    clock.tick();
    expect(element.querySelector('.calibration-device [data-state]')?.getAttribute('data-state')).toBe('warn');
    expect(element.querySelector('[data-calibration-device]')?.textContent).toBe(messages.controllerDisconnected);
    const alert = element.querySelector<HTMLElement>('p[role="alert"]')!;
    expect(alert.hidden).toBe(false);
    expect(alert.textContent).toBe(messages.controllerDisconnected);
    expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 7');
    expect(element.querySelector<HTMLElement>('.calibration-progress-fill')?.style.width).toBe('0%');
    unmount();
  });

  it('error callout is hidden while empty', () => {
    animationClock();
    const element = root();
    const unmount = mountCalibration(element, 0, () => [testGamepad()], vi.fn(), vi.fn());
    const alert = element.querySelector<HTMLElement>('p[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.hidden).toBe(true);
    unmount();
  });

  it('progress bar follows required steps', () => {
    const clock = animationClock();
    const element = root();
    const pad = testGamepad();
    const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
    const fill = () => element.querySelector<HTMLElement>('.calibration-progress-fill')!;
    const look = () => element.querySelector<HTMLElement>('[data-look-progress]')!;
    expect(fill().getAttribute('aria-hidden')).toBe('true');
    pad.axes[0] = -1; captureOnce(element);
    pad.axes[0] = 0; captureOnce(element);
    pad.axes[0] = 1; captureOnce(element);
    expect(fill().style.width).toBe(`${Math.round(3 / 7 * 100)}%`);
    expect(look().hidden).toBe(true);
    unmount();

    const fresh = testGamepad();
    const unmountManual = mountCalibration(element, 0, () => [fresh], vi.fn(), vi.fn());
    captureManualRequired(element, fresh);
    expect(fill().style.width).toBe('100%');
    element.querySelector<HTMLButtonElement>('[data-look-skip]')!.click();
    expect(look().hidden).toBe(false);
    // A skipped step is not a bound button, so it does not count as done.
    expect(look().textContent).toBe(`${messages.lookStepsProgress}: 0 / 20`);
    expect(fill().style.width).toBe('100%');
    unmountManual();

    const profilePad = profileGamepad();
    const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
    const unmountProfile = mountCalibration(element, 0, () => [profilePad], vi.fn(), vi.fn(), profile);
    expect(fill().style.width).toBe('0%');
    verifyProfileRequired(clock, profilePad);
    expect(element.querySelector('[data-capture-progress]')?.textContent).toContain('4 / 4');
    expect(fill().style.width).toBe('100%');
    // Seeded profile defaults not yet reached are pending, as in the checklist.
    expect(look().textContent).toBe(`${messages.lookStepsProgress}: 0 / 19`);
    element.querySelector<HTMLButtonElement>('[data-look-skip]')!.click();
    expect(look().textContent).toBe(`${messages.lookStepsProgress}: 1 / 19`);
    for (let step = 1; step < 19; step++) element.querySelector<HTMLButtonElement>('[data-look-skip]')!.click();
    // The wiper step and the nine combination steps have no default, so they stay unbound.
    expect(look().textContent).toBe(`${messages.lookStepsProgress}: 9 / 19`);
    unmountProfile();
  });

  it('banner tone follows the step', () => {
    const clock = animationClock();
    const element = root();
    const pad = profileGamepad();
    const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
    const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn(), profile);
    const banner = () => element.querySelector<HTMLElement>('[data-calibration-step]')!;
    expect(banner().dataset.tone).toBe('prompt');
    clock.tick(2);
    pad.axes[0] = -1;
    clock.tick(3);
    expect(banner().textContent).toBe(messages.profileRelease);
    expect(banner().dataset.tone).toBe('waiting');
    pad.axes[0] = 0;
    clock.tick();
    expect(banner().dataset.tone).toBe('prompt');
    unmount();

    const manualPad = testGamepad();
    const unmountManual = mountCalibration(element, 0, () => [manualPad], vi.fn(), vi.fn());
    captureManualRequired(element, manualPad);
    expect(banner().dataset.tone).toBe('prompt');
    const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
    for (let step = 0; step < 20; step++) skip.click();
    expect(banner().textContent).toBe(messages.lookSetupComplete);
    expect(banner().dataset.tone).toBe('complete');
    unmountManual();

    const invalidPad = testGamepad();
    const unmountInvalid = mountCalibration(element, 0, () => [invalidPad], vi.fn(), vi.fn());
    const invalidSamples = [0, 0, 1];
    for (const axis of invalidSamples) {
      invalidPad.axes[0] = axis;
      element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
    }
    const invalidButtons: [number, number][] = [[7, 0], [7, 1], [6, 0], [6, 1]];
    for (const [index, value] of invalidButtons) {
      invalidPad.buttons[index]!.value = value;
      element.querySelector<HTMLButtonElement>('[data-calibration-capture]')!.click();
    }
    expect(element.querySelector<HTMLButtonElement>('[data-calibration-capture]')?.textContent)
      .toBe('Bắt đầu lại');
    expect(banner().dataset.tone).toBe('prompt');
    unmountInvalid();
  });

  it('illustration stays visible during look steps', () => {
    animationClock();
    const element = root();
    const pad = testGamepad();
    const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
    captureManualRequired(element, pad);
    expect(calibrationStep(element)).toBe('signal-left');
    const figure = () => element.querySelector<HTMLElement>('figure[data-controller-illustration]')!;
    const svg = () => figure().querySelector('svg')!;
    expect(figure().hidden).toBe(false);
    expect(svg().getAttribute('data-highlighted-part')).toBe('signal-left');
    const skip = element.querySelector<HTMLButtonElement>('[data-look-skip]')!;
    for (let step = 0; step < 19; step++) skip.click();
    expect(calibrationStep(element)).toBe('look-stick');
    expect(figure().hidden).toBe(false);
    expect(svg().getAttribute('data-controller-kind')).toBe('gamepad');
    expect(svg().getAttribute('data-highlighted-part')).toBe('look-stick');
    skip.click();
    expect(calibrationStep(element)).toBe('complete');
    expect(svg().getAttribute('data-highlighted-part')).toBe('none');
    unmount();
  });

  it('steering steps pass a direction', () => {
    animationClock();
    const element = root();
    const pad = testGamepad();
    const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
    const svg = () => element.querySelector('figure[data-controller-illustration] svg')!;
    expect(calibrationStep(element)).toBe('steering-left');
    expect(svg().querySelector('[data-direction-cue="left"]')).not.toBeNull();
    pad.axes[0] = -1; captureOnce(element);
    expect(calibrationStep(element)).toBe('steering-center');
    expect(svg().querySelector('[data-direction-cue]')).toBeNull();
    pad.axes[0] = 0; captureOnce(element);
    expect(calibrationStep(element)).toBe('steering-right');
    expect(svg().querySelector('[data-direction-cue="right"]')).not.toBeNull();
    unmount();
  });

  describe('saved positions checklist', () => {
    const rows = (element: HTMLElement) => [...element.querySelectorAll<HTMLElement>('[data-check-step]')];
    const tag = (row: HTMLElement) => row.querySelector('.calibration-check-tag')?.textContent;
    const MANUAL_IDS = ['steering-left', 'steering-center', 'steering-right', 'throttle-released',
      'throttle-pressed', 'brake-released', 'brake-pressed'];
    const LOOK_IDS = [...OPTIONAL_STEP_IDS];

    it('is collapsed and lists the path steps', () => {
      animationClock();
      const element = root();
      const unmount = mountCalibration(element, 0, () => [testGamepad()], vi.fn(), vi.fn());
      const toggle = element.querySelector<HTMLButtonElement>('[data-checklist-toggle]')!;
      const list = element.querySelector<HTMLElement>('[data-checklist]')!;
      expect(toggle.textContent).toContain(messages.calibrationChecklist);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.getAttribute('aria-controls')).toBe(list.id);
      expect(list.hidden).toBe(true);
      expect(rows(element).map((row) => row.dataset.checkStep))
        .toEqual([...MANUAL_IDS, ...LOOK_IDS, 'look-stick']);
      expect(element.querySelectorAll('.calibration details')).toHaveLength(1);
      expect(rows(element).slice(MANUAL_IDS.length).map((row) => row.querySelector('span')?.textContent))
        .toEqual([messages.checkSignalLeft, messages.checkSignalRight, messages.checkLookLeft,
          messages.checkLookRight, messages.checkLookBack, messages.checkRecenter, messages.checkPause,
          messages.checkMirror, messages.checkHeadlights, messages.checkWipers, messages.checkSeatbelt,
          messages.checkHazard, messages.checkIgnition, messages.checkAcknowledge, messages.checkViewCamera,
          messages.checkView360, messages.checkViewTrajectory, messages.checkViewSensors, messages.checkViewReversing,
          messages.checkLookStick]);
      unmount();
      const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
      const unmountProfile = mountCalibration(element, 0, () => [profileGamepad()], vi.fn(), vi.fn(), profile);
      expect(rows(element).map((row) => row.dataset.checkStep)).toEqual(
        ['steering-left', 'steering-right', 'throttle', 'brake', ...LOOK_IDS]);
      expect(element.querySelectorAll('details')).toHaveLength(1);
      unmountProfile();
    });

    it('rows follow progress', () => {
      animationClock();
      const element = root();
      const pad = testGamepad();
      const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
      pad.axes[0] = -1; captureOnce(element);
      pad.axes[0] = 0; captureOnce(element);
      const states = rows(element).map((row) => row.dataset.checkState);
      expect(states.slice(0, 3)).toEqual(['recorded', 'recorded', 'current']);
      expect(new Set(states.slice(3))).toEqual(new Set(['pending']));
      expect(tag(rows(element)[0]!)).toBe(messages.checklistRecorded);
      expect(tag(rows(element)[2]!)).toBe(messages.checklistCurrent);
      expect(tag(rows(element)[3]!)).toBe(messages.checklistPending);
      expect(rows(element)[1]!.textContent).toContain(messages.checkSteeringCenter);
      unmount();
    });

    it('look rows show binding or skipped', () => {
      const clock = animationClock();
      const element = root();
      const pad = testGamepad();
      pad.axes.splice(0, pad.axes.length, 0, 0, 0, 0);
      const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
      captureManualRequired(element, pad);
      const row = (id: string) => rows(element).find((item) => item.dataset.checkStep === id)!;
      expect(row('signal-left').dataset.checkState).toBe('current');
      pad.buttons[2]!.value = 0; clock.tick();
      pad.buttons[2]!.value = 1; clock.tick();
      pad.buttons[2]!.value = 0;
      element.querySelector<HTMLButtonElement>('[data-look-skip]')!.click();
      expect(row('signal-left').dataset.checkState).toBe('recorded');
      expect(tag(row('signal-left'))).toBe(`${messages.checklistRecorded} · ${messages.button} 2`);
      expect(row('signal-right').dataset.checkState).toBe('skipped');
      expect(tag(row('signal-right'))).toBe(messages.checklistSkipped);
      expect(row('look-left').dataset.checkState).toBe('current');
      for (let step = 0; step < 17; step++) element.querySelector<HTMLButtonElement>('[data-look-skip]')!.click();
      clock.tick(2);
      pad.axes[2] = 1; clock.tick(); pad.axes[2] = 0; clock.tick();
      pad.axes[3] = -1; clock.tick(); pad.axes[3] = 0;
      expect(tag(row('look-stick'))).toBe(`${messages.checklistRecorded} · ${messages.axis} 2 / 3`);
      unmount();
    });

    it('profile Skip shows the kept default; switching to manual clears it', () => {
      const clock = animationClock();
      const element = root();
      const pad = profileGamepad();
      const profile = controllerProfiles.find(({ id }) => id === 'xbox-series-x')!;
      const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn(), profile);
      verifyProfileRequired(clock, pad);
      element.querySelector<HTMLButtonElement>('[data-look-skip]')!.click();
      const signal = element.querySelector<HTMLElement>('[data-check-step="signal-left"]')!;
      expect(signal.dataset.checkState).toBe('recorded');
      expect(tag(signal)).toBe(`${messages.checklistRecorded} · ${messages.button} 4`);
      expect(element.querySelectorAll('[data-check-state="skipped"]')).toHaveLength(0);
      element.querySelector<HTMLButtonElement>('[data-manual-fallback]')!.click();
      expect(element.querySelectorAll('[data-check-state="recorded"]')).toHaveLength(0);
      unmount();
    });

    it('changing the manual kind clears skipped rows', () => {
      animationClock();
      const element = root();
      const pad = testGamepad();
      const unmount = mountCalibration(element, 0, () => [pad], vi.fn(), vi.fn());
      captureManualRequired(element, pad);
      element.querySelector<HTMLButtonElement>('[data-look-skip]')!.click();
      expect(element.querySelectorAll('[data-check-state="skipped"]')).toHaveLength(1);
      const kind = element.querySelector<HTMLSelectElement>('[data-illustration-kind]')!;
      kind.value = 'wheel';
      kind.dispatchEvent(new Event('change'));
      expect(element.querySelectorAll('[data-check-state="skipped"]')).toHaveLength(0);
      expect(calibrationStep(element)).toBe('steering-left');
      unmount();
    });

    it('toggle expands', () => {
      animationClock();
      const element = root();
      const unmount = mountCalibration(element, 0, () => [testGamepad()], vi.fn(), vi.fn());
      const toggle = element.querySelector<HTMLButtonElement>('[data-checklist-toggle]')!;
      toggle.click();
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(element.querySelector<HTMLElement>('[data-checklist]')!.hidden).toBe(false);
      unmount();
    });
  });

  it('paused option adds preview-paused', () => {
    animationClock();
    const element = root();
    const unmount = mountCalibration(element, 0, () => [testGamepad()], vi.fn(), vi.fn(), undefined,
      { paused: true });
    expect(element.querySelector('.calibration')?.classList.contains('preview-paused')).toBe(true);
    unmount();
    const unmountRunning = mountCalibration(element, 0, () => [testGamepad()], vi.fn(), vi.fn());
    expect(element.querySelector('.calibration')?.classList.contains('preview-paused')).toBe(false);
    unmountRunning();
  });
});

it('focuses explicit resume without exposing menu controls while paused', () => {
  const element = root();
  const action = vi.fn();
  const state = { kind: 'menu' } as const;
  mountScreen(element, state, context, action, { state, preview: 'paused' });
  expect(element.querySelector('select')).toBeNull();
  expect(document.activeElement?.textContent).toBe('Tiếp tục lái thử');
  [...element.querySelectorAll('button')].find((node) => node.textContent === 'Tiếp tục lái thử')?.click();
  expect(action).toHaveBeenCalledWith({ type: 'resume' });
});

it('offers only a route back to menu when WebGL is unsupported', () => {
  const element = root();
  mountScreen(element, {
    kind: 'error', messageKey: 'webglUnsupported', retryable: false,
  }, context, vi.fn());
  expect([...element.querySelectorAll('button:not(.popup-close)')].map((node) => node.textContent))
    .toEqual(['Quay lại menu']);
});

it('offers reload rather than in-place retry after context loss', () => {
  const element = root();
  mountScreen(element, {
    kind: 'error', messageKey: 'webglContextLost', retryable: true,
  }, context, vi.fn());
  expect([...element.querySelectorAll('button:not(.popup-close)')].map((node) => node.textContent))
    .toEqual(['Tải lại trang', 'Quay lại menu']);
});

it('lists the mirror adjustment key in the paused controls help', () => {
  const element = root();
  const lesson = { stageId: 1 as const, stepIndex: 0, stepDwellS: 0, parkingDwellS: 0,
    acknowledgedStepIds: [] };
  mountScreen(element, { kind: 'paused', lesson, reason: 'user' }, context, vi.fn());
  expect(element.textContent).toContain('M: chọn gương');
  expect(messages.keyboardExtra).toContain('{mirror}: chọn gương');
});

it('tells the driver the car must be stopped before adjusting a mirror', () => {
  expect(messages.mirrorAdjustBlocked).toContain('dừng');
  expect(messages.controlsHelp).toContain('khi xe đã dừng');
});

describe('near misses and actor collisions', () => {
  function mountRecap(summary: AttemptSummary) {
    const element = root();
    mountScreen(element, { kind: 'success', summary, historyStatus: 'persistent' }, context, vi.fn());
    return element;
  }

  it('lists the near-miss count and actor kinds', () => {
    const element = mountRecap({ ...recap, nearMisses: [
      { actorId: 'ped-stage2-crossing', atS: 3 }, { actorId: 'car-stage3-behind', atS: 9 },
    ] });
    expect(element.textContent).toContain(`${messages.historyNearMisses}2 (người đi bộ, ô tô)`);
  });

  it('shows the no-record value without near misses', () => {
    const element = mountRecap(recap);
    expect(element.textContent).toContain(`${messages.historyNearMisses}${messages.noRecordedValue}`);
  });

  it.each([
    ['car-stage3-behind', 'Xe ô tô đang di chuyển'],
    ['ped-stage2-crossing', 'Người đi bộ'],
  ])('names the %s collision obstacle', (obstacleId, label) => {
    const element = mountRecap({ ...recap, outcome: 'fail', failureReason: 'collision', obstacleId });
    expect(element.textContent).toContain(`${messages.historyObstacle}${label}`);
    expect(element.textContent).not.toContain(obstacleId);
  });
});

it('commits seat sliders on release and resets the seat from view settings', () => {
  const element = root();
  const action = vi.fn();
  const view = mountViewSettings(element, {
    ...context.settings, seatPositions: { sedan: { foreAftCm: 4, heightCm: -2 } },
  }, 'view', action, { seat: { vehicleId: 'sedan', adjustable: true } });
  const foreAft = element.querySelector<HTMLInputElement>('#seat-fore-aft')!;
  const height = element.querySelector<HTMLInputElement>('#seat-height')!;
  expect(element.querySelector('label[for="seat-fore-aft"]')?.textContent).toBe(messages.seatForeAft);
  expect([foreAft.min, foreAft.max, foreAft.step, foreAft.value]).toEqual(['-10', '10', '1', '4']);
  expect([height.min, height.max, height.value]).toEqual(['-3', '5', '-2']);
  expect(element.querySelector<HTMLElement>('#seat-adjust-hint')!.hidden).toBe(true);

  foreAft.value = '-7';
  foreAft.dispatchEvent(new Event('input'));
  expect(action).not.toHaveBeenCalled();
  foreAft.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({ type: 'set-seat', seat: { foreAftCm: -7, heightCm: -2 } });
  height.value = '5';
  height.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({ type: 'set-seat', seat: { foreAftCm: -7, heightCm: 5 } });

  element.querySelector<HTMLButtonElement>('#reset-seat')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'reset-seat' });
  expect([foreAft.value, height.value]).toEqual(['0', '0']);
  view.dispose();

  mountViewSettings(element, context.settings, 'view', action,
    { seat: { vehicleId: 'cuv', adjustable: true } });
  expect(element.querySelector<HTMLInputElement>('#seat-height')!.max).toBe('3');
});

it('disables the seat controls with a hint when the car is not held', () => {
  const element = root();
  mountViewSettings(element, context.settings, 'view', vi.fn(),
    { seat: { vehicleId: 'sedan', adjustable: false } });
  for (const id of ['#seat-fore-aft', '#seat-height', '#reset-seat']) {
    expect(element.querySelector<HTMLInputElement>(id)!.disabled).toBe(true);
  }
  const hint = element.querySelector<HTMLElement>('#seat-adjust-hint')!;
  expect(hint.hidden).toBe(false);
  expect(hint.textContent).toBe(messages.seatAdjustBlocked);
  expect(element.querySelector('#driver-fov')?.hasAttribute('disabled')).toBe(false);
});

it('suggests setting up look buttons for a calibration that has none', () => {
  const element = root();
  const setup = {
    source: 'gamepad' as const, index: 0, devices: [{ index: 0, id: 'wheel' }],
    ready: true, savedCalibrationAvailable: false,
    lookButtonsMissing: true, profiles: controllerProfiles, matchedProfileId: null,
  };
  const view: ShellView = {
    state: { kind: 'menu' }, preview: 'closed',
    overlay: { kind: 'settings', tab: 'input', returnTo: { kind: 'menu' } },
  };
  const settings = { ...context, settings: { ...context.settings, inputSource: 'gamepad' as const } };
  const unmount = mountScreen(element, view.state, settings, vi.fn(), view, setup);
  const notice = element.querySelector('#look-buttons-notice');
  expect(notice?.textContent).toBe(messages.lookButtonsNotice);
  // Lesson 5 is the first medium lesson: from there a missed reverse check fails.
  expect(messages.lookButtonsNotice).toContain('Từ giai đoạn 5');
  expect(notice?.getAttribute('role')).toBe('status');
  expect(notice?.classList.contains('popup-callout')).toBe(true);
  expect(notice?.classList.contains('popup-callout--warn')).toBe(true);
  unmount();
  mountScreen(element, view.state, settings, vi.fn(), view, { ...setup, lookButtonsMissing: false });
  expect(element.querySelector('#look-buttons-notice')).toBeNull();
});

describe('observation checklist', () => {
  const prompt = {
    moment: 'reverse', side: null,
    required: ['mirror-rear', 'mirror-left', 'shoulder-left'],
    done: ['mirror-rear', 'mirror-left'],
  } as const;
  function checklist(run: (hud: ReturnType<typeof mountHud>) => void) {
    const element = root();
    const hud = mountHud(element, vi.fn());
    run(hud);
    const node = element.querySelector<HTMLElement>('#observation-checklist')!;
    const result = { hidden: node.hidden, text: node.textContent, role: node.getAttribute('role'),
      live: node.getAttribute('aria-live'), previous: node.previousElementSibling?.id };
    hud.dispose();
    return result;
  }
  it('lists the targets with a tick on those done under full guidance', () => {
    const r = checklist((hud) => hud.updateObservation(prompt, 'full'));
    expect(r).toEqual({
      hidden: false, role: 'status', live: 'polite', previous: 'lesson-strip',
      text: 'Quan sát trước khi lùi: ✓ Gương chiếu hậu trong · ✓ Gương trái · Ngoái qua vai trái',
    });
  });
  it('shows only the short line under reduced guidance', () => {
    const r = checklist((hud) => hud.updateObservation(prompt, 'reduced'));
    expect(r.hidden).toBe(false);
    expect(r.text).toBe('Quan sát xung quanh');
  });
  it.each([['on-request', prompt], ['full', null]] as const)('is hidden for %s / %s', (guidance, value) => {
    const r = checklist((hud) => {
      hud.updateObservation(prompt, 'full');
      hud.updateObservation(value, guidance);
    });
    expect(r.hidden).toBe(true);
    expect(r.text).toBe('');
  });
});

describe('observation recap', () => {
  const summary: AttemptSummary = {
    ...recap, outcome: 'fail', failureReason: 'missed-observation',
    observations: [
      { moment: 'moving-off', atS: 1, side: 'left', performed: ['mirror-rear', 'shoulder-left'], missed: [] },
      { moment: 'reverse', atS: 5, side: null, performed: ['mirror-rear'], missed: ['rear-window'] },
      { moment: 'reverse', atS: 9, side: null, performed: ['mirror-left'], missed: ['rear-window', 'mirror-rear'] },
      { moment: 'signal-right', atS: 12, side: 'right', performed: ['mirror-right'], missed: [] },
    ],
  };
  it('renders one row per record and names the missed targets in the failure row', () => {
    const element = root();
    mountScreen(element, {
      kind: 'history-detail', record: { id: 'a', completedAt: '2026-11-04T10:00:00.000Z', summary },
      status: 'persistent', resetRequested: false,
    }, context, vi.fn());
    const text = element.textContent!;
    expect(text).toContain('Xuất phát✓ Gương chiếu hậu trong · ✓ Ngoái qua vai trái');
    expect(text).toContain('Lùi xe lần 1✓ Gương chiếu hậu trong · ✗ Nhìn kính sau');
    expect(text).toContain('Lùi xe lần 2✗ Gương chiếu hậu trong · ✓ Gương trái · ✗ Nhìn kính sau');
    expect(text).toContain('Xi-nhan phải✓ Gương phải');
    expect(text).toContain('Không quan sát đủ trước khi lùi xe: Gương chiếu hậu trong, Nhìn kính sau');
  });
  it('puts the Quan sát heading before the first observation row', () => {
    const element = root();
    mountScreen(element, {
      kind: 'history-detail', record: { id: 'a', completedAt: '2026-11-04T10:00:00.000Z', summary },
      status: 'persistent', resetRequested: false,
    }, context, vi.fn());
    const heading = [...element.querySelectorAll('h3')].find((node) => node.textContent === 'Quan sát')!;
    const first = [...element.querySelectorAll('dt')].find((node) => node.textContent === 'Xuất phát')!;
    expect(heading).toBeDefined();
    expect(heading.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const failure = [...element.querySelectorAll('dt')].find((node) => node.textContent === messages.historyFailure)!;
    expect(failure.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('names the missed targets in the fail screen headline and gives the observation tip', () => {
    const element = root();
    mountScreen(element, { kind: 'fail', summary, historyStatus: 'persistent' }, context, vi.fn());
    expect(element.querySelector('[data-recap-outcome]')?.textContent)
      .toBe('Không quan sát đủ trước khi lùi xe: Gương chiếu hậu trong, Nhìn kính sau');
    expect(element.querySelector('[data-practice-tip] p')?.textContent).toBe(messages.practiceMissedObservation);
  });
  it('adds no rows without observations', () => {
    const element = root();
    mountScreen(element, {
      kind: 'history-detail', record: { id: 'a', completedAt: '2026-11-04T10:00:00.000Z', summary: recap },
      status: 'persistent', resetRequested: false,
    }, context, vi.fn());
    expect(element.textContent).not.toContain('Quan sát');
  });
});

describe('seatbelt, hazard and ignition on the telemetry panel', () => {
  const base: VehicleTelemetry = {
    simulationTimeS: 1, vehicleId: 'sedan',
    pose: { positionM: [0, 0.52, 4], rotation: [0, 0, 0, 1] },
    headingRad: 0, signedSpeedMps: 5, totalSpeedMps: 5, angularSpeedRadps: 0,
    steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'D',
    parkingBrake: true, headlights: true, wipers: true, ignition: true, seatbelt: false, hazard: false,
    indicator: 'off', brake: 0,
  };
  const mount = () => {
    const element = root();
    const hud = mountHud(element, vi.fn());
    const lamp = (name: string) => element.querySelector<HTMLElement>(`[data-lamp="${name}"]`)!;
    const field = (name: string) => element.querySelector<HTMLElement>(`[data-telemetry="${name}"]`)!;
    return { element, hud, lamp, field,
      hint: element.querySelector<HTMLElement>('#weather-hint')!,
      panel: element.querySelector<HTMLElement>('#telemetry')! };
  };

  it('lights the seatbelt lamp while unbuckled and names the new lamps', () => {
    const { hud, lamp } = mount();
    hud.update(base, 'keyboard');
    expect(lamp('seatbelt').dataset.on).toBe('true');
    expect(lamp('seatbelt').title).toBe(messages.seatbelt);
    expect(lamp('hazard').title).toBe(messages.hazard);
    hud.update({ ...base, seatbelt: true }, 'keyboard');
    expect(lamp('seatbelt').dataset.on).toBe('false');
    hud.dispose();
  });

  it('lights both arrows and the hazard lamp for hazard, and only the set side for a signal', () => {
    const { hud, lamp } = mount();
    hud.update({ ...base, hazard: true }, 'keyboard');
    expect([lamp('hazard').dataset.on, lamp('left').dataset.on, lamp('right').dataset.on])
      .toEqual(['true', 'true', 'true']);
    hud.update({ ...base, hazard: false, indicator: 'left' }, 'keyboard');
    expect([lamp('hazard').dataset.on, lamp('left').dataset.on, lamp('right').dataset.on])
      .toEqual(['false', 'true', 'false']);
    hud.dispose();
  });

  it('dims the panel with ignition off, keeps hazard, and restores everything when on again', () => {
    const { hud, lamp, field, panel } = mount();
    hud.update({ ...base, indicator: 'left' }, 'keyboard');
    expect(panel.dataset.ignition).toBe('on');
    expect(field('speed').textContent).toBe('18 km/h');
    hud.update({ ...base, indicator: 'left', ignition: false }, 'keyboard');
    expect(panel.dataset.ignition).toBe('off');
    // The text stays (so the panel keeps its size); CSS hides it. The engaged gear is not lit.
    expect(panel.querySelectorAll('.gear-cell[data-active="true"]')).toHaveLength(0);
    for (const name of ['headlights', 'wipers', 'seatbelt', 'left', 'right', 'hazard']) {
      expect(lamp(name).dataset.on, name).toBe('false');
    }
    expect(field('parking-brake').dataset.on).toBe('false');
    hud.update({ ...base, ignition: false, hazard: true }, 'keyboard');
    expect([lamp('hazard').dataset.on, lamp('left').dataset.on, lamp('right').dataset.on])
      .toEqual(['true', 'true', 'true']);
    expect(lamp('headlights').dataset.on).toBe('false');
    hud.update(base, 'keyboard');
    expect(panel.dataset.ignition).toBe('on');
    expect(field('speed').textContent).toBe('18 km/h');
    expect(lamp('headlights').dataset.on).toBe('true');
    hud.dispose();
  });

  it('shows the engine-off hint above the panel, and the weather hint comes back with ignition', () => {
    const { hud, hint } = mount();
    hud.updateWeatherHint('wipersHint');
    hud.update({ ...base, ignition: false }, 'keyboard');
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toBe(formatControls(messages.engineOffHint));
    hud.update(base, 'keyboard');
    expect(hint.textContent).toBe(formatControls(messages.wipersHint));
    hud.updateWeatherHint(null);
    expect(hint.hidden).toBe(true);
    hud.update({ ...base, ignition: false }, 'keyboard');
    expect(hint.hidden).toBe(false);
    hud.update(null, 'keyboard');
    expect(hint.hidden).toBe(true);
    hud.dispose();
  });

  it('names the engine start control for the device in use (#100)', () => {
    const { hud, hint } = mount();
    const off = { ...base, ignition: false };
    setDeviceContext(gamepadContext({ switches: NO_BUTTONS }));
    hud.update(off, 'gamepad');
    expect(hint.textContent).toBe('Động cơ tắt: nhấn R3 + D-pad Phải để khởi động');
    setDeviceContext(gamepadContext({ switches: { ...NO_BUTTONS, ignition: 9 } }));
    expect(hint.textContent).toBe('Động cơ tắt: nhấn nút 9 để khởi động');
    setDeviceContext(DEFAULT_DEVICE_CONTEXT);
    expect(hint.textContent).toBe('Động cơ tắt: nhấn I để khởi động');
    // No chord and no calibrated button (a wheel without one): only the keyboard key remains.
    setDeviceContext(gamepadContext({ kind: 'wheel', switches: { ...NO_BUTTONS, chord: false } }));
    expect(hint.textContent).toBe('Động cơ tắt: nhấn I (bàn phím) để khởi động');
    hud.dispose();
  });
});

