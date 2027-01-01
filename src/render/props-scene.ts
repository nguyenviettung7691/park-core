import {
  Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry, type Material, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PROP_SPECS, propCollider, type PropPlacement } from '../world/props';
import { looksAlike } from './merge-shell';
import { createParkedVehicle } from './parked-vehicle';

export interface PropsScene {
  readonly group: Group;
  /** The parked-car clones in `group`. */
  readonly parkedCars: readonly Object3D[];
  dispose(): void;
}

const UP = new Vector3(0, 1, 0);

/** The environment's hidden single-mesh template for one prop kind. */
function templateMesh(environment: Object3D, name: string): Mesh<BufferGeometry, Material> {
  const template = environment.getObjectByName(name);
  if (!template) throw new Error(`Missing environment node: ${name}`);
  if (!(template instanceof Mesh) || Array.isArray(template.material)) {
    throw new Error(`${name} must be a single mesh`);
  }
  return template as Mesh<BufferGeometry, Material>;
}

/**
 * The map's static props: one mesh with every prop of every kind (one more for each other look of material) and a
 * parked-vehicle clone per `parked-car`. Owns every clone.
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
  const looks: { readonly material: Material; readonly copies: BufferGeometry[] }[] = [];
  for (const [{ geometry, material }, list] of templates) {
    let look = looks.find((other) => looksAlike(other.material, material));
    if (!look) looks.push(look = { material, copies: [] });
    for (const placement of list) {
      rotation.setFromAxisAngle(UP, placement.yawRad);
      position.set(placement.x, placement.y ?? 0, placement.z);
      look.copies.push(geometry.clone().applyMatrix4(matrix.compose(position, rotation, unit)));
    }
  }
  for (const { material, copies } of looks) {
    const geometry = mergeGeometries(copies) as BufferGeometry | null;
    if (!geometry) throw new Error('The prop templates do not match each other');
    const mesh = new Mesh(geometry, material.clone());
    mesh.name = 'props';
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
