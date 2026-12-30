import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import type { AttemptPath, AttemptSummary, CompletedAttemptRecord } from '../contracts';
import { createAttemptHistoryStore } from './attempt-history';

const DATABASE = 'park-core.attempt-history';

const summary: AttemptSummary = {
  stageId: 1,
  vehicleId: 'sedan',
  outcome: 'success',
  failureReason: null,
  obstacleId: null,
  elapsedSimulationS: 2,
  closestSampledClearanceM: null,
  peakSpeedMps: 0,
  directionChanges: 0,
  curbTouches: 0,
  nearMisses: [],
  observations: [],
  acknowledgedStepIds: [],
  usedAids: ['360', 'reversing-camera'],
};

function createStore(
  factory: IDBFactory | null = new IDBFactory(),
  ids: readonly string[] = ['attempt-1'],
  dates: readonly string[] = ['2026-11-04T10:00:00.000Z'],
) {
  let idIndex = 0;
  let dateIndex = 0;
  return createAttemptHistoryStore(
    factory,
    () => new Date(dates[dateIndex++] ?? dates.at(-1)!),
    () => ids[idIndex++] ?? ids.at(-1)!,
  );
}

function openDatabase(factory: IDBFactory, version = 1): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, version);
    request.onupgradeneeded = () => {
      if (version > 1) return;
      const store = request.result.createObjectStore('attempts', { keyPath: 'id' });
      store.createIndex('completedAt', 'completedAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Database open failed'));
  });
}

function readRecords(database: IDBDatabase): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('attempts', 'readonly');
    const request = transaction.objectStore('attempts').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Read failed'));
  });
}

async function seedRecord(factory: IDBFactory, record: unknown): Promise<void> {
  const database = await openDatabase(factory);
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('attempts', 'readwrite');
    transaction.objectStore('attempts').put(record);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Seed failed'));
  });
  database.close();
}

/** Seeds a database at version 2 (the shape before lesson renumbering). */
async function seedV2Records(factory: IDBFactory, records: unknown[]): Promise<void> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(DATABASE, 2);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('attempts', { keyPath: 'id' });
      store.createIndex('completedAt', 'completedAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Database open failed'));
  });
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('attempts', 'readwrite');
    for (const record of records) transaction.objectStore('attempts').put(record);
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Seed failed'));
  });
  database.close();
}

afterEach(() => vi.restoreAllMocks());

const { curbTouches: _omitted, nearMisses: _omittedMisses, observations: _o0, ...v1Summary } = summary;
const { nearMisses: _omittedNearMisses, observations: _o1, ...preNearMissSummary } = summary;
const { observations: _o2, ...preObservationSummary } = summary;

describe('completed attempt history', () => {
  describe('the way of the car (#205)', () => {
    const path: AttemptPath = {
      bay: [290, -500, 125, 350, -900], moments: [0, 0, 900, 0, 2, 0, -20, 5, 7, -1, -21, 0], place: [9, -1, 859],
    };

    it('is saved with the attempt and read back', async () => {
      const factory = new IDBFactory();
      const { record, status } = await createStore(factory).append({ ...summary, path });
      expect(status).toBe('persistent');
      expect(record.summary.path).toEqual(path);
      expect((await createStore(factory).list()).records).toEqual([record]);
    });

    it('may lack a place, and is absent from attempts saved before', async () => {
      const factory = new IDBFactory();
      const older = { id: 'old', completedAt: '2026-11-04T10:00:00.000Z', summary };
      await createStore(factory, ['new']).append({ ...summary, path: { ...path, place: null } });
      const database = await openDatabase(factory, 3);
      await new Promise<void>((resolve) => {
        const transaction = database.transaction('attempts', 'readwrite');
        transaction.objectStore('attempts').put(older);
        transaction.oncomplete = () => resolve();
      });
      database.close();
      const { records, status } = await createStore(factory).list();
      expect(status).toBe('persistent');
      expect(records.find(({ id }) => id === 'old')!.summary).toEqual(summary);
      expect(records.find(({ id }) => id === 'new')!.summary.path!.place).toBeNull();
    });

    it.each([
      ['no object', []],
      ['a missing field', { bay: path.bay, moments: path.moments }],
      ['an unknown field', { ...path, extra: 1 }],
      ['a bay without its heading', { ...path, bay: path.bay.slice(1) }],
      ['a bay without a width', { ...path, bay: [0, 0, 0, 350, 0] }],
      ['no moments', { ...path, moments: [] }],
      ['half a moment', { ...path, moments: path.moments.slice(1) }],
      ['more moments than are ever kept', { ...path, moments: Array.from({ length: 4 * 201 }, () => 0) }],
      ['a number that is not whole', { ...path, moments: [0, 0.5, 0, 0] }],
      ['time that runs back', { ...path, moments: [5, 0, 0, 0, -1, 0, 0, 0] }],
      ['a place without its time', { ...path, place: [1, 2] }],
    ])('is refused with %s', async (_, broken) => {
      await expect(createStore().append({ ...summary, path: broken as unknown as AttemptPath }))
        .rejects.toThrow(RangeError);
    });
  });

  it('migrates v1 records to v2 with curbTouches 0 and keeps them listed', async () => {
    const factory = new IDBFactory();
    const record = { id: 'old', completedAt: '2026-11-04T10:00:00.000Z', summary: v1Summary };
    await seedRecord(factory, record);

    const listed = await createStore(factory, ['new']).list();

    expect(listed.status).toBe('persistent');
    expect(listed.records).toEqual([{ ...record, summary: { ...v1Summary, curbTouches: 0, nearMisses: [], observations: [] } }]);
  });

  it('migrates v2 records to v3 by remapping stageId 3→4, 4→6, 5→9', async () => {
    const factory = new IDBFactory();
    await seedV2Records(factory, [1, 2, 3, 4, 5].map((stageId) => ({
      id: `old-${stageId}`,
      completedAt: `2026-11-04T10:00:0${stageId}.000Z`,
      summary: { ...summary, stageId },
    })));

    const listed = await createStore(factory, ['new']).list();

    expect(listed.status).toBe('persistent');
    const stageById = Object.fromEntries(listed.records.map((r) => [r.id, r.summary.stageId]));
    expect(stageById).toEqual({
      'old-1': 1, 'old-2': 2, 'old-3': 4, 'old-4': 6, 'old-5': 9,
    });
  });

  it('migrates a v1 database through v2 and v3', async () => {
    const factory = new IDBFactory();
    const record = { id: 'old', completedAt: '2026-11-04T10:00:00.000Z', summary: { ...v1Summary, stageId: 3 } };
    await seedRecord(factory, record);

    const listed = await createStore(factory, ['new']).list();

    expect(listed.status).toBe('persistent');
    expect(listed.records).toEqual([{
      ...record,
      summary: { ...v1Summary, stageId: 4, curbTouches: 0, nearMisses: [], observations: [] },
    }]);
  });

  it('leaves a record with an unknown legacy stageId untouched (it then fails validation as today)', async () => {
    const factory = new IDBFactory();
    await seedV2Records(factory, [
      { id: 'good', completedAt: '2026-11-04T10:00:00.000Z', summary: { ...summary, stageId: 3 } },
      { id: 'odd', completedAt: '2026-11-04T11:00:00.000Z', summary: { ...summary, stageId: 10 } },
    ]);

    const listed = await createStore(factory, ['new']).list();

    expect(listed.records.map((r) => [r.id, r.summary.stageId])).toEqual([['good', 4]]);
    expect(listed.status).toBe('reset-required');
    const database = await openDatabase(factory, 3);
    const raw = await readRecords(database) as { id: string; summary: { stageId: number } }[];
    database.close();
    expect(raw.find((r) => r.id === 'odd')?.summary.stageId).toBe(10);
  });

  it('loads a record without nearMisses as an empty list', async () => {
    const factory = new IDBFactory();
    await seedRecord(factory, { id: 'old', completedAt: '2026-11-04T10:00:00.000Z', summary: preNearMissSummary });
    const listed = await createStore(factory, ['new']).list();
    expect(listed.status).toBe('persistent');
    expect(listed.records[0]?.summary.nearMisses).toEqual([]);
  });

  it('round-trips valid nearMisses', async () => {
    const store = createStore(new IDBFactory(), ['misses']);
    const nearMisses = [{ actorId: 'ped-stage2-crossing', atS: 1.5 }, { actorId: 'car-stage3-behind', atS: 4 }];
    await store.append({ ...summary, nearMisses });
    expect((await store.list()).records[0]?.summary.nearMisses).toEqual(nearMisses);
  });

  it.each([
    [{ actorId: '', atS: 1 }],
    [{ actorId: 'ped-a', atS: -1 }],
    [{ actorId: 'ped-a', atS: Number.NaN }],
    [{ actorId: 'ped-a' }],
  ])('rejects the malformed near miss %j for that record only', async (bad) => {
    const factory = new IDBFactory();
    await seedRecord(factory, { id: 'good', completedAt: '2026-11-04T10:00:00.000Z', summary });
    await seedRecord(factory, {
      id: 'bad', completedAt: '2026-11-04T11:00:00.000Z',
      summary: { ...summary, nearMisses: [bad] },
    });
    const listed = await createStore(factory, ['new']).list();
    expect(listed.records.map((r) => r.id)).toEqual(['good']);
    expect(listed.status).toBe('reset-required');
  });

  it('loads records without observations as []', async () => {
    for (const legacy of [preNearMissSummary, preObservationSummary]) {
      const factory = new IDBFactory();
      await seedRecord(factory, { id: 'old', completedAt: '2026-11-04T10:00:00.000Z', summary: legacy });
      const listed = await createStore(factory, ['new']).list();
      expect(listed.status).toBe('persistent');
      expect(listed.records[0]?.summary.observations).toEqual([]);
    }
  });

  it('round-trips observations', async () => {
    const store = createStore(new IDBFactory(), ['obs']);
    const observations: AttemptSummary['observations'] = [
      { moment: 'reverse', atS: 1, side: null, performed: ['mirror-rear'], missed: ['mirror-left', 'mirror-right', 'rear-window'] },
      { moment: 'moving-off', atS: 2.5, side: 'left', performed: ['mirror-left', 'shoulder-left'], missed: [] },
    ];
    await store.append({ ...summary, observations });
    expect((await store.list()).records[0]?.summary.observations).toEqual(observations);
  });

  const okObs = { moment: 'moving-off', atS: 1, side: 'left', performed: ['mirror-left'], missed: [] };
  it.each([
    ['unknown moment', { ...okObs, moment: 'parking' }],
    ['unknown target', { ...okObs, performed: ['mirror-up'] }],
    ['duplicate target', { ...okObs, performed: ['mirror-left', 'mirror-left'] }],
    ['target in both lists', { ...okObs, missed: ['mirror-left'] }],
    ['null side on non-reverse', { ...okObs, side: null }],
    ['side on reverse', { ...okObs, moment: 'reverse', side: 'left' }],
    ['negative atS', { ...okObs, atS: -1 }],
  ])('rejects invalid observations: %s', async (_name, bad) => {
    const factory = new IDBFactory();
    await seedRecord(factory, { id: 'good', completedAt: '2026-11-04T10:00:00.000Z', summary });
    await seedRecord(factory, {
      id: 'bad', completedAt: '2026-11-04T11:00:00.000Z',
      summary: { ...summary, observations: [bad] },
    });
    const listed = await createStore(factory, ['new']).list();
    expect(listed.records.map((r) => r.id)).toEqual(['good']);
    expect(listed.status).toBe('reset-required');
  });

  it('accepts missed-observation failure reason', async () => {
    const store = createStore(new IDBFactory(), ['miss']);
    await store.append({ ...summary, outcome: 'fail', failureReason: 'missed-observation' });
    expect((await store.list()).records[0]?.summary.failureReason).toBe('missed-observation');
  });

  it('closes its connection on versionchange so a newer schema is not blocked', async () => {
    const factory = new IDBFactory();
    const opened: IDBDatabase[] = [];
    const open = factory.open.bind(factory);
    factory.open = (name: string, version?: number) => {
      const request = open(name, version);
      request.addEventListener('success', () => opened.push(request.result));
      return request;
    };
    await createStore(factory).list();
    const database = opened[0]!;
    expect(database.onversionchange).toBeTypeOf('function');
    const close = vi.spyOn(database, 'close');
    database.onversionchange!(new Event('versionchange') as IDBVersionChangeEvent);
    expect(close).toHaveBeenCalled();
  });

  it('accepts wheel-stop-mounted failures and records curb touches', async () => {
    const store = createStore(new IDBFactory(), ['mounted']);
    const result = await store.append({
      ...summary, outcome: 'fail', failureReason: 'wheel-stop-mounted',
      obstacleId: 'stage5-wheel-stop', curbTouches: 3,
    });
    expect(result.status).toBe('persistent');
    expect((await store.list()).records[0]?.summary)
      .toMatchObject({ failureReason: 'wheel-stop-mounted', curbTouches: 3 });
  });

  it.each([-1, 1.5, Number.NaN])('rejects curbTouches %s', async (curbTouches) => {
    await expect(createStore().append({ ...summary, curbTouches })).rejects.toThrow(RangeError);
  });

  it('persists independent records and lists them newest first', async () => {
    const factory = new IDBFactory();
    const store = createStore(factory, ['older', 'newer'], [
      '2026-11-04T10:00:00.000Z',
      '2026-11-04T11:00:00.000Z',
    ]);

    const first = await store.append(summary);
    const second = await store.append({ ...summary, stageId: 2 });
    const listed = await store.list();

    expect(first.status).toBe('persistent');
    expect(second.status).toBe('persistent');
    expect(listed.status).toBe('persistent');
    expect(listed.records.map(({ id }) => id)).toEqual(['newer', 'older']);
    expect(listed.records[0]?.summary.stageId).toBe(2);
  });

  it.each([
    ['unknown stage', { ...summary, stageId: 10 }],
    ['non-finite metric', { ...summary, peakSpeedMps: Number.NaN }],
    ['inconsistent success failure', { ...summary, failureReason: 'collision' }],
    ['unknown field', { ...summary, internal: true }],
  ])('rejects a summary with %s', async (_name, invalid) => {
    const store = createStore();

    await expect(store.append(invalid as unknown as AttemptSummary)).rejects.toThrow(RangeError);
    expect((await store.list()).records).toEqual([]);
  });

  it('rejects a generated duplicate ID instead of treating it as storage failure', async () => {
    const store = createStore(new IDBFactory(), ['duplicate', 'duplicate']);
    await store.append(summary);

    await expect(store.append({ ...summary, stageId: 2 }))
      .rejects.toThrow('Duplicate attempt ID');
    expect((await store.list()).status).toBe('persistent');
  });

  it('keeps completed attempts in memory when IndexedDB is unavailable', async () => {
    const store = createStore(null, ['memory-only']);

    const appended = await store.append(summary);
    const listed = await store.list();

    expect(appended.status).toBe('session-only');
    expect(listed.status).toBe('session-only');
    expect(listed.records).toEqual([{
      id: 'memory-only',
      completedAt: '2026-11-04T10:00:00.000Z',
      summary,
    } satisfies CompletedAttemptRecord]);
  });

  it('keeps a recap in memory when opening the history database fails', async () => {
    class OpenFailureFactory extends IDBFactory {
      override open(): IDBOpenDBRequest {
        throw new DOMException('IndexedDB is blocked', 'SecurityError');
      }
    }
    const store = createStore(new OpenFailureFactory(), ['blocked']);

    expect((await store.append(summary)).status).toBe('session-only');
    expect((await store.list()).records.map(({ id }) => id)).toEqual(['blocked']);
  });

  it('keeps a recap in memory when an IndexedDB transaction fails', async () => {
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => {
      throw new DOMException('Transaction is unavailable', 'InvalidStateError');
    });
    const store = createStore(new IDBFactory(), ['transaction-failure']);

    expect((await store.append(summary)).status).toBe('session-only');
    expect((await store.list()).records.map(({ id }) => id)).toEqual(['transaction-failure']);
  });

  it('keeps a recap in memory after a quota failure and preserves old records', async () => {
    const factory = new IDBFactory();
    const seed = createStore(factory, ['older']);
    await seed.append(summary);
    const append = vi.spyOn(IDBObjectStore.prototype, 'add')
      .mockImplementation(() => {
        throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
      });
    const store = createStore(factory, ['newer'], ['2026-11-04T11:00:00.000Z']);

    const result = await store.append({ ...summary, stageId: 2 });
    const listed = await store.list();

    expect(append).toHaveBeenCalledOnce();
    expect(result.status).toBe('session-only');
    expect(listed.status).toBe('session-only');
    expect(listed.records.map(({ id }) => id)).toEqual(['newer', 'older']);
  });

  it('blocks persisted appends when stored records are malformed and requires reset', async () => {
    const factory = new IDBFactory();
    const malformed = {
      id: 'corrupt',
      completedAt: 'not-a-date',
      summary: { ...summary, stageId: 99 },
    };
    await seedRecord(factory, malformed);
    const store = createStore(factory, ['new-memory']);

    expect((await store.list()).status).toBe('reset-required');
    const result = await store.append(summary);
    const records = await store.list();
    const database = await openDatabase(factory, 3);

    expect(result.status).toBe('reset-required');
    expect(records.status).toBe('reset-required');
    expect(records.records.map(({ id }) => id)).toEqual(['new-memory']);
    expect(await readRecords(database)).toEqual([malformed]);
    database.close();
  });

  it('requires reset when an existing database has an unsupported store schema', async () => {
    const factory = new IDBFactory();
    const request = factory.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('attempts', { keyPath: 'id' });
    };
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Database open failed'));
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('attempts', 'readwrite');
      transaction.objectStore('attempts').put({
        id: 'existing',
        completedAt: '2026-11-04T10:00:00.000Z',
        summary,
      });
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error('Seed failed'));
    });
    database.close();
    const store = createStore(factory, ['new-memory']);

    expect((await store.list()).status).toBe('reset-required');
    expect((await store.append(summary)).status).toBe('reset-required');
    const unchanged = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = factory.open(DATABASE);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error ?? new Error('Database open failed'));
    });
    expect(unchanged.objectStoreNames.contains('attempts')).toBe(true);
    expect(unchanged.transaction('attempts', 'readonly')
      .objectStore('attempts').indexNames.contains('completedAt')).toBe(false);
    expect(await readRecords(unchanged)).toEqual([{
      id: 'existing',
      completedAt: '2026-11-04T10:00:00.000Z',
      summary,
    }]);
    unchanged.close();
  });

  it('resets only the history database and clears its session-only fallback', async () => {
    const factory = new IDBFactory();
    const otherDatabase = factory.open('park-core.progress.v1', 1);
    otherDatabase.onupgradeneeded = () => {
      otherDatabase.result.createObjectStore('progress');
    };
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      otherDatabase.onsuccess = () => resolve(otherDatabase.result);
      otherDatabase.onerror = () => reject(otherDatabase.error ?? new Error('Open failed'));
    });
    database.close();
    const store = createStore(factory, ['history']);
    await store.append(summary);

    expect(await store.reset()).toBe('persistent');
    expect(await store.list()).toMatchObject({ status: 'persistent', records: [] });
    const reopenedOther = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open('park-core.progress.v1', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Open failed'));
    });
    expect(reopenedOther.objectStoreNames.contains('progress')).toBe(true);
    reopenedOther.close();

    const fallback = createStore(null, ['fallback']);
    await fallback.append(summary);
    expect(await fallback.reset()).toBe('session-only');
    expect(await fallback.list()).toMatchObject({ status: 'session-only', records: [] });
  });

  it('preserves session-only recaps when resetting the database fails', async () => {
    class ResetFailureFactory extends IDBFactory {
      override open(): IDBOpenDBRequest {
        throw new DOMException('IndexedDB is blocked', 'SecurityError');
      }

      override deleteDatabase(): IDBOpenDBRequest {
        throw new DOMException('IndexedDB is blocked', 'InvalidStateError');
      }
    }
    const store = createStore(new ResetFailureFactory(), ['fallback']);
    await store.append(summary);

    expect(await store.reset()).toBe('session-only');
    expect((await store.list()).records.map(({ id }) => id)).toEqual(['fallback']);
  });
});
