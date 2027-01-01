import { Box3, FrontSide, InstancedMesh, Matrix4, Mesh, Vector3, type Object3D } from 'three';

/*
 * Tells which meshes of a map have nothing in a small space, such as the ground round the car (#217).
 *
 * three.js leaves out a mesh whose box round everything is out of the picture. A map has one mesh for all of its
 * kerbs, one for all of its walls and so on, and those are never out of it. So here every mesh is cut into the squares
 * of ground that its faces lie on. A camera that sees a few metres then draws a third of the meshes.
 */
export interface StillParts {
  /**
   * The meshes without a face in this space of the world. `fromAbove` is for a camera that looks straight down: it
   * also leaves out those with nothing but upright faces and undersides there.
   */
  outside(space: Box3, fromAbove: boolean): readonly Mesh[];
}

/** Side of the squares of ground, and height of the layers they are cut into. */
const CELL_M = 4, LAYER_M = 2;
/** Of a map, in squares; and of its height, in layers. */
const ACROSS = 1 << 12, HIGH = 1 << 8;
/** Against rounding, here and on the graphics card. */
const SLACK_M = 0.002;
/** Up part of the direction of a face that counts as upright: 6 m of it are 6 mm wide from above. */
const UPRIGHT = 0.001;
/** Numbers for each box in a square: its mesh, its lowest corner and its highest. */
const STRIDE = 7;

const cellAt = (metres: number): number => Math.floor(metres / CELL_M) + ACROSS / 2;
const cellFrom = (cell: number): number => (cell - ACROSS / 2) * CELL_M;

interface Boxes {
  readonly all: Box3;
  /** Round the faces that show from above. */
  readonly tops: Box3;
}

const showsBothSides = ({ material }: Mesh): boolean =>
  (Array.isArray(material) ? material : [material]).some(({ side }) => side !== FrontSide);

/** Of everything in `roots`, which must never move, turn or change its shape, nor gain a copy. */
export function createStillParts(roots: readonly Object3D[]): StillParts {
  const meshes: Mesh[] = [];
  const cells = new Map<number, Map<number, Boxes>>();
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  const [a, b, c] = corners;
  const direction = new Vector3(), edge = new Vector3();
  const face = new Box3(), onSquare = new Box3(), copy = new Matrix4();

  function addFace(id: number, onTop: boolean) {
    face.min.copy(a).min(b).min(c).subScalar(SLACK_M);
    face.max.copy(a).max(b).max(c).addScalar(SLACK_M);
    const layer = Math.floor((face.min.y + face.max.y) / 2 / LAYER_M) + HIGH / 2;
    const lastX = cellAt(face.max.x), firstZ = cellAt(face.min.z), lastZ = cellAt(face.max.z);
    for (let x = cellAt(face.min.x); x <= lastX; x++) {
      for (let z = firstZ; z <= lastZ; z++) {
        let cell = cells.get(x * ACROSS + z);
        if (!cell) cells.set(x * ACROSS + z, cell = new Map());
        let boxes = cell.get(id * HIGH + layer);
        if (!boxes) cell.set(id * HIGH + layer, boxes = { all: new Box3(), tops: new Box3() });
        // Only as much of a large face as lies on this square.
        onSquare.min.set(Math.max(face.min.x, cellFrom(x) - SLACK_M), face.min.y, Math.max(face.min.z, cellFrom(z) - SLACK_M));
        onSquare.max.set(Math.min(face.max.x, cellFrom(x + 1) + SLACK_M), face.max.y, Math.min(face.max.z, cellFrom(z + 1) + SLACK_M));
        boxes.all.union(onSquare);
        if (onTop) boxes.tops.union(onSquare);
      }
    }
  }

  function add(mesh: Mesh) {
    const id = meshes.push(mesh) - 1;
    const { attributes: { position }, index } = mesh.geometry;
    if (!position) return;
    const bothSides = showsBothSides(mesh);
    const count = index ? index.count : position.count;
    for (let k = 0; k < (mesh instanceof InstancedMesh ? mesh.count : 1); k++) {
      if (mesh instanceof InstancedMesh) mesh.getMatrixAt(k, copy);
      else copy.identity();
      copy.premultiply(mesh.matrixWorld);
      const mirrored = copy.determinant() < 0 ? -1 : 1;
      for (let i = 0; i + 2 < count; i += 3) {
        for (let n = 0; n < 3; n++) {
          corners[n]!.fromBufferAttribute(position, index ? index.getX(i + n) : i + n).applyMatrix4(copy);
        }
        direction.subVectors(c, b).cross(edge.subVectors(a, b));
        addFace(id, bothSides || direction.y * mirrored > UPRIGHT * direction.length());
      }
    }
  }

  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverse((node) => { if (node instanceof Mesh) add(node); });
  }
  const lay = (kind: keyof Boxes) => new Map([...cells].map(([cell, parts]) => [cell, Float64Array.from(
    [...parts].flatMap(([part, { [kind]: box }]) =>
      (box.isEmpty() ? [] : [Math.floor(part / HIGH), ...box.min.toArray(), ...box.max.toArray()])),
  )]));
  const laid = { all: lay('all'), tops: lay('tops') };
  const inside = new Uint8Array(meshes.length);

  return {
    outside({ min, max }, fromAbove) {
      inside.fill(0);
      const from = fromAbove ? laid.tops : laid.all;
      for (let x = cellAt(min.x); x <= cellAt(max.x); x++) {
        for (let z = cellAt(min.z); z <= cellAt(max.z); z++) {
          const boxes = from.get(x * ACROSS + z);
          if (!boxes) continue;
          for (let i = 0; i < boxes.length; i += STRIDE) {
            if (boxes[i + 1]! <= max.x && boxes[i + 4]! >= min.x && boxes[i + 2]! <= max.y && boxes[i + 5]! >= min.y &&
              boxes[i + 3]! <= max.z && boxes[i + 6]! >= min.z) inside[boxes[i]!] = 1;
          }
        }
      }
      return meshes.filter((_, id) => inside[id] === 0);
    },
  };
}
