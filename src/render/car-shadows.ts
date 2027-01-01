import {
  BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage, InstancedMesh, LinearFilter, Matrix4, Mesh,
  MeshBasicMaterial, RGBAFormat, Vector3, type Object3D,
} from 'three';
import type { VehicleProfile } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { INDOOR_LIGHTING } from './lighting-presets';

/*
 * A soft dark patch on the ground under every car (#173). It makes a car stand on the ground and its distance
 * easier to judge. It is a fixed shape and not a computed shadow: it knows no sun and falls on no other thing.
 */

export interface CarShadowsOptions {
  /** The drive's colliders: the patches lie on its floors, ramps and curbs. */
  readonly boxes: readonly ColliderBox[];
  readonly learner: Object3D;
  readonly profile: VehicleProfile;
  /** With their tyres at y = 0. */
  readonly npcCars: readonly { readonly root: Object3D }[];
  /** Named after the colliders they stand in for. They never move. */
  readonly parkedCars: readonly Object3D[];
}

export interface CarShadows {
  /** All patches: one draw call. */
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  /** Call once per rendered frame, after the cars have moved. */
  update(): void;
  /** How dark the ground is under the middle of a car: 0 for not at all, 1 for black. */
  setDarkness(darkness: number): void;
  dispose(): void;
}

/** Over the highest thing any map draws on a floor, 3 cm in the park's lay-bys, so nothing flickers through. */
const LIFT_M = 0.035;
/** The patch starts to fade this far inside the car's outline and is gone this far outside. */
const FADE_INSIDE_M = 0.25;
const FADE_OUTSIDE_M = 0.35;
const CORNER_M = 0.5;
/** Room for the fade, and a little more that stays clear so that the texture's edge never shows. */
const MARGIN_M = 0.4;
/** The car the texture is drawn for. A patch is stretched to its own car, which is nearly as large. */
const TEXTURE_CAR_M = { halfWidth: 0.93, halfLength: 2.35 };
const TEXTURE_PX = { width: 64, height: 128 };
/** Squares of a patch. Small ones, because the foot and the head of a ramp bend the floor under it. */
const ACROSS = 8, ALONG = 16;
const CORNERS = (ACROSS + 1) * (ALONG + 1);
/** The corners of the triangles of a patch: in all its squares, and as one piece for a level floor or an even slope. */
const SQUARES: readonly number[] = Array.from({ length: ALONG * ACROSS }, (_, i) => {
  const a = Math.floor(i / ACROSS) * (ACROSS + 1) + i % ACROSS, b = a + ACROSS + 1;
  return [a, b, a + 1, a + 1, b, b + 1];
}).flat();
const ONE_PIECE: readonly number[] = [0, CORNERS - 1 - ACROSS, ACROSS, ACROSS, CORNERS - 1 - ACROSS, CORNERS - 1];
/** A floor that rises or drops no more than this under a car is even. */
const EVEN_M = 0.001;
/** What counts for a car's outline: its body and bumpers, not the mirrors that stick out higher up. */
const OUTLINE_BELOW_M = 0.5;
/** How far a floor may rise over the line through the tyres (a car astride the head of a ramp) and drop under it. */
const FLOOR_ABOVE_M = 0.3, FLOOR_BELOW_M = 0.3;
/** A curb carries the patch only when the car stands on it. */
const CURB_ABOVE_M = 0.05;

/** The top of a floor or curb: a plane over a rectangle that is turned in plan. */
interface Surface {
  readonly x: number; readonly z: number; readonly cos: number; readonly sin: number;
  readonly halfWidth: number;
  /** Along the slope, in plan: the middle and half the length. */
  readonly middle: number; readonly halfLength: number;
  readonly height: number; readonly slope: number;
  readonly reach: number; readonly aboveM: number;
}

/** The same plane as `topSurfaceY`, worked out once: a patch asks for many heights in every frame. */
function surfaceOf({ kind, centerM: [x, y, z], halfExtentsM: [hx, hy, hz], yawRad, pitchRad = 0 }: ColliderBox): Surface {
  const middle = hy * Math.sin(pitchRad), halfLength = hz * Math.cos(pitchRad);
  return {
    x, z, cos: Math.cos(yawRad), sin: Math.sin(yawRad), halfWidth: hx, middle, halfLength,
    height: y + hy / Math.cos(pitchRad), slope: Math.tan(pitchRad),
    reach: Math.hypot(hx, Math.abs(middle) + halfLength), aboveM: kind === 'curb' ? CURB_ABOVE_M : FLOOR_ABOVE_M,
  };
}

/** The floor at (x, z) for a car whose tyres stand on a plane that is at height `y` there. */
function floorAt(surfaces: readonly Surface[], x: number, y: number, z: number): number {
  let best = -Infinity;
  for (const floor of surfaces) {
    const dx = x - floor.x, dz = z - floor.z;
    if (Math.abs(dx * floor.cos - dz * floor.sin) > floor.halfWidth) continue;
    const along = dx * floor.sin + dz * floor.cos;
    if (Math.abs(along - floor.middle) > floor.halfLength) continue;
    const height = floor.height - along * floor.slope;
    if (height > best && height <= y + floor.aboveM) best = height;
  }
  // Over an edge there is no floor near: carry on level with the tyres.
  return best >= y - FLOOR_BELOW_M ? best : y;
}

interface Car {
  readonly root: Object3D;
  /** The ground under it, in its own frame. */
  readonly floorY: number;
  readonly x: number; readonly z: number; readonly halfWidth: number; readonly halfLength: number;
}

/** Where a car's body and bumpers are drawn, seen from above. */
function outlineOf(root: Object3D, floorY: number): Car {
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert();
  const matrix = new Matrix4();
  const at = new Vector3();
  let left = Infinity, right = -Infinity, front = Infinity, rear = -Infinity;
  root.traverseVisible((node) => {
    // Copies are its wheels, wiper arms and raindrops.
    if (!(node instanceof Mesh) || node instanceof InstancedMesh) return;
    matrix.multiplyMatrices(toRoot, node.matrixWorld);
    const { position } = (node.geometry as BufferGeometry).attributes;
    for (let i = 0; i < (position?.count ?? 0); i++) {
      at.fromBufferAttribute(position!, i).applyMatrix4(matrix);
      if (at.y > floorY + OUTLINE_BELOW_M) continue;
      left = Math.min(left, at.x); right = Math.max(right, at.x);
      front = Math.min(front, at.z); rear = Math.max(rear, at.z);
    }
  });
  if (left > right) return { root, floorY, x: 0, z: 0, halfWidth: 0, halfLength: 0 };
  return {
    root, floorY, x: (left + right) / 2, z: (front + rear) / 2, halfWidth: (right - left) / 2, halfLength: (rear - front) / 2,
  };
}

function shadeTexture(): DataTexture {
  const { width, height } = TEXTURE_PX;
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
    const x = Math.abs((column + 0.5) / width * 2 - 1) * (TEXTURE_CAR_M.halfWidth + MARGIN_M);
    const z = Math.abs((row + 0.5) / height * 2 - 1) * (TEXTURE_CAR_M.halfLength + MARGIN_M);
    // How far this spot is outside a rectangle with round corners.
    const dx = x - TEXTURE_CAR_M.halfWidth + CORNER_M, dz = z - TEXTURE_CAR_M.halfLength + CORNER_M;
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0) - CORNER_M;
    const t = Math.min(1, Math.max(0, (outside + FADE_INSIDE_M) / (FADE_INSIDE_M + FADE_OUTSIDE_M)));
    data[(row * width + column) * 4 + 3] = Math.round(255 * (1 - t * t * (3 - 2 * t)));
  }
  const texture = new DataTexture(data, width, height, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function shown(node: Object3D): boolean {
  for (let n: Object3D | null = node; n; n = n.parent) if (!n.visible) return false;
  return true;
}

export function createCarShadows(options: CarShadowsOptions): CarShadows {
  const { boxes, learner, profile, npcCars, parkedCars } = options;
  const surfaces = boxes.filter(({ kind }) => kind === 'ground' || kind === 'curb').map(surfaceOf);
  const halfHeights = new Map(boxes.map(({ id, halfExtentsM }) => [id, halfExtentsM[1]]));
  const parked = parkedCars.map((root) => outlineOf(root, -(halfHeights.get(root.name) ?? 0)));
  const moving = [
    outlineOf(learner, -profile.centerOfMassHeightM), ...npcCars.map(({ root }) => outlineOf(root, 0)),
  ];

  // Every car has a place in one geometry: first the parked ones, then the others that show now.
  const places = parked.length + moving.length;
  const positions = new BufferAttribute(new Float32Array(places * CORNERS * 3), 3).setUsage(DynamicDrawUsage);
  const uvs = new Float32Array(places * CORNERS * 2);
  for (let place = 0; place < places; place++) {
    for (let corner = 0; corner < CORNERS; corner++) {
      uvs[(place * CORNERS + corner) * 2] = (corner % (ACROSS + 1)) / ACROSS;
      uvs[(place * CORNERS + corner) * 2 + 1] = Math.floor(corner / (ACROSS + 1)) / ALONG;
    }
  }
  const index = new BufferAttribute(new Uint32Array(places * SQUARES.length), 1).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry()
    .setAttribute('position', positions)
    .setAttribute('uv', new BufferAttribute(uvs, 2))
    .setIndex(index);
  const map = shadeTexture();
  const material = new MeshBasicMaterial({
    name: 'CarShadow', color: 0x000000, map, transparent: true, opacity: INDOOR_LIGHTING.carShadow, depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'car-shadows';
  mesh.frustumCulled = false;
  // Before everything else that is see-through: windows, raindrops, the lesson's painted regions.
  mesh.renderOrder = -1;

  const at = new Vector3();
  const near: Surface[] = [];
  /** Whether the floor is even under the patch in this place. */
  const even = new Uint8Array(places);
  function isEven(place: number): boolean {
    const first = place * CORNERS, y = positions.getY(first);
    const across = (positions.getY(first + ACROSS) - y) / ACROSS, along = (positions.getY(first + CORNERS - 1 - ACROSS) - y) / ALONG;
    for (let corner = 0; corner < CORNERS; corner++) {
      const level = y + corner % (ACROSS + 1) * across + Math.floor(corner / (ACROSS + 1)) * along;
      if (Math.abs(positions.getY(first + corner) - level) > EVEN_M) return false;
    }
    return true;
  }
  /** What the index holds: how many patches, and which of them in one piece. */
  let written: string | null = null;
  /** Seldom has anything to do: when a car comes or goes, or drives on or off a ramp. */
  function writeIndex(count: number) {
    const wanted = even.subarray(0, count).join();
    if (wanted === written) return;
    written = wanted;
    let to = 0;
    for (let place = 0; place < count; place++) {
      for (const corner of even[place] ? ONE_PIECE : SQUARES) index.setX(to++, place * CORNERS + corner);
    }
    index.needsUpdate = true;
    geometry.setDrawRange(0, to);
  }
  function lay(place: number, { root, floorY, x, z, halfWidth, halfLength }: Car) {
    root.updateWorldMatrix(true, false);
    const reachX = halfWidth + MARGIN_M, reachZ = halfLength + MARGIN_M;
    const reach = Math.hypot(reachX, reachZ);
    at.set(x, floorY, z).applyMatrix4(root.matrixWorld);
    near.length = 0;
    for (const floor of surfaces) if (Math.hypot(floor.x - at.x, floor.z - at.z) <= floor.reach + reach) near.push(floor);
    for (let row = 0, to = place * CORNERS; row <= ALONG; row++) for (let column = 0; column <= ACROSS; column++, to++) {
      at.set(x + (column / ACROSS * 2 - 1) * reachX, floorY, z + (row / ALONG * 2 - 1) * reachZ).applyMatrix4(root.matrixWorld);
      positions.setXYZ(to, at.x, floorAt(near, at.x, at.y, at.z) + LIFT_M, at.z);
    }
    even[place] = isEven(place) ? 1 : 0;
  }
  function update() {
    let place = parked.length;
    for (const car of moving) if (shown(car.root)) lay(place++, car);
    writeIndex(place);
    // The parked cars' part never changes. The first upload is always the whole buffer.
    positions.clearUpdateRanges();
    positions.addUpdateRange(parked.length * CORNERS * 3, (place - parked.length) * CORNERS * 3);
    positions.needsUpdate = true;
  }
  parked.forEach((car, place) => lay(place, car));
  update();

  return {
    mesh,
    update,
    setDarkness(darkness) { material.opacity = darkness; },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
}
