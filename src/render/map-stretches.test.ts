import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, Mesh, MeshBasicMaterial, OrthographicCamera,
  PerspectiveCamera, Vector3, type Camera, type Object3D,
} from 'three';
import { describe, expect, it } from 'vitest';
import { parseGlb } from '../test/parse-glb';
import { createMapStretches } from './map-stretches';
import { pictureOf } from './picture-fit';

/** Small triangles all over a place, always the same. */
function scattered(count: number, [x, y, z]: readonly [number, number, number]): Mesh<BufferGeometry, MeshBasicMaterial> {
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  const positions = Array.from({ length: count }, () => {
    const at = [random() * x, random() * y, random() * z];
    return [0, 1, 2].flatMap(() => at.map((middle) => middle + random()));
  }).flat();
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(Array.from({ length: count * 3 }, (_, i) => i));
  return new Mesh(geometry, new MeshBasicMaterial());
}

function camera(at: readonly [number, number, number], yawRad: number, fov = 60): PerspectiveCamera {
  const made = new PerspectiveCamera(fov, 16 / 9, 0.1, 100);
  made.position.set(...at);
  made.rotation.y = yawRad;
  made.updateMatrixWorld();
  return made;
}
/** All round, from several places, as wide as the widest view and as narrow as a mirror. */
const cameras: readonly Camera[] = [[0, 0], [14, -20], [-16, 22]].flatMap(([x, z]) =>
  [0, 0.8, 1.6, 2.4, 3.2, 4, 4.8, 5.6].map((yaw, i) => camera([x!, 1.2, z!], yaw, [50, 80, 20][i % 3])));

/** The triangles that a mesh now draws, each by its three corners in the order in which the model has them. */
function drawn({ geometry: { index, drawRange: { start, count } }, visible }: Mesh<BufferGeometry>): readonly string[] {
  if (!visible) return [];
  return Array.from({ length: count / 3 }, (_, t) => [0, 1, 2].map((k) => index!.getX(start + t * 3 + k)).join());
}
/** Those with a corner in the picture. */
function inPicture({ geometry, matrixWorld }: Mesh<BufferGeometry>, triangles: readonly string[], from: Camera) {
  const at = new Vector3(), { position } = geometry.attributes;
  const shows = Array.from({ length: position!.count }, (_, i) => {
    at.fromBufferAttribute(position!, i).applyMatrix4(matrixWorld).project(from);
    return Math.max(Math.abs(at.x), Math.abs(at.y), Math.abs(at.z)) < 1;
  });
  return triangles.filter((triangle) => triangle.split(',').some((corner) => shows[Number(corner)]));
}
function rooted(...meshes: readonly Object3D[]): Group {
  const root = new Group().add(...meshes);
  root.updateMatrixWorld(true);
  return root;
}

describe('the stretch of a map that a picture draws (#229)', () => {
  it('has every triangle in it that can show, and far fewer than all', () => {
    const mesh = scattered(4000, [40, 6, 80]);
    mesh.position.set(3, 0, -2);
    mesh.rotation.y = 0.3;
    const all = Array.from({ length: 4000 }, (_, t) => [t * 3, t * 3 + 1, t * 3 + 2].join());
    const fit = createMapStretches(rooted(mesh));
    expect(mesh.geometry.index!.count).toBe(2 * 4000 * 3);
    expect(drawn(mesh)).toHaveLength(4000);
    expect([...drawn(mesh)].sort()).toEqual([...all].sort());
    let sum = 0;
    for (const from of cameras) {
      fit(pictureOf(from, 1080));
      const now = new Set(drawn(mesh));
      expect(now.size).toBe(drawn(mesh).length);
      expect(inPicture(mesh, all, from).filter((triangle) => !now.has(triangle))).toEqual([]);
      sum += now.size;
    }
    expect(sum / cameras.length).toBeLessThan(4000 * 0.7);
  });

  it('holds on a real map, looked at from the car and from straight above', async () => {
    const map = await parseGlb(readFileSync(resolve('public/assets/environments/roadside.glb')));
    map.updateMatrixWorld(true);
    const meshes: { readonly mesh: Mesh<BufferGeometry>; readonly all: readonly string[] }[] = [];
    map.traverse((node) => {
      if (!(node instanceof Mesh) || node.geometry.index.count < 12_000) return;
      node.geometry.setDrawRange(0, node.geometry.index.count);
      meshes.push({ mesh: node, all: drawn(node) });
    });
    expect(meshes.length).toBe(3);
    const above = new OrthographicCamera(-4, 4, 4, -4, 0, 30);
    above.position.set(9, 12, 3);
    above.rotation.x = -Math.PI / 2;
    above.updateMatrixWorld();
    const fit = createMapStretches(map);
    for (const from of [above, ...cameras.filter((_, i) => i % 5 === 0)]) {
      fit(pictureOf(from, 1080));
      for (const { mesh, all } of meshes) {
        const now = new Set(drawn(mesh));
        expect(inPicture(mesh, all, from).filter((triangle) => !now.has(triangle))).toEqual([]);
      }
    }
    // From above, 8 m across, most of a street that is 119 m long is left out.
    fit(pictureOf(above, 1080));
    const sum = (of: (entry: typeof meshes[number]) => number) => meshes.reduce((total, entry) => total + of(entry), 0);
    expect(sum(({ mesh }) => drawn(mesh).length)).toBeLessThan(sum(({ all }) => all.length) * 0.4);
  });

  it('takes no draw call for a mesh that is out of the picture, and brings it back', () => {
    const mesh = scattered(4000, [20, 3, 40]);
    const fit = createMapStretches(rooted(mesh));
    fit(pictureOf(camera([0, 1, 40], Math.PI), 1080));
    expect(mesh.visible).toBe(false);
    fit(pictureOf(camera([0, 1, 40], 0), 1080));
    expect(mesh.visible).toBe(true);
    expect(drawn(mesh).length).toBeGreaterThan(2000);
  });

  // Far to near, the walls of the alley took a weak graphics card twice as long as the whole map did before.
  it.each([0, 1, 2, 3])('begins at the near end for a camera turned by %s quarters', (quarters) => {
    const mesh = scattered(4000, quarters % 2 ? [80, 6, 40] : [40, 6, 80]), { position } = mesh.geometry.attributes, at = new Vector3();
    const from = camera([0, 1, 0], quarters * Math.PI / 2, 80), ahead = from.getWorldDirection(new Vector3());
    createMapStretches(rooted(mesh))(pictureOf(from, 1080));
    const distances = drawn(mesh).map((triangle) =>
      at.fromBufferAttribute(position!, Number(triangle.split(',')[0])).dot(ahead));
    const mean = (part: readonly number[]) => part.reduce((sum, distance) => sum + distance, 0) / part.length;
    const quarter = Math.floor(distances.length / 4);
    expect(mean(distances.slice(0, quarter))).toBeLessThan(mean(distances.slice(-quarter)) - 10);
  });

  it('leaves alone what is small, wide, see-through, hidden, in copies or holds other things', () => {
    const few = scattered(3000, [40, 3, 80]), short = scattered(5000, [2, 3, 8]), glass = scattered(5000, [40, 3, 80]);
    const wide = scattered(5000, [60, 3, 80]);
    glass.material.transparent = true;
    const hidden = scattered(5000, [40, 3, 80]);
    hidden.visible = false;
    const copies = new InstancedMesh(scattered(5000, [40, 3, 80]).geometry, new MeshBasicMaterial(), 2);
    const parent = scattered(5000, [40, 3, 80]);
    parent.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()));
    const meshes = [few, short, wide, glass, hidden, copies, parent];
    const before = meshes.map(({ geometry }) => geometry.index);
    createMapStretches(rooted(...meshes))(pictureOf(camera([0, 1, 200], Math.PI), 1080));
    meshes.forEach((mesh, i) => {
      expect(mesh.geometry.index).toBe(before[i]);
      expect(mesh.geometry.drawRange.count).toBe(Infinity);
      expect(mesh.visible).toBe(mesh !== hidden);
    });
  });
});
