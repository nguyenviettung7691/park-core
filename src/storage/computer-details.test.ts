import { expect, it } from 'vitest';
import { createComputerDetails } from './computer-details';
import type { StoragePort } from './persistence';

const key = 'park-core.computer.v1';
function memory(seed?: string) {
  const data = new Map<string, string>(seed === undefined ? [] : [[key, seed]]);
  const storage: StoragePort = {
    getItem: (name) => data.get(name) ?? null,
    setItem: (name, value) => { data.set(name, value); },
    removeItem: (name) => { data.delete(name); },
  };
  return { data, storage };
}

it('gives back in the next visit what was saved, and what the browser said then', () => {
  const { storage } = memory();
  expect(createComputerDetails(() => storage).read()).toEqual({});
  const details = { cpu: { text: 'Ryzen 7 7800X3D' }, ram: { text: '32 GB DDR5', said: '32' } };
  expect(createComputerDetails(() => storage).save(details)).toBe(true);
  expect(createComputerDetails(() => storage).read()).toEqual(details);
});

it('replaces the details that are given and keeps the others', () => {
  const { storage } = memory();
  const record = createComputerDetails(() => storage);
  record.save({ cpu: { text: 'Old' }, driver: { text: '25.1' } });
  record.save({ cpu: { text: 'New' } });
  expect(record.read()).toEqual({ cpu: { text: 'New' }, driver: { text: '25.1' } });
});

it.each(['{', 'null', '[]', '{"version":2,"details":{"cpu":{"text":"x"}}}', '{"version":1}'])(
  'takes an unreadable record as empty, and replaces it with the next one: %s', (seed) => {
    const { data, storage } = memory(seed);
    const record = createComputerDetails(() => storage);
    expect(record.read()).toEqual({});
    expect(data.get(key)).toBe(seed);
    expect(record.save({ cpu: { text: 'New' } })).toBe(true);
    expect(record.read()).toEqual({ cpu: { text: 'New' } });
  },
);

it('leaves out what is not a detail of a computer', () => {
  const { storage } = memory(JSON.stringify({ version: 1, details: {
    cpu: { text: 'Kept', said: 5 }, gpu: { text: '' }, ram: 'text', os: { text: 'x'.repeat(201) }, other: { text: 'x' },
  } }));
  expect(createComputerDetails(() => storage).read()).toEqual({ cpu: { text: 'Kept' } });
});

it('does without storage that is missing or refuses', () => {
  const refuse = (): never => { throw new Error('denied'); };
  for (const getStorage of [() => null, refuse,
    () => ({ getItem: refuse, setItem: refuse, removeItem: refuse })]) {
    const record = createComputerDetails(getStorage);
    expect(record.read()).toEqual({});
    expect(record.save({ cpu: { text: 'New' } })).toBe(false);
  }
});
