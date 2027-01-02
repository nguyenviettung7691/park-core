import type {
  ControllerCalibration, EnvironmentId, ProgressSave, StageId, VehicleId,
} from '../contracts';
import { validateCalibration } from '../input/calibration';
import {
  createDefaultGraphicsSettings, DEFAULT_GRAPHICS_CAPABILITIES, parseGraphicsSettings,
} from '../views/graphics-settings';
import { LEGACY_STAGE_MAP, STAGE_IDS, isStageId } from '../lessons/stage-ids';
import { isEnvironmentId } from '../world/environments';
import { isTimeOfDay, isWeather } from '../world/weather/conditions';
import { DEFAULT_WORLD_ELEMENTS, isWorldElements } from '../world/world-elements';
import { parseSavedMirrorAdjustments } from '../views/mirror-adjust';
import { parseSavedSeatPositions } from '../views/seat-position';
import type {
  PersistenceRecord, PersistenceResult, PersistenceSnapshot, RecordStatus, SettingsSaveV1,
} from '../runtime-types';

const RECORDS: readonly PersistenceRecord[] = ['progress', 'settings', 'calibration'];
const KEYS: Readonly<Record<PersistenceRecord, string>> = {
  progress: 'park-core.progress.v1',
  settings: 'park-core.settings.v1',
  calibration: 'park-core.calibration.v1',
};
const DEFAULT_PROGRESS: ProgressSave = {
  version: 2, completedStages: [], lastVehicle: 'sedan', lastFreeDriveMap: 'garage',
  lastTimeOfDay: 'noon', lastWeather: 'clear',
  lastWorldElements: DEFAULT_WORLD_ELEMENTS,
};
export const DEFAULT_DRIVER_FOV_DEG = 60;
const DEFAULT_SETTINGS: SettingsSaveV1 = {
  version: 1,
  volume: 0.5,
  muted: false,
  driverFovDeg: DEFAULT_DRIVER_FOV_DEG,
  cameraMode: 'driver',
  overhead: false,
  trajectory: false,
  inputSource: 'keyboard',
  ...createDefaultGraphicsSettings(DEFAULT_GRAPHICS_CAPABILITIES),
};

export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PersistenceStore {
  snapshot(): PersistenceSnapshot;
  saveProgress(value: ProgressSave): PersistenceResult;
  saveSettings(value: SettingsSaveV1): PersistenceResult;
  saveCalibrations(value: readonly ControllerCalibration[]): PersistenceResult;
  recordConfirmedStageSuccess(stageId: StageId): PersistenceResult;
  resetRecord(record: PersistenceRecord): PersistenceResult;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isVehicleId(value: unknown): value is VehicleId {
  return value === 'sedan' || value === 'cuv';
}

/** Version 1 saves: completions were a contiguous 1…n run of the old lesson numbers 1–5. */
function parseLegacyCompletedStages(value: unknown): StageId[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((id, index) => id === index + 1 && id in LEGACY_STAGE_MAP)) return null;
  return value.map((id) => LEGACY_STAGE_MAP[id as keyof typeof LEGACY_STAGE_MAP]);
}

/** Version 2 saves: any set of known lesson ids, no duplicates, gaps allowed. */
function parseCompletedStages(value: unknown): StageId[] | null {
  if (!Array.isArray(value) || !value.every(isStageId)) return null;
  if (new Set(value).size !== value.length) return null;
  return [...value].sort((a, b) => STAGE_IDS.indexOf(a) - STAGE_IDS.indexOf(b));
}

function validateProgress(value: unknown): ProgressSave | null {
  if (!isObject(value) || !isVehicleId(value.lastVehicle)) return null;
  let completedStages: StageId[] | null;
  if (value.version === 1) completedStages = parseLegacyCompletedStages(value.completedStages);
  else if (value.version === 2) completedStages = parseCompletedStages(value.completedStages);
  else return null;
  if (!completedStages) return null;
  return {
    version: 2,
    completedStages,
    lastVehicle: value.lastVehicle,
    lastFreeDriveMap: isEnvironmentId(value.lastFreeDriveMap) ? value.lastFreeDriveMap : 'garage',
    lastTimeOfDay: isTimeOfDay(value.lastTimeOfDay) ? value.lastTimeOfDay : 'noon',
    lastWeather: isWeather(value.lastWeather) ? value.lastWeather : 'clear',
    lastWorldElements: isWorldElements(value.lastWorldElements)
      ? {
        pedestrians: value.lastWorldElements.pedestrians,
        cars: value.lastWorldElements.cars,
        obstacles: value.lastWorldElements.obstacles,
      }
      : DEFAULT_WORLD_ELEMENTS,
  };
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function validateSettings(value: unknown): SettingsSaveV1 | null {
  if (!isObject(value) || value.version !== 1 ||
      !isFiniteInRange(value.volume, 0, 1) ||
      typeof value.muted !== 'boolean' ||
      (value.drivingVolume !== undefined && !isFiniteInRange(value.drivingVolume, 0, 1)) ||
      (value.rumbleEnabled !== undefined && typeof value.rumbleEnabled !== 'boolean') ||
      (value.sensors !== undefined && typeof value.sensors !== 'boolean') ||
      (value.steeringCues !== undefined && typeof value.steeringCues !== 'boolean') ||
      (value.reversingCamera !== undefined && typeof value.reversingCamera !== 'boolean') ||
      (value.rumbleIntensity !== undefined && !isFiniteInRange(value.rumbleIntensity, 0, 1)) ||
      typeof value.driverFovDeg !== 'number' || !Number.isInteger(value.driverFovDeg) ||
      value.driverFovDeg < 50 || value.driverFovDeg > 80 ||
      (value.cameraMode !== 'driver' && value.cameraMode !== 'chase') ||
      typeof value.overhead !== 'boolean' || typeof value.trajectory !== 'boolean' ||
      (value.inputSource !== 'keyboard' && value.inputSource !== 'gamepad')) return null;
  const graphics = parseGraphicsSettings(value, DEFAULT_GRAPHICS_CAPABILITIES);
  const mirrorAdjustments = parseSavedMirrorAdjustments(value.mirrorAdjustments, ['sedan', 'cuv']);
  const seatPositions = parseSavedSeatPositions(value.seatPositions, ['sedan', 'cuv']);
  return {
    version: 1,
    volume: value.volume,
    muted: value.muted,
    ...(value.drivingVolume !== undefined ? { drivingVolume: value.drivingVolume } : {}),
    ...(value.rumbleEnabled !== undefined ? { rumbleEnabled: value.rumbleEnabled } : {}),
    ...(value.sensors !== undefined ? { sensors: value.sensors } : {}),
    ...(value.steeringCues !== undefined ? { steeringCues: value.steeringCues } : {}),
    ...(value.rumbleIntensity !== undefined ? { rumbleIntensity: value.rumbleIntensity } : {}),
    driverFovDeg: value.driverFovDeg,
    cameraMode: value.cameraMode,
    overhead: value.overhead,
    ...(value.reversingCamera !== undefined ? { reversingCamera: value.reversingCamera } : {}),
    trajectory: value.trajectory,
    inputSource: value.inputSource,
    ...graphics,
    ...(mirrorAdjustments ? { mirrorAdjustments } : {}),
    ...(seatPositions ? { seatPositions } : {}),
  };
}

function validateCalibrations(value: unknown): readonly ControllerCalibration[] | null {
  if (!isObject(value) || value.version !== 1 || !Array.isArray(value.entries)) return null;
  const entries: ControllerCalibration[] = [];
  const deviceIds = new Set<string>();
  for (const candidate of value.entries) {
    const calibration = validateCalibration(candidate);
    if (!calibration || deviceIds.has(calibration.deviceId)) return null;
    deviceIds.add(calibration.deviceId);
    entries.push(calibration);
  }
  return entries;
}

function isPersistenceRecord(value: unknown): value is PersistenceRecord {
  return value === 'progress' || value === 'settings' || value === 'calibration';
}

function copyCalibration(value: ControllerCalibration): ControllerCalibration {
  return {
    ...value,
    throttle: { ...value.throttle },
    brake: { ...value.brake },
    ...(value.lookStick ? { lookStick: { ...value.lookStick } } : {}),
  };
}

/** Every completed lesson plus the first lesson on the path not yet completed. */
export function unlockedStages(progress: ProgressSave): readonly StageId[] {
  const completed = new Set(progress.completedStages);
  let openFound = false;
  return STAGE_IDS.filter((stageId) => {
    if (completed.has(stageId)) return true;
    if (openFound) return false;
    openFound = true;
    return true;
  });
}

export function recordStageSuccess(
  progress: ProgressSave, stageId: StageId,
): ProgressSave {
  if (!isStageId(stageId)) throw new RangeError(`Unknown stage ID: ${stageId}`);
  if (!unlockedStages(progress).includes(stageId) || progress.completedStages.includes(stageId)) {
    return progress;
  }
  return {
    ...progress,
    completedStages: STAGE_IDS.filter(
      (id) => id === stageId || progress.completedStages.includes(id)),
  };
}

export function createPersistence(getStorage: () => StoragePort | null): PersistenceStore {
  let storage: StoragePort | null = null;
  try {
    storage = getStorage();
  } catch {
    storage = null;
  }
  let progress: ProgressSave = { ...DEFAULT_PROGRESS };
  let settings = { ...DEFAULT_SETTINGS };
  let calibrations: readonly ControllerCalibration[] = [];
  const recordStatus: Record<PersistenceRecord, RecordStatus> = {
    progress: storage ? 'persistent' : 'session-only',
    settings: storage ? 'persistent' : 'session-only',
    calibration: storage ? 'persistent' : 'session-only',
  };

  function markUnavailable() {
    for (const record of RECORDS) {
      if (recordStatus[record] !== 'reset-required') recordStatus[record] = 'session-only';
    }
  }

  function read(record: PersistenceRecord) {
    if (!storage) return;
    let raw: string | null;
    try {
      raw = storage.getItem(KEYS[record]);
    } catch {
      storage = null;
      markUnavailable();
      return;
    }
    if (raw === null) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      recordStatus[record] = 'reset-required';
      return;
    }
    if (record === 'progress') {
      const value = validateProgress(parsed);
      if (value) progress = value;
      else recordStatus[record] = 'reset-required';
    } else if (record === 'settings') {
      const value = validateSettings(parsed);
      if (value) settings = value;
      else recordStatus[record] = 'reset-required';
    } else {
      const value = validateCalibrations(parsed);
      if (value) calibrations = value;
      else recordStatus[record] = 'reset-required';
    }
  }

  for (const record of RECORDS) read(record);

  function result(record: PersistenceRecord): PersistenceResult {
    return { record, status: recordStatus[record] };
  }

  function save<T>(
    record: PersistenceRecord, value: T, json: string, updateMemory: (value: T) => void,
  ): PersistenceResult {
    updateMemory(value);
    if (recordStatus[record] === 'reset-required') return result(record);
    if (!storage) {
      recordStatus[record] = 'session-only';
      return result(record);
    }
    try {
      storage.setItem(KEYS[record], json);
      recordStatus[record] = 'persistent';
    } catch {
      recordStatus[record] = 'session-only';
    }
    return result(record);
  }

  function saveProgress(value: ProgressSave): PersistenceResult {
    const valid = validateProgress(value);
    if (!valid) throw new RangeError('Invalid progress record');
    return save('progress', valid, JSON.stringify(valid), (next) => { progress = next; });
  }

  function saveSettings(value: SettingsSaveV1): PersistenceResult {
    const valid = validateSettings(value);
    if (!valid) throw new RangeError('Invalid settings record');
    return save('settings', valid, JSON.stringify(valid), (next) => { settings = next; });
  }

  function saveCalibrations(value: readonly ControllerCalibration[]): PersistenceResult {
    const valid = validateCalibrations({ version: 1, entries: value });
    if (!valid) throw new RangeError('Invalid calibration record');
    return save('calibration', valid, JSON.stringify({ version: 1, entries: valid }),
      (next) => { calibrations = next; });
  }

  function resetRecord(record: PersistenceRecord): PersistenceResult {
    if (!isPersistenceRecord(record)) throw new RangeError(`Unknown persistence record: ${record}`);
    const previousStatus = recordStatus[record];
    if (storage) {
      try {
        storage.removeItem(KEYS[record]);
      } catch {
        if (previousStatus !== 'reset-required') recordStatus[record] = 'session-only';
        return result(record);
      }
    }
    if (record === 'progress') progress = { ...DEFAULT_PROGRESS };
    else if (record === 'settings') settings = { ...DEFAULT_SETTINGS };
    else calibrations = [];
    recordStatus[record] = storage
      ? 'persistent' : previousStatus === 'reset-required' ? 'reset-required' : 'session-only';
    return result(record);
  }

  return {
    snapshot() {
      return {
        progress: { ...progress, completedStages: [...progress.completedStages] },
        settings: { ...settings },
        calibrations: calibrations.map(copyCalibration),
        recordStatus: { ...recordStatus },
      };
    },
    saveProgress,
    saveSettings,
    saveCalibrations,
    recordConfirmedStageSuccess(stageId) {
      const next = recordStageSuccess(progress, stageId);
      return next === progress
        ? result('progress')
        : saveProgress(next);
    },
    resetRecord,
  };
}
