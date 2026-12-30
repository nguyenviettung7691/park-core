import type { BodyPose, Vec3Data } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { rotate } from '../vehicle/geometry';
import type { RoundMirror } from './maps/layout';
import { rayOrientedBoxDistance } from './oriented-box';

/** Further away nothing can be made out in a round mirror. */
const RANGE_M = 35;
/** Seen flatter than this (the cosine to the way it looks), the glass shows only the wall beside it. */
const FLATTEST = 0.2;

/** Whether nothing stands between the eye and the place. */
export function isOpen(walls: readonly ColliderBox[], eye: Vec3Data, place: Vec3Data): boolean {
  const way: Vec3Data = [place[0] - eye[0], place[1] - eye[1], place[2] - eye[2]], farM = Math.hypot(...way);
  // Not up to the place itself, which may be on a wall.
  return !walls.some((box) => rayOrientedBoxDistance(eye, way, farM - 0.05, box) !== null);
}

/** Whether the glass shows an eye there anything, if nothing stands between them. */
export function facesEye({ at, look }: RoundMirror, eye: Vec3Data): boolean {
  const x = eye[0] - at[0], z = eye[2] - at[2], farM = Math.hypot(x, eye[1] - at[1], z);
  return farM <= RANGE_M && (x * look[0] + z * look[1]) / Math.hypot(...look) >= FLATTEST * farM;
}

/** Where the round mirrors that the driver can see from here hang, as seen from the car: in its own coordinates. */
export function roundMirrorsInView(
  mirrors: readonly RoundMirror[], walls: readonly ColliderBox[], { positionM, rotation: [x, y, z, w] }: BodyPose, eyeLocal: Vec3Data,
): readonly Vec3Data[] {
  const [ex, ey, ez] = rotate([x, y, z, w], eyeLocal);
  const eye: Vec3Data = [positionM[0] + ex, positionM[1] + ey, positionM[2] + ez];
  return mirrors.filter((mirror) => facesEye(mirror, eye) && isOpen(walls, eye, mirror.at))
    .map(({ at }) => rotate([-x, -y, -z, w], [at[0] - positionM[0], at[1] - positionM[1], at[2] - positionM[2]]));
}
