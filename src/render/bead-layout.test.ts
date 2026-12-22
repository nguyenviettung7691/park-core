import { Group, Matrix4, Mesh, Triangle, Vector3, type Object3D } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { parseGlb } from '../test/parse-glb';
import { windshieldHalfWidthM, windshields } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import { sampleBeads, windshieldBead, type Bead } from './bead-layout';

const SURFACES = ['Body', 'Hood', 'Cabin', 'Windshield', 'RearWindow', 'StaticWindowFaces'];

function surfaceTriangles(vehicle: Object3D): Triangle[] {
  vehicle.updateMatrixWorld(true);
  const toExterior = vehicle.getObjectByName('Exterior')!.matrixWorld.clone().invert();
  return SURFACES.flatMap((name) => {
    const mesh = vehicle.getObjectByName(name) as Mesh;
    const matrix = new Matrix4().multiplyMatrices(toExterior, mesh.matrixWorld);
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex()!;
    const corner = (i: number) => new Vector3().fromBufferAttribute(position, index.getX(i)).applyMatrix4(matrix);
    return Array.from({ length: index.count / 3 }, (_, i) =>
      new Triangle(corner(i * 3), corner(i * 3 + 1), corner(i * 3 + 2)));
  });
}

describe.each(['sedan', 'cuv'] as const)('%s bead layout', (id) => {
  const glass = windshields[id], profile = profiles[id];
  let vehicle: Object3D;
  let beads: readonly Bead[];
  beforeAll(async () => {
    vehicle = (await parseGlb(buildGlb(id))).children[0]!;
    beads = sampleBeads(vehicle, glass, 1500, 1);
  });

  it('is repeatable and gives the requested number of 2 to 6 mm beads', () => {
    expect(beads).toHaveLength(1500);
    expect(sampleBeads(vehicle, glass, 1500, 1)).toEqual(beads);
    for (const { radiusM } of beads) {
      expect(radiusM).toBeGreaterThanOrEqual(0.002);
      expect(radiusM).toBeLessThanOrEqual(0.006);
    }
  });

  it('puts every bead on a surface, facing outward', () => {
    const triangles = surfaceTriangles(vehicle), closest = new Vector3();
    for (const bead of beads.slice(0, 400)) {
      const point = new Vector3(...bead.position);
      const distance = Math.min(...triangles.map((t) => t.closestPointToPoint(point, closest).distanceTo(point)));
      expect(distance).toBeLessThan(0.001);
      expect(Math.hypot(...bead.normal)).toBeCloseTo(1, 6);
    }
    for (const { position: [x, y, z], normal } of beads) {
      expect(normal[1]).toBeGreaterThanOrEqual(-0.3);
      if (Math.abs(normal[0]) > 0.9) expect(Math.sign(normal[0])).toBe(Math.sign(x));
      if (normal[2] < -0.9) expect(z).toBeLessThan(0);
      if (normal[2] > 0.9) expect(z).toBeGreaterThan(0);
      expect(Number.isFinite(y)).toBe(true);
    }
  });

  it('leaves the windshield glass and the wheel wells dry', () => {
    const s = Math.sin(glass.slopeRad), c = Math.cos(glass.slopeRad);
    const axles = [-(1 - profile.frontWeightFraction) * profile.wheelbaseM,
      profile.frontWeightFraction * profile.wheelbaseM];
    for (const { position: [x, localY, z] } of beads) {
      const y = localY + profile.centerOfMassHeightM;
      const dy = y - glass.footM[1], dz = z - glass.footM[2];
      const up = dy * s + dz * c, out = dy * c - dz * s;
      const onGlass = Math.abs(out) < 0.005 && up > 0.002 && up < glass.heightM - 0.002 &&
        Math.abs(x) < windshieldHalfWidthM(glass, up) - 0.002;
      expect(onGlass).toBe(false);
      const inWell = Math.abs(x) < 0.6 && y < 2 * profile.tireRadiusM &&
        axles.some((axle) => Math.abs(z - axle) < profile.tireRadiusM);
      expect(inWell).toBe(false);
    }
  });

  it('covers the whole car even with a few hundred beads', () => {
    const few = beads.slice(0, 300);
    const count = (test: (bead: Bead) => boolean) => few.filter(test).length;
    const height = (bead: Bead) => bead.position[1] + profile.centerOfMassHeightM;
    expect(count(({ normal }) => normal[0] < -0.8)).toBeGreaterThan(20);
    expect(count(({ normal }) => normal[0] > 0.8)).toBeGreaterThan(20);
    expect(count((b) => b.normal[1] > 0.9 && height(b) > 1.3)).toBeGreaterThan(20);
    expect(count((b) => b.normal[1] > 0.8 && b.position[2] < glass.footM[2])).toBeGreaterThan(5);
    expect(count((b) => b.normal[2] > 0.3 && height(b) > glass.footM[1] + 0.05)).toBeGreaterThan(3);
  });

  it('places a windshield drop on the glass plane', () => {
    const bead = windshieldBead({ xM: 0.2, yM: 0.3, radiusM: 0.004 }, glass, profile.centerOfMassHeightM);
    const closest = new Vector3(), point = new Vector3(...bead.position);
    const distance = Math.min(...surfaceTriangles(vehicle)
      .map((t) => t.closestPointToPoint(point, closest).distanceTo(point)));
    expect(distance).toBeLessThan(0.002);
    expect(bead.position[0]).toBeCloseTo(0.2, 9);
    expect(bead.normal[1]).toBeGreaterThan(0);
    expect(bead.normal[2]).toBeLessThan(0);
    expect(bead.radiusM).toBe(0.004);
  });
});

it('gives no beads for a model without the car surfaces', () => {
  expect(sampleBeads(new Group(), windshields.sedan, 100, 1)).toEqual([]);
});
