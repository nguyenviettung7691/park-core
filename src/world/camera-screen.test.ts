import { Mesh, MeshBasicMaterial, Quaternion, Raycaster, Vector3, type Group, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { parseGlb } from '../test/parse-glb';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import { headEyeLocal } from '../views/head-pose';

/* The camera screen in the exported cars (#201): where it is, and that nothing stands before it. */

const steps = (from: number, to: number, count: number) =>
  Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);

/** What the driver can see: parked cars' windows are in the file as well, but never drawn in a drive. */
function cockpitOf(root: Group): Object3D[] {
  const meshes: Object3D[] = [];
  root.traverse((node) => { if (node instanceof Mesh && node.name !== 'ParkedGlazing') meshes.push(node); });
  return meshes;
}

describe.each(['sedan', 'cuv'] as const)('the camera screen of the %s', (id) => {
  const contract = deriveVehicleAssetContract(profiles[id]);
  const { positionM, rotation, halfSizeM } = contract.cameraScreen;
  const load = async () => {
    const root = await parseGlb(buildGlb(id));
    root.updateMatrixWorld(true);
    const glass = root.getObjectByName('CameraScreen');
    if (!(glass instanceof Mesh)) throw new Error('CameraScreen missing');
    return { root, glass };
  };

  it('is a flat glass where the contract says, with the whole picture on its front and dark by itself', async () => {
    const { glass } = await load();
    expect(glass.getWorldPosition(new Vector3()).distanceTo(new Vector3(...positionM))).toBeLessThan(1e-4);
    expect(glass.getWorldQuaternion(new Quaternion()).angleTo(new Quaternion(...rotation))).toBeLessThan(1e-3);
    const { position, uv, color } = glass.geometry.attributes;
    for (let i = 0; i < position!.count; i++) {
      expect(position!.getX(i)).toBeCloseTo((2 * uv!.getX(i) - 1) * halfSizeM[0], 6);
      expect(position!.getY(i)).toBeCloseTo((2 * uv!.getY(i) - 1) * halfSizeM[1], 6);
      expect(position!.getZ(i)).toBe(0);
      // In the menu nothing draws a picture on it.
      expect(Math.max(color!.getX(i), color!.getY(i), color!.getZ(i))).toBeLessThan(0.02);
    }
    expect((glass.material as MeshBasicMaterial).side).toBe(0);
  });

  it('is hidden by nothing in the car, however the seat and the steering wheel stand', async () => {
    const { root, glass } = await load();
    const meshes = cockpitOf(root);
    const wheel = root.getObjectByName('SteeringWheelPivot')!;
    const { foreAft, height } = contract.seatRangeM;
    const ray = new Raycaster();
    const hidden: string[] = [];
    for (const turned of steps(0, Math.PI, 6)) {
      wheel.rotation.z = turned;
      root.updateMatrixWorld(true);
      for (const foreAftM of steps(...foreAft, 2)) for (const heightM of steps(...height, 2)) {
        const eye = new Vector3(...headEyeLocal(contract.driverEyeLocalM, { foreAftM, heightM }, 0, contract.headClearance));
        for (const x of steps(-0.98, 0.98, 8)) for (const y of steps(-0.98, 0.98, 6)) {
          const spot = glass.localToWorld(new Vector3(x * halfSizeM[0], y * halfSizeM[1], 0));
          ray.set(eye, spot.sub(eye).normalize());
          const first = ray.intersectObjects(meshes, false)[0]?.object.name;
          if (first !== 'CameraScreen') hidden.push(`${first} at ${x.toFixed(1)}, ${y.toFixed(1)} from ${foreAftM}, ${heightM}`);
        }
      }
    }
    expect(hidden).toEqual([]);
  });

  it('leaves the gauges and the way over the hood free', async () => {
    const { root, glass } = await load();
    const eye = new Vector3(...contract.driverEyeLocalM);
    const meshes = cockpitOf(root);
    const seen = (name: string) => {
      const lamp = root.getObjectByName(name) as Mesh;
      lamp.geometry.computeBoundingBox();
      const spot = lamp.localToWorld(lamp.geometry.boundingBox!.getCenter(new Vector3()));
      const ray = new Raycaster(eye, spot.clone().sub(eye).normalize(), 0, spot.distanceTo(eye) + 0.01);
      return ray.intersectObjects(meshes, false).map(({ object }) => object.name);
    };
    for (const name of ['GearLampR', 'IndicatorRightLamp', 'HazardLamp', 'ParkingBrakeLamp']) {
      expect(seen(name), name).not.toContain('CameraScreen');
    }
    // No higher than the hood over the gauges, 0.14 m under the eye.
    const top = glass.localToWorld(new Vector3(0, halfSizeM[1] + 0.008, 0));
    expect(eye.y - top.y).toBeGreaterThan(0.11);
  });
});
