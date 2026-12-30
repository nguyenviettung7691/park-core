import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Color } from 'three';
import type { OrientedRegion } from '../contracts';
import { PURPLE, REGION_LIFT_M } from './lesson-scene';

/** As strong as a lesson's bay while its last step is shown: its 20% patch under the 30% of the step. */
const FILL_ALPHA = 0.44;
const LINE_ALPHA = 0.95;
const LINE_M = 0.1;

/** Corners of the outer and the inner edge, each from the front left clockwise. */
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

export interface PracticeTarget {
  /** One draw call when a bay is marked, none otherwise. */
  readonly mesh: Mesh;
  /** Outlines this bay, or none. */
  show(region: OrientedRegion | null): void;
  dispose(): void;
}

/**
 * The violet bay of a free drive (#204): a patch with a line round it, in one mesh. It is made with the drive and
 * hidden, so that marking a bay prepares nothing new.
 */
export function createPracticeTarget(): PracticeTarget {
  const geometry = new BufferGeometry();
  // The line is the ring between corners 0-3 and 4-7, the patch lies between corners 8-11.
  const positions = new BufferAttribute(new Float32Array(12 * 3), 3);
  const purple = new Color(PURPLE);
  const colors = new Float32Array(12 * 4);
  for (let i = 0; i < 12; i += 1) {
    colors.set([purple.r, purple.g, purple.b, i < 8 ? LINE_ALPHA : FILL_ALPHA], i * 4);
  }
  geometry.setAttribute('position', positions);
  geometry.setAttribute('color', new BufferAttribute(colors, 4));
  geometry.setIndex([
    ...[0, 1, 2, 3].flatMap((i) => [i, i + 4, (i + 1) % 4, (i + 1) % 4, i + 4, (i + 1) % 4 + 4]),
    8, 10, 9, 8, 11, 10,
  ]);
  const mesh = new Mesh(geometry,
    new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  mesh.name = 'practice-target';
  mesh.renderOrder = 1;
  mesh.visible = false;

  function lay(halfWidthM: number, halfLengthM: number) {
    CORNERS.forEach(([x, z], i) => {
      positions.setXYZ(i, x * halfWidthM, 0, z * halfLengthM);
      positions.setXYZ(i + 4, x * (halfWidthM - LINE_M), 0, z * (halfLengthM - LINE_M));
      positions.setXYZ(i + 8, x * (halfWidthM - LINE_M), 0, z * (halfLengthM - LINE_M));
    });
    positions.needsUpdate = true;
    geometry.computeBoundingSphere();
  }
  lay(1.3, 2.6);

  return {
    mesh,
    show(region) {
      mesh.visible = region !== null;
      if (!region) return;
      lay(region.halfWidthM, region.halfLengthM);
      mesh.position.set(region.centerM[0], region.centerM[1] + REGION_LIFT_M, region.centerM[2]);
      mesh.rotation.set(0, region.headingRad, 0);
    },
    dispose() {
      geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
    },
  };
}
