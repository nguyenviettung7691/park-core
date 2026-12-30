import {
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Object3D,
} from 'three';
import type { LessonRuntime, OrientedRegion, ScenarioDefinition } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { createParkedVehicle } from './parked-vehicle';

export const PURPLE = '#9B59B6';
export const REGION_LIFT_M = 0.015;
const HIGHLIGHT_LIFT_M = 0.04;
const UP = new Vector3(0, 1, 0);
const FLAT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

export interface LessonScene {
  readonly group: Group;
  /** The parked-car clones in `group`. */
  readonly parkedCars: readonly Object3D[];
  update(runtime: LessonRuntime): void;
  dispose(): void;
}

/** Lays the plane on the region's floor: `liftM` above `centerM[1]`. */
function orient(mesh: Mesh, region: OrientedRegion, liftM: number): void {
  mesh.position.set(region.centerM[0], region.centerM[1] + liftM, region.centerM[2]);
  mesh.quaternion.setFromAxisAngle(UP, region.headingRad).multiply(FLAT);
}

function createRegionMesh(
  region: OrientedRegion,
  color: string,
  opacity: number,
  name: string,
): Mesh {
  const mesh = new Mesh(
    new PlaneGeometry(region.halfWidthM * 2, region.halfLengthM * 2),
    new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  );
  mesh.name = name;
  mesh.renderOrder = 1;
  orient(mesh, region, REGION_LIFT_M);
  return mesh;
}

/** A visible copy of the environment's hidden `WheelStopTemplate` at the collider pose; owns its resources. */
function createWheelStop(template: Object3D, collider: ColliderBox): Object3D {
  const stop = template.clone(true);
  stop.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.geometry = node.geometry.clone();
    node.material = Array.isArray(node.material)
      ? node.material.map((material) => material.clone()) : node.material.clone();
  });
  stop.name = collider.id;
  stop.visible = true;
  stop.position.set(...collider.centerM);
  stop.rotation.set(0, collider.yawRad, 0);
  return stop;
}

export function createLessonScene(
  scenario: ScenarioDefinition,
  vehicleTemplate: Object3D,
  wheelStopTemplate: Object3D | null,
): LessonScene {
  const group = new Group();
  group.name = 'lesson-visuals';
  group.add(createRegionMesh(scenario.target.region, PURPLE, 0.2, 'lesson-target'));
  for (const [id, region] of Object.entries(scenario.regions)) {
    group.add(createRegionMesh(region, PURPLE, 0.08, `lesson-region-${id}`));
  }
  const highlight = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ color: PURPLE, transparent: true, opacity: 0.3, depthWrite: false }),
  );
  highlight.name = 'lesson-current-step';
  highlight.position.y = HIGHLIGHT_LIFT_M;
  highlight.renderOrder = 2;
  group.add(highlight);
  const parkedCars: Object3D[] = [];
  for (const collider of scenario.obstacles) {
    if (collider.kind === 'wheel-stop') {
      if (!wheelStopTemplate) throw new Error('Missing environment node: WheelStopTemplate');
      group.add(createWheelStop(wheelStopTemplate, collider));
    } else {
      const car = createParkedVehicle(vehicleTemplate, collider);
      parkedCars.push(car);
      group.add(car);
    }
  }

  let disposed = false;
  return {
    group,
    parkedCars,
    update(runtime) {
      if (disposed) return;
      const step = scenario.steps[runtime.stepIndex];
      const region = step?.highlightId ? scenario.regions[step.highlightId] : undefined;
      if (!region) {
        highlight.visible = false;
        return;
      }
      highlight.visible = true;
      highlight.scale.set(region.halfWidthM * 2, region.halfLengthM * 2, 1);
      orient(highlight, region, HIGHLIGHT_LIFT_M);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const resources = new Set<{ dispose(): void }>();
      group.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        resources.add(object.geometry);
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) resources.add(material);
      });
      for (const resource of resources) resource.dispose();
      group.clear();
    },
  };
}
