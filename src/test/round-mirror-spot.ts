import { Vector3 } from 'three';
import type { Vec3Data } from '../contracts';
import type { RoundMirror } from '../world/maps/layout';

// Test helper: where a round mirror shows a thing, worked out from the law of reflection alone, so that what is drawn
// can be compared with it. It shares nothing with the way the picture is drawn.

/** The glass turns by this much from its middle to its rim: the shape that the mirrors are meant to have. */
export const RIM_TURN_DEG = 20;

/** The spot of the glass in which the eye sees a point of the world. Null when no spot of the glass shows it. */
export function spotShowing(mirror: RoundMirror, eye: Vec3Data, point: Vec3Data): Vector3 | null {
  const { at, look, glassM } = mirror;
  const turn = RIM_TURN_DEG * Math.PI / 180, radiusM = glassM / Math.sin(turn);
  const ahead = new Vector3(look[0], 0, look[1]).normalize();
  // The rim is a circle of the ball in the plane through `at`.
  const middle = new Vector3(...at).addScaledVector(ahead, -radiusM * Math.cos(turn));
  const toEye = new Vector3(...eye).sub(middle), toPoint = new Vector3(...point).sub(middle);
  // The light stays in the plane of the eye, the point and the middle of the ball. Going from the eye's side to the
  // point's side in it, the light comes in at a growing angle and leaves at a shrinking one: equal at one spot.
  const across = toPoint.clone().addScaledVector(toEye, -toPoint.dot(toEye) / toEye.lengthSq()).normalize();
  const along = toEye.clone().normalize();
  const normalAt = (angle: number) => along.clone().multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle));
  let low = 0, high = toEye.angleTo(toPoint);
  for (let i = 0; i < 60; i++) {
    const angle = (low + high) / 2, normal = normalAt(angle), spot = normal.clone().multiplyScalar(radiusM);
    if (toEye.clone().sub(spot).angleTo(normal) < toPoint.clone().sub(spot).angleTo(normal)) low = angle;
    else high = angle;
  }
  const normal = normalAt((low + high) / 2);
  const spot = normal.clone().multiplyScalar(radiusM);
  const seesIt = toEye.clone().sub(spot).dot(normal) > 0 && toPoint.clone().sub(spot).dot(normal) > 0;
  return seesIt && normal.angleTo(ahead) <= turn ? spot.add(middle) : null;
}
