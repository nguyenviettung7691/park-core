import {
  BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Quaternion, Vector3, type DataTexture, type Object3D,
} from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { EnvironmentId, VehicleId } from '../contracts';
import { MIRROR_EXCLUDED_LAYER, OVERHEAD_EXCLUDED_LAYER, type ColliderBox } from '../runtime-types';
import { loadVehicleGlb } from '../test/vehicle-glb';
import { profiles } from '../vehicle/profiles';
import { collidersForEnvironment } from '../world/colliders';
import { mapLayouts } from '../world/maps/index';
import { boxQuaternion, topSurfaceY } from '../world/oriented-box';
import { createCarShadows, type CarShadows, type CarShadowsOptions } from './car-shadows';
import { createNpcCar } from './npc-car';
import { createParkedVehicle } from './parked-vehicle';

const FLAT: readonly ColliderBox[] = [
  { id: 'ground', kind: 'ground', centerM: [0, -0.5, 0], halfExtentsM: [40, 0.5, 40], yawRad: 0 },
];
const CURB: ColliderBox = { id: 'curb', kind: 'curb', centerM: [2, 0.055, 0], halfExtentsM: [1, 0.055, 20], yawRad: 0 };
/** The highest that any map draws something on a floor (the park's lay-bys). */
const HIGHEST_PAINT_M = 0.03;
const GONE_M = 0.4;

const templates = {} as Record<VehicleId, Group>;
beforeAll(async () => {
  for (const id of ['sedan', 'cuv'] as const) templates[id] = await loadVehicleGlb(id);
});

/** The learner's car standing with its tyres on (x, y, z), nose to -z before it turns. */
function learnerAt(x: number, y: number, z: number, yawRad = 0, pitchRad = 0, id: VehicleId = 'sedan'): Object3D {
  const car = templates[id].clone(true);
  car.quaternion.set(...boxQuaternion(yawRad, pitchRad));
  car.position.set(x, y, z).add(new Vector3(0, profiles[id].centerOfMassHeightM, 0).applyQuaternion(car.quaternion));
  return car;
}

function shadowsOf(options: Partial<CarShadowsOptions> = {}): CarShadows {
  return createCarShadows({
    boxes: FLAT, learner: learnerAt(0, 0, 0), profile: profiles.sedan, npcCars: [], parkedCars: [], ...options,
  });
}

/** Triangles now drawn: corners in the world and places on the texture. */
function triangles({ mesh }: CarShadows) {
  const { index, attributes, drawRange } = mesh.geometry;
  return Array.from({ length: drawRange.count / 3 }, (_, t) => [0, 1, 2].map((corner) => {
    const at = index!.getX(t * 3 + corner);
    return {
      at: new Vector3().fromBufferAttribute(attributes.position!, at),
      u: attributes.uv!.getX(at), v: attributes.uv!.getY(at),
    };
  }) as [Corner, Corner, Corner]);
}
interface Corner { readonly at: Vector3; readonly u: number; readonly v: number }

/** Where the patches lie over (x, z), and how dark they are there: 0 for nothing, 1 for as dark as they get. */
function patchAt(shadows: CarShadows, x: number, z: number): { y: number; shade: number } | null {
  const { image: { data, width, height } } = (shadows.mesh.material as MeshBasicMaterial).map as DataTexture;
  let found: { y: number; shade: number } | null = null;
  for (const [a, b, c] of triangles(shadows)) {
    const area = (b.at.x - a.at.x) * (c.at.z - a.at.z) - (c.at.x - a.at.x) * (b.at.z - a.at.z);
    if (Math.abs(area) < 1e-9) continue;
    const s = ((x - a.at.x) * (c.at.z - a.at.z) - (c.at.x - a.at.x) * (z - a.at.z)) / area;
    const t = ((b.at.x - a.at.x) * (z - a.at.z) - (x - a.at.x) * (b.at.z - a.at.z)) / area;
    if (s < -1e-6 || t < -1e-6 || s + t > 1 + 1e-6) continue;
    const mix = (of: (corner: Corner) => number) => of(a) + (of(b) - of(a)) * s + (of(c) - of(a)) * t;
    const texel = (part: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(part * size)));
    const at = texel(mix(({ v }) => v), height) * width + texel(mix(({ u }) => u), width);
    found = { y: mix((corner) => corner.at.y), shade: data![at * 4 + 3]! / 255 };
  }
  return found;
}
const shadeAt = (shadows: CarShadows, x: number, z: number) => patchAt(shadows, x, z)?.shade ?? 0;

describe('car shadows', () => {
  it('draws every car in one mesh, moving or parked', () => {
    const parkedAt = [6, 10, 14, 18];
    const boxes: ColliderBox[] = [...FLAT, ...parkedAt.map((x, i): ColliderBox => ({
      id: `parked-${i}`, kind: 'obstacle', centerM: [x, 0.8, 0], halfExtentsM: [0.9, 0.8, 2.3], yawRad: 0,
    }))];
    const npcCars = [-6, -10].map((x) => {
      const { root } = createNpcCar(templates.cuv, 'cuv');
      root.position.x = x;
      return { root };
    });
    const shadows = shadowsOf({
      boxes, npcCars, parkedCars: boxes.slice(1).map((box) => createParkedVehicle(templates.sedan, box)),
    });
    expect(shadows.mesh).toBeInstanceOf(Mesh);
    expect(shadows.mesh.children).toEqual([]);
    expect(Array.isArray(shadows.mesh.material)).toBe(false);
    for (const x of [0, -6, -10, ...parkedAt]) expect(shadeAt(shadows, x, 0), `car at x = ${x}`).toBe(1);
    for (const x of [3, -3, -8, 8, 12]) expect(shadeAt(shadows, x, 0), `between cars at x = ${x}`).toBe(0);
  });

  it('shows in every view, without hiding anything from the depth test', () => {
    const { mesh } = shadowsOf();
    const material = mesh.material as MeshBasicMaterial;
    expect(mesh.layers.mask).toBe(1);
    expect(mesh.layers.isEnabled(MIRROR_EXCLUDED_LAYER)).toBe(false);
    expect(mesh.layers.isEnabled(OVERHEAD_EXCLUDED_LAYER)).toBe(false);
    expect(mesh.frustumCulled).toBe(false);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.depthTest).toBe(true);
    expect(material.fog).toBe(true);
    // Under everything else that is see-through: windows, raindrops and the lesson's painted regions.
    expect(mesh.renderOrder).toBeLessThan(0);
  });

  it.each(['sedan', 'cuv'] as const)('fits the %s as it is drawn, and is gone a hand\'s width outside', (id) => {
    const shadows = shadowsOf({ learner: learnerAt(0, 0, 0, 0, 0, id), profile: profiles[id] });
    // The bumpers as they are drawn, which are not where the physics body ends.
    const [front, rear] = { sedan: [-2.35, 2.41], cuv: [-2.225, 2.285] }[id] as [number, number];
    expect(shadeAt(shadows, 0, 0)).toBe(1);
    for (const [x, z] of [[0.936, 0], [-0.936, 0], [0, front], [0, rear]] as const) {
      const outwards = (m: number): [number, number] => [x + Math.sign(x) * m, x === 0 ? z + Math.sign(z) * m : z];
      expect(shadeAt(shadows, ...outwards(0)), `edge at ${x}, ${z}`).toBeGreaterThan(0.3);
      expect(shadeAt(shadows, ...outwards(0)), `edge at ${x}, ${z}`).toBeLessThan(0.75);
      expect(shadeAt(shadows, ...outwards(0.2)), `20 cm off ${x}, ${z}`).toBeLessThan(0.25);
      expect(shadeAt(shadows, ...outwards(GONE_M)), `${GONE_M} m off ${x}, ${z}`).toBe(0);
    }
  });

  it('follows a moving car and drops a hidden one', () => {
    const { root } = createNpcCar(templates.sedan, 'sedan');
    const wrapper = new Group();
    wrapper.add(root);
    const learner = learnerAt(0, 0, 0);
    const shadows = shadowsOf({ learner, npcCars: [{ root }] });
    wrapper.position.set(8, 0, 3);
    learner.position.x = -5;
    shadows.update();
    expect(shadeAt(shadows, 8, 3)).toBe(1);
    expect(shadeAt(shadows, -5, 0)).toBe(1);
    expect(shadeAt(shadows, 0, 0)).toBe(0);
    wrapper.visible = false;
    shadows.update();
    expect(shadeAt(shadows, 8, 3)).toBe(0);
    expect(shadeAt(shadows, -5, 0)).toBe(1);
  });

  it('stays flat on the floor when the body leans on its springs', () => {
    const learner = learnerAt(0, 0, 0);
    const shadows = shadowsOf({ learner });
    learner.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.03));
    learner.position.y -= 0.03;
    shadows.update();
    const heights = triangles(shadows).flat().map(({ at }) => at.y);
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1e-6);
    expect(heights[0]).toBeGreaterThan(HIGHEST_PAINT_M);
  });

  it('stays on the road beside a curb, and lies on the curb under a car that stands on it', () => {
    const boxes = [...FLAT, CURB];
    // Its tyres almost touch the curb, so the soft edge reaches over it: there the curb hides it.
    const beside = shadowsOf({ boxes, learner: learnerAt(0.1, 0, 0) });
    expect(patchAt(beside, 1.2, 0)!.y).toBeLessThan(0.05);
    const on = shadowsOf({ boxes, learner: learnerAt(2, 0.11, 0) });
    expect(patchAt(on, 2, 0)!.y).toBeGreaterThan(0.11 + HIGHEST_PAINT_M);
    expect(patchAt(on, 2, 0)!.y).toBeLessThan(0.11 + 0.05);
  });

  // Every way a car can stand on a slope: its foot and head bend the floor, and a car may cross them turning.
  it.each(['garage', 'carpark'] as const)('lies on the ramps of the map %s, over the paint and not above it', (id: EnvironmentId) => {
    const boxes = collidersForEnvironment(id);
    const ramps = mapLayouts[id].solids.filter(({ art }) => art === 'ramp');
    expect(ramps.length).toBeGreaterThan(1);
    const learner = learnerAt(0, 0, 0);
    const shadows = shadowsOf({ boxes, learner });
    const floors = boxes.filter(({ kind }) => kind === 'ground');
    let lowest = Infinity, highest = -Infinity;
    for (const ramp of ramps) {
      const lengthM = ramp.halfExtentsM[2] * Math.cos(ramp.pitchRad!);
      // The floor a car on this ramp drives on: nothing half a storey above or below.
      const floorAt = (x: number, z: number, near: number) => Math.max(...floors
        .map((box) => topSurfaceY(box, x, z) ?? -Infinity).filter((y) => Math.abs(y - near) < 1.2));
      const slopeY = (z: number) => ramp.centerM[1] + (ramp.centerM[2] - z) * Math.tan(ramp.pitchRad!);
      for (let along = -lengthM - 2.5; along <= lengthM + 2.5; along += 0.31) {
        for (const yaw of [0, 0.35, Math.PI - 0.2]) {
          const [x, z] = [ramp.centerM[0], ramp.centerM[2] + along];
          const near = Math.min(slopeY(-lengthM + ramp.centerM[2]), Math.max(slopeY(lengthM + ramp.centerM[2]), slopeY(z)));
          // On its axles, as a car stands.
          const [dx, dz] = [-Math.sin(yaw) * 1.35, -Math.cos(yaw) * 1.35];
          const front = floorAt(x + dx, z + dz, near), rear = floorAt(x - dx, z - dz, near);
          if (!Number.isFinite(front) || !Number.isFinite(rear)) continue;
          const posed = learnerAt(x, (front + rear) / 2, z, yaw, Math.atan((front - rear) / 2.7));
          learner.position.copy(posed.position);
          learner.quaternion.copy(posed.quaternion);
          shadows.update();
          for (const corners of triangles(shadows)) {
            const middle = corners.reduce((sum, { at }) => sum.add(at), new Vector3()).divideScalar(3);
            const floor = floorAt(middle.x, middle.z, middle.y);
            // Past the side of a ramp there is a wall or a drop, not a floor to lie on.
            if (corners.some(({ at }) => Math.abs(at.x - x) > ramp.halfExtentsM[0]) || !Number.isFinite(floor)) continue;
            lowest = Math.min(lowest, middle.y - floor);
            highest = Math.max(highest, middle.y - floor);
          }
        }
      }
    }
    expect(lowest).toBeGreaterThan(HIGHEST_PAINT_M - 0.01); // no paint lies where a ramp bends
    expect(highest).toBeLessThan(0.06);
  }, 60_000);

  it('takes two triangles on an even floor or slope, and many only where the floor bends (#229)', () => {
    const pitchRad = 0.12, lengthM = 10;
    // A ramp whose foot is at z = 0 and that rises towards -z.
    const ramp: ColliderBox = { id: 'ramp', kind: 'ground', halfExtentsM: [4, 0.1, lengthM], yawRad: 0, pitchRad,
      centerM: [0, Math.sin(pitchRad) * lengthM - 0.1 * Math.cos(pitchRad), -Math.cos(pitchRad) * lengthM] };
    const learner = learnerAt(0, 0, 10), { root } = createNpcCar(templates.cuv, 'cuv');
    root.position.set(10, 0, 0);
    const shadows = shadowsOf({ boxes: [...FLAT, ramp], learner, npcCars: [{ root }] });
    const put = (z: number, pitch: number) => {
      const posed = learnerAt(0, Math.max(0, -z * Math.tan(pitchRad)), z, 0, pitch);
      learner.position.copy(posed.position);
      learner.quaternion.copy(posed.quaternion);
      shadows.update();
      return triangles(shadows).length;
    };
    expect(put(10, 0)).toBe(4);
    const uploads = shadows.mesh.geometry.index!.version;
    expect(put(6, 0)).toBe(4);
    expect(shadows.mesh.geometry.index!.version).toBe(uploads);
    expect(put(0, pitchRad / 2)).toBe(2 + 256);
    expect(shadeAt(shadows, 0, 0)).toBe(1);
    expect(shadeAt(shadows, 10, 0)).toBe(1);
    expect(put(-8, pitchRad)).toBe(4);
    expect(shadeAt(shadows, 0, -8)).toBe(1);
    root.visible = false;
    expect(put(10, 0)).toBe(2);
    expect(shadeAt(shadows, 10, 0)).toBe(0);
  });

  it('keeps out of the void beside a floor', () => {
    const ledge: ColliderBox = { id: 'deck', kind: 'ground', centerM: [0, 2.7, 0], halfExtentsM: [1, 0.1, 40], yawRad: 0 };
    const heights = triangles(shadowsOf({ boxes: [...FLAT, ledge], learner: learnerAt(0, 2.8, 0) })).flat().map(({ at }) => at.y);
    expect(Math.min(...heights)).toBeGreaterThan(2.8);
  });

  it('is as dark as it is told to be', () => {
    const shadows = shadowsOf();
    const material = shadows.mesh.material as MeshBasicMaterial;
    expect(material.opacity).toBeGreaterThan(0);
    shadows.setDarkness(0.2);
    expect(material.opacity).toBe(0.2);
  });

  it('takes no notice of raindrops and other copies on the car', () => {
    const learner = learnerAt(0, 0, 0);
    const drops = new InstancedMesh(new BoxGeometry(20, 0.1, 20), new MeshBasicMaterial(), 1);
    learner.add(drops);
    expect(shadeAt(shadowsOf({ learner }), 3, 0)).toBe(0);
  });

  it('frees what it made', () => {
    const shadows = shadowsOf();
    const material = shadows.mesh.material as MeshBasicMaterial;
    const freed = [shadows.mesh.geometry, material, material.map!].map((resource) => vi.spyOn(resource, 'dispose'));
    const scene = new Group();
    scene.add(shadows.mesh);
    shadows.dispose();
    for (const dispose of freed) expect(dispose).toHaveBeenCalledOnce();
    expect(scene.children).toEqual([]);
  });
});
