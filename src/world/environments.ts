import type { EnvironmentId, Vec3Data } from '../contracts';

/** Environments with a promoted GLB asset, in asset-generation order. */
export const PROMOTED_ENVIRONMENT_IDS: readonly EnvironmentId[] = ['roadside', 'garage'];

/** Every environment, in menu order. */
export const ENVIRONMENT_IDS: readonly EnvironmentId[] = ['garage', 'roadside'];

export function isEnvironmentId(value: unknown): value is EnvironmentId {
  return typeof value === 'string' && (ENVIRONMENT_IDS as readonly string[]).includes(value);
}

export const environmentDimensions: Readonly<Record<EnvironmentId, Vec3Data>> = {
  garage: [30, 6, 30],
  roadside: [50, 3, 32],
};
