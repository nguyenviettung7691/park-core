/** Seconds between wiper sweep starts (one stroke each way). */
export const WIPER_HALF_PERIOD_S = 0.7;
const WHIRR_DEADBAND_RADPS = 0.02;
/** Steering rate that gives the full whirr. */
const WHIRR_FULL_RADPS = 2;

export interface WiperClock { nextS: number }

export function createWiperClock(): WiperClock {
  return { nextS: -Infinity };
}

/** True when a sweep should start now; switching off resets so the next on sweeps at once. */
export function wiperSweepDue(clock: WiperClock, timeS: number, on: boolean): boolean {
  if (!on) {
    clock.nextS = -Infinity;
    return false;
  }
  if (!(timeS >= clock.nextS)) return false;
  clock.nextS = timeS + WIPER_HALF_PERIOD_S;
  return true;
}

/** Whirr level 0..1 from the steering rate; silent with ignition off or bad input. */
export function steeringWhirrLevel(rateRadps: number, ignition: boolean): number {
  if (!ignition || !Number.isFinite(rateRadps)) return 0;
  const magnitude = Math.abs(rateRadps);
  if (magnitude < WHIRR_DEADBAND_RADPS) return 0;
  return Math.min(1, magnitude / WHIRR_FULL_RADPS);
}
