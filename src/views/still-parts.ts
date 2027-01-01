import { FrontSide, InstancedMesh, Matrix4, Mesh, type Box3, type Object3D } from 'three';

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
/** Numbers of a box while it grows: its lowest corner and its highest. */
const BOX = 6;

const cellAt = (metres: number): number => Math.floor(metres / CELL_M) + ACROSS / 2;
const cellFrom = (cell: number): number => (cell - ACROSS / 2) * CELL_M;

const showsBothSides = ({ material }: Mesh): boolean =>
  (Array.isArray(material) ? material : [material]).some(({ side }) => side !== FrontSide);

/** Of everything in `roots`, which must never move, turn or change its shape, nor gain a copy. */
export function createStillParts(roots: readonly Object3D[]): StillParts {
  const meshes: Mesh[] = [];
  /** For each square, each mesh and each layer in it, where its two boxes start: round all faces, and round the tops. */
  const cells = new Map<number, Map<number, number>>();
  let boxes = new Float64Array(1 << 14), used = 0;
  const copy = new Matrix4();

  function newBoxes(): number {
    if (used + 2 * BOX > boxes.length) {
      const more = new Float64Array(boxes.length * 2);
      more.set(boxes);
      boxes = more;
    }
    for (let i = 0; i < 2 * BOX; i++) boxes[used + i] = i % BOX < 3 ? Infinity : -Infinity;
    return (used += 2 * BOX) - 2 * BOX;
  }
  function grow(box: number, lowX: number, lowY: number, lowZ: number, highX: number, highY: number, highZ: number) {
    if (lowX < boxes[box]!) boxes[box] = lowX;
    if (lowY < boxes[box + 1]!) boxes[box + 1] = lowY;
    if (lowZ < boxes[box + 2]!) boxes[box + 2] = lowZ;
    if (highX > boxes[box + 3]!) boxes[box + 3] = highX;
    if (highY > boxes[box + 4]!) boxes[box + 4] = highY;
    if (highZ > boxes[box + 5]!) boxes[box + 5] = highZ;
  }

  // Plain loops over numbers: a map has thirty thousand faces, and the learner waits for them.
  function add(mesh: Mesh) {
    const id = meshes.push(mesh) - 1;
    const { attributes: { position }, index } = mesh.geometry;
    if (!position) return;
    const bothSides = showsBothSides(mesh);
    const count = index ? index.count : position.count;
    const at = new Float64Array(position.count * 3);
    // The next face nearly always lies on the same square as the last one.
    let lastCell = -1, lastLayer = -1, box = 0;
    for (let k = 0; k < (mesh instanceof InstancedMesh ? mesh.count : 1); k++) {
      if (mesh instanceof InstancedMesh) mesh.getMatrixAt(k, copy);
      else copy.identity();
      copy.premultiply(mesh.matrixWorld);
      const mirrored = copy.determinant() < 0 ? -1 : 1, e = copy.elements;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        for (let axis = 0; axis < 3; axis++) {
          at[i * 3 + axis] = e[axis]! * x + e[axis + 4]! * y + e[axis + 8]! * z + e[axis + 12]!;
        }
      }
      for (let i = 0; i + 2 < count; i += 3) {
        const a = (index ? index.getX(i) : i) * 3, b = (index ? index.getX(i + 1) : i + 1) * 3;
        const c = (index ? index.getX(i + 2) : i + 2) * 3;
        const ax = at[a]!, ay = at[a + 1]!, az = at[a + 2]!, bx = at[b]!, by = at[b + 1]!, bz = at[b + 2]!;
        const cx = at[c]!, cy = at[c + 1]!, cz = at[c + 2]!;
        // Where the face looks: (c - b) x (a - b).
        const lookX = (cy - by) * (az - bz) - (cz - bz) * (ay - by);
        const lookY = (cz - bz) * (ax - bx) - (cx - bx) * (az - bz);
        const lookZ = (cx - bx) * (ay - by) - (cy - by) * (ax - bx);
        const onTop = bothSides || lookY * mirrored > UPRIGHT * Math.sqrt(lookX * lookX + lookY * lookY + lookZ * lookZ);
        const lowX = Math.min(ax, bx, cx) - SLACK_M, highX = Math.max(ax, bx, cx) + SLACK_M;
        const lowY = Math.min(ay, by, cy) - SLACK_M, highY = Math.max(ay, by, cy) + SLACK_M;
        const lowZ = Math.min(az, bz, cz) - SLACK_M, highZ = Math.max(az, bz, cz) + SLACK_M;
        const layer = id * HIGH + Math.floor((lowY + highY) / 2 / LAYER_M) + HIGH / 2;
        const lastX = cellAt(highX), lastZ = cellAt(highZ);
        for (let x = cellAt(lowX); x <= lastX; x++) for (let z = cellAt(lowZ); z <= lastZ; z++) {
          const cell = x * ACROSS + z;
          if (cell !== lastCell || layer !== lastLayer) {
            let parts = cells.get(cell);
            if (!parts) cells.set(cell, parts = new Map());
            const known = parts.get(layer);
            if (known === undefined) parts.set(layer, box = newBoxes());
            else box = known;
            lastCell = cell;
            lastLayer = layer;
          }
          // Only as much of a large face as lies on this square.
          const fromX = Math.max(lowX, cellFrom(x) - SLACK_M), fromZ = Math.max(lowZ, cellFrom(z) - SLACK_M);
          const toX = Math.min(highX, cellFrom(x + 1) + SLACK_M), toZ = Math.min(highZ, cellFrom(z + 1) + SLACK_M);
          grow(box, fromX, lowY, fromZ, toX, highY, toZ);
          if (onTop) grow(box + BOX, fromX, lowY, fromZ, toX, highY, toZ);
        }
      }
    }
  }

  for (const root of roots) {
    root.updateWorldMatrix(true, true);
    root.traverse((node) => { if (node instanceof Mesh) add(node); });
  }
  const lay = (offset: number) => new Map([...cells].map(([cell, parts]) => [cell, Float64Array.from(
    [...parts].flatMap(([part, box]) => (boxes[box + offset]! > boxes[box + offset + 3]! ? []
      : [Math.floor(part / HIGH), ...boxes.subarray(box + offset, box + offset + BOX)])),
  )]));
  const laid = { all: lay(0), tops: lay(BOX) };
  const inside = new Uint8Array(meshes.length);

  return {
    outside({ min, max }, fromAbove) {
      inside.fill(0);
      const from = fromAbove ? laid.tops : laid.all;
      for (let x = cellAt(min.x); x <= cellAt(max.x); x++) {
        for (let z = cellAt(min.z); z <= cellAt(max.z); z++) {
          const here = from.get(x * ACROSS + z);
          if (!here) continue;
          for (let i = 0; i < here.length; i += STRIDE) {
            if (here[i + 1]! <= max.x && here[i + 4]! >= min.x && here[i + 2]! <= max.y && here[i + 5]! >= min.y &&
              here[i + 3]! <= max.z && here[i + 6]! >= min.z) inside[here[i]!] = 1;
          }
        }
      }
      return meshes.filter((_, id) => inside[id] === 0);
    },
  };
}
