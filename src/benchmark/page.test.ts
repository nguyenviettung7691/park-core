// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMeasurement } from './metrics';
import { installLockRules } from './pointer-lock-test-utils';
import { createBenchmarkPage, createEnvironmentReader, downloadJson, type BenchmarkPageOptions } from './page';
import { BENCHMARK_CASES, REFERENCE_MACHINE, buildReport, workloadSettings, type CaseOutcome } from './report';
import type { ComputerReading } from './computer';
import type { SettingsSaveV1 } from '../runtime-types';
import type { Preview, PreviewEvents, PreviewFrameSample } from '../render/preview';
import type { SceneAssets } from '../runtime-types';
import { createPersistence, type StoragePort } from '../storage/persistence';
import { ENVIRONMENT_IDS } from '../world/environments';
import { TIMES_OF_DAY, WEATHERS } from '../world/weather/conditions';

const TIMING = { warmupMs: 20, measurementMs: 50, testOnly: true } as const;
const CASES = [
  ['sedan', 'driver', 'garage'], ['cuv', 'chase', 'two-way'], ['cuv', 'driver', 'alley'],
  ['sedan', 'chase', 'park'], ['cuv', 'driver', 'carpark'], ['sedan', 'chase', 'roadside'],
] as const;
const COUNT = CASES.length;
const ENVIRONMENTS = CASES.map(([, , environment]) => environment);
const STREET_START = { x: -1.15, z: 28, yawRad: 0 };

interface Live {
  events: PreviewEvents;
  preview: Preview;
  prototype: Record<string, unknown>;
  assets: SceneAssets;
}

function harness(extra: Partial<BenchmarkPageOptions> = {}) {
  const rules = installLockRules();
  const root = document.createElement('div');
  document.body.append(root);
  let nowMs = 1000;
  const environment = {
    userAgent: 'TestAgent/1.0',
    viewport: { width: 2560, height: 1440 },
    screen: { width: 2560, height: 1440 },
    window: { width: 2560, height: 1440 },
    fullScreen: false,
    devicePixelRatio: 1,
    renderer: { vendor: 'Vendor', renderer: 'Renderer' } as { vendor: string; renderer: string } | null,
  };
  const downloads: { name: string; text: string }[] = [];
  const assetsMade: { dispose: ReturnType<typeof vi.fn> }[] = [];
  const loads: { vehicle: string; environment: string; signal: AbortSignal; npcModels: readonly string[] }[] = [];
  const lives: Live[] = [];
  /** This browser's storage, and what it says about the computer. */
  const saved = new Map<string, string>();
  const storage: StoragePort = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => { saved.set(key, value); },
    removeItem: (key) => { saved.delete(key); },
  };
  const computer = {
    reading: {
      details: {
        gpu: { text: 'Radeon RX 7700 XT', said: 'Radeon RX 7700 XT' }, ram: { text: '≥32 GB', said: '32' },
        os: { text: 'Windows 11', said: 'Windows 19.0.0' }, browser: { text: 'Google Chrome 159', said: 'Google Chrome 159' },
      },
      threads: 16,
    } as ComputerReading,
    refreshHz: 60 as number | null,
    refreshGate: null as Promise<void> | null,
  };
  const measureRefresh = vi.fn(async () => {
    if (computer.refreshGate) await computer.refreshGate;
    return computer.refreshHz;
  });
  const state = {
    loadGate: null as Promise<void> | null,
    loadError: null as Error | null,
    createError: null as Error | null,
  };
  /** Loading, drawing and clearing away, in the order they came. */
  const order: string[] = [];
  const loadSceneAssets = vi.fn(async (
    env: string, vehicle: string, signal: AbortSignal, _progress?: unknown,
    options?: { npcModels?: readonly string[] },
  ) => {
    loads.push({ vehicle, environment: env, signal, npcModels: options?.npcModels ?? [] });
    order.push(`load ${env}`);
    if (state.loadGate) await state.loadGate;
    if (state.loadError) throw state.loadError;
    const dispose = vi.fn();
    assetsMade.push({ dispose });
    return { dispose } as unknown as SceneAssets;
  });
  const createPreview = vi.fn((
    canvas: HTMLCanvasElement, _container: HTMLElement, events: PreviewEvents, prototype: unknown,
  ) => {
    if (state.createError) throw state.createError;
    const proto = prototype as Record<string, unknown>;
    const assets = proto.sceneAssets as SceneAssets;
    let disposed = false;
    order.push(`draw ${proto.environmentId}`);
    const preview = {
      // As the real one: it runs only while its own canvas holds the lock, and lets go of that alone.
      resume: vi.fn(() => document.pointerLockElement === canvas),
      pause: vi.fn(),
      enqueue: vi.fn(),
      dispose: vi.fn(() => {
        if (disposed) return;
        disposed = true;
        order.push(`clear ${proto.environmentId}`);
        if (document.pointerLockElement === canvas) document.exitPointerLock();
        assets.dispose();
      }),
    } as unknown as Preview;
    expect(canvas.isConnected).toBe(true);
    lives.push({ events, preview, prototype: proto, assets });
    return preview;
  });
  const page = createBenchmarkPage(root, {
    createPreview: createPreview as unknown as BenchmarkPageOptions['createPreview'],
    loadSceneAssets: loadSceneAssets as unknown as BenchmarkPageOptions['loadSceneAssets'],
    now: () => nowMs,
    timing: TIMING,
    readEnvironment: () => ({
      ...environment, viewport: { ...environment.viewport }, screen: { ...environment.screen },
      window: { ...environment.window },
    }),
    download: (name, text) => downloads.push({ name, text }),
    buildRevision: 'abc123',
    lockSettleMs: 0,
    restMs: 0,
    readComputer: async () => computer.reading,
    measureRefresh,
    getStorage: () => storage,
    ...extra,
  });
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  function fill(overrides: Record<string, string> = {}) {
    const values: Record<string, string> = {
      'meta-cpu': 'Test CPU', 'meta-gpu': 'Test GPU', 'meta-ram': '32 GB', 'meta-os': 'Windows 11 26100',
      'meta-driver': 'Driver 1.0', 'meta-browser': 'Browser 1.0', 'meta-refresh': '60', ...overrides,
    };
    for (const [id, value] of Object.entries(values)) $<HTMLInputElement>(id).value = value;
    $<HTMLInputElement>('meta-confirm-zoom').checked = true;
  }
  /** The one click of a run, up to the first case warming up. */
  async function begin() {
    $('benchmark-start').click();
    await flush();
  }
  const press = (code: string) => {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };
  const live = () => lives[lives.length - 1]!;
  function frame(offset: number, over: Partial<PreviewFrameSample> = {}) {
    live().events.onFrame?.({
      completedAtMs: 1000 + offset, elapsedS: 0.01, droppedTimeS: 0, clampedTimeS: 0,
      drawingWidthPx: 2560, drawingHeightPx: 1440, ...over,
    });
  }
  const finishFrames = (over: Partial<PreviewFrameSample> = {}) => {
    for (const t of [10, 20, 30, 40, 50, 60, 70]) frame(t, over);
  };
  /** One click, and then so many cases to their end. The next one has begun afterwards, if there is one. */
  async function runCases(count: number, over: Partial<PreviewFrameSample> = {}) {
    await begin();
    for (let index = 0; index < count; index++) {
      finishFrames(over);
      await flush();
    }
  }
  const report = () => {
    $('benchmark-export').click();
    return JSON.parse(downloads[downloads.length - 1]!.text) as Record<string, any>;
  };
  return {
    root, page, $, flush, fill, begin, live, lives, frame, finishFrames, runCases, report, downloads, state,
    rules, order, press, environment, assetsMade, loads, loadSceneAssets, createPreview, saved, storage, computer, measureRefresh,
    setNow: (value: number) => { nowMs = value; },
  };
}
type Harness = ReturnType<typeof harness>;
let current: Harness | null = null;
function setup(extra: Partial<BenchmarkPageOptions> = {}) {
  current = harness(extra);
  return current;
}

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => {
  current?.page.dispose();
  current?.rules.uninstall();
  current = null;
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

describe('benchmark workload', () => {
  it('draws the graphics a new learner gets', () => {
    const { preset, resolutionScale, frameRateCap, antialias, mirrorQuality, overheadQuality } =
      createPersistence(() => null).snapshot().settings;
    expect(workloadSettings('driver')).toMatchObject({
      preset, resolutionScale, frameRateCap, antialias, mirrorQuality, overheadQuality,
    });
  });
});

describe('setup validation', () => {
  it('does not load anything until actual machine metadata and confirmations are complete', async () => {
    const h = setup();
    h.$('benchmark-start').click();
    await h.flush();
    expect(h.loadSceneAssets).not.toHaveBeenCalled();
    expect(h.$('benchmark-status').textContent).not.toBe('');

    h.fill();
    h.$<HTMLInputElement>('meta-confirm-zoom').checked = false;
    h.$('benchmark-start').click();
    expect(h.loadSceneAssets).not.toHaveBeenCalled();

    h.fill({ 'meta-cpu': '  ' });
    h.$('benchmark-start').click();
    expect(h.loadSceneAssets).not.toHaveBeenCalled();
  });

  it('says why it does not measure on a screen below 60 Hz', async () => {
    const h = setup();
    h.fill({ 'meta-refresh': '50' });
    await h.begin();
    expect(h.loadSceneAssets).not.toHaveBeenCalled();
    expect(h.root.querySelector('[role="alert"]')!.textContent).toMatch(/50 Hz.*57 khung hình mỗi giây.*60 Hz trở lên/);
  });

  // What Windows says of many screens that are sold as 60 Hz.
  it('takes 59.94 Hz for 60 Hz, as its own measuring does', async () => {
    const h = setup();
    h.fill({ 'meta-refresh': '59.94' });
    await h.runCases(1);
    h.press('Escape');
    expect(h.report()).toMatchObject({ refresh: { hz: 59.94, kind: 'at-60-hz' }, cases: [{ screenFrames: null }, {}] });
  });

  it('shows no report button before there is a result', () => {
    const h = setup();
    expect(h.$<HTMLButtonElement>('benchmark-export')).toMatchObject({ disabled: true, hidden: true });
  });

  it('says on both pages how long a case takes', () => {
    for (const embedded of [false, true]) {
      const h = setup({ embedded });
      expect(h.root.querySelector('.bm-intro')!.textContent)
        .toContain('tình huống khởi động 5 giây rồi đo 10 giây');
      h.page.dispose();
    }
  });

  it('never instantiates the learner app, and keeps only the details of the computer', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const h = setup({ getStorage: undefined });
    expect(getItem).not.toHaveBeenCalled();
    h.fill();
    await h.begin();
    h.finishFrames();
    expect(new Set([...getItem.mock.calls, ...setItem.mock.calls].map(([key]) => key)))
      .toEqual(new Set(['park-core.computer.v1']));
    expect(setItem).toHaveBeenCalledTimes(1);
    localStorage.clear();
    expect(h.root.querySelector('#hud, #app')).toBeNull();
  });
});

describe('filling in the details of the computer (#219)', () => {
  const press = async (h: Harness) => { h.$('benchmark-autofill').click(); await h.flush(); };
  const boxes = (h: Harness) => Object.fromEntries(['cpu', 'gpu', 'ram', 'os', 'driver', 'browser', 'refresh']
    .map((key) => [key, h.$<HTMLInputElement>(`meta-${key}`).value]));
  const source = (h: Harness, key: string) => h.$(`meta-${key}-source`);
  const kinds = (h: Harness) => Object.fromEntries(Object.keys(boxes(h)).map((key) => [key, source(h, key).dataset.source]));
  const announced = (h: Harness) => h.$('benchmark-autofill-status').textContent;
  function type(h: Harness, key: string, value: string) {
    const input = h.$<HTMLInputElement>(`meta-${key}`);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const EVERYTHING = {
    cpu: 'Ryzen 7 7800X3D', gpu: 'Radeon RX 7700 XT', ram: '32 GB DDR5-5600', os: 'Windows 11 build 26300',
    driver: '25.11.1', browser: 'Google Chrome 159', refresh: '60',
  };
  /** The same browser some days later, after a report was made with everything filled in. */
  async function laterVisit(extra: Partial<BenchmarkPageOptions> = {}) {
    const first = setup();
    await press(first);
    for (const [key, value] of Object.entries(EVERYTHING)) type(first, key, value);
    first.$<HTMLInputElement>('meta-confirm-zoom').checked = true;
    first.$('benchmark-start').click();
    await first.flush();
    first.page.dispose();
    const h = setup({ getStorage: () => first.storage, ...extra });
    return { h, saved: first.saved };
  }

  it('is a button with a name, above the boxes, that is described and says what is kept', () => {
    for (const embedded of [false, true]) {
      const h = setup({ embedded });
      const button = h.$<HTMLButtonElement>('benchmark-autofill');
      expect(button.type).toBe('button');
      expect(button.textContent).toBe('Tự điền');
      expect(button.compareDocumentPosition(h.$('meta-cpu')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const about = h.$(button.getAttribute('aria-describedby')!).textContent;
      expect(about).toContain('chỉ được nhớ trong trình duyệt này');
      expect(about).toContain('không gửi');
      expect(h.root.querySelector('legend')!.textContent).not.toContain('không tự điền');
      expect(h.$('benchmark-autofill-status').getAttribute('role')).toBe('status');
      h.page.dispose();
    }
  });

  it('fills in on a new computer what can be read, and goes to the first box that is still empty', async () => {
    const h = setup();
    h.$('benchmark-autofill').focus();
    await press(h);
    expect(boxes(h)).toEqual({
      cpu: '', gpu: 'Radeon RX 7700 XT', ram: '≥32 GB', os: 'Windows 11', driver: '', browser: 'Google Chrome 159', refresh: '60',
    });
    expect(kinds(h)).toEqual({
      cpu: 'missing', gpu: 'read', ram: 'read', os: 'read', driver: 'missing', browser: 'read', refresh: 'read',
    });
    expect(source(h, 'cpu').textContent).toContain('16 luồng');
    expect(source(h, 'ram').textContent).toContain('làm tròn');
    expect(source(h, 'os').textContent).toContain('bản dựng');
    expect(h.$('meta-cpu').getAttribute('aria-describedby')).toBe('meta-cpu-hint meta-cpu-source');
    expect(document.activeElement).toBe(h.$('meta-cpu'));
    expect(announced(h)).toBe('Đã điền 5 trên 7 ô. Còn trống: CPU thực tế, Phiên bản driver GPU.');
    expect(h.saved.size).toBe(0);
  });

  it('fills in all seven boxes with one press where a report was made before', async () => {
    const { h } = await laterVisit();
    h.$('benchmark-autofill').focus();
    await press(h);
    expect(boxes(h)).toEqual(EVERYTHING);
    expect(kinds(h)).toEqual({
      cpu: 'remembered', gpu: 'read', ram: 'remembered', os: 'remembered', driver: 'remembered', browser: 'read', refresh: 'read',
    });
    expect(source(h, 'driver').textContent).toContain('cập nhật driver');
    expect(announced(h)).toBe('Đã điền đủ 7 ô.');
    expect(document.activeElement).toBe(h.$('benchmark-autofill'));
  });

  it('updates a remembered detail that the browser can read and that has changed', async () => {
    const { h } = await laterVisit({
      readComputer: async () => ({
        details: { os: { text: 'Windows 11', said: 'Windows 20.0.0' }, browser: { text: 'Google Chrome 160', said: 'Google Chrome 160' } },
        threads: 16,
      }),
    });
    await press(h);
    expect(boxes(h)).toEqual({ ...EVERYTHING, os: 'Windows 11', browser: 'Google Chrome 160' });
  });

  it('never replaces what the person typed, not even while it is measuring', async () => {
    const { h } = await laterVisit();
    type(h, 'cpu', 'Core i5-13420H');
    let release!: () => void;
    h.computer.refreshGate = new Promise((resolve) => { release = resolve; });
    h.$('benchmark-autofill').focus();
    await press(h);
    h.$('meta-driver').focus();
    type(h, 'driver', '26.0');
    release();
    await h.flush();
    expect(boxes(h)).toEqual({ ...EVERYTHING, cpu: 'Core i5-13420H', driver: '26.0' });
    expect(kinds(h)).toMatchObject({ cpu: 'typed', driver: 'typed' });
    expect(document.activeElement).toBe(h.$('meta-driver'));
    // Added to what was filled in, it is typed too.
    type(h, 'gpu', 'Radeon RX 7700 XT 12 GB');
    await press(h);
    expect(boxes(h).gpu).toBe('Radeon RX 7700 XT 12 GB');
    // An emptied box is free again.
    type(h, 'cpu', '');
    expect(source(h, 'cpu').textContent).toBe('');
    await press(h);
    expect(boxes(h).cpu).toBe('Ryzen 7 7800X3D');
  });

  it('takes a faster screen as it is, and says that the report tells (#227)', async () => {
    const h = setup();
    h.computer.refreshHz = 144;
    await press(h);
    expect(boxes(h).refresh).toBe('144');
    expect(source(h, 'refresh').textContent).toBe('Vừa đo trên màn hình này. Báo cáo sẽ ghi rõ là trên 60 Hz.');
    expect(announced(h)).not.toContain('Hz');
    expect(h.$('meta-refresh-hint').textContent).toBe('Từ 60 trở lên');
  });

  it('fills in a slower refresh rate as it is, and says that 60 is needed', async () => {
    const h = setup();
    h.computer.refreshHz = 50;
    await press(h);
    expect(boxes(h).refresh).toBe('50');
    expect(source(h, 'refresh').textContent).toMatch(/50 Hz.*60 Hz/);
    expect(announced(h)).toMatch(/50 Hz.*60 Hz/);
    // Once the screen is set right, another press measures again.
    h.computer.refreshHz = 60;
    await press(h);
    expect(boxes(h).refresh).toBe('60');
    expect(source(h, 'refresh').textContent).toBe('Vừa đo trên màn hình này.');
  });

  it('leaves a hidden name empty, and a refresh rate that could not be measured', async () => {
    const h = setup();
    h.computer.reading = { details: { browser: { text: 'Brave 159', said: 'Brave 159' } }, threads: null };
    h.computer.refreshHz = null;
    await press(h);
    expect(boxes(h)).toEqual({ cpu: '', gpu: '', ram: '', os: '', driver: '', browser: 'Brave 159', refresh: '' });
    expect(source(h, 'cpu').textContent).not.toContain('luồng');
    expect(source(h, 'refresh').textContent).toContain('Không đo được');
  });

  it('draws nothing else while it measures, and takes one press at a time', async () => {
    const h = setup();
    h.fill();
    let release!: () => void;
    h.computer.refreshGate = new Promise((resolve) => { release = resolve; });
    const button = h.$<HTMLButtonElement>('benchmark-autofill');
    button.focus();
    await press(h);
    await press(h);
    expect(h.measureRefresh).toHaveBeenCalledTimes(1);
    expect(h.$<HTMLButtonElement>('benchmark-start').disabled).toBe(true);
    // Not `disabled`: that would lose the focus.
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.disabled).toBe(false);
    expect(announced(h)).toContain('Đang');
    release();
    await h.flush();
    expect(h.$<HTMLButtonElement>('benchmark-start').disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('false');
  });

  it('works in the settings, where boxes may stay empty and an empty one forgets nothing', async () => {
    const { h, saved } = await laterVisit({ embedded: true });
    type(h, 'cpu', 'Core i5-13420H');
    h.$('benchmark-start').click();
    await h.flush();
    expect(JSON.parse(saved.get('park-core.computer.v1')!).details)
      .toMatchObject({ cpu: { text: 'Core i5-13420H' }, driver: { text: '25.11.1' } });
  });

  it('writes nothing for boxes that are all empty', async () => {
    const h = setup({ embedded: true });
    h.$('benchmark-start').click();
    await h.flush();
    expect(h.saved.size).toBe(0);
  });

  it('still fills in and starts when the browser keeps nothing and says nothing', async () => {
    const refuse = (): never => { throw new Error('denied'); };
    const h = setup({ getStorage: refuse, readComputer: () => Promise.reject(new Error('denied')), measureRefresh: () => Promise.reject(new Error('denied')) });
    await press(h);
    expect(announced(h)).toContain('Đã điền 0 trên 7 ô.');
    h.fill();
    await h.begin();
    expect(h.createPreview).toHaveBeenCalledTimes(1);
  });

  it('does nothing more once the page is closed', async () => {
    const h = setup();
    let release!: () => void;
    h.computer.refreshGate = new Promise((resolve) => { release = resolve; });
    await press(h);
    h.page.dispose();
    release();
    await h.flush();
    expect(h.root.childElementCount).toBe(0);
  });
});

describe('the suite of cases', () => {
  it('runs the fixed cases in order with the fixed workload and exports a complete test-only report', async () => {
    const h = setup();
    h.fill();
    await h.begin();
    for (const [vehicle, camera, environment] of CASES) {
      const { prototype, preview } = h.live();
      expect(h.loads.at(-1)).toMatchObject({ environment, vehicle });
      expect(prototype).toMatchObject({
        environmentId: environment, vehicleId: vehicle, source: 'keyboard',
        settings: {
          version: 1, muted: true, driverFovDeg: 60, cameraMode: camera, overhead: true,
          trajectory: true, resolutionScale: 1, inputSource: 'keyboard',
        },
      });
      h.finishFrames();
      await h.flush();
      expect(preview.dispose).toHaveBeenCalledTimes(1);
    }
    expect(h.assetsMade).toHaveLength(COUNT);
    for (const asset of h.assetsMade) expect(asset.dispose).toHaveBeenCalledTimes(1);
    const report = h.report();
    expect(report).toMatchObject({
      schemaVersion: 5, workloadVersion: 7, buildRevision: 'abc123',
      timing: { warmupMs: 20, measurementMs: 50, testOnly: true },
      suite: { status: 'complete', completeCases: COUNT, requiredCases: COUNT, measuredVerdict: 'ineligible-test-only' },
      referenceEvidence: 'not-assessed',
      browser: { userAgent: 'TestAgent/1.0' },
      renderer: { available: true, vendor: 'Vendor', renderer: 'Renderer' },
      display: {
        devicePixelRatio: 1, viewport: { width: 2560, height: 1440 }, screen: { width: 2560, height: 1440 },
      },
      targets: { drawingBuffer: { width: 2560, height: 1440 } },
    });
    expect(report.workload.note).toContain('No case can be compared with a version before 7');
    expect(report.cases.map((c: any) => [c.vehicleId, c.cameraMode, c.environmentId]))
      .toEqual(CASES.map((c) => [...c]));
    expect(report.cases[4]).toMatchObject({
      id: 'car-park-sunset-light-rain', environmentId: 'carpark', timeOfDay: 'sunset', weather: 'light-rain',
      startAt: { x: 9.7, y: 5.6, z: 0, yawRad: Math.PI }, switches: ['toggle-headlights', 'toggle-wipers'],
    });
    expect(report.cases[5]).toMatchObject({
      id: 'one-way-night-storm', environmentId: 'roadside', timeOfDay: 'night', weather: 'storm',
      startAt: STREET_START,
      switches: ['toggle-headlights', 'toggle-wipers', 'toggle-hazard'],
    });
    const first = report.cases[0];
    expect(first).toMatchObject({
      status: 'complete', verdictEligible: false, verdict: null,
      drawingBuffer: { width: 2560, height: 1440 },
      metrics: { intervalCount: 5, p50Ms: 10, p95Ms: 10, maxMs: 10, totalLossS: 0 },
    });
    expect(first.samples.intervalMs).toEqual([10, 10, 10, 10, 10]);
    expect(first.samples.completedAtMs).toHaveLength(5);
    expect(h.$('benchmark-results').querySelectorAll('[data-case-id]')).toHaveLength(COUNT);
    expect(h.$<HTMLButtonElement>('benchmark-start').disabled).toBe(true);
    expect(h.$('benchmark-start').textContent).toBe('Đã hoàn tất 6 tình huống');
  });

  // The owner found the four basement cases too alike (#144).
  it('gives every map, time of day and weather its own case, and mixes the cars and views', () => {
    const each = (values: readonly string[]) => [...values].sort();
    expect(each(BENCHMARK_CASES.map((c) => c.environmentId))).toEqual(each(ENVIRONMENT_IDS));
    expect(each(BENCHMARK_CASES.map((c) => c.conditions.timeOfDay))).toEqual(each(TIMES_OF_DAY));
    expect(each(BENCHMARK_CASES.map((c) => c.conditions.weather))).toEqual(each(WEATHERS));
    expect(new Set(BENCHMARK_CASES.map((c) => `${c.vehicleId} ${c.cameraMode}`)).size).toBe(4);
    expect(new Set(BENCHMARK_CASES.map((c) => c.id)).size).toBe(BENCHMARK_CASES.length);
  });

  it('starts each case at its own place, in its own weather, with the switches a driver would use', async () => {
    const h = setup();
    h.fill();
    await h.runCases(COUNT);
    for (const [index, live] of h.lives.entries()) {
      const { conditions, startAt, switches, trafficAheadS } = BENCHMARK_CASES[index]!;
      expect(live.prototype).toMatchObject({
        conditions, startAt, trafficAheadS, startWet: true, startGear: 'R', settings: { overhead: true, reversingCamera: true, trajectory: true },
      });
      const wet = /rain|storm/.test(conditions.weather);
      expect(switches.includes('toggle-wipers')).toBe(wet);
      expect(vi.mocked(live.preview.enqueue).mock.calls.map(([action]) => action.type)).toEqual([...switches]);
    }
  });

  it('runs the last case on the one-way street in a storm at night, from one pose with fixed rain', async () => {
    const h = setup();
    h.fill();
    await h.runCases(COUNT - 1);
    expect(h.live().prototype).toMatchObject({
      environmentId: 'roadside', conditions: { timeOfDay: 'night', weather: 'storm' }, startAt: STREET_START,
      worldElements: { cars: true, pedestrians: true, obstacles: true },
    });
    // The switches go to a running preview, which is what applies them.
    const { preview } = h.live();
    expect(vi.mocked(preview.enqueue).mock.calls.map(([action]) => action.type))
      .toEqual(['toggle-headlights', 'toggle-wipers', 'toggle-hazard']);
    expect(vi.mocked(preview.resume).mock.invocationCallOrder[0]!)
      .toBeLessThan(vi.mocked(preview.enqueue).mock.invocationCallOrder[0]!);
    // Both car models drive the street, as in the app, whichever one the learner has.
    expect(h.loads.at(-1)!.npcModels).toContain('cuv');
    const firstNumbers = () => Array.from({ length: 3 }, h.live().prototype.random as () => number);
    const first = firstNumbers();
    expect(new Set(first).size).toBe(3);
    expect(first.every((value) => value >= 0 && value < 1)).toBe(true);

    // A retry starts the same rain again.
    window.dispatchEvent(new Event('resize'));
    await h.begin();
    expect(firstNumbers()).toEqual(first);
  });

  it('names the place of each case in the results', async () => {
    const h = setup();
    h.fill();
    await h.runCases(COUNT);
    const items = [...h.$('benchmark-results').querySelectorAll('[data-case-id]')].map((item) => item.textContent);
    expect(items[0]).toContain('Sedan · góc nhìn người lái · Hầm gửi xe B1, giữa trưa, trời quang: hoàn tất');
    expect(items[4]).toContain('CUV · góc nhìn người lái · Bãi đỗ xe nhiều tầng, hoàng hôn, mưa nhỏ: hoàn tất');
    expect(items[5]).toContain('Sedan · camera bám xe · Đường 1 chiều, ban đêm, giông bão: hoàn tất');
  });

  it('does not ask for any test in Firefox, which is not supported', () => {
    for (const embedded of [false, true]) {
      const h = setup({ embedded });
      expect(h.root.textContent).toContain('6 tình huống cố định, mỗi bản đồ một tình huống');
      expect(h.root.textContent).not.toMatch(/Firefox|[45] tình huống/);
      h.page.dispose();
    }
    expect(REFERENCE_MACHINE.browsers).not.toMatch(/Firefox/);
  });

  it("names the owner's computer as the reference", () => {
    expect(REFERENCE_MACHINE).toMatchObject({
      cpu: expect.stringContaining('AMD Ryzen 7 7800X3D'), gpu: expect.stringContaining('AMD Radeon RX 7700 XT'),
    });
  });

  it('exports a partial suite as incomplete and labels user-entered reference metadata as unvalidated', async () => {
    const h = setup();
    h.fill({
      'meta-cpu': 'AMD Ryzen 7 7800X3D', 'meta-gpu': 'AMD Radeon RX 7700 XT', 'meta-ram': '32 GB DDR5',
    });
    await h.runCases(1);
    h.$('benchmark-cancel').click();
    const report = h.report();
    expect(report.suite).toMatchObject({ status: 'incomplete', completeCases: 1 });
    expect(report.cases.map((c: any) => c.status)).toEqual(['complete', 'invalid']);
    expect(report.actualMachine).toMatchObject({ cpu: 'AMD Ryzen 7 7800X3D', refreshHz: 60 });
    expect(report.referenceEvidence).toBe('not-assessed');
    expect(JSON.stringify(report)).not.toMatch(/validated"?:\s*true|reference[- ]hardware validated/i);
  });

  it('reports unavailable renderer metadata explicitly', async () => {
    const h = setup();
    h.environment.renderer = null;
    h.fill();
    await h.runCases(1);
    h.press('Escape');
    expect(h.report().renderer).toEqual({ available: false, vendor: null, renderer: null });
  });

  it('records a wrong drawing buffer as invalid, never as a pass', async () => {
    const h = setup();
    h.fill();
    await h.begin();
    h.frame(10, { drawingWidthPx: 1920, drawingHeightPx: 1080 });
    const report = h.report();
    expect(report.cases[0]).toMatchObject({ status: 'invalid', verdict: null, metrics: null, samples: null });
    expect(report.cases[0].invalidReason).toMatch(/2560/);
    expect(report.suite.status).toBe('incomplete');
    expect(h.live().preview.dispose).toHaveBeenCalledTimes(1);
  });

  describe('on a screen that is not 2560x1440', () => {
    // A 1920x1200 laptop as Windows ships it, at 150%.
    function laptop() {
      const h = setup();
      h.environment.screen = { width: 1280, height: 800 };
      h.environment.window = { width: 1280, height: 800 };
      h.environment.viewport = { width: 1280, height: 800 };
      h.environment.devicePixelRatio = 1.5;
      h.fill();
      return h;
    }

    it('measures the whole screen and reports the size it drew', async () => {
      const h = laptop();
      await h.runCases(COUNT, { drawingWidthPx: 1920, drawingHeightPx: 1200 });
      const report = h.report();
      expect(report.suite).toMatchObject({ status: 'complete', completeCases: COUNT });
      for (const one of report.cases) expect(one.drawingBuffer).toEqual({ width: 1920, height: 1200 });
      expect(report.display).toMatchObject({ screen: { width: 1280, height: 800 }, devicePixelRatio: 1.5 });
      expect(report.invalidAttempts).toEqual([]);
    });

    it('says the result is no verdict on the 2560x1440 target', async () => {
      const h = laptop();
      await h.runCases(1, { drawingWidthPx: 1920, drawingHeightPx: 1200 });
      expect(h.$('benchmark-results').textContent)
        .toContain('vẽ 1920×1200, không kết luận cho mục tiêu 2560×1440');
    });

    // The owner's laptop (#144): the screen's size times the pixel ratio came to 2100x1313.
    it('believes a browser that says it is full screen, whatever size it gives the screen', async () => {
      const h = laptop();
      h.environment.fullScreen = true;
      h.environment.screen = { width: 1400, height: 875 };
      await h.runCases(1, { drawingWidthPx: 1920, drawingHeightPx: 1200 });
      h.press('Escape');
      const report = h.report();
      expect(report.cases[0]).toMatchObject({ status: 'complete', drawingBuffer: { width: 1920, height: 1200 } });
      expect(report.display).toMatchObject({ fullScreen: true, screen: { width: 1400, height: 875 } });
    });

    it('sees by its shape that the page fills the screen, in whatever units the screen is given', async () => {
      const h = laptop();
      h.environment.screen = { width: 1200, height: 750 };
      h.environment.window = { width: 1200, height: 750 };
      h.environment.viewport = { width: 1097, height: 686 };
      h.environment.devicePixelRatio = 1.75;
      await h.runCases(1, { drawingWidthPx: 1920, drawingHeightPx: 1200 });
      h.press('Escape');
      const report = h.report();
      expect(report.cases[0]).toMatchObject({ status: 'complete', drawingBuffer: { width: 1920, height: 1200 } });
      expect(report.display).toMatchObject({ fullScreen: false, window: { width: 1200, height: 750 } });
    });

    it.each([
      ['under the tabs and the address bar', { width: 1280, height: 800 }, { width: 1280, height: 680 }],
      ['in a small window shaped like the screen', { width: 660, height: 500 }, { width: 640, height: 400 }],
    ])('still refuses a page %s, and says how to go full screen', async (_where, win, viewport) => {
      const h = laptop();
      h.environment.window = win;
      h.environment.viewport = viewport;
      const drawn = { drawingWidthPx: viewport.width * 1.5, drawingHeightPx: viewport.height * 1.5 };
      await h.begin();
      h.frame(10, drawn);
      const report = h.report();
      expect(report.cases[0].status).toBe('invalid');
      expect(report.cases[0].invalidReason)
        .toContain(`Vùng vẽ ${drawn.drawingWidthPx}×${drawn.drawingHeightPx}, trang chưa phủ kín màn hình.`);
      expect(report.cases[0].invalidReason).toContain('F11');
    });
  });

  it('reads from the browser whether the page is full screen', () => {
    const asked: string[] = [];
    vi.stubGlobal('matchMedia', (query: string) => { asked.push(query); return { matches: true }; });
    try {
      expect(createEnvironmentReader()()).toMatchObject({
        fullScreen: true, window: { width: window.outerWidth, height: window.outerHeight },
      });
      expect(asked).toEqual(['(display-mode: fullscreen)']);
    } finally { vi.unstubAllGlobals(); }
    expect(createEnvironmentReader()().fullScreen).toBe(false);
  });

  it('ends the case immediately on a repeated frame timestamp and reports both times', async () => {
    const h = setup();
    h.fill();
    await h.begin();
    h.frame(20);
    h.frame(20);
    const report = h.report();
    expect(report.cases[0]).toMatchObject({ status: 'invalid', verdict: null });
    expect(report.cases[0].invalidReason).toMatch(/20.*20/);
    expect(h.live().preview.dispose).toHaveBeenCalledTimes(1);
  });

  it('ignores query parameters and keeps the fixed shipping timing', async () => {
    history.replaceState(null, '', '/benchmark.html?warmupMs=1&measurementMs=1&testOnly=1');
    const h = setup({ timing: undefined });
    h.fill();
    await h.begin();
    for (let t = 100; t <= 14000; t += 100) h.frame(t);
    h.$('benchmark-cancel').click();
    const report = h.report();
    expect(report.timing).toEqual({ warmupMs: 5000, measurementMs: 10000, testOnly: false });
    expect(report.cases[0].status).toBe('invalid');
  });
});

describe('one click for the whole run (#227)', () => {
  const status = (h: Harness) => h.$('benchmark-status').textContent!;
  const alertText = (h: Harness) => h.root.querySelector<HTMLElement>('.bm-alert[role="alert"]')!.textContent;
  const panel = (h: Harness) => h.root.querySelector<HTMLElement>('.bm-panel')!;
  const moveMouse = () => {
    const event = new MouseEvent('mousemove');
    Object.defineProperty(event, 'movementX', { value: 3 });
    document.dispatchEvent(event);
  };

  it('needs no other click: the lock goes from case to case and is let go at the end', async () => {
    const h = setup();
    h.fill();
    await h.runCases(COUNT);
    expect(h.createPreview).toHaveBeenCalledTimes(COUNT);
    expect(h.report().suite.status).toBe('complete');
    expect(h.rules.requests.filter(({ from }) => from !== 'move')).toEqual([{ target: 'benchmark-stage', from: 'click' }]);
    expect(h.rules.requests.map(({ target }) => target)).toEqual(
      ENVIRONMENTS.flatMap(() => ['benchmark-stage', 'benchmark-canvas']));
    expect(document.pointerLockElement).toBeNull();
    expect(panel(h).hidden).toBe(false);
  });

  it('clears one case away before it loads the next, and draws nothing before that is loaded', async () => {
    const h = setup();
    h.fill();
    await h.runCases(COUNT);
    expect(h.order).toEqual(ENVIRONMENTS.flatMap((name) => [`load ${name}`, `draw ${name}`, `clear ${name}`]));
  });

  it('rests between two cases, and stops there when asked', async () => {
    vi.useFakeTimers();
    try {
      const h = setup({ restMs: undefined });
      h.fill();
      h.$('benchmark-start').click();
      await vi.advanceTimersByTimeAsync(0);
      h.finishFrames();
      await vi.advanceTimersByTimeAsync(900);
      expect(h.order).toEqual(['load garage', 'draw garage', 'clear garage']);
      await vi.advanceTimersByTimeAsync(200);
      expect(h.loads).toHaveLength(2);
      h.finishFrames();
      await vi.advanceTimersByTimeAsync(500);
      h.press('Escape');
      await vi.advanceTimersByTimeAsync(5000);
      expect(h.loads).toHaveLength(2);
      expect(document.pointerLockElement).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('says which case it is and about how long is left, and does not change that while it measures', async () => {
    const h = setup({ timing: { warmupMs: 5000, measurementMs: 10000 } });
    h.fill();
    let release!: () => void;
    h.state.loadGate = new Promise<void>((resolve) => { release = resolve; });
    expect(h.$('benchmark-start').textContent).toBe('Đo cả 6 tình huống');
    await h.begin();
    // Six times 5 s and 10 s, and a guess of 4 s to prepare each.
    expect(status(h)).toBe('Tình huống 1/6 · Đang tải Hầm gửi xe B1, giữa trưa, trời quang · Còn khoảng 1 phút 55 giây');
    h.setNow(7000);
    release();
    await h.flush();
    // It took 6 s, so the others may as well.
    expect(status(h)).toBe('Tình huống 1/6 · Đang khởi động, giữ yên chuột và phím · Còn khoảng 2 phút');
    h.frame(11001);
    const measuring = 'Tình huống 1/6 · Đang đo, giữ yên chuột và phím · Còn khoảng 1 phút 55 giây';
    expect(status(h)).toBe(measuring);
    h.frame(16000);
    expect(status(h)).toBe(measuring);
    h.frame(21002);
    expect(status(h)).toContain('Tình huống 2/6 · Đang tải Đường hai chiều');
  });

  it('shows the report button when all is done, and nothing is saved by itself', async () => {
    const h = setup();
    h.fill();
    await h.runCases(COUNT);
    expect(h.downloads).toEqual([]);
    expect(h.$<HTMLButtonElement>('benchmark-export')).toMatchObject({ hidden: false, disabled: false });
    expect(document.activeElement).toBe(h.$('benchmark-export'));
    expect(status(h)).toBe('Đã đo xong cả 6 tình huống.');
    expect(h.$('benchmark-start').textContent).toBe('Đã hoàn tất 6 tình huống');
  });

  it('repeats a stopped case and goes on with the rest, and the finished ones stay', async () => {
    const h = setup();
    h.fill();
    await h.runCases(2);
    h.frame(10);
    moveMouse();
    await h.flush();
    expect(document.pointerLockElement).toBeNull();
    expect(panel(h).hidden).toBe(false);
    expect(alertText(h)).toBe('Tình huống 3/6 bị dừng: Phát hiện chuyển động chuột. ' +
      'Kết quả đã đo vẫn được giữ. Nhấn nút bên dưới để đo lại tình huống này.');
    const start = h.$<HTMLButtonElement>('benchmark-start');
    expect(start.textContent).toBe('Đo lại tình huống 3/6 và đo tiếp');
    expect(document.activeElement).toBe(start);

    await h.runCases(COUNT - 2);
    expect(h.loads.map(({ environment }) => environment))
      .toEqual([...ENVIRONMENTS.slice(0, 3), ...ENVIRONMENTS.slice(2)]);
    const report = h.report();
    expect(report.suite).toMatchObject({ status: 'complete', completeCases: COUNT });
    expect(report.invalidAttempts).toEqual([{ caseId: BENCHMARK_CASES[2]!.id, reason: 'Phát hiện chuyển động chuột.' }]);
  });

  it('says why it stopped right above the button that goes on', () => {
    const h = setup();
    const actions = h.$('benchmark-start').parentElement!;
    expect(actions.previousElementSibling).toBe(h.root.querySelector('.bm-alert[role="alert"]'));
  });

  it('does not press the button for a key that was meant for nothing', async () => {
    const h = setup();
    h.fill();
    await h.begin();
    // The button has the focus next: a browser would press it with the same key.
    expect(h.press('Enter').defaultPrevented).toBe(true);
    await h.begin();
    expect(h.press('Space').defaultPrevented).toBe(true);
    await h.begin();
    expect(h.press('F11').defaultPrevented).toBe(false);
  });

  it('is not disturbed by a touch between two cases', async () => {
    const h = setup();
    h.fill();
    await h.begin();
    let release!: () => void;
    h.state.loadGate = new Promise<void>((resolve) => { release = resolve; });
    h.finishFrames();
    await h.flush();
    moveMouse();
    h.press('KeyA');
    window.dispatchEvent(new Event('resize'));
    release();
    await h.flush();
    h.finishFrames();
    await h.flush();
    h.press('Escape');
    expect(h.report().cases.map((c: any) => c.status)).toEqual(['complete', 'complete', 'invalid']);
  });

  it.each([
    ['Escape', (h: Harness) => { h.press('Escape'); }],
    // What Chrome and Edge do with Escape: the page sees no key, only that the lock is gone.
    ['the lock being lost', (h: Harness) => h.rules.takeAway()],
    ['the stop button', (h: Harness) => h.$('benchmark-cancel').click()],
  ])('stops while it loads the next case on %s, and goes on from there', async (_what, stop) => {
    const h = setup();
    h.fill();
    await h.begin();
    let release!: () => void;
    h.state.loadGate = new Promise<void>((resolve) => { release = resolve; });
    h.finishFrames();
    await h.flush();
    stop(h);
    expect(h.loads[1]!.signal.aborted).toBe(true);
    release();
    await h.flush();
    expect(h.assetsMade[1]!.dispose).toHaveBeenCalledTimes(1);
    expect(h.createPreview).toHaveBeenCalledTimes(1);
    expect(document.pointerLockElement).toBeNull();
    expect(h.$('benchmark-start').textContent).toBe('Đo tiếp từ tình huống 2/6');
    // Nothing was measured, so nothing is invalid.
    expect(h.report()).toMatchObject({ suite: { completeCases: 1 }, invalidAttempts: [] });

    await h.runCases(COUNT - 1);
    expect(h.report().suite.status).toBe('complete');
  });

  it('does not keep the pointer when it was stopped before the browser gave it', async () => {
    const h = setup();
    h.fill();
    h.$('benchmark-start').click();
    h.$('benchmark-cancel').click();
    await h.flush();
    expect(h.rules.requests).toHaveLength(1);
    expect(document.pointerLockElement).toBeNull();
    expect(h.createPreview).not.toHaveBeenCalled();
    expect(h.assetsMade[0]!.dispose).toHaveBeenCalledTimes(1);
  });

  it('keeps Escape from the settings around it, as long as it runs', async () => {
    const h = setup({ embedded: true });
    const outside = vi.fn();
    document.body.addEventListener('keydown', outside);
    try {
      await h.begin();
      h.press('Escape');
      expect(outside).not.toHaveBeenCalled();
      expect(panel(h).hidden).toBe(false);
      h.press('Escape');
      expect(outside).toHaveBeenCalledTimes(1);
    } finally { document.body.removeEventListener('keydown', outside); }
  });

  describe('when the browser refuses the lock', () => {
    it('waits before the first case with one button, and has it loaded already', async () => {
      const h = setup();
      h.rules.allowed = false;
      h.fill();
      await h.begin();
      const lock = h.$<HTMLButtonElement>('benchmark-lock');
      expect(lock.hidden).toBe(false);
      expect(h.$('benchmark-start').hidden).toBe(true);
      expect(document.activeElement).toBe(lock);
      expect(lock.textContent).toBe('Khóa con trỏ và đo tiếp');
      expect(alertText(h)).toContain('chưa cho khóa con trỏ');
      expect(h.createPreview).not.toHaveBeenCalled();

      // Refused again, as Chrome does for a second after Escape.
      lock.click();
      await h.flush();
      expect(lock.hidden).toBe(false);
      expect(h.assetsMade[0]!.dispose).not.toHaveBeenCalled();

      h.rules.allowed = true;
      lock.click();
      await h.flush();
      expect(h.loads).toHaveLength(1);
      expect(alertText(h)).toBe('');
      for (let index = 0; index < COUNT; index++) { h.finishFrames(); await h.flush(); }
      expect(h.report()).toMatchObject({ suite: { status: 'complete' }, invalidAttempts: [] });
      expect(h.rules.requests.filter(({ from }) => from === 'click')).toHaveLength(3);
    });

    it('waits before each case where the lock cannot be moved, and loses nothing', async () => {
      const h = setup();
      h.rules.movable = false;
      h.fill();
      await h.begin();
      for (let index = 0; index < COUNT; index++) {
        // The pointer is free, or nobody could press the button.
        expect(document.pointerLockElement).toBeNull();
        expect(h.root.querySelector('#benchmark-canvas')).toBeNull();
        h.$('benchmark-lock').click();
        await h.flush();
        h.finishFrames();
        await h.flush();
      }
      expect(h.loads.map(({ environment }) => environment)).toEqual(ENVIRONMENTS);
      expect(h.report()).toMatchObject({ suite: { status: 'complete' }, invalidAttempts: [] });
    });
  });

  it('says in the results how many frames came in time for a screen above 60 Hz', async () => {
    for (const embedded of [false, true]) {
      const h = setup({ embedded, ...(embedded ? { getSettings: () => workloadSettings('driver') } : {}) });
      h.fill({ 'meta-refresh': '120' });
      await h.begin();
      for (const t of [20, 28, 36, 53, 61, 70]) h.frame(t);
      await h.flush();
      const text = h.$('benchmark-results').textContent!;
      expect(text).toContain('80.0% khung hình kịp màn hình 120 Hz');
      if (!embedded) {
        h.press('Escape');
        expect(h.report()).toMatchObject({
          refresh: { hz: 120, kind: 'above-60-hz' }, cases: [{ screenFrames: { refreshHz: 120, inTime: 4, frames: 5 } }, {}],
        });
        expect(h.downloads[0]!.name).toMatch(/^park-core-benchmark-v7-120hz-2.*\.json$/);
      }
      h.page.dispose();
      h.rules.uninstall();
    }
  });

  it('gives a verdict in the settings above 60 Hz too, and leaves out the screen where frames are capped', async () => {
    const h = setup({ embedded: true, getSettings: () => ({ ...workloadSettings('driver'), frameRateCap: 60 }) });
    h.fill({ 'meta-refresh': '144' });
    await h.runCases(1);
    const item = h.$('benchmark-results').querySelector<HTMLElement>('[data-case-id]')!;
    expect(item.dataset.comparable).toBe('true');
    expect(item.textContent).not.toContain('kịp màn hình');
  });
});

describe('settings benchmark panel', () => {
  it('uses one graphics-settings snapshot for every case in a suite', async () => {
    const selectedSettings = {
      ...workloadSettings('driver'),
      preset: 'custom',
      resolutionScale: 0.75,
    } as const;
    let currentSettings: SettingsSaveV1 = selectedSettings;
    const getSettings = vi.fn(() => currentSettings);
    const h = setup({ embedded: true, getSettings });
    h.fill({ 'meta-refresh': '144' });
    h.$<HTMLInputElement>('meta-confirm-zoom').checked = false;

    await h.begin();
    expect(h.live().prototype.settings).toMatchObject({ resolutionScale: 0.75 });
    h.finishFrames({ drawingWidthPx: 1920, drawingHeightPx: 1080 });
    expect(h.$('benchmark-results').textContent).toContain('Cấu hình được đo: 75%');

    currentSettings = { ...selectedSettings, resolutionScale: 0.5 };
    await h.flush();
    expect(h.lives).toHaveLength(2);
    expect(h.live().prototype.settings).toMatchObject({ resolutionScale: 0.75 });
    expect(getSettings).toHaveBeenCalledOnce();
  });

  it('locks graphics settings until suite results are explicitly cleared', async () => {
    const locks: boolean[] = [];
    const h = setup({
      embedded: true,
      getSettings: () => workloadSettings('driver'),
      onSettingsLockChange: (locked: boolean) => locks.push(locked),
    });
    h.fill({ 'meta-refresh': '144' });
    h.$<HTMLInputElement>('meta-confirm-zoom').checked = false;

    await h.runCases(COUNT, { drawingWidthPx: 1920, drawingHeightPx: 1080 });

    expect(locks).toEqual([true]);
    expect(document.activeElement).toBe(h.$('benchmark-edit-settings'));
    h.$('benchmark-edit-settings').click();
    expect(locks).toEqual([true, false]);
    expect(h.$('benchmark-results').textContent).not.toContain('Sedan');
  });

  it('measures non-reference setups with selected graphics settings and no target verdict', async () => {
    let selectedSettings: SettingsSaveV1 = workloadSettings('driver');
    const getSettings = vi.fn(() => selectedSettings);
    const h = setup({ embedded: true, getSettings });
    selectedSettings = {
      ...selectedSettings,
      preset: 'custom',
      resolutionScale: 0.75,
      frameRateCap: 30,
      antialias: false,
      mirrorQuality: 'low',
      overheadQuality: 'low',
    };
    h.fill({ 'meta-refresh': '144' });
    h.$<HTMLInputElement>('meta-confirm-zoom').checked = false;
    await h.begin();

    expect(getSettings).toHaveBeenCalled();
    expect(h.live().prototype.settings).toMatchObject({
      resolutionScale: 0.75,
      frameRateCap: 30,
      antialias: false,
      mirrorQuality: 'low',
      overheadQuality: 'low',
    });
    for (const offset of [10, 20, 30, 40, 50, 60, 70]) {
      h.frame(offset, { drawingWidthPx: 1920, drawingHeightPx: 1080 });
    }

    const text = h.$('benchmark-results').textContent ?? '';
    expect(text).toContain('không so sánh');
    expect(text).toContain('p95 10.00 ms');
    expect(text).not.toMatch(/đạt mục tiêu|không đạt mục tiêu/);
    await h.flush();
    expect(h.lives[0]!.preview.dispose).toHaveBeenCalledOnce();
    expect(selectedSettings).toMatchObject({
      resolutionScale: 0.75, frameRateCap: 30, antialias: false,
      mirrorQuality: 'low', overheadQuality: 'low',
    });
  });

  it('shows manual suggestions for poor measurements without changing settings', async () => {
    const selectedSettings = workloadSettings('driver');
    const h = setup({ embedded: true, getSettings: () => selectedSettings });
    h.fill();
    await h.begin();
    for (const offset of [10, 20, 40, 60, 80]) h.frame(offset);

    const text = h.$('benchmark-results').textContent ?? '';
    expect(text).toContain('Gợi ý thủ công');
    expect(text).toContain('giảm tỷ lệ kết xuất');
    expect(text).not.toMatch(/đạt mục tiêu|không đạt mục tiêu/);
    expect(selectedSettings).toEqual(workloadSettings('driver'));
  });

  it('explains that a 30 FPS cap prevents reaching the reference target', async () => {
    const h = setup({
      embedded: true,
      getSettings: () => ({ ...workloadSettings('driver'), frameRateCap: 30 }),
    });
    h.fill({ 'meta-refresh': '144' });
    h.$<HTMLInputElement>('meta-confirm-zoom').checked = false;
    await h.begin();
    for (const offset of [10, 20, 40, 60, 80]) h.frame(offset);

    const text = h.$('benchmark-results').textContent ?? '';
    expect(text).toContain('ít nhất 60 FPS');
    expect(text).not.toContain('giảm tỷ lệ kết xuất');
  });

  it('still measures when reference machine and display details are unavailable', async () => {
    const h = setup({ embedded: true });
    h.fill({
      'meta-cpu': '', 'meta-gpu': '', 'meta-ram': '', 'meta-os': '',
      'meta-driver': '', 'meta-browser': '', 'meta-refresh': '',
    });
    h.$<HTMLInputElement>('meta-confirm-zoom').checked = false;
    await h.begin();
    h.finishFrames({ drawingWidthPx: 1920, drawingHeightPx: 1080 });

    expect(h.$('benchmark-results').textContent).toContain('p95 10.00 ms');
    expect(h.$('benchmark-results').textContent).toContain('không so sánh');
    expect(h.$<HTMLElement>('benchmark-results').querySelector('[data-comparable="false"]'))
      .not.toBeNull();
  });
});

describe('invalidation', () => {
  const mouse = () => {
    const event = new MouseEvent('mousemove');
    Object.defineProperty(event, 'movementX', { value: 4 });
    document.dispatchEvent(event);
  };
  const hidden = () => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'hidden');
  };
  const triggers: [string, (h: Harness) => void][] = [
    ['resize', () => window.dispatchEvent(new Event('resize'))],
    ['device pixel ratio change', (h) => { h.environment.devicePixelRatio = 2; h.frame(15); }],
    ['viewport change', (h) => { h.environment.viewport = { width: 1280, height: 720 }; h.frame(15); }],
    ['window blur', () => window.dispatchEvent(new Event('blur'))],
    ['visibility hidden', hidden],
    ['pointer lock loss', (h) => h.rules.takeAway()],
    ['mouse look', mouse],
    ['steering key', () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }))],
    ['shift key', () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }))],
    ['preview pause', (h) => h.live().events.onPaused('contact')],
    ['preview fault', (h) => h.live().events.onFault('context-lost')],
    ['preview notice', (h) => h.live().events.onNotice('contactStop')],
    ['escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }))],
    ['cancel button', (h) => h.$('benchmark-cancel').click()],
  ];
  it.each(triggers)('invalidates the running case on %s and stays invalid', async (_name, trigger) => {
    const h = setup();
    h.fill();
    await h.begin();
    h.frame(10);
    trigger(h);
    h.finishFrames();
    const report = h.report();
    expect(report.cases).toHaveLength(1);
    expect(report.cases[0]).toMatchObject({ status: 'invalid', verdict: null, metrics: null });
    expect(report.cases[0].invalidReason).toBeTruthy();
    expect(report.suite.status).toBe('incomplete');
    expect(h.live().preview.dispose).toHaveBeenCalledTimes(1);
  });

  it('allows retrying the invalid case and replaces it with a valid result', async () => {
    const h = setup();
    h.fill();
    await h.begin();
    window.dispatchEvent(new Event('resize'));
    await h.runCases(COUNT);
    const report = h.report();
    expect(h.loads.map((l) => l.environment)).toEqual(['garage', ...ENVIRONMENTS]);
    expect(report.suite.status).toBe('complete');
    expect(report.invalidAttempts).toEqual([
      expect.objectContaining({ caseId: 'basement-noon-clear', reason: expect.any(String) }),
    ]);
  });

  it('ignores pointer-lock acquisition movement during the settle delay, before the case starts', async () => {
    const h = setup({ lockSettleMs: 20 });
    h.fill();
    await h.begin();
    const event = new MouseEvent('mousemove');
    Object.defineProperty(event, 'movementX', { value: 9 });
    document.dispatchEvent(event);
    expect(h.live().preview.resume).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(h.live().preview.resume).toHaveBeenCalledTimes(1);
    h.finishFrames();
    h.press('Escape');
    expect(h.report().cases[0].status).toBe('complete');
  });

  it('cancels the settle delay without starting the simulation', async () => {
    const h = setup({ lockSettleMs: 20 });
    h.fill();
    await h.begin();
    h.$('benchmark-cancel').click();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(h.live().preview.resume).not.toHaveBeenCalled();
    expect(h.live().preview.dispose).toHaveBeenCalledTimes(1);
  });

  it('ignores input events before the measured run starts', async () => {
    const h = setup();
    h.fill();
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    window.dispatchEvent(new Event('resize'));
    await h.runCases(1);
    h.press('Escape');
    expect(h.report().cases[0].status).toBe('complete');
  });
});

describe('loading and ownership', () => {
  it('cancels a stale load and disposes its assets once without creating a preview', async () => {
    let release!: () => void;
    const h = setup();
    h.state.loadGate = new Promise<void>((resolve) => { release = resolve; });
    h.fill();
    h.$('benchmark-start').click();
    await h.flush();
    h.$('benchmark-cancel').click();
    expect(h.loads[0]!.signal.aborted).toBe(true);
    release();
    await h.flush();
    expect(h.createPreview).not.toHaveBeenCalled();
    expect(h.assetsMade).toHaveLength(1);
    expect(h.assetsMade[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(h.$<HTMLButtonElement>('benchmark-start').disabled).toBe(false);
  });

  it('disposes loaded but unused assets when cancelled before the lock click', async () => {
    const h = setup();
    h.rules.allowed = false;
    h.fill();
    await h.begin();
    expect(h.$('benchmark-lock').hidden).toBe(false);
    h.$('benchmark-cancel').click();
    expect(h.assetsMade[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(h.createPreview).not.toHaveBeenCalled();
  });

  it('shows an actionable error on load failure and allows retry', async () => {
    const h = setup();
    h.fill();
    h.state.loadError = new Error('network');
    h.$('benchmark-start').click();
    await h.flush();
    expect(h.$('benchmark-status').textContent).toMatch(/\S/);
    expect(h.$('benchmark-status').getAttribute('role')).toBe('status');
    expect(h.root.querySelector('[role="alert"]')).not.toBeNull();
    expect(document.pointerLockElement).toBeNull();
    h.state.loadError = null;
    await h.runCases(1);
    h.press('Escape');
    expect(h.report().cases[0].status).toBe('complete');
  });

  it('disposes assets once when preview creation fails', async () => {
    const h = setup();
    h.fill();
    h.state.createError = new Error('webgl');
    await h.begin();
    expect(h.assetsMade[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(h.root.querySelector('[role="alert"]')).not.toBeNull();
    expect(h.$<HTMLButtonElement>('benchmark-start').disabled).toBe(false);
    expect(document.pointerLockElement).toBeNull();
  });

  it('disposes the owned preview once and removes every listener on dispose', async () => {
    const win = vi.spyOn(window, 'addEventListener');
    const winOff = vi.spyOn(window, 'removeEventListener');
    const doc = vi.spyOn(document, 'addEventListener');
    const docOff = vi.spyOn(document, 'removeEventListener');
    const h = setup();
    h.fill();
    await h.begin();
    h.frame(10);
    const { preview } = h.live();
    h.page.dispose();
    h.page.dispose();
    h.rules.uninstall();
    expect(preview.dispose).toHaveBeenCalledTimes(1);
    expect(h.assetsMade[0]!.dispose).toHaveBeenCalledTimes(1);
    const unmatched = (on: typeof win, off: typeof win) => on.mock.calls.filter(([type, fn]) =>
      !off.mock.calls.some(([t, f]) => t === type && f === fn));
    expect(unmatched(win, winOff)).toEqual([]);
    expect(unmatched(doc, docOff)).toEqual([]);
    h.frame(20);
    expect(h.root.innerHTML).toBe('');
  });

  it('disposes during loading without creating a preview', async () => {
    let release!: () => void;
    const h = setup();
    h.state.loadGate = new Promise<void>((resolve) => { release = resolve; });
    h.fill();
    h.$('benchmark-start').click();
    await h.flush();
    h.page.dispose();
    release();
    await h.flush();
    expect(h.createPreview).not.toHaveBeenCalled();
    expect(h.assetsMade[0]!.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('report building and export', () => {
  function productionOutcome(intervalMs: number): CaseOutcome {
    const measurement = createMeasurement(0);
    for (let t = intervalMs; t <= 16000; t += intervalMs) {
      measurement.observe({
        completedAtMs: t, elapsedS: intervalMs / 1000, droppedTimeS: 0, clampedTimeS: 0,
        drawingWidthPx: 2560, drawingHeightPx: 1440,
      });
    }
    return {
      caseId: BENCHMARK_CASES[0]!.id, result: measurement.snapshot(),
      drawingBuffer: { width: 2560, height: 1440 },
    };
  }
  const base = {
    machine: {
      cpu: 'AMD Ryzen 7 7800X3D', gpu: 'AMD Radeon RX 7700 XT', ram: '32 GB', os: 'Windows 11',
      driver: '1', browser: 'Chrome', refreshHz: 60, zoom100Confirmed: true,
    },
    environment: {
      userAgent: 'UA', viewport: { width: 2560, height: 1440 }, screen: { width: 2560, height: 1440 },
      window: { width: 2560, height: 1440 }, fullScreen: true, devicePixelRatio: 1, renderer: null,
    },
    buildRevision: 'unavailable',
    timing: { warmupMs: 5000, measurementMs: 10000, testOnly: false },
    generatedAt: '2026-01-01T00:00:00.000Z',
  };

  it('says how long each case warmed up and was measured, and how far its traffic had come', () => {
    const report = buildReport({ ...base, outcomes: [productionOutcome(16)], invalidAttempts: [] });
    expect(report.timing).toEqual({ warmupMs: 5000, measurementMs: 10000, testOnly: false });
    expect(report.cases[0]).toMatchObject({ trafficAheadS: BENCHMARK_CASES[0]!.trafficAheadS });
    expect(report.cases[0]!.metrics!.elapsedMs).toBeGreaterThanOrEqual(10000);
    expect(report.cases[0]!.metrics!.elapsedMs).toBeLessThan(10100);
  });

  it('gives a measured pass only when every case passes and never a reference-validated label', () => {
    const passing = BENCHMARK_CASES.map(({ id }) => ({ ...productionOutcome(16), caseId: id }));
    const pass = buildReport({ ...base, outcomes: passing, invalidAttempts: [] });
    expect(pass.suite).toMatchObject({ status: 'complete', measuredVerdict: 'pass' });
    expect(pass.referenceEvidence).toBe('not-assessed');
    expect(pass.cases[0]!.criteria).toMatchObject({
      p95Ms: { limit: 18, pass: true }, meanFps: { limit: 57, pass: true }, lossS: { limit: 0, pass: true },
    });
    const fail = buildReport({
      ...base, outcomes: [...passing.slice(0, -1), { ...productionOutcome(20), caseId: 'one-way-night-storm' }],
      invalidAttempts: [],
    });
    expect(fail.suite.measuredVerdict).toBe('fail');
    const partial = buildReport({ ...base, outcomes: passing.slice(0, -1), invalidAttempts: [] });
    expect(partial.suite).toMatchObject({ status: 'incomplete', measuredVerdict: 'incomplete' });
  });

  describe('on a screen above 60 Hz (#227)', () => {
    const at = (refreshHz: number, intervalMs: number) => buildReport({
      ...base, machine: { ...base.machine, refreshHz },
      outcomes: BENCHMARK_CASES.map(({ id }) => ({ ...productionOutcome(intervalMs), caseId: id })), invalidAttempts: [],
    });

    it('keeps the same limits, says what kind of report it is, and counts the frames in time without a limit', () => {
      const report = at(144, 14);
      expect(report.refresh).toMatchObject({ hz: 144, kind: 'above-60-hz', note: expect.stringContaining('60 Hz') });
      expect(report.targets).toMatchObject({ p95MaxMs: 18, meanFpsMin: 57, totalLossS: 0 });
      // Every second refresh of 144 Hz: good enough for the target, and never in time for the screen.
      expect(report.suite.measuredVerdict).toBe('pass');
      expect(report.cases[0]!.criteria).toEqual({
        p95Ms: { limit: 18, actual: 14, pass: true }, meanFps: { limit: 57, actual: expect.closeTo(71.4, 1), pass: true },
        lossS: { limit: 0, actual: 0, pass: true },
      });
      const { intervalCount } = report.cases[0]!.metrics!;
      expect(report.cases[0]!.screenFrames).toEqual({ refreshHz: 144, inTime: 0, frames: intervalCount, share: 0 });
      expect(at(75, 14).cases[0]!.screenFrames).toMatchObject({ refreshHz: 75, share: 1 });
    });

    it('fails there for the same reasons as at 60 Hz', () => {
      expect(at(144, 20).suite.measuredVerdict).toBe('fail');
    });

    it('leaves a report at 60 Hz as comparable as it was', () => {
      const report = at(60, 16);
      expect(report).toMatchObject({ schemaVersion: 5, workloadVersion: 7, refresh: { hz: 60, kind: 'at-60-hz', note: null } });
      expect(report.cases.every(({ screenFrames }) => screenFrames === null)).toBe(true);
    });
  });

  it('gives no verdict at another size, but says whether each limit was kept there', () => {
    const outcomes = BENCHMARK_CASES.map(({ id }) => ({
      ...productionOutcome(16), caseId: id, drawingBuffer: { width: 1920, height: 1200 },
    }));
    const report = buildReport({ ...base, outcomes, invalidAttempts: [] });
    expect(report.suite).toMatchObject({ status: 'complete', measuredVerdict: 'other-drawing-size' });
    expect(report.cases[0]).toMatchObject({
      verdictEligible: false, verdict: null,
      criteria: { p95Ms: { limit: 18, pass: true }, meanFps: { pass: true }, lossS: { pass: true } },
    });
    // One case at another size is enough: the cases no longer answer the same question.
    const mixed = [{ ...productionOutcome(16), caseId: BENCHMARK_CASES[0]!.id }, ...outcomes.slice(1)];
    expect(buildReport({ ...base, outcomes: mixed, invalidAttempts: [] }).suite.measuredVerdict)
      .toBe('other-drawing-size');
  });

  // The owner's computer (#144): Windows text at 110% makes the page 2328x1310, drawn at 2559x1440.
  it.each([
    [2559, 1440, 'pass'], [2560, 1438, 'pass'], [2557, 1440, 'other-drawing-size'],
  ])('allows the pixel or two that the page rounds away, and no more: %ix%i', (width, height, verdict) => {
    const outcomes = BENCHMARK_CASES.map(({ id }) => ({
      ...productionOutcome(16), caseId: id, drawingBuffer: { width, height },
    }));
    const report = buildReport({ ...base, outcomes, invalidAttempts: [] });
    expect(report.suite.measuredVerdict).toBe(verdict);
    expect(report.cases[0]!.drawingBuffer).toEqual({ width, height });
  });

  it('downloads through a local object URL and revokes it', () => {
    vi.useFakeTimers();
    const urlApi = { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() };
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    downloadJson('r.json', '{}', urlApi);
    expect(click).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(urlApi.revokeObjectURL).toHaveBeenCalledWith('blob:x');
    expect(document.querySelector('a[download]')).toBeNull();
    vi.useRealTimers();
  });
});

describe('benchmark panel styling hooks', () => {
  const barOf = (h: Harness) => h.root.querySelector<HTMLElement>('.bm-bar')!;

  it('bar state follows the page', async () => {
    let release!: () => void;
    const h = setup({ embedded: true });
    h.state.loadGate = new Promise<void>((resolve) => { release = resolve; });
    expect(barOf(h).dataset.state).toBe('setup');
    h.fill();
    h.$('benchmark-start').click();
    await h.flush();
    expect(barOf(h).dataset.state).toBe('loading');
    h.rules.takeAway();
    h.rules.allowed = false;
    await h.begin();
    release();
    await h.flush();
    expect(barOf(h).dataset.state).toBe('ready');
    h.rules.allowed = true;
    h.$('benchmark-lock').click();
    await h.flush();
    expect(barOf(h).dataset.state).toBe('measuring');
    expect(h.$('benchmark-status').textContent).toContain('Đang khởi động, giữ yên chuột và phím');
    h.frame(30); // after warm-up end (1020), before the deadline (1070)
    expect(h.$('benchmark-status').textContent).toContain('Đang đo, giữ yên chuột và phím');
    expect(barOf(h).dataset.state).toBe('measuring');
  });

  it('cancel while measuring returns bar to setup', async () => {
    const h = setup({ embedded: true });
    h.fill();
    await h.begin();
    expect(barOf(h).dataset.state).toBe('measuring');
    h.$('benchmark-cancel').click();
    expect(barOf(h).dataset.state).toBe('setup');
    expect(barOf(h).hidden).toBe(true);
    expect(h.root.querySelector<HTMLElement>('.bm-panel')!.hidden).toBe(false);
  });

  it('buttons carry the shared action classes', () => {
    const h = setup();
    for (const id of ['benchmark-start', 'benchmark-lock']) {
      expect(h.$(id).classList.contains('accent-action')).toBe(true);
    }
    for (const id of ['benchmark-edit-settings', 'benchmark-export', 'benchmark-cancel']) {
      expect(h.$(id).classList.contains('quiet-action')).toBe(true);
    }
  });

  it('bar dot is decorative', () => {
    const h = setup();
    expect(h.root.querySelector('.bm-bar .bm-dot')!.getAttribute('aria-hidden')).toBe('true');
    expect(h.$('benchmark-status').getAttribute('role')).toBe('status');
  });
});
