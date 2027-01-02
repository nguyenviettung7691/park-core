import { Group, InstancedMesh, Matrix4, PerspectiveCamera, Vector3, type Object3D } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import type { EnvironmentId, VehicleId } from '../contracts';
import { parseGlb } from '../test/parse-glb';
import { windshields } from '../vehicle/asset-contract';
import type { Weather } from '../world/weather/conditions';
import { sampleBeads } from './bead-layout';
import { createNpcCar } from './npc-car';
import { createParkedVehicle } from './parked-vehicle';
import { beadLimits, createRainScene, type RainSceneOptions } from './rain-scene';
import { MAX_DROPS } from './windshield-drops';

const models = {} as Record<VehicleId, Object3D>;
beforeAll(async () => {
  for (const id of ['sedan', 'cuv'] as const) {
    models[id] = (await parseGlb(buildGlb(id, { wiperArms: true }))).children[0]!;
  }
});

function setup(environmentId: EnvironmentId, weather: Weather, extra: Partial<RainSceneOptions> = {},
  at: { npc?: [number, number, number]; parked?: [number, number, number] } = {}) {
  const vehicle = models.sedan.clone(true);
  const npc = (model: VehicleId) => {
    const wrapper = new Group();
    const { root } = createNpcCar(models[model], model);
    wrapper.add(root);
    wrapper.position.set(...(at.npc ?? [0, 0, -10]));
    return { model, root, wrapper, template: models[model] };
  };
  const npcCars = [npc('sedan'), npc('cuv')];
  const parked = createParkedVehicle(models.sedan, { id: 'parked', kind: 'obstacle',
    centerM: at.parked ?? [3, 0.8, 5], halfExtentsM: [0.9, 0.8, 2.3], yawRad: 0 });
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.2, 0);
  const rain = createRainScene({ vehicle, vehicleId: 'sedan', npcCars, parkedCars: [parked], environmentId,
    conditions: { timeOfDay: 'noon', weather }, preset: 'performance', ...extra });
  const step = (seconds: number, learner = { wipers: false, covered: false }) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) rain.update(1 / 60, learner, camera);
  };
  return { vehicle, npcCars, parked, camera, rain, step };
}

function beads(root: Object3D): InstancedMesh[] {
  const found: InstancedMesh[] = [];
  root.traverse((node) => { if (node instanceof InstancedMesh && node.name.startsWith('rain-')) found.push(node); });
  return found;
}
/** The learner's mirrors have small meshes of their own, hidden until one of them is drawn (#229). */
const shownBeads = (root: Object3D) => beads(root).filter((mesh) => mesh.visible);
const count = (root: Object3D) => beads(root).reduce((sum, mesh) => sum + mesh.count, 0);
const armX = (root: Object3D) => root.getObjectByName('WiperArmLeft')!.quaternion.toArray();

describe('rain on every car', () => {
  it('limits beads by graphics preset', () => {
    expect(beadLimits('high')).toEqual({ learner: 1500, other: 500 });
    expect(beadLimits('balanced')).toEqual({ learner: 800, other: 250 });
    expect(beadLimits('custom')).toEqual(beadLimits('balanced'));
    expect(beadLimits('performance')).toEqual({ learner: 300, other: 100 });
  });

  it.each([['roadside', 'clear'], ['roadside', 'fog'], ['garage', 'storm']] as const)(
    'creates no beads on %s in %s, but the wipers still sweep', (environment, weather) => {
      const { vehicle, npcCars, parked, rain, step } = setup(environment, weather);
      const rest = armX(vehicle), npcRest = armX(npcCars[0]!.root);
      step(0.5, { wipers: true, covered: environment === 'garage' });
      for (const root of [vehicle, parked, ...npcCars.map((car) => car.root)]) expect(beads(root)).toHaveLength(0);
      expect(armX(vehicle)).not.toEqual(rest);
      expect(armX(npcCars[0]!.root)).toEqual(npcRest);
      expect(rain.learner.windshieldDrops).toBe(0);
    });

  it('starts the learner dry and the cars already outdoors wet', () => {
    const { vehicle, npcCars, parked, step } = setup('roadside', 'storm');
    expect(count(vehicle)).toBe(0);
    expect(count(parked)).toBe(250);
    for (const { root } of npcCars) expect(count(root)).toBe(250);
    step(13);
    expect(count(vehicle)).toBe(450);
  });

  it('starts the learner as wet as the rain can make the car, when the workload says so (#218)', () => {
    for (const weather of ['light-rain', 'storm'] as const) {
      const { vehicle, rain, step } = setup('roadside', weather, { startWet: true });
      expect(count(vehicle)).toBe(450);
      expect(rain.learner).toMatchObject({ windshieldDrops: MAX_DROPS, bodyBeads: 300 });
      step(1, { wipers: true, covered: false });
      expect(rain.learner.windshieldDrops).toBeLessThan(MAX_DROPS);
      expect(rain.learner.bodyBeads).toBe(300);
    }
    expect(count(setup('roadside', 'cloudy', { startWet: true }).vehicle)).toBe(0);
  });

  it('draws the beads of every car in one call', () => {
    const { vehicle, npcCars, parked } = setup('roadside', 'storm');
    for (const root of [vehicle, parked, ...npcCars.map((car) => car.root)]) expect(shownBeads(root)).toHaveLength(1);
  });

  it('wets the paint and glass of an NPC car of the other model, whatever its meshes', () => {
    const { npcCars } = setup('roadside', 'storm');
    const [mesh] = beads(npcCars[1]!.root);
    const spots = sampleBeads(models.cuv, windshields.cuv, 300, 118).slice(0, beadLimits('performance').other);
    expect(mesh!.count).toBe(MAX_DROPS + spots.length);
    const matrix = new Matrix4(), at = new Vector3();
    spots.forEach(({ position }, i) => {
      mesh!.getMatrixAt(MAX_DROPS + i, matrix);
      expect(at.setFromMatrixPosition(matrix).distanceTo(new Vector3(...position))).toBeLessThan(0.01);
    });
  });

  it('keeps a car parked under cover dry', () => {
    expect(count(setup('carpark', 'storm', {}, { parked: [5, 0.8, 5] }).parked)).toBe(0);
  });

  it('keeps rain off the learner while covered', () => {
    const { rain, step } = setup('carpark', 'storm');
    step(3, { wipers: false, covered: true });
    expect(rain.learner).toMatchObject({ windshieldDrops: 0, bodyBeads: 0 });
  });

  it('runs NPC wipers in the rain, out of step with each other', () => {
    const { npcCars, step } = setup('roadside', 'light-rain');
    const angles = npcCars.map(({ root }) => armX(root));
    step(0.25);
    npcCars.forEach(({ root }, i) => expect(armX(root)).not.toEqual(angles[i]));
    const phaseOf = ({ root }: { root: Object3D }) => root.getObjectByName('WiperArmLeft')!.quaternion;
    const rests = (['sedan', 'cuv'] as const).map((id) => models[id].getObjectByName('WiperArmLeft')!.quaternion);
    const swept = npcCars.map((car, i) => phaseOf(car).angleTo(rests[i]!));
    expect(Math.abs(swept[0]! - swept[1]!)).toBeGreaterThan(0.05);
  });

  it('parks NPC wipers after the stroke once the car is under cover', () => {
    const { npcCars, step } = setup('carpark', 'storm', {}, { npc: [100, 0, 100] });
    step(0.4);
    for (const { wrapper } of npcCars) wrapper.position.set(5, 0, 5);
    step(1.1);
    const rest = models.sedan.getObjectByName('WiperArmLeft')!.quaternion;
    const arm = npcCars[0]!.root.getObjectByName('WiperArmLeft')!.quaternion;
    expect(arm.angleTo(rest)).toBeCloseTo(0, 5);
  });

  it('pauses an NPC car that is not on the road', () => {
    const { npcCars, step } = setup('roadside', 'storm');
    npcCars[0]!.wrapper.visible = false;
    const before = armX(npcCars[0]!.root);
    step(0.3);
    expect(armX(npcCars[0]!.root)).toEqual(before);
  });

  it('draws beads on other cars only within 15 m of the camera', () => {
    const { vehicle, npcCars, parked, camera, step } = setup('roadside', 'storm', {},
      { npc: [0, 0, -10], parked: [0, 0.8, -10] });
    camera.position.set(0, 0.8, 4);
    step(1 / 60);
    for (const root of [parked, npcCars[0]!.root]) expect(beads(root).every((mesh) => mesh.visible)).toBe(true);
    camera.position.set(0, 0.8, 6);
    step(1 / 60);
    for (const root of [parked, npcCars[0]!.root]) expect(beads(root).every((mesh) => !mesh.visible)).toBe(true);
    expect(shownBeads(vehicle)).toHaveLength(1);
  });

  it('draws the wiper arms of other cars only that close too, dry or wet', () => {
    const { vehicle, npcCars, camera, step } = setup('roadside', 'clear');
    const arm = (root: Object3D) => root.getObjectByName('WiperArmLeft')!;
    camera.position.set(0, 0.8, 4);
    step(1 / 60);
    expect(arm(npcCars[0]!.root).visible).toBe(true);
    camera.position.set(0, 0.8, 30);
    step(1 / 60);
    expect(arm(npcCars[0]!.root).visible).toBe(false);
    expect(arm(vehicle).visible).toBe(true);
  });

  it('removes every bead on dispose', () => {
    const { vehicle, npcCars, parked, rain } = setup('roadside', 'storm');
    rain.dispose();
    for (const root of [vehicle, parked, ...npcCars.map((car) => car.root)]) expect(beads(root)).toHaveLength(0);
  });
});
