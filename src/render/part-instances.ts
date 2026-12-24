import {
  InstancedMesh, Matrix4, Object3D, Sphere, Vector3, type BufferGeometry, type Material, type Mesh,
} from 'three';
import { looksAlike } from './merge-shell';

type Part = Mesh<BufferGeometry, Material>;

function sameShape(a: BufferGeometry, b: BufferGeometry): boolean {
  if (a === b) return true;
  const names = Object.keys(a.attributes);
  const same = (x: ArrayLike<number> | undefined, y: ArrayLike<number> | undefined) =>
    x === y || (!!x && !!y && x.length === y.length && Array.prototype.every.call(x, (value, i) => value === y[i]));
  return names.length === Object.keys(b.attributes).length && same(a.getIndex()?.array, b.getIndex()?.array) &&
    names.every((name) => same(a.getAttribute(name).array, b.attributes[name]?.array));
}

/** Copies of one shape in one draw call, each following its own node below this mesh's parent. */
class PartInstances extends InstancedMesh<BufferGeometry, Material> {
  readonly #nodes: readonly Object3D[];
  readonly #matrix = new Matrix4();
  readonly #before = new Matrix4();

  constructor(part: Part, nodes: readonly Object3D[]) {
    super(part.geometry, part.material, nodes.length);
    this.#nodes = nodes;
  }

  /** Runs before every render, whoever turned or hid the nodes since the last one. */
  override updateMatrixWorld(force?: boolean) {
    this.follow();
    super.updateMatrixWorld(force);
  }

  follow() {
    let shown = 0;
    let changed = false;
    for (const node of this.#nodes) {
      if (!node.visible) continue;
      this.#matrix.identity();
      for (let n: Object3D | null = node; n && n !== this.parent; n = n.parent) {
        n.updateMatrix();
        this.#matrix.premultiply(n.matrix);
      }
      this.getMatrixAt(shown, this.#before);
      this.setMatrixAt(shown, this.#matrix);
      this.getMatrixAt(shown, this.#matrix);
      changed ||= !this.#matrix.equals(this.#before);
      shown++;
    }
    this.count = shown;
    if (changed) this.instanceMatrix.needsUpdate = true;
  }

  /** Bounds that hold however the nodes turn about their own origins. */
  fitTurning() {
    const { position } = this.geometry.attributes;
    const at = new Vector3();
    let reach = 0;
    for (let i = 0; i < position!.count; i++) reach = Math.max(reach, at.fromBufferAttribute(position!, i).length());
    const sphere = new Sphere();
    this.#nodes.forEach((_, i) => {
      this.getMatrixAt(i, this.#matrix);
      const turning = new Sphere(new Vector3().setFromMatrixPosition(this.#matrix),
        reach * this.#matrix.getMaxScaleOnAxis());
      if (i === 0) sphere.copy(turning); else sphere.union(turning);
    });
    this.boundingSphere = sphere;
  }
}

/**
 * Draws moving parts under `root` that share a shape as one instanced mesh, added to `root` and
 * called `name`. Each part leaves a bare node with its name in its place: turn or hide that, and
 * its copy follows. Parts of another shape or material get an instanced mesh of their own.
 */
export function instanceParts(root: Object3D, parts: readonly Part[], name: string) {
  const groups: Part[][] = [];
  for (const part of parts) {
    const group = groups.find(([first]) => first!.layers.mask === part.layers.mask &&
      looksAlike(first!.material, part.material) && sameShape(first!.geometry, part.geometry));
    if (group) group.push(part); else groups.push([part]);
  }
  for (const group of groups) {
    const nodes = group.map((part) => {
      const node = new Object3D().copy(part, false);
      const { parent } = part;
      parent?.add(node);
      part.removeFromParent();
      return node;
    });
    const mesh = new PartInstances(group[0]!, nodes);
    mesh.name = name;
    mesh.layers.mask = group[0]!.layers.mask;
    root.add(mesh);
    mesh.follow();
    mesh.fitTurning();
  }
}
