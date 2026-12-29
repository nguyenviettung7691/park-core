import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import {
  deriveVehicleAssetContract, mirrorBoxes, windshieldHalfWidthM, windshields, type WindshieldSpec,
} from './asset-contract';
import { profiles } from './profiles';
import { deriveGeometry, vehicleFootprint } from './geometry';
import { headEyeLocal, headOffsetLocal, type SeatOffset } from '../views/head-pose';

describe('shared vehicle asset contract', () => {
  it('propagates changed dimensions, eye and mirror heights into dependent geometry', () => {
    const profile = { ...profiles.sedan, mirrorWidthM: 2.2, mirrorHeightM: 1.05,
      wheelbaseM: 2.8, frontOverhangM: 1, rearOverhangM: 1,
      bodySizeM: [1.9, 1.5, 4.8] as const, driverEyeLocalM: [-0.4, 0.7, -1] as const };
    const contract = deriveVehicleAssetContract(profile);
    const geometry = deriveGeometry(profile);
    expect(contract.driverEyeLocalM).toEqual(profile.driverEyeLocalM);
    // Side glass sits 4.4 cm above the mirror mount centre ((2.2 + 1.9) / 4, 1.05 - 0.52,
    // frontAxle + 0.35 - 0.585), inside its housing; the collider covers the glass.
    expect(contract.mirrors.left.positionM).toEqual([
      expect.closeTo(-1.025, 9), expect.closeTo(0.53 + 0.044, 9), expect.closeTo(-1.495, 9)]);
    const collider = geometry.mirrors[0];
    for (let axis = 0; axis < 3; axis++) {
      expect(Math.abs(contract.mirrors.left.positionM[axis]! - collider.centerLocalM[axis]!))
        .toBeLessThanOrEqual(collider.halfExtentsM[axis]!);
    }
    expect(contract.mirrors.rear.positionM[2]).toBeCloseTo(-1.56);
    expect(contract.rearDisplayM).toEqual(contract.mirrors.rear.positionM);
    expect(contract.bodyPhysicalZ[1] - contract.bodyPhysicalZ[0]).toBeCloseTo(4.8);
    const footprint = vehicleFootprint({ positionM: [0, 0, 0], rotation: [0, 0, 0, 1] }, profile);
    expect(footprint[0][0]).toBe(-1.1);
    expect(footprint[0][2]).toBeCloseTo(contract.bodyPhysicalZ[0]);
    const [box] = mirrorBoxes(profile);
    expect(box.centerLocalM[1] - box.halfExtentsM[1]).toBeLessThanOrEqual(0.53 - 0.05 + 1e-9);
    expect(box.centerLocalM[1] + box.halfExtentsM[1]).toBeGreaterThanOrEqual(0.53 + 0.05 - 1e-9);
  });

  it('places sedan and CUV mirrors ahead of the driver', () => {
    const sedan = deriveVehicleAssetContract(profiles.sedan);
    const eye = profiles.sedan.driverEyeLocalM;
    for (const id of ['left', 'right'] as const) {
      expect(sedan.mirrors[id].positionM[2]).toBeLessThan(eye[2] - 0.4);
    }
    expect(sedan.mirrors.rear.positionM).toEqual([
      expect.closeTo(0, 6), expect.closeTo(0.74, 6), expect.closeTo(-1.225, 6)]);
    expect(sedan.mirrors.rear.positionM[1]).toBeGreaterThan(eye[1] + 0.1);
    // CUV interior subtask: the same cabin view contract around its own eye.
    const cuv = deriveVehicleAssetContract(profiles.cuv);
    expect(cuv.mirrors.left.positionM).toEqual([
      expect.closeTo(-0.965, 4), expect.closeTo(0.524, 4), expect.closeTo(-1.3312, 4)]);
    expect(cuv.mirrors.left.positionM[2]).toBeLessThan(profiles.cuv.driverEyeLocalM[2] - 0.4);
    expect(cuv.mirrors.rear.positionM).toEqual([
      expect.closeTo(0, 4), expect.closeTo(0.82, 4), expect.closeTo(-1.1062, 4)]);
    expect(cuv.rearDisplayM).toEqual(cuv.mirrors.rear.positionM);
  });

  it('puts the camera screen in the middle of the dashboard, the same way from the eye in both cars (#201)', () => {
    for (const id of ['sedan', 'cuv'] as const) {
      const [, eyeY, eyeZ] = profiles[id].driverEyeLocalM;
      const { positionM, rotation, halfSizeM } = deriveVehicleAssetContract(profiles[id]).cameraScreen;
      expect(positionM).toEqual([0, expect.closeTo(eyeY - 0.219, 6), expect.closeTo(eyeZ - 0.668, 6)]);
      // The shape of the reversing camera's picture, which fills it.
      expect(halfSizeM).toEqual([0.128, 0.096]);
      // Turned a little to the driver, on the left, and leaned back.
      const facing = new Vector3(0, 0, 1).applyQuaternion(new Quaternion(...rotation));
      expect(Math.atan2(-facing.x, facing.z) * 180 / Math.PI).toBeCloseTo(5, 3);
      expect(Math.asin(facing.y) * 180 / Math.PI).toBeCloseTo(5, 3);
    }
  });

  it('rejects inconsistent dimensions instead of silently rescaling the asset', () => {
    expect(() => deriveVehicleAssetContract({ ...profiles.sedan, wheelbaseM: 3 }))
      .toThrow('axle/overhang');
    expect(() => deriveVehicleAssetContract({ ...profiles.sedan, mirrorHeightM: NaN }))
      .toThrow('mirrorHeightM');
  });
});

const DEG = Math.PI / 180;

function glassFrame(contract: ReturnType<typeof deriveVehicleAssetContract>, id: 'rear' | 'left' | 'right') {
  const spec = contract.mirrors[id];
  const q = new Quaternion(...spec.rotation);
  return {
    spec,
    center: new Vector3(...spec.positionM),
    normal: new Vector3(0, 0, 1).applyQuaternion(q),
    right: new Vector3(1, 0, 0).applyQuaternion(q),
    up: new Vector3(0, 1, 0).applyQuaternion(q),
  };
}

/** Direction the eye sees by way of a point on the glass (vehicle-local). */
function reflectedRay(eye: Vector3, normal: Vector3, onGlass: Vector3): Vector3 {
  const incoming = onGlass.clone().sub(eye).normalize();
  return incoming.addScaledVector(normal, -2 * incoming.dot(normal));
}

/** Horizontal angle of a ray from straight back (+Z); positive is towards -X (left). */
function outwardLeftDeg(ray: Vector3): number {
  return Math.atan2(-ray.x, ray.z) / DEG;
}

describe.each(['sedan', 'cuv'] as const)('%s mirror glass contract', (id) => {
  const contract = deriveVehicleAssetContract(profiles[id]);
  const eye = new Vector3(...profiles[id].driverEyeLocalM);

  it('sizes and convexity match the spec', () => {
    expect(contract.mirrors.rear.halfSizeM).toEqual([0.12, 0.03]);
    expect(contract.mirrors.left.halfSizeM).toEqual([0.11, 0.065]);
    expect(contract.mirrors.right.halfSizeM).toEqual([0.11, 0.065]);
    expect(contract.mirrors.rear.convexity).toBe(1);
    expect(contract.mirrors.left.convexity).toBe(1);
    expect(contract.mirrors.right.convexity).toBe(1.3);
  });

  it('side mirrors show a sliver of the flank on the inner edge', () => {
    for (const [mirror, side] of [['left', -1], ['right', 1]] as const) {
      const glass = glassFrame(contract, mirror);
      const span = glass.spec.halfSizeM[0] * glass.spec.convexity;
      const edges = [1, -1].map((sign) => glass.center.clone().addScaledVector(glass.right, sign * span));
      const [inner, outer] = Math.abs(edges[0]!.x) < Math.abs(edges[1]!.x) ? edges : [edges[1]!, edges[0]!];
      // Positive = outward on this mirror's side of the car.
      const outward = (point: Vector3) => -side * outwardLeftDeg(reflectedRay(eye, glass.normal, point));
      expect(outward(inner!), mirror).toBeCloseTo(-1, 1);
      expect(outward(outer!), mirror).toBeGreaterThan(0);
      const centre = outward(glass.center);
      expect(centre, mirror).toBeGreaterThan(3);
      expect(centre, mirror).toBeLessThan(mirror === 'left' ? 8 : 9);
    }
  });

  it('pitches side centre rays 3° down and the rear ray 2° down, straight back', () => {
    for (const [mirror, pitch] of [['left', -3], ['right', -3], ['rear', -2]] as const) {
      const glass = glassFrame(contract, mirror);
      const ray = reflectedRay(eye, glass.normal, glass.center);
      expect(Math.asin(ray.y) / DEG, mirror).toBeCloseTo(pitch, 1);
    }
    const rear = glassFrame(contract, 'rear');
    expect(outwardLeftDeg(reflectedRay(eye, rear.normal, rear.center))).toBeCloseTo(0, 1);
  });

  it('glass rotations are unit, finite, roll-free and face the eye', () => {
    for (const mirror of ['rear', 'left', 'right'] as const) {
      const glass = glassFrame(contract, mirror);
      expect(glass.spec.rotation.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...glass.spec.rotation)).toBeCloseTo(1, 9);
      expect(glass.right.y, mirror).toBeCloseTo(0, 9);
      expect(glass.up.y, mirror).toBeGreaterThan(0.9);
      expect(eye.clone().sub(glass.center).dot(glass.normal), mirror).toBeGreaterThan(0);
    }
  });
});

describe.each(['sedan', 'cuv'] as const)('%s seat range and head clearance contract', (id) => {
  const profile = profiles[id];
  const contract = deriveVehicleAssetContract(profile);
  const corners: SeatOffset[] = [];
  for (const foreAftM of contract.seatRangeM.foreAft) {
    for (const heightM of contract.seatRangeM.height) corners.push({ foreAftM, heightM });
  }
  const yawsRad: number[] = [];
  for (let deg = -160; deg <= 110; deg += 2) yawsRad.push(deg * Math.PI / 180);

  it('seat range matches spec, narrowed only where the exported cockpit requires it', () => {
    expect(contract.seatRangeM.foreAft).toEqual([-0.1, 0.1]);
    // CUV: +5 cm brought the looking-back eye within 0.11 m of the headliner (head-clearance.test.ts).
    expect(contract.seatRangeM.height).toEqual(id === 'cuv' ? [-0.03, 0.03] : [-0.03, 0.05]);
  });

  it('keeps >= 1 cm between every raw eye and the clearance box', () => {
    const { minM, maxM } = contract.headClearance;
    const base = profile.driverEyeLocalM;
    for (const seat of corners) for (const yaw of yawsRad) {
      const o = headOffsetLocal(yaw);
      const raw = [base[0] + o[0], base[1] + seat.heightM + o[1], base[2] + seat.foreAftM + o[2]];
      for (let axis = 0; axis < 3; axis++) {
        expect(raw[axis]! - minM[axis]!, `axis ${axis} min`).toBeGreaterThanOrEqual(0.01 - 1e-9);
        expect(maxM[axis]! - raw[axis]!, `axis ${axis} max seat ${JSON.stringify(seat)} yaw ${yaw}`)
          .toBeGreaterThanOrEqual(0.01 - 1e-9);
      }
    }
  });

  it('eye stays in front of every mirror glass', () => {
    for (const seat of corners) for (const yaw of yawsRad) {
      const eye = headEyeLocal(profile.driverEyeLocalM, seat, yaw, contract.headClearance);
      for (const mirror of ['rear', 'left', 'right'] as const) {
        const spec = contract.mirrors[mirror];
        const q = new Quaternion(...spec.rotation);
        const normal = new Vector3(0, 0, 1).applyQuaternion(q);
        const distance = new Vector3(...eye).sub(new Vector3(...spec.positionM)).dot(normal);
        expect(distance, `${mirror} seat ${JSON.stringify(seat)} yaw ${yaw}`).toBeGreaterThan(0.05);
      }
    }
  });

  it('clearance box contains default eye with full offsets', () => {
    const { minM, maxM } = contract.headClearance;
    const base = profile.driverEyeLocalM;
    for (const seat of corners) for (const yaw of yawsRad) {
      const o = headOffsetLocal(yaw);
      const raw = [base[0] + o[0], base[1] + seat.heightM + o[1], base[2] + seat.foreAftM + o[2]];
      for (let axis = 0; axis < 3; axis++) {
        expect(raw[axis]!, `axis ${axis} seat ${JSON.stringify(seat)} yaw ${yaw}`).toBeGreaterThanOrEqual(minM[axis]! - 1e-9);
        expect(raw[axis]!).toBeLessThanOrEqual(maxM[axis]! + 1e-9);
      }
    }
  });
});

describe('windshield and wiper contract', () => {
  function tip(spec: WindshieldSpec, blade: 0 | 1, angle: number): [number, number] {
    const { pivotXM, lengthM } = spec.blades[blade];
    return [pivotXM + lengthM * Math.cos(angle), spec.pivotYM + lengthM * Math.sin(angle)];
  }

  it.each(['sedan', 'cuv'] as const)('sweeps at least 70%% of the %s windshield', (id) => {
    const spec = windshields[id];
    let glass = 0, swept = 0;
    for (let i = 0; i < 200; i++) for (let j = 0; j < 100; j++) {
      const x = ((i + 0.5) / 100 - 1) * spec.halfWidthBottomM, y = (j + 0.5) / 100 * spec.heightM;
      if (Math.abs(x) > windshieldHalfWidthM(spec, y)) continue;
      glass++;
      if (spec.blades.some(({ pivotXM, lengthM }) => {
        const angle = Math.atan2(y - spec.pivotYM, x - pivotXM);
        return Math.hypot(x - pivotXM, y - spec.pivotYM) <= lengthM &&
          angle >= spec.restRad && angle <= spec.restRad + spec.sweepRad;
      })) swept++;
    }
    expect(swept / glass).toBeGreaterThanOrEqual(0.7);
  });

  it.each(['sedan', 'cuv'] as const)('keeps every %s blade tip on the glass', (id) => {
    const spec = windshields[id];
    for (const blade of [0, 1] as const) for (let k = 0; k <= 30; k++) {
      const [x, y] = tip(spec, blade, spec.restRad + spec.sweepRad * k / 30);
      expect(y).toBeLessThanOrEqual(spec.heightM);
      if (y >= 0) expect(Math.abs(x)).toBeLessThanOrEqual(windshieldHalfWidthM(spec, y));
    }
  });

  it.each(['sedan', 'cuv'] as const)('rests the parallel %s blades at least 3 cm apart', (id) => {
    const spec = windshields[id];
    const apart = (spec.blades[1].pivotXM - spec.blades[0].pivotXM) * Math.sin(spec.restRad);
    expect(apart).toBeGreaterThanOrEqual(0.03);
  });
});
