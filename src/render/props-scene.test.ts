// @vitest-environment jsdom
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3, type Material } from 'three';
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

  it('draws every placement of every kind as one mesh, each where it stands', () => {
    const placements: PropPlacement[] = [...bikes, { id: 'r1', kind: 'rock', x: 7, y: 0.4, z: 8, yawRad: -1 }];
    const env = environment();
    const props = createPropsScene(placements, env, vehicleTemplate());
    expect(props.group.children).toHaveLength(1);
    const { geometry, visible } = props.group.children[0] as Mesh;
    expect(visible).toBe(true);
    const corners = new BoxGeometry(0.7, 1.1, 1.9).attributes.position!, at = new Vector3(), expected = new Vector3();
    expect(geometry.attributes.position!.count).toBe(placements.length * corners.count);
    placements.forEach(({ x, y = 0, z, yawRad }, n) => {
      for (let i = 0; i < corners.count; i++) {
        at.fromBufferAttribute(geometry.attributes.position!, n * corners.count + i);
        expected.fromBufferAttribute(corners, i).applyAxisAngle(new Vector3(0, 1, 0), yawRad).add(new Vector3(x, y, z));
        expect(at.distanceTo(expected)).toBeLessThan(1e-6);
      }
    });
    props.dispose();
  });

  it('keeps props of another look in a mesh of their own', () => {
    const env = environment();
    ((env.getObjectByName('RockTemplate') as Mesh).material as MeshBasicMaterial).color.set('#808080');
    const props = createPropsScene([...bikes, { id: 'r1', kind: 'rock', x: 7, z: 8, yawRad: 0 }], env, vehicleTemplate());
    expect(props.group.children).toHaveLength(2);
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
    const merged = props.group.getObjectByName('props') as Mesh;
    expect(merged.geometry).not.toBe(template.geometry);
    expect(merged.material).not.toBe(template.material);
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
