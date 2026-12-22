import { InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { OVERHEAD_EXCLUDED_LAYER } from '../runtime-types';
import type { Bead } from './bead-layout';

export interface BeadMesh {
  readonly mesh: InstancedMesh;
  /** Places these beads (up to the capacity) and shows them all. */
  set(beads: readonly Bead[]): void;
  /** Shows only the first `count` of the placed beads. */
  setCount(count: number): void;
  dispose(): void;
}

const FLATTEN = 0.4;
/** Keeps a bead's rim from fighting the surface for depth. */
const LIFT_M = 0.0005;
const UP = new Vector3(0, 1, 0);

/** Raindrops as one draw call: flattened domes, lit like the car, left out of the overhead view. */
export function createBeadMesh(name: string, capacity: number): BeadMesh {
  const geometry = new SphereGeometry(1, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, FLATTEN, 1);
  const material = new MeshLambertMaterial({ color: '#dbe7ef', transparent: true, opacity: 0.5, depthWrite: false });
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.layers.set(OVERHEAD_EXCLUDED_LAYER);
  mesh.raycast = () => {};
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const position = new Vector3();
  const normal = new Vector3();
  const scale = new Vector3();
  let placed = 0;
  return {
    mesh,
    set(beads) {
      placed = Math.min(beads.length, capacity);
      for (let i = 0; i < placed; i++) {
        const bead = beads[i]!;
        normal.set(...bead.normal);
        position.set(...bead.position).addScaledVector(normal, LIFT_M);
        rotation.setFromUnitVectors(UP, normal);
        mesh.setMatrixAt(i, matrix.compose(position, rotation, scale.setScalar(bead.radiusM)));
      }
      mesh.count = placed;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
    setCount(count) { mesh.count = Math.max(0, Math.min(placed, Math.floor(count))); },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
