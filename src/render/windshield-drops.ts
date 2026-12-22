import { windshieldHalfWidthM, type WindshieldSpec, type WiperBladeSpec } from '../vehicle/asset-contract';

/** One raindrop on the windshield, in the plane coordinates of `WindshieldSpec`. */
export interface Drop {
  readonly xM: number;
  readonly yM: number;
  readonly radiusM: number;
}

/** `phase` is in [0, 1): 0 is parked; one cycle (up stroke, then return) lasts `WIPER_CYCLE_S`. */
export interface WiperState {
  readonly phase: number;
  readonly on: boolean;
}

export interface DropsState {
  /** The same array while nothing lands or is wiped, so a renderer can skip unchanged drops. */
  readonly drops: readonly Drop[];
  readonly wiper: WiperState;
  /** Fractional drops owed from earlier steps. */
  readonly carry: number;
}

const DROPS_PER_RAIN_PER_S = 12;
export const MAX_DROPS = 150;
/** How long rain at strength 1 takes to fill the glass; the body beads keep the same pace. */
export const FILL_S = MAX_DROPS / DROPS_PER_RAIN_PER_S;
const EPSILON = 1e-9;
export const WIPER_CYCLE_S = 1;

function landDrop(glass: WindshieldSpec, random: () => number): Drop {
  const yM = random() * glass.heightM;
  const xM = (2 * random() - 1) * windshieldHalfWidthM(glass, yM);
  return { xM, yM, radiusM: 0.002 + random() * 0.004 };
}

export function emptyDrops(phase = 0): DropsState {
  return { drops: [], wiper: { phase, on: false }, carry: 0 };
}

export function fullDrops(glass: WindshieldSpec, random: () => number, phase = 0): DropsState {
  return { ...emptyDrops(phase), drops: Array.from({ length: MAX_DROPS }, () => landDrop(glass, random)) };
}

/** Arm rotation from its rest pose: 0 parked, `sweepRad` at mid-cycle. */
export function wiperAngleRad(phase: number, sweepRad: number): number {
  return ((1 - Math.cos(2 * Math.PI * phase)) / 2) * sweepRad;
}

/** Drops build up with rain strength; the blades remove the drops they sweep over. */
export function stepDrops(state: DropsState, dtS: number, rain: number, wipers: boolean,
  random: () => number, glass: WindshieldSpec): DropsState {
  let { drops, carry } = state;
  if (rain > 0) {
    carry += rain * DROPS_PER_RAIN_PER_S * dtS;
    const whole = Math.floor(carry + EPSILON);
    carry -= whole;
    const landing = Math.min(whole, MAX_DROPS - drops.length);
    if (landing > 0) drops = [...drops, ...Array.from({ length: landing }, () => landDrop(glass, random))];
  } else carry = 0;
  const start = state.wiper.phase;
  let phase = start;
  if ((wipers || start > 0) && dtS > 0) {
    const next = start + dtS / WIPER_CYCLE_S;
    // Angle range the blade passed this step; the return stroke retraces the up stroke.
    const crossed = next >= 1 - EPSILON;
    const end = crossed ? 1 : next;
    const from = wiperAngleRad(start, glass.sweepRad);
    const to = wiperAngleRad(end, glass.sweepRad);
    const lo = glass.restRad + (crossed ? 0 : Math.min(from, to));
    const hi = glass.restRad + (start < 0.5 && end > 0.5 ? glass.sweepRad : Math.max(from, to));
    const left = drops.filter((drop) => !glass.blades.some((blade) => swept(glass, blade, drop, lo, hi)));
    if (left.length < drops.length) drops = left;
    phase = crossed ? 0 : next;
  }
  return { drops, wiper: { phase, on: wipers }, carry };
}

function swept(glass: WindshieldSpec, blade: WiperBladeSpec, drop: Drop, lo: number, hi: number): boolean {
  const dx = drop.xM - blade.pivotXM;
  const dy = drop.yM - glass.pivotYM;
  if (Math.hypot(dx, dy) > blade.lengthM) return false;
  const angle = Math.atan2(dy, dx);
  return angle >= lo - EPSILON && angle <= hi + EPSILON;
}
