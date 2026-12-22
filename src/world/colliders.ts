import * as CANNON from 'cannon-es';
import type {
  EnvironmentId,
  ScenarioDefinition,
  SpawnPose,
  VehicleProfile,
} from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { environmentDimensions } from './environments';
import { mapLayouts } from './maps/index';
import type { MapLayout } from './maps/layout';
import { boxQuaternion } from './oriented-box';
import { propColliders } from './props';
import {
  DEFAULT_WORLD_ELEMENTS, filterProps, lessonProps, type WorldElements,
} from './world-elements';

export function createWorld(): CANNON.World {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0), allowSleep: false });
  world.broadphase = new CANNON.SAPBroadphase(world);
  const solver = world.solver as CANNON.GSSolver;
  solver.iterations = 10;
  solver.tolerance = 0.001;
  world.defaultContactMaterial.restitution = 0;
  return world;
}

const WALL = 0.05;
const wall = (id: string, x: number, z: number, hx: number, hz: number): ColliderBox =>
  ({ id, kind: 'obstacle', centerM: [x, 1, z], halfExtentsM: [hx, 1, hz], yawRad: 0 });

// Designer-selected development yard; not owner-authored lesson coordinates.
export const prototypeYard: readonly ColliderBox[] = Object.freeze([
  { id: 'ground', kind: 'ground', centerM: [0, -0.5, 0], halfExtentsM: [20, 0.5, 20], yawRad: 0 },
  wall('wall-north', 0, -20, 20, WALL),
  wall('wall-south', 0, 20, 20, WALL),
  wall('wall-west', -20, 0, WALL, 20),
  wall('wall-east', 20, 0, WALL, 20),
  { id: 'barrier', kind: 'obstacle', centerM: [0, 0.5, -10], halfExtentsM: [4, 0.5, 0.05], yawRad: 0 },
] satisfies ColliderBox[]);

// Hand-authored colliders for the maps without a layout (garage, roadside).
const environmentColliders: Readonly<Partial<Record<EnvironmentId, readonly ColliderBox[]>>> = {
  garage: Object.freeze([
    { id: 'garage-ground', kind: 'ground', centerM: [0, -0.125, 0],
      halfExtentsM: [15, 0.125, 15], yawRad: 0 },
    { id: 'garage-back-wall', kind: 'obstacle', centerM: [0, 2.8, -14.8],
      halfExtentsM: [15, 2.8, 0.2], yawRad: 0 },
    { id: 'garage-left-wall', kind: 'obstacle', centerM: [-14.8, 2.8, 0],
      halfExtentsM: [0.2, 2.8, 15], yawRad: 0 },
    { id: 'garage-right-wall', kind: 'obstacle', centerM: [14.8, 2.8, 0],
      halfExtentsM: [0.2, 2.8, 15], yawRad: 0 },
    { id: 'garage-pillar-lf', kind: 'obstacle', centerM: [-9, 2.45, -8],
      halfExtentsM: [0.35, 2.45, 0.35], yawRad: 0 },
    { id: 'garage-pillar-lb', kind: 'obstacle', centerM: [-9, 2.45, 8],
      halfExtentsM: [0.35, 2.45, 0.35], yawRad: 0 },
    { id: 'garage-pillar-rf', kind: 'obstacle', centerM: [9, 2.45, -8],
      halfExtentsM: [0.35, 2.45, 0.35], yawRad: 0 },
    { id: 'garage-pillar-rb', kind: 'obstacle', centerM: [9, 2.45, 8],
      halfExtentsM: [0.35, 2.45, 0.35], yawRad: 0 },
  ] satisfies ColliderBox[]),
  roadside: Object.freeze([
    { id: 'roadside-ground', kind: 'ground', centerM: [0, -0.12, 0],
      halfExtentsM: [25, 0.12, 16], yawRad: 0 },
    { id: 'roadside-curb-left', kind: 'curb', centerM: [-4.2, 0.055, 0],
      halfExtentsM: [0.15, 0.055, 16], yawRad: 0 },
    { id: 'roadside-curb-right', kind: 'curb', centerM: [4.2, 0.055, 0],
      halfExtentsM: [0.15, 0.055, 16], yawRad: 0 },
    { id: 'roadside-fence', kind: 'obstacle', centerM: [8, 0.9, 0],
      halfExtentsM: [0.09, 0.9, 14], yawRad: 0 },
    { id: 'roadside-block', kind: 'obstacle', centerM: [-7.2, 0.35, -1],
      halfExtentsM: [0.6, 0.35, 0.35], yawRad: 0 },
  ] satisfies ColliderBox[]),
};

/** Only ground and obstacle boxes may be tilted; the rig's tyre-edge contact assumes level edges. */
function assertLevelEdge(box: ColliderBox): void {
  if ((box.kind === 'curb' || box.kind === 'wheel-stop') && box.pitchRad !== undefined &&
      box.pitchRad !== 0) {
    throw new Error(`Pitched edge collider: ${box.id}`);
  }
}

export type DriveKind = 'free-drive' | 'lesson';

/**
 * Layout maps: the flat ground slab (top at y = 0), then the layout solids, the map-end
 * boundaries and the solid props.
 */
function layoutColliders(
  layout: MapLayout, elements: WorldElements, drive: DriveKind,
): readonly ColliderBox[] {
  const props = filterProps(layout.props, elements);
  const [x, , z] = environmentDimensions[layout.id];
  return Object.freeze([
    { id: `${layout.id}-ground`, kind: 'ground', centerM: [0, -0.12, 0],
      halfExtentsM: [x / 2, 0.12, z / 2], yawRad: 0 },
    ...layout.solids.map(({ id, kind, centerM, halfExtentsM, yawRad, pitchRad }): ColliderBox => {
      const box: ColliderBox = pitchRad === undefined
        ? { id, kind, centerM, halfExtentsM, yawRad }
        : { id, kind, centerM, halfExtentsM, yawRad, pitchRad };
      assertLevelEdge(box);
      return box;
    }),
    ...(layout.boundaries ?? []).map(({ id, centerM, halfExtentsM }): ColliderBox =>
      ({ id, kind: 'obstacle', centerM, halfExtentsM, yawRad: 0, boundary: true })),
    ...propColliders(drive === 'lesson' ? lessonProps(props) : props),
  ] satisfies ColliderBox[]);
}

const layoutColliderCache = new Map<string, readonly ColliderBox[]>();

export function collidersForEnvironment(
  id: EnvironmentId,
  elements: WorldElements = DEFAULT_WORLD_ELEMENTS,
  drive: DriveKind = 'free-drive',
): readonly ColliderBox[] {
  const layout = mapLayouts[id];
  if (!layout) {
    const boxes = environmentColliders[id];
    if (!boxes) throw new Error(`No colliders for environment: ${id}`);
    return boxes;
  }
  const key = `${id}:${elements.obstacles}:${drive}`;
  let boxes = layoutColliderCache.get(key);
  if (!boxes) {
    boxes = layoutColliders(layout, elements, drive);
    layoutColliderCache.set(key, boxes);
  }
  return boxes;
}

export function collidersForScenario(scenario: ScenarioDefinition): readonly ColliderBox[] {
  const boxes = [
    ...collidersForEnvironment(scenario.environmentId, DEFAULT_WORLD_ELEMENTS, 'lesson'),
    ...scenario.obstacles,
  ];
  const ids = new Set<string>();
  for (const box of boxes) {
    if (ids.has(box.id)) throw new Error(`Duplicate collider ID: ${box.id}`);
    ids.add(box.id);
  }
  return boxes;
}

/** The development-yard spawn, also free drive's on garage and roadside (no layout). */
export const prototypeSpawn = (profile: VehicleProfile): SpawnPose =>
  ({ positionM: [0, profile.centerOfMassHeightM, 4], yawRad: 0 });

/** Free-drive spawn: the map layout's spawn when there is one, else the prototype spawn. */
export function sandboxSpawn(id: EnvironmentId, profile: VehicleProfile): SpawnPose {
  const spawn = mapLayouts[id]?.spawn;
  return spawn
    ? { positionM: [spawn.x, profile.centerOfMassHeightM, spawn.z], yawRad: spawn.yawRad }
    : prototypeSpawn(profile);
}

export interface ColliderEdge { readonly box: ColliderBox; readonly body: CANNON.Body }

export interface ColliderCleanup {
  (): void;
  idForBody(body: CANNON.Body): string | null;
  /** Curb and wheel-stop boxes with their bodies, for the rig's tyre-edge contact. */
  readonly edges: readonly ColliderEdge[];
  /** Bodies of `ground` boxes (floors, slabs, ramps), which the proximity sensors never report. */
  readonly groundBodies: ReadonlySet<CANNON.Body>;
  /** Bodies of the map-end boundaries, which the proximity sensors never report either. */
  readonly boundaryBodies: ReadonlySet<CANNON.Body>;
}

export function addColliderBoxes(
  world: CANNON.World,
  boxes: readonly ColliderBox[],
): ColliderCleanup {
  // Friction 1 so the pair product equals the chassis material's coefficient.
  const material = new CANNON.Material({ friction: 1, restitution: 0 });
  const colliderIds = new WeakMap<CANNON.Body, string>();
  const bodies = boxes.map((box) => {
    assertLevelEdge(box);
    const body = new CANNON.Body({ type: CANNON.Body.STATIC, mass: 0, material });
    body.addShape(new CANNON.Box(new CANNON.Vec3(...box.halfExtentsM)));
    body.position.set(...box.centerM);
    body.quaternion.set(...boxQuaternion(box.yawRad, box.pitchRad));
    world.addBody(body);
    colliderIds.set(body, box.id);
    return body;
  });
  let removed = false;
  return Object.assign(() => {
    if (removed) return;
    removed = true;
    for (const body of bodies) world.removeBody(body);
  }, {
    idForBody: (body: CANNON.Body) => colliderIds.get(body) ?? null,
    edges: Object.freeze(boxes.flatMap((box, i): ColliderEdge[] =>
      box.kind === 'curb' || box.kind === 'wheel-stop'
        ? [Object.freeze({ box, body: bodies[i] })] : [])),
    groundBodies: new Set(boxes.flatMap((box, i) => box.kind === 'ground' ? [bodies[i]] : [])),
    boundaryBodies: new Set(boxes.flatMap((box, i) => box.boundary ? [bodies[i]] : [])),
  });
}
