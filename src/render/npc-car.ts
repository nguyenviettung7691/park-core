import {
  Box3, BufferGeometry, Group, Material, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3,
  type Object3D,
} from 'three';
import type { Indicator, VehicleId } from '../contracts';
import { profiles } from '../vehicle/profiles';

/** Turn-lamp flash rate: on for half of each 1 / BLINK_HZ period. */
export const BLINK_HZ = 1.5;

const HEADLAMP_COLOR = '#fff4d6';
const HEADLAMP_SIZE_M: readonly [number, number] = [0.3, 0.12];
const HEADLAMP_INSET_M = 0.3;
const HEADLAMP_HEIGHT_M = 0.65;
const HEADLAMP_PROUD_M = 0.01;

const WHEELS = ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'] as const;
const LIT_LAMPS = ['BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit'];

export interface NpcCarPose {
  readonly strideM: number;
  readonly steerRad: number;
  readonly braking: boolean;
  readonly indicator: Indicator;
}

export interface NpcCar {
  /** Base at y = 0, centred on the actor box, nose towards −z. */
  readonly root: Group;
  update(pose: NpcCarPose, headlights: boolean, timeS: number): void;
}

/**
 * A true-proportion NPC car: the template's exterior and wheels, scaled uniformly to the
 * model's body length. Wheels spin about their axle inside a steer pivot, so roll and steer
 * compose; lamps are meshes only (no lights).
 */
export function createNpcCar(template: Object3D, model: VehicleId): NpcCar {
  const profile = profiles[model];
  const [bodyWidthM, , bodyLengthM] = profile.bodySizeM;
  const root = new Group();
  root.name = `npc-${model}`;
  const shape = new Group();
  const geometries = new Map<BufferGeometry, BufferGeometry>();
  const materials = new Map<Material, Material>();
  function ownMaterial(material: Material): Material {
    let copy = materials.get(material);
    if (!copy) {
      copy = material.clone();
      materials.set(material, copy);
    }
    return copy;
  }
  function cloneOwned(name: string): Object3D {
    const source = template.getObjectByName(name);
    if (!source) throw new Error(`Missing NPC car template node: ${name}`);
    const clone = source.clone(true);
    clone.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const sourceGeometry: BufferGeometry = node.geometry;
      const geometry = geometries.get(sourceGeometry) ?? sourceGeometry.clone();
      geometries.set(sourceGeometry, geometry);
      node.geometry = geometry;
      node.material = Array.isArray(node.material)
        ? node.material.map(ownMaterial) : ownMaterial(node.material);
    });
    return clone;
  }

  shape.add(cloneOwned('Exterior'));
  // Each wheel sits in a pivot at its hub: the pivot yaws (steer), the wheel spins about x.
  const wheels: Object3D[] = [];
  const steerPivots: Object3D[] = [];
  for (const name of WHEELS) {
    const wheel = cloneOwned(name);
    const pivot = new Group();
    pivot.name = `${name}Pivot`;
    pivot.position.copy(wheel.position);
    wheel.position.set(0, 0, 0);
    pivot.add(wheel);
    shape.add(pivot);
    wheels.push(wheel);
    if (name === 'WheelFL' || name === 'WheelFR') steerPivots.push(pivot);
  }

  const glazing = shape.getObjectByName('ParkedGlazing');
  if (glazing) glazing.visible = true;
  const exteriorGlazing = shape.getObjectByName('ExteriorGlazing');
  if (exteriorGlazing) exteriorGlazing.visible = false;
  // Lit lamp panels start hidden and stay out of the bounds fit (Box3.setFromObject counts
  // hidden children; outboard panels would rescale the car).
  const lamps: { lamp: Object3D; parent: Object3D }[] = [];
  for (const name of LIT_LAMPS) {
    const lamp = shape.getObjectByName(name);
    if (!lamp?.parent) continue;
    lamp.visible = false;
    lamps.push({ lamp, parent: lamp.parent });
    lamp.removeFromParent();
  }
  const bounds = new Box3().setFromObject(shape);
  for (const { lamp, parent } of lamps) parent.add(lamp);
  const size = bounds.getSize(new Vector3());
  if ([size.x, size.y, size.z].some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error('Invalid NPC car template bounds');
  }
  const scale = bodyLengthM / size.z;
  shape.scale.setScalar(scale);
  shape.position.set(-(bounds.min.x + bounds.max.x) / 2 * scale, -bounds.min.y * scale,
    -(bounds.min.z + bounds.max.z) / 2 * scale);
  root.add(shape);

  const headlamps = new Group();
  headlamps.name = 'HeadlampsLit';
  headlamps.visible = false;
  const panelGeometry = new PlaneGeometry(...HEADLAMP_SIZE_M).rotateY(Math.PI); // faces −z
  const panelMaterial = new MeshBasicMaterial({ color: HEADLAMP_COLOR });
  for (const side of [-1, 1]) {
    const panel = new Mesh(panelGeometry, panelMaterial);
    panel.name = side < 0 ? 'HeadlampLeft' : 'HeadlampRight';
    panel.position.set(side * (bodyWidthM / 2 - HEADLAMP_INSET_M), HEADLAMP_HEIGHT_M,
      -bodyLengthM / 2 - HEADLAMP_PROUD_M);
    headlamps.add(panel);
  }
  root.add(headlamps);

  const brake = shape.getObjectByName('BrakeLampsLit');
  const turnLeft = shape.getObjectByName('TurnSignalLeftLit');
  const turnRight = shape.getObjectByName('TurnSignalRightLit');
  return {
    root,
    update(pose, headlights, timeS) {
      const spin = -pose.strideM / profile.tireRadiusM;
      for (const wheel of wheels) wheel.rotation.x = spin;
      for (const pivot of steerPivots) pivot.rotation.y = pose.steerRad;
      if (brake) brake.visible = pose.braking;
      const flashOn = Math.floor(timeS * BLINK_HZ * 2) % 2 === 0;
      if (turnLeft) turnLeft.visible = pose.indicator === 'left' && flashOn;
      if (turnRight) turnRight.visible = pose.indicator === 'right' && flashOn;
      headlamps.visible = headlights;
    },
  };
}
