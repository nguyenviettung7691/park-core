import type { EnvironmentId, Vec3Data } from '../../contracts';
import { environmentDimensions } from '../environments';
import { CARPARK_FLOORS_Y } from '../maps/carpark';

/** An axis-aligned box in map space (maps are centred on the origin), min/max per axis. */
interface Box {
  readonly min: Vec3Data;
  readonly max: Vec3Data;
}

/** A box centred on the map's x/z origin, covering its footprint from the ground up to `topY`. */
function footprint(id: EnvironmentId, topY: number): Box {
  const [w, , d] = environmentDimensions[id];
  return { min: [-w / 2, -Infinity, -d / 2], max: [w / 2, topY, d / 2] };
}

/**
 * Sheltered volumes per map. A Record, so adding an environment id is a compile error until it is
 * listed here. The car park deck footprint is the whole map in x/z (36 x 44 m, both slabs span
 * it); L0 and L1 sit under the L2 slab, the roof above it and the street outside are open.
 */
const COVERED: Readonly<Record<EnvironmentId, readonly Box[]>> = {
  garage: [footprint('garage', environmentDimensions.garage[1])],
  roadside: [],
  alley: [],
  'two-way': [],
  park: [],
  carpark: [footprint('carpark', CARPARK_FLOORS_Y[2])],
};

/** True when `point` (map space) is under cover, so weather does not reach it. */
export function isCovered(environmentId: EnvironmentId, point: Vec3Data): boolean {
  const [x, y, z] = point;
  return COVERED[environmentId].some(({ min, max }) =>
    x >= min[0] && x <= max[0] && y >= min[1] && y < max[1]
      && z >= min[2] && z <= max[2]);
}
