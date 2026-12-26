import type { EnvironmentId, Vec3Data } from '../../contracts';
import { environmentDimensions } from '../environments';
import { basement } from '../maps/basement';
import {
  CARPARK_FLOORS_Y, CARPARK_SLAB_M, carparkBuilding, carparkDownRamps, carparkRamps, carparkStreet,
} from '../maps/carpark';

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
 * Under a deck or ramp whose top is at `topY`. A car driving on it has just that height, give or
 * take rounding (0.09 m less where it tips over a ramp's head), so what counts is the underside.
 */
const under = (y: number, topY: number): boolean => y < topY - CARPARK_SLAB_M;

/**
 * The car park: L0 and L1 sit under the L2 slab, which spans the whole 36 x 44 m building except
 * the west ramp strip. In each strip the only cover is the upper ramp (L1 to L2) itself, so a car
 * on the lower ramp drives under it while a car on the upper ramp is out in the weather. So is one
 * on the L1 landing at the foot of the east strip. On the street only the gateways and the passage
 * under the building across it are covered.
 */
const carpark: Shelter = (x, y, z) => {
  const [, l1, l2] = CARPARK_FLOORS_Y;
  const { halfX, halfZ, stripX } = carparkBuilding;
  if (!inFootprint('carpark', x, z)) return false;
  if (z > halfZ) {
    const { frontZ, roadZ, tunnelX, passageM, gatewayM } = carparkStreet;
    return z <= frontZ[1] ? y < gatewayM : z <= roadZ[1] && x <= tunnelX && y < passageM;
  }
  if (z < -halfZ || x < -halfX || x > stripX) return false;
  const inEastStrip = x > halfX;
  const { footZ, headZ, grade } = inEastStrip ? carparkDownRamps : carparkRamps;
  if ((inEastStrip || x < carparkRamps.laneX[1]) && z > headZ && z < footZ) {
    return under(y, l1 + (footZ - z) * grade);
  }
  return under(y, inEastStrip && z >= footZ ? l1 : l2);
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

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** The street is not heard under the car park's decks this far from every open edge. */
const OPEN_EDGE_REACH_M = 8;

/**
 * 1 in the open, and under cover less with the distance from the nearest open edge. Past the edges,
 * in the east strip, the gateways and the passage, it stays 1. On L1 the deck above also ends at the
 * foot of the upper west ramp, so a car comes out there as evenly as it does at an edge.
 */
function carparkNearOutside(x: number, y: number, z: number): number {
  if (!carpark(x, y, z)) return 1;
  const { halfX, halfZ, edgeM } = carparkBuilding;
  let insideM = Math.min(halfX - edgeM - Math.abs(x), halfZ - edgeM - Math.abs(z));
  if (!under(y, CARPARK_FLOORS_Y[1])) {
    const { footZ, laneX } = carparkRamps;
    insideM = Math.min(insideM, Math.hypot(Math.max(0, x - laneX[1]), z - footZ));
  }
  return clamp01(1 - insideM / OPEN_EDGE_REACH_M);
}

/**
 * How near the street a car is. In the basement: 0 on the parking floor and 1 at street level, even
 * along the ramps between. In the car park: 0 deep under the decks, 1 at the open edges and in the
 * open. 0 on every other map. `point` is on the ground under the car: a car's centre of mass less
 * its height above the ground.
 */
export function nearOutside(environmentId: EnvironmentId, point: Vec3Data): number {
  const [x, y, z] = point;
  if (!Number.isFinite(y)) return 0;
  if (environmentId === 'carpark') return carparkNearOutside(x, y, z);
  if (environmentId !== 'garage') return 0;
  return clamp01((y - LEVEL_SLACK_M) / (basement.topY - 2 * LEVEL_SLACK_M));
}

/** True when the whole drivable map is under cover (the garage). */
export function coversWholeMap(environmentId: EnvironmentId): boolean {
  return WHOLLY_COVERED[environmentId];
}
