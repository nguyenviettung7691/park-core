// @vitest-environment jsdom
import { getDeviceContext } from './ui/control-text';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { scenarios } from './lessons/scenarios';
import { createGraphicsOffer } from './graphics-offer';
import { createGraphicsOfferRecord } from './storage/graphics-offer';
import { vi as messages } from './messages';
import {
  PreviewStartError, type Preview, type PreviewEvents, type PreviewSessionMode,
} from './render/preview';
import { testGamepad } from './test/gamepad';
import { choose, chosen } from './test/menu-choices';
import type { AttemptSummary, SensorSnapshot, VehicleTelemetry } from './contracts';
import type { AppObservation } from './app-observation';
import type { OfflineController, OfflineStatus } from './pwa/offline';
import type { InstallController } from './pwa/install';
import type { AssetLoadProgress, SceneAssets, ScreenAction } from './runtime-types';
import { collidersForEnvironment } from './world/colliders';
import { profiles } from './vehicle/profiles';
import { buildPrototypeScene } from './render/prototype';
import { AssetLoadError } from './world/assets';
import { createPersistence, type StoragePort } from './storage/persistence';
import { createOnboarding } from './storage/onboarding';
import type {
  AttemptHistorySnapshot, AttemptHistoryStore, PersistenceRecord,
} from './runtime-types';

const FREE_DRIVE_START = 'Bắt đầu lái tự do';

// The app exposes no dispatch handle; capture the action sink it hands to the HUD.
const dispatched = vi.hoisted(() => ({ onAction: undefined as ((action: unknown) => void) | undefined }));
vi.mock('./ui/hud', async (importActual) => {
  const actual = await importActual<typeof import('./ui/hud')>();
  return {
    ...actual,
    mountHud: (root: HTMLElement, onAction: (action: ScreenAction) => void) => {
      dispatched.onAction = onAction as (action: unknown) => void;
      return actual.mountHud(root, onAction);
    },
  };
});

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function fixture() {
  const root = document.createElement('div');
  document.body.append(root);
  let live = 0;
  let lockResult = true;
  let lockRequest: () => Promise<boolean> = async () => lockResult;
  let events: PreviewEvents | undefined;
  const previews: Preview[] = [];
  const prototypes: unknown[] = [];
  const modes: (PreviewSessionMode | undefined)[] = [];
  const factory = vi.fn((
    canvas: HTMLCanvasElement, _container: HTMLElement, handlers: PreviewEvents, prototype: unknown,
    _overrides?: unknown, mode?: PreviewSessionMode,
  ) => {
    expect(canvas.isConnected).toBe(true);
    events = handlers;
    prototypes.push(prototype);
    modes.push(mode);
    const sceneAssets = (prototype as { sceneAssets?: SceneAssets }).sceneAssets;
    live++;
    let disposed = false;
    const preview: Preview = {
      resume: vi.fn(() => true),
      putBack: vi.fn(() => true),
      pause: vi.fn(),
      enqueue: vi.fn(),
      unlockAudio: vi.fn(),
      requestPointerLock: vi.fn(() => lockRequest()),
      updateSettings: vi.fn(),
      recenterView: vi.fn(),
      viewCentred: vi.fn(() => false),
      setSeatOffset: vi.fn(),
      seatAdjustAllowed: vi.fn(() => true),
      setMirrorOffsets: vi.fn(),
      resetMirrors: vi.fn(),
      selectSource: vi.fn(),
      setCalibration: vi.fn(),
      dispose: vi.fn(() => {
        if (!disposed) {
          disposed = true;
          live--;
          sceneAssets?.dispose();
        }
      }),
    };
    previews.push(preview);
    return preview;
  });
  return {
    root, factory, previews, prototypes, modes,
    app(overrides: Parameters<typeof createApp>[1] = {}) {
      return createApp(root, {
        createOnboarding: () => ({
          snapshot: () => ({ dismissed: true, status: 'persistent' }),
          dismiss: () => ({ dismissed: true, status: 'persistent' }),
          reset: () => ({ dismissed: false, status: 'persistent' }),
        }),
        createPreview: factory,
        loadSceneAssets: async () => makeSceneAssets(),
        carPreview: { show() {}, hide() {}, release() {} },
        ...overrides,
      });
    },
    setLockResult(value: boolean) { lockResult = value; },
    setLockRequest(request: () => Promise<boolean>) { lockRequest = request; },
    async flush() { await Promise.resolve(); await Promise.resolve(); },
    get live() { return live; },
    get events() {
      if (!events) throw new Error('No preview events');
      return events;
    },
    async openPreview() {
      this.click(FREE_DRIVE_START);
      await this.flush();
    },
    /** Driving holds pointer lock, so the menu button lives in the pause panel: pause, then leave. */
    leaveRunning() {
      this.events.onPaused('focus');
      this.click('Quay lại menu');
    },
    click(text: string) {
      const button = [...root.querySelectorAll('button')].find((node) => node.textContent === text);
      if (!button) throw new Error(`Button missing: ${text}`);
      button.click();
    },
  };
}

function fakeOffline() {
  let current: OfflineStatus = { ready: false, checking: false, fetching: false, updateReady: false, outdated: false };
  const listeners = new Set<() => void>();
  const unsubscribe = vi.fn();
  const controller: OfflineController = {
    start: vi.fn(async () => {}),
    status: () => current,
    subscribe: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => { unsubscribe(); listeners.delete(listener); };
    }),
    checkForUpdate: vi.fn(),
    applyUpdate: vi.fn(),
    reload: vi.fn(),
  };
  return {
    controller, unsubscribe,
    emit(change: Partial<OfflineStatus>) {
      current = { ...current, ...change };
      for (const listener of [...listeners]) listener();
    },
  };
}

function makeSceneAssets() {
  return buildPrototypeScene(profiles.sedan, collidersForEnvironment('garage')).assets;
}

const attemptSummary: AttemptSummary = {
  stageId: 1,
  vehicleId: 'sedan',
  outcome: 'success',
  failureReason: null,
  obstacleId: null,
  elapsedSimulationS: 4,
  closestSampledClearanceM: null,
  peakSpeedMps: 0.5,
  directionChanges: 0, curbTouches: 0, nearMisses: [], observations: [],
  acknowledgedStepIds: ['survey-space'],
  usedAids: [],
};

it('shows fresh onboarding without loading a simulation and remembers explicit skip', () => {
  const f = fixture();
  const store = createOnboarding(() => localStorage);
  const app = f.app({ createOnboarding: () => store });
  expect(f.root.querySelector('[data-screen="onboarding"]')).not.toBeNull();
  expect(f.factory).not.toHaveBeenCalled();
  f.click('Bỏ qua hướng dẫn');
  expect(f.root.querySelector('#start-stage')).not.toBeNull();
  app.dispose();
  const again = f.app({ createOnboarding: () => createOnboarding(() => localStorage) });
  expect(f.root.querySelector('#start-stage')).not.toBeNull();
  again.dispose();
});

it('tutorial-go jumps between onboarding steps from the stepper', () => {
  const f = fixture();
  const app = f.app({ createOnboarding: () => createOnboarding(() => localStorage) });
  expect(f.root.querySelector('[data-onboarding-step="0"]')).not.toBeNull();
  f.root.querySelector<HTMLButtonElement>('[data-step-tab="2"]')!.click();
  expect(f.root.querySelector('[data-onboarding-step="2"]')).not.toBeNull();
  f.root.querySelector<HTMLButtonElement>('[data-step-tab="0"]')!.click();
  expect(f.root.querySelector('[data-onboarding-step="0"]')).not.toBeNull();
  app.dispose();
});

it('close from settings opened by onboarding returns to onboarding', () => {
  const f = fixture();
  const app = f.app({ createOnboarding: () => createOnboarding(() => localStorage) });
  f.click(messages.tutorialNext);
  // A real click focuses the button first; jsdom's click() does not.
  [...f.root.querySelectorAll('button')].find((b) => b.textContent === messages.inputSetup)!.focus();
  f.click(messages.inputSetup);
  expect(f.root.querySelector('[data-screen="settings"]')).not.toBeNull();
  f.root.querySelector<HTMLButtonElement>(`button[aria-label="${messages.popupClose}"]`)!.click();
  expect(f.root.querySelector('[data-screen="settings"]')).toBeNull();
  expect(f.root.querySelector('[data-onboarding-step="1"]')).not.toBeNull();
  expect(document.activeElement?.textContent).toBe(messages.inputSetup);
  app.dispose();
});

it('returns from replay and device setup to pause without resuming or changing progress', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  f.events.onPaused('user');
  vi.mocked(f.previews[0]!.resume).mockClear();
  f.click('Trợ giúp');
  f.click('Xem lại hướng dẫn');
  f.click('Tiếp theo');
  f.click('Thiết lập điều khiển');
  f.click('Quay lại');
  expect(f.root.querySelector('[data-onboarding-step="1"]')).not.toBeNull();
  f.click('Bỏ qua hướng dẫn');
  expect(f.root.querySelector('[data-screen="menu"]')).not.toBeNull();
  expect(f.previews[0]!.resume).not.toHaveBeenCalled();
  expect(f.root.querySelector('#simulation')).not.toBeNull();
  app.dispose();
});

it('retains corrupt tutorial data until confirmation and keeps its warning after skip', () => {
  const f = fixture();
  localStorage.setItem('park-core.onboarding.v1', '{');
  const app = f.app({ createOnboarding: () => createOnboarding(() => localStorage) });
  f.click('Bỏ qua hướng dẫn');
  expect(f.root.querySelector('[role="alert"]')?.textContent).toContain('Hướng dẫn làm quen');
  f.click('Trợ giúp');
  f.click('Đặt lại hướng dẫn');
  f.click('Hủy');
  expect(localStorage.getItem('park-core.onboarding.v1')).toBe('{');
  f.click('Đặt lại hướng dẫn');
  f.click('Xác nhận đặt lại hướng dẫn');
  expect(localStorage.getItem('park-core.onboarding.v1')).toBeNull();
  app.dispose();
});

it('does not replace an unresolved audio warning with a routine shift notice', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  f.events.onNotice('audioUnavailable');
  f.events.onNotice('gearRejected');
  expect(f.root.querySelector('#status-message')?.textContent).toContain('Âm thanh cảnh báo không khả dụng');
  app.dispose();
});

function appHistory(
  records: AttemptHistorySnapshot['records'] = [],
  appendStatus: 'persistent' | 'session-only' | 'reset-required' = 'persistent',
) {
  let nextId = 0;
  const store: AttemptHistoryStore = {
    list: vi.fn(async () => ({ records, status: 'persistent' as const })),
    append: vi.fn(async (summary) => ({
      record: {
        id: `attempt-${++nextId}`,
        completedAt: '2026-11-04T10:00:00.000Z',
        summary,
      },
      status: appendStatus,
    })),
    reset: vi.fn(async () => 'persistent' as const),
  };
  return store;
}

function appPersistence(
  seed: Partial<Record<PersistenceRecord, string>> = {},
  failWrites = false,
) {
  const keys: Record<PersistenceRecord, string> = {
    progress: 'park-core.progress.v1',
    settings: 'park-core.settings.v1',
    calibration: 'park-core.calibration.v1',
  };
  const values = new Map<string, string>();
  for (const record of ['progress', 'settings', 'calibration'] as const) {
    const value = seed[record];
    if (value !== undefined) values.set(keys[record], value);
  }
  const storage: StoragePort = {
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (failWrites) throw new Error('quota exceeded');
      values.set(key, value);
    },
    removeItem: (key) => { values.delete(key); },
  };
  const store = createPersistence(() => storage);
  return {
    store,
    values,
    saveProgress: vi.spyOn(store, 'saveProgress'),
    saveSettings: vi.spyOn(store, 'saveSettings'),
    saveCalibrations: vi.spyOn(store, 'saveCalibrations'),
    resetRecord: vi.spyOn(store, 'resetRecord'),
    recordConfirmedStageSuccess: vi.spyOn(store, 'recordConfirmedStageSuccess'),
  };
}

it('hydrates persisted progress, vehicle and settings before showing the stage menu', async () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({ version: 1, completedStages: [1], lastVehicle: 'cuv' }),
    settings: JSON.stringify({
      version: 1, volume: 0.25, muted: true, driverFovDeg: 70,
      cameraMode: 'chase', overhead: true, trajectory: true,
      inputSource: 'keyboard', resolutionScale: 1,
    }),
  });
  const app = f.app({ createPersistence: () => persistence.store });

  expect(chosen(f.root, 'vehicle')).toBe('cuv');
  expect(f.root.querySelector('[data-stage-id="2"]')?.getAttribute('aria-pressed')).toBe('true');
  expect(f.root.querySelector<HTMLButtonElement>('[data-stage-id="2"]')?.disabled).toBe(false);
  f.click(FREE_DRIVE_START);
  await f.flush();
  expect(f.prototypes[0]).toMatchObject({
    vehicleId: 'cuv',
    settings: { volume: 0.25, cameraMode: 'chase', overhead: true, trajectory: true },
  });
  app.dispose();
});

it('holds lesson assets on the briefing screen until the learner explicitly starts driving', async () => {
  const f = fixture();
  const app = f.app();

  f.click('Bắt đầu bài học');
  await f.flush();

  expect(f.root.textContent).toContain('Giai đoạn 1 — Garage: khu thử xe');
  expect(f.factory).not.toHaveBeenCalled();
  expect(f.root.querySelector('#screen-layer canvas')).toBeNull();
  f.click('Bắt đầu lái');
  await f.flush();
  expect(f.factory).toHaveBeenCalledOnce();
  expect(f.modes[0]).toMatchObject({ kind: 'lesson', scenario: { stageId: 1 } });
  app.dispose();
});

it('records each lesson outcome once and awards progression only on success', async () => {
  const f = fixture();
  const persistence = appPersistence();
  const history = appHistory();
  const app = f.app({
    createPersistence: () => persistence.store,
    createAttemptHistoryStore: () => history,
  });
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  f.events.onAttemptOutcome!(attemptSummary);
  f.events.onAttemptOutcome!(attemptSummary);
  await f.flush();

  expect(persistence.recordConfirmedStageSuccess).toHaveBeenCalledOnce();
  expect(persistence.recordConfirmedStageSuccess).toHaveBeenCalledWith(1);
  expect(history.append).toHaveBeenCalledOnce();
  expect(history.append).toHaveBeenCalledWith(attemptSummary);
  expect(f.root.textContent).toContain('Hoàn thành bài học');
  expect(f.root.textContent).toContain('Lịch sử được lưu');
  f.click('Về hành trình');
  expect(f.root.querySelector('[data-stage-id="2"]')?.getAttribute('aria-pressed')).toBe('true');
  app.dispose();
});

describe('menu lesson preview', () => {
  function previewApp() {
    const f = fixture();
    const persistence = appPersistence({
      progress: JSON.stringify({ version: 1, completedStages: [1], lastVehicle: 'sedan' }),
    });
    const app = f.app({ createPersistence: () => persistence.store });
    const card = (id: number) => f.root.querySelector<HTMLButtonElement>(`[data-stage-id="${id}"]`)!;
    const start = () => f.root.querySelector<HTMLButtonElement>('#start-stage')!;
    return { f, app, card, start };
  }

  it('preview-stage on a locked stage shows it without changing the selection', () => {
    const { app, card, start } = previewApp();
    card(6).click();
    expect(card(6).getAttribute('aria-pressed')).toBe('true');
    expect(card(6).dataset.locked).toBe('true');
    expect(start().disabled).toBe(true);
    card(2).click();
    expect(card(2).getAttribute('aria-pressed')).toBe('true');
    expect(card(6).getAttribute('aria-pressed')).toBe('false');
    expect(start().disabled).toBe(false);
    app.dispose();
  });

  it('preview survives vehicle change and save', () => {
    const { f, app, card } = previewApp();
    card(6).click();
    choose(f.root, 'vehicle', 'cuv');
    expect(card(6).getAttribute('aria-pressed')).toBe('true');
    app.dispose();
  });

  it.each([['vehicle', 'cuv'], ['input-source', 'gamepad'], ['free-drive-map', 'park'], ['free-drive-weather', 'fog']])(
    'choosing a %s redraws the menu and keeps focus on the new choice', (group, value) => {
      const { f, app } = previewApp();
      const before = f.root.querySelector(`#${group}`);
      choose(f.root, group, value);
      expect(f.root.querySelector(`#${group}`)).not.toBe(before);
      expect(chosen(f.root, group)).toBe(value);
      expect(document.activeElement?.id).toBe(`${group}-${value}`);
      app.dispose();
    });

  describe('the turning car (#133)', () => {
    function turningCar(overrides: Parameters<ReturnType<typeof fixture>['app']>[0] = {}) {
      const f = fixture();
      const calls: string[] = [];
      const carPreview = {
        show: vi.fn((host: HTMLElement, id: string) => {
          expect(host.isConnected && host.matches('[data-car-preview]')).toBe(true);
          calls.push(`show ${id}`);
        }),
        hide: vi.fn(() => { calls.push('hide'); }),
        release: vi.fn(() => { calls.push('release'); }),
      };
      const app = f.app({
        carPreview,
        loadSceneAssets: async () => { calls.push('load'); return makeSceneAssets(); },
        ...overrides,
      });
      return { f, app, calls };
    }

    it('keeps the focus on the car when the menu is drawn again around it (#231)', () => {
      const canvas = Object.assign(document.createElement('canvas'), { id: 'menu-car', tabIndex: 0 });
      const { f, app } = turningCar({
        carPreview: { show: (host) => { host.append(canvas); }, hide: () => { canvas.remove(); }, release() {} },
      });
      // With the keyboard chosen, a controller that is plugged in draws nothing anew.
      choose(f.root, 'input-source', 'gamepad');
      canvas.focus();
      const menu = f.root.querySelector('.menu-shell');
      window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: { index: 0, id: 'pad' } }));
      expect(f.root.querySelector('.menu-shell')).not.toBe(menu);
      expect(document.activeElement).toBe(canvas);
      app.dispose();
    });

    it('shows the chosen car in every menu it draws', () => {
      const { f, app, calls } = turningCar();
      expect(calls).toEqual(['show sedan']);
      choose(f.root, 'vehicle', 'cuv');
      expect(calls.at(-1)).toBe('show cuv');
      expect(calls).not.toContain('hide');
      app.dispose();
    });

    it('rests while a popup covers the menu', () => {
      const { f, app, calls } = turningCar();
      f.click('Cài đặt');
      expect(calls.at(-1)).toBe('hide');
      f.root.querySelector<HTMLButtonElement>('.popup-close')!.click();
      expect(calls.at(-1)).toBe('show sedan');
      app.dispose();
    });

    it('gives up its graphics before a drive loads, and comes back with the menu', async () => {
      const { f, app, calls } = turningCar();
      await f.openPreview();
      expect(calls.indexOf('release')).toBeGreaterThan(0);
      expect(calls.indexOf('release')).toBeLessThan(calls.indexOf('load'));
      expect(calls.slice(calls.indexOf('release'))).not.toContain('show sedan');
      f.leaveRunning();
      expect(calls.at(-1)).toBe('show sedan');
      app.dispose();
      expect(calls.at(-1)).toBe('release');
    });

    it('loads no model once another release took over this tab', () => {
      const offline = fakeOffline();
      offline.emit({ outdated: true });
      const { app, calls } = turningCar({ offline: offline.controller });
      expect(calls.some((call) => call.startsWith('show'))).toBe(false);
      app.dispose();
    });
  });

  it('a choice keeps the menu scrolled where it was', () => {
    const { f, app } = previewApp();
    const layer = f.root.querySelector<HTMLElement>('#screen-layer')!;
    let top = 640;
    // As a browser does when the content goes away for a moment.
    const observer = vi.spyOn(Element.prototype, 'remove').mockImplementation(function remove(this: Element) {
      if (this.matches('main')) top = 0;
      this.parentNode?.removeChild(this);
    });
    Object.defineProperty(layer, 'scrollTop', { get: () => top, set: (value: number) => { top = value; } });
    choose(f.root, 'free-drive-map', 'park');
    expect(top).toBe(640);
    observer.mockRestore();
    app.dispose();
  });

  it('publishes the selected input source and controller kind as the device context', () => {
    const f = fixture();
    const app = f.app({ getGamepads: () => [testGamepad()] });
    expect(getDeviceContext().source).toBe('keyboard');
    choose(f.root, 'input-source', 'gamepad');
    expect(getDeviceContext().source).toBe('gamepad');
    expect(getDeviceContext().kind).toBe('gamepad');
    choose(f.root, 'input-source', 'keyboard');
    expect(getDeviceContext().source).toBe('keyboard');
    app.dispose();
  });

  it('opens an information popup and returns focus to its footer item', () => {
    const f = fixture();
    const app = f.app();
    const item = [...f.root.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === 'Bảo mật')!;
    item.focus();
    item.click();
    expect(f.root.querySelector('[data-screen="info"] h1')?.textContent).toBe('Bảo mật');
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }));
    expect(f.root.querySelector('[data-screen="menu"]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Bảo mật');
    app.dispose();
  });

  it('device controls keep keyboard focus across redraws', () => {
    const f = fixture();
    const pad = testGamepad();
    const app = f.app({ getGamepads: () => [pad] });
    choose(f.root, 'input-source', 'gamepad');
    expect(document.activeElement?.id).toBe('input-source-gamepad');
    const scan = [...f.root.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === messages.discoverDevices)!;
    scan.focus();
    scan.click();
    expect((document.activeElement as HTMLElement | null)?.textContent).toBe(messages.discoverDevices);
    app.dispose();
  });

  it.each(['settings', 'pause'])('device controls of the %s panel keep keyboard focus across redraws (#175)', async (place) => {
    const f = fixture();
    const pad = testGamepad();
    const app = f.app({ getGamepads: () => [pad] });
    await f.openPreview();
    f.events.onPaused('focus');
    if (place === 'settings') { f.click('Cài đặt'); f.click(messages.inputTab); }
    const change = (id: string, value: string) => {
      const select = f.root.querySelector<HTMLSelectElement>(`select#${id}`)!;
      select.focus();
      select.value = value;
      select.dispatchEvent(new Event('change'));
    };
    change('input-source', 'gamepad');
    expect(document.activeElement?.id).toBe('input-source');
    change('input-device', '0');
    expect(document.activeElement?.id).toBe('input-device');
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
    expect(document.activeElement?.id).toBe('input-device');
    if (place === 'settings') {
      const scan = f.root.querySelector<HTMLButtonElement>('#discover-devices')!;
      scan.focus();
      scan.click();
      expect(document.activeElement?.id).toBe('discover-devices');
    }
    change('input-source', 'keyboard');
    expect(document.activeElement?.id).toBe('input-source');
    app.dispose();
  });

  it('a settings tab chosen with an arrow key still takes the focus', async () => {
    const f = fixture();
    const app = f.app();
    f.click('Cài đặt');
    const tab = document.activeElement!;
    expect(tab.id).toBe('settings-tab-view');
    tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(document.activeElement?.id).toBe('settings-tab-audio');
    app.dispose();
  });

  it('free drive clears a locked preview', async () => {
    const { f, app, card } = previewApp();
    card(6).click();
    f.click(FREE_DRIVE_START);
    await f.flush();
    f.leaveRunning();
    expect(card(6).getAttribute('aria-pressed')).toBe('false');
    expect(card(2).getAttribute('aria-pressed')).toBe('true');
    app.dispose();
  });

  it('continue clears the preview and shows the recommended stage', async () => {
    const { f, app, card } = previewApp();
    card(6).click();
    card(2).click();
    f.click(messages.startStage);
    await f.flush();
    f.click(messages.startDriving);
    await f.flush();
    f.events.onAttemptOutcome!({ ...attemptSummary, stageId: 2 });
    await f.flush();
    f.click('Về hành trình');
    expect(card(6).getAttribute('aria-pressed')).toBe('false');
    expect(f.root.querySelector('[data-stage-id][aria-pressed="true"]')).not.toBeNull();
    app.dispose();
  });
});

it('recommends Stage 9 for replay after completing the full curriculum', () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({ version: 2, completedStages: [1, 2, 3, 4, 5, 6, 7, 8, 9], lastVehicle: 'sedan' }),
  });
  const app = f.app({ createPersistence: () => persistence.store });
  expect(f.root.querySelector('[data-stage-id="9"]')?.getAttribute('aria-pressed')).toBe('true');
  f.root.querySelector<HTMLButtonElement>('[data-stage-id="1"]')!.click();
  expect(f.root.querySelector('[data-stage-id="1"]')?.getAttribute('aria-pressed')).toBe('true');
  app.dispose();
});

it('does not store or award completion for a sandbox preview outcome callback', async () => {
  const f = fixture();
  const persistence = appPersistence();
  const history = appHistory();
  const app = f.app({
    createPersistence: () => persistence.store,
    createAttemptHistoryStore: () => history,
  });
  await f.openPreview();
  f.events.onAttemptOutcome!(attemptSummary);
  await f.flush();

  expect(history.append).not.toHaveBeenCalled();
  expect(persistence.recordConfirmedStageSuccess).not.toHaveBeenCalled();
  app.dispose();
});

it('persists failure recaps without awarding stage completion', async () => {
  const f = fixture();
  const persistence = appPersistence();
  const history = appHistory([], 'session-only');
  const app = f.app({
    createPersistence: () => persistence.store,
    createAttemptHistoryStore: () => history,
  });
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  const failedPreview = f.previews[0]!;
  f.events.onAttemptOutcome!({
    ...attemptSummary,
    outcome: 'fail',
    failureReason: 'collision',
    obstacleId: 'barrier',
  });
  await f.flush();

  expect(history.append).toHaveBeenCalledOnce();
  expect(persistence.recordConfirmedStageSuccess).not.toHaveBeenCalled();
  expect(f.root.textContent).toContain('Lượt lái chưa đạt');
  expect(f.root.textContent).toContain('Va chạm');
  expect(f.root.textContent).toContain('chỉ được giữ trong phiên này');
  f.click('Thử lại bài học');
  await f.flush();
  expect(f.root.textContent).toContain('Giai đoạn 1 — Garage: khu thử xe');
  expect(f.factory).toHaveBeenCalledOnce();
  expect(failedPreview.dispose).toHaveBeenCalledOnce();
  f.click('Bắt đầu lái');
  await f.flush();
  expect(f.factory).toHaveBeenCalledTimes(2);
  expect(f.modes[1]).toMatchObject({ kind: 'lesson', scenario: { stageId: 1 } });
  app.dispose();
});

it('lists, opens, returns from, and explicitly resets attempt history', async () => {
  const f = fixture();
  const record = {
    id: 'stored-attempt',
    completedAt: '2026-11-04T10:00:00.000Z',
    summary: attemptSummary,
  };
  const history = appHistory([record]);
  const app = f.app({ createAttemptHistoryStore: () => history });
  f.click('Lịch sử lượt lái');
  await f.flush();

  expect(f.root.textContent).toContain('Giai đoạn 1');
  f.click(f.root.querySelector<HTMLButtonElement>('[data-attempt-id]')!.textContent ?? '');
  expect(f.root.textContent).toContain('Các bước đã xác nhận');
  f.click('Quay lại lịch sử');
  f.click('Đặt lại lịch sử');
  expect(f.root.textContent).toContain('Xác nhận xóa lịch sử');
  f.click('Xác nhận xóa lịch sử');
  await f.flush();
  expect(history.reset).toHaveBeenCalledOnce();
  expect(history.list).toHaveBeenCalledTimes(2);
  app.dispose();
});

it('ignores a late history read after returning to the main menu', async () => {
  const f = fixture();
  const history = appHistory();
  let resolveHistory!: (snapshot: AttemptHistorySnapshot) => void;
  vi.mocked(history.list).mockImplementation(() => new Promise((resolve) => {
    resolveHistory = resolve;
  }));
  const app = f.app({ createAttemptHistoryStore: () => history });
  f.click('Lịch sử lượt lái');
  f.click('Quay lại menu');
  resolveHistory({ records: [], status: 'persistent' });
  await f.flush();

  expect(f.root.querySelector('#vehicle')).not.toBeNull();
  expect(f.root.textContent).not.toContain('Chưa có lượt lái hoàn thành');
  app.dispose();
});

it('ignores a late history read after app disposal', async () => {
  const f = fixture();
  const history = appHistory();
  let resolveHistory!: (snapshot: AttemptHistorySnapshot) => void;
  vi.mocked(history.list).mockImplementation(() => new Promise((resolve) => {
    resolveHistory = resolve;
  }));
  const app = f.app({ createAttemptHistoryStore: () => history });
  f.click('Lịch sử lượt lái');
  app.dispose();
  resolveHistory({ records: [], status: 'persistent' });
  await f.flush();

  expect(f.root.children).toHaveLength(0);
});

it('persists vehicle and setting changes through only their matching records', async () => {
  const f = fixture();
  const persistence = appPersistence();
  const app = f.app({ createPersistence: () => persistence.store });
  choose(f.root, 'vehicle', 'cuv');
  expect(persistence.saveProgress).toHaveBeenCalledWith({
    version: 2, completedStages: [], lastVehicle: 'cuv', lastFreeDriveMap: 'garage',
    lastTimeOfDay: 'noon', lastWeather: 'clear',
    lastWorldElements: { pedestrians: true, cars: true, obstacles: true },
  });
  expect(persistence.saveSettings).not.toHaveBeenCalled();

  await f.openPreview();
  f.events.onPaused('focus');
  f.click('Cài đặt');
  const camera = f.root.querySelector<HTMLSelectElement>('#camera-mode')!;
  camera.value = 'chase';
  camera.dispatchEvent(new Event('change'));
  expect(persistence.saveSettings).toHaveBeenCalledWith(expect.objectContaining({
    cameraMode: 'chase',
  }));
  expect(persistence.saveProgress).toHaveBeenCalledTimes(1);
  app.dispose();
});

it('rejects graphics updates from a paused preview settings overlay', async () => {
  const f = fixture();
  const persistence = appPersistence();
  const app = f.app({ createPersistence: () => persistence.store });
  await f.openPreview();
  f.events.onPaused('focus');
  f.click('Cài đặt');

  const scale = f.root.querySelector<HTMLSelectElement>('#resolution-scale')!;
  expect(scale.disabled).toBe(true);
  scale.value = '0.75';
  scale.dispatchEvent(new Event('change'));

  expect(persistence.saveSettings).not.toHaveBeenCalled();
  expect(f.previews[0]!.updateSettings).not.toHaveBeenCalled();
  app.dispose();
});

it('saves calibration by stable device ID and never records success from preview actions', async () => {
  const f = fixture();
  const pad = testGamepad();
  const persistence = appPersistence();
  const app = f.app({
    createPersistence: () => persistence.store,
    getGamepads: () => [pad],
  });
  choose(f.root, 'input-source', 'gamepad');
  const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
  device.value = '0';
  device.dispatchEvent(new Event('change'));
  f.root.querySelector<HTMLButtonElement>('#calibrate-device')!.click();

  const click = (label: string) => {
    const button = [...f.root.querySelectorAll('button')]
      .find((candidate) => candidate.textContent === label);
    if (!button) throw new Error(`Button missing: ${label}`);
    button.click();
  };
  const capture = () => click('Ghi nhận vị trí này');
  pad.axes[0] = -1; capture();
  pad.axes[0] = 0; capture();
  pad.axes[0] = 1; capture();
  for (const index of [7, 6]) {
    pad.buttons[index]!.value = 0; capture();
    pad.buttons[index]!.value = 1; capture();
  }
  // A gamepad has no R/D steps: the D-pad shifts.
  click('Lưu hiệu chuẩn');

  expect(persistence.saveCalibrations).toHaveBeenCalledWith([
    expect.objectContaining({ deviceId: 'wheel' }),
  ]);
  expect(persistence.saveProgress).not.toHaveBeenCalled();
  expect(persistence.saveSettings).toHaveBeenCalledWith(expect.objectContaining({
    inputSource: 'gamepad',
  }));
  await f.openPreview();
  expect(persistence.recordConfirmedStageSuccess).not.toHaveBeenCalled();
  app.dispose();
});

it('opens a selected controller profile for verification without saving it automatically', () => {
  const f = fixture();
  const pad = testGamepad();
  pad.id = 'Xbox Wireless Controller Series X';
  const persistence = appPersistence();
  const app = f.app({
    createPersistence: () => persistence.store,
    getGamepads: () => [pad],
  });
  try {
    choose(f.root, 'input-source', 'gamepad');
    const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
    device.value = '0';
    device.dispatchEvent(new Event('change'));

    const profile = f.root.querySelector<HTMLButtonElement>(
      '[data-controller-profile="xbox-series-x"]',
    );
    expect(profile).not.toBeNull();
    profile?.click();
    expect(f.root.querySelector('[role="dialog"]')).not.toBeNull();
    expect(f.root.querySelector('[data-capture-progress]')?.textContent).toContain('0 / 4');
    expect(persistence.saveCalibrations).not.toHaveBeenCalled();
  } finally {
    app.dispose();
  }
});

it('saves a profile only after all checks and binds it to the actual device ID', () => {
  const f = fixture();
  const pad = testGamepad();
  pad.id = 'Xbox Wireless Controller Series X';
  const persistence = appPersistence();
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  const tick = () => {
    const callback = frames.shift();
    if (!callback) throw new Error('Calibration animation frame missing');
    callback(0);
  };
  const app = f.app({
    createPersistence: () => persistence.store,
    getGamepads: () => [pad],
  });
  try {
    choose(f.root, 'input-source', 'gamepad');
    const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
    device.value = '0';
    device.dispatchEvent(new Event('change'));
    f.root.querySelector<HTMLButtonElement>(
      '[data-controller-profile="xbox-series-x"]',
    )!.click();
    expect(persistence.saveCalibrations).not.toHaveBeenCalled();

    const checkAxis = (active: number) => {
      tick();
      pad.axes[0] = active;
      tick(); tick(); tick();
      pad.axes[0] = 0;
      tick();
    };
    const checkButton = (index: number) => {
      tick();
      pad.buttons[index]!.value = 1;
      pad.buttons[index]!.pressed = true;
      tick(); tick(); tick();
      pad.buttons[index]!.value = 0;
      pad.buttons[index]!.pressed = false;
      tick();
    };
    checkAxis(-1);
    checkAxis(1);
    for (const index of [7, 6]) checkButton(index);

    expect(f.root.querySelector('[data-capture-progress]')?.textContent).toContain('4 / 4');
    expect(persistence.saveCalibrations).not.toHaveBeenCalled();
    f.click('Lưu hiệu chuẩn');
    expect(persistence.saveCalibrations).toHaveBeenCalledWith([
      expect.objectContaining({ deviceId: 'Xbox Wireless Controller Series X' }),
    ]);
    expect(f.root.querySelector<HTMLButtonElement>('#start-stage')?.disabled).toBe(false);
  } finally {
    app.dispose();
  }
});

it('does not save or mark input ready when the selected profile device is replaced', () => {
  const f = fixture();
  const pad = testGamepad();
  pad.id = 'Xbox Wireless Controller Series X';
  const persistence = appPersistence();
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  const app = f.app({
    createPersistence: () => persistence.store,
    getGamepads: () => [pad],
  });
  try {
    choose(f.root, 'input-source', 'gamepad');
    const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
    device.value = '0';
    device.dispatchEvent(new Event('change'));
    f.root.querySelector<HTMLButtonElement>(
      '[data-controller-profile="xbox-series-x"]',
    )!.click();

    pad.id = 'Replacement Controller';
    const callback = frames.shift();
    if (!callback) throw new Error('Calibration animation frame missing');
    callback(0);

    expect(f.root.querySelector('[role="alert"]')?.textContent).toContain('đã bị thay');
    const save = [...f.root.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => button.textContent === 'Lưu hiệu chuẩn');
    expect(save?.disabled).toBe(true);
    f.click('Hủy');
    expect(persistence.saveCalibrations).not.toHaveBeenCalled();
    expect(f.root.querySelector<HTMLButtonElement>('#start-stage')?.disabled).toBe(true);
    expect((document.activeElement as HTMLElement).dataset.controllerProfile).toBe('xbox-series-x');
  } finally {
    app.dispose();
  }
});

it('verifies a saved calibration only for the selected stable device ID', async () => {
  const f = fixture();
  const pad = testGamepad();
  const saved = {
    version: 3, deviceId: 'wheel', steeringAxis: 0,
    steeringLeft: -1, steeringCenter: 0, steeringRight: 1,
    throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
    brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
    reverseButton: 4, driveButton: 5,
  };
  const persistence = appPersistence({
    calibration: JSON.stringify({ version: 1, entries: [saved] }),
  });
  const app = f.app({
    createPersistence: () => persistence.store,
    getGamepads: () => [pad],
  });
  choose(f.root, 'input-source', 'gamepad');
  const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
  device.value = '0';
  device.dispatchEvent(new Event('change'));
  expect(f.root.querySelector('#verify-saved-calibration')).not.toBeNull();
  f.click('Dùng hiệu chuẩn đã lưu');
  expect(f.root.querySelector<HTMLButtonElement>('#start-stage')?.disabled).toBe(false);
  f.click(FREE_DRIVE_START);
  await f.flush();

  expect(f.prototypes[0]).toMatchObject({ calibration: saved });
  expect(persistence.saveCalibrations).not.toHaveBeenCalled();
  app.dispose();
});

describe('lamp hints follow the active calibration', () => {
  const base = {
    version: 3, steeringAxis: 0, steeringLeft: -1, steeringCenter: 0, steeringRight: 1,
    throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
    brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
  };
  async function drive(deviceId: string, extra: Record<string, unknown>) {
    const f = fixture();
    const pad = testGamepad();
    pad.id = deviceId;
    const persistence = appPersistence({
      calibration: JSON.stringify({ version: 1, entries: [{ ...base, deviceId, ...extra }] }),
    });
    const app = f.app({ createPersistence: () => persistence.store, getGamepads: () => [pad] });
    choose(f.root, 'input-source', 'gamepad');
    const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
    device.value = '0';
    device.dispatchEvent(new Event('change'));
    f.click('Dùng hiệu chuẩn đã lưu');
    f.click(FREE_DRIVE_START);
    await f.flush();
    f.events.onWeatherHint!('wipersHint');
    const hint = () => f.root.querySelector<HTMLElement>('.weather-hint')!.textContent;
    const headlights = () => {
      f.events.onWeatherHint!('headlightsHint');
      return hint();
    };
    return { app, wipers: hint(), headlights: headlights() };
  }

  it('a wheel points to the keyboard keys', async () => {
    const r = await drive('wheel', { reverseButton: 4, driveButton: 5 });
    expect(r.wipers).toBe('Trời mưa: bật gạt mưa (K (bàn phím))');
    expect(r.headlights).toBe('Trời tối hoặc sương mù: bật đèn pha (L (bàn phím))');
    r.app.dispose();
  });

  it('an Xbox default calibration says hold L3', async () => {
    const r = await drive('Xbox Wireless Controller Series X', { headlightsButton: 10 });
    expect(r.wipers).toBe('Trời mưa: bật gạt mưa (giữ L3)');
    expect(r.headlights).toBe('Trời tối hoặc sương mù: bật đèn pha (L3)');
    r.app.dispose();
  });

  it('a pad whose L3 is claimed by recenter points to the keyboard keys', async () => {
    const r = await drive('Xbox Wireless Controller Series X', { recenterButton: 10 });
    expect(r.wipers).toBe('Trời mưa: bật gạt mưa (K (bàn phím))');
    expect(r.headlights).toBe('Trời tối hoặc sương mù: bật đèn pha (L (bàn phím))');
    r.app.dispose();
  });
});

it('resets only the record that was explicitly confirmed', () => {
  const f = fixture();
  const persistence = appPersistence({ settings: '{invalid' });
  const app = f.app({ createPersistence: () => persistence.store });

  f.root.querySelector<HTMLButtonElement>('[data-reset-record="settings"]')!.click();
  f.click(messages.cancelReset);
  expect(persistence.resetRecord).not.toHaveBeenCalled();
  expect((document.activeElement as HTMLElement).dataset.resetRecord).toBe('settings');
  f.root.querySelector<HTMLButtonElement>('[data-reset-record="settings"]')!.click();
  f.click(messages.confirmResetRecord);

  expect(persistence.resetRecord).toHaveBeenCalledOnce();
  expect(persistence.resetRecord).toHaveBeenCalledWith('settings');
  expect(persistence.values.has('park-core.settings.v1')).toBe(false);
  expect(persistence.values.has('park-core.progress.v1')).toBe(false);
  app.dispose();
});

it('shows a session-only notice when a persistence write fails', () => {
  const f = fixture();
  const persistence = appPersistence({}, true);
  const app = f.app({ createPersistence: () => persistence.store });
  choose(f.root, 'vehicle', 'cuv');

  expect(f.root.querySelector('#status-message')?.textContent?.toLocaleLowerCase('vi'))
    .toContain('chỉ lưu trong phiên này');
  app.dispose();
});

it('exposes denied settings saves inside the active overlay without losing focus or expiring', async () => {
  const f = fixture();
  const persistence = appPersistence({}, true);
  const app = f.app({ createPersistence: () => persistence.store });
  await f.openPreview();
  f.events.onPaused('focus');
  f.click('Cài đặt');
  vi.useFakeTimers();
  try {
    f.events.onNotice('gearRejected');
    const camera = f.root.querySelector<HTMLSelectElement>('#camera-mode')!;
    camera.focus();
    camera.value = 'chase';
    camera.dispatchEvent(new Event('change'));
    expect(f.root.querySelector('[role="dialog"]')?.textContent).toContain('Chỉ lưu trong phiên này');
    expect(document.activeElement?.id).toBe('camera-mode');
    vi.advanceTimersByTime(6000);
    expect(f.root.querySelector('#status-message')?.textContent).toContain('chỉ lưu trong phiên này');
    f.events.onNotice('gearRejected');
    expect(f.root.querySelector('#status-message')?.textContent).toContain('chỉ lưu trong phiên này');
  } finally { app.dispose(); vi.useRealTimers(); }
});

it('loads the selected vehicle and Garage before creating a preview and releases its assets on close', async () => {
  const f = fixture();
  const assets = makeSceneAssets();
  const dispose = vi.spyOn(assets, 'dispose');
  const loadSceneAssets = vi.fn(async (
    _environment: string, _vehicle: string, _signal: AbortSignal,
    onProgress?: (progress: AssetLoadProgress) => void,
  ) => {
    onProgress?.({ resource: 'vehicle', loadedBytes: 120, totalBytes: 240 });
    return assets;
  });
  const app = f.app({ loadSceneAssets });

  f.click(FREE_DRIVE_START);
  expect(f.root.querySelector('#screen-layer [role="status"]')?.textContent?.toLocaleLowerCase('vi'))
    .toContain('đang tải xe');
  expect(f.root.querySelector<HTMLProgressElement>('#screen-layer progress')?.value).toBe(120);
  expect(f.root.querySelector<HTMLProgressElement>('#screen-layer progress')?.max).toBe(240);
  expect(f.factory).not.toHaveBeenCalled();
  await f.flush();

  expect(loadSceneAssets).toHaveBeenCalledWith(
    'garage', 'sedan', expect.any(AbortSignal), expect.any(Function), { npcModels: ['sedan', 'cuv'] },
  );
  expect(f.prototypes[0]).toMatchObject({ environmentId: 'garage', vehicleId: 'sedan' });
  expect((f.prototypes[0] as { sceneAssets: SceneAssets }).sceneAssets).toBe(assets);
  f.leaveRunning();
  expect(dispose).toHaveBeenCalledTimes(1);
  app.dispose();
});

it('free drive loads the chosen map, saves it, and lessons keep their own map', async () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({ version: 1, completedStages: [1, 2, 3], lastVehicle: 'sedan' }),
  });
  const loadSceneAssets = vi.fn(async (_environment: string, _vehicle: string, _signal: AbortSignal,
    _onProgress?: (progress: AssetLoadProgress) => void) => makeSceneAssets());
  const app = f.app({ loadSceneAssets, createPersistence: () => persistence.store });
  choose(f.root, 'free-drive-map', 'park');
  expect(persistence.saveProgress).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastFreeDriveMap: 'park' }),
  );
  expect(chosen(f.root, 'free-drive-map')).toBe('park');
  f.click(FREE_DRIVE_START);
  await f.flush();
  expect(loadSceneAssets).toHaveBeenLastCalledWith('park', 'sedan', expect.any(AbortSignal), expect.any(Function),
    { npcModels: ['sedan', 'cuv'] });
  f.leaveRunning();
  f.root.querySelector<HTMLButtonElement>('[data-stage-id="4"]')?.click();
  f.root.querySelector<HTMLButtonElement>('#start-stage')?.click();
  await f.flush();
  expect(loadSceneAssets).toHaveBeenLastCalledWith(
    'roadside', 'sedan', expect.any(AbortSignal), expect.any(Function), { npcModels: ['sedan'] },
  );
  f.leaveRunning();
  choose(f.root, 'vehicle', 'cuv');
  expect(persistence.saveProgress).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastVehicle: 'cuv', lastFreeDriveMap: 'park' }),
  );
  app.dispose();
});

it('free drive loads the multi-storey car park and remembers it', async () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({ version: 1, completedStages: [], lastVehicle: 'sedan' }),
  });
  const loadSceneAssets = vi.fn(async (_environment: string, _vehicle: string, _signal: AbortSignal,
    _onProgress?: (progress: AssetLoadProgress) => void) => makeSceneAssets());
  const app = f.app({ loadSceneAssets, createPersistence: () => persistence.store });
  choose(f.root, 'free-drive-map', 'carpark');
  expect(persistence.saveProgress).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastFreeDriveMap: 'carpark' }),
  );
  f.click(FREE_DRIVE_START);
  await f.flush();
  // The car park has a car of each model.
  expect(loadSceneAssets).toHaveBeenLastCalledWith('carpark', 'sedan', expect.any(AbortSignal), expect.any(Function),
    { npcModels: ['sedan', 'cuv'] });
  f.leaveRunning();
  app.dispose();
});

it('aborts loading on Menu and disposes a late result without attaching it', async () => {
  const f = fixture();
  const assets = makeSceneAssets();
  const dispose = vi.spyOn(assets, 'dispose');
  let signal: AbortSignal | undefined;
  let resolveAssets!: (value: SceneAssets) => void;
  const loadSceneAssets = vi.fn((_environment: string, _vehicle: string, request: AbortSignal) => {
    signal = request;
    return new Promise<SceneAssets>((resolve) => { resolveAssets = resolve; });
  });
  const app = f.app({ loadSceneAssets });

  f.click(FREE_DRIVE_START);
  f.click('Quay lại menu');
  expect(signal?.aborted).toBe(true);
  resolveAssets(assets);
  await f.flush();

  expect(f.factory).not.toHaveBeenCalled();
  expect(dispose).toHaveBeenCalledTimes(1);
  app.dispose();
});

it('aborts loading on app disposal and releases any late result', async () => {
  const f = fixture();
  const assets = makeSceneAssets();
  const dispose = vi.spyOn(assets, 'dispose');
  let signal: AbortSignal | undefined;
  let resolveAssets!: (value: SceneAssets) => void;
  const app = f.app({
    loadSceneAssets: (_environment, _vehicle, request) => {
      signal = request;
      return new Promise<SceneAssets>((resolve) => { resolveAssets = resolve; });
    },
  });

  f.click(FREE_DRIVE_START);
  app.dispose();
  expect(signal?.aborted).toBe(true);
  resolveAssets(assets);
  await f.flush();

  expect(f.factory).not.toHaveBeenCalled();
  expect(dispose).toHaveBeenCalledOnce();
});

it('releases loaded assets when preview initialization fails', async () => {
  const f = fixture();
  const assets = makeSceneAssets();
  const dispose = vi.spyOn(assets, 'dispose');
  f.factory.mockImplementationOnce(() => { throw new PreviewStartError('renderer-failed'); });
  const app = f.app({
    loadSceneAssets: async () => assets,
  });
  await f.openPreview();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(f.root.textContent).toContain('Không thể khởi tạo trình kết xuất');
  app.dispose();
});

it('shows a retryable localized error for a typed vehicle asset failure', async () => {
  const f = fixture();
  const app = f.app({
    loadSceneAssets: async () => { throw new AssetLoadError('vehicle', 'network'); },
  });

  await f.openPreview();

  expect(f.root.textContent).toContain('Không thể tải mẫu xe đã chọn');
  expect([...f.root.querySelectorAll('#screen-layer button:not(.popup-close)')].map((node) => node.textContent))
    .toEqual(['Thử lại', 'Quay lại menu']);
  app.dispose();
});

it('asks for both car models on the two-way road, and the other one only with cars on', async () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({ version: 1, completedStages: [], lastVehicle: 'cuv' }),
  });
  const loadSceneAssets = vi.fn(async (_environment: string, _vehicle: string, _signal: AbortSignal,
    _onProgress?: (progress: AssetLoadProgress) => void) => makeSceneAssets());
  const app = f.app({ loadSceneAssets, createPersistence: () => persistence.store });
  choose(f.root, 'free-drive-map', 'two-way');
  f.click(FREE_DRIVE_START);
  await f.flush();
  expect(loadSceneAssets).toHaveBeenLastCalledWith('two-way', 'cuv', expect.any(AbortSignal), expect.any(Function),
    { npcModels: ['sedan', 'cuv'] });
  f.leaveRunning();
  app.dispose();
});

it('shows its own retryable error when an NPC car model fails, not the chosen car\'s', async () => {
  const f = fixture();
  const app = f.app({
    loadSceneAssets: async () => { throw new AssetLoadError('npc-vehicle', 'network'); },
  });

  await f.openPreview();

  expect(f.root.textContent).toContain('Không thể tải mẫu xe lưu thông');
  expect(f.root.textContent).not.toContain('Không thể tải mẫu xe đã chọn');
  expect([...f.root.querySelectorAll('#screen-layer button:not(.popup-close)')].map((node) => node.textContent))
    .toEqual(['Thử lại', 'Quay lại menu']);
  app.dispose();
});

it('hydrates storage before mounting the menu without touching WebGL', () => {
  const f = fixture();
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext');
  const storage = vi.spyOn(Storage.prototype, 'getItem');
  const app = f.app();
  expect(f.root.querySelector('#vehicle')).not.toBeNull();
  expect(f.root.querySelector('canvas')).toBeNull();
  expect(context).not.toHaveBeenCalled();
  expect(storage).toHaveBeenCalledTimes(4);
  expect(storage).toHaveBeenCalledWith('park-core.progress.v1');
  expect(storage).toHaveBeenCalledWith('park-core.settings.v1');
  expect(storage).toHaveBeenCalledWith('park-core.calibration.v1');
  expect(storage).toHaveBeenCalledWith('park-core.graphics-offer.v1');
  expect(f.factory).not.toHaveBeenCalled();
  app.dispose();
});

it('ten open/close cycles keep at most one canvas and release all previews', async () => {
  const f = fixture();
  const app = f.app();
  let previous: Element | null = null;
  for (let i = 0; i < 10; i++) {
    await f.openPreview();
    const canvas = f.root.querySelector('canvas');
    expect(canvas).not.toBeNull();
    expect(canvas).not.toBe(previous);
    expect(f.root.querySelectorAll('canvas').length).toBe(1);
    expect(f.live).toBe(1);
    expect(f.root.textContent).toContain('Lái tự do · Không tính tiến độ bài học');
    previous = canvas;
    f.leaveRunning();
    expect(f.live).toBe(0);
    expect(f.root.querySelector('canvas')).toBeNull();
  }
  app.dispose();
  app.dispose();
  expect(f.root.children.length).toBe(0);
  expect(f.previews.every((preview) =>
    vi.mocked(preview.dispose).mock.calls.length === 1)).toBe(true);
});

it('keeps the selected vehicle when leaving the preview', async () => {
  const f = fixture();
  const app = f.app();
  choose(f.root, 'vehicle', 'cuv');
  await f.openPreview();
  expect(f.prototypes[0]).toMatchObject({ vehicleId: 'cuv' });
  f.leaveRunning();
  expect(chosen(f.root, 'vehicle')).toBe('cuv');
  app.dispose();
});

it('requires explicit resume after preview pause', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  f.events.onPaused('focus');
  expect(document.activeElement?.textContent).toBe('Tiếp tục lái thử');
  expect(f.previews[0].requestPointerLock).toHaveBeenCalledTimes(1);
  expect(f.previews[0].resume).toHaveBeenCalledTimes(1);
  expect(vi.mocked(f.previews[0].unlockAudio).mock.invocationCallOrder[0])
    .toBeLessThan(vi.mocked(f.previews[0].requestPointerLock).mock.invocationCallOrder[0]!);
  f.click('Tiếp tục lái thử');
  await f.flush();
  expect(f.previews[0].requestPointerLock).toHaveBeenCalledTimes(2);
  expect(f.previews[0].resume).toHaveBeenCalledTimes(2);
  expect(f.root.textContent).not.toContain('Tiếp tục lái thử');
  app.dispose();
});

it('preserves audio-unavailable notice and renders real sensor readings from the preview', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  f.events.onNotice('audioUnavailable');
  await f.flush();
  expect(f.root.querySelector('#status-message')?.textContent)
    .toContain('cảnh báo hình ảnh vẫn đang hoạt động');

  const sensors: SensorSnapshot = {
    sampledAtS: 1,
    readings: [
      { id: 'front-center', distanceM: 0.55, obstacleId: '4', band: 'red' },
    ],
  };
  f.events.onSensors(sensors);
  expect(f.root.querySelector<HTMLElement>('#proximity')?.hidden).toBe(false);
  expect(f.root.querySelector('#proximity')?.textContent).toContain('0.6m');
  f.leaveRunning();
  expect(f.root.querySelector<HTMLElement>('#proximity')?.hidden).toBe(true);
  app.dispose();
});

it('disposes context-lost content before showing recovery and reopens on a fresh canvas', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  const canvas = f.root.querySelector('canvas');
  f.events.onFault('context-lost');
  expect(f.live).toBe(0);
  expect(f.root.querySelector('canvas')).toBeNull();
  expect(f.root.textContent).toContain('Tải lại trang');
  f.click('Quay lại menu');
  await f.openPreview();
  expect(f.root.querySelector('canvas')).not.toBe(canvas);
  app.dispose();
});

it('surfaces startup failure without a canvas and offers retry only when recoverable', async () => {
  const f = fixture();
  f.factory.mockImplementationOnce(() => { throw new PreviewStartError('webgl-unsupported'); });
  const app = f.app();
  await f.openPreview();
  expect(f.root.querySelector('canvas')).toBeNull();
  expect([...f.root.querySelectorAll('#screen-layer button:not(.popup-close)')].map((node) => node.textContent))
    .toEqual(['Quay lại menu']);
  f.click('Quay lại menu');
  f.factory.mockImplementationOnce(() => { throw new PreviewStartError('renderer-failed'); });
  await f.openPreview();
  expect(f.root.textContent).toContain('Thử lại');
  f.click('Thử lại');
  await f.flush();
  expect(f.live).toBe(1);
  app.dispose();
});

it('ignores callbacks from a closed preview rather than changing the current screen', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  const old = f.events;
  f.leaveRunning();
  old.onFault('runtime-error', new Error('Late callback'));
  old.onPaused('focus');
  expect(f.root.querySelector('#vehicle')).not.toBeNull();
  expect(f.root.textContent).not.toContain('Thử lại');
  app.dispose();
});

it('keeps the paused UI when pointer lock is denied on resume', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  expect(f.previews[0].resume).toHaveBeenCalledTimes(1);
  f.events.onPaused('focus');
  f.setLockResult(false);
  f.click('Tiếp tục lái thử');
  await f.flush();
  expect(f.root.textContent).toContain('Tiếp tục lái thử');
  expect(f.previews[0].resume).toHaveBeenCalledTimes(1);
  expect(f.root.querySelector('#status-message')?.textContent).not.toBe('');
  app.dispose();
});

it('makes resume single-flight and ignores a lock request completed after pause', async () => {
  const f = fixture();
  let resolveLock!: (locked: boolean) => void;
  f.setLockRequest(() => new Promise((resolve) => { resolveLock = resolve; }));
  const app = f.app();
  await f.openPreview();
  const preview = f.previews[0]!;
  expect(preview.requestPointerLock).toHaveBeenCalledOnce();
  f.click('Tiếp tục lái thử');
  expect(preview.requestPointerLock).toHaveBeenCalledOnce();

  f.events.onPaused('focus');
  resolveLock(true);
  await f.flush();

  expect(preview.resume).not.toHaveBeenCalled();
  expect(f.root.textContent).toContain('Tiếp tục lái thử');
  app.dispose();
});

it('rebuilds a fresh prototype on reset and disposes the previous instance', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  const first = f.previews[0];
  const canvas = f.root.querySelector('canvas');
  f.events.onPaused('focus');
  f.click('Đặt lại xe');
  await f.flush();
  expect(first.dispose).toHaveBeenCalledTimes(1);
  expect(f.root.querySelector('canvas')).not.toBe(canvas);
  expect(f.live).toBe(1);
  app.dispose();
});

it('does not discover controllers until the learner selects that input source', () => {
  const f = fixture();
  const getGamepads = vi.fn(() => []);
  const app = f.app({ getGamepads });
  expect(getGamepads).not.toHaveBeenCalled();
  choose(f.root, 'input-source', 'gamepad');
  expect(getGamepads).toHaveBeenCalledOnce();
  expect([...f.root.querySelectorAll('button')].find((button) => button.textContent === FREE_DRIVE_START)?.disabled)
    .toBe(true);
  app.dispose();
});

it('cancels calibration back to paused controls and restores its trigger focus', async () => {
  const f = fixture();
  const pad = testGamepad();
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  const app = f.app({ getGamepads: () => [pad] });
  await f.openPreview();
  f.events.onPaused('user');
  choose(f.root, 'input-source', 'gamepad');
  const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
  device.value = '0'; device.dispatchEvent(new Event('change'));
  f.click('Hiệu chuẩn thiết bị');
  expect(f.root.querySelector('[role="dialog"]')).not.toBeNull();
  f.click('Hủy');
  // The pause panel is itself a dialog now; only the calibration dialog has gone.
  expect(f.root.querySelector('.calibration')).toBeNull();
  expect(f.root.querySelector('[role="dialog"].pause-dock')).not.toBeNull();
  expect(f.root.textContent).toContain('Tiếp tục lái thử');
  expect(document.activeElement?.textContent).toBe('Hiệu chuẩn thiết bị');
  expect(f.previews[0].resume).toHaveBeenCalledTimes(1);
  app.dispose();
});

it('passes initial settings and persists HUD changes through settings only', async () => {
  const f = fixture();
  const persistence = appPersistence();
  const app = f.app({ createPersistence: () => persistence.store });
  await f.openPreview();

  expect(f.prototypes[0]).toMatchObject({
    settings: {
      version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
      cameraMode: 'driver', overhead: false, trajectory: false,
      inputSource: 'keyboard', resolutionScale: 1,
    },
  });
  f.events.onPaused('focus');
  f.click('Cài đặt');
  const mode = f.root.querySelector<HTMLSelectElement>('#camera-mode')!;
  mode.value = 'chase';
  mode.dispatchEvent(new Event('change'));
  expect(f.previews[0].updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({
    cameraMode: 'chase',
  }));
  f.root.querySelector<HTMLButtonElement>('#recenter-view')!.click();
  expect(f.previews[0].recenterView).toHaveBeenCalledOnce();
  expect(persistence.saveSettings).toHaveBeenCalledWith(expect.objectContaining({
    cameraMode: 'chase',
  }));
  expect(persistence.saveProgress).not.toHaveBeenCalled();
  app.dispose();
});

describe('quick-setting action', () => {
  const hud = (f: ReturnType<typeof fixture>) => f.root.querySelector<HTMLElement>('#hud')!;

  it('while running toggles, saves and applies live', async () => {
    const f = fixture();
    const persistence = appPersistence();
    const app = f.app({ createPersistence: () => persistence.store });
    await f.openPreview();

    dispatched.onAction!({ type: 'quick-setting', setting: 'overhead' });

    expect(hud(f).dataset.overhead).toBe('true');
    expect(persistence.saveSettings).toHaveBeenLastCalledWith(expect.objectContaining({ overhead: true }));
    expect(JSON.parse(persistence.values.get('park-core.settings.v1')!).overhead).toBe(true);
    expect(f.previews[0]!.updateSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ overhead: true }),
    );
    app.dispose();
  });

  it('a view switched from a gamepad saves and applies like the key (#141)', async () => {
    const f = fixture();
    const persistence = appPersistence();
    const app = f.app({ createPersistence: () => persistence.store });
    await f.openPreview();

    f.events.onViewSwitch!('camera');
    f.events.onViewSwitch!('sensors');

    expect(persistence.saveSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ cameraMode: 'chase', sensors: false }),
    );
    expect(f.previews[0]!.updateSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ cameraMode: 'chase', sensors: false }),
    );
    expect(f.root.querySelector('[data-quick-setting="camera"]')?.textContent).toContain(messages.chaseCamera);
    app.dispose();
    const saves = persistence.saveSettings.mock.calls.length;
    f.events.onViewSwitch!('camera');
    expect(persistence.saveSettings).toHaveBeenCalledTimes(saves);
  });

  it('while paused toggles, saves and applies live', async () => {
    const f = fixture();
    const persistence = appPersistence();
    const app = f.app({ createPersistence: () => persistence.store });
    await f.openPreview();
    f.events.onPaused('focus');

    dispatched.onAction!({ type: 'quick-setting', setting: 'overhead' });

    expect(hud(f).dataset.overhead).toBe('true');
    expect(JSON.parse(persistence.values.get('park-core.settings.v1')!).overhead).toBe(true);
    expect(f.previews[0]!.updateSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ overhead: true }),
    );
    app.dispose();
  });

  it('still applies and reports the session-only notice when the save fails', async () => {
    const f = fixture();
    const persistence = appPersistence({}, true);
    const app = f.app({ createPersistence: () => persistence.store });
    await f.openPreview();

    dispatched.onAction!({ type: 'quick-setting', setting: 'mute' });

    expect(f.previews[0]!.updateSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ muted: true }),
    );
    expect(f.root.querySelector('#status-message')?.textContent).toContain('chỉ lưu trong phiên này');
    app.dispose();
  });

  it('is ignored while a calibration dialog is open', async () => {
    const f = fixture();
    const persistence = appPersistence();
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const app = f.app({ createPersistence: () => persistence.store, getGamepads: () => [testGamepad()] });
    await f.openPreview();
    f.events.onPaused('user');
    choose(f.root, 'input-source', 'gamepad');
    const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
    device.value = '0'; device.dispatchEvent(new Event('change'));
    f.click('Hiệu chuẩn thiết bị');
    expect(f.root.querySelector('[role="dialog"]')).not.toBeNull();
    persistence.saveSettings.mockClear();

    dispatched.onAction!({ type: 'quick-setting', setting: 'overhead' });

    expect(persistence.saveSettings).not.toHaveBeenCalled();
    app.dispose();
  });

  it('KeyO on the focused canvas toggles the overhead view, and stops once the canvas is gone', async () => {
    const f = fixture();
    const app = f.app();
    await f.openPreview();
    const canvas = f.root.querySelector<HTMLCanvasElement>('#simulation')!;
    const hudEl = hud(f);
    canvas.focus();

    canvas.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', bubbles: true, cancelable: true }));
    expect(hudEl.dataset.overhead).toBe('true');
    canvas.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', bubbles: true, cancelable: true }));
    expect(hudEl.dataset.overhead).toBe('false');

    app.dispose();
    canvas.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', bubbles: true, cancelable: true }));
    expect(hudEl.dataset.overhead).toBe('false');
  });

  it('is ignored while a resume waits for pointer lock, so the focused canvas keeps focus', async () => {
    const f = fixture();
    const persistence = appPersistence();
    const app = f.app({ createPersistence: () => persistence.store });
    await f.openPreview();
    f.events.onPaused('user');
    let resolveLock!: (locked: boolean) => void;
    f.setLockRequest(() => new Promise((resolve) => { resolveLock = resolve; }));
    f.click('Tiếp tục lái thử');
    const canvas = f.root.querySelector<HTMLCanvasElement>('#simulation')!;
    expect(document.activeElement).toBe(canvas);
    persistence.saveSettings.mockClear();

    dispatched.onAction!({ type: 'quick-setting', setting: 'overhead' });

    expect(persistence.saveSettings).not.toHaveBeenCalled();
    expect(hud(f).dataset.overhead).not.toBe('true');
    expect(document.activeElement).toBe(canvas);
    resolveLock(true);
    await f.flush();
    app.dispose();
  });

  it('is ignored when no preview is open', () => {
    const f = fixture();
    const persistence = appPersistence();
    const app = f.app({ createPersistence: () => persistence.store });
    dispatched.onAction!({ type: 'quick-setting', setting: 'overhead' });
    expect(persistence.saveSettings).not.toHaveBeenCalled();
    app.dispose();
  });
});

it('preserves the selected input source when later HUD settings change', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  f.events.onPaused('focus');

  choose(f.root, 'input-source', 'gamepad');
  f.click('Cài đặt');
  const mode = f.root.querySelector<HTMLSelectElement>('#camera-mode')!;
  mode.value = 'chase';
  mode.dispatchEvent(new Event('change'));

  expect(f.previews[0].updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({
    cameraMode: 'chase', inputSource: 'gamepad',
  }));
  app.dispose();
});

it('keeps the preview paused and displays a Vietnamese notice when pointer lock is denied', async () => {
  const f = fixture();
  f.setLockResult(false);
  const app = f.app();
  await f.openPreview();
  expect(f.previews[0].resume).not.toHaveBeenCalled();
  expect(f.root.textContent).toContain('Tiếp tục lái thử');
  expect(f.root.querySelector('#status-message')?.textContent).toContain('con trỏ');
  app.dispose();
});

it.each([['car', 'contactStopCar'], ['pedestrian', 'contactStopPedestrian']] as const)(
  'names a %s in the collision stop, and forgets it after a reset', async (kind, key) => {
    const f = fixture();
    const app = f.app();
    await f.openPreview();
    f.events.onPaused('contact', kind);
    f.events.onNotice(key);
    const status = f.root.querySelector<HTMLElement>('#status-message')!;
    expect(status.textContent).toBe(messages[key]);
    expect(status.dataset.tone).toBe('danger');
    expect(f.root.querySelector('.pause-dock__alert')?.textContent).toBe(messages[key]);
    f.click(messages.resetPreview);
    await f.flush();
    f.events.onPaused('contact');
    expect(status.textContent).toBe(messages.contactStop);
    expect(f.root.querySelector('.pause-dock__alert')?.textContent).toBe(messages.contactStop);
    app.dispose();
  });

it('tones the status pill rose for a contact stop and clears the tone on reset', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  const status = f.root.querySelector<HTMLElement>('#status-message')!;
  f.events.onPaused('focus');
  expect(status.textContent).toBe(messages.pausedNotice);
  expect(status.dataset.tone).toBeUndefined();
  f.events.onPaused('contact');
  expect(status.textContent).toBe(messages.contactStop);
  expect(status.dataset.tone).toBe('danger');
  expect(f.root.querySelector('[role="alertdialog"].pause-dock')).not.toBeNull();
  f.click(messages.resetPreview);
  await f.flush();
  expect(status.dataset.tone).toBeUndefined();
  app.dispose();
});

describe('putting the car back nearby after a contact (#203)', () => {
  async function hit(contactWith?: 'car' | 'map-end') {
    const f = fixture();
    const persistence = appPersistence();
    const seen: AppObservation[] = [];
    const app = f.app({ createPersistence: () => persistence.store, onObservation: (event) => seen.push(event) });
    await f.openPreview();
    f.events.onPaused('contact', contactWith);
    vi.mocked(f.previews[0]!.resume).mockClear();
    return { f, app, seen, preview: f.previews[0]!, status: f.root.querySelector<HTMLElement>('#status-message')! };
  }

  it('goes on in the same drive, with nothing loaded again', async () => {
    const { f, app, seen, preview, status } = await hit('map-end');
    const canvas = f.root.querySelector('#simulation');
    expect(document.activeElement?.textContent).toBe(messages.putBack);
    f.click(messages.putBack);
    await f.flush();
    expect(preview.putBack).toHaveBeenCalledOnce();
    expect(preview.resume).toHaveBeenCalledOnce();
    expect(preview.dispose).not.toHaveBeenCalled();
    expect(f.factory).toHaveBeenCalledTimes(1);
    expect(f.root.querySelector('#simulation')).toBe(canvas);
    expect(document.activeElement).toBe(canvas);
    expect(f.root.querySelector('.pause-dock')).toBeNull();
    expect(status.textContent).toBe('');
    expect(status.dataset.tone).toBeUndefined();
    expect(seen.at(-1)).toMatchObject({ kind: 'resumed' });
    app.dispose();
  });

  it('forgets what was hit', async () => {
    const { f, app } = await hit('car');
    f.click(messages.putBack);
    await f.flush();
    f.events.onPaused('user');
    expect(f.root.querySelector('[role="alertdialog"]')).toBeNull();
    f.click(messages.resumePreview);
    await f.flush();
    f.events.onPaused('contact');
    expect(f.root.querySelector('.pause-dock__alert')?.textContent).toBe(messages.contactStop);
    app.dispose();
  });

  it('waits in the ordinary pause when the drive cannot go on yet', async () => {
    const { f, app, preview } = await hit();
    f.setLockResult(false);
    f.click(messages.putBack);
    await f.flush();
    expect(preview.resume).not.toHaveBeenCalled();
    expect(document.activeElement?.textContent).toBe(messages.resumePreview);
    f.setLockResult(true);
    f.click(messages.resumePreview);
    await f.flush();
    expect(preview.resume).toHaveBeenCalledOnce();
    expect(preview.putBack).toHaveBeenCalledOnce();
    app.dispose();
  });

  it('is not possible without a contact, twice, or behind an open popup', async () => {
    const { f, app, preview } = await hit();
    f.click(messages.settingsTitle);
    dispatched.onAction!({ type: 'put-back' });
    expect(preview.putBack).not.toHaveBeenCalled();
    f.click(messages.tutorialBack);
    dispatched.onAction!({ type: 'put-back' });
    dispatched.onAction!({ type: 'put-back' });
    await f.flush();
    expect(preview.putBack).toHaveBeenCalledOnce();
    f.events.onPaused('user');
    dispatched.onAction!({ type: 'put-back' });
    expect(preview.putBack).toHaveBeenCalledOnce();
    app.dispose();
  });

  it('leaves the error on the screen when the simulation fails while the car is put down', async () => {
    const { f, app, preview } = await hit();
    vi.mocked(preview.putBack).mockImplementationOnce(() => {
      f.events.onFault('runtime-error');
      return false;
    });
    f.click(messages.putBack);
    await f.flush();
    expect(preview.resume).not.toHaveBeenCalled();
    expect(f.root.textContent).toContain(messages.runtimeError);
    app.dispose();
  });
});

const observedTelemetry: VehicleTelemetry = {
  simulationTimeS: 1, vehicleId: 'sedan',
  pose: { positionM: [1, 0, 2], rotation: [0, 0, 0, 1] },
  headingRad: 0, signedSpeedMps: 1, totalSpeedMps: 1, angularSpeedRadps: 0,
  steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'D', parkingBrake: false,
  headlights: false,
  wipers: false, ignition: true, seatbelt: false, hazard: false,
  indicator: 'off', brake: 0,
};

it('observes lesson session and initial lesson before telemetry, with per-generation identity', async () => {
  const f = fixture();
  const seen: AppObservation[] = [];
  const app = f.app({ onObservation: (event) => seen.push(event) });
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  f.events.onTelemetry!(observedTelemetry);
  expect(seen.map((event) => event.kind)).toEqual(['session', 'lesson', 'resumed', 'telemetry']);
  expect(seen[0]).toMatchObject({ kind: 'session', stageId: 1, vehicleId: 'sedan' });
  expect(seen.map((event) => event.sequence)).toEqual([0, 1, 2, 3]);
  expect(new Set(seen.map((event) => event.generation)).size).toBe(1);
  expect(seen.every((event) => typeof event.capturedAtMs === 'number')).toBe(true);
  const first = seen[0].generation;
  f.events.onPaused('user');
  expect(seen.at(-1)).toMatchObject({ kind: 'paused', reason: 'user' });
  app.dispose();
  expect(seen.at(-1)).toMatchObject({ kind: 'closed', generation: first });
  expect(seen.at(-1)!.sequence).toBe(seen.length - 1);
});

it('relays the active actor count for the current preview only', async () => {
  const f = fixture();
  const seen: AppObservation[] = [];
  const app = f.app({ onObservation: (event) => seen.push(event) });
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  f.events.onActors!(1);
  expect(seen.at(-1)).toMatchObject({ kind: 'actors', active: 1 });
  const old = f.events;
  f.leaveRunning();
  const count = seen.length;
  old.onActors!(0);
  expect(seen).toHaveLength(count);
  app.dispose();
});

it('observes sandbox with null stage and fresh generation per preview', async () => {
  const f = fixture();
  const seen: AppObservation[] = [];
  const app = f.app({ onObservation: (event) => seen.push(event) });
  await f.openPreview();
  f.leaveRunning();
  await f.openPreview();
  const sessions = seen.filter((event) => event.kind === 'session');
  expect(sessions).toHaveLength(2);
  expect(sessions[0]).toMatchObject({ stageId: null });
  expect(sessions[1].generation).not.toBe(sessions[0].generation);
  expect(seen.filter((event) => event.kind === 'closed')).toHaveLength(1);
  expect(seen.some((event) => event.kind === 'lesson')).toBe(false);
  expect(sessions[1].sequence).toBe(0);
  app.dispose();
});

it('ignores stale preview callbacks and detaches observed objects from runtime and history', async () => {
  const f = fixture();
  const seen: AppObservation[] = [];
  const history = appHistory();
  const app = f.app({
    onObservation: (event) => {
      seen.push(event);
      if (event.kind === 'outcome') (event.summary.acknowledgedStepIds as string[]).push('mutated');
      if (event.kind === 'telemetry') (event.telemetry.pose.positionM as unknown as number[])[0] = 99;
    },
    createAttemptHistoryStore: () => history,
  });
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  const old = f.events;
  f.events.onTelemetry!(observedTelemetry);
  f.events.onAttemptOutcome!(attemptSummary);
  await f.flush();
  expect(observedTelemetry.pose.positionM[0]).toBe(1);
  expect(attemptSummary.acknowledgedStepIds).toEqual(['survey-space']);
  expect(history.append).toHaveBeenCalledWith(attemptSummary);
  f.click('Quay lại menu');
  const count = seen.length;
  old.onTelemetry!(observedTelemetry);
  old.onPaused('focus');
  old.onLessonUpdate!({
    stageId: 1, stepIndex: 0, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [],
  });
  expect(seen).toHaveLength(count);
  app.dispose();
});

it('turns observer failures into the standard runtime fault', async () => {
  const f = fixture();
  const app = f.app({
    onObservation: (event) => { if (event.kind === 'lesson') throw new Error('observer'); },
  });
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  expect(f.root.querySelector('[role="alert"]')).not.toBeNull();
  expect(f.live).toBe(0);
  app.dispose();
});

it('error screen does not repeat the error in #status-message', async () => {
  const f = fixture();
  const app = f.app({
    onObservation: (event) => { if (event.kind === 'lesson') throw new Error('observer'); },
  });
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  const alert = f.root.querySelector('[role="alert"]');
  expect(alert?.textContent).toBeTruthy();
  expect(f.root.querySelector('#status-message')?.textContent).toBe('');
  app.dispose();
});

it('saves mirror adjustments per vehicle and applies them to the next preview', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  const sedanOffsets = {
    rear: { yawRad: 0, pitchRad: 0 },
    left: { yawRad: -4 * Math.PI / 180, pitchRad: 0 },
    right: { yawRad: 0, pitchRad: 0 },
  };
  f.events.onMirrorOffsets!('sedan', sedanOffsets);
  const saved = JSON.parse(localStorage.getItem('park-core.settings.v1')!);
  expect(saved.mirrorAdjustments.sedan.left.yawDeg).toBeCloseTo(-4, 9);
  expect(saved.mirrorAdjustments.cuv).toBeUndefined();
  f.leaveRunning();
  await f.openPreview();
  const applied = vi.mocked(f.previews[1]!.setMirrorOffsets).mock.lastCall![0];
  expect(applied.left.yawRad).toBeCloseTo(-4 * Math.PI / 180, 9);

  f.leaveRunning();
  choose(f.root, 'vehicle', 'cuv');
  await f.openPreview();
  expect(vi.mocked(f.previews[2]!.setMirrorOffsets).mock.lastCall![0].left.yawRad).toBe(0);
  f.events.onMirrorOffsets!('cuv', { ...sedanOffsets, left: { yawRad: 0, pitchRad: 0.05 } });
  const both = JSON.parse(localStorage.getItem('park-core.settings.v1')!);
  expect(both.mirrorAdjustments.sedan.left.yawDeg).toBeCloseTo(-4, 9);
  expect(both.mirrorAdjustments.cuv.left.pitchDeg).toBeCloseTo(0.05 * 180 / Math.PI, 9);
  app.dispose();
});

it('resets mirrors through the open preview', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  f.events.onMirrorOffsets!('sedan', {
    rear: { yawRad: 0, pitchRad: 0 }, left: { yawRad: -0.1, pitchRad: 0 },
    right: { yawRad: 0, pitchRad: 0 },
  });
  f.events.onPaused('focus');
  f.click('Cài đặt');
  const reset = f.root.querySelector<HTMLButtonElement>('#reset-mirrors');
  expect(reset).not.toBeNull();
  reset!.click();
  expect(f.previews[0]!.resetMirrors).toHaveBeenCalledTimes(1);
  app.dispose();
});

it('keeps the controls guide as the learner left it for the rest of the drive (#235)', async () => {
  vi.stubGlobal('innerHeight', 1080);
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  const guide = () => f.root.querySelector<HTMLElement>('.pause-dock__guide')!;
  f.events.onPaused('focus');
  expect(guide().hidden).toBe(false);
  f.click('Ẩn hướng dẫn điều khiển');
  f.click('Cài đặt');
  f.click('Quay lại');
  expect(guide().hidden).toBe(true);
  f.click('Tiếp tục lái thử');
  await f.flush();
  f.events.onPaused('focus');
  expect(guide().hidden).toBe(true);
  f.click('Quay lại menu');
  await f.openPreview();
  f.events.onPaused('focus');
  expect(guide().hidden).toBe(false);
  app.dispose();
});

it('offers to recenter the camera over a drive only, and only when the view has turned (#233)', async () => {
  const f = fixture();
  const app = f.app();
  const recenter = () => f.root.querySelector<HTMLButtonElement>('#recenter-view');
  f.click('Cài đặt');
  expect(recenter()).toBeNull();
  f.click('Quay lại');
  await f.openPreview();
  f.events.onPaused('focus');
  f.click('Cài đặt');
  expect(recenter()!.getAttribute('aria-disabled')).toBe('false');
  f.click('Quay lại');
  vi.mocked(f.previews[0]!.viewCentred).mockReturnValue(true);
  f.click('Cài đặt');
  expect(recenter()!.getAttribute('aria-disabled')).toBe('true');
  recenter()!.click();
  expect(f.previews[0]!.recenterView).not.toHaveBeenCalled();
  app.dispose();
});

it('clears transient mirror notices after five seconds', async () => {
  vi.useFakeTimers();
  try {
    const f = fixture();
    const app = f.app();
    await f.openPreview();
    for (const key of ['mirrorAdjustBlocked', 'mirrorAdjustDone'] as const) {
      f.events.onNotice(key);
      expect(f.root.querySelector('#status-message')?.textContent).not.toBe('');
      vi.advanceTimersByTime(5000);
      expect(f.root.querySelector('#status-message')?.textContent).toBe('');
    }
    app.dispose();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps a mirror reset when another view setting changes afterwards', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  const events = f.events;
  vi.mocked(f.previews[0]!.resetMirrors).mockImplementation(() => {
    events.onMirrorOffsets!('sedan', {
      rear: { yawRad: 0, pitchRad: 0 }, left: { yawRad: 0, pitchRad: 0 },
      right: { yawRad: 0, pitchRad: 0 },
    });
  });
  events.onMirrorOffsets!('sedan', {
    rear: { yawRad: 0, pitchRad: 0 }, left: { yawRad: -0.1, pitchRad: 0 },
    right: { yawRad: 0, pitchRad: 0 },
  });
  events.onPaused('focus');
  f.click('Cài đặt');
  f.root.querySelector<HTMLButtonElement>('#reset-mirrors')!.click();
  const fov = f.root.querySelector<HTMLInputElement>('#driver-fov')!;
  fov.value = '70';
  fov.dispatchEvent(new Event('change'));
  const saved = JSON.parse(localStorage.getItem('park-core.settings.v1')!);
  expect(saved.driverFovDeg).toBe(70);
  expect(saved.mirrorAdjustments.sedan.left.yawDeg).toBe(0);
  app.dispose();
});

it('resets the selected vehicle mirrors from the main menu settings', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  f.events.onMirrorOffsets!('sedan', {
    rear: { yawRad: 0, pitchRad: 0 }, left: { yawRad: -0.1, pitchRad: 0 },
    right: { yawRad: 0, pitchRad: 0 },
  });
  f.leaveRunning();
  f.click('Cài đặt');
  f.root.querySelector<HTMLButtonElement>('#reset-mirrors')!.click();
  const saved = JSON.parse(localStorage.getItem('park-core.settings.v1')!);
  expect(saved.mirrorAdjustments.sedan.left.yawDeg).toBe(0);
  app.dispose();
});

it('does not claim a mirror save when the settings record could not be saved', async () => {
  const f = fixture();
  const persistence = appPersistence({}, true);
  const app = f.app({ createPersistence: () => persistence.store });
  await f.openPreview();
  f.events.onMirrorOffsets!('sedan', {
    rear: { yawRad: 0, pitchRad: 0 }, left: { yawRad: -0.1, pitchRad: 0 },
    right: { yawRad: 0, pitchRad: 0 },
  });
  const warning = f.root.querySelector('#status-message')?.textContent;
  expect(warning).toContain('chỉ lưu trong phiên này');
  f.events.onNotice('mirrorAdjustDone');
  expect(f.root.querySelector('#status-message')?.textContent).toBe(warning);
  app.dispose();
});

it('restores another record warning, not the mirror prompt, when adjustment ends', async () => {
  const f = fixture();
  const values = new Map<string, string>();
  const store = createPersistence(() => ({
    getItem: (key) => values.get(key) ?? null,
    setItem(key, value) {
      if (key.includes('progress')) throw new Error('quota');
      values.set(key, value);
    },
    removeItem: (key) => { values.delete(key); },
  }));
  const app = f.app({ createPersistence: () => store });
  choose(f.root, 'vehicle', 'cuv');
  await f.openPreview();
  const status = () => f.root.querySelector('#status-message')?.textContent ?? '';
  f.events.onNotice('mirrorAdjustRear');
  f.events.onMirrorOffsets!('cuv', {
    rear: { yawRad: 0.01, pitchRad: 0 }, left: { yawRad: 0, pitchRad: 0 },
    right: { yawRad: 0, pitchRad: 0 },
  });
  f.events.onNotice('mirrorAdjustDone');
  expect(status()).not.toContain('Đang chỉnh gương');
  expect(status()).toContain('Tiến trình');
  app.dispose();
});

it('shows the look-button setup notice only for a saved calibration without look buttons', () => {
  const base = {
    deviceId: 'wheel', steeringAxis: 0,
    steeringLeft: -1, steeringCenter: 0, steeringRight: 1,
    throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
    brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
    reverseButton: 4, driveButton: 5,
  };
  for (const [entry, shown] of [
    [{ ...base, version: 1 }, true],
    [{ ...base, version: 3, lookLeftButton: 1 }, false],
  ] as const) {
    const f = fixture();
    const persistence = appPersistence({
      calibration: JSON.stringify({ version: 1, entries: [entry] }),
    });
    const app = f.app({
      createPersistence: () => persistence.store,
      getGamepads: () => [testGamepad()],
    });
    choose(f.root, 'input-source', 'gamepad');
    const device = f.root.querySelector<HTMLSelectElement>('#input-device')!;
    device.value = '0';
    device.dispatchEvent(new Event('change'));
    const notice = f.root.querySelector('#look-buttons-notice');
    if (shown) expect(notice?.textContent).toContain('nút liếc trái');
    else expect(notice).toBeNull();
    app.dispose();
    document.body.replaceChildren();
  }
});

function changeSlider(root: HTMLElement, id: string, value: string) {
  const slider = root.querySelector<HTMLInputElement>(`#${id}`)!;
  slider.value = value;
  slider.dispatchEvent(new Event('change'));
  return slider;
}

it('saves the driver seat per vehicle and applies it to the next preview', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  expect(f.previews[0]!.setSeatOffset).toHaveBeenLastCalledWith({ foreAftM: 0, heightM: 0 });
  f.events.onPaused('focus');
  f.click('Cài đặt');
  changeSlider(f.root, 'seat-fore-aft', '6');
  changeSlider(f.root, 'seat-height', '2');
  expect(vi.mocked(f.previews[0]!.setSeatOffset).mock.lastCall![0]).toEqual({
    foreAftM: 0.06, heightM: 0.02,
  });
  let saved = JSON.parse(localStorage.getItem('park-core.settings.v1')!);
  expect(saved.seatPositions).toEqual({ sedan: { foreAftCm: 6, heightCm: 2 } });

  // Another view setting saved afterwards keeps the seat.
  changeSlider(f.root, 'driver-fov', '70');
  saved = JSON.parse(localStorage.getItem('park-core.settings.v1')!);
  expect(saved.seatPositions).toEqual({ sedan: { foreAftCm: 6, heightCm: 2 } });

  f.click('Quay lại');
  f.leaveRunning();
  await f.openPreview();
  expect(vi.mocked(f.previews[1]!.setSeatOffset).mock.lastCall![0]).toEqual({
    foreAftM: 0.06, heightM: 0.02,
  });

  f.leaveRunning();
  choose(f.root, 'vehicle', 'cuv');
  await f.openPreview();
  expect(f.previews[2]!.setSeatOffset).toHaveBeenLastCalledWith({ foreAftM: 0, heightM: 0 });
  f.events.onPaused('focus');
  f.click('Cài đặt');
  // The CUV seat rises at most 3 cm, so its slider stops there.
  expect(f.root.querySelector<HTMLInputElement>('#seat-height')!.max).toBe('3');
  expect(f.root.querySelector<HTMLInputElement>('#seat-fore-aft')!.min).toBe('-10');
  changeSlider(f.root, 'seat-height', '3');
  f.root.querySelector<HTMLButtonElement>('#reset-seat')!.click();
  expect(f.previews[2]!.setSeatOffset).toHaveBeenLastCalledWith({ foreAftM: 0, heightM: 0 });
  saved = JSON.parse(localStorage.getItem('park-core.settings.v1')!);
  expect(saved.seatPositions).toEqual({
    sedan: { foreAftCm: 6, heightCm: 2 }, cuv: { foreAftCm: 0, heightCm: 0 },
  });
  app.dispose();
});

it('keeps the seat controls locked while the car is not held', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  vi.mocked(f.previews[0]!.seatAdjustAllowed).mockReturnValue(false);
  f.events.onPaused('focus');
  f.click('Cài đặt');
  const foreAft = f.root.querySelector<HTMLInputElement>('#seat-fore-aft')!;
  expect(foreAft.disabled).toBe(true);
  expect(f.root.querySelector<HTMLButtonElement>('#reset-seat')!.disabled).toBe(true);
  expect(f.root.querySelector<HTMLElement>('#seat-adjust-hint')!.hidden).toBe(false);
  changeSlider(f.root, 'seat-fore-aft', '5');
  expect(f.previews[0]!.setSeatOffset).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('park-core.settings.v1') ?? '').not.toContain('seatPositions');
  app.dispose();
});

it('saves the selected vehicle seat from the main menu settings', () => {
  const f = fixture();
  const app = f.app();
  f.click('Cài đặt');
  expect(f.root.querySelector<HTMLInputElement>('#seat-height')!.disabled).toBe(false);
  changeSlider(f.root, 'seat-fore-aft', '-4');
  const saved = JSON.parse(localStorage.getItem('park-core.settings.v1')!);
  expect(saved.seatPositions).toEqual({ sedan: { foreAftCm: -4, heightCm: 0 } });
  app.dispose();
});

it('routes observation prompts to the HUD using the stage guidance and clears them on close', async () => {
  const f = fixture();
  const app = f.app();
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  const old = f.events;
  const checklist = () => f.root.querySelector<HTMLElement>('#observation-checklist')!;
  old.onObservationPrompt!({
    moment: 'reverse', side: null, required: ['mirror-rear', 'shoulder-left'], done: ['mirror-rear'],
  });
  expect(checklist().hidden).toBe(false);
  expect(checklist().textContent).toBe('Quan sát trước khi lùi: ✓ Gương chiếu hậu trong · Ngoái qua vai trái');
  old.onObservationPrompt!(null);
  expect(checklist().hidden).toBe(true);
  old.onObservationPrompt!({
    moment: 'reverse', side: null, required: ['mirror-rear'], done: [],
  });
  f.leaveRunning();
  expect(checklist().hidden).toBe(true);
  old.onObservationPrompt!({
    moment: 'reverse', side: null, required: ['mirror-rear'], done: [],
  });
  expect(checklist().hidden).toBe(true);
  app.dispose();
});

it('shows the parking hints on the step card and clears them on close', async () => {
  const f = fixture();
  const app = f.app();
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  const old = f.events;
  const hints = () => [...f.root.querySelectorAll('#lesson-strip .parking-hint')].map((node) => node.textContent);
  old.onLessonUpdate!({ stageId: 1, stepIndex: 2, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
  old.onParkingHints!(['rear-outside', 'crooked']);
  expect(hints()).toEqual(['Đuôi xe còn ngoài vạch', 'Xe còn chéo so với ô']);
  f.leaveRunning();
  expect(hints()).toEqual([]);
  old.onParkingHints!(['crooked']);
  expect(hints()).toEqual([]);
  app.dispose();
});

it('shows the steering cue on the step card and clears it on close (#140)', async () => {
  const f = fixture();
  const app = f.app();
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  const old = f.events;
  const cue = () => f.root.querySelector<HTMLElement>('#lesson-strip .steering-cue')?.textContent ?? '';
  old.onLessonUpdate!({ stageId: 1, stepIndex: 2, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
  old.onSteeringCue!({ action: 'full-right', go: null, watch: 'angle-slight' });
  expect(cue()).toContain('Đánh hết lái sang phải');
  f.leaveRunning();
  expect(cue()).toBe('');
  old.onSteeringCue!({ action: 'full-right', go: null, watch: 'angle-slight' });
  expect(cue()).toBe('');
  app.dispose();
});

it('applies the stage guidance: reduced stages show only the short observation line', async () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({ version: 2, completedStages: [1, 2, 3, 4, 5], lastVehicle: 'sedan' }),
  });
  const app = f.app({ createPersistence: () => persistence.store });
  f.root.querySelector<HTMLButtonElement>('[data-stage-id="6"]')!.click();
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  f.events.onObservationPrompt!({
    moment: 'reverse', side: null, required: ['mirror-rear', 'mirror-left'], done: ['mirror-rear'],
  });
  expect(f.root.querySelector('#observation-checklist')?.textContent).toBe('Quan sát xung quanh');
  app.dispose();
});

it('runs lessons in their own conditions and free drive in the saved conditions', async () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({
      version: 1, completedStages: [], lastVehicle: 'sedan', lastFreeDriveMap: 'roadside',
      lastTimeOfDay: 'night', lastWeather: 'storm',
    }),
  });
  const app = f.app({ createPersistence: () => persistence.store });
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  expect(f.prototypes[0]).toMatchObject({ conditions: scenarios[1].conditions });
  app.dispose();

  const g = fixture();
  const second = g.app({ createPersistence: () => persistence.store });
  expect(chosen(g.root, 'free-drive-map')).toBe('roadside');
  expect(g.root.querySelector('.map-large')?.textContent).toBe('Đường 1 chiều');
  g.click(FREE_DRIVE_START);
  await g.flush();
  expect(g.prototypes[0]).toMatchObject({ conditions: { timeOfDay: 'night', weather: 'storm' } });
  second.dispose();
});

it('saves the chosen time and weather and restores them after a reload', async () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({ version: 1, completedStages: [], lastVehicle: 'sedan', lastFreeDriveMap: 'roadside' }),
  });
  const app = f.app({ createPersistence: () => persistence.store });
  expect(chosen(f.root, 'free-drive-time')).toBe('noon');
  choose(f.root, 'free-drive-time', 'night');
  choose(f.root, 'free-drive-weather', 'heavy-rain');
  expect(persistence.saveProgress).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastTimeOfDay: 'night', lastWeather: 'heavy-rain', lastFreeDriveMap: 'roadside' }),
  );
  expect(chosen(f.root, 'free-drive-weather')).toBe('heavy-rain');
  app.dispose();

  const g = fixture();
  const reloaded = g.app({ createPersistence: () => persistence.store });
  expect(chosen(g.root, 'free-drive-time')).toBe('night');
  expect(chosen(g.root, 'free-drive-weather')).toBe('heavy-rain');
  g.click(FREE_DRIVE_START);
  await g.flush();
  expect(g.prototypes[0]).toMatchObject({ conditions: { timeOfDay: 'night', weather: 'heavy-rain' } });
  reloaded.dispose();
});

it('saves the chosen world elements and passes them to a free drive', async () => {
  const f = fixture();
  const persistence = appPersistence();
  const app = f.app({ createPersistence: () => persistence.store });
  const elements = { pedestrians: false, cars: true, obstacles: true };
  dispatched.onAction!({ type: 'select-world-elements', elements });
  expect(persistence.saveProgress).toHaveBeenLastCalledWith(
    expect.objectContaining({ lastWorldElements: elements }),
  );
  f.click(FREE_DRIVE_START);
  await f.flush();
  expect(f.prototypes[0]).toMatchObject({ worldElements: elements });
  app.dispose();
});

it('the pause panel has no lamp buttons or quick-setting chips', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  f.events.onPaused('user');
  expect(f.root.querySelector('.pause-dock')).not.toBeNull();
  expect(f.root.querySelector('.pause-dock [data-car-lamp]')).toBeNull();
  expect(f.root.querySelector('.pause-dock .quick-settings')).toBeNull();
  app.dispose();
});

it('clears a weather hint when the drive closes, so a following lesson starts without it', async () => {
  const f = fixture();
  const app = f.app();
  await f.openPreview();
  const hint = () => f.root.querySelector<HTMLElement>('.weather-hint')!;
  f.events.onWeatherHint!('headlightsHint');
  expect(hint().hidden).toBe(false);
  f.leaveRunning();
  expect(hint().hidden).toBe(true);
  f.click('Bắt đầu bài học');
  await f.flush();
  f.click('Bắt đầu lái');
  await f.flush();
  expect(hint().hidden).toBe(true);
  expect(hint().textContent).toBe('');
  app.dispose();
});

it('links the garage indoor-weather note to the map tiles, and only when it shows', () => {
  const f = fixture();
  const persistence = appPersistence({
    progress: JSON.stringify({ version: 1, completedStages: [], lastVehicle: 'sedan', lastFreeDriveMap: 'garage' }),
  });
  const app = f.app({ createPersistence: () => persistence.store });
  const map = () => f.root.querySelector('#free-drive-map')!;
  expect(f.root.querySelector('#indoor-weather-note')).not.toBeNull();
  expect(map().getAttribute('aria-describedby')).toBe('indoor-weather-note');
  choose(f.root, 'free-drive-map', 'roadside');
  expect(f.root.querySelector('#indoor-weather-note')).toBeNull();
  expect(map().hasAttribute('aria-describedby')).toBe(false);
  app.dispose();
});

describe('offline status and updates (#4)', () => {
  const atMenu = (f: ReturnType<typeof fixture>) => f.root.querySelector('#start-stage') !== null;

  it('a status change updates the menu without moving focus', () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    const freeDrive = [...f.root.querySelectorAll<HTMLButtonElement>('button')]
      .find((node) => node.textContent === FREE_DRIVE_START)!;
    const details = f.root.querySelector<HTMLDetailsElement>('.full-controls')!;
    details.open = true;
    freeDrive.focus();
    const steps: Partial<OfflineStatus>[] = [{ ready: true }, { checking: true }, { checking: false, fetching: true },
      { fetching: false, updateReady: true }];
    for (const step of steps) {
      offline.emit(step);
      expect(document.activeElement).toBe(freeDrive);
    }
    expect(f.root.querySelector('#offline-ready')?.textContent).toBe('Sẵn sàng dùng ngoại tuyến');
    expect(f.root.querySelector('#update-available')?.textContent).toBe('Đã có phiên bản mới.');
    expect(f.root.querySelector<HTMLDetailsElement>('.full-controls')).toBe(details);
    expect(details.open).toBe(true);
    app.dispose();
  });

  it('the update button applies the update', () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    offline.emit({ ready: true, updateReady: true });
    f.click('Cập nhật ngay');
    expect(offline.controller.applyUpdate).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it('no update notice outside the menu', async () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller, createAttemptHistoryStore: () => appHistory() });
    const noNotice = () => {
      offline.emit({ ready: true, updateReady: true });
      expect(f.root.querySelector('#offline-ready, #update-available')).toBeNull();
      expect(offline.controller.reload).not.toHaveBeenCalled();
    };
    f.click('Bắt đầu bài học');
    noNotice(); // loading
    await f.flush();
    noNotice(); // briefing
    f.click('Bắt đầu lái');
    await f.flush();
    noNotice(); // driving
    f.events.onPaused('focus');
    noNotice(); // paused
    f.events.onAttemptOutcome!({ ...attemptSummary, outcome: 'fail', failureReason: 'collision' });
    await f.flush();
    noNotice(); // recap
    f.click(messages.closePreview);
    expect(f.root.querySelector('#update-available')?.textContent).toBe('Đã có phiên bản mới.');
    app.dispose();
  });

  it('an outdated menu reloads', () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    offline.emit({ outdated: true });
    expect(offline.controller.reload).toHaveBeenCalled();
    app.dispose();
  });

  it('an outdated session reloads only at the menu', async () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    await f.openPreview();
    offline.emit({ outdated: true });
    expect(offline.controller.reload).not.toHaveBeenCalled();
    f.leaveRunning();
    expect(offline.controller.reload).toHaveBeenCalled();
    app.dispose();
  });

  it('starting a lesson right after pressing update is not interrupted', async () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    offline.emit({ ready: true, updateReady: true });
    f.click('Cập nhật ngay');
    f.click('Bắt đầu bài học');
    await f.flush();
    offline.emit({ updateReady: false, outdated: true });
    f.click('Bắt đầu lái');
    await f.flush();
    expect(f.factory).toHaveBeenCalledOnce();
    expect(offline.controller.reload).not.toHaveBeenCalled();
    f.leaveRunning();
    expect(offline.controller.reload).toHaveBeenCalled();
    app.dispose();
  });

  it('an open popup delays the reload', () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    f.click(messages.settingsTitle);
    offline.emit({ outdated: true });
    expect(offline.controller.reload).not.toHaveBeenCalled();
    f.click(messages.tutorialBack);
    expect(offline.controller.reload).toHaveBeenCalled();
    app.dispose();
  });

  it('an open information popup delays the reload', () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    f.click('Bảo mật');
    offline.emit({ outdated: true });
    expect(offline.controller.reload).not.toHaveBeenCalled();
    f.root.querySelector<HTMLButtonElement>('.popup-close')!.click();
    expect(offline.controller.reload).toHaveBeenCalled();
    app.dispose();
  });

  it('an outdated tab does not load models', async () => {
    const f = fixture();
    const offline = fakeOffline();
    const loadSceneAssets = vi.fn(async () => makeSceneAssets());
    const app = f.app({
      offline: offline.controller, loadSceneAssets, createAttemptHistoryStore: () => appHistory(),
    });
    f.click('Bắt đầu bài học');
    await f.flush();
    f.click('Bắt đầu lái');
    await f.flush();
    f.events.onAttemptOutcome!({ ...attemptSummary, outcome: 'fail', failureReason: 'collision' });
    await f.flush();
    offline.emit({ outdated: true });
    f.click('Thử lại bài học');
    await f.flush();
    expect(loadSceneAssets).toHaveBeenCalledOnce();
    expect(atMenu(f)).toBe(true);
    expect(offline.controller.reload).toHaveBeenCalled();
    app.dispose();
  });

  it('models that were loading during a takeover are discarded', async () => {
    const f = fixture();
    const offline = fakeOffline();
    const assets = makeSceneAssets();
    const dispose = vi.spyOn(assets, 'dispose');
    let resolveAssets!: (value: SceneAssets) => void;
    const app = f.app({
      offline: offline.controller,
      loadSceneAssets: () => new Promise<SceneAssets>((resolve) => { resolveAssets = resolve; }),
    });
    f.click(FREE_DRIVE_START);
    offline.emit({ outdated: true });
    expect(offline.controller.reload).not.toHaveBeenCalled();
    resolveAssets(assets);
    await f.flush();
    expect(dispose).toHaveBeenCalledOnce();
    expect(f.factory).not.toHaveBeenCalled();
    expect(atMenu(f)).toBe(true);
    expect(offline.controller.reload).toHaveBeenCalled();
    app.dispose();
  });

  it('returning to the menu checks for an update', async () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    expect(offline.controller.checkForUpdate).toHaveBeenCalledTimes(1);
    choose(f.root, 'vehicle', 'cuv');
    expect(offline.controller.checkForUpdate).toHaveBeenCalledTimes(1);
    await f.openPreview();
    f.leaveRunning();
    expect(offline.controller.checkForUpdate).toHaveBeenCalledTimes(2);
    app.dispose();
  });

  it('dispose unsubscribes', () => {
    const f = fixture();
    const offline = fakeOffline();
    const app = f.app({ offline: offline.controller });
    app.dispose();
    expect(offline.unsubscribe).toHaveBeenCalledOnce();
  });
});

describe('installation (#4)', () => {
  function fakeInstall() {
    let available = false;
    const listeners = new Set<() => void>();
    const unsubscribe = vi.fn();
    const controller: InstallController = {
      available: () => available,
      subscribe: vi.fn((listener: () => void) => {
        listeners.add(listener);
        return () => { unsubscribe(); listeners.delete(listener); };
      }),
      prompt: vi.fn(async () => {}),
    };
    return {
      controller, unsubscribe,
      emit(next: boolean) {
        available = next;
        for (const listener of [...listeners]) listener();
      },
    };
  }
  const installButton = (f: ReturnType<typeof fixture>) => f.root.querySelector<HTMLButtonElement>('#install-app');

  it('an install offer shows the button without moving focus', () => {
    const f = fixture();
    const install = fakeInstall();
    const app = f.app({ install: install.controller });
    expect(installButton(f)?.hidden).toBe(true);
    const freeDrive = [...f.root.querySelectorAll<HTMLButtonElement>('button')]
      .find((node) => node.textContent === FREE_DRIVE_START)!;
    freeDrive.focus();
    install.emit(true);
    expect(installButton(f)?.hidden).toBe(false);
    expect(document.activeElement).toBe(freeDrive);
    app.dispose();
  });

  it('the install button opens the browser dialog', () => {
    const f = fixture();
    const install = fakeInstall();
    const app = f.app({ install: install.controller });
    install.emit(true);
    installButton(f)!.click();
    expect(install.controller.prompt).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it('an offer during a drive appears back at the menu', async () => {
    const f = fixture();
    const install = fakeInstall();
    const app = f.app({ install: install.controller });
    await f.openPreview();
    const screen = f.root.firstElementChild;
    install.emit(true);
    expect(f.root.firstElementChild).toBe(screen);
    expect(installButton(f)).toBeNull();
    f.leaveRunning();
    expect(installButton(f)?.hidden).toBe(false);
    app.dispose();
  });

  it('keyboard focus stays in the menu after the install button hides', () => {
    const f = fixture();
    const install = fakeInstall();
    vi.mocked(install.controller.prompt).mockImplementation(async () => install.emit(false));
    const app = f.app({ install: install.controller });
    install.emit(true);
    const button = installButton(f)!;
    button.focus();
    button.click();
    expect(button.hidden).toBe(true);
    expect(document.activeElement).toBe(f.root.querySelector('#start-stage'));
    app.dispose();
  });

  it('dispose stops following install offers', () => {
    const f = fixture();
    const install = fakeInstall();
    const app = f.app({ install: install.controller });
    app.dispose();
    expect(install.unsubscribe).toHaveBeenCalled();
  });
});

describe('practising in a bay in free drive (#204)', () => {
  const facts = {
    vehicleId: 'sedan', elapsedSimulationS: 21, closestSampledClearanceM: 0.4, peakSpeedMps: 1.5, directionChanges: 2,
    curbTouches: 0, nearMisses: [], usedAids: [],
  } as const;
  const target = {
    id: 'garage-6', number: 1, count: 4, side: 'left', distanceM: 6, inside: false, press: 'other',
  } as const;

  async function parked() {
    const f = fixture();
    const persistence = appPersistence();
    const history = appHistory();
    const seen: AppObservation[] = [];
    const app = f.app({
      createPersistence: () => persistence.store, createAttemptHistoryStore: () => history,
      onObservation: (event) => seen.push(event),
    });
    await f.openPreview();
    f.events.onBayPractice!({ near: 4, target, hints: ['hold'] });
    vi.mocked(f.previews[0]!.resume).mockClear();
    persistence.saveProgress.mockClear();
    f.events.onBayParked!(facts);
    return { f, app, history, persistence, seen, preview: f.previews[0]!,
      card: () => f.root.querySelector('#lesson-strip')!.textContent };
  }

  it('shows the recap once, saves nothing and unlocks nothing', async () => {
    const { f, app, seen, history, persistence } = await parked();
    expect(f.root.querySelector('.recap-popup h1')?.textContent).toBe(messages.bayParkedTitle);
    expect(seen.at(-1)).toMatchObject({ kind: 'bay-parked', facts });
    expect(seen.some(({ kind }) => kind === 'outcome')).toBe(false);
    f.click(messages.bayDriveOn);
    await f.flush();
    f.events.onPaused('user');
    expect(f.root.querySelector('.recap-popup')).toBeNull();
    expect(f.root.querySelector('.pause-dock')).not.toBeNull();
    expect(history.append).not.toHaveBeenCalled();
    expect(persistence.recordConfirmedStageSuccess).not.toHaveBeenCalled();
    expect(persistence.saveProgress).not.toHaveBeenCalled();
    app.dispose();
  });

  it('goes on in the same drive', async () => {
    const { f, app, preview } = await parked();
    f.click(messages.bayDriveOn);
    await f.flush();
    expect(preview.resume).toHaveBeenCalledOnce();
    expect(f.factory).toHaveBeenCalledTimes(1);
    expect(f.root.querySelector('.recap-popup')).toBeNull();
    expect(document.activeElement).toBe(f.root.querySelector('#simulation'));
    app.dispose();
  });

  it('waits in the ordinary pause when the drive cannot go on yet', async () => {
    const { f, app, preview } = await parked();
    f.setLockResult(false);
    f.click(messages.bayDriveOn);
    await f.flush();
    expect(preview.resume).not.toHaveBeenCalled();
    expect(f.root.querySelector('.recap-popup')).toBeNull();
    expect(document.activeElement?.textContent).toBe(messages.resumePreview);
    app.dispose();
  });

  it('starts the next drive with no bay marked, after a reset and from the menu', async () => {
    const { f, app, card } = await parked();
    f.click(messages.closePreview);
    await f.flush();
    expect(f.root.querySelector('.recap-popup')).toBeNull();
    await f.openPreview();
    expect(card()).not.toContain(messages.bayTitle);
    f.events.onBayPractice!({ near: 4, target, hints: [] });
    expect(card()).toContain(messages.bayTitle);
    f.events.onPaused('user');
    expect(f.root.querySelector('.recap-popup')).toBeNull();
    f.click(messages.resetPreview);
    await f.flush();
    expect(f.factory).toHaveBeenCalledTimes(3);
    expect(card()).not.toContain(messages.bayTitle);
    app.dispose();
  });

  it('ignores a drive that is over', async () => {
    const { f, app, card } = await parked();
    const { onBayPractice, onBayParked } = f.events;
    f.click(messages.closePreview);
    await f.flush();
    await f.openPreview();
    onBayPractice!({ near: 4, target, hints: [] });
    onBayParked!(facts);
    expect(card()).not.toContain(messages.bayTitle);
    expect(f.root.querySelector('.recap-popup')).toBeNull();
    app.dispose();
  });
});

describe('asks before a drive is thrown away (#234)', () => {
  const dialog = (f: ReturnType<typeof fixture>) => f.root.querySelector<HTMLElement>('.confirm-dialog');
  const answer = (f: ReturnType<typeof fixture>, label: string) => [...dialog(f)!.querySelectorAll('button')]
    .find((button) => button.textContent === label)!.click();
  /** Whether the browser would ask before it closes or reloads the page. */
  const pageAsks = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  const inMenu = (f: ReturnType<typeof fixture>) =>
    f.root.querySelector('#start-stage') !== null && f.root.querySelector('#simulation') === null;

  async function drive(mode: 'lesson' | 'free', { moved = true, ...overrides }:
    { moved?: boolean } & Parameters<typeof createApp>[1] = {}) {
    const f = fixture();
    const app = f.app({ createAttemptHistoryStore: () => appHistory(), ...overrides });
    if (mode === 'lesson') {
      f.click('Bắt đầu bài học');
      await f.flush();
      f.click(messages.startDriving);
    } else f.click(FREE_DRIVE_START);
    await f.flush();
    f.events.onTelemetry({ ...observedTelemetry, signedSpeedMps: 0, totalSpeedMps: 0.02 });
    if (moved) f.events.onTelemetry(observedTelemetry);
    return { f, app };
  }

  it.each([
    ['lesson', messages.closePreview], ['lesson', messages.retryLesson],
    ['free', messages.closePreview], ['free', messages.resetPreview],
  ] as const)('%s: %s waits for the answer', async (mode, label) => {
    const { f, app } = await drive(mode);
    f.events.onPaused('user');
    f.click(label);
    expect(dialog(f)).not.toBeNull();
    expect(f.live).toBe(1);
    expect(f.root.querySelector<HTMLElement>('#hud')!.inert).toBe(true);

    answer(f, messages.stay);
    expect(dialog(f)).toBeNull();
    expect(f.root.querySelector('.pause-dock')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe(label);
    expect(f.live).toBe(1);

    f.click(label);
    answer(f, label);
    await f.flush();
    expect(dialog(f)).toBeNull();
    expect(f.previews[0]!.dispose).toHaveBeenCalledOnce();
    if (label === messages.closePreview) expect(inMenu(f)).toBe(true);
    else if (mode === 'free') expect(f.factory).toHaveBeenCalledTimes(2);
    else expect(f.root.textContent).toContain(messages.startDriving);
    app.dispose();
  });

  it.each(['lesson', 'free'] as const)('%s: leaves a car that has not moved without a question', async (mode) => {
    const { f, app } = await drive(mode, { moved: false });
    expect(pageAsks()).toBe(false);
    f.events.onPaused('user');
    f.click(messages.closePreview);
    expect(dialog(f)).toBeNull();
    expect(inMenu(f)).toBe(true);
    app.dispose();
  });

  it('a new drive starts with nothing to lose', async () => {
    const { f, app } = await drive('free');
    f.events.onPaused('user');
    f.click(messages.resetPreview);
    answer(f, messages.resetPreview);
    await f.flush();
    expect(pageAsks()).toBe(false);
    f.events.onPaused('user');
    f.click(messages.closePreview);
    expect(inMenu(f)).toBe(true);
    app.dispose();
  });

  it('does not ask after a contact in free drive, but again once the drive goes on from nearby', async () => {
    const { f, app } = await drive('free');
    f.events.onPaused('contact');
    expect(pageAsks()).toBe(false);
    f.click(messages.putBack);
    await f.flush();
    expect(pageAsks()).toBe(true);
    f.events.onPaused('user');
    f.click(messages.closePreview);
    expect(dialog(f)).not.toBeNull();
    answer(f, messages.stay);
    f.events.onPaused('contact');
    f.click(messages.closePreview);
    expect(inMenu(f)).toBe(true);
    app.dispose();
  });

  it('does not ask after a finished lesson', async () => {
    for (const [outcome, label] of [
      ['success', messages.closePreview], ['fail', messages.closePreview], ['fail', messages.retryLesson],
    ] as const) {
      const { f, app } = await drive('lesson');
      f.events.onAttemptOutcome!({
        ...attemptSummary, outcome, failureReason: outcome === 'fail' ? 'collision' : null,
      });
      await f.flush();
      expect(pageAsks()).toBe(false);
      f.click(label);
      expect(dialog(f)).toBeNull();
      expect(f.previews[0]!.dispose).toHaveBeenCalledOnce();
      app.dispose();
      document.body.replaceChildren();
    }
  });

  it('does not ask on the card after parking in the marked bay, but again once the drive goes on', async () => {
    const facts = {
      vehicleId: 'sedan', elapsedSimulationS: 30, closestSampledClearanceM: 0.5, peakSpeedMps: 1,
      directionChanges: 0, curbTouches: 0, nearMisses: [], usedAids: [],
    } as const;
    const { f, app } = await drive('free');
    f.events.onBayParked!(facts);
    expect(pageAsks()).toBe(false);
    f.click(messages.bayDriveOn);
    await f.flush();
    expect(pageAsks()).toBe(true);
    f.events.onBayParked!(facts);
    f.click(messages.closePreview);
    expect(dialog(f)).toBeNull();
    expect(inMenu(f)).toBe(true);
    app.dispose();
  });

  it('the browser asks before it closes the page of a drive that has moved, running or paused', async () => {
    const { f, app } = await drive('lesson', { moved: false });
    expect(pageAsks()).toBe(false);
    f.events.onTelemetry(observedTelemetry);
    expect(pageAsks()).toBe(true);
    f.events.onPaused('user');
    expect(pageAsks()).toBe(true);
    f.click(messages.closePreview);
    expect(pageAsks()).toBe(true);
    answer(f, messages.closePreview);
    expect(pageAsks()).toBe(false);
    app.dispose();

    const second = await drive('free');
    expect(pageAsks()).toBe(true);
    second.app.dispose();
    expect(pageAsks()).toBe(false);
  });

  it('the reload for an update does not meet the question of the browser', async () => {
    const offline = fakeOffline();
    const asked: boolean[] = [];
    vi.mocked(offline.controller.reload).mockImplementation(() => { asked.push(pageAsks()); });
    const { f, app } = await drive('free', { offline: offline.controller });
    offline.emit({ outdated: true });
    f.events.onPaused('user');
    // One question is enough, although a new drive would need the files of the release that is gone.
    f.click(messages.resetPreview);
    answer(f, messages.resetPreview);
    await f.flush();
    expect(dialog(f)).toBeNull();
    expect(inMenu(f)).toBe(true);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked).not.toContain(true);
    app.dispose();
  });

  it('gives the focus back where it was asked, in the history and in Help', async () => {
    const f = fixture();
    const app = f.app({
      createAttemptHistoryStore: () => appHistory([{
        id: 'a', completedAt: '2026-11-04T10:00:00.000Z', summary: attemptSummary,
      }]),
    });
    f.click(messages.openHistory);
    await f.flush();
    f.click(messages.historyReset);
    answer(f, messages.cancelHistoryReset);
    expect(document.activeElement?.textContent).toBe(messages.historyReset);
    f.click(messages.closePreview);
    f.click(messages.help);
    f.click(messages.tutorialRecordReset);
    answer(f, messages.cancel);
    expect(document.activeElement?.textContent).toBe(messages.tutorialRecordReset);
    app.dispose();
  });
});

describe('the pause button resumes from the pause menu (#116)', () => {
  async function pausedDrive(open: typeof FREE_DRIVE_START | 'lesson' = FREE_DRIVE_START) {
    const f = fixture();
    const pad = testGamepad();
    const frames = new Map<number, FrameRequestCallback>();
    let id = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.set(++id, callback);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => { frames.delete(handle); });
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const persistence = appPersistence({
      calibration: JSON.stringify({ version: 1, entries: [{
        version: 3, deviceId: 'wheel', steeringAxis: 0, steeringLeft: -1, steeringCenter: 0, steeringRight: 1,
        throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
        brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
        reverseButton: 4, driveButton: 5, pauseButton: 8,
      }] }),
    });
    const app = f.app({ createPersistence: () => persistence.store, getGamepads: () => [pad] });
    choose(f.root, 'input-source', 'gamepad');
    choose(f.root, 'input-device', '0');
    f.click('Dùng hiệu chuẩn đã lưu');
    if (open === 'lesson') {
      f.root.querySelector<HTMLButtonElement>('#start-stage')!.click();
      await f.flush();
      f.click(messages.startDriving);
    } else f.click(open);
    await f.flush();
    await f.flush();
    const resume = vi.mocked(f.previews[0]!.resume);
    const poll = async (pressed: boolean) => {
      pad.buttons[8] = { value: Number(pressed), pressed, touched: pressed };
      for (const [handle, callback] of [...frames]) { frames.delete(handle); callback(0); }
      await f.flush();
    };
    const pause = (reason: 'user' | 'contact' = 'user') => {
      f.events.onPaused(reason);
      resume.mockClear();
    };
    return { f, app, pad, focus, frames, resume, poll, pause,
      running: () => f.root.querySelector('.pause-dock') === null };
  }

  it.each([FREE_DRIVE_START, 'lesson'] as const)('goes back to the drive on a fresh press: %s', async (open) => {
    const d = await pausedDrive(open);
    d.pause();
    await d.poll(true); // still held from the press that paused
    expect(d.resume).not.toHaveBeenCalled();
    await d.poll(false);
    await d.poll(true);
    expect(d.resume).toHaveBeenCalledOnce();
    expect(d.running()).toBe(true);
    expect(d.frames.size).toBe(0);
    d.app.dispose();
  });

  it('means "stay" while the pause menu asks, and the next fresh press goes back to the drive (#234)', async () => {
    const d = await pausedDrive();
    d.f.events.onTelemetry(observedTelemetry);
    d.pause();
    d.f.click(messages.closePreview);
    expect(d.f.root.querySelector('.confirm-dialog')).not.toBeNull();
    await d.poll(false); await d.poll(true);
    expect(d.f.root.querySelector('.confirm-dialog')).toBeNull();
    expect(d.running()).toBe(false);
    expect(document.activeElement?.textContent).toBe(messages.closePreview);
    await d.poll(true); // still held
    expect(d.resume).not.toHaveBeenCalled();
    await d.poll(false); await d.poll(true);
    expect(d.resume).toHaveBeenCalledOnce();
    d.app.dispose();
  });

  it('a pad that is gone says so at once, without a question that leads nowhere', async () => {
    const d = await pausedDrive();
    d.f.events.onTelemetry(observedTelemetry);
    d.pause();
    d.f.events.onNotice('controllerDisconnected');
    d.f.click(messages.resetPreview);
    expect(d.f.root.querySelector('.confirm-dialog')).toBeNull();
    expect(d.f.root.querySelector('#status-message')?.textContent).toContain(messages.controllerNeedsSetup);
    expect(d.f.live).toBe(1);
    d.app.dispose();
  });

  it('stays paused when the drive refuses to resume, and the next fresh press retries', async () => {
    const d = await pausedDrive();
    d.pause();
    d.resume.mockReturnValueOnce(false); // a pedal is still held
    await d.poll(false); await d.poll(true);
    expect(d.running()).toBe(false);
    await d.poll(true);
    expect(d.resume).toHaveBeenCalledOnce();
    await d.poll(false); await d.poll(true);
    expect(d.resume).toHaveBeenCalledTimes(2);
    expect(d.running()).toBe(true);
    d.app.dispose();
  });

  it('puts the car back nearby after a collision stop (#203)', async () => {
    const d = await pausedDrive();
    const putBack = vi.mocked(d.f.previews[0]!.putBack);
    d.pause('contact');
    await d.poll(true); // still held from the drive
    expect(putBack).not.toHaveBeenCalled();
    await d.poll(false); await d.poll(true);
    expect(putBack).toHaveBeenCalledOnce();
    expect(d.resume).toHaveBeenCalledOnce();
    expect(putBack.mock.invocationCallOrder[0]).toBeLessThan(d.resume.mock.invocationCallOrder[0]!);
    expect(d.running()).toBe(true);
    d.app.dispose();
  });

  it('goes on from there with the next press when a pedal was still held (#203)', async () => {
    const d = await pausedDrive();
    d.pause('contact');
    d.resume.mockReturnValueOnce(false);
    await d.poll(false); await d.poll(true);
    expect(d.running()).toBe(false);
    expect(d.f.root.querySelector('[role="alertdialog"]')).toBeNull();
    await d.poll(false); await d.poll(true);
    expect(d.running()).toBe(true);
    expect(d.f.previews[0]!.putBack).toHaveBeenCalledOnce();
    expect(d.f.previews).toHaveLength(1);
    d.app.dispose();
  });

  it('drives on from the recap of a parked bay (#204)', async () => {
    const d = await pausedDrive();
    d.f.events.onBayParked!({
      vehicleId: 'sedan', elapsedSimulationS: 21, closestSampledClearanceM: null, peakSpeedMps: 1, directionChanges: 0,
      curbTouches: 0, nearMisses: [], usedAids: [],
    });
    d.resume.mockClear();
    expect(d.f.root.querySelector('.recap-popup')).not.toBeNull();
    await d.poll(false); await d.poll(true);
    expect(d.resume).toHaveBeenCalledOnce();
    expect(d.f.root.querySelector('.recap-popup')).toBeNull();
    d.app.dispose();
  });

  it('leads from that recap to the choice of a device when the pad is gone (#204)', async () => {
    const d = await pausedDrive();
    d.f.events.onBayParked!({
      vehicleId: 'sedan', elapsedSimulationS: 21, closestSampledClearanceM: null, peakSpeedMps: 1, directionChanges: 0,
      curbTouches: 0, nearMisses: [], usedAids: [],
    });
    d.resume.mockClear();
    d.pad.connected = false;
    d.f.click(messages.bayDriveOn);
    await d.f.flush();
    expect(d.resume).not.toHaveBeenCalled();
    choose(d.f.root, 'input-source', 'keyboard');
    d.f.click(messages.resumePreview);
    await d.f.flush();
    expect(d.resume).toHaveBeenCalledOnce();
    d.app.dispose();
  });

  it('puts the car back without the pad too, and then another device can be chosen (#203)', async () => {
    const d = await pausedDrive();
    d.pause('contact');
    d.pad.connected = false;
    d.f.click(messages.putBack);
    await d.f.flush();
    expect(d.f.previews[0]!.putBack).toHaveBeenCalledOnce();
    expect(d.resume).not.toHaveBeenCalled();
    expect(d.f.root.querySelector('[role="alertdialog"]')).toBeNull();
    choose(d.f.root, 'input-source', 'keyboard');
    d.f.click(messages.resumePreview);
    await d.f.flush();
    expect(d.resume).toHaveBeenCalledOnce();
    expect(d.running()).toBe(true);
    d.app.dispose();
  });

  it.each([messages.settingsTitle, messages.help, messages.calibrate])('does nothing while %s is open', async (label) => {
    const d = await pausedDrive();
    d.pause();
    d.f.click(label);
    await d.poll(false); await d.poll(true);
    expect(d.resume).not.toHaveBeenCalled();
    d.app.dispose();
  });

  it('does nothing in another window, with the keyboard selected, or once the app is gone', async () => {
    const d = await pausedDrive();
    d.pause();
    d.focus.mockReturnValue(false);
    await d.poll(false); await d.poll(true);
    expect(d.resume).not.toHaveBeenCalled();
    d.focus.mockReturnValue(true);
    choose(d.f.root, 'input-source', 'keyboard');
    await d.poll(false); await d.poll(true);
    expect(d.resume).not.toHaveBeenCalled();
    choose(d.f.root, 'input-source', 'gamepad');
    d.app.dispose();
    expect(d.frames.size).toBe(0);
  });

  it('does nothing on a lesson result', async () => {
    const d = await pausedDrive('lesson');
    d.f.events.onAttemptOutcome!({ ...attemptSummary, outcome: 'fail', failureReason: 'collision' });
    d.resume.mockClear();
    await d.poll(false); await d.poll(true);
    expect(d.resume).not.toHaveBeenCalled();
    d.app.dispose();
  });
});

describe('the offer of lower graphics after a slow drive (#174)', () => {
  const SLOW = messages.graphicsOfferTitle;
  /** The app on a 60 Hz screen; `measure()` lets it see that once a drive has stopped. */
  function slowApp() {
    const f = fixture();
    const persistence = appPersistence();
    let measured: ((frameMs: number) => void) | null = null;
    const app = f.app({
      createPersistence: () => persistence.store,
      createAttemptHistoryStore: () => appHistory(),
      createGraphicsOffer: () => createGraphicsOffer(createGraphicsOfferRecord(() => localStorage), (done) => {
        measured = done;
        return () => { measured = null; };
      }),
    });
    return {
      f, app, persistence,
      drive(fps: number, seconds = 15) { for (let i = 0; i < fps * seconds; i++) f.events.onLoop!(1 / fps); },
      measure() { measured?.(1000 / 60); measured = null; },
      measuring: () => measured !== null,
      offer: () => f.root.querySelector<HTMLElement>('[data-graphics-offer]'),
      settings: () => JSON.parse(persistence.values.get('park-core.settings.v1')!) as Record<string, unknown>,
      async startLesson() {
        f.click(messages.startStage);
        await f.flush();
        f.click(messages.startDriving);
        await f.flush();
      },
    };
  }

  it('shows nothing during the drive, then the offer in the pause panel, with the focus left on resume', async () => {
    const { f, app, drive, measure } = slowApp();
    await f.openPreview();
    drive(30);
    expect(f.root.textContent).not.toContain(SLOW);
    f.events.onPaused('user');
    expect(f.root.textContent).not.toContain(SLOW);
    measure();
    expect(f.root.querySelector('.pause-dock')!.textContent).toContain(SLOW);
    expect(document.activeElement?.textContent).toBe(messages.resumePreview);
    app.dispose();
  });

  it('shows nothing on a computer that keeps up, or after one long stop such as loading', async () => {
    const { f, app, drive, measure } = slowApp();
    await f.openPreview();
    f.events.onLoop!(12);
    drive(60, 60);
    f.events.onLoop!(12);
    drive(60, 5);
    f.events.onPaused('user');
    measure();
    expect(f.root.textContent).not.toContain(SLOW);
    app.dispose();
  });

  it('a yes is saved at once, leaves the paused drive as it was built, and counts from the next one', async () => {
    const { f, app, drive, measure, settings } = slowApp();
    await f.openPreview();
    drive(30);
    f.events.onPaused('user');
    measure();
    f.click(messages.graphicsOfferAccept);
    expect(settings()).toMatchObject({
      preset: 'balanced', resolutionScale: 0.75, frameRateCap: 60, mirrorQuality: 'low', overheadQuality: 'low',
    });
    expect(f.previews[0]!.updateSettings).not.toHaveBeenCalled();
    // Anything else changed in this drive must not bring the new graphics into it.
    dispatched.onAction!({ type: 'quick-setting', setting: 'overhead' });
    f.click(messages.settingsTitle);
    const mode = f.root.querySelector<HTMLSelectElement>('#camera-mode')!;
    mode.value = 'chase';
    mode.dispatchEvent(new Event('change'));
    expect(f.previews[0]!.updateSettings).toHaveBeenCalledTimes(2);
    expect(f.previews[0]!.updateSettings).toHaveBeenLastCalledWith(expect.objectContaining({
      overhead: true, cameraMode: 'chase',
      preset: 'high', resolutionScale: 1, frameRateCap: 'display', mirrorQuality: 'high',
    }));
    expect(settings()).toMatchObject({ preset: 'balanced', cameraMode: 'chase' });
    f.click(messages.tutorialBack);
    f.click(messages.resetPreview);
    await f.flush();
    expect(f.prototypes[1]).toMatchObject({ settings: { preset: 'balanced', resolutionScale: 0.75, cameraMode: 'chase' } });
    app.dispose();
  });

  it('a no changes nothing and is not asked again, also after the app was closed', async () => {
    const first = slowApp();
    await first.f.openPreview();
    first.drive(30);
    first.f.events.onPaused('user');
    first.measure();
    first.f.click(messages.graphicsOfferDecline);
    expect(first.offer()!.textContent).toContain(messages.graphicsOfferFinal);
    expect(first.persistence.values.has('park-core.settings.v1')).toBe(false);
    first.app.dispose();
    first.f.root.remove();

    const next = slowApp();
    await next.f.openPreview();
    next.drive(20, 60);
    next.f.events.onPaused('user');
    next.measure();
    expect(next.f.root.textContent).not.toContain(SLOW);
    next.app.dispose();
  });

  it('shows the offer in the results, also when the saved history redraws them, with the focus on the main button', async () => {
    const { f, app, drive, measure, offer, startLesson } = slowApp();
    await startLesson();
    drive(30);
    f.events.onAttemptOutcome!(attemptSummary);
    measure();
    expect(offer()!.textContent).toContain(SLOW);
    await f.flush();
    await vi.waitFor(() => expect(f.root.textContent).toContain(messages.historyPersistent));
    expect(offer()!.textContent).toContain(SLOW);
    expect(document.activeElement?.textContent).toBe(messages.continue);
    f.click(messages.graphicsOfferAccept);
    f.click(messages.retryLesson);
    await f.flush();
    f.click(messages.startDriving);
    await f.flush();
    expect(f.prototypes[1]).toMatchObject({ settings: { preset: 'balanced' } });
    app.dispose();
  });

  it('does not repeat the answer at the next pause, and looks at the drive afresh after each resume', async () => {
    const { f, app, drive, measure } = slowApp();
    await f.openPreview();
    // Two seconds after each start do not count, however often it is paused.
    for (let stop = 0; stop < 10; stop++) {
      drive(30, 2);
      f.events.onPaused('user');
      measure();
      expect(f.root.textContent).not.toContain(SLOW);
      f.click(messages.resumePreview);
      await f.flush();
    }
    drive(30);
    f.events.onPaused('user');
    measure();
    f.click(messages.graphicsOfferDecline);
    expect(f.root.textContent).toContain(messages.graphicsOfferDeclined);
    f.click(messages.resumePreview);
    await f.flush();
    f.events.onPaused('user');
    expect(f.root.textContent).not.toContain(messages.graphicsOfferDeclined);
    app.dispose();
  });

  it('waits for the next ordinary pause when the car was put back nearby after a contact (#203)', async () => {
    const { f, app, drive, measure } = slowApp();
    await f.openPreview();
    drive(30);
    f.events.onPaused('contact');
    measure();
    expect(f.root.textContent).not.toContain(SLOW);
    f.click(messages.putBack);
    await f.flush();
    expect(f.root.textContent).not.toContain(SLOW);
    f.events.onPaused('user');
    measure();
    expect(f.root.querySelector('.pause-dock')!.textContent).toContain(SLOW);
    expect(document.activeElement?.textContent).toBe(messages.resumePreview);
    app.dispose();
  });

  it('stops looking at the screen when the learner goes back to the menu', async () => {
    const { f, app, drive, measuring } = slowApp();
    await f.openPreview();
    drive(30);
    f.events.onPaused('user');
    expect(measuring()).toBe(true);
    f.click(messages.closePreview);
    expect(measuring()).toBe(false);
    app.dispose();
  });

  it('stays out of the alert after a contact stop, also when it was already on the screen', async () => {
    const { f, app, drive, measure } = slowApp();
    await f.openPreview();
    drive(30);
    f.events.onPaused('contact');
    measure();
    expect(f.root.textContent).not.toContain(SLOW);
    f.click(messages.resetPreview);
    await f.flush();
    drive(30);
    f.events.onPaused('user');
    measure();
    expect(f.root.textContent).toContain(SLOW);
    f.click(messages.resumePreview);
    await f.flush();
    f.events.onPaused('contact');
    measure();
    expect(f.root.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(f.root.textContent).not.toContain(SLOW);
    app.dispose();
  });

  it('keeps an offer that came while the settings were open for when they close', async () => {
    const { f, app, drive, measure } = slowApp();
    await f.openPreview();
    drive(30);
    f.events.onPaused('user');
    f.click(messages.settingsTitle);
    measure();
    expect(f.root.textContent).not.toContain(SLOW);
    f.click(messages.tutorialBack);
    expect(f.root.querySelector('.pause-dock')!.textContent).toContain(SLOW);
    app.dispose();
  });
});
