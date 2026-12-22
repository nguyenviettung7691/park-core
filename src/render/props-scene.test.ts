// @vitest-environment jsdom
import {
  BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type Material,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { PropPlacement } from '../world/props';
import { vehicleTemplate } from '../test/vehicle-template';
import { createPropsScene } from './props-scene';

function environment(names = ['MotorbikeTemplate', 'RockTemplate']): Group {
  const root = new Group();
  const walls = new Group();
  walls.name = 'WallsAndCurbs';
  const templates = new Group();
  templates.name = 'PropTemplates';
  templates.visible = false;
  for (const name of names) {
    const mesh = new Mesh(new BoxGeometry(0.7, 1.1, 1.9), new MeshBasicMaterial());
    mesh.name = name;
    templates.add(mesh);
  }
  walls.add(templates);
  root.add(walls);
  return root;
}

const bikes: PropPlacement[] = [
  { id: 'm1', kind: 'motorbike', x: 1, z: 2, yawRad: 0 },
  { id: 'm2', kind: 'motorbike', x: -3, z: 4, yawRad: Math.PI / 2 },
  { id: 'm3', kind: 'motorbike', x: 5, z: -6, yawRad: 0.3 },
];

describe('props scene', () => {
  it('lists its parked cars', () => {
    const { parkedCars, group } = createPropsScene([...bikes, { id: 'p1', kind: 'parked-car', x: 0, z: 0, yawRad: 0 }],
      environment(), vehicleTemplate());
    expect(parkedCars).toHaveLength(1);
    expect(parkedCars[0]).toBe(group.getObjectByName('p1'));
  });

  it('draws every placement of one kind as a single instanced mesh at its pose', () => {
    const props = createPropsScene(bikes, environment(), vehicleTemplate());
    const instanced: InstancedMesh[] = [];
    props.group.traverse((node) => { if (node instanceof InstancedMesh) instanced.push(node); });
    expect(instanced).toHaveLength(1);
    const mesh = instanced[0]!;
    expect(mesh.count).toBe(3);
    bikes.forEach((placement, index) => {
      const matrix = new Matrix4();
      mesh.getMatrixAt(index, matrix);
      const position = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
      matrix.decompose(position, rotation, scale);
      expect(position.toArray()).toEqual([placement.x, 0, placement.z].map((v) => expect.closeTo(v, 6)));
      const expected = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), placement.yawRad);
      expect(Math.abs(rotation.dot(expected))).toBeCloseTo(1, 6);
      expect(scale.toArray()).toEqual([1, 1, 1].map((v) => expect.closeTo(v, 6)));
    });
    expect(mesh.visible).toBe(true);
    props.dispose();
  });

  it('places a parked car named after its placement, sized to its collider', () => {
    const props = createPropsScene([{ id: 'car1', kind: 'parked-car', x: 4, z: -2, yawRad: 0.2 }],
      environment([]), vehicleTemplate());
    const car = props.group.getObjectByName('car1')!;
    expect(car).toBeTruthy();
    expect(car.position.toArray()).toEqual([4, 0.8, -2]);
    expect(car.rotation.y).toBeCloseTo(0.2);
    props.dispose();
  });

  it('disposes its own clones once and never the templates', () => {
    const env = environment();
    const template = env.getObjectByName('MotorbikeTemplate') as Mesh;
    const templateGeometry = vi.spyOn(template.geometry, 'dispose');
    const templateMaterial = vi.spyOn(template.material as Material, 'dispose');
    const vehicle = vehicleTemplate();
    const exterior = vehicle.getObjectByName('Exterior') as Mesh;
    const vehicleGeometry = vi.spyOn(exterior.geometry, 'dispose');
    const props = createPropsScene([...bikes, { id: 'car1', kind: 'parked-car', x: 4, z: -2, yawRad: 0 }],
      env, vehicle);
    const owned: { dispose(): void }[] = [];
    props.group.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      owned.push(node.geometry, ...[node.material].flat());
    });
    const ownedSpies = [...new Set(owned)].map((resource) => vi.spyOn(resource, 'dispose'));
    expect(ownedSpies.length).toBeGreaterThan(2);
    const instanced = props.group.children.find((node) => node instanceof InstancedMesh) as InstancedMesh;
    expect(instanced.geometry).not.toBe(template.geometry);
    expect(instanced.material).not.toBe(template.material);
    props.dispose();
    props.dispose();
    for (const spy of ownedSpies) expect(spy).toHaveBeenCalledTimes(1);
    expect(templateGeometry).not.toHaveBeenCalled();
    expect(templateMaterial).not.toHaveBeenCalled();
    expect(vehicleGeometry).not.toHaveBeenCalled();
    expect(props.group.children).toHaveLength(0);
  });

  it('builds an empty group for a map without props', () => {
    const props = createPropsScene([], new Group(), vehicleTemplate());
    expect(props.group.children).toHaveLength(0);
    props.dispose();
  });

  it('rejects a missing template or one that is not a single mesh', () => {
    expect(() => createPropsScene(bikes, environment(['RockTemplate']), vehicleTemplate()))
      .toThrow('Missing environment node: MotorbikeTemplate');
    const env = environment([]);
    const notMesh = new Group();
    notMesh.name = 'MotorbikeTemplate';
    env.add(notMesh);
    expect(() => createPropsScene(bikes, env, vehicleTemplate()))
      .toThrow('MotorbikeTemplate must be a single mesh');
  });
});
