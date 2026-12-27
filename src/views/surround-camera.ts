import { Matrix4, Vector3 } from 'three';
import type { Vec3Data, VehicleId, VehicleProfile } from '../contracts';
import type { RenderFrame } from '../runtime-types';

/*
 * The 360° camera (#165): where its four cameras sit and which of them shows what. All places are in the
 * car's ground frame: x to its right, y up from the ground its tyres stand on, z back from under its centre of mass.
 */

/** The picture shows this far ahead, behind and to each side of the middle of the car, turned with it. */
export const SURROUND_REACH_M = 5;
/**
 * What lies lower counts as the ground: paint (up to 30 mm), the soft patches under cars (35) and the lesson's purple
 * areas (up to 40). It is drawn from straight above, so it is in its true place whatever its height.
 */
export const GROUND_LAYER_M = 0.05;

export const SURROUND_SIDES = ['front', 'rear', 'left', 'right'] as const;
export type SurroundSide = typeof SURROUND_SIDES[number];

/** How far the car is drawn ahead of and behind its centre of mass: further ahead than the body that touches things. */
const DRAWN_M: Readonly<Record<VehicleId, { readonly front: number; readonly rear: number }>> = {
  sedan: { front: 2.35, rear: 2.41 }, cuv: { front: 2.225, rear: 2.285 },
};
/** As on real cars: in the grille, over the number plate and under both mirrors. */
const FRONT_HEIGHT_M = 0.65, REAR_HEIGHT_M = 0.8, UNDER_MIRROR_M = 0.07;
const OUTSIDE_M = 0.02;
/** The joins start inside the car's corners and run out at 45 degrees. */
const JOIN_INSIDE_M = 0.15;
/** The tangent of 7 degrees: over 14 in all, one camera's picture gives way to the next. */
const JOIN_HALF_WIDTH = 0.123;

/** Where each camera sits. All four look straight down. */
export function surroundMounts(profile: VehicleProfile, mirrorRightM: Vec3Data): Readonly<Record<SurroundSide, Vec3Data>> {
  const { front, rear } = DRAWN_M[profile.id];
  const [x, , z] = mirrorRightM, underMirror = profile.mirrorHeightM - UNDER_MIRROR_M;
  return {
    front: [0, FRONT_HEIGHT_M, -front - OUTSIDE_M],
    rear: [0, REAR_HEIGHT_M, rear + OUTSIDE_M],
    left: [-x, underMirror, z],
    right: [x, underMirror, z],
  };
}

/** Where the joins start: how far to either side of the middle, ahead of it and behind it. */
export interface SurroundJoins { readonly sideM: number; readonly frontM: number; readonly rearM: number }

export function surroundJoins(profile: VehicleProfile): SurroundJoins {
  const { front, rear } = DRAWN_M[profile.id];
  return { sideM: profile.bodySizeM[0] / 2 - JOIN_INSIDE_M, frontM: front - JOIN_INSIDE_M, rearM: rear - JOIN_INSIDE_M };
}

/** How much of the picture at (x, z) comes from one camera, from 0 to 1. The shader does the same sums. */
export function surroundShare(side: SurroundSide, joins: SurroundJoins, x: number, z: number): number {
  const across = Math.abs(x) - joins.sideM, along = z < 0 ? -z - joins.frontM : z - joins.rearM;
  // The quotient is the tangent of the angle from the join.
  const t = along <= 0 ? 0 : across <= 0 ? 1
    : Math.min(1, Math.max(0, (along - across) / (along + across) / (2 * JOIN_HALF_WIDTH) + 0.5));
  const lengthwise = t * t * (3 - 2 * t);
  if (side === 'front' || side === 'rear') return (side === 'front') === (z < 0) ? lengthwise : 0;
  return (side === 'left') === (x < 0) ? 1 - lengthwise : 0;
}

export const SHARE_GLSL = `
float lengthwise(vec2 at, vec3 joins) {
  float across = abs(at.x) - joins.x, along = at.y < 0.0 ? -at.y - joins.y : at.y - joins.z;
  return along <= 0.0 ? 0.0 : across <= 0.0 ? 1.0
    : smoothstep(-${JOIN_HALF_WIDTH}, ${JOIN_HALF_WIDTH}, (along - across) / (along + across));
}`;

/** A rectangle of ground: from and to, along x and along z. */
export interface GroundArea { readonly x: readonly [number, number]; readonly z: readonly [number, number] }

/** What one camera has to show. Its inner edge lies under the picture of the car. */
export function surroundArea(side: SurroundSide, joins: SurroundJoins): GroundArea {
  const all = [-SURROUND_REACH_M, SURROUND_REACH_M] as const;
  switch (side) {
    case 'front': return { x: all, z: [-SURROUND_REACH_M, -joins.frontM] };
    case 'rear': return { x: all, z: [joins.rearM, SURROUND_REACH_M] };
    case 'left': return { x: [-SURROUND_REACH_M, -joins.sideM], z: all };
    case 'right': return { x: [joins.sideM, SURROUND_REACH_M], z: all };
  }
}

const wheels = [new Vector3(), new Vector3(), new Vector3(), new Vector3()] as const;
const next = new Vector3(), right = new Vector3(), up = new Vector3(), back = new Vector3(), origin = new Vector3();

/**
 * Writes the car's ground frame to `out`. It follows the tyres and not the body, which dips by half a degree when the
 * car brakes: that alone would move a line 2 m away by 4 cm.
 */
export function wheelGround(out: Matrix4, { previous, current, alpha }: RenderFrame, profile: VehicleProfile): Matrix4 {
  wheels.forEach((wheel, i) => {
    wheel.set(...previous.wheelPoses[i]!.positionM).lerp(next.set(...current.wheelPoses[i]!.positionM), alpha);
  });
  const [frontLeft, frontRight, rearLeft, rearRight] = wheels;
  right.copy(frontRight).add(rearRight).sub(frontLeft).sub(rearLeft).normalize();
  back.copy(rearLeft).add(rearRight).sub(frontLeft).sub(frontRight);
  up.crossVectors(back, right).normalize();
  back.crossVectors(right, up);
  const front = profile.frontWeightFraction / 2, rear = 0.5 - front;
  origin.set(0, 0, 0).addScaledVector(frontLeft, front).addScaledVector(frontRight, front)
    .addScaledVector(rearLeft, rear).addScaledVector(rearRight, rear).addScaledVector(up, -profile.tireRadiusM);
  return out.makeBasis(right, up, back).setPosition(origin);
}
