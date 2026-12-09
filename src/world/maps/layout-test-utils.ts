import type { GroundPoint, VehicleProfile } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { vehicleFootprint } from '../../vehicle/geometry';
import { collidersForEnvironment } from '../colliders';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import type { MapLayout } from './layout';

// Shared checks for the layout maps' tests (alley, two-way, park). Yaw 0 faces -Z throughout.

/** Yaw of travel from `from` to `to` (0 faces -Z, -PI/2 faces +X). */
export const yawOf = (from: GroundPoint, to: GroundPoint): number =>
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
export function routeSamples(route: readonly GroundPoint[], stepM: number):
  readonly { readonly x: number; readonly z: number; readonly yawRad: number }[] {
  const samples: { x: number; z: number; yawRad: number }[] = [];
  for (let i = 1; i < route.length; i += 1) {
    const [from, to] = [route[i - 1]!, route[i]!];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const steps = Math.max(1, Math.ceil(length / stepM));
    const yawRad = yawOf(from, to);
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      samples.push({ x: from[0] + (to[0] - from[0]) * t, z: from[1] + (to[1] - from[1]) * t, yawRad });
    }
  }
  return samples;
}

/**
 * Sweeps the vehicle footprint along `layout.route`, yaw following each segment, against every
 * collider of the map except the ground and curbs.
 */
export function routeIsClear(layout: MapLayout, profile: VehicleProfile, stepM = 0.25):
  { clear: boolean; firstHit: string | null } {
  const colliders = blockingColliders(layout).map((box) => [box.id, colliderPolygon(box)] as const);
  for (const { x, z, yawRad } of routeSamples(layout.route, stepM)) {
    const footprint = footprintAt(profile, x, z, yawRad);
    for (const [id, polygon] of colliders) {
      if (polygonsOverlap(footprint, polygon)) {
        return { clear: false, firstHit: `${id} at (${x.toFixed(2)}, ${z.toFixed(2)})` };
      }
    }
  }
  return { clear: true, firstHit: null };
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
 */
export function narrowestGap(layout: MapLayout, stepM = 0.5): { widthM: number; at: GroundPoint } {
  const colliders = blockingColliders(layout);
  let best = { widthM: Infinity, at: [0, 0] as GroundPoint };
  for (const { x, z, yawRad } of routeSamples(layout.route, stepM)) {
    const left: GroundPoint = [-Math.cos(yawRad), Math.sin(yawRad)];
    const right: GroundPoint = [-left[0], -left[1]];
    const nearest = (direction: GroundPoint) =>
      Math.min(...colliders.map((box) => rayDistance([x, z], direction, box)));
    const widthM = nearest(left) + nearest(right);
    if (widthM < best.widthM) best = { widthM, at: [x, z] };
  }
  return best;
}
