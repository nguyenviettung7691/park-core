import type { GroundPoint, Vec3Data, VehicleProfile } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { vehicleFootprint } from '../../vehicle/geometry';
import { profiles } from '../../vehicle/profiles';
import { collidersForEnvironment } from '../colliders';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { ceilingAbove, groundBelow, toBoxWorld, type OrientedBox } from '../oriented-box';
import type { MapLayout, RoutePoint } from './layout';

/** Obstacles lower than this above the floor pass under the body (tyre-edge clearance). */
const BODY_CLEARANCE_M = 0.15;
/** The tallest body of any vehicle: the band a width or path check spans when no profile is given. */
const TALLEST_BODY_M = Math.max(...Object.values(profiles).map(({ bodySizeM }) => bodySizeM[1]));

// Shared checks for the layout maps' tests (alley, two-way, park). Yaw 0 faces -Z throughout.

/** Yaw of travel from `from` to `to` (0 faces -Z, -PI/2 faces +X). */
export const yawOf = (from: RoutePoint, to: RoutePoint): number =>
  Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));

export const colliderPolygon = (box: ColliderBox) =>
  orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad);

/** The mirror-width vehicle footprint with its centre of mass over (x, z). */
export function footprintAt(profile: VehicleProfile, x: number, z: number, yawRad: number) {
  return vehicleFootprint({
    positionM: [x, profile.centerOfMassHeightM, z],
    rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)],
  }, profile);
}

/** Colliders a car body can hit: everything but the ground and curbs. */
export function blockingColliders(layout: MapLayout): readonly ColliderBox[] {
  return collidersForEnvironment(layout.id).filter(({ kind }) => kind !== 'ground' && kind !== 'curb');
}

/** Points every `stepM` along each route segment (both ends included), with that segment's yaw. */
export function routeSamples(route: readonly RoutePoint[], stepM: number):
  readonly { readonly x: number; readonly z: number; readonly y: number; readonly yawRad: number }[] {
  const samples: { x: number; z: number; y: number; yawRad: number }[] = [];
  for (let i = 1; i < route.length; i += 1) {
    const [from, to] = [route[i - 1]!, route[i]!];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const steps = Math.max(1, Math.ceil(length / stepM));
    const yawRad = yawOf(from, to);
    const [fromY, toY] = [from[2] ?? 0, to[2] ?? 0];
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      samples.push({
        x: from[0] + (to[0] - from[0]) * t, z: from[1] + (to[1] - from[1]) * t,
        y: fromY + (toY - fromY) * t, yawRad,
      });
    }
  }
  return samples;
}

/** Lowest and highest world y of a box (all eight corners when pitched). */
export function verticalExtent(box: OrientedBox): readonly [low: number, high: number] {
  const [hx, hy, hz] = box.halfExtentsM;
  let low = Infinity, high = -Infinity;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const y = toBoxWorld(box, [sx * hx, sy * hy, sz * hz])[1];
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  return [low, high];
}

/** Blocking colliders with their plan polygon and vertical extent, for band-filtered sweeps. */
function bandedColliders(layout: MapLayout) {
  return blockingColliders(layout).map((box) =>
    ({ box, polygon: colliderPolygon(box), extent: verticalExtent(box) }));
}

/** The collider's vertical extent overlaps a body standing on floor `y`, `heightM` tall. */
export const inBand = ([low, high]: readonly [number, number], y: number, heightM: number) =>
  high > y + BODY_CLEARANCE_M && low < y + heightM;

/**
 * Sweeps the vehicle footprint along `layout.route`, yaw following each segment, against every
 * collider of the map except the ground and curbs whose vertical extent overlaps the body
 * (`y + 0.15` to `y + body height`) at that point of the route.
 */
export function routeIsClear(layout: MapLayout, profile: VehicleProfile, stepM = 0.25):
  { clear: boolean; firstHit: string | null } {
  const colliders = bandedColliders(layout);
  for (const { x, z, y, yawRad } of routeSamples(layout.route, stepM)) {
    const footprint = footprintAt(profile, x, z, yawRad);
    for (const { box, polygon, extent } of colliders) {
      if (inBand(extent, y, profile.bodySizeM[1]) && polygonsOverlap(footprint, polygon)) {
        return { clear: false, firstHit: `${box.id} at (${x.toFixed(2)}, ${z.toFixed(2)})` };
      }
    }
  }
  return { clear: true, firstHit: null };
}

/** How far the ground under a footprint corner may rise above the route height (slopes, joins). */
const CORNER_RISE_M = 0.5;

/**
 * The least headroom over the route: the minimum, over samples and footprint corners, of the
 * ceiling above the corner minus the top of the body standing there. The corner stands on the
 * highest ground at most CORNER_RISE_M above the route height (on a ramp the corners ride the
 * slope, and near a ramp's head the deck the car is driving onto is a floor, not a ceiling).
 * Infinity with no ceiling.
 */
export function roofClearanceM(layout: MapLayout, profile: VehicleProfile, stepM = 0.25): number {
  const colliders = collidersForEnvironment(layout.id);
  let least = Infinity;
  for (const { x, z, y, yawRad } of routeSamples(layout.route, stepM)) {
    for (const [cx, , cz] of footprintAt(profile, x, z, yawRad)) {
      const floor = groundBelow(colliders, cx, y + CORNER_RISE_M, cz) ?? y;
      const ceiling = ceilingAbove(colliders, cx, floor, cz);
      if (ceiling !== null) least = Math.min(least, ceiling - (floor + profile.bodySizeM[1]));
    }
  }
  return least;
}

/** The spawn footprint is on the ground and touches no collider but the ground. */
export function spawnIsClear(layout: MapLayout, profile: VehicleProfile): boolean {
  const { x, z, yawRad } = layout.spawn;
  const footprint = footprintAt(profile, x, z, yawRad);
  const ground = collidersForEnvironment(layout.id).find(({ kind }) => kind === 'ground')!;
  const onGround = footprint.every(([px, , pz]) => Math.abs(px) <= ground.halfExtentsM[0]
    && Math.abs(pz) <= ground.halfExtentsM[2]);
  return onGround && collidersForEnvironment(layout.id)
    .every((box) => box.kind === 'ground' || !polygonsOverlap(footprint, colliderPolygon(box)));
}

/** Distance along a ground ray to an oriented collider box, or Infinity when it misses. */
export function rayDistance(origin: GroundPoint, direction: GroundPoint, box: ColliderBox): number {
  const [cx, , cz] = box.centerM;
  const cos = Math.cos(box.yawRad), sin = Math.sin(box.yawRad);
  // Inverse of the collider's rotation about Y (x' = x cos + z sin, z' = -x sin + z cos).
  const local = (x: number, z: number): [number, number] => [x * cos - z * sin, x * sin + z * cos];
  const [ox, oz] = local(origin[0] - cx, origin[1] - cz);
  const [dx, dz] = local(direction[0], direction[1]);
  let near = 0, far = Infinity;
  for (const [o, d, half] of [[ox, dx, box.halfExtentsM[0]], [oz, dz, box.halfExtentsM[2]]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (Math.abs(o) > half) return Infinity;
      continue;
    }
    const a = (-half - o) / d, b = (half - o) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return Infinity;
  }
  return near;
}

/**
 * The narrowest clear width across the route: at every `stepM` along each segment, the distance
 * to the nearest blocking collider to the left plus that to the right, perpendicular to travel.
 * Only colliders in the body band at that point's floor height count (as in `routeIsClear`), for
 * a body `bodyHeightM` tall (default: the tallest vehicle).
 */
export function narrowestGap(layout: MapLayout, stepM = 0.5, bodyHeightM = TALLEST_BODY_M):
  { widthM: number; at: GroundPoint } {
  const colliders = bandedColliders(layout);
  let best = { widthM: Infinity, at: [0, 0] as GroundPoint };
  for (const { x, z, y, yawRad } of routeSamples(layout.route, stepM)) {
    const left: GroundPoint = [-Math.cos(yawRad), Math.sin(yawRad)];
    const right: GroundPoint = [-left[0], -left[1]];
    const near = colliders.filter(({ extent }) => inBand(extent, y, bodyHeightM));
    const nearest = (direction: GroundPoint) =>
      Math.min(...near.map(({ box }) => rayDistance([x, z], direction, box)));
    const widthM = nearest(left) + nearest(right);
    if (widthM < best.widthM) best = { widthM, at: [x, z] };
  }
  return best;
}

/** A rear-axle pose: the axle's ground point and its unit heading ((0, -1) at yaw 0). */
export interface AxlePose { readonly rear: GroundPoint; readonly heading: GroundPoint }

/** One leg of a manoeuvre: wheels straight or at full lock, `distanceM` of rear-axle travel (< 0 reverses). */
export type ManoeuvreLeg = readonly ['straight' | 'left' | 'right', number];

/** Rear-axle turning radius at full lock. */
export const turningRadius = (profile: VehicleProfile): number =>
  profile.wheelbaseM / Math.tan(profile.steeringWheelLockRad / profile.steeringRatio);

/**
 * Rear-axle poses of a car driving `legs` in turn from `start`, every `stepM` of travel. A real car
 * turns about a point level with its rear axle, so at full lock the axle runs on a circle of
 * `turningRadius` and the heading turns with it (left of travel is (hz, -hx)).
 */
export function manoeuvre(profile: VehicleProfile, start: AxlePose, legs: readonly ManoeuvreLeg[],
  stepM = 0.05): AxlePose[] {
  const radius = turningRadius(profile);
  const poses: AxlePose[] = [start];
  let pose = start;
  for (const [steer, distanceM] of legs) {
    const steps = Math.max(1, Math.ceil(Math.abs(distanceM) / stepM));
    const from = pose;
    const [hx, hz] = from.heading;
    for (let s = 1; s <= steps; s += 1) {
      const d = distanceM * s / steps;
      if (steer === 'straight') {
        pose = { rear: [from.rear[0] + hx * d, from.rear[1] + hz * d], heading: from.heading };
      } else {
        // Centre of the turn beside the rear axle; rotating by +a turns the heading to the right.
        const side = steer === 'right' ? 1 : -1;
        const [cx, cz] = [from.rear[0] - hz * radius * side, from.rear[1] + hx * radius * side];
        const a = side * d / radius, cos = Math.cos(a), sin = Math.sin(a);
        const rotate = ([x, z]: GroundPoint): GroundPoint => [x * cos - z * sin, x * sin + z * cos];
        const [ox, oz] = rotate([from.rear[0] - cx, from.rear[1] - cz]);
        pose = { rear: [cx + ox, cz + oz], heading: rotate(from.heading) };
      }
      poses.push(pose);
    }
  }
  return poses;
}

/** The mirror-width footprint of a car whose rear axle is at `pose`. */
export function footprintAtAxle(profile: VehicleProfile, { rear, heading }: AxlePose) {
  const ahead = profile.frontWeightFraction * profile.wheelbaseM;
  return footprintAt(profile, rear[0] + heading[0] * ahead, rear[1] + heading[1] * ahead,
    Math.atan2(-heading[0], -heading[1]));
}

/**
 * Sweeps the footprint through rear-axle `poses` (see `manoeuvre`) against every collider of the
 * map except the ground and curbs that is in the body band on floor `floorY` (as in
 * `routeIsClear`); `firstHit` names the collider and the rear-axle point.
 */
export function kinematicPathIsClear(layout: MapLayout, profile: VehicleProfile,
  poses: readonly AxlePose[], floorY = 0): { clear: boolean; firstHit: string | null } {
  const colliders = bandedColliders(layout)
    .filter(({ extent }) => inBand(extent, floorY, profile.bodySizeM[1]))
    .map(({ box, polygon }) => [box.id, polygon] as const);
  for (const pose of poses) {
    const footprint = footprintAtAxle(profile, pose);
    for (const [id, polygon] of colliders) {
      if (polygonsOverlap(footprint, polygon)) {
        return { clear: false,
          firstHit: `${id} with the rear axle at (${pose.rear[0].toFixed(2)}, ${pose.rear[1].toFixed(2)})` };
      }
    }
  }
  return { clear: true, firstHit: null };
}

/** A circle in plan that holds a polygon, about the middle of its corners. */
function circleRound(polygon: readonly Vec3Data[]): { readonly x: number; readonly z: number; readonly radiusM: number } {
  const x = polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length;
  const z = polygon.reduce((sum, point) => sum + point[2], 0) / polygon.length;
  return { x, z, radiusM: Math.max(...polygon.map((point) => Math.hypot(point[0] - x, point[2] - z))) + 1e-9 };
}

/** Plan distance between two convex polygons, 0 when they touch or overlap. */
export function polygonGapM(first: readonly Vec3Data[], second: readonly Vec3Data[]): number {
  if (polygonsOverlap(first, second)) return 0;
  let least = Infinity;
  for (const [points, edges] of [[first, second], [second, first]] as const) {
    for (const [px, , pz] of points) {
      edges.forEach(([ax, , az], i) => {
        const [bx, , bz] = edges[(i + 1) % edges.length]!;
        const [ex, ez] = [bx - ax, bz - az];
        const t = Math.min(1, Math.max(0, ((px - ax) * ex + (pz - az) * ez) / (ex * ex + ez * ez)));
        least = Math.min(least, Math.hypot(px - ax - t * ex, pz - az - t * ez));
      });
    }
  }
  return least;
}

/**
 * The least plan distance between the car driving rear-axle `poses` (see `manoeuvre`) and any
 * collider of the map except the ground and curbs in the body band over the floor under the car
 * (`floorAt`), with the collider and rear-axle point where it happens. `counts` can leave out boxes
 * the car passes, such as the map-end boundaries traffic drives through.
 */
export function leastClearance(layout: MapLayout, profile: VehicleProfile, poses: readonly AxlePose[],
  floorAt: (x: number, z: number) => number, counts: (box: ColliderBox) => boolean = () => true):
  { clearanceM: number; at: string } {
  const colliders = bandedColliders(layout).filter(({ box }) => counts(box))
    .map((collider) => ({ ...collider, round: circleRound(collider.polygon) }));
  let best = { clearanceM: Infinity, at: '' };
  for (const pose of poses) {
    const [x, z] = pose.rear;
    const footprint = footprintAtAxle(profile, pose);
    const floorY = floorAt(x, z);
    const car = circleRound(footprint);
    for (const { box, polygon, extent, round } of colliders) {
      // Too far off to be nearer than the best so far, by the circles round the two.
      const [dx, dz] = [round.x - car.x, round.z - car.z], reachM = best.clearanceM + round.radiusM + car.radiusM;
      if (dx * dx + dz * dz > reachM * reachM) continue;
      if (!inBand(extent, floorY, profile.bodySizeM[1])) continue;
      const clearanceM = polygonGapM(footprint, polygon);
      if (clearanceM < best.clearanceM) {
        best = { clearanceM, at: `${box.id} with the rear axle at (${x.toFixed(2)}, ${z.toFixed(2)})` };
      }
    }
  }
  return best;
}
