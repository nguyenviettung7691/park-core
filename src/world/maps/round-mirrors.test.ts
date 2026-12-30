import { describe, expect, it } from 'vitest';
import type { EnvironmentId, Vec3Data } from '../../contracts';
import { spotShowing } from '../../test/round-mirror-spot';
import { ambientSchedules } from '../actor-schedules';
import { collidersForEnvironment } from '../colliders';
import { floorHeightAt } from '../floor-profile';
import { isOpen as clear } from '../round-mirror-sight';
import { mapLayouts, sightBlockers } from './index';

// The round mirrors do what they hang there for: whoever waits before the corner sees the car come (#202).

/** A car on its way: the middle and the corners of its body every 0.1 s. */
function drive(id: EnvironmentId, actorId: string): readonly { readonly timeS: number; readonly points: readonly Vec3Data[] }[] {
  const actor = ambientSchedules[id].map((entry) => entry.actor).find((candidate) => candidate.id === actorId)!;
  const steps: { timeS: number; points: Vec3Data[] }[] = [];
  let doneM = 0;
  for (let i = 0; i + 1 < actor.path.length; i++) {
    const [ax, az] = actor.path[i]!, [bx, bz] = actor.path[i + 1]!;
    const lengthM = Math.hypot(bx - ax, bz - az), stepM = actor.cruiseMps / 10;
    for (let m = 0; m < lengthM; m += stepM) {
      const t = m / lengthM, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const [hx, hz] = [(bx - ax) / lengthM, (bz - az) / lengthM];
      const y = actor.pathY ? actor.pathY[i]! + (actor.pathY[i + 1]! - actor.pathY[i]!) * t
        : actor.floor ? floorHeightAt(actor.floor, x, z) : 0;
      steps.push({
        timeS: (doneM + m) / actor.cruiseMps,
        points: [[0, 0], [2.1, 0.8], [2.1, -0.8], [-2.1, 0.8], [-2.1, -0.8]]
          .map(([ahead, side]): Vec3Data => [x + hx * ahead! - hz * side!, y + 0.9, z + hz * ahead! + hx * side!]),
      });
    }
    doneM += lengthM;
  }
  return steps;
}

describe('the round mirrors of the maps (#202)', () => {
  it('hang in the car park and the basement', () => {
    const counts = Object.values(mapLayouts).map(({ id, roundMirrors }) => [id, roundMirrors?.length ?? 0]);
    expect(Object.fromEntries(counts)).toEqual({ roadside: 0, garage: 4, alley: 0, 'two-way': 0, park: 0, carpark: 7 });
  });

  it.each(['garage', 'carpark'] as const)('look out into the open in the %s', (id) => {
    const walls = sightBlockers(id, collidersForEnvironment(id));
    for (const { at, look } of mapLayouts[id].roundMirrors!) {
      const front: Vec3Data = [at[0] + look[0] * 0.1, at[1], at[2] + look[1] * 0.1];
      expect(clear(walls, front, [at[0] + look[0] * 4, at[1] - 0.8, at[2] + look[1] * 4]), `${at}`).toBe(true);
    }
  });

  it.each([
    // At the head of the ramp on the first level, before a car that comes along the north aisle: only 3 m further on, half
    // out in the aisle, would the driver see it.
    ['carpark', 'car-carpark-l1', [-15.76, 3.92, -14.27], [-15.76, 3.92, -17.27]],
    // On the top lane, before the cars that come in from the street through the gateway.
    ['garage', 'car-garage-long', [15.17, 4.12, -29.36], [15.17, 4.12, -29.36]],
  ] as const)('show the driver who waits in the %s an approaching car before it comes into view', (id, actorId, eye, furtherOn) => {
    const walls = sightBlockers(id, collidersForEnvironment(id));
    const steps = drive(id, actorId);
    const seenFrom = (from: Vec3Data) => ({ points }: typeof steps[number]) => points.some((point) => clear(walls, from, point));
    const seen = seenFrom(eye);
    const shown = ({ points: [middle] }: typeof steps[number]) => mapLayouts[id].roundMirrors!.some((mirror) => {
      const spot = spotShowing(mirror, eye, middle!);
      return spot !== null && clear(walls, eye, [spot.x, spot.y, spot.z]) && clear(walls, [spot.x, spot.y, spot.z], middle!);
    });
    let alone = 0, longest = 0, end = 0;
    steps.forEach((step, i) => {
      alone = shown(step) && !seen(step) ? alone + 1 : 0;
      if (alone > longest) [longest, end] = [alone, i + 1];
    });
    // In the mirror alone for more than a second, and then in plain sight.
    expect(longest / 10).toBeGreaterThan(1);
    expect(steps.slice(end, end + 20).some(seenFrom(furtherOn))).toBe(true);
  });

  it('is hidden by walls and floors, not by what one can look through', () => {
    const all = collidersForEnvironment('garage'), blocking = new Set(sightBlockers('garage', all).map(({ id }) => id));
    const { solids, boundaries } = mapLayouts.garage;
    for (const { id, art } of solids) expect(blocking.has(id), id).toBe(!['rail', 'glass', 'boom', 'sign'].includes(art));
    for (const { id } of boundaries!) expect(blocking.has(id), id).toBe(false);
  });
});
