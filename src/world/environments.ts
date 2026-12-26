import type { EnvironmentId, Vec3Data } from '../contracts';

/** Environments with a promoted GLB asset, in asset-generation order. */
export const PROMOTED_ENVIRONMENT_IDS: readonly EnvironmentId[] = ['roadside', 'garage', 'alley', 'two-way', 'park', 'carpark'];

// Menu position of every environment: a Record, so widening `EnvironmentId` without listing the
// new id here is a compile error.
const MENU_ORDER: Readonly<Record<EnvironmentId, number>> = {
  garage: 0, roadside: 1, alley: 2, 'two-way': 3, park: 4, carpark: 5,
};

/** Every environment, in menu order. */
export const ENVIRONMENT_IDS: readonly EnvironmentId[] = Object.freeze(
  (Object.keys(MENU_ORDER) as EnvironmentId[]).sort((a, b) => MENU_ORDER[a] - MENU_ORDER[b]));

export function isEnvironmentId(value: unknown): value is EnvironmentId {
  return typeof value === 'string' && (ENVIRONMENT_IDS as readonly string[]).includes(value);
}

export const environmentDimensions: Readonly<Record<EnvironmentId, Vec3Data>> = {
  garage: [52, 7, 84],
  roadside: [76, 8, 120],
  alley: [40, 8, 56],
  'two-way': [88, 8, 52],
  park: [92, 8, 52],
  carpark: [56, 9, 68],
};
