import type { ScenarioDefinition, VehicleProfile } from '../contracts';
import type { PhysicsSnapshot } from '../runtime-types';
import { deriveGeometry, vehicleFootprint, type LocalBox } from '../vehicle/geometry';
import { orientedRectangle } from '../world/footprint';
import type { OrientedBox } from '../world/oriented-box';
import { fromCar } from './attempt-path';
import type { FailureEvent } from './failure';
import { toRegion } from './region';

type Point = readonly [xM: number, zM: number];

/** What the car may have touched: a solid of the map, a person or another car. */
export type Touchable = OrientedBox & { readonly id: string; readonly kind?: string };

/** Points this much further away than the nearest touch as well: a bumper that is flat against a wall. */
const TOUCHING_M = 0.01;

const nearest = (value: number, half: number) => Math.max(-half, Math.min(half, value));

/** The point of a rectangle that is nearest to a point. */
function nearestIn([x, z]: Point, [centerX, centerZ]: Point, halfX: number, halfZ: number, yawRad: number): Point {
  const cos = Math.cos(yawRad), sin = Math.sin(yawRad);
  const dx = x - centerX, dz = z - centerZ;
  const inX = nearest(cos * dx - sin * dz, halfX), inZ = nearest(sin * dx + cos * dz, halfZ);
  return [centerX + cos * inX + sin * inZ, centerZ - sin * inX + cos * inZ];
}

/** Where the outline of the car, mirrors included, is nearest to the box. */
function touchPoint({ telemetry }: PhysicsSnapshot, profile: VehicleProfile, box: Touchable): Point {
  const { pose: { positionM }, headingRad } = telemetry;
  const car = { xM: positionM[0], zM: positionM[2], headingRad };
  const { chassis, mirrors } = deriveGeometry(profile);
  const obstacle: Point = [box.centerM[0], box.centerM[2]];
  const found: { readonly at: Point; readonly apartM: number }[] = [];
  const add = (from: Point, to: Point) => found.push({ at: to, apartM: Math.hypot(from[0] - to[0], from[1] - to[1]) });
  for (const { centerLocalM, halfExtentsM } of [chassis, ...mirrors] satisfies readonly LocalBox[]) {
    const center = fromCar(car, centerLocalM[0], centerLocalM[2]);
    for (const [x, , z] of orientedRectangle([center[0], 0, center[1]], halfExtentsM[0], halfExtentsM[2], headingRad)) {
      add([x, z], nearestIn([x, z], obstacle, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
    }
    for (const [x, , z] of orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad)) {
      add([x, z], nearestIn([x, z], center, halfExtentsM[0], halfExtentsM[2], headingRad));
    }
  }
  const leastM = Math.min(...found.map(({ apartM }) => apartM));
  const touching = found.filter(({ apartM }) => apartM <= leastM + TOUCHING_M);
  const mean = (axis: 0 | 1) => touching.reduce((sum, { at }) => sum + at[axis], 0) / touching.length;
  return [mean(0), mean(1)];
}

/**
 * Where on the map an attempt failed, for the drawing in the recap (#205): the point of a contact, the wheel that
 * climbed, the corner that left the area, and for every other failure the middle of the car.
 */
export function failurePlace(
  { reason, obstacleId }: FailureEvent, scenario: ScenarioDefinition, profile: VehicleProfile,
  car: PhysicsSnapshot, boxes: readonly Touchable[],
): Point {
  const { pose } = car.telemetry;
  const middle: Point = [pose.positionM[0], pose.positionM[2]];
  if (reason === 'out-of-bounds') {
    const { halfWidthM, halfLengthM } = scenario.drivingBounds;
    let corner = middle, furthestM = -Infinity;
    for (const point of vehicleFootprint(pose, profile)) {
      const [x, z] = toRegion(point, scenario.drivingBounds);
      const outsideM = Math.max(Math.abs(x) - halfWidthM, Math.abs(z) - halfLengthM);
      if (outsideM > furthestM) {
        furthestM = outsideM;
        corner = [point[0], point[2]];
      }
    }
    return corner;
  }
  if (obstacleId === null) return middle;
  const wheel = car.wheelEdges.findIndex(({ colliderId, state }) =>
    colliderId === obstacleId && (state === 'climbing' || state === 'over'));
  if (wheel >= 0) {
    const [x, , z] = car.wheelPoses[wheel]!.positionM;
    return [x, z];
  }
  const box = boxes.find(({ id }) => id === obstacleId);
  return !box || box.kind === 'ground' ? middle : touchPoint(car, profile, box);
}
