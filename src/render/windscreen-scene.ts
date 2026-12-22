import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, Vector3, type Camera, type Object3D,
} from 'three';
import type { GlassPane } from './cabin-glass';
import { clipBlade, MAX_DROPS, WIPER_BLADES, wiperAngleRad, type DropsState } from './windscreen';

/** Drops and wiper blades on the car's own windscreen, so everything inside the car hides them. */
export interface WindscreenScene {
  update(state: DropsState): void;
  /** Shown in the pass rendered from the driver's eye only. */
  beforeView(camera: Camera): void;
  dispose(): void;
}

/** Just behind the glass, clear of the window frame that shares its plane. */
const INSET_M = 0.004;
/** A drop radius in CSS pixels, as seen by the driver about 0.8 m from the glass. */
const M_PER_PX = 0.0013;
const BLADE_HALF_WIDTH_M = 0.006;
const DROP_SEGMENTS = 10;
const DROP_RIM = 0.75;

/** A unit disc in the xy plane: a faint body with a brighter rim, as vertex colour and alpha. */
function dropGeometry(): BufferGeometry {
  const body = new Color('rgb(200, 220, 235)');
  const positions = [0, 0, 0];
  const colors = [body.r, body.g, body.b, 0.28];
  const index: number[] = [];
  for (let i = 0; i < DROP_SEGMENTS; i++) {
    const angle = (i / DROP_SEGMENTS) * Math.PI * 2;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    positions.push(x * DROP_RIM, y * DROP_RIM, 0, x, y, 0);
    colors.push(body.r, body.g, body.b, 0.28, 1, 1, 1, 0.5);
    const inner = 1 + i * 2;
    const next = 1 + ((i + 1) % DROP_SEGMENTS) * 2;
    index.push(0, inner, next, inner, inner + 1, next + 1, inner, next + 1, next);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 4));
  geometry.setIndex(index);
  return geometry;
}

export function createWindscreenScene(vehicle: Object3D, pane: GlassPane | null): WindscreenScene {
  if (!pane) return { update() {}, beforeView() {}, dispose() {} };
  const [bottomLeft, bottomRight, topRight, topLeft] = pane;
  const across = bottomRight.clone().sub(bottomLeft).normalize();
  const inward = across.clone().cross(topLeft.clone().sub(bottomLeft)).normalize();
  const up = inward.clone().cross(across);

  const group = new Group();
  group.name = 'windscreen';
  group.visible = false;
  const dropMaterial = new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, fog: false,
  });
  const drops = new InstancedMesh(dropGeometry(), dropMaterial, MAX_DROPS);
  drops.name = 'windscreen-drops';
  drops.instanceMatrix.setUsage(DynamicDrawUsage);
  drops.count = 0;
  drops.frustumCulled = false;
  const bladePositions = new BufferAttribute(new Float32Array(WIPER_BLADES.length * 4 * 3), 3);
  bladePositions.setUsage(DynamicDrawUsage);
  const bladeGeometry = new BufferGeometry();
  bladeGeometry.setAttribute('position', bladePositions);
  bladeGeometry.setIndex(WIPER_BLADES.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner)));
  bladeGeometry.setDrawRange(0, 0);
  const bladeMaterial = new MeshBasicMaterial({
    color: 'rgb(20, 22, 26)', transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide, fog: false,
  });
  const blades = new Mesh(bladeGeometry, bladeMaterial);
  blades.name = 'windscreen-blades';
  blades.frustumCulled = false;
  blades.visible = false;
  // Over the rain outside; blades over drops.
  drops.renderOrder = 1;
  blades.renderOrder = 2;
  group.add(drops, blades);
  vehicle.add(group);

  const top = new Vector3();
  const matrix = new Matrix4();
  const size = new Vector3();
  const point = new Vector3();
  const from = new Vector3();
  const to = new Vector3();
  const side = new Vector3();
  /** Glass fractions (x from the left, y from the top) to a point just behind the glass. */
  function place(x: number, y: number, out: Vector3): Vector3 {
    top.lerpVectors(topLeft, topRight, x);
    return out.lerpVectors(bottomLeft, bottomRight, x).lerp(top, 1 - y).addScaledVector(inward, INSET_M);
  }

  return {
    update(state) {
      const count = Math.min(state.drops.length, MAX_DROPS);
      for (let i = 0; i < count; i++) {
        const drop = state.drops[i]!;
        const radius = drop.radiusPx * M_PER_PX;
        matrix.makeBasis(across, up, inward).scale(size.set(radius, radius, radius))
          .setPosition(place(drop.x, drop.y, point));
        drops.setMatrixAt(i, matrix);
      }
      drops.count = count;
      if (count > 0) drops.instanceMatrix.needsUpdate = true;

      let drawn = 0;
      if (state.wiper.phase > 0) {
        const angle = wiperAngleRad(state.wiper.phase);
        for (const blade of WIPER_BLADES) {
          const line = clipBlade(blade, angle);
          if (!line) continue;
          place(...line[0], from);
          place(...line[1], to);
          side.subVectors(to, from).cross(inward).normalize().multiplyScalar(BLADE_HALF_WIDTH_M);
          const first = drawn * 4;
          for (const [corner, end, sign] of [[0, from, 1], [1, from, -1], [2, to, -1], [3, to, 1]] as const) {
            point.copy(end).addScaledVector(side, sign);
            bladePositions.setXYZ(first + corner, point.x, point.y, point.z);
          }
          drawn += 1;
        }
        bladePositions.needsUpdate = true;
      }
      bladeGeometry.setDrawRange(0, drawn * 6);
      blades.visible = drawn > 0;
    },
    beforeView(camera) {
      group.visible = camera.name === 'driver-camera';
    },
    dispose() {
      vehicle.remove(group);
      drops.geometry.dispose();
      drops.dispose();
      dropMaterial.dispose();
      bladeGeometry.dispose();
      bladeMaterial.dispose();
    },
  };
}
