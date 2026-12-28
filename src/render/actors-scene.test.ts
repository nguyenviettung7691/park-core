import { Box3, BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Sprite, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import type { ActorDefinition } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { car as npcCar, waitDetour } from '../world/actor-schedules';
import { poseLearner } from '../world/actor-schedules-test-utils';
import { actorPoses, createActorWorld, stepActors, type ActorPose } from '../world/actors';
import { parseGlb } from '../test/parse-glb';
import { vehicleTemplate } from '../test/vehicle-template';
import { createActorsScene, createPlaceholderPedestrian } from './actors-scene';

const definitions: ActorDefinition[] = [
  { id: 'ped-1', kind: 'pedestrian', halfExtentsM: [0.25, 0.85, 0.2], path: [], cruiseMps: 1.4, detour: [] },
  { id: 'car-1', kind: 'car', halfExtentsM: [0.9, 0.7, 2.1], path: [], cruiseMps: 5.56, detour: [] },
] as unknown as ActorDefinition[];

function pose(id: string, patch: Partial<ActorPose> = {}): ActorPose {
  const car = id.startsWith('car');
  return { id, kind: car ? 'car' : 'pedestrian', visible: true,
    positionM: [0, car ? 0.7 : 0.85, 0], yawRad: 0, pitchRad: 0, braking: false, strideM: 0,
    steerRad: 0, indicator: 'off', reversing: false, ...patch };
}

function build() {
  const template = vehicleTemplate();
  for (const name of ['BrakeLampsLit', 'ReverseLampsLit']) {
    const lamp = new Object3D();
    lamp.name = name;
    template.getObjectByName('Exterior')!.add(lamp);
  }
  return createActorsScene(definitions, templates(template), null);
}

function templates(template: Object3D = vehicleTemplate()) {
  return { sedan: template, cuv: template };
}

/** World bounds of the car's meshes, leaving out lit lamp panels. */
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

describe('actors scene', () => {
  it('lists its cars with their model, and no pedestrians', () => {
    const { cars, group } = build();
    expect(cars.map(({ model }) => model)).toEqual(['sedan']);
    expect(cars[0]!.root.parent).toBe(group.getObjectByName('car-1'));
    expect(cars[0]!.template.getObjectByName('Exterior')).toBeDefined();
  });

  it('placeholder pedestrian has six named nodes, <= 6 meshes, 1.7 m tall on y = 0', () => {
    const ped = createPlaceholderPedestrian();
    for (const name of ['PedestrianBody', 'PedestrianHead', 'PedestrianLegL', 'PedestrianLegR',
      'PedestrianArmL', 'PedestrianArmR']) expect(ped.getObjectByName(name), name).toBeTruthy();
    let meshes = 0;
    ped.traverse((n) => { if (n instanceof Mesh) meshes += 1; });
    expect(meshes).toBeLessThanOrEqual(6);
    const box = new Box3().setFromObject(ped);
    expect(box.min.y).toBeCloseTo(0);
    expect(box.max.y).toBeCloseTo(1.7);
  });

  it('shows a pedestrian cloned from the environment\'s hidden template', () => {
    const template = createPlaceholderPedestrian();
    template.name = 'PedestrianTemplate';
    template.visible = false; // assets.ts hides the template in the environment
    const scene = createActorsScene([definitions[0]], templates(), template);
    scene.update([pose('ped-1')], [pose('ped-1')], 1, 0);
    const clone = scene.group.children[0].children[0];
    expect(clone.name).toBe('PedestrianTemplate');
    expect(clone.visible).toBe(true);
    expect(template.visible).toBe(false);
  });

  it('is named lesson-actors and hides invisible poses', () => {
    const scene = build();
    expect(scene.group.name).toBe('lesson-actors');
    const poses = [pose('ped-1', { visible: false }), pose('car-1')];
    scene.update(poses, poses, 1, 0);
    expect(scene.group.children.map((c) => c.visible)).toEqual([false, true]);
  });

  it('interpolates position and yaw by the shortest arc', () => {
    const scene = build();
    const prev = [pose('ped-1', { positionM: [0, 0.85, 0], yawRad: 3.0 }), pose('car-1')];
    const cur = [pose('ped-1', { positionM: [2, 0.85, 4], yawRad: -3.0 }), pose('car-1')];
    scene.update(prev, cur, 0.5, 0);
    const g = scene.group.children[0]!;
    expect(g.position.x).toBeCloseTo(1);
    expect(g.position.z).toBeCloseTo(2);
    expect(Math.cos(g.rotation.y)).toBeCloseTo(-1, 5);
    expect(Math.abs(Math.abs(g.rotation.y) - Math.PI)).toBeLessThan(0.1);
  });

  it('draws a car with path heights tilted on its ramp, and moves it smoothly over a circuit\'s seam', () => {
    // A long ramp and back: the seam is halfway up the first side.
    const path = [[0, -8], [0, -16], [6, -16], [6, 0], [0, 0], [0, -8]] as const;
    const pathY = [1, 2, 2, 0, 0, 1];
    const actor = npcCar('car-1', path, 1.5, waitDetour, { pathY, circuit: true });
    let world = createActorWorld({ kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1 }] }, 'realistic');
    const away = poseLearner(profiles.sedan, 500, 0);
    const step = () => { world = stepActors(world, away, 1 / 120).state; };
    const scene = createActorsScene([actor], templates(), null);
    const [wrapper] = scene.group.children;
    const first = actorPoses(world);
    scene.update(first, first, 1, 0);
    expect(wrapper.visible).toBe(true);
    expect(wrapper.rotation.x).toBeCloseTo(Math.atan(1 / 8), 9);
    expect(wrapper.position.y).toBeCloseTo(1, 9);
    while (world.cursors[0].distanceM < 43.9) step();
    let crossed = false;
    for (let i = 0; i < 40; i += 1) {
      const before = actorPoses(world);
      const { distanceM } = world.cursors[0];
      step();
      if (world.cursors[0].distanceM > distanceM) continue;
      crossed = true;
      const after = actorPoses(world);
      scene.update(before, after, 0.5, 0);
      const [x, y, z] = wrapper.position.toArray();
      expect(x).toBeCloseTo(0, 9);
      expect(Math.abs(z + 8)).toBeLessThan(0.02);
      expect(y).toBeCloseTo(-z / 8, 3);
      expect(wrapper.rotation.x).toBeCloseTo(Math.atan(1 / 8), 9);
    }
    expect(crossed).toBe(true);
  });

  it('snaps to the current pose when the previous pose was invisible', () => {
    const scene = build();
    const prev = [pose('ped-1', { positionM: [0, 0.85, 0], visible: false }), pose('car-1')];
    const cur = [pose('ped-1', { positionM: [10, 0.85, 8], visible: true }), pose('car-1')];
    scene.update(prev, cur, 0.5, 0);
    const g = scene.group.children[0]!;
    expect(g.visible).toBe(true);
    expect(g.position.x).toBeCloseTo(10);
    expect(g.position.z).toBeCloseTo(8);
  });

  it('shows brake lamps only while braking', () => {
    const scene = build();
    const lamp = scene.group.getObjectByName('BrakeLampsLit')!;
    const calm = [pose('ped-1'), pose('car-1')];
    scene.update(calm, calm, 1, 0);
    expect(lamp.visible).toBe(false);
    const braking = [pose('ped-1'), pose('car-1', { braking: true })];
    scene.update(braking, braking, 1, 0);
    expect(lamp.visible).toBe(true);
  });

  it('shows reverse lamps only while backing out', () => {
    const scene = build();
    const lamp = scene.group.getObjectByName('ReverseLampsLit')!;
    const forward = [pose('ped-1'), pose('car-1')];
    scene.update(forward, forward, 1, 0);
    expect(lamp.visible).toBe(false);
    const backing = [pose('ped-1'), pose('car-1', { reversing: true })];
    scene.update(backing, backing, 1, 0);
    expect(lamp.visible).toBe(true);
  });

  it('swings legs with stride and holds still for equal stride', () => {
    const scene = build();
    const leg = scene.group.getObjectByName('PedestrianLegL')!;
    const a = [pose('ped-1', { strideM: 0 }), pose('car-1')];
    const b = [pose('ped-1', { strideM: 0.175 }), pose('car-1')];
    scene.update(a, b, 1, 0);
    expect(leg.rotation.x).toBeCloseTo(0.5 * Math.sin(Math.PI * 0.175 / 0.7));
    const moving = leg.rotation.x;
    scene.update(b, b, 1, 0);
    expect(leg.rotation.x).toBe(0);
    expect(moving).not.toBe(0);
    scene.update(b, b, 1, 0);
    expect(leg.rotation.x).toBe(0);
  });

  it('disposes cloned resources once', () => {
    const scene = build();
    const meshes: Mesh[] = [];
    scene.group.traverse((n) => { if (n instanceof Mesh) meshes.push(n); });
    expect(meshes.length).toBeGreaterThan(0);
    const spies = meshes.flatMap((m) => [vi.spyOn(m.geometry, 'dispose'),
      vi.spyOn(m.material as MeshBasicMaterial, 'dispose')]);
    scene.dispose();
    scene.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });

  it('disposes the NPC glare sprite materials but not their shared texture', () => {
    const scene = build();
    const sprites: Sprite[] = [];
    scene.group.traverse((n) => { if (n instanceof Sprite) sprites.push(n); });
    expect(sprites.length).toBeGreaterThan(0);
    const materialSpies = sprites.map((s) => vi.spyOn(s.material, 'dispose'));
    const maps = sprites.map((s) => s.material.map).filter((m) => m !== null);
    const mapSpies = maps.map((m) => vi.spyOn(m!, 'dispose'));
    scene.dispose();
    for (const spy of materialSpies) expect(spy).toHaveBeenCalledOnce();
    for (const spy of mapSpies) expect(spy).not.toHaveBeenCalled();
  });

  it('disposes the headlamp panels with the rest', () => {
    const scene = build();
    const panels = scene.group.getObjectByName('HeadlampsLit') as Mesh<BoxGeometry, MeshBasicMaterial>;
    const spies = [vi.spyOn(panels.geometry, 'dispose'), vi.spyOn(panels.material, 'dispose')];
    scene.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });

  it('disposes the instanced wheels of its cars', () => {
    const scene = build();
    const wheels = scene.group.getObjectByName('Wheels') as InstancedMesh;
    const spies = [vi.spyOn(wheels, 'dispose'), vi.spyOn(wheels.geometry, 'dispose')];
    scene.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
  });

  it('exposes one beam per NPC car', () => {
    const scene = build();
    expect(scene.beams).toHaveLength(1);
    expect(scene.beams[0].name).toBe('NpcHeadlightBeam');
  });

  it('clones a supplied pedestrian template without sharing resources', () => {
    const tpl = new Group();
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    mesh.name = 'PedestrianBody';
    tpl.add(mesh);
    const scene = createActorsScene(definitions, templates(), tpl);
    const clone = scene.group.getObjectByName('PedestrianBody') as Mesh;
    expect(clone.geometry).not.toBe(mesh.geometry);
    const spy = vi.spyOn(mesh.geometry, 'dispose');
    scene.dispose();
    expect(spy).not.toHaveBeenCalled();
  });

  it.each(['template', 'placeholder'] as const)(
    'draws head and body of a %s walker as one mesh, looking the same, beside its swinging limbs', async (kind) => {
      const template = kind === 'placeholder' ? null
        : (await parseGlb(buildGlb('roadside'))).getObjectByName('PedestrianTemplate')!;
      const whole = template ?? createPlaceholderPedestrian();
      const names = ['PedestrianBody', 'PedestrianHead'];
      const parts = names.map((name) => whole.getObjectByName(name) as Mesh);
      const scene = createActorsScene([definitions[0]!], templates(), template);
      const walker = scene.group.children[0]!.children[0]!;
      const meshes: Mesh[] = [];
      walker.traverse((node) => { if (node instanceof Mesh) meshes.push(node); });
      expect(meshes.map(({ name }) => name).sort()).toEqual(
        ['PedestrianArmL', 'PedestrianArmR', 'PedestrianBody', 'PedestrianLegL', 'PedestrianLegR']);
      // Every corner of both parts: place, normal and, on the model, colour, in the walker's frame.
      const corners = (root: Object3D, from: readonly Mesh[]) => {
        root.updateWorldMatrix(true, true);
        const toRoot = root.matrixWorld.clone().invert();
        return from.flatMap((mesh) => {
          const matrix = toRoot.clone().multiply(mesh.matrixWorld);
          const { position, normal, color } = mesh.geometry.attributes;
          return Array.from(mesh.geometry.getIndex()!.array, (i) => [
            ...new Vector3().fromBufferAttribute(position!, i).applyMatrix4(matrix).toArray(),
            ...new Vector3().fromBufferAttribute(normal!, i).transformDirection(matrix).toArray(),
            ...color ? [color.getX(i), color.getY(i), color.getZ(i)] : [],
          ]);
        });
      };
      const separate = corners(whole, parts);
      const merged = corners(walker, [walker.getObjectByName('PedestrianBody') as Mesh]);
      expect(merged).toHaveLength(separate.length);
      const off = merged.map((corner, i) => Math.max(...corner.map((value, k) => Math.abs(value - separate[i]![k]!))));
      expect(Math.max(...off)).toBeLessThan(1e-5);
      // The model it was cloned from keeps its head; what the walker draws is freed with the scene.
      expect(names.every((name) => whole.getObjectByName(name))).toBe(true);
      const spies = meshes.map(({ geometry }) => vi.spyOn(geometry, 'dispose'));
      scene.dispose();
      for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
    });

  it('gives a CUV definition a CUV-length car', () => {
    const cuv = { ...definitions[1], id: 'car-2', model: 'cuv' } as ActorDefinition;
    const scene = createActorsScene([definitions[1], cuv], templates(), null);
    const poses = [pose('car-1'), pose('car-2')];
    scene.update(poses, poses, 1, 0);
    const [sedan, crossover] = scene.group.children;
    expect(bodyBounds(sedan!).getSize(new Vector3()).z).toBeCloseTo(4.6, 6);
    expect(bodyBounds(crossover!).getSize(new Vector3()).z).toBeCloseTo(4.35, 6);
  });

  it('lights headlamps from the conditions and leaves them off without lighting', () => {
    const night = createActorsScene([definitions[1]], templates(), null, {
      conditions: { timeOfDay: 'night', weather: 'clear' }, isCovered: () => false });
    const noon = createActorsScene([definitions[1]], templates(), null, {
      conditions: { timeOfDay: 'noon', weather: 'clear' }, isCovered: () => false });
    const unlit = createActorsScene([definitions[1]], templates(), null);
    const covered = createActorsScene([definitions[1]], templates(), null, {
      conditions: { timeOfDay: 'noon', weather: 'clear' }, isCovered: () => true });
    const poses = [pose('car-1')];
    for (const scene of [night, noon, unlit, covered]) scene.update(poses, poses, 1, 0);
    const lit = (scene: typeof night) => scene.group.getObjectByName('HeadlampsLit')!.visible;
    expect(lit(night)).toBe(true);
    expect(lit(noon)).toBe(false);
    expect(lit(unlit)).toBe(false);
    expect(lit(covered)).toBe(true);
  });

  it('shows a car\'s rear lights whenever its headlights are on', () => {
    const template = vehicleTemplate();
    const lamp = new Object3D();
    lamp.name = 'RearLampsLit';
    template.getObjectByName('Exterior')!.add(lamp);
    const poses = [pose('car-1')];
    const rearLit = (timeOfDay: 'night' | 'noon', covered: boolean) => {
      const scene = createActorsScene([definitions[1]], templates(template), null, {
        conditions: { timeOfDay, weather: 'clear' }, isCovered: () => covered });
      scene.update(poses, poses, 1, 0);
      return scene.group.getObjectByName('RearLampsLit')!.visible;
    };
    expect(rearLit('night', false)).toBe(true);
    expect(rearLit('noon', false)).toBe(false);
    expect(rearLit('noon', true)).toBe(true); // in the covered car park
  });

  it('dims a car\'s beam close behind the learner, from where both are drawn', () => {
    const scene = createActorsScene([definitions[1]], templates(), null, {
      conditions: { timeOfDay: 'night', weather: 'clear' }, isCovered: () => false });
    const learner = { root: new Object3D(), lengthM: 4.6 };
    const at = (z: number) => [pose('car-1', { positionM: [0, 0.7, z] })];
    const beam = scene.beams[0]!;
    const draw = (from: number, to: number, alpha: number, near?: typeof learner) => {
      scene.update(at(from), at(to), alpha, 0, near);
      return beam.intensity;
    };
    const full = draw(5.8, 5.8, 1);
    expect(draw(5.8, 5.8, 1, learner)).toBeLessThan(full * 0.05);
    expect(draw(20, 20, 1, learner)).toBe(full);
    expect(draw(9, 7, 0.5, learner)).toBeCloseTo(draw(8, 8, 1, learner), 6);
    learner.root.position.z = -20; // the learner drives off
    expect(draw(5.8, 5.8, 1, learner)).toBe(full);
  });

  it('tilts the car and its wheels to the slope', () => {
    const scene = build();
    const place = (pitchRad: number, fromPitchRad = pitchRad, alpha = 1) => {
      const at = (value: number) =>
        [pose('ped-1'), pose('car-1', { positionM: [5, 2.2, -12], yawRad: 0.7, pitchRad: value })];
      scene.update(at(fromPitchRad), at(pitchRad), alpha, 0);
      scene.group.updateMatrixWorld(true);
    };
    const worldAt = (name: string) =>
      scene.group.getObjectByName(name)!.getWorldPosition(new Vector3());
    const axleRiseM = () => worldAt('WheelFL').y - worldAt('WheelRL').y;
    place(0);
    const baseM = worldAt('WheelFL').distanceTo(worldAt('WheelRL'));
    expect(axleRiseM()).toBeCloseTo(0, 6);
    const beamDropM = () => worldAt('NpcHeadlightBeam').y - worldAt('NpcHeadlightBeamTarget').y;
    const flatBeamDropM = beamDropM();

    const pitchRad = Math.atan(1 / 8);
    place(pitchRad);
    expect(axleRiseM()).toBeCloseTo(baseM * Math.sin(pitchRad), 6);
    expect(worldAt('WheelFL').y).toBeCloseTo(worldAt('WheelFR').y, 6); // no roll, at any yaw
    expect(beamDropM()).toBeLessThan(flatBeamDropM - 1); // the beam tilts up with the car
    place(-pitchRad);
    expect(axleRiseM()).toBeCloseTo(-baseM * Math.sin(pitchRad), 6);
    place(pitchRad, 0, 0.5);
    expect(axleRiseM()).toBeCloseTo(baseM * Math.sin(pitchRad / 2), 6);
  });

  it('rolls and steers car wheels from the pose', () => {
    const scene = build();
    const a = [pose('ped-1'), pose('car-1', { strideM: 0 })];
    const b = [pose('ped-1'), pose('car-1', { strideM: 0.31 * Math.PI, steerRad: 0.2 })];
    scene.update(a, b, 0.5, 0);
    const front = scene.group.getObjectByName('WheelFL')!;
    expect(front.rotation.x).toBeCloseTo(-Math.PI / 2, 6);
    expect(front.parent!.rotation.y).toBeCloseTo(0.1, 6);
  });
});
