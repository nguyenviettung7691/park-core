import type {
  BodyPose,
  ParkingTarget,
  VehicleProfile,
  VehicleTelemetry,
  Vec3Data,
} from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { deriveGeometry, rotate, vehicleFootprint } from '../vehicle/geometry';
import { containsPoint, toRegion } from './region';

/** Below this the car counts as standing still. */
export const LINEAR_SPEED_LIMIT_MPS = 0.1;
const ANGULAR_SPEED_LIMIT_RADPS = 0.05;
const GEOMETRY_EPSILON = 1e-8;
const SAME_FLOOR_TOLERANCE_M = 0.5;
/** Further off than this the car stands back to front, not at an angle. */
const BACKWARDS_RAD = 0.75 * Math.PI;

/** Going round the car from its nose, anticlockwise seen from above. */
const CAR_PARTS = ['front', 'left', 'rear', 'right'] as const;
type CarPart = typeof CAR_PARTS[number];
/** The order the reasons are listed in. */
const LISTED_PARTS: readonly CarPart[] = ['front', 'rear', 'left', 'right'];

/** What is wrong with where the car stands. */
export type ParkingReason =
  /** Past the bay's line. */
  | `${CarPart}-outside`
  /** Inside the line, but closer to it than the target's inset. */
  | `${CarPart}-near-line`
  | 'crooked'
  /** Too far off the bay's heading as well, but because it faces the other way. */
  | 'backwards'
  | 'kerb-near'
  | 'kerb-far';

export interface ParkingUpdate {
  /** The middle of the car is in the bay, on the bay's floor. */
  readonly inBay: boolean;
  /** Empty when the car stands where the lesson wants it. Says nothing about its speed or controls. */
  readonly reasons: readonly ParkingReason[];
  readonly eligible: boolean;
  readonly dwellS: number;
  readonly complete: boolean;
}

function wrapAngle(angleRad: number): number {
  return Math.atan2(Math.sin(angleRad), Math.cos(angleRad));
}

/** The car's ground-contact height must match the region's floor height. */
function onTargetFloor(pose: BodyPose, profile: VehicleProfile, target: ParkingTarget): boolean {
  const groundY = pose.positionM[1] - profile.centerOfMassHeightM;
  return Math.abs(groundY - target.region.centerM[1]) <= SAME_FLOOR_TOLERANCE_M;
}

function bodyFootprint(pose: BodyPose, profile: VehicleProfile): readonly Vec3Data[] {
  const frontZ = -((1 - profile.frontWeightFraction) * profile.wheelbaseM
    + profile.frontOverhangM);
  const rearZ = profile.frontWeightFraction * profile.wheelbaseM
    + profile.rearOverhangM;
  const halfWidthM = profile.bodySizeM[0] / 2;
  const localCorners: readonly Vec3Data[] = [
    [-halfWidthM, 0, frontZ],
    [halfWidthM, 0, frontZ],
    [halfWidthM, 0, rearZ],
    [-halfWidthM, 0, rearZ],
  ];
  return localCorners.map((corner) => {
    const rotated = rotate(pose.rotation, corner);
    return [
      pose.positionM[0] + rotated[0],
      pose.positionM[1] + rotated[1],
      pose.positionM[2] + rotated[2],
    ];
  });
}

/** The corners of the body, and the tips of both mirrors at the width the rule counts. */
function carOutline(pose: BodyPose, profile: VehicleProfile): readonly Vec3Data[] {
  const mirrorTips = deriveGeometry(profile).mirrors.flatMap(({ centerLocalM, halfExtentsM }) =>
    [-1, 1].map((end): Vec3Data => {
      const [x, y, z] = rotate(pose.rotation, [
        Math.sign(centerLocalM[0]) * profile.mirrorWidthM / 2, 0, centerLocalM[2] + end * halfExtentsM[2],
      ]);
      return [pose.positionM[0] + x, pose.positionM[1] + y, pose.positionM[2] + z];
    }));
  return [...bodyFootprint(pose, profile), ...mirrorTips];
}

/**
 * The parts of the car that break the "whole car inside" rule. The rule itself measures a box as wide
 * as the mirrors over the car's whole length; whether a part is past the line or only close to it is
 * read from the real outline, so a rear corner still inside the line is never called outside.
 */
function lineReasons(
  pose: BodyPose, headingRad: number, profile: VehicleProfile, target: ParkingTarget,
): readonly ParkingReason[] {
  const { region, insetM } = target;
  const box = vehicleFootprint(pose, profile).map((corner) => toRegion(corner, region));
  // Quarter turns from the bay's heading to the car's: which part of the car faces each line.
  const turns = Math.round(wrapAngle(headingRad - region.headingRad) / (Math.PI / 2));
  const broken = new Map<CarPart, ParkingReason>();
  // The bay's lines in the order of CAR_PARTS: front, left, rear, right.
  ([[1, -1], [0, -1], [1, 1], [0, 1]] as const).forEach(([axis, sign], line) => {
    const halfM = axis === 0 ? region.halfWidthM : region.halfLengthM;
    if (box.every((corner) => corner[axis] * sign <= halfM - insetM + GEOMETRY_EPSILON)) return;
    const outside = carOutline(pose, profile)
      .some((corner) => toRegion(corner, region)[axis] * sign > halfM + GEOMETRY_EPSILON);
    const part = CAR_PARTS[(line - turns + 4) % 4];
    broken.set(part, `${part}-${outside ? 'outside' : 'near-line'}`);
  });
  return LISTED_PARTS.flatMap((part) => broken.get(part) ?? []);
}

/** The finishing rule for the lesson's "in the bay" tick: every part of the car is inside the lines. */
export function wholeCarInTarget(
  telemetry: VehicleTelemetry, profile: VehicleProfile, target: ParkingTarget,
): boolean {
  return onTargetFloor(telemetry.pose, profile, target)
    && lineReasons(telemetry.pose, telemetry.headingRad, profile, target).length === 0;
}

function bodyCurbGapM(
  pose: BodyPose,
  profile: VehicleProfile,
  target: ParkingTarget,
  curb: ColliderBox,
): number | null {
  if (curb.kind !== 'curb') return null;
  const cos = Math.cos(curb.yawRad);
  const sin = Math.sin(curb.yawRad);
  // The curb's local x and z axes in world space; the gap is measured across its short plan axis
  // (x for a curb running along z, as on the roadside; z for one running along x, as on two-way).
  const localX: readonly [number, number] = [cos, -sin];
  const localZ: readonly [number, number] = [sin, cos];
  const alongZ = curb.halfExtentsM[0] <= curb.halfExtentsM[2];
  const normal = alongZ ? localX : localZ;
  const tangent = alongZ ? localZ : localX;
  const halfAcrossM = alongZ ? curb.halfExtentsM[0] : curb.halfExtentsM[2];
  const halfAlongM = alongZ ? curb.halfExtentsM[2] : curb.halfExtentsM[0];
  const project = (point: Vec3Data, axis: readonly [number, number]) =>
    point[0] * axis[0] + point[2] * axis[1];
  const targetSide = project(
    [
      target.region.centerM[0] - curb.centerM[0],
      0,
      target.region.centerM[2] - curb.centerM[2],
    ],
    normal,
  );
  if (Math.abs(targetSide) <= halfAcrossM) return null;
  const side = Math.sign(targetSide);
  const curbCenterNormal = project(curb.centerM, normal);
  const innerEdge = curbCenterNormal + side * halfAcrossM;
  const bodyCorners = bodyFootprint(pose, profile);
  const normalProjections = bodyCorners.map((corner) => project(corner, normal));
  const bodyEdge = side > 0
    ? Math.min(...normalProjections)
    : Math.max(...normalProjections);
  const bodyTangentProjections = bodyCorners.map((corner) => project(corner, tangent));
  const curbCenterTangent = project(curb.centerM, tangent);
  const curbMinTangent = curbCenterTangent - halfAlongM;
  const curbMaxTangent = curbCenterTangent + halfAlongM;
  if (Math.max(...bodyTangentProjections) < curbMinTangent
    || Math.min(...bodyTangentProjections) > curbMaxTangent) {
    return null;
  }
  return side > 0 ? bodyEdge - innerEdge : innerEdge - bodyEdge;
}

function curbReason(
  pose: BodyPose, profile: VehicleProfile, target: ParkingTarget, curb: ColliderBox | null,
): ParkingReason | null {
  if (target.curbId === null && target.curbGapRangeM === null) return null;
  const gapM = curb !== null && curb.id === target.curbId ? bodyCurbGapM(pose, profile, target, curb) : null;
  // Without its kerb beside the car the rule cannot hold.
  if (gapM === null || target.curbGapRangeM === null) return 'kerb-far';
  if (gapM < target.curbGapRangeM[0] - GEOMETRY_EPSILON) return 'kerb-near';
  return gapM <= target.curbGapRangeM[1] + GEOMETRY_EPSILON ? null : 'kerb-far';
}

export function updateParking(
  telemetry: VehicleTelemetry,
  profile: VehicleProfile,
  target: ParkingTarget,
  curb: ColliderBox | null,
  previousDwellS: number,
  deltaS: number,
): ParkingUpdate {
  const { pose, headingRad } = telemetry;
  const headingError = Math.abs(wrapAngle(headingRad - target.region.headingRad));
  const facing: ParkingReason | null = headingError <= target.headingToleranceRad + GEOMETRY_EPSILON
    ? null : headingError > BACKWARDS_RAD ? 'backwards' : 'crooked';
  const curbProblem = curbReason(pose, profile, target, curb);
  const reasons: readonly ParkingReason[] = [
    ...lineReasons(pose, headingRad, profile, target),
    ...(facing ? [facing] : []),
    ...(curbProblem ? [curbProblem] : []),
  ];
  const onFloor = onTargetFloor(pose, profile, target);
  const eligible = onFloor
    && reasons.length === 0
    && telemetry.totalSpeedMps < LINEAR_SPEED_LIMIT_MPS
    && telemetry.angularSpeedRadps < ANGULAR_SPEED_LIMIT_RADPS
    && telemetry.gear === 'P'
    && telemetry.parkingBrake
    // The two seconds count from the moment the engine is off (lesson final step).
    && !telemetry.ignition;
  const dwellS = eligible
    ? Math.min(previousDwellS + deltaS, target.stationaryDwellS)
    : 0;
  return {
    inBay: onFloor && containsPoint(pose.positionM, target.region),
    reasons,
    eligible,
    dwellS,
    complete: eligible
      && dwellS + GEOMETRY_EPSILON >= target.stationaryDwellS,
  };
}
