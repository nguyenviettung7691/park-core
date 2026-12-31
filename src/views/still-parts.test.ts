import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  PlaneGeometry, Vector3, type Object3D,
} from 'three';
import { describe, expect, it } from 'vitest';
import { createStillParts } from './still-parts';

const material = new MeshBasicMaterial();
/** The same numbers in [0, 1) on every run. */
function seededRandom(state: number): () => number {
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}
const space = (x: readonly [number, number], y: readonly [number, number], z: readonly [number, number]) =>
  new Box3(new Vector3(x[0], y[0], z[0]), new Vector3(x[1], y[1], z[1]));
/** What the front camera of a car at the origin can see: 5 cm to 70 cm high, up to 3.5 m away. */
const LOW = space([-3.5, 3.5], [0.05, 0.7], [-3.5, 3.5]);
/** The same ground from straight above, with 6 m of the slopes and steps below it. */
const GROUND = space([-3.5, 3.5], [-5.95, 0.05], [-3.5, 3.5]);

function box(name: string, size: readonly [number, number, number], at: readonly [number, number, number]): Mesh {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.name = name;
  mesh.position.set(...at);
  return mesh;
}
/** Faces given by their corners, three numbers each. */
function faces(name: string, corners: readonly number[]): Mesh {
  const mesh = new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(corners), 3)), material);
  mesh.name = name;
  return mesh;
}
const outside = (roots: readonly Object3D[], where: Box3, fromAbove = false) =>
  createStillParts(roots).outside(where, fromAbove).map(({ name }) => name);

describe('the still parts of a map (#217)', () => {
  it('leaves out what is beside, above or below, and keeps whatever reaches in', () => {
    const map = new Group();
    map.add(
      box('kerb', [0.2, 0.15, 8], [2, 0.075, 0]), box('wheel stop', [1.6, 0.1, 0.15], [0, 0.05, -3]),
      box('pole next to the car', [0.1, 3, 0.1], [-3.4, 1.5, 3.4]), box('pole down the street', [0.1, 3, 0.1], [0, 1.5, -20]),
      box('ceiling', [40, 0.2, 40], [0, 2.7, 0]), box('floor', [40, 0.2, 40], [0, -0.1, 0]),
      box('wall from the floor to the ceiling', [0.2, 2.6, 40], [3, 1.3, 0]),
    );
    expect(outside([map], LOW)).toEqual(['pole down the street', 'ceiling', 'floor']);
    expect(outside([map], GROUND)).toEqual(['pole down the street', 'ceiling']);
  });

  it('goes by the faces of a mesh and not by the box round it, as one mesh holds every kerb of a map', () => {
    const triangle = (x: number, z: number) => [x, 0.1, z, x + 0.5, 0.1, z, x, 0.1, z + 0.5];
    const around = faces('kerbs all round', [...triangle(-9, -9), ...triangle(9, 9)]);
    const here = faces('one kerb here', [...triangle(-9, -9), ...triangle(1, 1), ...triangle(9, 9)]);
    expect(outside([around, here], LOW)).toEqual(['kerbs all round']);
  });

  it('keeps a face that spans the place with all of its corners far away', () => {
    const road = faces('road', [-60, 0, -60, 0, 0, 90, 60, 0, -60]);
    expect(outside([road], GROUND, true)).toEqual([]);
    expect(outside([road], LOW)).toEqual(['road']);
  });

  it('keeps a ramp under the car, however far down it goes', () => {
    const ramp = (name: string, x: number) => {
      const mesh = new Mesh(new PlaneGeometry(6, 40), material);
      mesh.name = name;
      mesh.position.x = x;
      mesh.rotation.x = -Math.PI / 2 - 0.15;
      return mesh;
    };
    expect(outside([ramp('here', 0), ramp('in the next aisle', 8)], GROUND, true)).toEqual(['in the next aisle']);
  });

  it('leaves out from above what shows nothing but upright sides or its underside, unless both sides show', () => {
    const wall = new PlaneGeometry(4, 4), down = new PlaneGeometry(4, 4).rotateX(Math.PI / 2);
    const thin = new MeshBasicMaterial({ side: DoubleSide });
    const [side, underside, fence, awning] = [new Mesh(wall, material), new Mesh(down, material), new Mesh(wall, thin), new Mesh(down, thin)];
    side.name = 'side'; underside.name = 'underside'; fence.name = 'fence'; awning.name = 'awning';
    const map = [side, underside, fence, awning, box('kerb', [0.2, 0.05, 8], [2, 0.025, 0])];
    for (const mesh of [side, underside, fence, awning]) mesh.position.y = -0.1;
    expect(outside(map, GROUND, true)).toEqual(['side', 'underside']);
    expect(outside(map, GROUND)).toEqual([]);
  });

  it('knows the top of a mesh that is mirrored', () => {
    const mirrored = (name: string, turnRad: number) => {
      const mesh = new Mesh(new PlaneGeometry(4, 4).rotateX(turnRad), material);
      mesh.name = name;
      mesh.scale.x = -1;
      return mesh;
    };
    expect(outside([mirrored('top', -Math.PI / 2), mirrored('underside', Math.PI / 2)], GROUND, true)).toEqual(['underside']);
  });

  it('takes a mesh where it stands in the world, though its place was only just set', () => {
    const row = new Group(), bay = new Group();
    row.position.set(30, 0, 0);
    bay.position.set(-29, 0, 0);
    row.add(bay);
    bay.add(box('cone in the bay', [0.3, 0.7, 0.3], [0, 0.35, 0]));
    row.add(box('cone in the row', [0.3, 0.7, 0.3], [0, 0.35, 0]));
    expect(outside([row], LOW)).toEqual(['cone in the row']);
  });

  it('keeps all copies of a prop while one of them is here', () => {
    const cones = (name: string, ...places: readonly number[]) => {
      const mesh = new InstancedMesh(new BoxGeometry(0.3, 0.7, 0.3), material, places.length);
      mesh.name = name;
      places.forEach((x, i) => { mesh.setMatrixAt(i, new Matrix4().makeTranslation(x, 0.35, 0)); });
      return mesh;
    };
    expect(outside([cones('near', 40, 2, -40), cones('far', 40, -40)], LOW)).toEqual(['far']);
  });

  it('keeps one mesh of many materials when one of them shows both sides', () => {
    const fence = (name: string, other: MeshBasicMaterial) => {
      const mesh = new Mesh(new PlaneGeometry(4, 4), [material, other]);
      mesh.name = name;
      mesh.position.y = -0.1;
      return mesh;
    };
    const both = new MeshBasicMaterial({ side: DoubleSide });
    expect(outside([fence('with wire', both), fence('of boards', material)], GROUND, true)).toEqual(['of boards']);
  });

  it('never leaves out a mesh with a point of a face in the space, wherever both are', () => {
    const random = seededRandom(217);
    const between = (from: number, to: number) => from + (to - from) * random();
    const meshes = Array.from({ length: 60 }, (_, i) => {
      const size = [0.2, 3, 30][i % 3]!;
      return faces(`${i}`, Array.from({ length: 5 }, () => {
        const at = [between(-25, 25), between(-1, 3), between(-25, 25)];
        return Array.from({ length: 9 }, (_corner, n) => at[n % 3]! + between(-size, size) * (n % 3 === 1 ? 0.1 : 1));
      }).flat());
    });
    const still = createStillParts(meshes);
    const point = new Vector3();
    let left = 0;
    for (let i = 0; i < 40; i++) {
      const x = between(-25, 22), z = between(-25, 22), y = between(-1, 2);
      const where = space([x, x + between(1, 6)], [y, y + between(0.1, 1)], [z, z + between(1, 6)]);
      for (const mesh of still.outside(where, false)) {
        left += 1;
        const corners = (mesh.geometry as BufferGeometry).attributes.position!;
        for (let face = 0; face < corners.count; face += 3) {
          for (let n = 0; n < 200; n++) {
            const u = random(), v = random() * (1 - u), w = 1 - u - v;
            point.set(0, 0, 0);
            [u, v, w].forEach((share, k) => { point.addScaledVector(new Vector3().fromBufferAttribute(corners, face + k), share); });
            if (where.containsPoint(point)) throw new Error(`mesh ${mesh.name} shows in space ${i}`);
          }
        }
      }
    }
    // Most of them are somewhere else, so the search found something to check.
    expect(left).toBeGreaterThan(40 * 30);
  });
});
