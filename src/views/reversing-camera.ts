import { Euler, Quaternion, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import type { VehicleId, VehicleProfile, VehicleTelemetry } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { bentSpot, type Lens } from './lens';
import { REVERSING_ASPECT } from './layout';
import { sampleTrajectory } from './trajectory';

/* The reversing camera (#164): where it sits, what its lens shows, and the lines drawn over its picture. */

export const REVERSING_LENS: Lens = { widthDeg: 125, straightness: 0.65, aspect: REVERSING_ASPECT };

const HEIGHT_M = 0.8;
const DOWN_RAD = 45 * Math.PI / 180;
/** Behind the centre of mass, just outside the bumper as it is drawn: any further in shows the car's inside. */
const BEHIND_M: Readonly<Record<VehicleId, number>> = { sedan: 2.365, cuv: 2.24 };

/** A place in the picture, from 0 to 1 from its top left. */
export type Spot = readonly [x: number, y: number];

/** The coloured distance zones behind the car, nearest first. */
export const DISTANCE_ZONES = [
  { name: 'red', fromM: 0, toM: 0.5 },
  { name: 'yellow', fromM: 0.5, toM: 1.5 },
  { name: 'green', fromM: 1.5, toM: 3 },
] as const;

/** From the centre of mass back to the body that touches things: the one the sensors measure from. */
export const rearEndM = (profile: VehicleProfile): number =>
  profile.frontWeightFraction * profile.wheelbaseM + profile.rearOverhangM;

const mountLocal = (profile: VehicleProfile): Vector3 =>
  new Vector3(0, HEIGHT_M - profile.centerOfMassHeightM, BEHIND_M[profile.id]);
/** Turned round to look back, then down. */
const mountTurn = new Quaternion().setFromEuler(new Euler(0, Math.PI, 0))
  .multiply(new Quaternion().setFromEuler(new Euler(-DOWN_RAD, 0, 0)));
const mountTurnBack = mountTurn.clone().invert();

/** Puts the camera on the car as the car is drawn. */
export function placeReversingCamera(camera: PerspectiveCamera, vehicle: Object3D, profile: VehicleProfile): void {
  camera.position.copy(mountLocal(profile)).applyQuaternion(vehicle.quaternion).add(vehicle.position);
  camera.quaternion.copy(vehicle.quaternion).multiply(mountTurn);
  camera.updateMatrixWorld(true);
}

/**
 * Where the picture shows a point `rightM` of the car's middle, `behindM` behind its rear end and `upM`
 * above the ground it stands on. The picture is a mirror image: the car's left is on the left.
 */
export function reversingSpot(profile: VehicleProfile, rightM: number, behindM: number, upM = 0): Spot | null {
  const { x, y, z } = new Vector3(rightM, upM - profile.centerOfMassHeightM, rearEndM(profile) + behindM)
    .sub(mountLocal(profile)).applyQuaternion(mountTurnBack);
  const spot = bentSpot(REVERSING_LENS, [x, y, z]);
  return spot && [1 - spot[0], spot[1]];
}

const line = (profile: VehicleProfile, points: readonly (readonly [rightM: number, behindM: number])[]): Spot[] =>
  points.map(([right, behind]) => reversingSpot(profile, right, behind)).filter((spot) => spot !== null);

const steps = (from: number, to: number, count: number): number[] =>
  Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);

export interface DistanceGuide {
  readonly zone: typeof DISTANCE_ZONES[number]['name'];
  readonly toM: number;
  /** Down the car's left side, across, and up its right side. */
  readonly line: readonly Spot[];
  /** Where the line across meets the car's right side: the place for its label. */
  readonly corner: Spot;
}

/** The fixed lines: as wide as the car, mirrors folded out, straight behind it. */
export function distanceGuides(profile: VehicleProfile): readonly DistanceGuide[] {
  const half = profile.mirrorWidthM / 2;
  return DISTANCE_ZONES.map(({ name, fromM, toM }) => ({
    zone: name,
    toM,
    line: line(profile, [
      ...steps(fromM, toM, 12).map((behind) => [-half, behind] as const),
      ...steps(-half, half, 16).map((right) => [right, toM] as const),
      ...steps(toM, fromM, 12).map((behind) => [half, behind] as const),
    ]),
    corner: reversingSpot(profile, half, toM)!,
  }));
}

export interface PathGuides {
  readonly left: readonly Spot[];
  readonly right: readonly Spot[];
}

/** The bending lines: the way of the car's two rear corners in the path estimate. */
export function pathGuides(
  telemetry: VehicleTelemetry, profile: VehicleProfile, boxes: readonly ColliderBox[],
): PathGuides {
  const [carX, , carZ] = telemetry.pose.positionM;
  const cos = Math.cos(telemetry.headingRad), sin = Math.sin(telemetry.headingRad);
  const rear = rearEndM(profile);
  const samples = sampleTrajectory(telemetry, profile, boxes);
  const way = (corner: 2 | 3) => line(profile, samples.map(({ envelope }) => {
    const x = envelope[corner][0] - carX, z = envelope[corner][2] - carZ;
    return [x * cos - z * sin, x * sin + z * cos - rear] as const;
  }));
  return { left: way(3), right: way(2) };
}
