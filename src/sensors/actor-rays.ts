import type { Vec3Data } from '../contracts';
import type { ActorBox } from '../world/actors';
import { rayOrientedBoxDistance } from '../world/oriented-box';

/**
 * Distance along a unit `direction` from `from` to the box's near face, or null when there is no
 * hit within `maxM`. Slab test in the box's local x/z frame; the hit counts only when the ray
 * height `from[1]` lies inside the box's vertical extent. A ray starting inside reads 0.
 */
export function rayBoxDistance(
  from: Vec3Data, direction: Vec3Data, maxM: number, box: ActorBox,
): number | null {
  if (from[1] < box.centerM[1] - box.halfExtentsM[1] || from[1] > box.centerM[1] + box.halfExtentsM[1]) {
    return null;
  }
  return rayOrientedBoxDistance(from, [direction[0], 0, direction[2]], maxM, box);
}
