// Types for TypeScript tests that build GLBs in memory (tools/generate-assets.mjs).
export const EXTERIOR_LAMPS_DEFAULT: boolean;
export const DRIVER_SEAT_DEFAULT: boolean;
export const SHIFTER_DEFAULT: boolean;
export const TELLTALES_DEFAULT: boolean;
export const SECONDARY_DEFAULT: boolean;
export const WIPER_ARMS_DEFAULT: boolean;
/** Layout maps buildable before developer approval; not generated or checked by default. */
export const CANDIDATE_ENVIRONMENT_IDS: readonly string[];

export interface BuildGlbOptions {
  /** Author the exterior lit-lamp nodes (vehicles only). */
  readonly lamps?: boolean;
  /** Author the movable `DriverSeat` node (vehicles only). */
  readonly driverSeat?: boolean;
  /** Author the gated-shifter cockpit parts: `ShifterPivot`, `GearLamp*`, short console levers (vehicles only). */
  readonly shifter?: boolean;
  /** Author the `HeadlightLamp`/`WiperLamp` cluster telltales (vehicles only; issue #64). */
  readonly telltales?: boolean;
  /** Author the `SeatbeltLamp`/`HazardLamp` cluster lamps (vehicles only; issue #96 candidate). */
  readonly secondary?: boolean;
  /** Author the `WiperArmLeft`/`WiperArmRight` nodes (vehicles only; issue #118 candidate). */
  readonly wiperArms?: boolean;
}

export function buildGlb(
  assetId: 'sedan' | 'cuv' | 'roadside' | 'garage' | 'alley' | 'two-way' | 'park', options?: BuildGlbOptions,
): Uint8Array;

export function writeAssets(
  outputRoot: string, assetIds?: readonly string[], options?: BuildGlbOptions,
): void;
