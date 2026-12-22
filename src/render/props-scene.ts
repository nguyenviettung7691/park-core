import {
  Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Material, type Object3D,
} from 'three';
import { PROP_SPECS, propCollider, type PropPlacement } from '../world/props';
import { createParkedVehicle } from './parked-vehicle';

export interface PropsScene {
  readonly group: Group;
  /** The parked-car clones in `group`. */
  readonly parkedCars: readonly Object3D[];
  dispose(): void;
}

const UP = new Vector3(0, 1, 0);

/** The environment's hidden single-mesh template for one prop kind. */
function templateMesh(environment: Object3D, name: string): Mesh {
  const template = environment.getObjectByName(name);
  if (!template) throw new Error(`Missing environment node: ${name}`);
  if (!(template instanceof Mesh) || Array.isArray(template.material)) {
    throw new Error(`${name} must be a single mesh`);
  }
  return template;
}

/**
 * The map's static props: one `InstancedMesh` per template kind (owned geometry/material clones,
 * one draw call per kind) and a parked-vehicle clone per `parked-car`. Owns every clone.
 */
export function createPropsScene(
  placements: readonly PropPlacement[],
  environment: Object3D,
  vehicleTemplate: Object3D,
): PropsScene {
  const group = new Group();
  group.name = 'map-props';
  const carPlacements: PropPlacement[] = [];
  const byTemplate = new Map<string, PropPlacement[]>();
  for (const placement of placements) {
    const template = PROP_SPECS[placement.kind].template;
    if (template === null) {
      carPlacements.push(placement);
      continue;
    }
    const list = byTemplate.get(template) ?? [];
    list.push(placement);
    byTemplate.set(template, list);
  }
  // Resolve every template before cloning anything, so a missing one leaks nothing.
  const templates = [...byTemplate].map(([name, list]) => [templateMesh(environment, name), list] as const);
  const parkedCars = carPlacements.map((placement) =>
    createParkedVehicle(vehicleTemplate, propCollider(placement)));
  for (const car of parkedCars) group.add(car);
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const position = new Vector3();
  const unit = new Vector3(1, 1, 1);
  for (const [template, list] of templates) {
    const name = template.name;
    const geometry: BufferGeometry = template.geometry.clone();
    const material: Material = (template.material as Material).clone();
    const mesh = new InstancedMesh(geometry, material, list.length);
    mesh.name = `props-${name}`;
    list.forEach((placement, index) => {
      rotation.setFromAxisAngle(UP, placement.yawRad);
      position.set(placement.x, placement.y ?? 0, placement.z);
      mesh.setMatrixAt(index, matrix.compose(position, rotation, unit));
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  let disposed = false;
  return {
    group,
    parkedCars,
    dispose() {
      if (disposed) return;
      disposed = true;
      const resources = new Set<{ dispose(): void }>();
      group.traverse((object) => {
        if (object instanceof InstancedMesh) resources.add(object);
        if (!(object instanceof Mesh)) return;
        resources.add(object.geometry);
        for (const item of Array.isArray(object.material) ? object.material : [object.material]) {
          resources.add(item);
        }
      });
      for (const resource of resources) resource.dispose();
      group.clear();
    },
  };
}
