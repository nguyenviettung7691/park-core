import type { ActorKind, AmbientActorEntry, EnvironmentId } from '../contracts';
import { mapLayouts } from './maps/index';
import type { PropPlacement } from './props';

// Must not import actor-schedules: the schedule imports the filter below.

/** Free-drive switches for what populates the world. */
export interface WorldElements {
  readonly pedestrians: boolean;
  readonly cars: boolean;
  readonly obstacles: boolean;
}

export const DEFAULT_WORLD_ELEMENTS: WorldElements = Object.freeze({
  pedestrians: true,
  cars: true,
  obstacles: true,
});

export function isWorldElements(value: unknown): value is WorldElements {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.pedestrians === 'boolean' && typeof record.cars === 'boolean' &&
    typeof record.obstacles === 'boolean';
}

function assertNever(value: never): never {
  throw new Error(`Unhandled actor kind: ${String(value)}`);
}

export function filterAmbient(
  entries: readonly AmbientActorEntry[],
  elements: WorldElements,
): readonly AmbientActorEntry[] {
  return entries.filter(({ actor }) => {
    const kind: ActorKind = actor.kind;
    switch (kind) {
      case 'pedestrian': return elements.pedestrians;
      case 'car': return elements.cars;
      default: return assertNever(kind);
    }
  });
}

export function filterProps(
  placements: readonly PropPlacement[],
  elements: WorldElements,
): readonly PropPlacement[] {
  return elements.obstacles ? placements : [];
}

/** The placements a lesson draws and collides. */
export function lessonProps(placements: readonly PropPlacement[]): readonly PropPlacement[] {
  return placements.filter(({ freeDriveOnly }) => !freeDriveOnly);
}

/** Garage and roadside have no layout, so no props to hide. */
export function hasObstacles(environmentId: EnvironmentId): boolean {
  return (mapLayouts[environmentId]?.props.length ?? 0) > 0;
}
