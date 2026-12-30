import type { EnvironmentId, GroundPoint, OrientedRegion, Vec3Data } from '../../contracts';
import type { PropPlacement } from '../props';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

/** A lesson, or driving around freely. */
export type DriveKind = 'free-drive' | 'lesson';

/** A box drawn by the generator and collided by the runtime at exactly the same pose. */
export interface LayoutSolid {
  readonly id: string;
  readonly kind: 'ground' | 'obstacle' | 'curb';
  readonly centerM: Vec3Data;
  readonly halfExtentsM: Vec3Data;
  readonly yawRad: number;
  /** Tilt about the local X before yaw (ramps); omitted on flat solids. */
  readonly pitchRad?: number;
  readonly art: 'building' | 'wall' | 'curb' | 'fence' | 'tree-trunk' | 'hedge' | 'bollard'
    | 'bench' | 'slab' | 'ramp' | 'pillar' | 'parapet' | 'boom'
    | 'pole' | 'stall' | 'cafe' | 'bin' | 'sign' | 'plants' | 'shrine'
    | 'cart' | 'shelter' | 'gate' | 'flagpole'
    | 'bamboo' | 'grove' | 'temple' | 'pond' | 'lotus' | 'platform' | 'pavilion' | 'banyan' | 'exercise' | 'lamp' | 'shrub'
    | 'ceiling' | 'booth' | 'rail' | 'glass' | 'cabinet' | 'mirror';
  /** Drawn (under the node `LessonOnly` or `FreeDriveOnly`) and collided in that mode alone. */
  readonly only?: DriveKind;
}

/** A route vertex (x, z) with an optional floor height y (absent = 0). */
export type RoutePoint = readonly [x: number, z: number, y?: number];

/** What is drawn with gaps, leaves or panes: it stops a car, not a look. A mirror's post is too thin to hide much. */
export const SEE_THROUGH: ReadonlySet<LayoutSolid['art']> = new Set(['glass', 'rail', 'fence', 'boom', 'stall', 'cafe', 'plants',
  'cart', 'shelter', 'sign', 'lotus', 'platform', 'pavilion', 'exercise', 'lamp', 'grove', 'temple',
  'mirror']);

/**
 * A round mirror at a corner: the middle of its glass, the level way it looks (of any length) and the glass's radius.
 * The generator paints its glass, and the views show in it what it reflects (#202).
 */
export interface RoundMirror { readonly at: Vec3Data; readonly look: GroundPoint; readonly glassM: number }

/**
 * One map's shared geometry: the runtime builds colliders and props from it, the generator draws
 * its art from it. Ambient actors live in `ambientSchedules` (`src/world/actor-schedules.ts`).
 */
export interface MapLayout {
  readonly id: EnvironmentId;
  readonly solids: readonly LayoutSolid[];
  readonly props: readonly PropPlacement[];
  /** Free-drive spawn on the ground; yaw 0 faces -Z. */
  readonly spawn: { readonly x: number; readonly z: number; readonly yawRad: number };
  /** Polyline a car can drive end to end; used by the route-clearance test and the review captures. */
  readonly route: readonly RoutePoint[];
  /** At least two places to park (spec goal); not lesson targets yet. */
  readonly parkingSpots: readonly OrientedRegion[];
  /** Named camera poses for the asset review captures; `y` is the floor or ramp surface height. */
  readonly reviewPoses?: readonly {
    readonly id: string; readonly x: number; readonly y: number; readonly z: number;
    readonly yawRad: number;
  }[];
  /** Unseen map-end walls: they stop the car, but the parking sensors never report them. */
  readonly boundaries?: readonly {
    readonly id: string; readonly centerM: Vec3Data; readonly halfExtentsM: Vec3Data;
    /** Stands in that mode alone. */
    readonly only?: DriveKind;
  }[];
  /** At the corners where a wall hides the next lane. */
  readonly roundMirrors?: readonly RoundMirror[];
  /** The lessons lay out their own bays, so the map's ParkingMarkings are hidden in them. */
  readonly ownLessonBays?: true;
}
