import { Box3, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { BodyPose, Vec3Data, VehicleId } from '../contracts';
import type { PhysicsSnapshot, RenderFrame } from '../runtime-types';
import { loadVehicleGlb } from '../test/vehicle-glb';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { deriveGeometry } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';
import {
  GROUND_LAYER_M, SURROUND_REACH_M, SURROUND_SIDES, surroundArea, surroundJoins, surroundMounts, surroundShare, wheelGround,
} from './surround-camera';

const IDS: readonly VehicleId[] = ['sedan', 'cuv'];
const mountsOf = (id: VehicleId) =>
  surroundMounts(profiles[id], deriveVehicleAssetContract(profiles[id]).mirrors.right.positionM);

describe.each(IDS)('the four cameras of the %s', (id) => {
  const profile = profiles[id];
  const mounts = mountsOf(id);
  const joins = surroundJoins(profile);

  it('sit as high as on a real car, under any ceiling the car fits under', () => {
    expect(mounts.front[1]).toBe(0.65);
    expect(mounts.rear[1]).toBe(0.8);
    for (const side of ['left', 'right'] as const) {
      expect(mounts[side][1]).toBeGreaterThan(0.85);
      expect(mounts[side][1]).toBeLessThan(1.05);
    }
    expect(mounts.left).toEqual([-mounts.right[0], mounts.right[1], mounts.right[2]]);
  });

  it('sit just outside the car as it is drawn, at both ends', async () => {
    const drawn = new Box3().setFromObject(await loadVehicleGlb(id));
    expect(-mounts.front[2] + drawn.min.z).toBeGreaterThan(0);
    expect(-mounts.front[2] + drawn.min.z).toBeLessThan(0.05);
    expect(mounts.rear[2] - drawn.max.z).toBeGreaterThan(0);
    expect(mounts.rear[2] - drawn.max.z).toBeLessThan(0.05);
  });

  it('share every spot of the picture among them, and show nothing outside their area but under the car', () => {
    for (let x = -SURROUND_REACH_M; x <= SURROUND_REACH_M; x += 0.1) {
      for (let z = -SURROUND_REACH_M; z <= SURROUND_REACH_M; z += 0.1) {
        const shares = SURROUND_SIDES.map((side) => surroundShare(side, joins, x, z));
        expect(shares.reduce((sum, share) => sum + share, 0), `${x}, ${z}`).toBeCloseTo(1, 9);
        const underCar = Math.abs(x) < joins.sideM && z > -joins.frontM && z < joins.rearM;
        if (underCar) continue;
        SURROUND_SIDES.forEach((side, i) => {
          const area = surroundArea(side, joins);
          if (shares[i]! > 0) {
            expect(x >= area.x[0] - 1e-9 && x <= area.x[1] + 1e-9 && z >= area.z[0] - 1e-9 && z <= area.z[1] + 1e-9,
              `${side} ${x}, ${z}`).toBe(true);
          }
        });
      }
    }
  });

  it('hand over to each other softly at 45 degrees from the corners', () => {
    const corner = [joins.sideM, joins.rearM] as const;
    const rearShare = (deg: number) => surroundShare('rear', joins,
      corner[0] + 2 * Math.cos(deg * Math.PI / 180), corner[1] + 2 * Math.sin(deg * Math.PI / 180));
    expect(rearShare(45)).toBeCloseTo(0.5, 9);
    expect(rearShare(37)).toBe(0);
    expect(rearShare(53)).toBe(1);
    expect(rearShare(42)).toBeGreaterThan(0);
    expect(rearShare(42)).toBeLessThan(0.5);
  });
});

it('counts all that lies on a floor as the ground, and no curb or wheel stop', () => {
  // Paint is at most 30 mm up (docs/asset-pipeline.md), the lesson's highlight 40 mm. A wheel stop is 110 mm high.
  expect(GROUND_LAYER_M).toBeGreaterThan(0.045);
  expect(GROUND_LAYER_M).toBeLessThan(0.1);
});

describe('wheelGround', () => {
  /** A car whose tyres stand on a plane, while its body dips. */
  const frameOn = (id: VehicleId, ground: Matrix4, dipRad = 0): RenderFrame => {
    const profile = profiles[id];
    const mounts = deriveGeometry(profile).wheelMountsLocalM;
    const wheel = ([x, , z]: Vec3Data): BodyPose => ({
      positionM: new Vector3(x, profile.tireRadiusM, z).applyMatrix4(ground).toArray(), rotation: [0, 0, 0, 1],
    });
    const snapshot = {
      telemetry: { pose: {
        positionM: new Vector3(0, profile.centerOfMassHeightM, 0).applyMatrix4(ground).toArray(),
        rotation: [Math.sin(dipRad / 2), 0, 0, Math.cos(dipRad / 2)],
      } },
      wheelPoses: mounts.map(wheel),
    } as unknown as PhysicsSnapshot;
    return { previous: snapshot, current: snapshot, alpha: 0.5 };
  };

  it.each(IDS)('finds the ground under the tyres of the %s, level, turned, on a ramp and with its nose down', (id) => {
    const places = [
      new Matrix4(),
      new Matrix4().makeRotationY(2.1).setPosition(4, 0, -7),
      new Matrix4().makeRotationY(-0.6).multiply(new Matrix4().makeRotationX(Math.atan(1 / 8))).setPosition(-15, 1.4, 3),
    ];
    for (const place of places) for (const dip of [0, 0.5 * Math.PI / 180]) {
      const found = wheelGround(new Matrix4(), frameOn(id, place, dip), profiles[id]);
      found.elements.forEach((value, i) => { expect(value).toBeCloseTo(place.elements[i]!, 9); });
    }
  });

  it('moves smoothly between two steps of the physics', () => {
    const before = frameOn('cuv', new Matrix4()).previous;
    const after = frameOn('cuv', new Matrix4().makeTranslation(0, 0, -0.04)).current;
    const found = wheelGround(new Matrix4(), { previous: before, current: after, alpha: 0.25 }, profiles.cuv);
    expect(new Vector3().setFromMatrixPosition(found).z).toBeCloseTo(-0.01, 9);
  });
});
