import type { ActorKind, GroundPoint } from '../contracts';
import { vertexTurnRad } from './npc-speed';

// How sharply actors turn (#163). A route is a line of straight pieces; the actor rounds each joint of it off.

/**
 * The tightest curve a car's middle takes on its own: about the turning circle of a small car, 11 m from
 * kerb to kerb. Routes with tighter corners (the alley's) say so point by point.
 */
export const CAR_TURN_RADIUS_M = 5.5;
/** Joints of a car's route are rounded this wide where the pieces beside them are long enough. */
const CAR_JOINT_RADIUS_M = 8;
/** However small the turn, a car takes it over this far either side of the joint. */
const CAR_JOINT_MIN_M = 0.5;

/** A walker turns no faster than this, on the spot or walking: half a turn takes a second. */
export const WALKER_TURN_RAD_S = Math.PI;
/** A walker rounds a square corner from this far before it to this far past it. */
const WALKER_CORNER_M = 0.45;
/** The same beside whatever it steps aside for, where it needs the room. */
const WALKER_TIGHT_CORNER_M = 0.15;
const WALKER_JOINT_MIN_M = 0.05;

/** Turns smaller than this are no turns. */
const STRAIGHT_RAD = 1e-9;
/** Pieces shorter than this have no direction to speak of. */
const POINT_M = 1e-6;

/** How far either side of a joint that turns by turnRad the actor may start and end its turn. */
export function jointReachM(kind: ActorKind, turnRad: number, tight = false): number {
  const half = Math.tan(Math.min(Math.abs(turnRad), Math.PI * 0.9) / 2);
  return kind === 'car' ? Math.max(CAR_JOINT_MIN_M, CAR_JOINT_RADIUS_M * half)
    : Math.max(WALKER_JOINT_MIN_M, (tight ? WALKER_TIGHT_CORNER_M : WALKER_CORNER_M) * half);
}

/**
 * How far either side of each point the turn there reaches: at most reachM(turn, point), and never into the
 * next point's. Two joints share the piece between them by how much each turns, so the even steps of an
 * arc turn evenly all the way. With `closed` (last point = first) the seam is a joint like the others.
 */
export function jointReaches(points: readonly GroundPoint[], cumulativeM: readonly number[], closed: boolean,
  reachM: (turnRad: number, index: number) => number): Float64Array {
  const last = points.length - 1;
  const reaches = new Float64Array(points.length);
  const turns = new Float64Array(points.length);
  const pieceM = (i: number) => cumulativeM[i + 1] - cumulativeM[i];
  for (let i = 1; i < last; i += 1) {
    if (pieceM(i - 1) > POINT_M && pieceM(i) > POINT_M) turns[i] = Math.abs(vertexTurnRad(points, i));
  }
  if (closed) {
    turns[0] = turns[last] = Math.abs(vertexTurnRad([points[last - 1], points[0], points[1]], 1));
  }
  const share = (i: number, towards: number) => turns[i] + turns[towards] === 0 ? 0
    : pieceM(Math.min(i, towards)) * turns[i] / (turns[i] + turns[towards]);
  const before = (i: number) => (i === 0 ? last - 1 : i - 1), after = (i: number) => (i === last ? 1 : i + 1);
  /** `closed` only: point 0 is the last one too. */
  const pieceShare = (i: number) => {
    const back = i === 0 ? last : i, on = i === last ? 0 : i;
    return Math.min(share(back, before(i)), share(on, after(i)));
  };
  for (let i = closed ? 0 : 1; i <= (closed ? last : last - 1); i += 1) {
    if (turns[i] > STRAIGHT_RAD) reaches[i] = Math.min(reachM(turns[i], i), pieceShare(i));
  }
  // What one joint leaves of a piece the other may use.
  for (let i = 1; i < last; i += 1) {
    if (turns[i] <= STRAIGHT_RAD) continue;
    reaches[i] = Math.max(0, Math.min(reachM(turns[i], i), pieceM(i - 1) - reaches[i - 1], pieceM(i) - reaches[i + 1]));
  }
  return reaches;
}

/**
 * How far from here, and from the far end, a car changing lanes by lateralM over lengthM makes its two
 * turns, each on a circle of CAR_TURN_RADIUS_M: the joints of the straight line between them.
 */
export function laneChangeJointM(lateralM: number, lengthM: number): number {
  let low = 0, high = 0.3 * lengthM;
  for (let i = 0; i < 40; i += 1) {
    const jointM = (low + high) / 2;
    const turnRad = Math.atan2(Math.abs(lateralM), lengthM - 2 * jointM);
    if (jointM < CAR_TURN_RADIUS_M * Math.tan(turnRad / 2)) low = jointM;
    else high = jointM;
  }
  return high;
}

/** The shortest way along the road in which a car can move lateralM aside: two turns, one after the other. */
export function shortestLaneChangeM(lateralM: number): number {
  const asideM = Math.abs(lateralM);
  return Math.sqrt(Math.max(0, 4 * asideM * CAR_TURN_RADIUS_M - asideM * asideM));
}
