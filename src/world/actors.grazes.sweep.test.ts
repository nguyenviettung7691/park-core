import { describe, expect, it } from 'vitest';
import type { ActorDefinition, Vec3Data } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { ambientSchedules } from './actor-schedules';
import { boxPolygon, DT, poseLearner } from './actor-schedules-test-utils';
import { actorBoxes, createActorWorld, stepActors, type ActorWorldState, type LearnerState } from './actors';
import { floorHeightAt } from './floor-profile';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { mapLayouts } from './maps';
import { blockingColliders, colliderPolygon } from './maps/layout-test-utils';
import { everyCase } from './sweep-test-utils';

const vehicles = Object.values(profiles);

/** Deterministic LCG. */
function randomFrom(start: number): () => number {
  let seed = start;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const alone = (actor: ActorDefinition): ActorWorldState =>
  createActorWorld({ kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1e6 }] }, 'realistic');

/** Cars whose route turns, with the map they are on. */
const turningCars = Object.entries(ambientSchedules).flatMap(([map, entries]) => entries
  .filter(({ actor }) => actor.kind === 'car' && actor.path.length > 2)
  .map(({ actor }) => [`${actor.id} (${map})`, actor] as const));

describe('a car and a learner who stands at the very edge of its way through a bend', () => {
  it.each(turningCars)('never touches: %s', (_name, actor) => {
    const { path, pathY, floor, halfExtentsM: [halfWidthM, , halfLengthM] } = actor;
    const cumulativeM = [0];
    for (let i = 1; i < path.length; i += 1) {
      cumulativeM.push(cumulativeM[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
    }
    const lengthM = cumulativeM.at(-1)!;
    const at = (distanceM: number) => {
      const i = Math.max(1, cumulativeM.findIndex((m) => m >= distanceM));
      const [[x0, z0], [x1, z1]] = [path[i - 1]!, path[i]!];
      const t = (distanceM - cumulativeM[i - 1]!) / (cumulativeM[i]! - cumulativeM[i - 1]! || 1);
      return { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, yawRad: Math.atan2(x0 - x1, z0 - z1),
        y: pathY === undefined ? 0 : pathY[i - 1]! + (pathY[i]! - pathY[i - 1]!) * t };
    };
    const bends = cumulativeM.filter((m) => m > 15 && m < lengthM - 8);
    const random = randomFrom(7);
    let tried = 0;
    for (let trial = 0; trial < (everyCase ? 40 : 8); trial += 1) {
      const bendM = bends[Math.floor(random() * bends.length)]!;
      const bend = at(bendM);
      const yawRad = random() * 2 * Math.PI, awayRad = random() * 2 * Math.PI;
      const standing = (awayM: number) => poseLearner(vehicles[trial % vehicles.length]!,
        bend.x + Math.cos(awayRad) * awayM, bend.z + Math.sin(awayRad) * awayM, yawRad);
      const swept: (readonly Vec3Data[])[] = [];
      for (let m = bendM - 7; m <= bendM + 7; m += 0.02) {
        const { x, z, yawRad: turned } = at(m);
        swept.push(orientedRectangle([x, 0, z], halfWidthM, halfLengthM, turned));
      }
      const inTheWay = (awayM: number) => swept.some((box) => polygonsOverlap(box, standing(awayM).footprint));
      if (inTheWay(9)) continue;
      let inM = 0, clearM = 9;
      for (let i = 0; i < 14; i += 1) {
        const middleM = (inM + clearM) / 2;
        if (inTheWay(middleM)) inM = middleM;
        else clearM = middleM;
      }
      // Up to 1 cm inside the edge.
      const flat = standing(inM - random() * 0.01);
      const middle = (axis: 0 | 2) => flat.footprint.reduce((sum, corner) => sum + corner[axis], 0) / 4;
      const floorY = floor === undefined ? bend.y : floorHeightAt(floor, middle(0), middle(2));
      const learner: LearnerState = { ...flat, footprint: flat.footprint.map(([x, y, z]): Vec3Data => [x, y + floorY, z]) };
      const world = alone(actor);
      const fromM = bendM - 14 - random() * 0.5;
      let state: ActorWorldState = { ...world, cursors: [{ ...world.cursors[0]!, activeSinceS: 0, cycle: 0,
        distanceM: fromM, speedMps: 1.5 }] };
      const from = at(fromM);
      // The route comes by here twice, and the learner stands where the car would begin.
      if (Math.hypot(from.x - middle(0), from.z - middle(2)) < 6) continue;
      tried += 1;
      for (let i = 0; i < 20 / DT && state.cursors[0]!.distanceM < bendM + 9; i += 1) {
        const result = stepActors(state, learner, DT);
        state = result.state;
        if (result.contactId !== null) {
          expect.fail(`trial ${trial}: touched at ${state.cursors[0]!.distanceM.toFixed(3)} m, the bend at ${bendM.toFixed(3)} m`);
        }
      }
    }
    expect(tried).toBeGreaterThan(everyCase ? 15 : 1);
  }, 60_000);
});

describe('a walker and a learner who stands right by the door it is going to', () => {
  it('goes round, or back, without stepping into a house front', () => {
    const { actor } = ambientSchedules['two-way'].find(({ actor: { id } }) => id === 'ped-two-way-midblock')!;
    const solids = blockingColliders(mapLayouts['two-way']!).map((box) => ({ id: box.id, polygon: colliderPolygon(box) }));
    const faults: string[] = [];
    let twiceRound = 0;
    for (const [x, z, yawRad, profile] of [
      [-14.7, 4.51, Math.PI, profiles.cuv], [-12.95, 4.92, 3 * Math.PI / 2, profiles.sedan],
      [-14.6, 4.5, Math.PI, profiles.cuv], [-13, 4.9, 3 * Math.PI / 2, profiles.sedan],
    ] as const) {
      const learner = poseLearner(profile, x, z, yawRad);
      let state = alone(actor);
      let rounds = 0;
      for (let i = 0; i < 100 / DT && !state.cursors[0]!.finished; i += 1) {
        const before = state.cursors[0]!.detour;
        state = stepActors(state, learner, DT).state;
        const { detour } = state.cursors[0]!;
        if (detour !== before && detour?.aside?.kind === 'round') rounds += 1;
        const [box] = actorBoxes(state);
        const hit = box === undefined ? undefined : solids.find(({ polygon }) => polygonsOverlap(polygon, boxPolygon(box)));
        if (hit !== undefined) {
          faults.push(`(${x}, ${z}): in ${hit.id} at ${state.timeS.toFixed(1)} s`);
          break;
        }
      }
      if (rounds > 1) twiceRound += 1;
    }
    expect(faults).toEqual([]);
    expect(twiceRound).toBeGreaterThan(0);
  });
});
