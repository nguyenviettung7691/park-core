import { Quaternion, Vector3 } from 'three';
import type { ActorDefinition, Vec3Data } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { profiles } from '../../vehicle/profiles';
import { CAMERA_COLLISION_MARGIN_M, CHASE_OFFSET_LOCAL, chaseArmHitM } from '../../views/cameras';
import { boxCorners } from '../actor-schedules-test-utils';
import { actorBoxes, createActorWorld } from '../actors';
import { collidersForEnvironment } from '../colliders';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { boxQuaternion, groundBelow, rayOrientedBoxDistance } from '../oriented-box';
import { colliderPolygon, inBand } from './layout-test-utils';
import type { LayoutSolid, MapLayout } from './layout';

// Test helper: can a learner, anywhere they can drive, see a car appear or vanish?

interface Place { readonly x: number; readonly y: number; readonly z: number }

const vehicles = Object.values(profiles);
/** The smallest car: what stops it stops them all. */
const HALF_WIDTH_M = Math.min(...vehicles.map(({ mirrorWidthM }) => mirrorWidthM)) / 2;
const HEIGHT_M = Math.min(...vehicles.map(({ bodySizeM }) => bodySizeM[1]));
/** A driver's head is never nearer than this to anything the car would hit first. */
const HEAD_ROOM_M = 0.3;
/** The search moves in steps this small, so it finds any way through 0.13 m wider than the car. */
const SEARCH_STEP_M = 0.125;
/** A car drives no step in the floor higher than this, up or down (as `groundBelow` allows). */
const FLOOR_STEP_M = 0.05;
/** Heights nearer than this at one point are the same floor. */
const SAME_FLOOR_M = 0.5;

/** Distance in plan from (x, z) to the box, and the box's lowest and highest y at its nearest point. */
function planGap(box: ColliderBox, x: number, z: number) {
  const [hx, hy, hz] = box.halfExtentsM;
  const cos = Math.cos(box.yawRad), sin = Math.sin(box.yawRad), pitch = box.pitchRad ?? 0;
  const dx = x - box.centerM[0], dz = z - box.centerM[2];
  const u = dx * cos - dz * sin, v = dx * sin + dz * cos;
  const halfZ = hz * Math.cos(pitch) + hy * Math.abs(Math.sin(pitch));
  const middleY = box.centerM[1] - Math.max(-halfZ, Math.min(halfZ, v)) * Math.tan(pitch);
  const halfY = hy / Math.cos(pitch);
  return {
    gapM: Math.hypot(Math.max(Math.abs(u) - hx, 0), Math.max(Math.abs(v) - halfZ, 0)),
    extent: [middleY - halfY, middleY + halfY] as const,
  };
}

/** The boxes within `reachM` of a point in plan, and perhaps some more: looked up by square. */
function nearbyBoxes(boxes: readonly ColliderBox[], reachM: number) {
  const SQUARE_M = 2;
  const squares = new Map<string, readonly ColliderBox[]>();
  return (x: number, z: number): readonly ColliderBox[] => {
    const i = Math.round(x / SQUARE_M), j = Math.round(z / SQUARE_M);
    const key = `${i},${j}`;
    let near = squares.get(key);
    if (near === undefined) {
      near = boxes.filter((box) =>
        planGap(box, i * SQUARE_M, j * SQUARE_M).gapM <= reachM + SQUARE_M * Math.SQRT1_2);
      squares.set(key, near);
    }
    return near;
  };
}

/**
 * Every place on a `gridM` grid a car body reaches from the spawn without passing a solid or
 * boundary, on the ground under it: ramps and stacked decks included. The body is a disc as wide
 * as the smallest car, mirrors included, which gets everywhere a car does and round tighter
 * corners; the places are those under it with room for a driver's head.
 */
export function reachablePlaces(layout: MapLayout, gridM: number): readonly Place[] {
  const perPlace = Math.ceil(gridM / SEARCH_STEP_M);
  const stepM = gridM / perPlace;
  const boxes = collidersForEnvironment(layout.id);
  const groundsNear = nearbyBoxes(boxes.filter(({ kind }) => kind === 'ground'), 0);
  const bodiesNear = nearbyBoxes(boxes.filter(({ kind }) => kind !== 'curb'), HALF_WIDTH_M);

  // Floors stand in the way like any solid: a low ceiling, or the side of a raised deck. A 1:8 ramp
  // ahead does not: under the disc it rises less than the clearance `inBand` allows.
  const fits = (x: number, y: number, z: number): boolean => bodiesNear(x, z).every((box) => {
    const { gapM, extent } = planGap(box, x, z);
    return gapM >= HALF_WIDTH_M || !inBand(extent, y, HEIGHT_M);
  });

  /** Floor heights the disc's middle has been at, by step. */
  const reached = new Map<number, number[]>();
  const heightsAt = (i: number, j: number) => reached.get(i * 65_536 + j);
  const open: (readonly [i: number, y: number, j: number])[] = [];
  const enter = (i: number, fromY: number, j: number): void => {
    const heights = heightsAt(i, j);
    if (heights?.some((height) => Math.abs(height - fromY) < SAME_FLOOR_M)) return;
    const x = i * stepM, z = j * stepM;
    const y = groundBelow(groundsNear(x, z), x, fromY, z);
    if (y === null || y < fromY - FLOOR_STEP_M || !fits(x, y, z)) return;
    if (heights === undefined) reached.set(i * 65_536 + j, [y]);
    else heights.push(y);
    open.push([i, y, j]);
  };
  enter(Math.round(layout.spawn.x / stepM), 0, Math.round(layout.spawn.z / stepM));
  if (open.length === 0) throw new Error(`No room for a car at the spawn of ${layout.id}`);
  for (let at = open.pop(); at !== undefined; at = open.pop()) {
    const [i, y, j] = at;
    enter(i + 1, y, j);
    enter(i - 1, y, j);
    enter(i, y, j + 1);
    enter(i, y, j - 1);
  }

  // From the disc's middles to what it covers, nearest first.
  const coverM = HALF_WIDTH_M - HEAD_ROOM_M;
  const steps = Math.floor(coverM / stepM);
  const offsets = Array.from({ length: 2 * steps + 1 }, (_, a) => a - steps)
    .flatMap((a, _n, all) => all.map((b) => [a, b] as const))
    .filter(([a, b]) => Math.hypot(a, b) * stepM <= coverM)
    .sort((one, other) => Math.hypot(...one) - Math.hypot(...other));
  const [halfX, , halfZ] = boxes.find(({ id }) => id === `${layout.id}-ground`)!.halfExtentsM;
  const places: Place[] = [];
  for (let gx = -Math.floor(halfX / gridM); gx * gridM <= halfX; gx += 1) {
    for (let gz = -Math.floor(halfZ / gridM); gz * gridM <= halfZ; gz += 1) {
      const x = gx * gridM, z = gz * gridM;
      const floors: number[] = [];
      for (const [a, b] of offsets) {
        for (const middleY of heightsAt(gx * perPlace + a, gz * perPlace + b) ?? []) {
          if (floors.some((floorY) => Math.abs(floorY - middleY) < SAME_FLOOR_M)) continue;
          // On a ramp the floor here is a little higher or lower than under the disc's middle.
          const y = groundBelow(groundsNear(x, z), x, middleY + coverM / 4, z);
          if (y === null || y < middleY - coverM / 4) continue;
          floors.push(y);
          places.push({ x, y, z });
        }
      }
    }
  }
  return places;
}

/** Heights of a driver's eyes over the floor, from the lowest seat to the highest. */
const EYE_HEIGHTS_M = [1.1, 1.4, 1.7] as const;
const CHASE_YAWS_RAD = Array.from({ length: 8 }, (_, i) => i * Math.PI / 4);
const COM_HEIGHT_M = Math.max(...vehicles.map(({ centerOfMassHeightM }) => centerOfMassHeightM));
const HALF_WHEELBASE_M = Math.min(...vehicles.map(({ wheelbaseM }) => wheelbaseM)) / 2;
/** A car that does not quite fit at a place on the grid may fit just beside it. */
const FIT_SLACK_M = 0.25;
const HALF_LENGTH_M = Math.min(...vehicles.map(({ bodySizeM }) => bodySizeM[2])) / 2;

/** Whether a car stands clear of every solid and boundary at a place, or could a little beside it. */
function carFits(solids: readonly ColliderBox[], { x, y, z }: Place, yawRad: number): boolean {
  const body = orientedRectangle([x, y, z], HALF_WIDTH_M - FIT_SLACK_M, HALF_LENGTH_M - FIT_SLACK_M, yawRad);
  return !solids.some((box) => {
    const { gapM, extent } = planGap(box, x, z);
    return gapM < HALF_LENGTH_M && inBand(extent, y, HEIGHT_M)
      && polygonsOverlap(body, colliderPolygon(box));
  });
}

/**
 * Where the chase camera settles behind a car standing at a place, facing each of eight ways; not
 * for a way in which no car fits there, such as with its tail through a boundary.
 */
function chaseEyes(boxes: readonly ColliderBox[]): (place: Place) => readonly Vec3Data[] {
  const armM = CHASE_OFFSET_LOCAL.length();
  const near = nearbyBoxes(boxes, armM + 0.5);
  return (place) => {
    const { x, y, z } = place;
    const around = near(x, z);
    const solids = around.filter(({ kind }) => kind !== 'ground' && kind !== 'curb');
    const target = new Vector3(x, y + COM_HEIGHT_M, z);
    const floorAt = (atX: number, atZ: number) => {
      const floorY = groundBelow(around, atX, y + SAME_FLOOR_M / 2, atZ);
      return floorY === null || floorY < y - SAME_FLOOR_M / 2 ? y : floorY;
    };
    return CHASE_YAWS_RAD.filter((yawRad) => carFits(solids, place, yawRad)).map((yawRad): Vec3Data => {
      // The camera tilts with the car on a ramp.
      const ahead = [-Math.sin(yawRad) * HALF_WHEELBASE_M, -Math.cos(yawRad) * HALF_WHEELBASE_M] as const;
      const pitchRad = Math.atan((floorAt(x + ahead[0], z + ahead[1]) - floorAt(x - ahead[0], z - ahead[1]))
        / (2 * HALF_WHEELBASE_M));
      const offset = CHASE_OFFSET_LOCAL.clone()
        .applyQuaternion(new Quaternion(...boxQuaternion(yawRad, pitchRad)));
      const hitM = chaseArmHitM(around, target.toArray(), target.clone().add(offset).toArray());
      const lengthM = hitM === null ? armM : Math.max(0, hitM - CAMERA_COLLISION_MARGIN_M);
      return target.clone().addScaledVector(offset, lengthM / armM).toArray();
    });
  };
}

/** Solids drawn with gaps or panes: they stop a car, not a look. */
const SEE_THROUGH: ReadonlySet<LayoutSolid['art']> = new Set(['glass', 'rail', 'fence', 'boom']);

/** What always hides what is behind it: neither boundaries nor props, which can be switched off. */
function sightBlockers(layout: MapLayout): readonly ColliderBox[] {
  const seeThrough = new Set(layout.solids.filter(({ art }) => SEE_THROUGH.has(art)).map(({ id }) => id));
  const noProps = { pedestrians: true, cars: true, obstacles: false };
  return collidersForEnvironment(layout.id, noProps)
    .filter(({ id, boundary }) => !boundary && !seeThrough.has(id));
}

/** The corners of the actor's box as it stands `distanceM` along its path. */
function cornersAt(actor: ActorDefinition, end: 'start' | 'finish'): readonly Vec3Data[] {
  const state = createActorWorld(
    { kind: 'ambient', entries: [{ actor, startS: 0, periodS: 10_000 }] }, 'realistic');
  const distanceM = end === 'start' ? 0 : state.paths[0]!.lengthM;
  return boxCorners(actorBoxes({ ...state, cursors: [{ ...state.cursors[0]!, distanceM }] })[0]!);
}

/**
 * First eye that sees any corner of a car standing at path distance 0 or at its end; null when
 * hidden. Eyes are a driver's over each place and, unless `chase` is false, the chase camera's.
 */
export function firstSightOfEnds(layout: MapLayout, actor: ActorDefinition,
  places: ReturnType<typeof reachablePlaces>, options: { readonly chase?: boolean } = {}):
  { readonly eye: Vec3Data; readonly end: 'start' | 'finish' } | null {
  const blockers = sightBlockers(layout);
  // Neighbouring eyes are nearly always blocked by the same solid, so each corner's last one goes first.
  const corners = (['start', 'finish'] as const).flatMap((end) =>
    cornersAt(actor, end).map((at) => ({ end, at, lastBlocker: blockers[0]! })));
  const sees = (eye: Vec3Data, corner: typeof corners[number]): boolean => {
    const { at } = corner;
    const direction: Vec3Data = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
    const lengthM = Math.hypot(...direction);
    const blocks = (box: ColliderBox) => rayOrientedBoxDistance(eye, direction, lengthM, box) !== null;
    if (blocks(corner.lastBlocker)) return false;
    const blocker = blockers.find(blocks);
    if (blocker === undefined) return true;
    corner.lastBlocker = blocker;
    return false;
  };
  const chaseEyesAt = chaseEyes(collidersForEnvironment(layout.id));
  for (const place of places) {
    const { x, y, z } = place;
    const eyes = EYE_HEIGHTS_M.map((heightM): Vec3Data => [x, y + heightM, z]);
    if (options.chase !== false) eyes.push(...chaseEyesAt(place));
    for (const eye of eyes) {
      const seen = corners.find((corner) => sees(eye, corner));
      if (seen !== undefined) return { eye, end: seen.end };
    }
  }
  return null;
}
