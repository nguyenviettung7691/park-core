import type { EnvironmentId, Vec3Data } from '../../contracts';
import { environmentDimensions } from '../environments';
import { basement } from '../maps/basement';
import { CARPARK_FLOORS_Y, carparkRamps } from '../maps/carpark';

/** True when a map-space point (maps are centred on the origin) is sheltered. */
type Shelter = (x: number, y: number, z: number) => boolean;

/** True when x/z lie within the map's footprint (centred on the origin). */
function inFootprint(id: EnvironmentId, x: number, z: number): boolean {
  const [w, , d] = environmentDimensions[id];
  return Math.abs(x) <= w / 2 && Math.abs(z) <= d / 2;
}

/** The whole footprint, from the floor up over the street level the ramps lead to. */
const garage: Shelter = (x, y, z) =>
  inFootprint('garage', x, z) && y < environmentDimensions.garage[1];

/**
 * The car park: L0 and L1 sit under the L2 slab, which spans the whole 36 x 44 m footprint except
 * the west ramp strip. In the strip the only cover is the upper ramp (L1 to L2) itself, so a car
 * on the lower ramp drives under it while a car on the upper ramp is out in the weather.
 */
const carpark: Shelter = (x, y, z) => {
  if (!inFootprint('carpark', x, z) || y >= CARPARK_FLOORS_Y[2]) return false;
  const { footZ, headZ, laneX, grade } = carparkRamps;
  const inRampStrip = x < laneX[1] && z > headZ && z < footZ;
  if (!inRampStrip) return true;
  const upperRampY = CARPARK_FLOORS_Y[1] + (footZ - z) * grade;
  return y < upperRampY;
};

const open: Shelter = () => false;

/** Sheltered volumes per map. A Record, so adding an environment id is a compile error until listed. */
const COVERED: Readonly<Record<EnvironmentId, Shelter>> = {
  garage,
  roadside: open,
  alley: open,
  'two-way': open,
  park: open,
  carpark,
};

/** Maps the car can never leave cover in (no rain or outdoor lighting is ever drawn). */
const WHOLLY_COVERED: Readonly<Record<EnvironmentId, boolean>> = {
  garage: true,
  roadside: false,
  alley: false,
  'two-way': false,
  park: false,
  carpark: false,
};

/** True when `point` (map space) is under cover, so weather does not reach it. */
export function isCovered(environmentId: EnvironmentId, point: Vec3Data): boolean {
  const [x, y, z] = point;
  return COVERED[environmentId](x, y, z);
}

/** Slack at each end of the climb, over the few millimetres a level car moves on its springs. */
const LEVEL_SLACK_M = 0.1;

/**
 * How near the street a car under cover is: 0 on the basement's parking floor and 1 at street
 * level, even along the ramps between; 0 on every other map. `point` is on the ground under the
 * car: a car's centre of mass less its height above the ground.
 */
export function nearOutside(environmentId: EnvironmentId, point: Vec3Data): number {
  const y = point[1];
  if (environmentId !== 'garage' || !Number.isFinite(y)) return 0;
  const climbed = (y - LEVEL_SLACK_M) / (basement.topY - 2 * LEVEL_SLACK_M);
  return Math.min(1, Math.max(0, climbed));
}

/** True when the whole drivable map is under cover (the garage). */
export function coversWholeMap(environmentId: EnvironmentId): boolean {
  return WHOLLY_COVERED[environmentId];
}
