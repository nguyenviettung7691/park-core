import type { StoragePort } from './persistence';

const KEY = 'park-core.computer.v1';
/** The boxes of the benchmark page about the computer (#219). */
export const DETAIL_KEYS = ['cpu', 'gpu', 'ram', 'os', 'driver', 'browser', 'refresh'] as const;
export type DetailKey = typeof DETAIL_KEYS[number];
const MAX_LENGTH = 200;

export interface SavedDetail {
  readonly text: string;
  /** What the browser said about this detail when it was saved; missing when it said nothing. */
  readonly said?: string;
}
export type SavedDetails = Readonly<Partial<Record<DetailKey, SavedDetail>>>;

/** What was entered about this computer the last time. It stays in this browser. */
export interface ComputerDetails {
  read(): SavedDetails;
  /** Replaces the details that are given and keeps the others; says whether that was saved. */
  save(details: SavedDetails): boolean;
}

export function createComputerDetails(getStorage: () => StoragePort | null): ComputerDetails {
  function read(): SavedDetails {
    try { return parse(getStorage()?.getItem(KEY) ?? null); }
    catch { return {}; }
  }
  return {
    read,
    save(details) {
      try {
        const storage = getStorage();
        if (!storage) return false;
        storage.setItem(KEY, JSON.stringify({ version: 1, details: { ...read(), ...details } }));
        return true;
      } catch { return false; }
    },
  };
}

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= MAX_LENGTH;

/** An unreadable record counts as empty; the next one replaces it. */
function parse(raw: string | null): SavedDetails {
  const record = JSON.parse(raw ?? 'null') as { version?: unknown; details?: Partial<Record<string, unknown>> | null } | null;
  if (record?.version !== 1 || typeof record.details !== 'object' || record.details === null) return {};
  const { details } = record;
  return Object.fromEntries(DETAIL_KEYS.flatMap((key) => {
    const { text, said } = (details[key] ?? {}) as { text?: unknown; said?: unknown };
    return isText(text) ? [[key, isText(said) ? { text, said } : { text }]] : [];
  }));
}
