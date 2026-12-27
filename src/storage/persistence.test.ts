import { describe, expect, it } from 'vitest';
import type { ControllerCalibration, ProgressSave, StageId } from '../contracts';
import type { SettingsSaveV1 } from '../runtime-types';
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { createPersistence, recordStageSuccess, unlockedStages } from './persistence';

const initial: ProgressSave = {
  version: 2,
  completedStages: [],
  lastVehicle: 'sedan',
  lastFreeDriveMap: 'garage',
  lastTimeOfDay: 'noon',
  lastWeather: 'clear',
  lastWorldElements: { pedestrians: true, cars: true, obstacles: true },
};

const initialSettings: SettingsSaveV1 = {
  version: 1,
  volume: 0.5,
  muted: false,
  driverFovDeg: 60,
  cameraMode: 'driver',
  overhead: false,
  trajectory: false,
  inputSource: 'keyboard',
  resolutionScale: 1,
  preset: 'high',
  frameRateCap: 'display',
  antialias: true,
  mirrorQuality: 'high',
  overheadQuality: 'high',
};

const calibration: ControllerCalibration = {
  version: 3,
  deviceId: 'wheel-a',
  steeringAxis: 0,
  steeringLeft: -1,
  steeringCenter: 0,
  steeringRight: 1,
  throttle: { kind: 'button', index: 7, released: 0, pressed: 1 },
  brake: { kind: 'button', index: 6, released: 0, pressed: 1 },
  reverseButton: 4,
  driveButton: 5,
};

const keys = {
  progress: 'park-core.progress.v1',
  settings: 'park-core.settings.v1',
  calibration: 'park-core.calibration.v1',
} as const;

function memoryStorage(entries: readonly (readonly [string, string])[] = []) {
  const data = new Map(entries);
  return {
    data,
    getItem(key: string) { return data.get(key) ?? null; },
    setItem(key: string, value: string) { data.set(key, value); },
    removeItem(key: string) { data.delete(key); },
  };
}

describe('sequential stage progression', () => {
  it.each(['sedan', 'cuv'] as const)('starts with Stage 1 unlocked for %s', (lastVehicle) => {
    expect(unlockedStages({ ...initial, lastVehicle })).toEqual([1]);
  });

  it('unlocked = completed + first not-completed', () => {
    expect(unlockedStages(initial)).toEqual([1]);
    expect(unlockedStages({ ...initial, completedStages: [1, 2] })).toEqual([1, 2, 3]);
    expect(unlockedStages({ ...initial, completedStages: [1, 2, 3] })).toEqual([1, 2, 3, 4]);
    expect(unlockedStages({ ...initial, completedStages: [1, 2, 3, 4] })).toEqual([1, 2, 3, 4, 5]);
    expect(unlockedStages({ ...initial, completedStages: [1, 2, 3, 4, 5] })).toEqual([1, 2, 3, 4, 5, 6]);
    expect(unlockedStages({ ...initial, completedStages: [1, 2, 3, 4, 5, 6] }))
      .toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(unlockedStages({ ...initial, completedStages: [1, 2, 3, 4, 5, 6, 7] }))
      .toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(unlockedStages({ ...initial, completedStages: [1, 2, 3, 4, 5, 6, 7, 8] }))
      .toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(unlockedStages({ ...initial, completedStages: [1, 4] })).toEqual([1, 2, 4]);
    expect(unlockedStages({ ...initial, completedStages: [1, 2, 3, 4, 5, 6, 7, 8, 9] }))
      .toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('recordStageSuccess on a locked lesson is a no-op; on the open one appends in STAGE_IDS order', () => {
    const locked = recordStageSuccess({ ...initial, completedStages: [1, 4] }, 9);
    expect(locked.completedStages).toEqual([1, 4]);
    const open = recordStageSuccess({ ...initial, completedStages: [1, 4] }, 2);
    expect(open.completedStages).toEqual([1, 2, 4]);
  });

  it('records only the next unlocked stage and makes repeated success idempotent', () => {
    const skipped = recordStageSuccess(initial, 4);
    expect(skipped.completedStages).toEqual([]);
    const first = recordStageSuccess(initial, 1);
    const second = recordStageSuccess(first, 2);
    const repeated = recordStageSuccess(second, 2);
    expect(second.completedStages).toEqual([1, 2] satisfies readonly StageId[]);
    expect(repeated).toEqual(second);
  });

  it('rejects a stage ID outside the fixed progression', () => {
    expect(() => recordStageSuccess(initial, 10 as StageId)).toThrow(RangeError);
  });
});

describe('progress save version 2', () => {
  const rest = { lastVehicle: 'cuv', lastFreeDriveMap: 'park' };
  function load(save: unknown) {
    const storage = memoryStorage();
    storage.setItem(keys.progress, JSON.stringify(save));
    return createPersistence(() => storage).snapshot();
  }

  it('converts a version 1 save: [1, 2, 3] -> [1, 2, 4], other fields kept', () => {
    const snapshot = load({ version: 1, completedStages: [1, 2, 3], ...rest });
    expect(snapshot.progress).toMatchObject({ version: 2, completedStages: [1, 2, 4], ...rest });
    expect(snapshot.recordStatus.progress).toBe('persistent');
  });

  it('converts a version 1 save: [1..5] -> [1, 2, 4, 6, 9]', () => {
    expect(load({ version: 1, completedStages: [1, 2, 3, 4, 5], ...rest }).progress.completedStages)
      .toEqual([1, 2, 4, 6, 9]);
  });

  it('a version 1 save that was invalid under v1 rules (gaps, unknown ids, duplicates) loads as default', () => {
    for (const completedStages of [[1, 3], [2], [1, 1], [1, 2, 3, 4, 5, 6], [4, 6]]) {
      const snapshot = load({ version: 1, completedStages, ...rest });
      expect(snapshot.progress.completedStages).toEqual([]);
      expect(snapshot.recordStatus.progress).toBe('reset-required');
    }
  });

  it('a version 2 save is not remapped: [4] stays [4]', () => {
    expect(load({ version: 2, completedStages: [4], ...rest }).progress.completedStages)
      .toEqual([4]);
  });

  it('a version 2 save with unsorted ids loads sorted: [4, 1] -> [1, 4]', () => {
    expect(load({ version: 2, completedStages: [4, 1], ...rest }).progress.completedStages)
      .toEqual([1, 4]);
  });

  it('version 2 rejects unknown ids and duplicates, accepts gaps', () => {
    expect(load({ version: 2, completedStages: [1, 4, 9], ...rest }).progress.completedStages)
      .toEqual([1, 4, 9]);
    for (const completedStages of [[10], [1, 1], [0]]) {
      expect(load({ version: 2, completedStages, ...rest }).recordStatus.progress)
        .toBe('reset-required');
    }
  });

  it('a version 2 save [1, 2, 3, 4] unlocks lesson 5', () => {
    const { progress } = load({ version: 2, completedStages: [1, 2, 3, 4], ...rest });
    expect(progress.completedStages).toEqual([1, 2, 3, 4]);
    expect(load({ version: 2, completedStages: [5], ...rest }).recordStatus.progress).toBe('persistent');
    expect(unlockedStages(progress)).toEqual([1, 2, 3, 4, 5]);
  });

  it('a version 2 save [1, 2, 3, 4, 5, 6] unlocks lesson 7', () => {
    const { progress } = load({ version: 2, completedStages: [1, 2, 3, 4, 5, 6], ...rest });
    expect(progress.completedStages).toEqual([1, 2, 3, 4, 5, 6]);
    expect(load({ version: 2, completedStages: [7], ...rest }).recordStatus.progress).toBe('persistent');
    expect(unlockedStages(progress)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('a version 2 save [1, 2, 3, 4, 5, 6, 7] unlocks lesson 8; [1 ... 8] unlocks 9', () => {
    const { progress } = load({ version: 2, completedStages: [1, 2, 3, 4, 5, 6, 7], ...rest });
    expect(progress.completedStages).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(load({ version: 2, completedStages: [8], ...rest }).recordStatus.progress).toBe('persistent');
    expect(unlockedStages(progress)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const done = load({ version: 2, completedStages: [1, 2, 3, 4, 5, 6, 7, 8], ...rest }).progress;
    expect(unlockedStages(done)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('a version 2 save from the seven-lesson path [1 ... 6, 9] unlocks 7, keeps 8 locked and 9 completed', () => {
    const { progress } = load({ version: 2, completedStages: [1, 2, 3, 4, 5, 6, 9], ...rest });
    expect(progress.completedStages).toEqual([1, 2, 3, 4, 5, 6, 9]);
    const unlocked = unlockedStages(progress);
    expect(unlocked).toEqual([1, 2, 3, 4, 5, 6, 7, 9]);
    expect(unlocked).not.toContain(8);
    // Lesson 9 stays completed and open to replay; replaying it records nothing new.
    expect(recordStageSuccess(progress, 9).completedStages).toEqual([1, 2, 3, 4, 5, 6, 9]);
  });

  it('a version 2 save [1, 2, 4] unlocks lesson 3, the first unfinished one', () => {
    const { progress } = load({ version: 2, completedStages: [1, 2, 4], ...rest });
    expect(progress.completedStages).toEqual([1, 2, 4]);
    expect(unlockedStages(progress)).toEqual([1, 2, 3, 4]);
  });

  it('saving writes version 2', () => {
    const storage = memoryStorage();
    createPersistence(() => storage).saveProgress({ ...initial, completedStages: [1, 2, 4] });
    expect(JSON.parse(storage.getItem(keys.progress) ?? '')).toMatchObject({
      version: 2, completedStages: [1, 2, 4],
    });
  });

  it('a converted save loaded again is not remapped a second time', () => {
    const storage = memoryStorage();
    storage.setItem(keys.progress, JSON.stringify({ version: 1, completedStages: [1, 2, 3], ...rest }));
    const store = createPersistence(() => storage);
    store.saveProgress(store.snapshot().progress);
    expect(createPersistence(() => storage).snapshot().progress.completedStages).toEqual([1, 2, 4]);
  });
});

describe('versioned persistence', () => {
  it('defaults the free-drive map for older saves without resetting progress', () => {
    const storage = memoryStorage();
    storage.setItem(keys.progress, JSON.stringify({ version: 1, completedStages: [1, 2], lastVehicle: 'cuv' }));
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.progress).toEqual({
      version: 2, completedStages: [1, 2], lastVehicle: 'cuv', lastFreeDriveMap: 'garage',
      lastTimeOfDay: 'noon', lastWeather: 'clear', lastWorldElements: DEFAULT_WORLD_ELEMENTS,
    });
    expect(snapshot.recordStatus.progress).toBe('persistent');
  });

  it('defaults conditions for saves without them or with an unknown weather', () => {
    for (const extra of [{}, { lastWeather: 'snow', lastTimeOfDay: 'noon' }]) {
      const storage = memoryStorage();
      storage.setItem(keys.progress, JSON.stringify({
        version: 1, completedStages: [], lastVehicle: 'sedan', lastFreeDriveMap: 'garage', ...extra,
      }));
      expect(createPersistence(() => storage).snapshot().progress).toMatchObject({
        lastTimeOfDay: 'noon', lastWeather: 'clear',
      });
    }
  });

  it('round-trips a valid conditions pair', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);
    store.saveProgress({ ...initial, lastTimeOfDay: 'sunset', lastWeather: 'storm' });
    expect(createPersistence(() => storage).snapshot().progress).toMatchObject({
      lastTimeOfDay: 'sunset', lastWeather: 'storm',
    });
  });

  it('defaults world elements for old or malformed saves and keeps progress', () => {
    for (const extra of [{}, { lastWorldElements: { pedestrians: 1 } }, { lastWorldElements: 'x' }]) {
      const storage = memoryStorage();
      storage.setItem(keys.progress, JSON.stringify({
        version: 1, completedStages: [1], lastVehicle: 'cuv', ...extra,
      }));
      expect(createPersistence(() => storage).snapshot().progress).toMatchObject({
        completedStages: [1], lastVehicle: 'cuv', lastWorldElements: DEFAULT_WORLD_ELEMENTS,
      });
    }
  });

  it('drops unknown keys from stored world elements', () => {
    const storage = memoryStorage();
    storage.setItem(keys.progress, JSON.stringify({
      version: 1, completedStages: [], lastVehicle: 'cuv',
      lastWorldElements: { pedestrians: false, cars: true, obstacles: true, extra: 1 },
    }));
    expect(createPersistence(() => storage).snapshot().progress.lastWorldElements).toStrictEqual({
      pedestrians: false, cars: true, obstacles: true,
    });
  });

  it('round-trips world elements', () => {
    const storage = memoryStorage();
    const elements = { pedestrians: false, cars: true, obstacles: false };
    createPersistence(() => storage).saveProgress({ ...initial, lastWorldElements: elements });
    expect(createPersistence(() => storage).snapshot().progress.lastWorldElements).toEqual(elements);
  });

  it('falls back to Garage for an unknown free-drive map and keeps stages', () => {
    const storage = memoryStorage();
    storage.setItem(keys.progress, JSON.stringify({
      version: 1, completedStages: [1, 2], lastVehicle: 'cuv', lastFreeDriveMap: 'mall',
    }));
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.progress).toMatchObject({ completedStages: [1, 2], lastFreeDriveMap: 'garage' });
    expect(snapshot.recordStatus.progress).toBe('persistent');
  });

  it('keeps the free-drive map when a stage success is recorded', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);
    store.saveProgress({ ...initial, lastFreeDriveMap: 'park' });
    store.recordConfirmedStageSuccess(1);
    expect(createPersistence(() => storage).snapshot().progress).toEqual({
      ...initial, completedStages: [1], lastFreeDriveMap: 'park',
    });
  });

  it('round-trips the chosen free-drive map', () => {
    const storage = memoryStorage();
    const progress: ProgressSave = { ...initial, lastFreeDriveMap: 'park' };
    expect(createPersistence(() => storage).saveProgress(progress).status).toBe('persistent');
    expect(createPersistence(() => storage).snapshot().progress).toEqual(progress);
  });

  it('round-trips the multi-storey car park as the free-drive map', () => {
    const storage = memoryStorage();
    const progress: ProgressSave = { ...initial, lastFreeDriveMap: 'carpark' };
    expect(createPersistence(() => storage).saveProgress(progress).status).toBe('persistent');
    expect(createPersistence(() => storage).snapshot().progress).toEqual(progress);
  });

  it('uses documented defaults for missing records and persists explicit changes', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);
    const changedProgress: ProgressSave = {
      version: 2, completedStages: [1], lastVehicle: 'cuv', lastFreeDriveMap: 'garage',
      lastTimeOfDay: 'noon', lastWeather: 'clear', lastWorldElements: DEFAULT_WORLD_ELEMENTS,
    };
    const changedSettings = { ...initialSettings, volume: 0.75, cameraMode: 'chase' as const };

    expect(store.snapshot()).toMatchObject({
      progress: initial,
      settings: initialSettings,
      calibrations: [],
      recordStatus: { progress: 'persistent', settings: 'persistent', calibration: 'persistent' },
    });
    expect(store.saveProgress(changedProgress).status).toBe('persistent');
    expect(store.saveSettings(changedSettings).status).toBe('persistent');
    expect(store.saveCalibrations([calibration]).status).toBe('persistent');

    const reopened = createPersistence(() => storage).snapshot();
    expect(reopened.progress).toEqual(changedProgress);
    expect(reopened.settings).toEqual(changedSettings);
    expect(reopened.calibrations).toEqual([calibration]);
  });

  it('round-trips look fields and upgrades stored v1 entries', () => {
    const storage = memoryStorage();
    const look: ControllerCalibration = { ...calibration, lookLeftButton: 8, lookRightButton: 9,
      lookBackButton: 10, recenterButton: 11, lookStick: { xAxis: 2, yAxis: 3 } };
    const store = createPersistence(() => storage);
    store.saveCalibrations([look]);
    expect(JSON.parse(storage.getItem(keys.calibration)!)).toMatchObject({
      version: 1, entries: [{ version: 3 }] });
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.calibrations).toEqual([look]);
    expect(store.snapshot().calibrations[0]!.lookStick).not.toBe(look.lookStick);

    const legacy = memoryStorage();
    legacy.setItem(keys.calibration, JSON.stringify({ version: 1, entries: [{ ...calibration, version: 1 }] }));
    expect(createPersistence(() => legacy).snapshot().calibrations).toEqual([calibration]);
  });

  it.each([
    ['malformed JSON', 'progress', keys.progress, '{'],
    ['unsupported progress version', 'progress', keys.progress,
      JSON.stringify({ ...initial, version: 3 })],
    ['unknown and duplicate stage IDs', 'progress', keys.progress,
      JSON.stringify({ ...initial, completedStages: [1, 1, 3] })],
    ['a version 1 save with non-contiguous completed stages', 'progress', keys.progress,
      JSON.stringify({ ...initial, version: 1, completedStages: [1, 4] })],
    ['invalid vehicle ID', 'progress', keys.progress,
      JSON.stringify({ ...initial, lastVehicle: 'truck' })],
    ['unsupported settings version', 'settings', keys.settings,
      JSON.stringify({ ...initialSettings, version: 2 })],
    ['invalid settings fields', 'settings', keys.settings,
      JSON.stringify({ ...initialSettings, volume: 2 })],
    ['an out-of-range driving volume', 'settings', keys.settings,
      JSON.stringify({ ...initialSettings, drivingVolume: 2 })],
    ['an out-of-range rumble intensity', 'settings', keys.settings,
      JSON.stringify({ ...initialSettings, rumbleIntensity: 1.5 })],
    ['a non-boolean rumble switch', 'settings', keys.settings,
      JSON.stringify({ ...initialSettings, rumbleEnabled: 'yes' })],
    ['a non-boolean sensors switch', 'settings', keys.settings,
      JSON.stringify({ ...initialSettings, sensors: 'x' })],
    ['a non-boolean steering cues switch', 'settings', keys.settings,
      JSON.stringify({ ...initialSettings, steeringCues: 1 })],
    ['a non-boolean reversing camera switch', 'settings', keys.settings,
      JSON.stringify({ ...initialSettings, reversingCamera: 1 })],
    ['unsupported calibration version', 'calibration', keys.calibration,
      JSON.stringify({ version: 2, entries: [calibration] })],
    ['invalid calibration entry', 'calibration', keys.calibration,
      JSON.stringify({ version: 1, entries: [{ ...calibration, steeringAxis: 64 }] })],
    ['duplicate calibration devices', 'calibration', keys.calibration,
      JSON.stringify({ version: 1, entries: [calibration, calibration] })],
  ] as const)('preserves %s as reset-required', (_name, record, key, raw) => {
    const storage = memoryStorage([[key, raw]]);
    const snapshot = createPersistence(() => storage).snapshot();

    expect(snapshot.recordStatus[record]).toBe('reset-required');
    expect(storage.getItem(key)).toBe(raw);
  });

  it('does not overwrite a corrupt record when another session save occurs', () => {
    const raw = '{broken progress';
    const storage = memoryStorage([[keys.progress, raw]]);
    const store = createPersistence(() => storage);

    const result = store.saveProgress({ ...initial, completedStages: [1] });

    expect(result.status).toBe('reset-required');
    expect(store.snapshot().progress.completedStages).toEqual([1]);
    expect(storage.getItem(keys.progress)).toBe(raw);
  });

  it('records only confirmed next-stage successes through the progress record', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);

    expect(store.recordConfirmedStageSuccess(2).status).toBe('persistent');
    expect(store.snapshot().progress.completedStages).toEqual([]);
    expect(store.recordConfirmedStageSuccess(1).status).toBe('persistent');
    expect(store.snapshot().progress.completedStages).toEqual([1]);
    expect(JSON.parse(storage.getItem(keys.progress)!).completedStages).toEqual([1]);
  });

  it('resets only the explicitly confirmed record and then permits its writes', () => {
    const progressRaw = '{broken progress';
    const settingsRaw = JSON.stringify(initialSettings);
    const storage = memoryStorage([[keys.progress, progressRaw], [keys.settings, settingsRaw]]);
    const store = createPersistence(() => storage);

    expect(store.resetRecord('progress').status).toBe('persistent');
    expect(storage.getItem(keys.progress)).toBeNull();
    expect(storage.getItem(keys.settings)).toBe(settingsRaw);
    expect(store.snapshot().recordStatus.progress).toBe('persistent');
    expect(store.saveProgress({ ...initial, completedStages: [1] }).status).toBe('persistent');
  });

  it('keeps an in-memory session and reports unavailable storage', () => {
    const store = createPersistence(() => { throw new Error('storage blocked'); });
    const result = store.saveSettings({ ...initialSettings, muted: true });

    expect(store.snapshot().settings.muted).toBe(true);
    expect(result.status).toBe('session-only');
    expect(store.snapshot().recordStatus).toEqual({
      progress: 'session-only', settings: 'session-only', calibration: 'session-only',
    });
  });

  it('keeps a failed write in memory without reporting persistence', () => {
    const storage = {
      ...memoryStorage(),
      setItem() { throw new Error('quota exceeded'); },
    };
    const store = createPersistence(() => storage);
    const settings = { ...initialSettings, muted: true };

    const result = store.saveSettings(settings);

    expect(result.status).toBe('session-only');
    expect(store.snapshot().settings).toEqual(settings);
  });

  it('rejects invalid writes instead of persisting an invalid versioned record', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);

    expect(() => store.saveSettings({ ...initialSettings, driverFovDeg: 90 }))
      .toThrow(RangeError);
    expect(() => store.saveCalibrations([{ ...calibration, steeringAxis: 64 }]))
      .toThrow(RangeError);
    expect(storage.data.size).toBe(0);
  });
});

describe('mirror adjustments in settings', () => {
  it('round-trips mirror adjustments per vehicle', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);
    const mirrorAdjustments = {
      sedan: { rear: { yawDeg: 1, pitchDeg: -2 }, left: { yawDeg: -4, pitchDeg: 0 },
        right: { yawDeg: 0, pitchDeg: 3 } },
    };
    expect(store.saveSettings({ ...initialSettings, mirrorAdjustments }).status).toBe('persistent');
    expect(createPersistence(() => storage).snapshot().settings.mirrorAdjustments)
      .toEqual(mirrorAdjustments);
  });

  it('loads older saves without mirror adjustments unchanged', () => {
    const storage = memoryStorage([[keys.settings, JSON.stringify(initialSettings)]]);
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.recordStatus.settings).toBe('persistent');
    expect(snapshot.settings).toEqual(initialSettings);
    expect(snapshot.settings.mirrorAdjustments).toBeUndefined();
  });

  it('clamps or zeroes malformed entries without rejecting the record', () => {
    const raw = { ...initialSettings, volume: 0.3, mirrorAdjustments: {
      sedan: { rear: { yawDeg: 'x', pitchDeg: 90 }, left: { yawDeg: -40, pitchDeg: null },
        right: 7 },
      truck: { rear: { yawDeg: 1, pitchDeg: 1 } },
      cuv: 'broken',
    } };
    const storage = memoryStorage([[keys.settings, JSON.stringify(raw)]]);
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.recordStatus.settings).toBe('persistent');
    expect(snapshot.settings.volume).toBe(0.3);
    expect(snapshot.settings.mirrorAdjustments).toEqual({
      sedan: { rear: { yawDeg: 0, pitchDeg: 12 }, left: { yawDeg: -12, pitchDeg: 0 },
        right: { yawDeg: 0, pitchDeg: 0 } },
    });
  });
});

describe('driving sounds volume in settings', () => {
  it('loads older saves without a driving volume unchanged', () => {
    const storage = memoryStorage([[keys.settings, JSON.stringify(initialSettings)]]);
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.recordStatus.settings).toBe('persistent');
    expect(snapshot.settings).toEqual(initialSettings);
    expect(snapshot.settings.drivingVolume).toBeUndefined();
  });

  it('round-trips the driving volume', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);
    store.saveSettings({ ...initialSettings, drivingVolume: 0.25 });
    const reloaded = createPersistence(() => storage).snapshot();
    expect(reloaded.recordStatus.settings).toBe('persistent');
    expect(reloaded.settings.drivingVolume).toBe(0.25);
  });

  it('rejects an out-of-range driving volume write', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);
    expect(() => store.saveSettings({ ...initialSettings, drivingVolume: -0.1 })).toThrow(RangeError);
  });
});

describe('controller rumble in settings', () => {
  it('loads older saves without rumble fields unchanged', () => {
    const storage = memoryStorage([[keys.settings, JSON.stringify(initialSettings)]]);
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.recordStatus.settings).toBe('persistent');
    expect(snapshot.settings.rumbleEnabled).toBeUndefined();
    expect(snapshot.settings.rumbleIntensity).toBeUndefined();
  });

  it('round-trips the rumble switch and intensity', () => {
    const storage = memoryStorage();
    createPersistence(() => storage).saveSettings({ ...initialSettings, rumbleEnabled: false, rumbleIntensity: 0.25 });
    const reloaded = createPersistence(() => storage).snapshot();
    expect(reloaded.recordStatus.settings).toBe('persistent');
    expect(reloaded.settings.rumbleEnabled).toBe(false);
    expect(reloaded.settings.rumbleIntensity).toBe(0.25);
  });

  it.each([
    ['above range', { rumbleIntensity: 1.5 }],
    ['below range', { rumbleIntensity: -0.1 }],
    ['not finite', { rumbleIntensity: Number.NaN }],
    ['non-boolean switch', { rumbleEnabled: 'yes' as unknown as boolean }],
  ])('rejects a rumble setting %s', (_name, patch) => {
    const store = createPersistence(() => memoryStorage());
    expect(() => store.saveSettings({ ...initialSettings, ...patch })).toThrow(RangeError);
  });
});

describe('sensors switch in settings', () => {
  it('loads older saves without it as absent (sensors on)', () => {
    const storage = memoryStorage([[keys.settings, JSON.stringify(initialSettings)]]);
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.recordStatus.settings).toBe('persistent');
    expect(snapshot.settings.sensors).toBeUndefined();
  });

  it('round-trips sensors off', () => {
    const storage = memoryStorage();
    createPersistence(() => storage).saveSettings({ ...initialSettings, sensors: false });
    expect(createPersistence(() => storage).snapshot().settings.sensors).toBe(false);
  });
});

describe('steering cues switch in settings (#140)', () => {
  it('loads older saves without it as absent (cues on)', () => {
    const storage = memoryStorage([[keys.settings, JSON.stringify(initialSettings)]]);
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.recordStatus.settings).toBe('persistent');
    expect(snapshot.settings.steeringCues).toBeUndefined();
  });

  it('round-trips cues off', () => {
    const storage = memoryStorage();
    createPersistence(() => storage).saveSettings({ ...initialSettings, steeringCues: false });
    expect(createPersistence(() => storage).snapshot().settings.steeringCues).toBe(false);
  });
});

describe('reversing camera switch in settings (#164)', () => {
  it('loads older saves without it as absent (camera off)', () => {
    const storage = memoryStorage([[keys.settings, JSON.stringify(initialSettings)]]);
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.recordStatus.settings).toBe('persistent');
    expect(snapshot.settings.reversingCamera).toBeUndefined();
  });

  it('round-trips the camera on', () => {
    const storage = memoryStorage();
    createPersistence(() => storage).saveSettings({ ...initialSettings, reversingCamera: true });
    expect(createPersistence(() => storage).snapshot().settings.reversingCamera).toBe(true);
  });
});

describe('seat positions in settings', () => {
  it('round-trips seat positions per vehicle', () => {
    const storage = memoryStorage();
    const store = createPersistence(() => storage);
    const seatPositions = { sedan: { foreAftCm: 4, heightCm: -2 }, cuv: { foreAftCm: -10, heightCm: 5 } };
    expect(store.saveSettings({ ...initialSettings, seatPositions }).status).toBe('persistent');
    expect(createPersistence(() => storage).snapshot().settings.seatPositions).toEqual(seatPositions);
  });

  it('loads older saves without seat positions unchanged', () => {
    const storage = memoryStorage([[keys.settings, JSON.stringify(initialSettings)]]);
    const snapshot = createPersistence(() => storage).snapshot();
    expect(snapshot.settings).toEqual(initialSettings);
    expect(snapshot.settings.seatPositions).toBeUndefined();
  });

  it('keeps the rest of the settings when seatPositions is malformed', () => {
    for (const bad of ['broken', 7, [1], { sedan: 'x', truck: { foreAftCm: 1, heightCm: 1 } }]) {
      const raw = { ...initialSettings, volume: 0.3, seatPositions: bad };
      const storage = memoryStorage([[keys.settings, JSON.stringify(raw)]]);
      const snapshot = createPersistence(() => storage).snapshot();
      expect(snapshot.recordStatus.settings).toBe('persistent');
      expect(snapshot.settings.volume).toBe(0.3);
      expect(snapshot.settings.seatPositions).toBeUndefined();
    }
  });

  it('clamps and rounds out-of-range entries', () => {
    const raw = { ...initialSettings, seatPositions: { sedan: { foreAftCm: 99, heightCm: -99 },
      cuv: { foreAftCm: 'x', heightCm: 2.4 } } };
    const storage = memoryStorage([[keys.settings, JSON.stringify(raw)]]);
    expect(createPersistence(() => storage).snapshot().settings.seatPositions).toEqual({
      sedan: { foreAftCm: 10, heightCm: -3 }, cuv: { foreAftCm: 0, heightCm: 2 },
    });
  });
});
