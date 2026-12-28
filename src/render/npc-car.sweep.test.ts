import {
  Box3, BoxGeometry, Color, InstancedMesh, Light, Matrix4, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Quaternion, Sprite, SpriteMaterial, Vector3,
} from 'three';
import type { VehicleId } from '../contracts';
import { describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { parseGlb } from '../test/parse-glb';
import { vehicleTemplate } from '../test/vehicle-template';
import { createNpcCar, glareFacing } from './npc-car';
import { casesNow } from '../world/sweep-test-utils';

const LAMPS = ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit'];

/** The test template plus outboard lamp panels that must not take part in the fit. */
function template(): Object3D {
  const root = vehicleTemplate();
  const exterior = root.getObjectByName('Exterior')!;
  for (const [index, name] of LAMPS.entries()) {
    const lamp = new Mesh(new BoxGeometry(0.2, 0.1, 0.05), new MeshBasicMaterial());
    lamp.name = name;
    lamp.position.set(index % 2 ? 1.5 : -1.5, 0, 3); // well outside the body
    exterior.add(lamp);
  }
  return root;
}

/** World bounds of the meshes, leaving out every lit lamp (driven-car and headlamp panels). */
function bodyBounds(root: Object3D): Box3 {
  root.updateMatrixWorld(true);
  const bounds = new Box3();
  const visit = (node: Object3D) => {
    if (node.name.endsWith('Lit')) return;
    if (node instanceof Mesh) {
      const source = node instanceof InstancedMesh ? node : node.geometry;
      source.computeBoundingBox();
      bounds.union(source.boundingBox!.clone().applyMatrix4(node.matrixWorld));
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  return bounds;
}

/** The triangle corners of the lit lamps as they are drawn, in the car's frame, with their colours. */
function litCorners(root: Object3D): { at: Vector3; color: Color }[] {
  root.updateMatrixWorld();
  const lamps = root.getObjectByName('CarLampsLit') as Mesh;
  if (!lamps.visible) return [];
  const { position, color } = lamps.geometry.attributes;
  const toRoot = root.matrixWorld.clone().invert().multiply(lamps.matrixWorld);
  return Array.from(lamps.geometry.getIndex()!.array).slice(0, lamps.geometry.drawRange.count).map((i) => ({
    at: new Vector3().fromBufferAttribute(position!, i).applyMatrix4(toRoot),
    color: new Color().fromBufferAttribute(color!, i),
  }));
}

function worldYaw(node: Object3D): number {
  node.updateWorldMatrix(true, false);
  const axle = new Vector3(1, 0, 0).transformDirection(node.matrixWorld);
  return Math.atan2(-axle.z, axle.x);
}

const calm = { strideM: 0, steerRad: 0, braking: false, reversing: false, indicator: 'off' as const };

describe('npc car', () => {
  it('scales uniformly to the model length with its base on y = 0', () => {
    for (const [model, length] of [['sedan', 4.6], ['cuv', 4.35]] as const) {
      const car = createNpcCar(template(), model);
      const size = bodyBounds(car.root).getSize(new Vector3());
      expect(Math.abs(size.z - length)).toBeLessThan(1e-6);
      expect(size.x / size.z).toBeCloseTo(1.8 / 4.6, 6);
      const box = bodyBounds(car.root);
      expect(box.min.y).toBeCloseTo(0, 6);
      expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 6);
      expect((box.min.z + box.max.z) / 2).toBeCloseTo(0, 6);
    }
  });

  it('wheels roll with stride and front wheels steer', () => {
    const car = createNpcCar(template(), 'sedan');
    car.update({ ...calm, strideM: 0.31 * Math.PI, steerRad: 0.3 }, false, 0);
    const rear = car.root.getObjectByName('WheelRL')!;
    const front = car.root.getObjectByName('WheelFL')!;
    expect(rear.rotation.x).toBeCloseTo(-Math.PI, 6);
    expect(front.rotation.x).toBeCloseTo(-Math.PI, 6);
    expect(worldYaw(front)).toBeCloseTo(0.3, 6);
    expect(worldYaw(car.root.getObjectByName('WheelFR')!)).toBeCloseTo(0.3, 6);
    expect(worldYaw(rear)).toBeCloseTo(0, 6);
    expect(worldYaw(car.root.getObjectByName('WheelRR')!)).toBeCloseTo(0, 6);
    // The steer pivot leaves the wheel where it was: front wheels stay ahead (−z) of the rear.
    const frontAt = front.getWorldPosition(new Vector3());
    const rearAt = rear.getWorldPosition(new Vector3());
    expect(frontAt.z).toBeLessThan(rearAt.z);
    expect(frontAt.x).toBeCloseTo(rearAt.x, 6);
  });

  it('shows brake lamps only while braking and reverse lamps only while backing out', () => {
    const car = createNpcCar(template(), 'sedan');
    const brake = car.root.getObjectByName('BrakeLampsLit')!;
    car.update(calm, false, 0);
    expect(brake.visible).toBe(false);
    car.update({ ...calm, braking: true }, false, 0);
    expect(brake.visible).toBe(true);
    const reverse = car.root.getObjectByName('ReverseLampsLit')!;
    expect(reverse.visible).toBe(false);
    car.update({ ...calm, reversing: true }, false, 0);
    expect([reverse.visible, brake.visible]).toEqual([true, false]);
    car.update(calm, false, 0);
    expect(reverse.visible).toBe(false);
  });

  it('turn lamp blinks at 1.5 Hz only on its side', () => {
    const car = createNpcCar(template(), 'sedan');
    const left = car.root.getObjectByName('TurnSignalLeftLit')!;
    const right = car.root.getObjectByName('TurnSignalRightLit')!;
    const indicating = { ...calm, indicator: 'left' as const };
    car.update(indicating, false, 0);
    expect(left.visible).toBe(true);
    expect(right.visible).toBe(false);
    car.update(indicating, false, 1 / 3 + 1e-6);
    expect(left.visible).toBe(false);
    expect(right.visible).toBe(false);
    car.update(indicating, false, 2 / 3 + 1e-6);
    expect(left.visible).toBe(true);
    car.update(calm, false, 0);
    expect(left.visible).toBe(false);
  });

  it('lights its rear lights with its headlights, braking or not', () => {
    const car = createNpcCar(template(), 'sedan');
    const rear = car.root.getObjectByName('RearLampsLit')!;
    expect(rear.visible).toBe(false);
    for (const braking of [false, true]) {
      car.update({ ...calm, braking }, true, 0);
      expect(rear.visible, `lights on, braking ${braking}`).toBe(true);
      car.update({ ...calm, braking }, false, 0);
      expect(rear.visible, `lights off, braking ${braking}`).toBe(false);
    }
  });

  it('headlamps follow the flag and add exactly one beam light', () => {
    const car = createNpcCar(vehicleTemplate(), 'sedan'); // no other lamps
    const headlamps = car.root.getObjectByName('HeadlampsLit')!;
    expect(headlamps).toBeTruthy();
    car.update(calm, true, 0);
    expect(headlamps.visible).toBe(true);
    car.update(calm, false, 0);
    expect(headlamps.visible).toBe(false);
    let lights = 0;
    car.root.traverse((node) => { if (node instanceof Light) lights += 1; });
    expect(lights).toBe(1);
    // Two 0.3 x 0.12 m panels at the nose, inboard of the body sides, facing ahead.
    expect(litCorners(car.root)).toEqual([]);
    car.update(calm, true, 0);
    const corners = litCorners(car.root);
    expect(corners).toHaveLength(12);
    for (const { color } of corners) expect(color.getHexString()).toBe('fff4d6');
    for (const side of [-1, 1]) {
      const panel = new Box3().setFromPoints(corners.map(({ at }) => at).filter(({ x }) => Math.sign(x) === side));
      const at = panel.getCenter(new Vector3()), size = panel.getSize(new Vector3());
      expect(at.x).toBeCloseTo(side * (1.8 / 2 - 0.3), 6);
      expect(at.y).toBeCloseTo(0.65, 6);
      expect(at.z).toBeCloseTo(-4.6 / 2 - 0.01, 6);
      expect(size.x).toBeCloseTo(0.3, 6);
      expect(size.y).toBeCloseTo(0.12, 6);
    }
    // Only their fronts are drawn: corners counter-clockwise as seen from ahead.
    for (let i = 0; i < corners.length; i += 3) {
      const [a, b, c] = corners.slice(i, i + 3).map(({ at }) => at) as [Vector3, Vector3, Vector3];
      expect(b.clone().sub(a).cross(c.clone().sub(a)).normalize().z).toBeCloseTo(-1, 6);
    }
  });

  it('owns its geometries and materials', () => {
    const source = template();
    const exterior = source.getObjectByName('Exterior') as Mesh;
    const car = createNpcCar(source, 'sedan');
    const clone = car.root.getObjectByName('Exterior') as Mesh;
    expect(clone.geometry).not.toBe(exterior.geometry);
    expect(clone.material).not.toBe(exterior.material);
  });

  it('beam is a descendant of the car root, hidden until headlights are on', () => {
    const car = createNpcCar(template(), 'sedan');
    expect(car.root.getObjectByName('NpcHeadlightBeam')).toBe(car.beam);
    expect(car.beam.visible).toBe(false);
    car.update(calm, true, 0);
    expect(car.beam.visible).toBe(true);
    car.update(calm, false, 0);
    expect(car.beam.visible).toBe(false);
  });

  it('beam matches the learner lamp colour, reach and downward aim', () => {
    const car = createNpcCar(template(), 'sedan');
    car.root.updateMatrixWorld(true);
    expect(car.beam.color.getHex()).toBe(0xfff2dc);
    expect(car.beam.distance).toBe(40);
    const target = car.root.getObjectByName('NpcHeadlightBeamTarget')!;
    expect(car.beam.target).toBe(target);
    const from = car.beam.getWorldPosition(new Vector3());
    const to = target.getWorldPosition(new Vector3());
    expect(to.z).toBeLessThan(from.z);
    expect(to.y).toBeLessThan(from.y);
    const down = Math.atan2(from.y - to.y, from.z - to.z);
    expect(Math.abs(down - (3 * Math.PI) / 180)).toBeLessThan((0.5 * Math.PI) / 180);
  });

  it('glare sprites show only with the headlights', () => {
    const car = createNpcCar(template(), 'sedan');
    const sprites = ['NpcGlareLeft', 'NpcGlareRight'].map((name) => car.root.getObjectByName(name)!);
    for (const sprite of sprites) expect(sprite).toBeInstanceOf(Sprite);
    car.update(calm, false, 0);
    for (const sprite of sprites) expect(sprite.visible).toBe(false);
    car.update(calm, true, 0);
    for (const sprite of sprites) expect(sprite.visible).toBe(true);
  });

  it('glare sprites sit at the lamps, proud of the lamp panels', () => {
    const car = createNpcCar(template(), 'sedan');
    car.root.updateMatrixWorld(true);
    for (const name of ['NpcGlareLeft', 'NpcGlareRight']) {
      const at = car.root.getObjectByName(name)!.getWorldPosition(new Vector3());
      expect(Math.abs(at.x)).toBeCloseTo(1.8 / 2 - 0.3, 6);
      expect(at.y).toBeCloseTo(0.65, 6);
      // In front of the depth-writing panels (at -4.6 / 2 - 0.01), so the halo never z-fights.
      expect(at.z).toBeCloseTo(-4.6 / 2 - 0.05, 6);
    }
  });

  it('glare fades from facing to side-on and is gone from behind', () => {
    const fwd = new Vector3(0, 0, -1);
    expect(glareFacing(fwd, fwd)).toBe(1);
    expect(glareFacing(fwd, new Vector3(1, 0, 0))).toBeLessThan(0.05);
    expect(glareFacing(fwd, new Vector3(0, 0, 1))).toBe(0);
  });

  it('glare opacity follows the rendering camera', () => {
    const car = createNpcCar(template(), 'sedan');
    car.update(calm, true, 0);
    car.root.updateMatrixWorld(true);
    const sprite = car.root.getObjectByName('NpcGlareLeft') as Sprite;
    const material = sprite.material as SpriteMaterial;
    const render = (camera: PerspectiveCamera) =>
      (sprite.onBeforeRender as (...args: unknown[]) => void)(null, null, camera);
    const front = new PerspectiveCamera();
    front.position.set(sprite.getWorldPosition(new Vector3()).x, 0.65, -20);
    render(front);
    expect(material.opacity).toBeGreaterThan(0.9);
    const behind = new PerspectiveCamera();
    behind.position.set(0, 0.65, 20);
    render(behind);
    expect(material.opacity).toBe(0);
  });

  it('NPC car bodies use lit materials for either model', () => {
    for (const model of ['sedan', 'cuv'] as const) {
      const car = createNpcCar(template(), model);
      const exterior = car.root.getObjectByName('Exterior')!;
      const checked = [exterior, ...['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR']
        .map((name) => car.root.getObjectByName(name)!)];
      for (const part of checked) {
        part.traverse((node) => {
          if (!(node instanceof Mesh) || node.name.endsWith('Lit')) return;
          expect(node.material).not.toBeInstanceOf(MeshBasicMaterial);
        });
      }
      expect((car.root.getObjectByName('CarLampsLit') as Mesh).material).toBeInstanceOf(MeshBasicMaterial);
    }
  });
});

describe('the beam behind the learner', () => {
  const FULL = 650;
  /** The beam of a car whose centre is placed in the frame of the learner's (forward is -z). */
  function beamAt({ behindM = 0, sideM = 0, upM = 0, yawRad = 0, pitchRad = 0, model = 'sedan' as VehicleId } = {}): number {
    const learner = new Object3D();
    learner.position.set(12, 1.5, -7);
    learner.rotation.set(pitchRad, 0.8, 0, 'YXZ');
    learner.updateMatrixWorld(true);
    const car = createNpcCar(template(), model);
    // Cars stand on their base; the learner's root is its centre of mass, about 0.55 m up.
    car.root.position.set(sideM, upM - 0.55, behindM).applyMatrix4(learner.matrixWorld);
    car.root.quaternion.copy(learner.quaternion).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yawRad));
    car.update(calm, true, 0, { root: learner, lengthM: 4.6 });
    return car.beam.intensity;
  }

  it('is full without a learner', () => {
    const car = createNpcCar(template(), 'sedan');
    car.update(calm, true, 0);
    expect(car.beam.intensity).toBe(FULL);
  });

  it.each(['sedan', 'cuv'] as const)('is low, but not out, on a %s queued close behind, level or on a ramp', (model) => {
    for (const pitchRad of [0, Math.atan(1 / 8), -Math.atan(1 / 8)]) {
      const queued = beamAt({ behindM: 5.8, pitchRad, model });
      expect(queued).toBeGreaterThan(10);
      expect(queued).toBeLessThan(30);
    }
  });

  it('stays low when the queued car stands a little askew or off centre', () => {
    expect(beamAt({ behindM: 5.85, sideM: 0.4, yawRad: 0.4 })).toBeLessThan(40);
    expect(beamAt({ behindM: 5.65, sideM: 1.45 })).toBeLessThan(40);
  });

  it('is full from 12 m behind and farther', () => {
    for (const behindM of [12.1, 15, 30]) expect(beamAt({ behindM })).toBe(FULL);
  });

  it('is full where it does not shine into the learner from behind', () => {
    expect(beamAt({ behindM: -5.8 }), 'ahead').toBe(FULL);
    expect(beamAt({ behindM: -8, yawRad: Math.PI }), 'oncoming').toBe(FULL);
    expect(beamAt({ behindM: 6, sideM: 2.9 }), 'next lane').toBe(FULL);
    expect(beamAt({ behindM: 6, sideM: -2.9 }), 'next lane').toBe(FULL);
    expect(beamAt({ behindM: 6, yawRad: Math.PI / 2 }), 'crossing').toBe(FULL);
    expect(beamAt({ behindM: 7, yawRad: Math.PI }), 'driving away').toBe(FULL);
  });

  it('is lower on a car close by that points across at the learner, from either side', () => {
    // The basement's start: a car turning into the aisle ahead, its lamps about 6 m off the learner's middle.
    for (const side of [1, -1]) {
      const turning = beamAt({ behindM: -6.3, sideM: 7.7 * side, yawRad: side * (Math.PI - 0.91) });
      expect(turning).toBeGreaterThan(50);
      expect(turning).toBeLessThan(350);
      expect(beamAt({ behindM: 0, sideM: 5.5 * side, yawRad: side * Math.PI / 2 }), 'square on').toBeLessThan(100);
      expect(beamAt({ behindM: 0, sideM: 13 * side, yawRad: side * Math.PI / 2 }), 'square on, farther off').toBe(FULL);
    }
  });

  it('is full on a car that goes by ahead or comes past in the next lane', () => {
    for (const side of [1, -1]) {
      for (let alongM = 0; alongM <= 8; alongM += 1) {
        expect(beamAt({ behindM: -5.2, sideM: (2 - alongM) * side, yawRad: side * Math.PI / 2 }), 'by ahead').toBe(FULL);
        expect(beamAt({ behindM: -4 - alongM, sideM: 3 * side, yawRad: Math.PI }), 'next lane').toBe(FULL);
      }
    }
  });

  it('is out on another storey, where it would shine through the floor', () => {
    for (const upM of [2.8, -2.8, 5.6]) {
      expect(beamAt({ behindM: 9.6, upM }), 'behind').toBe(0);
      expect(beamAt({ behindM: -8, upM, yawRad: Math.PI }), 'oncoming').toBe(0);
      expect(beamAt({ behindM: 6, sideM: 5, upM, yawRad: Math.PI / 2 }), 'crossing').toBe(0);
    }
  });

  it('is full on the learner\'s own ramp and half a storey away', () => {
    for (const pitchRad of [Math.atan(1 / 8), -Math.atan(1 / 8)]) {
      expect(beamAt({ behindM: 14, pitchRad }), 'behind').toBe(FULL);
      expect(beamAt({ behindM: -14, pitchRad, yawRad: Math.PI }), 'oncoming').toBe(FULL);
    }
    for (const upM of [1.4, -1.4]) expect(beamAt({ behindM: 14, upM })).toBe(FULL);
  });

  it('goes by true height, not by how the learner is tilted', () => {
    // From a ramp, a car on the level deck 20 m off is 2.5 m above or below the learner's own plane.
    const learner = new Object3D();
    learner.rotation.x = Math.atan(1 / 8);
    const car = createNpcCar(template(), 'sedan');
    car.root.position.set(0, -0.55, 25);
    car.update(calm, true, 0, { root: learner, lengthM: 4.6 });
    expect(car.beam.intensity).toBe(FULL);
  });

  it('only falls as the car closes in', () => {
    let last = FULL;
    for (let behindM = 14; behindM >= 5.6; behindM -= 0.1) {
      const now = beamAt({ behindM });
      expect(now).toBeLessThanOrEqual(last);
      last = now;
    }
  });

  it.each(casesNow([
    ['closing in', (t: number) => ({ behindM: 14 - 9 * t })],
    ['changing lane', (t: number) => ({ behindM: 6, sideM: 3.2 * t })],
    ['passing half a lane over', (t: number) => ({ behindM: 14 - 22 * t, sideM: 2.1 })],
    ['turning', (t: number) => ({ behindM: 6, yawRad: Math.PI * t })],
    ['turning across ahead', (t: number) => ({ behindM: -6, sideM: 6, yawRad: Math.PI / 2 * (1 + t) })],
    ['coming at its side', (t: number) => ({ sideM: 15 - 10 * t, yawRad: Math.PI / 2 })],
    ['changing storey', (t: number) => ({ behindM: 14, upM: 3 * t })],
    ['changing storey close behind', (t: number) => ({ behindM: 6, upM: 3 * t })],
  ] as const, ([name]) => ['changing lane', 'turning', 'changing storey'].includes(name)))('changes without a jump while %s', (_name, at) => {
    // Halving the step must about halve the largest change; a jump would stay as large.
    const largest = (steps: number) => {
      const values = Array.from({ length: steps + 1 }, (_, i) => beamAt(at(i / steps)));
      return Math.max(...values.slice(1).map((value, i) => Math.abs(value - values[i]!)));
    };
    const coarse = largest(200);
    expect(coarse).toBeGreaterThan(0);
    expect(coarse).toBeLessThan(FULL * 0.06);
    expect(largest(400)).toBeLessThan(coarse * 0.6);
  });
});

describe.each(['sedan', 'cuv'] as const)('the fixed shell of an NPC %s', (id: VehicleId) => {
  const load = async () => (await parseGlb(buildGlb(id))).children[0]!;
  const WHEELS = ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'], ARMS = ['WiperArmLeft', 'WiperArmRight'];
  const shown = (root: Object3D) => {
    const meshes: Mesh[] = [];
    root.traverseVisible((node) => { if (node instanceof Mesh && node.layers.mask !== 0) meshes.push(node); });
    return meshes;
  };
  /** Every triangle corner in drawing order: place and normal in `frame`, and colour. */
  function corners(meshes: readonly Mesh[], frame: Object3D): number[][] {
    const toFrame = frame.matrixWorld.clone().invert();
    return meshes.flatMap((mesh) => {
      const matrix = toFrame.clone().multiply(mesh.matrixWorld);
      const { position, normal, color } = mesh.geometry.attributes;
      return Array.from(mesh.geometry.getIndex()!.array, (i) => [
        ...new Vector3().fromBufferAttribute(position!, i).applyMatrix4(matrix).toArray(),
        ...new Vector3().fromBufferAttribute(normal!, i).transformDirection(matrix).toArray(),
        color!.getX(i), color!.getY(i), color!.getZ(i),
      ]);
    });
  }

  it('is one mesh beside one for the wheels and one for the wiper arms', async () => {
    const car = createNpcCar(await load(), id);
    car.update(calm, false, 0);
    car.root.updateMatrixWorld();
    expect(shown(car.root).map(({ name }) => name).sort()).toEqual(['Body', 'Wheels', 'WiperArms']);
  });

  it('draws each wheel and arm where its own node is, however they turn', async () => {
    const template = await load();
    const car = createNpcCar(template, id);
    const drawn = (name: string) => car.root.getObjectByName(name) as InstancedMesh;
    const expectInPlace = () => {
      car.root.updateMatrixWorld();
      for (const [mesh, names] of [[drawn('Wheels'), WHEELS], [drawn('WiperArms'), ARMS]] as const) {
        expect(mesh.count).toBe(names.length);
        names.forEach((name, i) => {
          const matrix = new Matrix4();
          mesh.getMatrixAt(i, matrix);
          const node = car.root.getObjectByName(name)!.matrixWorld.elements;
          matrix.premultiply(mesh.matrixWorld).elements.forEach((value, k) => expect(value).toBeCloseTo(node[k]!, 5));
          const shape = (template.getObjectByName(name) as Mesh).geometry;
          for (const part of ['position', 'normal', 'color']) {
            expect(mesh.geometry.getAttribute(part).array).toEqual(shape.getAttribute(part).array);
          }
        });
      }
    };
    expectInPlace();
    car.root.position.set(3, 0, -7);
    car.root.rotation.y = 0.8;
    car.update({ ...calm, strideM: 1.3, steerRad: 0.4 }, false, 0);
    for (const name of ARMS) car.root.getObjectByName(name)!.rotateZ(1.2);
    expectInPlace();
    // Nothing is sent to the GPU again until something turns.
    const { version } = drawn('Wheels').instanceMatrix;
    car.root.updateMatrixWorld();
    expect(drawn('Wheels').instanceMatrix.version).toBe(version);
    car.update({ ...calm, strideM: 1.4, steerRad: 0.4 }, false, 0);
    car.root.updateMatrixWorld();
    expect(drawn('Wheels').instanceMatrix.version).toBeGreaterThan(version);
  });

  it('hides an arm with its node', async () => {
    const car = createNpcCar(await load(), id);
    const arms = car.root.getObjectByName('WiperArms') as InstancedMesh;
    const show = (visible: boolean) => {
      for (const name of ARMS) car.root.getObjectByName(name)!.visible = visible;
      car.root.updateMatrixWorld();
      return arms.count;
    };
    expect(show(false)).toBe(0);
    expect(show(true)).toBe(2);
  });

  it('is never culled while a wheel or an arm is in view', async () => {
    const car = createNpcCar(await load(), id);
    for (const [name, nodes] of [['Wheels', WHEELS], ['WiperArms', ARMS]] as const) {
      const mesh = car.root.getObjectByName(name) as InstancedMesh;
      const { position } = mesh.geometry.attributes;
      for (const turn of [0, 0.6, 1.5, 3]) {
        car.update({ ...calm, strideM: turn, steerRad: 0.6 }, false, 0);
        for (const node of nodes) if (name === 'WiperArms') car.root.getObjectByName(node)!.rotateZ(turn);
        car.root.updateMatrixWorld();
        const sphere = mesh.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld);
        for (const node of nodes) {
          const { matrixWorld } = car.root.getObjectByName(node)!;
          for (let i = 0; i < position!.count; i++) {
            const at = new Vector3().fromBufferAttribute(position!, i).applyMatrix4(matrixWorld);
            expect(sphere.distanceToPoint(at)).toBeLessThan(1e-4);
          }
        }
      }
    }
  });

  it('keeps every triangle, normal and colour of the separate parts in place', async () => {
    const template = await load();
    const car = createNpcCar(template, id);
    // Parts as the model has them, with the plain panes in place of the one-sided outer glass.
    template.getObjectByName('ParkedGlazing')!.visible = true;
    template.getObjectByName('ExteriorGlazing')!.visible = false;
    const source = template.getObjectByName('Exterior')!;
    const parts = shown(source).filter(({ name }) => !name.endsWith('Lit') && ![...WHEELS, ...ARMS].includes(name));
    expect(parts.length).toBeGreaterThan(5);
    template.updateMatrixWorld(true);
    car.root.updateMatrixWorld(true);
    const separate = corners([...parts].sort((a, b) => Number(b.name === 'Body') - Number(a.name === 'Body')), source);
    const merged = corners([car.root.getObjectByName('Body') as Mesh], car.root.getObjectByName('Exterior')!);
    expect(merged).toHaveLength(separate.length);
    const off = merged.map((corner, i) => Math.max(...corner.map((value, k) => Math.abs(value - separate[i]![k]!))));
    expect(Math.max(...off)).toBeLessThan(1e-5);
  });

  it('draws all its lamps in one call more, each as the model has it', async () => {
    const template = await load();
    const car = createNpcCar(template, id);
    car.update({ ...calm, braking: true, reversing: true, indicator: 'left' }, true, 0);
    car.root.updateMatrixWorld();
    expect(shown(car.root).map(({ name }) => name).sort()).toEqual(['Body', 'CarLampsLit', 'Wheels', 'WiperArms']);
    template.updateMatrixWorld(true);
    const exterior = template.getObjectByName('Exterior')!, placed = car.root.getObjectByName('Exterior')!;
    const inPlace = ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit'].flatMap((name) => {
      const mesh = template.getObjectByName(name) as Mesh;
      const matrix = placed.matrixWorld.clone().multiply(exterior.matrixWorld.clone().invert()).multiply(mesh.matrixWorld);
      return Array.from(mesh.geometry.getIndex()!.array, (i) =>
        new Vector3().fromBufferAttribute(mesh.geometry.attributes.position!, i).applyMatrix4(matrix));
    });
    // The 12 last corners are the headlamps, which are not in the model.
    const drawn = litCorners(car.root).slice(0, -12);
    expect(drawn).toHaveLength(inPlace.length);
    expect(Math.max(...drawn.map(({ at }, i) => at.distanceTo(inPlace[i]!)))).toBeLessThan(1e-5);
  });

  it('shows the outside of every lamp panel, of which only the front is drawn', async () => {
    const car = createNpcCar(await load(), id);
    for (const [name, facing] of [['RearLampsLit', 1], ['BrakeLampsLit', 1], ['ReverseLampsLit', 1], ['HeadlampsLit', -1]] as const) {
      for (const lamp of [...LAMPS, 'HeadlampsLit']) car.root.getObjectByName(lamp)!.visible = lamp === name;
      const corners = litCorners(car.root).map(({ at }) => at);
      const areas = Array.from({ length: corners.length / 3 }, (_, i) => {
        const [a, b, c] = corners.slice(3 * i, 3 * i + 3) as [Vector3, Vector3, Vector3];
        return b.clone().sub(a).cross(c.clone().sub(a)).z * facing / 2;
      });
      // A glow starts from the corner of its lamp, where some triangles have no size.
      expect(Math.min(...areas), name).toBeGreaterThan(-1e-9);
      expect(areas.reduce((sum, area) => sum + area, 0), name).toBeGreaterThan(0.01);
    }
  });

  it('still lights its lamps, and leaves the model it was made from whole', async () => {
    const template = await load();
    const before = shown(template).map(({ name, geometry }) => `${name} ${geometry.uuid}`);
    const car = createNpcCar(template, id);
    car.update({ ...calm, braking: true, indicator: 'left' }, true, 0);
    const lit = [...LAMPS, 'HeadlampsLit'].filter((name) => car.root.getObjectByName(name)!.visible);
    expect(lit).toEqual(['RearLampsLit', 'BrakeLampsLit', 'TurnSignalLeftLit', 'HeadlampsLit']);
    expect(shown(template).map(({ name, geometry }) => `${name} ${geometry.uuid}`)).toEqual(before);
  });
});
