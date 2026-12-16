import type { StageId } from '../contracts';

/** Every lesson, in path order. The one list the menu, progress and history read. */
export const STAGE_IDS: readonly StageId[] = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9] as const);

/** The final lesson on the path. */
export const LAST_STAGE_ID: StageId = STAGE_IDS[STAGE_IDS.length - 1]!;

/** Old lesson numbers (saves and history before the renumbering) to the current ids. */
export const LEGACY_STAGE_MAP: Readonly<Record<1 | 2 | 3 | 4 | 5, StageId>> =
  Object.freeze({ 1: 1, 2: 2, 3: 4, 4: 6, 5: 9 });

export function isStageId(value: unknown): value is StageId {
  return (STAGE_IDS as readonly unknown[]).includes(value);
}

/** The lesson after `id` on the path, or null after the last one or for an unknown id. */
export function nextStageId(id: StageId): StageId | null {
  const index = STAGE_IDS.indexOf(id);
  return index < 0 ? null : STAGE_IDS[index + 1] ?? null;
}
