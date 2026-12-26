import { Quaternion, Vector3 } from 'three';
import type { ActorDefinition, Vec3Data } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { profiles } from '../../vehicle/profiles';
import {
  CAMERA_COLLISION_MARGIN_M, chaseArmHitM, chaseOffset, LOOK_DOWN_LIMIT_RAD, LOOK_UP_LIMIT_RAD,
} from '../../views/cameras';
import { LOOK_LEFT_LIMIT_RAD, LOOK_RIGHT_LIMIT_RAD } from '../../views/head-pose';
import { boxCorners } from '../actor-schedules-test-utils';
import { actorBoxes, createActorWorld, type ActorBox } from '../actors';
import { collidersForEnvironment } from '../colliders';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { boxQuaternion, groundBelow, rayOrientedBoxDistance, toBoxWorld } from '../oriented-box';
import { DEFAULT_WORLD_ELEMENTS } from '../world-elements';
import { colliderPolygon, inBand, verticalExtent } from './layout-test-utils';
import type { LayoutSolid, MapLayout } from './layout';

// Test helper: can a learner, anywhere they can drive, see a car appear or vanish?

interface Place { readonly x: number; readonly y: number; readonly z: number }

/** The map's colliders with its props switched off, as the learner can: only these are always there. */
const collidersWithoutProps = (layout: MapLayout): readonly ColliderBox[] =>
  collidersForEnvironment(layout.id, { ...DEFAULT_WORLD_ELEMENTS, obstacles: false });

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
 * corners; the places are those under it with room for a driver's head. Props stop nothing: the
 * learner can switch them off, and gets everywhere then that they get with them on.
 */
export function reachablePlaces(layout: MapLayout, gridM: number): readonly Place[] {
  const perPlace = Math.ceil(gridM / SEARCH_STEP_M);
  const stepM = gridM / perPlace;
  const boxes = collidersWithoutProps(layout);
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
const FACINGS_RAD = Array.from({ length: 8 }, (_, i) => i * Math.PI / 4);
/** Looks across the app's whole range: every 45 degrees and both limits; level, and down and up to the limits. */
const LOOKS_RAD = [-LOOK_RIGHT_LIMIT_RAD, ...FACINGS_RAD.map((yawRad) => yawRad - Math.PI)
  .filter((yawRad) => yawRad > -LOOK_RIGHT_LIMIT_RAD && yawRad < LOOK_LEFT_LIMIT_RAD), LOOK_LEFT_LIMIT_RAD]
  .flatMap((yawRad) => [0, -LOOK_DOWN_LIMIT_RAD, LOOK_UP_LIMIT_RAD].map((pitchRad) => ({ yawRad, pitchRad })));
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

/** Whole chase arms of a car facing `yawRad` on a floor sloping at `pitchRad`, for every look. */
function chaseArms(yawRad: number, pitchRad: number): readonly Vector3[] {
  const rotation = new Quaternion(...boxQuaternion(yawRad, pitchRad));
  return LOOKS_RAD.map((look) => chaseOffset(new Vector3(), rotation, look.yawRad, look.pitchRad));
}
const levelArms = FACINGS_RAD.map((yawRad) => chaseArms(yawRad, 0));
const CHASE_REACH_M = levelArms[0]![0]!.length();

/** The arms without repeats: facing one way and looking another often comes to the same. */
function distinct(arms: readonly Vector3[]): readonly Vector3[] {
  const byPlace = new Map(arms.map((arm) => [arm.toArray().map((m) => Math.round(m * 100)).join(), arm]));
  return [...byPlace.values()];
}

/** Whether a point in plan is on the map's ground slab, whose top is at y = 0. */
function groundOf(layout: MapLayout): (x: number, z: number) => boolean {
  const { halfExtentsM: [halfX, , halfZ] } = collidersWithoutProps(layout)
    .find(({ id }) => id === `${layout.id}-ground`)!;
  return (x, z) => Math.abs(x) <= halfX && Math.abs(z) <= halfZ;
}

/** What a chase arm might meet, with the box's bounds in x, y and z. */
function bounded(box: ColliderBox) {
  const polygon = colliderPolygon(box);
  const [xs, zs] = [polygon.map(([x]) => x), polygon.map(([, , z]) => z)];
  const [low, high] = verticalExtent(box);
  // The arm is checked along rays up to 0.15 m beside it; pitched boxes reach a little past their plan.
  const marginM = 0.4;
  return {
    box,
    min: [Math.min(...xs) - marginM, low - marginM, Math.min(...zs) - marginM] as const,
    max: [Math.max(...xs) + marginM, high + marginM, Math.max(...zs) + marginM] as const,
  };
}

/**
 * Where the chase camera settles for a car standing at a place, facing each of the eight ways in which
 * a car fits there, whatever the driver looks at; with the props there, and with them switched off.
 * The floor under the car never stops the camera: from an upper deck it can sink into the storey below.
 * Only where it is under the ground itself, which hides everything from there, is it left out.
 */
export function chaseEyes(layout: MapLayout): (place: Place) => readonly Vec3Data[] {
  const withoutProps = nearbyBoxes(collidersWithoutProps(layout), CHASE_REACH_M + 0.5);
  const withProps = nearbyBoxes(collidersForEnvironment(layout.id), CHASE_REACH_M + 0.5);
  const bounds = new Map(collidersForEnvironment(layout.id).map((box) => [box.id, bounded(box)]));
  const underGround = groundOf(layout);
  const levelArmsFor = new Map<string, readonly Vector3[]>();
  return (place) => {
    const { x, y, z } = place;
    const around = withoutProps(x, z);
    const solids = around.filter(({ kind }) => kind !== 'ground' && kind !== 'curb');
    const floorAt = (atX: number, atZ: number) => {
      const floorY = groundBelow(around, atX, y + SAME_FLOOR_M / 2, atZ);
      return floorY === null || floorY < y - SAME_FLOOR_M / 2 ? y : floorY;
    };
    // The camera tilts with the car on a ramp.
    const pitches = FACINGS_RAD.map((yawRad) => {
      if (!carFits(solids, place, yawRad)) return null;
      const dx = -Math.sin(yawRad) * HALF_WHEELBASE_M, dz = -Math.cos(yawRad) * HALF_WHEELBASE_M;
      return Math.atan((floorAt(x + dx, z + dz) - floorAt(x - dx, z - dz)) / (2 * HALF_WHEELBASE_M));
    });
    let arms: readonly Vector3[] | undefined;
    if (pitches.every((pitchRad) => pitchRad === null || Math.abs(pitchRad) < 1e-6)) {
      const key = pitches.map((pitchRad) => (pitchRad === null ? 0 : 1)).join('');
      arms = levelArmsFor.get(key);
      if (arms === undefined) {
        arms = distinct(levelArms.flatMap((all, i) => (pitches[i] === null ? [] : all)));
        levelArmsFor.set(key, arms);
      }
    } else {
      arms = pitches.flatMap((pitchRad, i) => (pitchRad === null ? [] : chaseArms(FACINGS_RAD[i]!, pitchRad)));
    }

    const target: Vec3Data = [x, y + COM_HEIGHT_M, z];
    const eyesAmong = (boxes: readonly ColliderBox[]) => {
      const near = boxes.map(({ id }) => bounds.get(id)!);
      return arms.map((arm): Vec3Data => {
        const end: Vec3Data = [target[0] + arm.x, target[1] + arm.y, target[2] + arm.z];
        const met = near.filter(({ min, max }) => [0, 1, 2].every((axis) =>
          Math.min(target[axis]!, end[axis]!) <= max[axis]! && Math.max(target[axis]!, end[axis]!) >= min[axis]!))
          .map(({ box }) => box);
        const hitM = met.length === 0 ? null : chaseArmHitM(met, target, end);
        if (hitM === null) return end;
        const part = Math.max(0, hitM - CAMERA_COLLISION_MARGIN_M) / CHASE_REACH_M;
        return [target[0] + arm.x * part, target[1] + arm.y * part, target[2] + arm.z * part];
      });
    };
    const eyes = eyesAmong(around);
    const all = withProps(x, z);
    if (all.length !== around.length) {
      const seen = new Set(eyes.map((eye) => eye.join()));
      eyes.push(...eyesAmong(all).filter((eye) => !seen.has(eye.join())));
    }
    return eyes.filter(([eyeX, eyeY, eyeZ]) => eyeY >= 0 || !underGround(eyeX, eyeZ));
  };
}

/** Solids drawn with gaps, leaves or panes: they stop a car, not a look. */
const SEE_THROUGH: ReadonlySet<LayoutSolid['art']> = new Set(['glass', 'rail', 'fence', 'boom', 'stall', 'cafe', 'plants',
  'cart', 'shelter', 'sign', 'lotus', 'platform', 'pavilion', 'exercise', 'lamp', 'grove', 'temple',
  'mirror']);

/** What always hides what is behind it: neither boundaries nor props. */
function sightBlockers(layout: MapLayout): readonly ColliderBox[] {
  const seeThrough = new Set(layout.solids.filter(({ art }) => SEE_THROUGH.has(art)).map(({ id }) => id));
  return collidersWithoutProps(layout).filter(({ id, boundary }) => !boundary && !seeThrough.has(id));
}

/** The actor's box as it stands at one end of its path. */
function boxAt(actor: ActorDefinition, end: 'start' | 'finish'): ActorBox {
  const state = createActorWorld(
    { kind: 'ambient', entries: [{ actor, startS: 0, periodS: 10_000 }] }, 'realistic');
  const distanceM = end === 'start' ? 0 : state.paths[0]!.lengthM;
  return actorBoxes({ ...state, cursors: [{ ...state.cursors[0]!, distanceM }] })[0]!;
}

type Range = readonly [min: number, max: number];
/** A box square to the axes: its range in x, y and z. */
type Cell = readonly [Range, Range, Range];

/** A wall lower than this, or thinner, joins no other. */
const ROW_TOP_M = 2.5, ROW_THICKNESS_M = 0.1;

/**
 * Rows of touching solids, such as house fronts, as one box each: as long as the row, and only as
 * high and thick as every solid in it, so all inside them. They hide nothing that the solids do not,
 * but settle in one go what would take several.
 */
function rowsOf(boxes: readonly ColliderBox[]): readonly ColliderBox[] {
  const cells = boxes.filter(({ yawRad, pitchRad = 0 }) => yawRad === 0 && pitchRad === 0)
    .map(({ centerM, halfExtentsM }) => centerM.map((middle, axis) =>
      [middle - halfExtentsM[axis]!, middle + halfExtentsM[axis]!] as const) as unknown as Cell);
  const common = (a: Range, b: Range): Range => [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
  const rows = new Map<string, ColliderBox>();
  for (const along of [0, 2] as const) {
    const across = 2 - along as 0 | 2;
    for (const first of cells) {
      let row = first;
      for (;;) {
        const endM = row[along][1] + 1e-6;
        const longer = cells.filter((cell) => cell[along][0] <= endM && cell[along][1] > endM)
          .map((cell) => {
            const thick = common(row[across], cell[across]), long: Range = [row[along][0], cell[along][1]];
            return (along === 0 ? [long, common(row[1], cell[1]), thick]
              : [thick, common(row[1], cell[1]), long]) as Cell;
          })
          .filter((cell) => cell[1][0] <= first[1][0] + 0.5 && cell[1][1] >= first[1][0] + ROW_TOP_M
            && cell[across][1] - cell[across][0] >= ROW_THICKNESS_M)
          .sort((a, b) => (b[1][1] - b[1][0]) * (b[across][1] - b[across][0])
            - (a[1][1] - a[1][0]) * (a[across][1] - a[across][0]))[0];
        if (longer === undefined) break;
        row = longer;
      }
      if (row === first) continue;
      const id = `row ${row.join(' ')}`;
      rows.set(id, {
        id, kind: 'obstacle', yawRad: 0,
        centerM: row.map(([min, max]) => (min + max) / 2) as unknown as Vec3Data,
        halfExtentsM: row.map(([min, max]) => (max - min) / 2) as unknown as Vec3Data,
      });
    }
  }
  return [...rows.values()];
}

/** A car's surface is looked for at points no further apart than this. */
const SURFACE_STEP_M = 0.5;

/** A solid that hides, with its bounds. */
interface Blocker {
  readonly box: ColliderBox;
  readonly square: boolean;
  readonly min: Vec3Data;
  readonly max: Vec3Data;
}

function blockerOf(box: ColliderBox): Blocker {
  const [xs, ys, zs] = [0, 1, 2].map((axis) => boxCorners(box).map((corner) => corner[axis]!)) as
    [number[], number[], number[]];
  return {
    box, square: box.yawRad === 0 && (box.pitchRad ?? 0) === 0,
    min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)],
    max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)],
  };
}

/** Whether the solid meets the line from the eye to the point. */
function blocks({ box, square, min, max }: Blocker, eye: Vec3Data, at: Vec3Data): boolean {
  if (!square) {
    const direction: Vec3Data = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
    return rayOrientedBoxDistance(eye, direction, Math.hypot(...direction), box) !== null;
  }
  // The same check for a box square to the axes, by far the most common, many times faster.
  let near = 0, far = 1;
  for (let axis = 0; axis < 3; axis += 1) {
    const from = eye[axis]!, along = at[axis]! - from;
    if (along === 0) {
      if (from < min[axis]! || from > max[axis]!) return false;
      continue;
    }
    const a = (min[axis]! - from) / along, b = (max[axis]! - from) / along;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return false;
  }
  return true;
}

/** One end of a car's path, watched for by any number of eyes. */
function watched(car: ActorBox, solids: readonly ColliderBox[]) {
  const blockers = [...rowsOf(solids), ...solids].map(blockerOf);
  /** A part of the car; neighbouring eyes are nearly always blocked by the same solid, so `last` goes first. */
  interface Piece { readonly corners: readonly Vec3Data[]; readonly halves: readonly Piece[]; last: Blocker }
  /**
   * Whether one solid alone hides the piece from everywhere between the eyes: what a convex solid
   * hides from an eye is convex, and so is where it hides a point from, so the corners settle it.
   */
  const hides = (blocker: Blocker, eyes: readonly Vec3Data[], { corners }: Piece): boolean =>
    eyes.every((eye) => corners.every((at) => blocks(blocker, eye, at)));
  const hiddenByOne = (among: readonly Blocker[], eyes: readonly Vec3Data[], piece: Piece): boolean => {
    if (hides(piece.last, eyes, piece)) return true;
    const one = among.find((blocker) => hides(blocker, eyes, piece));
    if (one !== undefined) piece.last = one;
    return one !== undefined;
  };
  const cornersOf = (cell: Cell) => cell[0].flatMap((x) => cell[1].flatMap((y) => cell[2]
    .map((z) => toBoxWorld(car, [x, y, z]))));

  /** The car halved again and again, until its pieces' corners are no further apart than the step. */
  const pieceOf = (cell: Cell): Piece => {
    const sizes = cell.map(([min, max]) => max - min);
    const longest = sizes.indexOf(Math.max(...sizes));
    const [min, max] = cell[longest]!;
    const middle = (min + max) / 2;
    return {
      corners: cornersOf(cell),
      last: blockers[0]!,
      halves: max - min <= SURFACE_STEP_M ? [] : [[min, middle], [middle, max]].map((half) =>
        pieceOf(cell.map((range, axis) => (axis === longest ? half : range)) as unknown as Cell)),
    };
  };
  const [halfX, halfY, halfZ] = car.halfExtentsM;
  // From 1 cm up: where the car touches the floor, the floor itself would seem to hide it.
  const whole = pieceOf([[-halfX, halfX], [0.01 - halfY, halfY], [-halfZ, halfZ]]);
  const { min, max } = blockerOf({ ...car, kind: 'obstacle' });

  /** Whether a point of the piece shows; what one solid hides needs no closer look. */
  const shows = (among: readonly Blocker[], eye: Vec3Data, piece: Piece): boolean =>
    !hiddenByOne(among, [eye], piece)
      && (piece.corners.some((at) => !among.some((blocker) => blocks(blocker, eye, at)))
        || piece.halves.some((half) => shows(among, eye, half)));
  /** Whether the solids that hid the pieces from the last eye hide them from this one too. */
  const hiddenAsBefore = (eye: Vec3Data, piece: Piece): boolean => hides(piece.last, [eye], piece)
    || (piece.halves.length > 0 && piece.halves.every((half) => hiddenAsBefore(eye, half)));
  return {
    hiddenFromAll: (eyes: readonly Vec3Data[]) => hiddenByOne(blockers, eyes, whole),
    seenFrom: (eye: Vec3Data) => {
      if (hiddenAsBefore(eye, whole)) return false;
      // Only solids between the eye and the car matter.
      const between = blockers.filter((blocker) => [0, 1, 2].every((axis) =>
        blocker.min[axis]! <= Math.max(eye[axis]!, max[axis]!)
        && blocker.max[axis]! >= Math.min(eye[axis]!, min[axis]!)));
      return shows(between, eye, whole);
    },
  };
}

/**
 * First eye that sees any part of a car standing at path distance 0 or at its end; null when
 * hidden. Eyes are a driver's over each place and, unless `chase` is false, the chase camera's.
 */
export function firstSightOfEnds(layout: MapLayout, actor: ActorDefinition,
  places: ReturnType<typeof reachablePlaces>, options: { readonly chase?: boolean } = {}):
  { readonly eye: Vec3Data; readonly end: 'start' | 'finish' } | null {
  const blockers = sightBlockers(layout);
  const ends = (['start', 'finish'] as const).map((end) =>
    ({ end, ...watched(boxAt(actor, end), blockers) }));
  const chaseEyesAt = chaseEyes(layout);
  const onGround = groundOf(layout);
  // Chase eyes of neighbouring places fall together: one is enough for each of these little spaces.
  const looked = new Set<string>();
  const isNew = ([x, y, z]: Vec3Data): boolean => {
    const space = `${Math.round(x * 2)},${Math.round(y * 10)},${Math.round(z * 2)}`;
    return !looked.has(space) && looked.add(space) !== undefined;
  };
  for (const place of places) {
    const { x, y, z } = place;
    // Round every eye there can be at this place.
    const reachM = options.chase === false ? 0 : CHASE_REACH_M;
    // The chase camera goes under y = 0 only past the ground's edge (see `chaseEyes`).
    const allOnGround = onGround(Math.abs(x) + reachM, Math.abs(z) + reachM);
    const lowestM = y + COM_HEIGHT_M - reachM;
    const [low, high] = reachM === 0 ? [y + EYE_HEIGHTS_M[0], y + EYE_HEIGHTS_M.at(-1)!]
      : [allOnGround ? Math.max(0, lowestM) : lowestM, y + COM_HEIGHT_M + reachM];
    const around = [x - reachM, x + reachM].flatMap((atX) => [low, high].flatMap((atY) =>
      [z - reachM, z + reachM].map((atZ): Vec3Data => [atX, atY, atZ])));
    const open = ends.filter(({ hiddenFromAll }) => !hiddenFromAll(around));
    if (open.length === 0) continue;
    const eyes = EYE_HEIGHTS_M.map((heightM): Vec3Data => [x, y + heightM, z]);
    if (options.chase !== false) eyes.push(...chaseEyesAt(place).filter(isNew));
    for (const eye of eyes) {
      const seen = open.find(({ seenFrom }) => seenFrom(eye));
      if (seen !== undefined) return { eye, end: seen.end };
    }
  }
  return null;
}
