import type { GroundPoint, Vec3Data } from '../contracts';
import type { DriveKind } from './maps/layout';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/** What the map models say about their lamps (#200), in the extras of a node `Lamps`. */

/** Each kind throws light in its own shape (`src/render/lamp-light.ts`). */
export type LampKind = 'street' | 'roof' | 'globe' | 'wall' | 'stall' | 'tube';

export interface Lamp {
  readonly kind: LampKind;
  /** The middle of its shining face. */
  readonly at: Vec3Data;
  /** Level, one metre long: along the road or the tube, or straight out of the wall. */
  readonly dir: GroundPoint;
  /** Lamps on a wall: how far `at` is from it. */
  readonly outM?: number;
  /** Hangs there in that mode alone. */
  readonly only?: DriveKind;
}

/** What the parts of a shining mesh go on and off with, in the order they lie in it. */
export const SWITCHES = ['always', 'lamps', 'shops', 'windows'] as const;

/** The extras of the node `Lamps`. */
export interface LampList {
  readonly lamps: readonly Lamp[];
  /** The mesh of all that shines and how many corners of it each of `SWITCHES` has. None: all of it always shines. */
  readonly shining?: string;
  readonly shines?: readonly number[];
}
