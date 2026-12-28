import {
  BufferAttribute, BufferGeometry, LOD, Mesh, MeshBasicMaterial, Plane, Sphere, Triangle, Vector3, type Camera,
  type Object3D,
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
  /** The planes of its panels, which show only from in front. */
  readonly fronts: readonly Plane[];
}

/** The planes that triangles lie in, each once. */
function planesOf(points: readonly Vector3[], indices: readonly number[]): Plane[] {
  const planes = new Map<string, Plane>();
  const triangle = new Triangle();
  for (let i = 0; i < indices.length; i += 3) {
    triangle.setFromPointsAndIndices(points as Vector3[], indices[i]!, indices[i + 1]!, indices[i + 2]!);
    if (triangle.getArea() < 1e-9) continue;
    const plane = triangle.getPlane(new Plane());
    planes.set([...plane.normal.toArray(), plane.constant].map((value) => value.toFixed(3)).join(), plane);
  }
  return [...planes.values()];
}

/**
 * Every lamp of a car as one mesh that holds the triangles of the lit ones only. Its one level of detail is
 * there because the renderer asks for it per camera: a view that sees no lit lamp from in front, such as the
 * driver's look back over the rear lights, then costs no draw call.
 */
class CarLamps extends LOD {
  readonly #mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  readonly #lamps: readonly Lamp[];
  readonly #eye = new Vector3();
  #lit: readonly Lamp[] = [];
  #drawn = '';

  constructor(geometry: BufferGeometry, lamps: readonly Lamp[]) {
    super();
    this.name = 'CarLamps';
    this.#lamps = lamps;
    this.#mesh = new Mesh(geometry, lampMaterial());
    this.#mesh.name = 'CarLampsLit';
    this.add(this.#mesh);
    this.#follow();
  }

  /** Runs before every render, whoever switched the lamps since the last one. */
  override updateMatrixWorld(force?: boolean) {
    this.#follow();
    super.updateMatrixWorld(force);
  }

  #follow() {
    const { geometry } = this.#mesh;
    this.#lit = this.#lamps.filter(({ node }) => node.visible);
    this.#mesh.visible = this.#lit.length > 0;
    this.#fit(this.#lit);
    const names = this.#lit.map(({ node }) => node.name).join();
    if (!this.#mesh.visible || names === this.#drawn) return;
    this.#drawn = names;
    const index = geometry.getIndex()!;
    let count = 0;
    for (const { indices } of this.#lit) {
      (index.array as Uint16Array).set(indices, count);
      count += indices.length;
    }
    index.needsUpdate = true;
    geometry.setDrawRange(0, count);
  }

  /** Bounds round these lamps only: a view ahead then leaves out the rear lights. */
  #fit(lamps: readonly Lamp[]) {
    const sphere = (this.#mesh.geometry.boundingSphere ??= new Sphere());
    lamps.forEach(({ bounds }, i) => { if (i === 0) sphere.copy(bounds); else sphere.union(bounds); });
  }

  override update(camera: Camera) {
    // The step that draws everything once wants the lamps wherever its camera is.
    if (!this.#mesh.frustumCulled) return;
    this.worldToLocal(this.#eye.setFromMatrixPosition(camera.matrixWorld));
    const facing = this.#lit.filter(({ fronts }) => fronts.some((plane) => plane.distanceToPoint(this.#eye) > 0));
    this.#mesh.visible = facing.length > 0;
    this.#fit(facing);
  }
}

/**
 * Draws all the lamps of the car under `root` in one call, as a mesh `CarLampsLit`. Each lamp's own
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
    lamps.push({ node, indices: own.map((i) => first + i), bounds: new Sphere().setFromPoints(points),
      fronts: planesOf(points, own) });
    node.layers.disableAll();
  }
  if (lamps.length === 0) return;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 4));
  geometry.setIndex(new BufferAttribute(new Uint16Array(lamps.reduce((sum, { indices }) => sum + indices.length, 0)), 1));
  root.add(new CarLamps(geometry, lamps));
}
