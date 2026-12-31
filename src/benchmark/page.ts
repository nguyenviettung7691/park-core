import type { Preview, PreviewEvents, PreviewFrameSample } from '../render/preview';
import { createPreview as defaultCreatePreview } from '../render/preview';
import { fitDrawingBuffer } from '../render/fit';
import type { SceneAssets, SettingsSaveV1 } from '../runtime-types';
import { MAP_NAMES, TIME_NAMES, WEATHER_NAMES } from '../ui/condition-labels';
import { npcCarModels, scheduleForMode } from '../world/actor-schedules';
import { loadSceneAssets as defaultLoadSceneAssets } from '../world/assets';
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { createComputerDetails } from '../storage/computer-details';
import type { StoragePort } from '../storage/persistence';
import { measureRefreshHz, readComputer as defaultReadComputer, type ComputerReading } from './computer';
import { createDetailsForm } from './details-form';
import { element } from './dom';
import { DEFAULT_TIMING, createMeasurement, framesInTime, type Measurement, type MeasurementTiming } from './metrics';
import { lockPointer } from './pointer-lock';
import { getGraphicsSuggestions, isReferenceComparable } from './results';
import {
  BENCHMARK_CASES, MAX_INVALID_ATTEMPTS, MIN_REFRESH_HZ, TARGET_DRAWING_BUFFER, WORKLOAD_VERSION,
  buildReport, isFastScreen, isTargetSize, nearSize, validateMachine, workloadSettings,
  type BenchmarkCase, type CaseOutcome, type EnvironmentInfo, type InvalidAttempt,
  type MachineMetadata,
} from './report';

declare const __BUILD_REVISION__: string | undefined;

const CASE_TIMES = `mỗi tình huống khởi động ${DEFAULT_TIMING.warmupMs / 1000} giây rồi đo ${DEFAULT_TIMING.measurementMs / 1000} giây`;
/** What a case takes before its warm-up, until the first one of the run has shown it: loading, first pictures, rest. */
const PREPARE_GUESS_MS = 4000;
const RUN_TIME = `Cả lượt mất khoảng ${Math.round(BENCHMARK_CASES.length *
  (PREPARE_GUESS_MS + DEFAULT_TIMING.warmupMs + DEFAULT_TIMING.measurementMs) / 60000)} phút.`;
const HANDS_OFF = 'Trong lúc đo, không chạm chuột, phím hay tay lái; nhấn Esc để dừng.';
const IF_STOPPED = 'Nếu một tình huống bị dừng, bạn đo lại từ tình huống đó; kết quả đã đo vẫn được giữ.';
const MODIFIER_CODES = /^(Shift|Control|Alt|Meta|CapsLock)/;
/** Keys that press a button with the focus. */
const PRESS_CODES = /^(Enter|NumpadEnter|Space)$/;
const RAIN_SEED = 144;

/** The same numbers from the same seed (Park-Miller), so every run draws the same rain. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

export interface BenchmarkPageOptions {
  readonly createPreview?: typeof defaultCreatePreview;
  readonly loadSceneAssets?: typeof defaultLoadSceneAssets;
  readonly now?: () => number;
  /** Test-only: shortens warm-up/measurement and marks the report ineligible. */
  readonly timing?: Pick<MeasurementTiming, 'warmupMs' | 'measurementMs'>;
  readonly readEnvironment?: () => EnvironmentInfo;
  readonly download?: (filename: string, json: string) => void;
  readonly buildRevision?: string;
  /** Delay between a case's first picture, with the pointer locked, and its start; default 300 ms. */
  readonly lockSettleMs?: number;
  /** Quiet time between clearing one case away and loading the next; default 1 s. */
  readonly restMs?: number;
  /** Enables non-reference measurements for the learner settings panel. */
  readonly embedded?: boolean;
  /** Read when a case starts so a mounted panel uses the latest saved choices. */
  readonly getSettings?: () => SettingsSaveV1;
  readonly onSettingsLockChange?: (locked: boolean) => void;
  /** What the browser says about the computer. */
  readonly readComputer?: (renderer: EnvironmentInfo['renderer']) => Promise<ComputerReading>;
  readonly measureRefresh?: () => Promise<number | null>;
  /** Where the details of the computer are kept. */
  readonly getStorage?: () => StoragePort | null;
}

type BenchmarkGraphicsSettings = Pick<SettingsSaveV1,
  'preset' | 'resolutionScale' | 'frameRateCap' | 'antialias' | 'mirrorQuality' | 'overheadQuality'>;

export function createEnvironmentReader(): () => EnvironmentInfo {
  let renderer: EnvironmentInfo['renderer'] | undefined;
  function probe(): EnvironmentInfo['renderer'] {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return null;
    try {
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      if (!info) return null;
      const vendor: unknown = gl.getParameter(info.UNMASKED_VENDOR_WEBGL);
      const name: unknown = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
      return typeof vendor === 'string' && typeof name === 'string' ? { vendor, renderer: name } : null;
    } finally {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
  return () => {
    if (renderer === undefined) {
      try { renderer = probe(); } catch { renderer = null; }
    }
    return {
      userAgent: navigator.userAgent,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      screen: { width: window.screen.width, height: window.screen.height },
      window: { width: window.outerWidth, height: window.outerHeight },
      // Not every test DOM has matchMedia.
      fullScreen: typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: fullscreen)').matches,
      devicePixelRatio: window.devicePixelRatio,
      renderer,
    };
  };
}

export function downloadJson(
  filename: string, json: string,
  urlApi: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'> = URL,
): void {
  const url = urlApi.createObjectURL(new Blob([json], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  try { anchor.click(); }
  finally {
    anchor.remove();
    setTimeout(() => urlApi.revokeObjectURL(url), 1000);
  }
}

const VEHICLE_LABEL = { sedan: 'Sedan', cuv: 'CUV' } as const;
const CAMERA_LABEL = { driver: 'góc nhìn người lái', chase: 'camera bám xe' } as const;
const placeLabel = ({ environmentId, conditions }: BenchmarkCase) =>
  `${MAP_NAMES[environmentId]}, ${TIME_NAMES[conditions.timeOfDay].toLocaleLowerCase('vi')}, ` +
  WEATHER_NAMES[conditions.weather].toLocaleLowerCase('vi');
const caseLabel = (c: BenchmarkCase) =>
  `${VEHICLE_LABEL[c.vehicleId]} · ${CAMERA_LABEL[c.cameraMode]} · ${placeLabel(c)}`;
const CASE_COUNT = BENCHMARK_CASES.length;
/** "2/6" */
const caseNumber = (c: BenchmarkCase) => `${BENCHMARK_CASES.indexOf(c) + 1}/${CASE_COUNT}`;

/** In steps of five seconds: the time to load is a guess. */
function durationLabel(ms: number): string {
  const seconds = Math.max(5, Math.ceil(ms / 5000) * 5);
  const minutes = Math.floor(seconds / 60);
  return [minutes > 0 ? `${minutes} phút` : '', seconds % 60 > 0 ? `${seconds % 60} giây` : '']
    .filter(Boolean).join(' ');
}

type Size = EnvironmentInfo['screen'];
const sizeLabel = ({ width, height }: Size) => `${width}×${height}`;
const drawnSize = (sample: PreviewFrameSample): Size =>
  ({ width: sample.drawingWidthPx, height: sample.drawingHeightPx });
/** What the simulator draws when it fills the page. */
const wholePageSize = ({ viewport, devicePixelRatio }: EnvironmentInfo) =>
  fitDrawingBuffer(viewport.width, viewport.height, devicePixelRatio);
const sameShape = (a: Size, b: Size) => Math.abs((a.width * b.height) / (a.height * b.width) - 1) < 0.01;
/**
 * Compares shapes, never sizes: some browsers give websites a made-up screen size, as Brave did (#144).
 * Tabs or an address bar make the page flatter than the screen, or the window taller than the page.
 */
const fillsScreen = ({ viewport, screen, window: outer, fullScreen }: EnvironmentInfo) =>
  sameShape(viewport, screen) && (fullScreen || sameShape(outer, screen));

/**
 * One click takes a run through 'loading', 'starting' and 'running' for every case that is not done. It waits in
 * 'ready' only where the browser gives no lock without another click, and goes back to 'setup' when it stops.
 */
type PageState = 'setup' | 'loading' | 'ready' | 'starting' | 'running' | 'closed';

export function createBenchmarkPage(
  root: HTMLElement, options: BenchmarkPageOptions = {},
): { dispose(): void } {
  const embedded = options.embedded ?? false;
  const createPreview = options.createPreview ?? defaultCreatePreview;
  const loadSceneAssets = options.loadSceneAssets ?? defaultLoadSceneAssets;
  const now = options.now ?? (() => performance.now());
  const readEnvironment = options.readEnvironment ?? createEnvironmentReader();
  const download = options.download ?? ((name: string, json: string) => downloadJson(name, json));
  const readComputer = options.readComputer ?? ((renderer: EnvironmentInfo['renderer']) => defaultReadComputer(renderer));
  const measureRefresh = options.measureRefresh ?? (() => measureRefreshHz());
  const getStorage = options.getStorage ?? (() => localStorage);
  const buildRevision = options.buildRevision ??
    (typeof __BUILD_REVISION__ === 'string' ? __BUILD_REVISION__ : 'unavailable');
  const timing: MeasurementTiming = options.timing
    ? { warmupMs: options.timing.warmupMs, measurementMs: options.timing.measurementMs, testOnly: true }
    : DEFAULT_TIMING;

  const lockSettleMs = options.lockSettleMs ?? 300;
  const restMs = options.restMs ?? 1000;
  let state: PageState = 'setup';
  let attempt = 0;
  let machine: MachineMetadata | null = null;
  let runEnvironment: EnvironmentInfo | null = null;
  let targetCase: BenchmarkCase | null = null;
  let controller: AbortController | null = null;
  let assets: SceneAssets | null = null;
  let preview: Preview | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let measurement: Measurement | null = null;
  let warmupEndMs = 0;
  let deadlineMs = 0;
  let announcedMeasuring = false;
  let detachListeners: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** The run has the pointer: on the stage between the cases, on the canvas while one is drawn. */
  let holding = false;
  let preparingSinceMs = 0;
  let waitingSinceMs = 0;
  const preparations: number[] = [];
  const outcomes = new Map<string, CaseOutcome>();
  const invalidAttempts: InvalidAttempt[] = [];
  let suiteSettings: BenchmarkGraphicsSettings | null = null;
  let settingsLocked = false;

  const status = element('p', { id: 'benchmark-status', className: 'bm-status' });
  status.setAttribute('role', 'status');
  const cancel = element('button', { id: 'benchmark-cancel', type: 'button', textContent: 'Dừng (Esc)', className: 'quiet-action' });
  const dot = element('span', { className: 'bm-dot' });
  dot.setAttribute('aria-hidden', 'true');
  const bar = element('div', { className: 'bm-bar' }, dot, status, cancel);
  const alertBox = element('p', { className: 'bm-alert', hidden: true });
  alertBox.setAttribute('role', 'alert');
  const details = createDetailsForm({
    embedded, saved: createComputerDetails(getStorage),
    readComputer: async () => readComputer(readEnvironment().renderer),
    measureRefresh, onFilling: () => refreshControls(),
  });
  const { fieldset } = details;
  const start = element('button', { id: 'benchmark-start', type: 'button', className: 'accent-action' });
  const lock = element('button', {
    id: 'benchmark-lock', type: 'button', hidden: true, className: 'accent-action',
    textContent: 'Khóa con trỏ và đo tiếp',
  });
  const exportButton = element('button', {
    id: 'benchmark-export', type: 'button', disabled: true, hidden: embedded, className: 'quiet-action',
    textContent: 'Xuất báo cáo JSON',
  });
  const editSettings = element('button', {
    id: 'benchmark-edit-settings',
    type: 'button',
    className: 'quiet-action',
    hidden: true,
    textContent: 'Thay đổi cài đặt đồ họa',
  });
  const results = element('section', { id: 'benchmark-results', className: 'bm-results' });
  const introduction = embedded
    ? 'Phép đo dùng cài đặt đồ họa hiện đã chọn, không tự thay đổi hay lưu lại gợi ý. ' +
      `Một lần nhấn đo lần lượt ${CASE_COUNT} tình huống cố định, mỗi bản đồ một tình huống; ` +
      `${CASE_TIMES}. ${RUN_TIME}`
    : 'Công cụ chẩn đoán dùng cùng bộ mô phỏng thật, không lưu tiến độ học viên. ' +
      `Một lần nhấn đo lần lượt ${CASE_COUNT} tình huống cố định, mỗi bản đồ một tình huống, với thời điểm, ` +
      'thời tiết, xe và góc nhìn khác nhau. ' +
      `${CASE_TIMES.replace('m', 'M')}. ${RUN_TIME} ` +
      'Chỉ đo khung hình đã hiển thị và thời gian ' +
      'vật lý bị bỏ; đây không phải đo hiệu năng GPU.';
  const instructions = embedded
    ? [
      'Bạn có thể xem số đo trên mọi cấu hình; chỉ hiện kết luận mục tiêu khi vùng vẽ đạt 2560×1440, ' +
        `màn hình từ ${MIN_REFRESH_HZ} Hz trở lên, thu phóng 100% và có đủ thông tin máy.`,
      HANDS_OFF, IF_STOPPED,
    ]
    : [
      `Màn hình từ ${MIN_REFRESH_HZ} Hz trở lên, trình duyệt ở mức thu phóng 100%, âm thanh tắt. Mục tiêu giống nhau ` +
        `cho mọi màn hình; trên ${MIN_REFRESH_HZ} Hz, máy phải vẽ nhiều hơn và báo cáo ghi rõ điều đó.`,
      'Mở toàn màn hình (F11). Mục tiêu tính cho vùng vẽ 2560×1440. Màn hình khác vẫn đo được ở kích ' +
        'thước của nó, nhưng không có kết luận đạt hay không đạt.',
      HANDS_OFF, IF_STOPPED,
    ];
  const intro = element('div', { className: 'bm-intro' },
    element('h1', { textContent: embedded ? 'Đo hiệu năng đồ họa' : 'Park-Core — Kiểm tra hiệu năng' }),
    element('p', {
      textContent: introduction,
    }),
    element('ul', {}, ...instructions.map((text) => element('li', { textContent: text }))),
    ...(timing.testOnly ? [element('p', {
      className: 'bm-alert', textContent: 'Chế độ thử nghiệm: kết quả không hợp lệ làm bằng chứng hiệu năng.',
    })] : []));
  const panel = element('main', { className: 'bm-panel' },
    intro, fieldset, alertBox,
    element('div', { className: 'bm-actions' }, start, lock, exportButton, editSettings), results);
  const stage = element('div', { id: 'benchmark-stage', className: 'bm-stage', hidden: true });
  root.classList.add('bm-root');
  if (embedded) root.dataset.embedded = 'true';
  root.append(bar, panel, stage);

  function setStatus(text: string) { status.textContent = text; }
  function showError(text: string) {
    alertBox.textContent = text;
    alertBox.hidden = false;
    setStatus(text);
  }
  function clearError() { alertBox.textContent = ''; alertBox.hidden = true; }
  function setSettingsLocked(locked: boolean) {
    if (settingsLocked === locked) return;
    settingsLocked = locked;
    options.onSettingsLockChange?.(locked);
  }
  const isDone = (c: BenchmarkCase) => outcomes.get(c.id)?.result.phase === 'complete';
  const casesLeft = () => BENCHMARK_CASES.filter((c) => !isDone(c));
  const nextCase = (): BenchmarkCase | null => casesLeft()[0] ?? null;
  function startLabel(): string {
    const next = nextCase();
    if (!next) return `Đã hoàn tất ${CASE_COUNT} tình huống`;
    if (outcomes.has(next.id)) {
      return `Đo lại tình huống ${caseNumber(next)}${casesLeft().length > 1 ? ' và đo tiếp' : ''}`;
    }
    return outcomes.size > 0 ? `Đo tiếp từ tình huống ${caseNumber(next)}` : `Đo cả ${CASE_COUNT} tình huống`;
  }
  /**
   * Written once as a phase begins, never in between: a clock that ticks would give the browser something else to
   * draw in the seconds measured.
   */
  function showProgress(definition: BenchmarkCase, phase: 'loading' | 'warmup' | 'measuring') {
    const { warmupMs, measurementMs } = timing;
    const prepareMs = preparations.length === 0 ? PREPARE_GUESS_MS
      : preparations.reduce((sum, ms) => sum + ms, 0) / preparations.length;
    const [doing, leftHereMs] = {
      loading: [`Đang tải ${placeLabel(definition)}`, prepareMs + warmupMs + measurementMs],
      warmup: ['Đang khởi động, giữ yên chuột và phím', warmupMs + measurementMs],
      measuring: ['Đang đo, giữ yên chuột và phím', measurementMs],
    }[phase] as [string, number];
    const leftMs = leftHereMs + (casesLeft().length - 1) * (prepareMs + warmupMs + measurementMs);
    setStatus(`Tình huống ${caseNumber(definition)} · ${doing} · Còn khoảng ${durationLabel(leftMs)}`);
  }
  function refreshControls() {
    const next = nextCase();
    start.hidden = state === 'ready';
    start.disabled = state !== 'setup' || next === null || details.filling;
    start.textContent = startLabel();
    lock.hidden = state !== 'ready';
    cancel.disabled = state === 'setup' || state === 'closed';
    exportButton.disabled = outcomes.size === 0;
    exportButton.hidden = embedded || outcomes.size === 0;
    editSettings.hidden = !embedded || state !== 'setup' || suiteSettings === null;
    fieldset.disabled = state !== 'setup' || BENCHMARK_CASES.some(isDone);
    panel.hidden = state === 'loading' || state === 'starting' || state === 'running';
    stage.hidden = !panel.hidden;
    bar.hidden = embedded && state === 'setup';
    bar.dataset.state = state === 'starting' || state === 'running' ? 'measuring' : state === 'closed' ? 'setup' : state;
  }
  /** Above 60 Hz only, as in the report. Frames held back by the learner's own cap say nothing about the screen. */
  function inTimeText(result: CaseOutcome['result']): string {
    const refreshHz = machine?.refreshHz ?? 0;
    if (!isFastScreen(refreshHz) || (suiteSettings && suiteSettings.frameRateCap !== 'display')) return '';
    const { share } = framesInTime(result.samples.map(({ intervalMs }) => intervalMs), refreshHz);
    return `, ${(share * 100).toFixed(1)}% khung hình kịp màn hình ${refreshHz} Hz`;
  }
  function renderResults() {
    results.replaceChildren(element('h2', { textContent: 'Kết quả' }));
    if (embedded && suiteSettings) {
      const cap = suiteSettings.frameRateCap === 'display'
        ? 'đồng bộ màn hình'
        : `${suiteSettings.frameRateCap} FPS`;
      results.append(element('p', {
        textContent: `Cấu hình được đo: ${Math.round(suiteSettings.resolutionScale * 100)}%, ` +
          `${cap}, khử răng cưa ${suiteSettings.antialias ? 'bật' : 'tắt'}, ` +
          `gương ${suiteSettings.mirrorQuality === 'high' ? 'cao' : 'thấp'}, ` +
          `camera trên cao ${suiteSettings.overheadQuality === 'high' ? 'cao' : 'thấp'}.`,
      }));
    }
    const list = element('ul', {});
    for (const definition of BENCHMARK_CASES) {
      const outcome = outcomes.get(definition.id);
      if (!outcome) continue;
      const { result } = outcome;
      const item = element('li', {});
      item.dataset.caseId = definition.id;
      item.dataset.status = result.phase === 'complete' ? 'complete' : 'invalid';
      if (result.phase === 'complete') {
        const comparable = isReferenceComparable({
          drawingWidthPx: outcome.drawingBuffer?.width ?? null,
          drawingHeightPx: outcome.drawingBuffer?.height ?? null,
          refreshHz: machine && machine.refreshHz > 0 ? machine.refreshHz : null,
          browserZoomPercent: machine?.zoom100Confirmed ? 100 : null,
          machineDetailsProvided: machine !== null &&
            [machine.cpu, machine.gpu, machine.ram, machine.os, machine.driver, machine.browser]
              .every((value) => value.trim().length > 0),
        });
        item.dataset.comparable = String(comparable);
        const verdict = embedded && !comparable ? 'không so sánh với mục tiêu tham khảo'
          : outcome.drawingBuffer && !isTargetSize(outcome.drawingBuffer)
            ? `vẽ ${sizeLabel(outcome.drawingBuffer)}, không kết luận cho mục tiêu ${sizeLabel(TARGET_DRAWING_BUFFER)}`
          : timing.testOnly ? 'chế độ thử nghiệm, không có kết luận'
            : result.verdict ? (embedded ? 'đạt mục tiêu tham khảo' : 'đạt mục tiêu')
              : (embedded ? 'không đạt mục tiêu tham khảo' : 'không đạt mục tiêu');
        const metrics = `p95 ${result.p95Ms?.toFixed(2)} ms, ` +
          `trung bình ${result.meanFps?.toFixed(1)} FPS, ${result.intervalCount} khoảng${inTimeText(result)}`;
        if (embedded) {
          const losses = `mất catch-up ${result.catchUpLossS.toFixed(3)} s, ` +
            `clamp ${result.clampLossS.toFixed(3)} s`;
          const suggestions = getGraphicsSuggestions(
            result, suiteSettings?.frameRateCap ?? 'display',
          ).map((suggestion) =>
            suggestion === 'lower-render-scale'
              ? 'giảm tỷ lệ kết xuất rồi đo lại'
              : suggestion === 'lower-auxiliary-quality'
                ? 'giảm chất lượng gương hoặc camera trên cao rồi đo lại'
                : 'chọn giới hạn ít nhất 60 FPS hoặc đồng bộ màn hình rồi đo lại');
          const advice = suggestions.length > 0
            ? ` Gợi ý thủ công: ${suggestions.join('; ')}.` : '';
          item.textContent = `${caseLabel(definition)}: hoàn tất (${verdict}) — ${metrics}, ${losses}.${advice}`;
        } else {
          item.textContent = `${caseLabel(definition)}: hoàn tất (${verdict}) — ${metrics}, ` +
            `mất ${result.totalLossS.toFixed(3)} s.`;
        }
      } else {
        item.textContent = `${caseLabel(definition)}: không hợp lệ — ${result.invalidReason ?? 'chưa hoàn tất'}`;
      }
      list.append(item);
    }
    results.append(list);
    if (invalidAttempts.length > 0) {
      results.append(element('p', {
        textContent: `Số lần chạy không hợp lệ đã bị loại: ${invalidAttempts.length}.`,
      }));
    }
  }

  /** What is asked for next, unless the run stops before. */
  function later(ms: number, next: () => void) {
    if (ms <= 0) next();
    else timer = setTimeout(() => { timer = null; next(); }, ms);
  }
  /** Nothing of a case stays: neither its models nor its canvas may cost the next one anything. */
  function dropCase() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    controller?.abort();
    controller = null;
    const current = preview;
    preview = null;
    current?.dispose();
    assets?.dispose();
    assets = null;
    canvas?.remove();
    canvas = null;
    measurement = null;
  }
  const hasPointer = () => {
    const holder = document.pointerLockElement;
    return holder !== null && (holder === stage || holder === canvas);
  };
  function letPointerGo() {
    holding = false;
    if (hasPointer()) document.exitPointerLock();
  }
  /** For the run that asks. If it was stopped before the browser answered, nobody keeps the pointer. */
  async function takePointer(target: HTMLElement, id: number): Promise<void> {
    const locked = await lockPointer(target);
    if (id === attempt) holding = locked;
    else if (state === 'setup' || state === 'closed') letPointerGo();
  }
  /** The run is over, or waits for a person to start it again. Finished cases stay. */
  function stopRun() {
    attempt++;
    letPointerGo();
    dropCase();
    detachListeners?.();
    detachListeners = null;
    state = 'setup';
    clearError();
    refreshControls();
  }
  function stop(message: string | null) {
    stopRun();
    const kept = BENCHMARK_CASES.some(isDone) ? ' Kết quả đã đo vẫn được giữ.' : '';
    if (message) showError(`${message}${kept}`); else setStatus(`Đã dừng.${kept}`);
    start.focus();
  }
  function finishCase() {
    if (state !== 'running' || !measurement || !targetCase) return;
    const finished = targetCase;
    const snapshot = measurement.snapshot();
    const complete = snapshot.phase === 'complete';
    outcomes.set(finished.id, {
      caseId: finished.id,
      result: complete ? snapshot : { ...snapshot, samples: [] },
      drawingBuffer: complete ? drawnSize(snapshot.samples[snapshot.samples.length - 1]!) : null,
    });
    if (!complete) {
      const reason = snapshot.invalidReason ?? 'Phép đo chưa hoàn tất.';
      invalidAttempts.push({ caseId: finished.id, reason });
      if (invalidAttempts.length > MAX_INVALID_ATTEMPTS) invalidAttempts.shift();
      renderResults();
      stopRun();
      showError([
        `Tình huống ${caseNumber(finished)} bị dừng: ${reason}`,
        ...(BENCHMARK_CASES.some(isDone) ? ['Kết quả đã đo vẫn được giữ.'] : []),
        'Nhấn nút bên dưới để đo lại tình huống này.',
      ].join(' '));
      start.focus();
      return;
    }
    renderResults();
    const next = nextCase();
    if (next) {
      void goOn(next);
      return;
    }
    stopRun();
    setStatus(`Đã đo xong cả ${CASE_COUNT} tình huống.`);
    (embedded ? editSettings : exportButton).focus();
  }
  function invalidateRun(reason: string) {
    if (state !== 'running' || !measurement) return;
    measurement.invalidate(reason);
    finishCase();
  }

  function sameDisplay(a: EnvironmentInfo, b: EnvironmentInfo) {
    return a.devicePixelRatio === b.devicePixelRatio && a.viewport.width === b.viewport.width &&
      a.viewport.height === b.viewport.height;
  }
  function onFrame(sample: PreviewFrameSample) {
    if (state !== 'running' || !measurement || !runEnvironment) return;
    if (!sameDisplay(runEnvironment, readEnvironment())) {
      invalidateRun('Kích thước cửa sổ hoặc tỉ lệ điểm ảnh (DPR) đã thay đổi.');
      return;
    }
    const drawn = drawnSize(sample);
    if (!embedded && !isTargetSize(drawn)) {
      const whole = wholePageSize(runEnvironment);
      if (!fillsScreen(runEnvironment)) {
        invalidateRun(`Vùng vẽ ${sizeLabel(drawn)}, trang chưa phủ kín màn hình. Nhấn F11 để mở toàn màn hình.`);
        return;
      }
      if (!nearSize(drawn, whole)) {
        invalidateRun(`Vùng vẽ ${sizeLabel(drawn)}${whole ? `, cần ${sizeLabel(whole)}` : ''}.`);
        return;
      }
    }
    measurement.observe(sample);
    if (measurement.phase === 'invalid') {
      finishCase();
      return;
    }
    if (!announcedMeasuring && sample.completedAtMs >= warmupEndMs) {
      announcedMeasuring = true;
      if (targetCase) showProgress(targetCase, 'measuring');
    }
    // Snapshots sort every sample, so only take them once completion is possible.
    if (sample.completedAtMs >= deadlineMs) {
      const { phase } = measurement.snapshot();
      if (phase === 'invalid' || phase === 'complete') finishCase();
    }
  }
  const events: PreviewEvents = {
    onFrame,
    onPaused: (reason) => invalidateRun(`Mô phỏng bị tạm dừng (${reason}).`),
    onFault: (kind) => invalidateRun(kind === 'context-lost' ? 'Mất ngữ cảnh WebGL.' : 'Lỗi mô phỏng.'),
    onTelemetry: () => undefined,
    onSensors: () => undefined,
    onNotice: (key) => invalidateRun(`Thông báo bất thường từ mô phỏng (${key}).`),
  };

  /** For the whole run: what spoils a case, and what stops the run between two of them. */
  function attachListeners() {
    const onResize = () => invalidateRun('Cửa sổ đã đổi kích thước.');
    const onBlur = () => invalidateRun('Cửa sổ mất tiêu điểm.');
    const onVisibility = () => { if (document.hidden) invalidateRun('Trang không còn hiển thị.'); };
    const onLockChange = () => {
      if (!holding || hasPointer()) return;
      holding = false;
      // Chrome and Edge keep Escape to themselves: this is all the page learns of it.
      if (state === 'running') invalidateRun('Con trỏ không còn bị khóa.');
      else stop('Đã dừng, vì con trỏ không còn bị khóa.');
    };
    const onMouse = (event: MouseEvent) => {
      if (event.movementX !== 0 || event.movementY !== 0) invalidateRun('Phát hiện chuyển động chuột.');
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Escape') {
        // Not for the settings around the panel, which it would close.
        event.preventDefault();
        event.stopPropagation();
        if (state === 'running') invalidateRun('Đã nhấn Esc.'); else stop(null);
      } else if (state === 'running' && !MODIFIER_CODES.test(event.code)) {
        // The button to go on has the focus next, and would be pressed by the same key.
        if (PRESS_CODES.test(event.code)) event.preventDefault();
        invalidateRun('Phát hiện thao tác phím trong lúc đo.');
      }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('pointerlockchange', onLockChange);
    document.addEventListener('mousemove', onMouse);
    document.addEventListener('keydown', onKey, true);
    detachListeners = () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('pointerlockchange', onLockChange);
      document.removeEventListener('mousemove', onMouse);
      document.removeEventListener('keydown', onKey, true);
    };
  }

  function readMachine(): MachineMetadata | null {
    const validation = validateMachine(details.values(), details.zoomConfirmed, { allowNonReference: embedded });
    if (!validation.machine) {
      showError(validation.errors.join(' '));
      return null;
    }
    return validation.machine;
  }
  function onStart() {
    if (state !== 'setup' || details.filling) return;
    const next = nextCase();
    if (!next) return;
    const validated = readMachine();
    if (!validated) return;
    if (embedded && !suiteSettings) {
      const selected = options.getSettings?.();
      if (selected) {
        suiteSettings = {
          preset: selected.preset,
          resolutionScale: selected.resolutionScale,
          frameRateCap: selected.frameRateCap,
          antialias: selected.antialias,
          mirrorQuality: selected.mirrorQuality,
          overheadQuality: selected.overheadQuality,
        };
      }
    }
    setSettingsLocked(suiteSettings !== null);
    machine = validated;
    readEnvironment();
    details.remember();
    clearError();
    attachListeners();
    void loadCase(next, true);
  }
  /** Loads a case and starts it. With `ask`, called by a click, which is when a browser gives the pointer lock. */
  async function loadCase(definition: BenchmarkCase, ask: boolean) {
    const id = ++attempt;
    const abort = new AbortController();
    controller = abort;
    targetCase = definition;
    state = 'loading';
    if (ask) preparingSinceMs = now();
    refreshControls();
    showProgress(definition, 'loading');
    const asked = ask ? takePointer(stage, id) : null;
    let loaded: SceneAssets;
    try {
      const npcModels = npcCarModels(
        scheduleForMode({ kind: 'sandbox', environmentId: definition.environmentId }).schedule);
      loaded = await loadSceneAssets(
        definition.environmentId, definition.vehicleId, abort.signal, undefined, { npcModels });
    } catch {
      if (id === attempt) stop('Không thể tải tài nguyên. Hãy kiểm tra kết nối rồi thử lại.');
      return;
    }
    await asked;
    if (id !== attempt) {
      loaded.dispose();
      return;
    }
    controller = null;
    assets = loaded;
    if (holding) void startCase(definition); else waitForClick();
  }
  /** The browser gives no lock without a click. The case is loaded and stays so, for the one button to go on. */
  function waitForClick() {
    attempt++;
    canvas?.remove();
    canvas = null;
    // Nobody could press the button without the pointer.
    letPointerGo();
    waitingSinceMs = now();
    state = 'ready';
    refreshControls();
    showError('Trình duyệt chưa cho khóa con trỏ. Nhấn nút bên dưới để đo tiếp; nếu vẫn không được, đợi vài giây rồi nhấn lại.');
    lock.focus();
  }
  function onLock() {
    if (state !== 'ready' || !targetCase) return;
    preparingSinceMs += now() - waitingSinceMs;
    void startCase(targetCase);
  }
  async function startCase(definition: BenchmarkCase) {
    if (!assets) return;
    const id = ++attempt;
    state = 'starting';
    clearError();
    refreshControls();
    showProgress(definition, 'loading');
    const target = element('canvas', { id: 'benchmark-canvas', tabIndex: 0 });
    target.setAttribute('aria-label', 'Khung mô phỏng đang đo hiệu năng');
    canvas = target;
    stage.append(target);
    await takePointer(target, id);
    if (id !== attempt || !assets) return;
    if (!holding) {
      waitForClick();
      return;
    }
    const owned = assets;
    assets = null;
    runEnvironment = readEnvironment();
    const selectedSettings = embedded ? suiteSettings : undefined;
    try {
      preview = createPreview(target, stage, events, {
        environmentId: definition.environmentId, vehicleId: definition.vehicleId, sceneAssets: owned,
        conditions: definition.conditions,
        worldElements: DEFAULT_WORLD_ELEMENTS,
        startAt: definition.startAt,
        trafficAheadS: definition.trafficAheadS,
        startWet: true,
        startGear: 'R',
        random: seededRandom(RAIN_SEED),
        source: 'keyboard', gamepadIndex: null, calibration: null, getGamepads: () => [],
        settings: {
          ...workloadSettings(definition.cameraMode),
          ...(selectedSettings ? {
            preset: selectedSettings.preset,
            resolutionScale: selectedSettings.resolutionScale,
            frameRateCap: selectedSettings.frameRateCap,
            antialias: selectedSettings.antialias,
            mirrorQuality: selectedSettings.mirrorQuality,
            overheadQuality: selectedSettings.overheadQuality,
          } : {}),
        },
      }, {}, { kind: 'sandbox' });
    } catch {
      owned.dispose();
      stop('Không thể khởi tạo bộ kết xuất WebGL. Hãy bật tăng tốc phần cứng rồi thử lại.');
      return;
    }
    target.focus();
    const current = preview;
    // Browsers can emit one movement event as the lock is acquired; let it pass before the case.
    later(lockSettleMs, () => {
      if (!current.resume()) {
        stop('Không thể bắt đầu mô phỏng. Hãy thử lại.');
        return;
      }
      // Once running, as a driver would: the switches apply on the first simulation step.
      for (const type of definition.switches) current.enqueue({ type });
      const startMs = now();
      preparations.push(startMs - preparingSinceMs);
      measurement = createMeasurement(startMs, timing);
      warmupEndMs = startMs + timing.warmupMs;
      deadlineMs = warmupEndMs + timing.measurementMs;
      announcedMeasuring = false;
      state = 'running';
      showProgress(definition, 'warmup');
    });
  }
  /** From a finished case to the next, without a click. */
  async function goOn(next: BenchmarkCase) {
    const id = ++attempt;
    targetCase = next;
    state = 'loading';
    preparingSinceMs = now();
    refreshControls();
    showProgress(next, 'loading');
    // The pointer first: it would go with the canvas, and take a click to come back.
    await takePointer(stage, id);
    if (id !== attempt) return;
    dropCase();
    later(restMs, () => void loadCase(next, false));
  }
  function onCancel() {
    if (state === 'running') invalidateRun('Người dùng đã hủy.');
    else if (state !== 'setup' && state !== 'closed') stop(null);
  }
  function onEditSettings() {
    if (!embedded || state !== 'setup' || suiteSettings === null) return;
    outcomes.clear();
    invalidAttempts.length = 0;
    suiteSettings = null;
    setSettingsLocked(false);
    clearError();
    renderResults();
    refreshControls();
    setStatus('Số đo đã xóa. Thay đổi cài đặt đồ họa rồi bắt đầu lại.');
  }
  function onExport() {
    if (embedded || outcomes.size === 0 || !machine || !runEnvironment) return;
    const report = buildReport({
      machine, environment: runEnvironment, buildRevision, timing,
      generatedAt: new Date().toISOString(), outcomes: [...outcomes.values()], invalidAttempts,
    });
    const stamp = report.generatedAt.replace(/[:.]/g, '-');
    // The two kinds are not compared, so the names tell them apart too.
    const rate = report.refresh.kind === 'above-60-hz' ? `${Math.round(report.refresh.hz)}hz-` : '';
    download(`park-core-benchmark-v${WORKLOAD_VERSION}-${rate}${stamp}.json`, JSON.stringify(report));
  }

  start.addEventListener('click', onStart);
  lock.addEventListener('click', onLock);
  cancel.addEventListener('click', onCancel);
  exportButton.addEventListener('click', onExport);
  editSettings.addEventListener('click', onEditSettings);
  refreshControls();
  setStatus('Điền thông tin máy thực tế để bắt đầu.');

  return {
    dispose() {
      if (state === 'closed') return;
      state = 'closed';
      details.dispose();
      setSettingsLocked(false);
      attempt++;
      letPointerGo();
      dropCase();
      detachListeners?.();
      detachListeners = null;
      start.removeEventListener('click', onStart);
      lock.removeEventListener('click', onLock);
      cancel.removeEventListener('click', onCancel);
      exportButton.removeEventListener('click', onExport);
      editSettings.removeEventListener('click', onEditSettings);
      root.replaceChildren();
      root.classList.remove('bm-root');
      delete root.dataset.embedded;
    },
  };
}

export function mountBenchmarkPanel(
  root: HTMLElement,
  getSettings: () => SettingsSaveV1,
  onSettingsLockChange?: (locked: boolean) => void,
): { dispose(): void } {
  return createBenchmarkPage(root, { embedded: true, getSettings, onSettingsLockChange });
}
