import type { Vec3Data } from '../contracts';
import type { ColliderBox } from '../runtime-types';

// Type-only imports: the asset generator imports this module by explicit `.ts` path.

export type PropKind = 'motorbike' | 'rock' | 'stone' | 'branch' | 'litter' | 'parked-car';

/** A prop standing on the ground at (x, z); yaw 0 faces -Z. */
export interface PropPlacement {
  readonly id: string;
  readonly kind: PropKind;
  readonly x: number;
  readonly z: number;
  /** Floor height the prop stands on; absent = ground level (0). */
  readonly y?: number;
  readonly yawRad: number;
  /** Lessons neither draw nor collide it. */
  readonly freeDriveOnly?: true;
}

export interface PropSpec {
  /** Single-mesh template under the environment's `PropTemplates`; null for parked cars (vehicle clone). */
  readonly template: string | null;
  /** Solid props collide as `obstacle` boxes; the rest are visual only. */
  readonly solid: boolean;
  readonly halfExtentsM: Vec3Data;
}

export const PROP_SPECS: Readonly<Record<PropKind, PropSpec>> = {
  motorbike: { template: 'MotorbikeTemplate', solid: true, halfExtentsM: [0.35, 0.55, 0.95] },
  rock: { template: 'RockTemplate', solid: true, halfExtentsM: [0.35, 0.25, 0.3] },
  stone: { template: 'StoneTemplate', solid: false, halfExtentsM: [0.08, 0.05, 0.07] },
  branch: { template: 'BranchTemplate', solid: false, halfExtentsM: [0.6, 0.05, 0.08] },
  litter: { template: 'LitterTemplate', solid: false, halfExtentsM: [0.12, 0.03, 0.1] },
  'parked-car': { template: null, solid: true, halfExtentsM: [0.9, 0.8, 2.3] },
};

/** The obstacle box resting on its floor under one placement, whatever its kind. */
export function propCollider(placement: PropPlacement): ColliderBox {
  const halfExtentsM = PROP_SPECS[placement.kind].halfExtentsM;
  return {
    id: placement.id,
    kind: 'obstacle',
    centerM: [placement.x, (placement.y ?? 0) + halfExtentsM[1], placement.z],
    halfExtentsM,
    yawRad: placement.yawRad,
  };
}

/** Colliders for the solid placements only; stones, branches and litter are visual. */
export function propColliders(placements: readonly PropPlacement[]): readonly ColliderBox[] {
  return placements.filter((placement) => PROP_SPECS[placement.kind].solid).map(propCollider);
}

/** Distinct environment template names these placements need, sorted. */
export function templatesFor(placements: readonly PropPlacement[]): readonly string[] {
  const names = new Set<string>();
  for (const placement of placements) {
    const template = PROP_SPECS[placement.kind].template;
    if (template) names.add(template);
  }
  return [...names].sort();
}
