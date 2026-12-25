import { expect } from 'vitest';
import type { ActorDefinition, ActorDetour } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { turnRoundDetour } from './actor-schedules';
import { DT, poseLearner } from './actor-schedules-test-utils';
import {
  actorBoxes, actorPoses, actorTimeS, createActorWorld, stepActors, type ActorWorldState, type LearnerState,
} from './actors';
import { orientedRectangle, polygonsOverlap } from './footprint';

// Shared by the tests of walkers among themselves (`actors.walkers*.test.ts`).

/** A walker with no room to step aside. */
export const walker = (id: string, path: ActorDefinition['path'], detour: ActorDetour = turnRoundDetour): ActorDefinition => ({
  id, kind: 'pedestrian', halfExtentsM: [0.25, 0.85, 0.25], path, cruiseMps: 1.4, detour,
  yields: [{ kind: 'crossing', roomM: [0, 0] }],
});
/** Which end of its route each walker left at; null when it is still out, or left anywhere else. */
export const leftAt = (state: ActorWorldState) => state.schedule.entries.map(({ actor: { path } }, i) => {
  if (!state.cursors[i]!.finished) return null;
  const [x, , z] = actorPoses(state)[i]!.positionM;
  const at = ([endX, endZ]: readonly [number, number]) => Math.hypot(x - endX, z - endZ) < 1e-9;
  return at(path[0]!) ? 'start' : at(path.at(-1)!) ? 'end' : null;
});
/** A learner far from everyone. */
export const away = poseLearner(profiles.sedan, 500, 500, 0);
/** Runs walkers, each from its start time, until all are gone, failing when two overlap; `visit` sees every step. */
export function walk(entries: readonly (readonly [ActorDefinition, number])[], learnerNow: LearnerState, seconds: number,
  label: string, visit: (state: ActorWorldState) => void = () => undefined): ActorWorldState {
  let state = createActorWorld({ kind: 'ambient',
    entries: entries.map(([definition, startS]) => ({ actor: definition, startS, periodS: 1000 })) }, 'realistic');
  for (let i = 0; i < seconds / DT; i += 1) {
    state = stepActors(state, { ...learnerNow }, DT).state;
    const shapes = actorBoxes(state).map((box) =>
      orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
    if (shapes.some((a, j) => shapes.slice(j + 1).some((b) => polygonsOverlap(a, b)))) {
      expect.fail(`${label}: two actors overlap at ${actorTimeS(state).toFixed(2)} s`);
    }
    visit(state);
    if (state.cursors.every(({ finished }) => finished)) break;
  }
  return state;
}
