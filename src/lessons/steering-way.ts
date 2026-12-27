import type { OrientedRegion, VehicleProfile } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { toRegion } from './region';

/**
 * The way from where a car stands to a line along the bay, in moves with a stop between them (#140): turn the
 * wheel and roll, roll straight, turn parallel, roll on. Seen from the bay: x to its right, z to its back.
 */

export type Gear = 'D' | 'R';
/** The middle of the rear axle, and how far the car is turned to the left. */
export interface Place { readonly x: number; readonly z: number; readonly leftRad: number }

export interface Move {
  readonly gear: Gear;
  /** The part of full lock the wheel is held at, 1 to the right. */
  readonly lock: number;
  readonly lightly: boolean;
  readonly metres: number;
  /** Where the car is turned to at its end. */
  readonly leftRad: number;
}

interface Rect { readonly left: number; readonly right: number; readonly front: number; readonly back: number }

/** What the car has to stay clear of, and inside of. */
export interface Surroundings {
  readonly blocks: readonly Rect[];
  readonly bounds: Rect;
  /** No corner of the body goes further right than this: the kerb. */
  readonly kerbX: number;
  /** The middle of the car (as `BodyPose` counts it) stays between these. */
  readonly roomZ: readonly [front: number, back: number];
}

export interface Goal {
  readonly x: number;
  /** Close enough to it, there: */
  readonly toleranceM: number;
  readonly atZ: number;
  /** A car this straight needs no turn. */
  readonly straightRad: number;
  /** Where the middle of the car may end up. */
  readonly z: readonly [front: number, back: number];
  /** Whether a car on its way along the line from here is really on it. */
  readonly fits: (place: Place) => boolean;
}

/** What this learner does. */
export interface Hands {
  /** The least they roll in each gear before the brake is on. */
  readonly leastM: Readonly<Record<Gear, number>>;
  /** How much further than expected they may roll: nobody is late by the same time twice. */
  readonly lateM: Readonly<Record<Gear, number>>;
  /** The parts of full lock they turn the wheel to for "all the way" and for "lightly". */
  readonly full: number;
  readonly light: number;
}

/** A move that was asked for before, and where. */
export interface Tried { readonly from: Place; readonly move: Move }

const deg = Math.PI / 180;
const STEEPEST_RAD = 35 * deg;
/** What is kept free on all sides, and beyond the end of every move; with less, a way costs more. */
interface Margin { readonly clearM: number; readonly overrunM: Readonly<Record<Gear, number>> }
const wide = ({ lateM: { D, R } }: Hands): Margin => ({ clearM: 0.25, overrunM: { D: Math.max(0.3, D), R: Math.max(0.25, R) } });
const TIGHT: Margin = { clearM: 0.1, overrunM: { D: 0.2, R: 0.2 } };
const TIGHTEST: Margin = { clearM: 0.02, overrunM: { D: 0.1, R: 0.1 } };
const TIGHT_COST = 2;
/** A learner who misses the cue to stop is told again, and needs this much. A move without it costs this many more. */
const MISSED: Margin = { clearM: 0.05, overrunM: { D: 2.1, R: 1.4 } };
const RISK = 1.5;
/** So does the same move again from the same place: it did not help, or the car would not be there. */
const AGAIN = 3;

const again = (tried: readonly Tried[], at: Place, move: Move) => tried.filter(({ from, move: { gear, lock } }) =>
  gear === move.gear && Math.sign(lock) === Math.sign(move.lock)
  && Math.hypot(from.x - at.x, from.z - at.z) < 0.5 && Math.abs(from.leftRad - at.leftRad) < 5 * deg).length;

const turnsPerM = (profile: VehicleProfile, lock: number) =>
  Math.tan(lock * profile.steeringWheelLockRad / profile.steeringRatio) / profile.wheelbaseM;
const way = (gear: Gear) => gear === 'D' ? 1 : -1;

export function rectIn(region: OrientedRegion, box: Pick<ColliderBox, 'centerM' | 'halfExtentsM' | 'yawRad'>): Rect {
  const [x, z] = toRegion(box.centerM, region);
  const cos = Math.abs(Math.cos(box.yawRad - region.headingRad)), sin = Math.abs(Math.sin(box.yawRad - region.headingRad));
  const [width, , length] = box.halfExtentsM;
  const across = cos * width + sin * length, along = sin * width + cos * length;
  return { left: x - across, right: x + across, front: z - along, back: z + along };
}

/** Where the car is after rolling on with the wheel held. */
export function rolled(profile: VehicleProfile, { x, z, leftRad }: Place, gear: Gear, lock: number, metres: number): Place {
  const s = way(gear) * metres, perM = -turnsPerM(profile, lock);
  if (Math.abs(perM * s) < 1e-6) return { x: x - Math.sin(leftRad) * s, z: z - Math.cos(leftRad) * s, leftRad };
  const to = leftRad + perM * s;
  return { x: x + (Math.cos(to) - Math.cos(leftRad)) / perM, z: z - (Math.sin(to) - Math.sin(leftRad)) / perM, leftRad: to };
}

/** How far the car is from the nearest thing it must not touch; negative when it is not clear. */
function isClear(profile: VehicleProfile, around: Surroundings, { x, z, leftRad }: Place, clearM: number): boolean {
  const cos = Math.cos(leftRad), sin = Math.sin(leftRad);
  const middleZ = z - cos * profile.frontWeightFraction * profile.wheelbaseM;
  if (middleZ < around.roomZ[0] || middleZ > around.roomZ[1]) return false;
  const noseM = profile.wheelbaseM + profile.frontOverhangM, tailM = -profile.rearOverhangM;
  const at = (aheadM: number, rightM: number) => [x - sin * aheadM + cos * rightM, z - cos * aheadM - sin * rightM] as const;
  const half = profile.mirrorWidthM / 2, body = profile.bodySizeM[0] / 2;
  const { bounds } = around;
  for (const aheadM of [tailM, noseM]) {
    for (const side of [-1, 1]) {
      const [cornerX, cornerZ] = at(aheadM, side * half);
      if (cornerX < bounds.left + clearM || cornerX > bounds.right - clearM) return false;
      if (cornerZ < bounds.front + clearM || cornerZ > bounds.back - clearM) return false;
      if (at(aheadM, side * body)[0] > around.kerbX) return false;
    }
  }
  return around.blocks.every((block) => {
    const left = block.left - clearM, right = block.right + clearM, front = block.front - clearM, back = block.back + clearM;
    for (let part = 0; part <= 6; part++) {
      for (const side of [-1, 0, 1]) {
        const [px, pz] = at(tailM + (noseM - tailM) * part / 6, side * half);
        if (px > left && px < right && pz > front && pz < back) return false;
      }
    }
    // A corner of the block between two of those points.
    return ([[left, front], [left, back], [right, front], [right, back]] as const).every(([bx, bz]) => {
      const dx = bx - x, dz = bz - z;
      const aheadM = -sin * dx - cos * dz, rightM = cos * dx - sin * dz;
      return aheadM <= tailM || aheadM >= noseM || Math.abs(rightM) >= half;
    });
  });
}

function isClearWay(profile: VehicleProfile, around: Surroundings, from: Place, moves: readonly Move[], { clearM, overrunM }: Margin): boolean {
  let place = from;
  for (const { gear, lock, metres } of moves) {
    const farM = metres + overrunM[gear], parts = Math.max(2, Math.ceil(farM / 0.4));
    for (let part = 1; part <= parts; part++) {
      if (!isClear(profile, around, rolled(profile, place, gear, lock, farM * part / parts), clearM)) return false;
    }
    place = rolled(profile, place, gear, lock, metres);
  }
  return true;
}

/** Is there room to roll on this far with the wheel where it is? */
export function roomAhead(
  profile: VehicleProfile, surroundings: Surroundings, from: Place, gear: Gear, lock: number, metres: number,
): boolean {
  return isClear(profile, widened(profile, surroundings, from), rolled(profile, from, gear, lock, metres), TIGHTEST.clearM);
}

/** The cost is about the number of moves. */
export interface Way { readonly moves: readonly Move[]; readonly cost: number }

/** Every move takes the learner two cues, a gear change one more. */
function costOf(moves: readonly Move[], gear: Gear, offM: number, goal: Goal): number {
  let cost = 0.6 * Math.abs(offM) / goal.toleranceM, before = gear;
  for (const move of moves) {
    cost += 1 + 0.12 * move.metres + (move.gear === before ? 0 : 0.6) + (move.lightly ? 0.1 : 0);
    before = move.gear;
  }
  return cost;
}

/** Turn to a slant, roll straight, turn parallel, roll on along the line: whatever of these it takes. */
function waysTo(profile: VehicleProfile, from: Place, goal: Goal, hands: Hands, gearNow: Gear, stepRad: number, before: readonly Move[]): Way[] {
  const { leastM: least } = hands, locks = [hands.full, hands.light];
  const found: Way[] = [];
  const turns: { move: Move | null; to: Place }[] = [{ move: null, to: from }];
  for (let slant = -STEEPEST_RAD; slant <= STEEPEST_RAD + 1e-9; slant += stepRad) {
    for (const gear of ['D', 'R'] as const) {
      for (const part of locks) {
        const byRad = slant - from.leftRad;
        const lock = -Math.sign(byRad) * way(gear) * part;
        const metres = Math.abs(byRad / turnsPerM(profile, lock));
        if (lock === 0 || metres < least[gear] || metres > 6) continue;
        turns.push({ move: { gear, lock, lightly: part === hands.light, metres, leftRad: slant }, to: rolled(profile, from, gear, lock, metres) });
      }
    }
  }
  const comToAxleM = profile.frontWeightFraction * profile.wheelbaseM;
  const finish = (moves: readonly Move[], at: Place, offM: number) => {
    const z = at.z - comToAxleM * Math.cos(at.leftRad);
    if (z >= goal.z[0] && z <= goal.z[1]) { found.push({ moves, cost: costOf(moves, gearNow, offM, goal) }); return; }
    const gear: Gear = z > goal.z[1] ? 'D' : 'R';
    const nearM = gear === 'D' ? z - goal.z[1] : goal.z[0] - z, farM = gear === 'D' ? z - goal.z[0] : goal.z[1] - z;
    const metres = Math.max(least[gear], Math.min(nearM + 0.3, farM));
    if (metres > farM) return;
    const all = [...moves, { gear, lock: 0, lightly: false, metres, leftRad: at.leftRad }];
    found.push({ moves: all, cost: costOf(all, gearNow, offM, goal) });
  };
  for (const { move, to } of turns) {
    const first = move ? [...before, move] : before;
    if (Math.abs(to.leftRad) <= goal.straightRad) {
      const offM = goal.x - to.x + Math.tan(to.leftRad) * (to.z - comToAxleM - goal.atZ);
      if (Math.abs(offM) <= goal.toleranceM) finish(first, to, offM);
      continue;
    }
    for (const gear of ['D', 'R'] as const) {
      for (const part of locks) {
        const lock = Math.sign(to.leftRad) * way(gear) * part;
        const metres = Math.abs(to.leftRad / turnsPerM(profile, lock));
        if (metres < least[gear]) continue;
        const last: Move = { gear, lock, lightly: part === hands.light, metres, leftRad: 0 };
        const asideM = rolled(profile, to, gear, lock, metres).x - to.x;
        const offM = goal.x - to.x - asideM;
        if (Math.abs(offM) <= goal.toleranceM) finish([...first, last], rolled(profile, to, gear, lock, metres), offM);
        // The straight piece between the turns takes the car the rest of the way across.
        const s = -offM / Math.sin(to.leftRad), across: Gear = s > 0 ? 'D' : 'R';
        if (Math.abs(s) < least[across] || Math.abs(s) > 9) continue;
        const middle = rolled(profile, to, across, 0, Math.abs(s));
        finish([...first, { gear: across, lock: 0, lightly: false, metres: Math.abs(s), leftRad: to.leftRad }, last],
          rolled(profile, middle, gear, lock, metres), 0);
      }
    }
  }
  return found;
}

/** A car that is already past a limit may stay there while it gets away from it. */
function widened(profile: VehicleProfile, around: Surroundings, { x, z, leftRad }: Place): Surroundings {
  const cos = Math.cos(leftRad), sin = Math.sin(leftRad), body = profile.bodySizeM[0] / 2;
  const middleZ = z - cos * profile.frontWeightFraction * profile.wheelbaseM;
  const corners = [-profile.rearOverhangM, profile.wheelbaseM + profile.frontOverhangM].map((aheadM) => x - sin * aheadM + cos * body);
  return {
    ...around, kerbX: Math.max(around.kerbX, ...corners.map((right) => right + 0.02)),
    roomZ: [Math.min(around.roomZ[0], middleZ - 0.02), Math.max(around.roomZ[1], middleZ + 0.02)],
  };
}

/** The cheapest of these that is clear, counting what it risks. */
function cheapest(profile: VehicleProfile, around: Surroundings, from: Place, goal: Goal, ways: readonly Way[], hands: Hands, least: Margin, tried: readonly Tried[]): Way | null {
  const plenty = wide(hands);
  let best: Way | null = null;
  for (const { moves, cost } of [...ways].sort((a, b) => a.cost - b.cost)) {
    if (best && cost >= best.cost) break;
    if (!isClearWay(profile, around, from, moves, least)) continue;
    let risky = isClearWay(profile, around, from, moves, plenty) ? 0 : TIGHT_COST / RISK, place = from;
    for (const move of moves) {
      if (!isClearWay(profile, around, place, [move], MISSED)) risky += 1;
      place = rolled(profile, place, move.gear, move.lock, move.metres);
    }
    if (!goal.fits(place)) continue;
    const all = cost + RISK * risky + (moves.length > 0 ? AGAIN * again(tried, from, moves[0]) : 0);
    if (!best || all < best.cost) best = { moves, cost: all };
  }
  return best;
}

/** The cheapest clear way to the goal, or null. One without moves means the car is there. */
export function wayTo(
  profile: VehicleProfile, surroundings: Surroundings, from: Place, goal: Goal, hands: Hands, gear: Gear, tried: readonly Tried[],
): Way | null {
  const around = widened(profile, surroundings, from);
  return cheapest(profile, around, from, goal, waysTo(profile, from, goal, hands, gear, 2.5 * deg, []), hands, TIGHT, tried);
}

/** For a car with no such way from where it stands: the one move after which there is one, or that leaves it straightest. */
export function wayOut(
  profile: VehicleProfile, surroundings: Surroundings, from: Place, goals: readonly Goal[], hands: Hands, gear: Gear, tried: readonly Tried[],
): Move | null {
  const around = widened(profile, surroundings, from);
  const firsts = (['D', 'R'] as const).flatMap((into) => [0, hands.full, -hands.full, hands.light, -hands.light].flatMap((lock) =>
    [0, 0.8, 1.8, 3].map((moreM): Move => {
      const metres = Math.max(hands.leastM[into], 0.3) + moreM;
      return { gear: into, lock, lightly: Math.abs(lock) === hands.light, metres, leftRad: rolled(profile, from, into, lock, metres).leftRad };
    })));
  for (const margin of [TIGHT, TIGHTEST]) {
    const clear = firsts.filter((move) => isClearWay(profile, around, from, [move], margin));
    for (const goal of goals) {
      const ways = clear.flatMap((move) =>
        waysTo(profile, rolled(profile, from, move.gear, move.lock, move.metres), goal, hands, gear, 5 * deg, [move]));
      const best = cheapest(profile, around, from, goal, ways, hands, margin, tried);
      if (best) return best.moves[0];
    }
    if (clear.length > 0) return clear.reduce((a, b) => Math.abs(b.leftRad) < Math.abs(a.leftRad) - 1e-6 ? b : a);
  }
  return null;
}
