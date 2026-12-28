import {
  BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Sphere, Vector3, type Object3D,
} from 'three';

/** The lit lamps of a car model, in the order they are drawn: dim rear lights under the brake lights. */
export const CAR_LAMPS = [
  'RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit',
] as const;
/** The headlamp panels, which an NPC car adds to its model. */
export const HEADLAMPS = 'HeadlampsLit';

/** A lamp shines through fog better than the car round it, or braking would not show in thick fog. */
const LAMP_FOG_SHARE = 0.5;

function lampMaterial(): MeshBasicMaterial {
  // No depth: later lamps go over earlier ones, and a glow must not hide what is behind it.
  const material = new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>',
      `#include <fog_vertex>\n#ifdef USE_FOG\n  vFogDepth *= ${LAMP_FOG_SHARE.toFixed(1)};\n#endif`);
  };
  material.customProgramCacheKey = () => 'car-lamps';
  return material;
}

interface Lamp {
  /** Its `visible` switches the lamp. */
  readonly node: Object3D;
  readonly indices: readonly number[];
  readonly bounds: Sphere;
}

/** Every lamp of a car as one mesh that holds the triangles of the lit ones only. */
class CarLamps extends Mesh<BufferGeometry, MeshBasicMaterial> {
  readonly #lamps: readonly Lamp[];
  #lit = '';

  constructor(geometry: BufferGeometry, lamps: readonly Lamp[]) {
    super(geometry, lampMaterial());
    this.#lamps = lamps;
    this.follow();
  }

  /** Runs before every render, whoever switched the lamps since the last one. */
  override updateMatrixWorld(force?: boolean) {
    this.follow();
    super.updateMatrixWorld(force);
  }

  follow() {
    const lit = this.#lamps.filter(({ node }) => node.visible);
    this.visible = lit.length > 0;
    const names = lit.map(({ node }) => node.name).join();
    if (!this.visible || names === this.#lit) return;
    this.#lit = names;
    const index = this.geometry.getIndex()!;
    let count = 0;
    for (const { indices } of lit) {
      (index.array as Uint16Array).set(indices, count);
      count += indices.length;
    }
    index.needsUpdate = true;
    this.geometry.setDrawRange(0, count);
    // Of the lit lamps only: a view ahead then leaves out the rear lights.
    const sphere = lit[0]!.bounds.clone();
    for (const { bounds } of lit.slice(1)) sphere.union(bounds);
    this.geometry.boundingSphere = sphere;
  }
}

/**
 * Draws all the lamps of the car under `root` in one call, as a mesh `CarLampsLit` in `root`. Each lamp's own
 * mesh stays in its place as the switch: set its `visible`. It draws nothing itself, but a copy of the car
 * has the lamps to join again. The lamps must not move under `root`.
 */
export function joinLamps(root: Object3D): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const positions: number[] = [];
  const colors: number[] = [];
  const lamps: Lamp[] = [];
  const at = new Vector3();
  for (const name of [...CAR_LAMPS, HEADLAMPS]) {
    const node = root.getObjectByName(name);
    if (!(node instanceof Mesh)) continue;
    const { attributes, index } = node.geometry as BufferGeometry;
    const { position, color } = attributes;
    const { color: tint } = node.material as MeshBasicMaterial;
    const matrix = toRoot.clone().multiply(node.matrixWorld);
    const first = positions.length / 3;
    const points: Vector3[] = [];
    for (let i = 0; i < position!.count; i++) {
      points.push(at.fromBufferAttribute(position!, i).applyMatrix4(matrix).clone());
      positions.push(...at.toArray());
      colors.push(...(color ? [color.getX(i) * tint.r, color.getY(i) * tint.g, color.getZ(i) * tint.b] : tint.toArray()),
        color?.itemSize === 4 ? color.getW(i) : 1);
    }
    const own = index ? Array.from(index.array) : points.map((_, i) => i);
    lamps.push({ node, indices: own.map((i) => first + i), bounds: new Sphere().setFromPoints(points) });
    node.layers.disableAll();
  }
  if (lamps.length === 0) return;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 4));
  geometry.setIndex(new BufferAttribute(new Uint16Array(lamps.reduce((sum, { indices }) => sum + indices.length, 0)), 1));
  const joined = new CarLamps(geometry, lamps);
  joined.name = 'CarLampsLit';
  root.add(joined);
}
