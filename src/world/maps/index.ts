import type { EnvironmentId } from '../../contracts';
import { alleyLayout } from './alley';
import { carparkLayout } from './carpark';
import type { MapLayout } from './layout';
import { oneWayLayout } from './oneWay';
import { parkLayout } from './park';
import { twoWayLayout } from './twoWay';

// Runtime only (tools never import this module): layout maps register here as Tasks 3-5 land.
// The garage keeps its hand-authored colliders and has no layout.
export const mapLayouts: Readonly<Partial<Record<EnvironmentId, MapLayout>>> = {
  roadside: oneWayLayout,
  alley: alleyLayout,
  'two-way': twoWayLayout,
  park: parkLayout,
  carpark: carparkLayout,
};

/** Whether lessons on this map keep its ParkingMarkings. */
export function showsBaysInLessons(id: EnvironmentId): boolean {
  const layout = mapLayouts[id];
  return layout !== undefined && !layout.ownLessonBays;
}
