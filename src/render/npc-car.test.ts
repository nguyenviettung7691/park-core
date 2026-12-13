import { Box3, BoxGeometry, Light, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { vehicleTemplate } from '../test/vehicle-template';
import { createNpcCar } from './npc-car';

const LAMPS = ['BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit'];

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
      node.geometry.computeBoundingBox();
      bounds.union(node.geometry.boundingBox!.clone().applyMatrix4(node.matrixWorld));
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  return bounds;
}

function worldYaw(node: Object3D): number {
  node.updateWorldMatrix(true, false);
  const axle = new Vector3(1, 0, 0).transformDirection(node.matrixWorld);
  return Math.atan2(-axle.z, axle.x);
}

const calm = { strideM: 0, steerRad: 0, braking: false, indicator: 'off' as const };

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

  it('shows brake lamps only while braking and hides reverse lamps', () => {
    const car = createNpcCar(template(), 'sedan');
    const brake = car.root.getObjectByName('BrakeLampsLit')!;
    car.update(calm, false, 0);
    expect(brake.visible).toBe(false);
    car.update({ ...calm, braking: true }, false, 0);
    expect(brake.visible).toBe(true);
    expect(car.root.getObjectByName('ReverseLampsLit')!.visible).toBe(false);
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

  it('headlamps follow the flag and add no lights', () => {
    const car = createNpcCar(template(), 'sedan');
    const headlamps = car.root.getObjectByName('HeadlampsLit')!;
    expect(headlamps).toBeTruthy();
    car.update(calm, true, 0);
    expect(headlamps.visible).toBe(true);
    car.update(calm, false, 0);
    expect(headlamps.visible).toBe(false);
    let lights = 0;
    car.root.traverse((node) => { if (node instanceof Light) lights += 1; });
    expect(lights).toBe(0);
    // Two 0.3 x 0.12 m panels at the nose, inboard of the body sides.
    const panels: Mesh[] = [];
    headlamps.traverse((node) => { if (node instanceof Mesh) panels.push(node); });
    expect(panels.length).toBe(2);
    car.root.updateMatrixWorld(true);
    for (const panel of panels) {
      const at = panel.getWorldPosition(new Vector3());
      expect(Math.abs(at.x)).toBeCloseTo(1.8 / 2 - 0.3, 6);
      expect(at.y).toBeCloseTo(0.65, 6);
      expect(at.z).toBeCloseTo(-4.6 / 2 - 0.01, 6);
      const material = panel.material as MeshBasicMaterial;
      expect(material).toBeInstanceOf(MeshBasicMaterial);
      expect(material.color.getHexString()).toBe('fff4d6');
      panel.geometry.computeBoundingBox();
      const size = panel.geometry.boundingBox!.getSize(new Vector3());
      expect([size.x, size.y].map((v) => Number(v.toFixed(6)))).toEqual([0.3, 0.12]);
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
});
