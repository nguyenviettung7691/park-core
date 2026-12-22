import { Matrix4, Mesh, Vector3, type Object3D } from 'three';
import type { VehicleProfile } from '../contracts';

/** Four coplanar corners of a window, in vehicle-local metres (origin at the centre of mass, nose to -z). */
export type GlassPane = readonly [Vector3, Vector3, Vector3, Vector3];

/** Every shipped car model lists its windows as quads in this one (hidden) mesh. */
const GLAZING_NODE = 'StaticWindowFaces';

export function readGlassPanes(vehicle: Object3D): readonly GlassPane[] {
  const glazing = vehicle.getObjectByName(GLAZING_NODE);
  if (!(glazing instanceof Mesh)) return [];
  const position = glazing.geometry.getAttribute('position');
  vehicle.updateWorldMatrix(true, false);
  glazing.updateWorldMatrix(true, false);
  const toVehicle = new Matrix4().copy(vehicle.matrixWorld).invert().multiply(glazing.matrixWorld);
  const corner = (index: number) =>
    new Vector3().fromBufferAttribute(position, index).applyMatrix4(toVehicle);
  const panes: GlassPane[] = [];
  for (let i = 0; i + 3 < position.count; i += 4) {
    panes.push([corner(i), corner(i + 1), corner(i + 2), corner(i + 3)]);
  }
  return panes;
}

const meanZ = (pane: GlassPane) => pane.reduce((sum, { z }) => sum + z, 0) / 4;

/** The front pane, ordered bottom left, bottom right, top right, top left as the driver sees it. */
export function windscreenPane(panes: readonly GlassPane[]): GlassPane | null {
  if (panes.length === 0) return null;
  const front = panes.reduce((best, pane) => meanZ(pane) < meanZ(best) ? pane : best);
  const byHeight = [...front].sort((a, b) => a.y - b.y);
  const [bottomLeft, bottomRight] = byHeight.slice(0, 2).sort((a, b) => a.x - b.x);
  const [topLeft, topRight] = byHeight.slice(2).sort((a, b) => a.x - b.x);
  return [bottomLeft!, bottomRight!, topRight!, topLeft!];
}

export interface CabinVolume {
  /** Whether any part of the segment (vehicle-local ends) is inside the car. */
  crossedBy(from: Vector3, to: Vector3): boolean;
}

/** The body box, cut by the plane of every window, so the space over bonnet and boot is outside. */
export function createCabinVolume(profile: VehicleProfile, panes: readonly GlassPane[]): CabinVolume {
  const [width, height, length] = profile.bodySizeM;
  const front = -((1 - profile.frontWeightFraction) * profile.wheelbaseM + profile.frontOverhangM);
  const bottom = -profile.centerOfMassHeightM;
  // Half-spaces: a point is inside where normal . point <= offset.
  const planes: { readonly normal: Vector3; readonly offset: number }[] = [
    { normal: new Vector3(1, 0, 0), offset: width / 2 },
    { normal: new Vector3(-1, 0, 0), offset: width / 2 },
    { normal: new Vector3(0, 1, 0), offset: bottom + height },
    { normal: new Vector3(0, -1, 0), offset: -bottom },
    { normal: new Vector3(0, 0, 1), offset: front + length },
    { normal: new Vector3(0, 0, -1), offset: -front },
  ];
  const middle = new Vector3();
  for (const pane of panes) for (const corner of pane) middle.addScaledVector(corner, 1 / (4 * panes.length));
  for (const [a, b, c] of panes) {
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (normal.dot(middle) > normal.dot(a)) normal.negate();
    planes.push({ normal, offset: normal.dot(a) });
  }
  return {
    crossedBy(from, to) {
      // Clip the segment to the convex volume; something is left only if it passes through.
      let start = 0;
      let end = 1;
      for (const { normal, offset } of planes) {
        const a = normal.dot(from) - offset;
        const b = normal.dot(to) - offset;
        if (a >= 0 && b >= 0) return false;
        if (a > 0) start = Math.max(start, a / (a - b));
        else if (b > 0) end = Math.min(end, a / (a - b));
        if (start >= end) return false;
      }
      return true;
    },
  };
}
