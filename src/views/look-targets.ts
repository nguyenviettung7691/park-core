import type { Vec3Data } from '../contracts';
import type { MirrorId, MirrorSpec } from '../vehicle/asset-contract';
import type { LookPose } from './look';

/** Vehicle-local view direction for a look pose (matches updateDriverCamera). */
export function viewDirection(pose: LookPose): Vec3Data {
  const cp = Math.cos(pose.pitchRad);
  return [-Math.sin(pose.yawRad) * cp, Math.sin(pose.pitchRad), -Math.cos(pose.yawRad) * cp];
}

/** Inverse of viewDirection for the direction from eye to point. */
export function lookPoseToward(eye: Vec3Data, point: Vec3Data): LookPose {
  const dx = point[0] - eye[0];
  const dy = point[1] - eye[1];
  const dz = point[2] - eye[2];
  return { yawRad: Math.atan2(-dx, -dz), pitchRad: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** Angle between two vectors in radians. */
export function angleBetween(a: Vec3Data, b: Vec3Data): number {
  const la = Math.hypot(a[0], a[1], a[2]);
  const lb = Math.hypot(b[0], b[1], b[2]);
  const dot = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb);
  return Math.acos(Math.max(-1, Math.min(1, dot)));
}

export type MirrorCentres = Readonly<Record<MirrorId, Vec3Data>>;
export type MirrorLookPoses = Readonly<Record<MirrorId, LookPose>>;

export function mirrorCentres(mirrors: Readonly<Record<MirrorId, MirrorSpec>>): MirrorCentres {
  return { rear: mirrors.rear.positionM, left: mirrors.left.positionM, right: mirrors.right.positionM };
}

export function mirrorLookPoses(eye: Vec3Data, centres: MirrorCentres): MirrorLookPoses {
  return {
    rear: lookPoseToward(eye, centres.rear),
    left: lookPoseToward(eye, centres.left),
    right: lookPoseToward(eye, centres.right),
  };
}
