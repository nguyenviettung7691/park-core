import { describe, expect, it } from 'vitest';
import type { ActorDefinition } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { car as npcCar, NPC_CAR_HALF_EXTENTS_M, waitDetour } from './actor-schedules';
import { DT, poseLearner } from './actor-schedules-test-utils';
import { actorBoxes, actorPoses, actorTimeS, BLOCKED_WAIT_S, createActorWorld, stepActors } from './actors';
import { away, leftAt, walk, walker } from './actors.walkers-test-utils';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { everyCase } from './sweep-test-utils';

// Apart from `actors.walkers.sweep.test.ts` to run beside it.
describe('walkers right beside each other, or a car', () => {
  /** A car creeping along the x axis, and a way off from beside it that bends by 0.2 rad after a step of 1 cm. */
  const creeping = npcCar('car-creeping', [[-10, 0], [10, 0]], 0.15, waitDetour);
  const bendAt = (besideM: number): ActorDefinition['path'] => {
    const z = NPC_CAR_HALF_EXTENTS_M.sedan[0] + 0.25 + besideM;
    return [[0, z], [0, z + 0.01], [10 * Math.sin(0.2), z + 0.01 + 10 * Math.cos(0.2)]];
  };

  /** Runs the car, halfway, with a walker standing beside it: when they overlapped, and the state at the end. */
  const besideCar = (path: ActorDefinition['path'], distanceM: number) => {
    let state = createActorWorld({ kind: 'ambient', entries: [creeping, walker('ped-a', path)].map((actor) =>
      ({ actor, startS: 0, periodS: 1000 })) }, 'realistic');
    state = { ...state, cursors: state.cursors.map((cursor, i) => ({
      ...cursor, activeSinceS: 0, cycle: 0, speedMps: 0, distanceM: i === 0 ? 10 : distanceM })) };
    const overlapsAtS: number[] = [];
    for (let i = 0; i < 120 / DT && !state.cursors.every(({ finished }) => finished); i += 1) {
      const [car, ped] = actorBoxes(state).map((box) =>
        orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
      if (ped !== undefined && polygonsOverlap(car!, ped)) overlapsAtS.push(actorTimeS(state));
      state = stepActors(state, { ...away }, DT).state;
    }
    return { state, overlapsAtS };
  };

  it('one does not turn its corner into a car right beside it', () => {
    // 2 cm off the car it has room as it stands; turned at the bend, its corner reaches 4 cm further.
    const { state, overlapsAtS } = besideCar(bendAt(0.02), 0.005);
    expect(overlapsAtS).toEqual([]);
    expect(leftAt(state)).not.toContain(null);
  });

  it('one that stands in a car walks out of it, and the car goes on', () => {
    // Nothing brings it there any more: it is put there, on its way off or towards the car.
    const off = bendAt(-0.02);
    for (const [path, distanceM, leaves] of [[off, 0.012, 'end'], [[...off].reverse(), 9.998, 'start']] as const) {
      const { state, overlapsAtS } = besideCar(path, distanceM);
      expect(overlapsAtS[0]).toBe(0);
      expect(overlapsAtS.at(-1)).toBeLessThan(BLOCKED_WAIT_S + 2);
      expect(overlapsAtS.at(-1)).toBeCloseTo((overlapsAtS.length - 1) * DT, 6);
      expect(leftAt(state)).toEqual(['end', leaves]);
    }
  });

  it('two that stand in each other walk out of it, whichever way they were going', () => {
    // Nothing brings them there any more: they are put there. Each is on its way out or turned back.
    const routes: readonly (readonly [label: string, path: ActorDefinition['path']])[] = [
      ['towards it', [[0, 8], [0, -8]]], ['the same way', [[0, -8], [0, 8]]], ['across', [[-8, 0], [8, 0]]],
      ['aslant', [[-6, -6], [6, 6]]],
    ];
    let starts = 0;
    for (const [label, path] of routes) {
      for (const offM of [-0.4, -0.15, 0, 0.15, 0.4]) {
        for (const order of [[0, 1], [1, 0]] as const) {
          const pair = [walker('ped-a', [[0, -8], [0, 8]]), walker('ped-b', path)] as const;
          const middleM = [8, Math.hypot(...path[0]!) + offM];
          let state = createActorWorld({ kind: 'ambient',
            entries: order.map((k) => ({ actor: pair[k]!, startS: 0, periodS: 1000 })) }, 'realistic');
          state = { ...state, cursors: state.cursors.map((cursor, i) =>
            ({ ...cursor, activeSinceS: 0, cycle: 0, distanceM: middleM[order[i]!]!, speedMps: 0 })) };
          const name = `${label}, ${offM} m on, ${order[0] === 0 ? 'first' : 'second'} in the schedule`;
          const overlap = () => {
            const [a, b] = actorBoxes(state).map((box) =>
              orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
            return a !== undefined && b !== undefined && polygonsOverlap(a, b);
          };
          expect(overlap(), name).toBe(true);
          starts += 1;
          let apartS: number | null = null;
          for (let i = 0; i < 60 / DT && !state.cursors.every(({ finished }) => finished); i += 1) {
            state = stepActors(state, { ...away }, DT).state;
            if (overlap()) expect(apartS, `${name}: overlap again at ${actorTimeS(state).toFixed(2)} s`).toBeNull();
            else apartS ??= actorTimeS(state);
          }
          expect(apartS, name).toBeLessThan(BLOCKED_WAIT_S + 2);
          expect(leftAt(state), name).not.toContain(null);
        }
      }
    }
    expect(starts).toBe(40);
  });

  it('two held side by side by a car across their ways do not wait for each other', () => {
    // There is no room between them to turn in: the earlier goes back, and the later round the car.
    const acrossBoth = poseLearner(profiles.sedan, 0, 4, Math.PI / 2);
    for (const besideM of [0.52, 0.55, 0.6, 0.7]) {
      const sideBySide = [0, besideM].map((x, i): ActorDefinition => ({ ...walker(`ped-${i}`, [[x, -15], [x, 15]]),
        yields: [{ kind: 'crossing', roomM: [9, 9] }] }));
      const end = walk(sideBySide.map((one) => [one, 0] as const), acrossBoth, 60, `${besideM} m apart`);
      expect(leftAt(end), `${besideM} m apart`).toEqual([besideM < 0.56 ? 'start' : 'end', 'end']);
    }
  });

  it('one that turns to walk round the learner does not turn into the learner', () => {
    // The learner has come up to within 1 cm of its side, aslant, while it stood: its corners have no room to turn.
    let besideS = 0;
    for (const aslant of [-0.4, -0.2, -0.05, 0.05, 0.2, 0.4]) {
      for (const side of [-1, 1]) {
        const round: ActorDefinition = { ...walker('ped-round', [[0, 12], [0, -12]]), yields: [{ kind: 'crossing', roomM: [9, 9] }] };
        let state = createActorWorld({ kind: 'ambient', entries: [{ actor: round, startS: 0, periodS: 1000 }] }, 'realistic');
        state = { ...state, cursors: state.cursors.map((cursor) => ({ ...cursor, activeSinceS: 0, cycle: 0, speedMps: 0, distanceM: 12 })) };
        const box = orientedRectangle([0, 0, 0], 0.25, 0.25, 0);
        // As near as 1 cm lets it, coming from the side.
        let learnerNow = away;
        for (let x = 4; x > 0; x -= 0.01) {
          const nearer = poseLearner(profiles.sedan, side * x, 0, aslant);
          if (polygonsOverlap(box, nearer.footprint)) break;
          learnerNow = nearer;
        }
        const name = `aslant by ${aslant} rad at x ${side > 0 ? '>' : '<'} 0`;
        for (let i = 0; i < 60 / DT && !state.cursors[0]!.finished; i += 1) {
          const result = stepActors(state, { ...learnerNow }, DT);
          state = result.state;
          if (result.contactId !== null) expect.fail(`${name} at ${actorTimeS(state).toFixed(2)} s`);
          besideS += state.cursors[0]!.learnerHeld ? DT : 0;
        }
        expect(leftAt(state), name).not.toContain(null);
      }
    }
    expect(besideS).toBeGreaterThan(30);
  });

  it('one that turns to walk round the learner does not turn into one going by', () => {
    // It stands before the learner for 10 s, then turns by 75 degrees where it is. The other goes by 0.52 m beside it,
    // to or from a door away from the learner.
    const by: ActorDefinition['path'] = [[0.02, 14], [0.02, 3.4], [8, 3.4]];
    const learnerNow = poseLearner(profiles.sedan, -1.2, 0, 0);
    let bySideWhenTurning = 0;
    for (const path of [by, [...by].reverse()]) {
      for (let startS = 6; startS <= 15; startS += everyCase ? 0.2 : 1.2) {
        const round: ActorDefinition = { ...walker('ped-round', [[-0.5, 12], [-0.5, -12]]),
          yields: [{ kind: 'crossing', roomM: [9, 9] }] };
        let turnedS: number | null = null;
        const end = walk([[round, 0], [walker('ped-by', path), startS]], learnerNow, 60,
          `by from x = ${path[0]![0]} at ${startS.toFixed(1)} s`, (state) => {
            const [first, second] = [state.cursors[0]!, state.cursors[1]!];
            if (turnedS !== null || !first.stepAside) return;
            turnedS = actorTimeS(state);
            const poses = actorPoses(state);
            if (second.activeSinceS !== null && !second.finished
              && Math.abs(poses[0]!.positionM[2] - poses[1]!.positionM[2]) < 1.5) bySideWhenTurning += 1;
          });
        expect(turnedS).not.toBeNull();
        expect(leftAt(end)).not.toContain(null);
      }
    }
    expect(bySideWhenTurning).toBeGreaterThan(everyCase ? 3 : 0);
  }, 60_000);
});
