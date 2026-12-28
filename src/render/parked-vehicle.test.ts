import { Box3, BoxGeometry, Mesh, MeshBasicMaterial, Object3D, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ColliderBox } from '../runtime-types';
import { vehicleTemplate, wheelStopTemplate } from '../test/vehicle-template';
import { scenarios } from '../lessons/scenarios';
import { createLessonScene } from './lesson-scene';
import { createParkedVehicle } from './parked-vehicle';

describe('parked vehicle artwork', () => {
  it.each([
    { halfExtentsM: [0.9, 0.8, 2.2], yawRad: 0 },
    { halfExtentsM: [0.7, 0.8, 2.1], yawRad: 0 },
    { halfExtentsM: [0.7, 0.8, 2.1], yawRad: Math.PI / 4 },
  ] as const)('fits the visible shell to collider $halfExtentsM at yaw $yawRad', (shape) => {
    const collider: ColliderBox = { id: 'parked', kind: 'obstacle', centerM: [2, 0.8, -5], ...shape };
    const template = vehicleTemplate();
    const car = createParkedVehicle(template, collider);
    expect(car.position.toArray()).toEqual([2, 0.8, -5]);
    expect(car.rotation.y).toBeCloseTo(shape.yawRad);
    car.rotation.y = 0;
    const bounds = new Box3().setFromObject(car);
    expect(bounds.getCenter(new Vector3()).distanceTo(new Vector3(2, 0.8, -5))).toBeLessThan(0.02);
    const size = bounds.getSize(new Vector3());
    [size.x, size.y, size.z].forEach((value, axis) =>
      expect(value).toBeCloseTo(shape.halfExtentsM[axis]! * 2, 4));
    const clonedWheel = car.getObjectByName('WheelFL')!;
    template.getObjectByName('WheelFL')!.rotation.x = 1;
    expect(clonedWheel.rotation.x).toBeCloseTo(0);
  });

  it('disposes owned clones once without releasing or mutating the driving template', () => {
    const template = vehicleTemplate();
    const original = template.getObjectByName('Exterior') as Mesh;
    const originalGeometry = vi.spyOn(original.geometry, 'dispose');
    const originalMaterial = vi.spyOn(original.material as import('three').Material, 'dispose');
    const lesson = createLessonScene(scenarios[1], template, wheelStopTemplate());
    const clone = lesson.group.getObjectByName('stage1-parked-left')!.getObjectByName('Exterior') as Mesh;
    expect(clone.geometry).not.toBe(original.geometry);
    expect(clone.material).not.toBe(original.material);
    const cloneDispose = vi.spyOn(clone.geometry, 'dispose');
    lesson.dispose();
    lesson.dispose();
    expect(cloneDispose).toHaveBeenCalledOnce();
    expect(originalGeometry).not.toHaveBeenCalled();
    expect(originalMaterial).not.toHaveBeenCalled();
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9] as const)('renders every parked collider in stage %s', (stage) => {
    const lesson = createLessonScene(scenarios[stage], vehicleTemplate(), wheelStopTemplate());
    for (const collider of scenarios[stage].obstacles) {
      expect(lesson.group.getObjectByName(collider.id)?.visible).toBe(true);
    }
    lesson.dispose();
  });

  it('hides the telemetry-driven exterior lit lamps on parked clones', () => {
    const template = vehicleTemplate();
    const exterior = template.getObjectByName('Exterior')!;
    const names = ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit'];
    for (const name of names) {
      const lamp = new Object3D();
      lamp.name = name;
      lamp.visible = true;
      exterior.add(lamp);
    }
    const car = createParkedVehicle(template, { id: 'parked', kind: 'obstacle', centerM: [0, 0.8, 0],
      halfExtentsM: [0.9, 0.8, 2.2], yawRad: 0 });
    for (const name of names) expect(car.getObjectByName(name)!.visible, name).toBe(false);
  });

  it('fits parked bounds without the outboard lit-lamp panels', () => {
    const collider: ColliderBox = { id: 'parked', kind: 'obstacle', centerM: [0, 0.8, 0],
      halfExtentsM: [0.9, 0.8, 2.2], yawRad: 0 };
    const plain = createParkedVehicle(vehicleTemplate(), collider);
    const template = vehicleTemplate();
    // A lit panel well outside the body (like a side repeater 7 mm outboard, exaggerated).
    for (const [name, x] of [['TurnSignalLeftLit', -3], ['RearLampsLit', 4]] as const) {
      const lamp = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshBasicMaterial());
      lamp.name = name;
      lamp.position.set(x, 0, 0);
      template.getObjectByName('Exterior')!.add(lamp);
    }
    const lit = createParkedVehicle(template, collider);
    const shape = (car: Object3D) => car.children[0]!;
    expect(shape(lit).scale.toArray()).toEqual(shape(plain).scale.toArray());
    expect(shape(lit).position.toArray()).toEqual(shape(plain).position.toArray());
    expect(lit.getObjectByName('TurnSignalLeftLit')!.visible).toBe(false);
  });
});
