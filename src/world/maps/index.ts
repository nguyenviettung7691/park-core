import type { EnvironmentId } from '../../contracts';
import { alleyLayout } from './alley';
import { basementLayout } from './basement';
import { carparkLayout } from './carpark';
import type { MapLayout } from './layout';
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

/** Whether lessons on this map keep its ParkingMarkings. */
export function showsBaysInLessons(id: EnvironmentId): boolean {
  return !mapLayouts[id].ownLessonBays;
}
