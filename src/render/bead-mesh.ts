import {
  BufferGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3,
} from 'three';
import { OVERHEAD_EXCLUDED_LAYER } from '../runtime-types';
import type { Bead } from './bead-layout';

export interface BeadMesh {
  readonly mesh: InstancedMesh;
  /** Places these beads (up to the capacity) and shows them all. */
  set(beads: readonly Bead[]): void;
  /** Replaces the beads in the first `slots` places, uploading only those; places left over show nothing. */
  setFirst(beads: readonly Bead[], slots: number): void;
  /** Shows only the first `count` of the placed beads. */
  setCount(count: number): void;
  dispose(): void;
}

const FLATTEN = 0.4;
/** Keeps a bead's rim from fighting the surface for depth. */
const LIFT_M = 0.0005;
const UP = new Vector3(0, 1, 0);
const TAIL = new Vector3(0, 0, 1);
/** Flatter than this (sine of the slope) a surface is roof, hood or boot lid: its drops point to the tail. */
const NEAR_LEVEL = 0.35;
const EMPTY = new Matrix4().makeScale(0, 0, 0);

/** A drop shows the scene upside down: dark where the ground would be at its top, sky at its bottom. */
const SHADE_TOP = 0.25;
const SHADE_BOTTOM = 2;
const SIDES = 6;

/**
 * A unit dome on y = 0 with an underside for looking through the glass. Every normal points out of
 * the car, so both sides take the light outside. Local +Z is the dark edge: `place` points it up the glass.
 */
function dropGeometry(): BufferGeometry {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], index: number[] = [];
  const vertex = (x: number, y: number, z: number, normal: Vector3) => {
    positions.push(x, y, z);
    normals.push(...normal.normalize().toArray());
    const shade = z > 0.2 ? SHADE_TOP : z < -0.2 ? SHADE_BOTTOM : (SHADE_TOP + SHADE_BOTTOM) / 2;
    colors.push(shade, shade, shade);
    return positions.length / 3 - 1;
  };
  const ring = (radius: number, y: number, up: number) => Array.from({ length: SIDES }, (_, i) => {
    const angle = (i / SIDES) * Math.PI * 2 + Math.PI / SIDES;
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
    return vertex(x, y, z, new Vector3(x, up, z));
  });
  const rim = ring(1, 0, 0.5), shoulder = ring(Math.SQRT1_2, FLATTEN * Math.SQRT1_2, 1.5);
  const top = vertex(0, FLATTEN, 0, UP.clone());
  const under = Array.from({ length: SIDES }, (_, i) =>
    vertex(positions[rim[i]! * 3]!, 0, positions[rim[i]! * 3 + 2]!, UP.clone()));
  const centre = vertex(0, 0, 0, UP.clone());
  for (let i = 0; i < SIDES; i++) {
    const j = (i + 1) % SIDES;
    index.push(rim[i]!, shoulder[i]!, rim[j]!, rim[j]!, shoulder[i]!, shoulder[j]!, shoulder[i]!, top, shoulder[j]!);
    index.push(centre, under[i]!, under[j]!);
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('normal', new Float32BufferAttribute(normals, 3))
    .setAttribute('color', new Float32BufferAttribute(colors, 3))
    .setIndex(index);
}

/** Raindrops as one draw call: flattened domes, lit like the car, left out of the overhead view. */
export function createBeadMesh(name: string, capacity: number): BeadMesh {
  const geometry = dropGeometry();
  const material = new MeshLambertMaterial({ color: '#dbe7ef', vertexColors: true, transparent: true, opacity: 0.6,
    depthWrite: false });
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.layers.set(OVERHEAD_EXCLUDED_LAYER);
  mesh.raycast = () => {};
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const basis = new Matrix4();
  const position = new Vector3();
  const normal = new Vector3();
  const up = new Vector3();
  const across = new Vector3();
  const scale = new Vector3();
  let placed = 0;
  function place(i: number, bead: Bead) {
    normal.set(...bead.normal);
    position.set(...bead.position).addScaledVector(normal, LIFT_M);
    // The dome's axes: out of the surface, up it, and across. So every window is lit from the same side.
    up.copy(UP).addScaledVector(normal, -normal.y);
    if (up.length() < NEAR_LEVEL) up.copy(TAIL).addScaledVector(normal, -normal.z);
    across.crossVectors(normal, up.normalize());
    rotation.setFromRotationMatrix(basis.makeBasis(across, normal, up));
    mesh.setMatrixAt(i, matrix.compose(position, rotation, scale.setScalar(bead.radiusM)));
  }
  return {
    mesh,
    set(beads) {
      placed = Math.min(beads.length, capacity);
      for (let i = 0; i < placed; i++) place(i, beads[i]!);
      mesh.count = placed;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
    setFirst(beads, slots) {
      for (let i = 0; i < slots; i++) {
        const bead = beads[i];
        if (bead) place(i, bead);
        else mesh.setMatrixAt(i, EMPTY);
      }
      // Ranges pile up on a mesh that is not drawn. The first upload is always the whole buffer.
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, slots * 16);
      mesh.instanceMatrix.needsUpdate = true;
    },
    setCount(count) { mesh.count = Math.max(0, Math.min(placed, Math.floor(count))); },
    dispose() {
      geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
  };
}
