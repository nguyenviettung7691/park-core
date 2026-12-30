import { Vector3, type PerspectiveCamera } from 'three';
import type { RoundMirror } from '../world/maps/layout';

/*
 * How a round mirror at a blind corner shows the world (#202). Its glass is a part of a ball that bulges towards the
 * road, so it takes in a wide view and shows everything smaller than a flat mirror would. The rim lies in the plane
 * through `RoundMirror.at`; the middle of the glass stands `bulgeM` before it.
 */

/** The ball that the glass is a part of. */
export interface Ball { readonly center: Vector3; readonly radiusM: number; readonly bulgeM: number }

/** The glass turns by this much from its middle to its rim, and so the view by twice as much. */
const RIM_TURN_RAD = 20 * Math.PI / 180;
/** One picture has to do for every spot of the glass, so things are taken to be this far from it. */
export const USUAL_DISTANCE_M = 9;
/** Room round the picture for an eye that moves on before the next one, as a share of the distance ahead. */
const ROOM = 0.14;
/** The widest picture, as the same share: 143 degrees across. */
const WIDEST = 3;
const NEAR_M = 0.12;

export const normalOf = ({ look: [x, z] }: RoundMirror): Vector3 => new Vector3(x, 0, z).normalize();

export function ballOf(mirror: RoundMirror): Ball {
  const radiusM = mirror.glassM / Math.sin(RIM_TURN_RAD);
  const bulgeM = radiusM * (1 - Math.cos(RIM_TURN_RAD));
  return { radiusM, bulgeM, center: new Vector3(...mirror.at).addScaledVector(normalOf(mirror), bulgeM - radiusM) };
}

/** Where the line from the eye towards a spot meets the glass, and which way it goes on from there. */
export function bounce(ball: Ball, eye: Vector3, spot: Vector3): { readonly at: Vector3; readonly way: Vector3 } {
  const way = spot.clone().sub(eye).normalize();
  const from = eye.clone().sub(ball.center);
  const b = from.dot(way), c = from.lengthSq() - ball.radiusM ** 2;
  const at = eye.clone().addScaledVector(way, -b - Math.sqrt(Math.max(0, b * b - c)));
  return { at, way: way.reflect(at.clone().sub(ball.center).divideScalar(ball.radiusM)) };
}

/** Points the camera at all that the eye can see in the glass. False when the eye is not before it. */
export function aimRoundMirror(camera: PerspectiveCamera, mirror: RoundMirror, eye: Vector3, farM: number): boolean {
  const { at: [x, y, z], glassM } = mirror;
  const ball = ballOf(mirror), normal = normalOf(mirror), middle = new Vector3(x, y, z);
  if (eye.clone().sub(middle).dot(normal) <= ball.bulgeM) return false;
  camera.position.copy(middle).addScaledVector(normal, ball.bulgeM + 0.01);
  const spots = [middle];
  for (let i = 0; i < 16; i++) {
    const across = Math.cos(i * Math.PI / 8) * glassM, up = Math.sin(i * Math.PI / 8) * glassM;
    spots.push(new Vector3(x + normal.z * across, y + up, z - normal.x * across));
  }
  const ways = spots.map((spot) => {
    const { at, way } = bounce(ball, eye, spot);
    return at.addScaledVector(way, USUAL_DISTANCE_M).sub(camera.position).normalize();
  });
  const axis = ways.reduce((sum, way) => sum.add(way), new Vector3());
  camera.lookAt(axis.normalize().add(camera.position));
  camera.updateMatrixWorld(true);
  const right = new Vector3(), up = new Vector3(), back = new Vector3();
  camera.matrixWorld.extractBasis(right, up, back);
  let half = 0;
  for (const way of ways) {
    const ahead = Math.max(1e-3, -way.dot(back));
    half = Math.max(half, Math.abs(way.dot(right)) / ahead, Math.abs(way.dot(up)) / ahead);
  }
  const edgeM = Math.min(WIDEST, half + ROOM) * NEAR_M;
  camera.near = NEAR_M;
  camera.far = farM;
  camera.projectionMatrix.makePerspective(-edgeM, edgeM, edgeM, -edgeM, NEAR_M, farM);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return true;
}
