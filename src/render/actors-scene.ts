import {
  BoxGeometry, Group, InstancedMesh, Mesh, MeshLambertMaterial, SphereGeometry, Sprite, type Material, type Object3D, type SpotLight,
} from 'three';
import type { ActorDefinition, Vec3Data, VehicleId } from '../contracts';
import type { ActorPose } from '../world/actors';
import { npcHeadlightsOn, type Conditions } from '../world/weather/conditions';
import { mergeShell } from './merge-shell';
import { createNpcCar, type LearnerBody, type NpcCar } from './npc-car';

export interface ActorsScene {
  readonly group: Group;
  /** One headlight beam per NPC car, in definition order. */
  readonly beams: readonly SpotLight[];
  /** The NPC cars, in definition order, with the model each was made from. */
  readonly cars: readonly { readonly model: VehicleId; readonly root: Object3D; readonly template: Object3D }[];
  /** With a `learner`, placed for this frame, the beams of cars close behind it weaken. */
  update(previous: readonly ActorPose[], current: readonly ActorPose[], alpha: number,
    timeS: number, learner?: LearnerBody): void;
  dispose(): void;
}

const LIMBS = ['PedestrianLegL', 'PedestrianLegR', 'PedestrianArmL', 'PedestrianArmR'];
const SWING_RAD = 0.5;
const STRIDE_PERIOD_M = 0.7;
const HIP_Y = 0.8;
const SHOULDER_Y = 1.4;

function limb(name: string, size: [number, number, number], pivotY: number, x: number,
  material: Material): Mesh {
  const geometry = new BoxGeometry(...size);
  geometry.translate(0, -size[1] / 2, 0); // pivot at the top (hip / shoulder)
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(x, pivotY, 0);
  return mesh;
}

/** Six-mesh stand-in, 1.7 m tall with its base at y = 0; the GLB uses the same node names and pivots. */
export function createPlaceholderPedestrian(): Group {
  const root = new Group();
  root.name = 'PedestrianPlaceholder';
  const material = new MeshLambertMaterial({ color: '#4f6d8f' });
  const body = new Mesh(new BoxGeometry(0.4, 0.6, 0.22), material);
  body.name = 'PedestrianBody';
  body.position.y = (HIP_Y + SHOULDER_Y) / 2;
  const head = new Mesh(new SphereGeometry(0.15, 8, 6), material);
  head.name = 'PedestrianHead';
  head.position.y = 1.55;
  root.add(body, head,
    limb('PedestrianLegL', [0.17, HIP_Y, 0.17], HIP_Y, -0.11, material),
    limb('PedestrianLegR', [0.17, HIP_Y, 0.17], HIP_Y, 0.11, material),
    limb('PedestrianArmL', [0.1, 0.6, 0.1], SHOULDER_Y, -0.26, material),
    limb('PedestrianArmR', [0.1, 0.6, 0.1], SHOULDER_Y, 0.26, material));
  return root;
}

/** Deep-copies a template so the clone owns its geometries and materials. */
function cloneOwned(template: Object3D): Object3D {
  const clone = template.clone(true);
  clone.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.geometry = node.geometry.clone();
    node.material = Array.isArray(node.material)
      ? node.material.map((m: Material) => m.clone()) : node.material.clone();
  });
  return clone;
}

function shortestYaw(from: number, to: number, alpha: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + delta * alpha;
}

interface ActorVisual {
  readonly wrapper: Group;
  readonly halfHeightM: number;
  readonly kind: ActorDefinition['kind'];
  readonly car: NpcCar | undefined;
  readonly legL: Object3D | undefined;
  readonly legR: Object3D | undefined;
  readonly armL: Object3D | undefined;
  readonly armR: Object3D | undefined;
}

export function createActorsScene(
  definitions: readonly ActorDefinition[],
  vehicleTemplates: Readonly<Record<VehicleId, Object3D>>,
  pedestrianTemplate: Object3D | null,
  lighting?: { readonly conditions: Conditions; isCovered(point: Vec3Data): boolean },
): ActorsScene {
  const group = new Group();
  group.name = 'lesson-actors';
  const visuals = new Map<string, ActorVisual>();
  const beams: SpotLight[] = [];
  const cars: { model: VehicleId; root: Object3D; template: Object3D }[] = [];
  for (const definition of definitions) {
    const wrapper = new Group();
    wrapper.name = definition.id;
    wrapper.visible = false;
    wrapper.rotation.order = 'YXZ'; // pitch, then yaw, as in oriented-box.ts
    const [, halfHeight] = definition.halfExtentsM;
    let body: Object3D;
    let car: NpcCar | undefined;
    if (definition.kind === 'car') {
      const model = definition.model ?? 'sedan';
      const template = vehicleTemplates[model];
      car = createNpcCar(template, model);
      body = car.root;
      beams.push(car.beam);
      cars.push({ model, root: car.root, template });
    } else {
      if (pedestrianTemplate) {
        body = cloneOwned(pedestrianTemplate);
        body.visible = true; // the environment hides its template; the wrapper controls visibility
      } else {
        body = createPlaceholderPedestrian();
      }
      // The head never moves on its own, so it joins the body.
      mergeShell(body, LIMBS, 'PedestrianBody');
    }
    wrapper.add(body);
    group.add(wrapper);
    visuals.set(definition.id, {
      wrapper, halfHeightM: halfHeight, kind: definition.kind,
      car,
      legL: body.getObjectByName('PedestrianLegL') ?? undefined,
      legR: body.getObjectByName('PedestrianLegR') ?? undefined,
      armL: body.getObjectByName('PedestrianArmL') ?? undefined,
      armR: body.getObjectByName('PedestrianArmR') ?? undefined,
    });
  }

  let disposed = false;
  return {
    group,
    beams,
    cars,
    update(previous, current, alpha, timeS, learner) {
      if (disposed) return;
      const before = new Map(previous.map((pose) => [pose.id, pose]));
      for (const pose of current) {
        const visual = visuals.get(pose.id);
        if (!visual) continue;
        // An invisible previous pose (finished cycle) must not be lerped from: snap instead.
        const prior = before.get(pose.id);
        const from = prior?.visible ? prior : pose;
        const { wrapper } = visual;
        wrapper.visible = pose.visible;
        wrapper.position.set(
          from.positionM[0] + (pose.positionM[0] - from.positionM[0]) * alpha,
          from.positionM[1] + (pose.positionM[1] - from.positionM[1]) * alpha - visual.halfHeightM,
          from.positionM[2] + (pose.positionM[2] - from.positionM[2]) * alpha);
        wrapper.rotation.y = shortestYaw(from.yawRad, pose.yawRad, alpha);
        wrapper.rotation.x = from.pitchRad + (pose.pitchRad - from.pitchRad) * alpha;
        if (visual.car) {
          const headlights = lighting
            ? npcHeadlightsOn(lighting.conditions, lighting.isCovered(pose.positionM)) : false;
          visual.car.update({
            strideM: from.strideM + (pose.strideM - from.strideM) * alpha,
            steerRad: from.steerRad + (pose.steerRad - from.steerRad) * alpha,
            braking: pose.braking,
            reversing: pose.reversing,
            indicator: pose.indicator,
          }, headlights, timeS, learner);
        }
        if (visual.kind === 'pedestrian') {
          const moving = pose.strideM !== from.strideM;
          const stride = from.strideM + (pose.strideM - from.strideM) * alpha;
          const swing = moving ? SWING_RAD * Math.sin(Math.PI * stride / STRIDE_PERIOD_M) : 0;
          if (visual.legL) visual.legL.rotation.x = swing;
          if (visual.legR) visual.legR.rotation.x = -swing;
          if (visual.armL) visual.armL.rotation.x = -swing;
          if (visual.armR) visual.armR.rotation.x = swing;
        }
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const resources = new Set<{ dispose(): void }>();
      group.traverse((object) => {
        // Glare sprite materials are per car; their texture is a shared cache and stays alive.
        if (object instanceof Sprite) { resources.add(object.material); return; }
        if (!(object instanceof Mesh)) return;
        if (object instanceof InstancedMesh) resources.add(object);
        resources.add(object.geometry);
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) resources.add(material);
      });
      for (const resource of resources) resource.dispose();
      group.clear();
    },
  };
}
