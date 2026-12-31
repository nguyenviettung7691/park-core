import type { CameraMode, EnvironmentId, InputAction, VehicleId } from '../contracts';
import type { PrototypeOptions } from '../render/preview';
import type { SettingsSaveV1 } from '../runtime-types';
import {
  DEFAULT_GRAPHICS_CAPABILITIES,
  createDefaultGraphicsSettings,
} from '../views/graphics-settings';
import type { Conditions } from '../world/weather/conditions';
import {
  TARGET_MEAN_FPS, TARGET_P95_MS, framesInTime, type FramesInTime, type MeasurementResult, type MeasurementTiming,
} from './metrics';

export const REPORT_SCHEMA_VERSION = 5;
export const WORKLOAD_VERSION = 7;
/** The drawing size the target is for. Another full screen is measured too, without a verdict. */
export const TARGET_DRAWING_BUFFER = { width: 2560, height: 1440 } as const;
/** A slower screen cannot show the 57 frames a second of the target. A faster one has the same target (#227). */
export const MIN_REFRESH_HZ = 60;
/** In whole hertz, as the page measures it: many screens of 60 Hz are really at 59.94. */
export const isSlowScreen = (refreshHz: number): boolean => Math.round(refreshHz) < MIN_REFRESH_HZ;
export const isFastScreen = (refreshHz: number): boolean => Math.round(refreshHz) > MIN_REFRESH_HZ;
export const MAX_INVALID_ATTEMPTS = 20;

type CaseSwitch = Extract<InputAction['type'], 'toggle-headlights' | 'toggle-wipers' | 'toggle-hazard'>;
export interface BenchmarkCase {
  readonly id: string;
  readonly environmentId: EnvironmentId;
  readonly conditions: Conditions;
  readonly vehicleId: VehicleId;
  readonly cameraMode: CameraMode;
  /** Where the car stands: a place on its map that takes long to draw. */
  readonly startAt: NonNullable<PrototypeOptions['startAt']>;
  /**
   * How long the traffic has run when the drive starts, so that the seconds measured are its busiest (#218).
   * They begin after the warm-up: 5 s later.
   */
  readonly trafficAheadS: number;
  /** What the driver switches on as the case starts. */
  readonly switches: readonly CaseSwitch[];
}

/**
 * One case for every map, time of day and weather (#144), because the first four used to be the same
 * basement. The places come from the maps' review places: the two with the most draw calls on each map
 * were timed, whole frames at 2560x1440, and one of them chosen. Moving one makes older reports
 * incomparable, so raise `WORKLOAD_VERSION` with it.
 */
export const BENCHMARK_CASES: readonly BenchmarkCase[] = [
  {
    // On the ramp down, the hall below and the street behind.
    id: 'basement-noon-clear', environmentId: 'garage', conditions: { timeOfDay: 'noon', weather: 'clear' },
    vehicleId: 'sedan', cameraMode: 'driver', startAt: { x: 22.9, y: 1.5, z: -12, yawRad: Math.PI },
    trafficAheadS: 95,
    switches: ['toggle-headlights'],
  },
  {
    // In the middle of the road at the zebra crossing, traffic held up on both sides.
    id: 'two-way-morning-cloudy', environmentId: 'two-way',
    conditions: { timeOfDay: 'daytime', weather: 'cloudy' },
    vehicleId: 'cuv', cameraMode: 'chase', startAt: { x: 17, z: 0, yawRad: -Math.PI / 2 },
    trafficAheadS: 45, switches: [],
  },
  {
    // Down the narrow lane with the parked motorbikes.
    id: 'alley-afternoon-heavy-rain', environmentId: 'alley',
    conditions: { timeOfDay: 'afternoon', weather: 'heavy-rain' },
    vehicleId: 'cuv', cameraMode: 'driver', startAt: { x: 12.35, z: -6.2, yawRad: 0 },
    trafficAheadS: 21,
    switches: ['toggle-headlights', 'toggle-wipers'],
  },
  {
    // In the lane, a car waiting behind with its headlights on.
    id: 'park-daybreak-fog', environmentId: 'park', conditions: { timeOfDay: 'daybreak', weather: 'fog' },
    vehicleId: 'sedan', cameraMode: 'chase', startAt: { x: 21, z: -1.25, yawRad: Math.PI / 2 },
    trafficAheadS: 55,
    switches: ['toggle-headlights'],
  },
  {
    // On the open roof, the houses across the street in view.
    id: 'car-park-sunset-light-rain', environmentId: 'carpark',
    conditions: { timeOfDay: 'sunset', weather: 'light-rain' },
    vehicleId: 'cuv', cameraMode: 'driver', startAt: { x: 9.7, y: 5.6, z: 0, yawRad: Math.PI },
    trafficAheadS: 19,
    switches: ['toggle-headlights', 'toggle-wipers'],
  },
  // The slowest of all: stopped across both lanes near the street's south end, the whole street ahead
  // and the traffic queued behind, in the mirrors. The same since version 3.
  {
    id: 'one-way-night-storm', environmentId: 'roadside', conditions: { timeOfDay: 'night', weather: 'storm' },
    vehicleId: 'sedan', cameraMode: 'chase', startAt: { x: -1.15, z: 28, yawRad: 0 },
    // The third car comes 15 s into the traffic, 1 s after the measurement begins: the laptop stopped there (#195).
    trafficAheadS: 9,
    switches: ['toggle-headlights', 'toggle-wipers', 'toggle-hazard'],
  },
];

/** Every picture and line a driver can switch on. The car stands in R, which brings on the reversing camera. */
export function workloadSettings(cameraMode: CameraMode): SettingsSaveV1 {
  return {
    ...createDefaultGraphicsSettings(DEFAULT_GRAPHICS_CAPABILITIES),
    version: 1, volume: 0, muted: true, driverFovDeg: 60, cameraMode, overhead: true,
    reversingCamera: true, trajectory: true, inputSource: 'keyboard',
  };
}

export const REFERENCE_MACHINE = {
  cpu: 'AMD Ryzen 7 7800X3D (8 cores / 16 threads)',
  gpu: 'AMD Radeon RX 7700 XT (12 GB dedicated VRAM)',
  ram: '32 GB dual-channel DDR5-5600',
  storage: 'NVMe SSD, at least 10 GB free',
  os: 'Windows 11 64-bit',
  browsers: 'Current stable Chrome or Edge, hardware acceleration enabled',
  display: '2560x1440 at 60 Hz, browser zoom 100%',
} as const;

export interface MachineMetadata {
  readonly cpu: string;
  readonly gpu: string;
  readonly ram: string;
  readonly os: string;
  readonly driver: string;
  readonly browser: string;
  readonly refreshHz: number;
  readonly zoom100Confirmed: boolean;
}
interface Size {
  readonly width: number;
  readonly height: number;
}
export interface EnvironmentInfo {
  readonly userAgent: string;
  readonly viewport: Size;
  /** As the browser gives it, which is not always in the same pixels as the viewport. */
  readonly screen: Size;
  /** The browser window, tabs and address bar included, in the units of the screen. */
  readonly window: Size;
  /** Whether the browser says the page is full screen. */
  readonly fullScreen: boolean;
  readonly devicePixelRatio: number;
  readonly renderer: { readonly vendor: string; readonly renderer: string } | null;
}
export interface CaseOutcome {
  readonly caseId: string;
  readonly result: MeasurementResult;
  readonly drawingBuffer: Size | null;
}
export interface InvalidAttempt {
  readonly caseId: string;
  readonly reason: string;
}

export type MeasuredVerdict = 'pass' | 'fail' | 'incomplete' | 'other-drawing-size' | 'ineligible-test-only';
interface Criterion {
  readonly limit: number;
  readonly actual: number | null;
  readonly pass: boolean | null;
}
export interface CaseReport {
  readonly id: string;
  readonly environmentId: BenchmarkCase['environmentId'];
  readonly timeOfDay: Conditions['timeOfDay'];
  readonly weather: Conditions['weather'];
  readonly startAt: BenchmarkCase['startAt'];
  readonly trafficAheadS: number;
  readonly switches: BenchmarkCase['switches'];
  readonly vehicleId: VehicleId;
  readonly cameraMode: CameraMode;
  readonly status: 'complete' | 'invalid';
  readonly invalidReason: string | null;
  readonly drawingBuffer: Size | null;
  readonly verdictEligible: boolean;
  readonly verdict: boolean | null;
  readonly criteria: { readonly p95Ms: Criterion; readonly meanFps: Criterion; readonly lossS: Criterion };
  /** Above 60 Hz only, and without a limit: how many frames were in time for the screen's next refresh. */
  readonly screenFrames: (FramesInTime & { readonly refreshHz: number }) | null;
  readonly metrics: {
    readonly intervalCount: number;
    readonly elapsedMs: number | null;
    readonly measuredStartMs: number | null;
    readonly measuredEndMs: number | null;
    readonly p50Ms: number | null;
    readonly p95Ms: number | null;
    readonly p99Ms: number | null;
    readonly maxMs: number | null;
    readonly meanFps: number | null;
    readonly catchUpLossS: number;
    readonly clampLossS: number;
    readonly totalLossS: number;
  } | null;
  readonly samples: {
    readonly completedAtMs: number[];
    readonly intervalMs: number[];
    readonly elapsedS: number[];
    readonly droppedTimeS: number[];
    readonly clampedTimeS: number[];
  } | null;
}
export interface BenchmarkReport {
  readonly schemaVersion: typeof REPORT_SCHEMA_VERSION;
  readonly workloadVersion: typeof WORKLOAD_VERSION;
  readonly generatedAt: string;
  readonly buildRevision: string;
  readonly timing: MeasurementTiming;
  readonly workload: {
    readonly gear: 'P';
    readonly parkingBrake: true;
    readonly settings: Omit<SettingsSaveV1, 'cameraMode'>;
    readonly note: string;
  };
  readonly targets: {
    readonly drawingBuffer: typeof TARGET_DRAWING_BUFFER;
    readonly p95MaxMs: number;
    readonly meanFpsMin: number;
    readonly totalLossS: 0;
  };
  readonly referenceMachine: typeof REFERENCE_MACHINE;
  readonly actualMachine: MachineMetadata;
  readonly browser: { readonly userAgent: string };
  readonly renderer: {
    readonly available: boolean;
    readonly vendor: string | null;
    readonly renderer: string | null;
  };
  readonly display: {
    readonly viewport: Size;
    readonly screen: Size;
    readonly window: Size;
    readonly fullScreen: boolean;
    readonly devicePixelRatio: number;
  };
  /** A faster screen asks for more frames a second, which is more work: never compare the two kinds. */
  readonly refresh: {
    readonly hz: number;
    readonly kind: 'at-60-hz' | 'above-60-hz';
    readonly note: string | null;
  };
  readonly suite: {
    readonly status: 'complete' | 'incomplete';
    readonly completeCases: number;
    readonly requiredCases: number;
    readonly measuredVerdict: MeasuredVerdict;
  };
  readonly referenceEvidence: 'not-assessed';
  readonly cases: CaseReport[];
  readonly invalidAttempts: readonly InvalidAttempt[];
  readonly disclaimer: string;
}

export function validateMachine(
  raw: Record<string, string>,
  zoomConfirmed: boolean,
  options: { readonly allowNonReference?: boolean } = {},
): {
  readonly machine: MachineMetadata | null; readonly errors: string[];
} {
  const allowNonReference = options.allowNonReference ?? false;
  const text = (key: string) => (raw[key] ?? '').trim();
  const errors: string[] = [];
  const labels: [string, string][] = [
    ['cpu', 'CPU'], ['gpu', 'GPU'], ['ram', 'RAM'], ['os', 'Hệ điều hành (kèm bản dựng)'],
    ['driver', 'Phiên bản driver GPU'], ['browser', 'Trình duyệt và phiên bản'],
  ];
  for (const [key, label] of labels) {
    if (!allowNonReference && !text(key)) errors.push(`Thiếu thông tin: ${label}.`);
  }
  const refreshText = text('refresh');
  const refreshHz = refreshText === '' ? 0 : Number(refreshText);
  if ((!allowNonReference && refreshText === '') || !Number.isFinite(refreshHz)) {
    errors.push('Thiếu tần số quét thực tế (Hz).');
  } else if (refreshText !== '' && refreshHz <= 0) {
    errors.push('Tần số quét thực tế phải là số dương.');
  } else if (!allowNonReference && isSlowScreen(refreshHz)) {
    errors.push(`Màn hình ở ${refreshText} Hz nên không đo: mục tiêu là ít nhất ${TARGET_MEAN_FPS} khung hình mỗi giây, ` +
      `màn hình dưới ${MIN_REFRESH_HZ} Hz không hiện kịp. Hãy chọn ${MIN_REFRESH_HZ} Hz trở lên trong cài đặt màn hình.`);
  }
  if (!allowNonReference && !zoomConfirmed) {
    errors.push('Hãy xác nhận trình duyệt đang ở mức thu phóng 100%.');
  }
  if (errors.length > 0) return { machine: null, errors };
  return {
    machine: {
      cpu: text('cpu'), gpu: text('gpu'), ram: text('ram'), os: text('os'), driver: text('driver'),
      browser: text('browser'), refreshHz, zoom100Confirmed: zoomConfirmed,
    },
    errors,
  };
}

/** The browser rounds the page to whole CSS pixels, which an odd scale turns into a pixel or two. */
export const nearSize = (a: Size, b: Size | null): boolean =>
  b !== null && Math.abs(a.width - b.width) <= 2 && Math.abs(a.height - b.height) <= 2;

export const isTargetSize = (drawn: Size | null): boolean => nearSize(TARGET_DRAWING_BUFFER, drawn);

function caseReport(
  definition: BenchmarkCase, outcome: CaseOutcome, testOnly: boolean, refreshHz: number,
): CaseReport {
  const { result } = outcome;
  const complete = result.phase === 'complete';
  const eligible = !testOnly && (outcome.drawingBuffer === null || isTargetSize(outcome.drawingBuffer));
  const verdict = complete && eligible ? result.verdict : null;
  const criterion = (limit: number, actual: number | null, pass: (v: number) => boolean): Criterion => ({
    limit, actual: complete ? actual : null,
    pass: complete && !testOnly && actual !== null ? pass(actual) : null,
  });
  return {
    id: definition.id,
    environmentId: definition.environmentId,
    timeOfDay: definition.conditions.timeOfDay,
    weather: definition.conditions.weather,
    startAt: definition.startAt,
    trafficAheadS: definition.trafficAheadS,
    switches: definition.switches,
    vehicleId: definition.vehicleId,
    cameraMode: definition.cameraMode,
    status: complete ? 'complete' : 'invalid',
    invalidReason: complete ? null : result.invalidReason ?? 'Phép đo chưa hoàn tất',
    drawingBuffer: outcome.drawingBuffer,
    verdictEligible: eligible,
    verdict,
    criteria: {
      p95Ms: criterion(TARGET_P95_MS, result.p95Ms, (v) => v <= TARGET_P95_MS),
      meanFps: criterion(TARGET_MEAN_FPS, result.meanFps, (v) => v >= TARGET_MEAN_FPS),
      lossS: criterion(0, result.totalLossS, (v) => v === 0),
    },
    screenFrames: complete && isFastScreen(refreshHz)
      ? { refreshHz, ...framesInTime(result.samples.map((s) => s.intervalMs), refreshHz) } : null,
    metrics: complete ? {
      intervalCount: result.intervalCount,
      elapsedMs: result.elapsedMs,
      measuredStartMs: result.measuredStartMs,
      measuredEndMs: result.measuredEndMs,
      p50Ms: result.p50Ms, p95Ms: result.p95Ms, p99Ms: result.p99Ms, maxMs: result.maxMs,
      meanFps: result.meanFps,
      catchUpLossS: result.catchUpLossS, clampLossS: result.clampLossS, totalLossS: result.totalLossS,
    } : null,
    samples: complete ? {
      completedAtMs: result.samples.map((s) => s.completedAtMs),
      intervalMs: result.samples.map((s) => s.intervalMs),
      elapsedS: result.samples.map((s) => s.elapsedS),
      droppedTimeS: result.samples.map((s) => s.droppedTimeS),
      clampedTimeS: result.samples.map((s) => s.clampedTimeS),
    } : null,
  };
}

export function buildReport(input: {
  readonly machine: MachineMetadata;
  readonly environment: EnvironmentInfo;
  readonly buildRevision: string;
  readonly timing: MeasurementTiming;
  readonly generatedAt: string;
  readonly outcomes: readonly CaseOutcome[];
  readonly invalidAttempts: readonly InvalidAttempt[];
}): BenchmarkReport {
  const { refreshHz } = input.machine;
  const cases = BENCHMARK_CASES.flatMap((definition) => {
    const outcome = input.outcomes.find((o) => o.caseId === definition.id);
    return outcome ? [caseReport(definition, outcome, input.timing.testOnly, refreshHz)] : [];
  });
  const completeCases = cases.filter((c) => c.status === 'complete').length;
  const complete = completeCases === BENCHMARK_CASES.length;
  let measuredVerdict: MeasuredVerdict;
  if (input.timing.testOnly) measuredVerdict = 'ineligible-test-only';
  else if (!complete) measuredVerdict = 'incomplete';
  else if (!cases.every((c) => isTargetSize(c.drawingBuffer))) measuredVerdict = 'other-drawing-size';
  else measuredVerdict = cases.every((c) => c.verdict === true) ? 'pass' : 'fail';
  const { cameraMode: _camera, ...sharedSettings } = workloadSettings('driver');
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    workloadVersion: WORKLOAD_VERSION,
    generatedAt: input.generatedAt,
    buildRevision: input.buildRevision,
    timing: { ...input.timing },
    workload: {
      gear: 'P', parkingBrake: true, settings: sharedSettings,
      note: 'Stationary views with traffic, one on each map, at a place that takes long to draw; not a ' +
        'proven worst-case view. Audio muted. Version 7 measures the busiest 10 seconds of each ' +
        'case, not 60, with the car wet from the start where it rains. No case can be compared with a ' +
        'version before 7.',
    },
    targets: {
      drawingBuffer: TARGET_DRAWING_BUFFER, p95MaxMs: TARGET_P95_MS, meanFpsMin: TARGET_MEAN_FPS, totalLossS: 0,
    },
    referenceMachine: REFERENCE_MACHINE,
    actualMachine: { ...input.machine },
    browser: { userAgent: input.environment.userAgent },
    renderer: input.environment.renderer
      ? { available: true, ...input.environment.renderer }
      : { available: false, vendor: null, renderer: null },
    display: {
      viewport: { ...input.environment.viewport },
      screen: { ...input.environment.screen },
      window: { ...input.environment.window },
      fullScreen: input.environment.fullScreen,
      devicePixelRatio: input.environment.devicePixelRatio,
    },
    refresh: isFastScreen(refreshHz) ? {
      hz: refreshHz, kind: 'above-60-hz',
      note: `Measured at ${refreshHz} Hz. The limits are those for ${MIN_REFRESH_HZ} Hz, but the computer had more ` +
        'frames a second to draw: compare this report only with others made at the same refresh rate.',
    } : { hz: refreshHz, kind: 'at-60-hz', note: null },
    suite: {
      status: complete ? 'complete' : 'incomplete',
      completeCases,
      requiredCases: BENCHMARK_CASES.length,
      measuredVerdict,
    },
    referenceEvidence: 'not-assessed',
    cases,
    invalidAttempts: input.invalidAttempts.slice(-MAX_INVALID_ATTEMPTS),
    disclaimer: 'Delivered-frame and physics-loss measurements only; not GPU profiling. ' +
      'The machine fields, typed or filled in by the page, are unverified and do not confer reference-hardware validation.',
  };
}
