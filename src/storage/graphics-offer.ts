import type { LowerGraphicsPreset } from '../views/graphics-settings';
import type { StoragePort } from './persistence';

const KEY = 'park-core.graphics-offer.v1';
/** From the first level that is offered to the last. */
const LEVELS: readonly LowerGraphicsPreset[] = ['balanced', 'performance'];

/** What the learner answered when offered lower graphics (#174). `accept` and `decline` say whether it was saved. */
export interface GraphicsOfferRecord {
  /** Each level is offered once, and a no ends all offers. */
  mayOffer(level: LowerGraphicsPreset): boolean;
  accept(level: LowerGraphicsPreset): boolean;
  decline(): boolean;
}

export function createGraphicsOfferRecord(getStorage: () => StoragePort | null): GraphicsOfferRecord {
  let storage: StoragePort | null = null;
  /** Levels up to this one have had their answer. */
  let answered = -1;
  try {
    storage = getStorage();
    const raw = storage?.getItem(KEY);
    if (raw) answered = parse(raw);
  } catch {
    storage = null;
  }
  function save(level: LowerGraphicsPreset): boolean {
    answered = LEVELS.indexOf(level);
    if (!storage) return false;
    try {
      storage.setItem(KEY, JSON.stringify({ version: 1, answered: level }));
      return true;
    } catch { return false; }
  }
  return {
    mayOffer: (level) => LEVELS.indexOf(level) > answered,
    accept: save,
    decline: () => save('performance'),
  };
}

/** An unreadable record counts as no answer; the next answer replaces it. */
function parse(raw: string): number {
  try {
    const value = JSON.parse(raw) as { version?: unknown; answered?: unknown } | null;
    return value?.version === 1 ? LEVELS.findIndex((level) => level === value.answered) : -1;
  } catch { return -1; }
}
