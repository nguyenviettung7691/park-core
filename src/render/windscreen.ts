/** One raindrop; x and y are fractions of the windscreen from its top left, radius in CSS pixels. */
export interface Drop {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

/** `phase` is in [0, 1): 0 is parked; one cycle (up stroke, then return) lasts `WIPER_CYCLE_S`. */
export interface WiperState {
  readonly phase: number;
  readonly on: boolean;
}

export interface DropsState {
  readonly drops: readonly Drop[];
  readonly wiper: WiperState;
  /** Fractional drops owed from earlier steps. */
  readonly carry?: number;
}

/** A wiper blade: pivot and length in glass fractions, pivot below the bottom edge. */
export interface WiperBlade {
  readonly pivotX: number;
  readonly pivotY: number;
  readonly length: number;
}

const DROPS_PER_RAIN_PER_S = 12;
export const MAX_DROPS = 150;
const EPSILON = 1e-9;
export const WIPER_CYCLE_S = 1;
/** Tandem blades (both sweep the same way); together their sweep covers the whole glass. */
export const WIPER_BLADES: readonly WiperBlade[] = [
  { pivotX: 0.28, pivotY: 1.08, length: 1.2 },
  { pivotX: 0.72, pivotY: 1.08, length: 1.2 },
];
const MAX_SWEEP_RAD = Math.PI;

export function emptyDrops(): DropsState {
  return { drops: [], wiper: { phase: 0, on: false }, carry: 0 };
}

/** Blade angle above the +x axis: 0 parked (off the glass), largest at mid-cycle. */
export function wiperAngleRad(phase: number): number {
  return ((1 - Math.cos(2 * Math.PI * phase)) / 2) * MAX_SWEEP_RAD;
}

export function bladeTip(blade: WiperBlade, angleRad: number): [x: number, y: number] {
  return [blade.pivotX + blade.length * Math.cos(angleRad), blade.pivotY - blade.length * Math.sin(angleRad)];
}

/** Drops build up with rain strength; the blades remove the drops they sweep over. */
export function stepDrops(
  state: DropsState, dtS: number, rain: number, wipers: boolean, random: () => number,
): DropsState {
  let drops = state.drops;
  let carry = state.carry ?? 0;
  if (rain > 0) {
    carry += rain * DROPS_PER_RAIN_PER_S * dtS;
    const whole = Math.floor(carry + EPSILON);
    carry -= whole;
    const room = Math.max(0, MAX_DROPS - drops.length);
    const added: Drop[] = [];
    for (let i = 0; i < Math.min(whole, room); i++) {
      added.push({ x: random(), y: random(), radiusPx: 1.5 + random() * 3 });
    }
    if (added.length > 0) drops = [...drops, ...added];
  } else carry = 0;
  const start = state.wiper.phase;
  let phase = start;
  if ((wipers || start > 0) && dtS > 0) {
    phase = start + dtS / WIPER_CYCLE_S;
    // Angle range the blade passed this step; the return stroke retraces the up stroke.
    const crossed = phase >= 1 - EPSILON;
    const end = crossed ? 1 : phase;
    let lo = Math.min(wiperAngleRad(start), wiperAngleRad(end));
    let hi = Math.max(wiperAngleRad(start), wiperAngleRad(end));
    if (start < 0.5 && end > 0.5) hi = MAX_SWEEP_RAD;
    if (crossed) lo = 0;
    drops = drops.filter((drop) => !WIPER_BLADES.some((blade) => swept(blade, drop, lo, hi)));
    phase = crossed ? 0 : phase;
  }
  return { drops, wiper: { phase, on: wipers }, carry };
}

function swept(blade: WiperBlade, drop: Drop, lo: number, hi: number): boolean {
  const dx = drop.x - blade.pivotX;
  const dy = blade.pivotY - drop.y;
  if (Math.hypot(dx, dy) > blade.length) return false;
  const angle = Math.atan2(dy, dx);
  return angle >= lo - EPSILON && angle <= hi + EPSILON;
}

/** The part of a blade that lies on the glass, as [x, y] ends in glass fractions; null when none does. */
export function clipBlade(
  blade: WiperBlade, angleRad: number,
): readonly [readonly [number, number], readonly [number, number]] | null {
  const [tipX, tipY] = bladeTip(blade, angleRad);
  const dx = tipX - blade.pivotX;
  const dy = tipY - blade.pivotY;
  let start = 0;
  let end = 1;
  // Each edge as p * t <= q along the blade (Liang-Barsky).
  for (const [p, q] of [
    [-dx, blade.pivotX], [dx, 1 - blade.pivotX], [-dy, blade.pivotY], [dy, 1 - blade.pivotY],
  ] as const) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) start = Math.max(start, q / p);
    else end = Math.min(end, q / p);
  }
  if (start >= end) return null;
  return [
    [blade.pivotX + dx * start, blade.pivotY + dy * start],
    [blade.pivotX + dx * end, blade.pivotY + dy * end],
  ];
}
