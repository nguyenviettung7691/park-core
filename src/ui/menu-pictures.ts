import type { EnvironmentId, VehicleId } from '../contracts';

/* The main menu's pictures (#133), taken from the models by `npm run menu:pictures`. */

export function mapPictureUrl(id: EnvironmentId): string {
  return `/assets/menu/map-${id}.jpg`;
}

/** The car as the turning preview first shows it, for when that cannot run. */
export function carPictureUrl(id: VehicleId): string {
  return `/assets/menu/car-${id}.webp`;
}
