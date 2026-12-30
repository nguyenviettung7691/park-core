import type { EnvironmentId } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { alleyLayout } from './alley';
import { basementLayout } from './basement';
import { carparkLayout } from './carpark';
import { SEE_THROUGH, type MapLayout } from './layout';
import { oneWayLayout } from './oneWay';
import { parkLayout } from './park';
import { twoWayLayout } from './twoWay';

/** Every map's layout. Runtime only: tools never import this module. */
export const mapLayouts: Readonly<Record<EnvironmentId, MapLayout>> = {
  roadside: oneWayLayout,
  garage: basementLayout,
  alley: alleyLayout,
  'two-way': twoWayLayout,
  park: parkLayout,
  carpark: carparkLayout,
};

/** Those of a map's boxes that one cannot see past: not its unseen ends, nor what has gaps or panes. */
export function sightBlockers(id: EnvironmentId, boxes: readonly ColliderBox[]): readonly ColliderBox[] {
  const seeThrough = new Set(mapLayouts[id].solids.filter(({ art }) => SEE_THROUGH.has(art)).map((solid) => solid.id));
  return boxes.filter((box) => !box.boundary && !seeThrough.has(box.id));
}

/** Whether lessons on this map keep its ParkingMarkings. */
export function showsBaysInLessons(id: EnvironmentId): boolean {
  return !mapLayouts[id].ownLessonBays;
}
