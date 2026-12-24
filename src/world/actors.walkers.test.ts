import { describe, expect, it } from 'vitest';
import type { ActorDefinition } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { car as npcCar, turnRoundDetour, waitDetour } from './actor-schedules';
import { DT, poseLearner } from './actor-schedules-test-utils';
import {
  actorBoxes, actorPoses, actorTimeS, BLOCKED_WAIT_S, createActorWorld, stepActors, type ActorWorldState,
  type LearnerState,
} from './actors';
import { orientedRectangle, polygonsOverlap } from './footprint';

// Apart from `actors.test.ts` to run beside it.
describe('walkers who meet', () => {
  // Each case is one the wandering learner (`actor-schedules.sweep-wander*.test.ts`) ran into.
  const walker = (id: string, path: ActorDefinition['path']): ActorDefinition => ({
    id, kind: 'pedestrian', halfExtentsM: [0.25, 0.85, 0.25], path, cruiseMps: 1.4, detour: turnRoundDetour,
    yields: [{ kind: 'crossing', roomM: [0, 0] }],
  });
  /** Which end of its route each walker left at; null when it is still out, or left anywhere else. */
  const leftAt = (state: ActorWorldState) => state.schedule.entries.map(({ actor: { path } }, i) => {
    if (!state.cursors[i]!.finished) return null;
    const [x, , z] = actorPoses(state)[i]!.positionM;
    const at = ([endX, endZ]: readonly [number, number]) => Math.hypot(x - endX, z - endZ) < 1e-9;
    return at(path[0]!) ? 'start' : at(path.at(-1)!) ? 'end' : null;
  });
  const away = poseLearner(profiles.sedan, 500, 500, 0);
  /** Runs walkers, each from its start time, until all are gone, failing when two overlap; `visit` sees every step. */
  function walk(entries: readonly (readonly [ActorDefinition, number])[], learnerNow: LearnerState, seconds: number,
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

  it.each([
    ['on a straight line', [[0, -15], [0, 15]]],
    ['round a corner', [[-9, -6], [0, -6], [0, 15]]],
  ] as const)('one turned back by the learner stops short of one coming after it (%s)', (_name, path) => {
    // Across the way at z = 8, with no room to walk round: the first turns back into the second.
    const across = poseLearner(profiles.sedan, 0, 8, Math.PI / 2);
    for (let startS = 5; startS <= 25; startS += 0.5) {
      let turnedBack = false, nearestM = Infinity;
      const turns = [0, 0], wasBack = [false, false];
      const end = walk([[walker('ped-a', path), 0], [walker('ped-b', path), startS]], across, 70, `after ${startS} s`,
        (state) => {
          turnedBack ||= state.cursors[0].detour !== null;
          state.cursors.forEach(({ detour }, i) => {
            if (wasBack[i] !== (detour !== null)) turns[i]! += 1;
            wasBack[i] = detour !== null;
          });
          const [a, b] = actorBoxes(state);
          if (b !== undefined) nearestM = Math.min(nearestM, Math.hypot(a.centerM[0] - b.centerM[0], a.centerM[2] - b.centerM[2]));
        });
      expect(turnedBack).toBe(true);
      expect(nearestM, `after ${startS} s: they meet`).toBeLessThan(2);
      // Nose to nose the one on its way out gives in, so neither goes to and fro.
      expect(turns, `after ${startS} s`).toEqual([1, 1]);
      expect(leftAt(end), `after ${startS} s: both get away, back where they came from`).toEqual(['start', 'start']);
    }
  }, 60_000);

  it('one coming out of a door waits for one about to pass it', () => {
    // The door is beside the way of the first, who passes it at 7.1 s.
    for (let startS = 5; startS <= 9; startS += 0.05) {
      const end = walk([[walker('ped-door', [[0, -0.36], [0, 12]]), startS], [walker('ped-passing', [[-10, 0], [10, 0]]), 0]],
        away, 30, `out at ${startS.toFixed(2)} s`);
      expect(leftAt(end)).toEqual(['end', 'end']);
      expect(end.cursors.map(({ detour }) => detour)).toEqual([null, null]);
    }
  }, 60_000);

  it('two on their ways back do not walk into each other where those cross', () => {
    // Both routes cross at (0, 0) and end behind the learner, who turns both back.
    const learnerNow = poseLearner(profiles.sedan, 4, 10, Math.PI / 2);
    for (let startS = 4; startS <= 10; startS += 0.1) {
      let bothTurnedBack = false;
      const end = walk([[walker('ped-a', [[-8, 0], [6, 0], [6, 14]]), 3], [walker('ped-b', [[0, -8], [0, 6], [3, 8], [3, 14]]), 3 + startS]],
        learnerNow, 70, `${startS.toFixed(1)} s later`, (state) => {
          bothTurnedBack ||= state.cursors.every(({ detour, finished }) => detour !== null && !finished);
        });
      expect(bothTurnedBack).toBe(true);
      expect(leftAt(end)).toEqual(['start', 'start']);
    }
  }, 60_000);

  it('one stepping aside does not slow down for one doing the same just behind and beside it', () => {
    const aside = (id: string, x: number, fromZ: number, lateralM: number): ActorDefinition => ({
      ...walker(id, [[x, fromZ], [x, -20]]), yields: [{ kind: 'along', side: 'right', lateralM, roomM: [1, 4] }],
    });
    // A learner nosing towards them from the left for 4 s, then gone.
    const nosing: LearnerState = { ...poseLearner(profiles.sedan, -3.2, 0, -Math.PI / 2), signedSpeedMps: 1, gear: 'D',
      parkingBrake: false };
    let state = createActorWorld({ kind: 'ambient', entries: [aside('ped-behind', -0.6, 10.8, 0.5),
      aside('ped-front', 0, 10, 0.4)].map((definition) => ({ actor: definition, startS: 0, periodS: 1000 })) }, 'realistic');
    let bothAside = false;
    for (let i = 0; i < 16 / DT; i += 1) {
      state = stepActors(state, i < 4 / DT ? nosing : away, DT).state;
      bothAside ||= state.cursors.every(({ stepAside }) => stepAside);
      expect(state.cursors[1].speedMps, `at ${actorTimeS(state).toFixed(2)} s`).toBeCloseTo(1.4, 6);
    }
    expect(bothAside).toBe(true);
  });

  describe('one held again on its way back', () => {
    const route: ActorDefinition['path'] = [[0, -20], [0, 15]];
    const across = poseLearner(profiles.sedan, 0, 8, Math.PI / 2);
    /** Crosses the way at z = -10, long after the walker has gone by, and is on it for 40 s. */
    const behind = npcCar('car-behind', [[-3, -10], [9, -10]], 0.15, waitDetour);
    /**
     * Runs one walker, checking every step: it never jumps, its stride runs on, and it turns round no more
     * often than every BLOCKED_WAIT_S. Returns where it left, how often it turned, and the paths it was on.
     */
    function follow(definition: ActorDefinition, learnerAt: (state: ActorWorldState) => LearnerState, others: ActorDefinition[] = []) {
      let state = createActorWorld({ kind: 'ambient', entries: [definition, ...others].map((one, i) =>
        ({ actor: one, startS: i * 20, periodS: 1000 })) }, 'realistic');
      const turnedAtS: number[] = [];
      for (let i = 0; i < 200 / DT && !state.cursors[0]!.finished; i += 1) {
        const [from, before] = [actorPoses(state)[0]!, state.cursors[0]!];
        state = stepActors(state, { ...learnerAt(state) }, DT).state;
        const [to, after] = [actorPoses(state)[0]!, state.cursors[0]!];
        const strideM = to.strideM - from.strideM;
        const movedM = Math.hypot(to.positionM[0] - from.positionM[0], to.positionM[2] - from.positionM[2]);
        const label = `at ${actorTimeS(state).toFixed(2)} s`;
        expect(strideM, label).toBeGreaterThanOrEqual(-1e-9);
        expect(strideM, label).toBeLessThanOrEqual(1.4 * 1.3 * DT + 1e-9);
        expect(movedM, label).toBeLessThanOrEqual(strideM + 1e-9);
        const back = ({ detour, stepAside }: typeof before) => detour !== null && !stepAside;
        if (back(before) !== back(after)) turnedAtS.push(actorTimeS(state));
      }
      turnedAtS.slice(1).forEach((atS, i) => expect(atS - turnedAtS[i]!).toBeGreaterThanOrEqual(BLOCKED_WAIT_S - 1e-6));
      return { left: leftAt(state)[0], turns: turnedAtS.length, state };
    }

    it('turns round each time, and leaves by its route\'s start when that is what comes free', () => {
      const { left, turns, state } = follow(walker('ped-a', route), () => across, [behind]);
      expect(left).toBe('start');
      expect(turns).toBeGreaterThanOrEqual(3);
      expect(state.cursors[0]!.detour).not.toBeNull();
    });

    it('goes on along its route, by its yield rules again, when that comes free', () => {
      const { left, turns, state } = follow(walker('ped-a', route), (now) => (actorTimeS(now) < 40 ? across : away), [behind]);
      expect(left).toBe('end');
      expect(turns).toBe(2);
      expect(state.cursors[0]!.detour).toBeNull();
    });

    it('does not step in front of a car, nor hold it up for good, whichever comes first in the schedule', () => {
      // Turned back by the learner at z = 5.6, it sets off across the car's lane as the car comes along.
      const lane = npcCar('car-by', [[-40, 3.6], [40, 3.6]], 5.56, waitDetour);
      let nearestM = Infinity;
      for (const carFirst of [true, false]) {
        for (let startS = 21.9; startS <= 22.9; startS += 0.1) {
          const entries: [ActorDefinition, number][] = [[walker('ped-a', route), 0], [lane, startS]];
          const end = walk(carFirst ? entries.reverse() : entries, across, 90,
            `car ${carFirst ? 'first, ' : ''}from ${startS.toFixed(1)} s`, (state) => {
              const [car, ped] = ['car-by', 'ped-a'].map((id) => actorBoxes(state).find((box) => box.id === id));
              const turned = state.cursors.some(({ detour }) => detour !== null);
              if (car !== undefined && ped !== undefined && turned) nearestM = Math.min(nearestM, Math.abs(car.centerM[0]));
            });
          expect(leftAt(end).sort()).toEqual(['end', 'start']);
        }
      }
      expect(nearestM, 'the car passes while it is there').toBeLessThan(0.1);
    }, 60_000);

    it('is still removed where it stands without `heldAgain`', () => {
      const plain: ActorDefinition = { ...walker('ped-a', route), detour: { kind: 'turn-back' } };
      const { left, turns, state } = follow(plain, () => across, [behind]);
      expect([left, turns]).toEqual([null, 1]);
      expect(state.cursors[0]!.finished).toBe(true);
      expect(actorPoses(state)[0]!.positionM[2]).toBeLessThan(-5);
    });

    it.each(['start', 'end'] as const)('finds its way to its route\'s %s from one walk-round begun in another', (goal) => {
      // The learner stops just ahead of it three times: it walks round, round again, and turns back.
      const open: ActorDefinition = { ...walker('ped-a', route), yields: [{ kind: 'crossing', roomM: [9, 9] }] };
      let learnerNow = away, paths = 0, seen: unknown = null, turned = false;
      const { left, turns } = follow(open, (state) => {
        const { detour, stepAside, distanceM } = state.cursors[0]!;
        const { positionM: [x, , z], yawRad } = actorPoses(state)[0]!;
        if (detour !== seen) {
          [seen, learnerNow] = [detour, away];
          paths += 1;
          if (detour !== null && !stepAside) turned = true;
        }
        // Out on its first walk-round, then on the second; at last, for `end`, on its way back over the first.
        const stopM = paths === 0 ? 3 : paths < 3 ? detour!.aside!.fromM + 0.5
          : turned && goal === 'end' && paths === 3 ? detour!.leftFrom!.distanceM + 1 : Infinity;
        if (learnerNow === away && distanceM > stopM) {
          learnerNow = poseLearner(profiles.sedan, x - Math.sin(yawRad) * 3, z - Math.cos(yawRad) * 3, yawRad + Math.PI / 2);
        }
        return learnerNow;
      });
      expect(paths).toBeGreaterThanOrEqual(3);
      expect([left, turns]).toEqual([goal, goal === 'start' ? 1 : 2]);
    });

    it('comes back to its route\'s end from a walk-round that lasts until there', () => {
      const open: ActorDefinition = { ...walker('ped-a', route), yields: [{ kind: 'crossing', roomM: [9, 9] }] };
      // Its far side is 0.6 m short of the end: there is no room to come back before that.
      const { left, turns, state } = follow(open, () => poseLearner(profiles.sedan, -1.2, 12.2, 0));
      expect([left, turns]).toEqual(['end', 0]);
      expect(state.cursors[0]!.stepAside).toBe(true);
    });
  });
});
