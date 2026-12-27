import { expect, it } from 'vitest';
import { createGraphicsOfferRecord } from './graphics-offer';
import type { StoragePort } from './persistence';

const key = 'park-core.graphics-offer.v1';
function memory(seed?: string) {
  const data = new Map<string, string>(seed === undefined ? [] : [[key, seed]]);
  const storage: StoragePort = {
    getItem: (name) => data.get(name) ?? null,
    setItem: (name, value) => { data.set(name, value); },
    removeItem: (name) => { data.delete(name); },
  };
  return { data, storage };
}

it('has asked nothing at first', () => {
  const record = createGraphicsOfferRecord(() => memory().storage);
  expect(record.mayOffer('balanced')).toBe(true);
  expect(record.mayOffer('performance')).toBe(true);
});

it('remembers a no for every level, also in the next visit', () => {
  const { storage } = memory();
  expect(createGraphicsOfferRecord(() => storage).decline()).toBe(true);
  const next = createGraphicsOfferRecord(() => storage);
  expect(next.mayOffer('balanced')).toBe(false);
  expect(next.mayOffer('performance')).toBe(false);
});

it('after a yes it may offer the next level, once, and not the same one again', () => {
  const { storage } = memory();
  expect(createGraphicsOfferRecord(() => storage).accept('balanced')).toBe(true);
  const next = createGraphicsOfferRecord(() => storage);
  expect(next.mayOffer('balanced')).toBe(false);
  expect(next.mayOffer('performance')).toBe(true);
  next.accept('performance');
  expect(createGraphicsOfferRecord(() => storage).mayOffer('performance')).toBe(false);
});

it.each(['{', 'null', '{"version":2,"answered":"balanced"}', '{"version":1,"answered":"high"}'])(
  'takes an unreadable record as no answer, and replaces it with the next one: %s', (seed) => {
    const { data, storage } = memory(seed);
    const record = createGraphicsOfferRecord(() => storage);
    expect(record.mayOffer('balanced')).toBe(true);
    expect(data.get(key)).toBe(seed);
    expect(record.decline()).toBe(true);
    expect(createGraphicsOfferRecord(() => storage).mayOffer('balanced')).toBe(false);
  },
);

it.each(['missing', 'getter', 'read', 'write'] as const)(
  'remembers the answer until the app is closed when storage is unavailable, and says so: %s', (failure) => {
    const { storage } = memory();
    const denied = () => { throw new Error('denied'); };
    if (failure === 'read') storage.getItem = denied;
    if (failure === 'write') storage.setItem = denied;
    const record = createGraphicsOfferRecord(failure === 'missing' ? () => null
      : failure === 'getter' ? denied : () => storage);
    expect(record.mayOffer('balanced')).toBe(true);
    expect(record.decline()).toBe(false);
    expect(record.mayOffer('balanced')).toBe(false);
    expect(record.mayOffer('performance')).toBe(false);
  },
);
