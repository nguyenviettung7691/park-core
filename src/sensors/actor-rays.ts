import type { Vec3Data } from '../contracts';
import type { ActorBox } from '../world/actors';
import { rayOrientedBoxDistance } from '../world/oriented-box';

/**
 * Distance along a unit `direction` from `from` to the box's near face, or null when there is no
 * hit within `maxM`. The ray is level. For an upright box it hits only when its height `from[1]`
 * lies inside the box's vertical extent; a tilted box has no such extent, so the slab test in its
 * own frame decides. A ray starting inside reads 0.
 */
export function rayBoxDistance(
  from: Vec3Data, direction: Vec3Data, maxM: number, box: ActorBox,
): number | null {
  if (box.pitchRad === undefined
    && (from[1] < box.centerM[1] - box.halfExtentsM[1] || from[1] > box.centerM[1] + box.halfExtentsM[1])) {
    return null;
  }
  return rayOrientedBoxDistance(from, [direction[0], 0, direction[2]], maxM, box);
}
