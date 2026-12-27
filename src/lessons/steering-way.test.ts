import { describe, expect, it } from 'vitest';
import { profiles } from '../vehicle/profiles';
import { rolled, roomAhead, wayOut, wayTo, type Goal, type Hands, type Move, type Place, type Surroundings } from './steering-way';

const cars = ['sedan', 'cuv'] as const;
const deg = Math.PI / 180;
const free: Surroundings = { blocks: [], bounds: { left: -9, right: 9, front: -20, back: 20 }, kerbX: 9, roomZ: [-15, 15] };
const line: Goal = { x: 0, toleranceM: 0.05, atZ: 0, straightRad: 2 * deg, z: [-0.4, 0.4], fits: () => true };
const quick: Hands = { leastM: { D: 0.1, R: 0.1 }, lateM: { D: 0.2, R: 0.2 }, full: 1, light: 0.25 };
const slow: Hands = { leastM: { D: 1.1, R: 0.85 }, lateM: { D: 0.8, R: 0.5 }, full: 1, light: 0.25 };
const comZ = (car: (typeof cars)[number], { z, leftRad }: Place) =>
  z - Math.cos(leftRad) * profiles[car].frontWeightFraction * profiles[car].wheelbaseM;
const end = (car: (typeof cars)[number], from: Place, moves: readonly Move[]) =>
  moves.reduce((at, { gear, lock, metres }) => rolled(profiles[car], at, gear, lock, metres), from);

describe('the way to the bay', () => {
  it.each(cars)('rolls a car on a circle, and back again (%s)', (car) => {
    const from: Place = { x: 0.3, z: 2, leftRad: 0.2 };
    const there = rolled(profiles[car], from, 'D', 1, 1.5);
    expect(there.leftRad).toBeLessThan(from.leftRad);
    const back = rolled(profiles[car], there, 'R', 1, 1.5);
    expect(back.x).toBeCloseTo(from.x, 9);
    expect(back.z).toBeCloseTo(from.z, 9);
    expect(back.leftRad).toBeCloseTo(from.leftRad, 9);
  });

  const places = [-1.2, -0.5, 0.4].flatMap((x) => [-1, 1.5, 4].flatMap((z) => [-30, 0, 20].map((leftDeg) => ({ x, z, leftDeg }))));
  it.each(cars)('ends on the line, parallel, wherever the car stands and however late its driver brakes (%s)', (car) => {
    for (const hands of [quick, slow]) {
      for (const { x, z, leftDeg } of places) {
        const from = { x, z, leftRad: leftDeg * deg };
        const moves = wayTo(profiles[car], free, from, line, hands, 'D', [])?.moves;
        expect(moves, JSON.stringify(from)).toBeDefined();
        const to = end(car, from, moves!);
        expect(Math.abs(to.leftRad)).toBeLessThan(2.01 * deg);
        expect(Math.abs(to.x)).toBeLessThan(0.15);
        expect(Math.abs(comZ(car, to))).toBeLessThan(0.45);
        for (const { gear, metres } of moves!) expect(metres).toBeGreaterThanOrEqual(hands.leastM[gear] - 1e-9);
      }
    }
  });

  it('asks for nothing from a car that is there, but goes on when it does not really fit', () => {
    const there = { x: 0, z: 1.4, leftRad: 0 };
    expect(wayTo(profiles.sedan, free, there, line, quick, 'D', [])?.moves).toEqual([]);
    expect(wayTo(profiles.sedan, free, there, { ...line, fits: ({ x }) => x > 0.01 }, quick, 'D', [])?.moves).not.toEqual([]);
  });

  it.each(cars)('never goes through what stands in the way (%s)', (car) => {
    const profile = profiles[car];
    // A car in front of the bay and one behind it.
    const blocks = [{ left: -0.9, right: 0.9, front: -9, back: -3.6 }, { left: -0.9, right: 0.9, front: 3.6, back: 9 }];
    const hits = (from: Place, moves: readonly Move[]) => {
      let at = from;
      return moves.some(({ gear, lock, metres }) => {
        const start = at;
        at = rolled(profile, start, gear, lock, metres);
        return [0.2, 0.4, 0.6, 0.8, 1].some((part) => {
          const { x, z, leftRad } = rolled(profile, start, gear, lock, metres * part);
          return [-profile.rearOverhangM, 0, profile.wheelbaseM, profile.wheelbaseM + profile.frontOverhangM].some((aheadM) => {
            const px = x - Math.sin(leftRad) * aheadM, pz = z - Math.cos(leftRad) * aheadM;
            return blocks.some(({ left, right, front, back }) => px > left && px < right && pz > front && pz < back);
          });
        });
      });
    };
    let through = 0, found = 0;
    for (const x of [-2.9, -2.4, -0.5, 0.4]) {
      for (const z of [-5, -3.5, -2, 0.8, 1.4, 2]) {
        for (const leftDeg of [-15, 0, 15, 30]) {
          const from: Place = { x, z, leftRad: leftDeg * deg };
          if (hits(from, [{ gear: 'D', lock: 0, lightly: false, metres: 0, leftRad: from.leftRad }])) continue;
          if (hits(from, wayTo(profile, free, from, line, quick, 'R', [])!.moves)) through++;
          const around = wayTo(profile, { ...free, blocks }, from, line, quick, 'R', [])?.moves;
          if (!around) continue;
          found++;
          expect(hits(from, around), JSON.stringify({ from, around })).toBe(false);
        }
      }
    }
    // Both happen, or this proves nothing.
    expect(through).toBeGreaterThan(5);
    expect(found).toBeGreaterThan(10);
  });

  it('does not ask for the same move from the same place again and again', () => {
    const from: Place = { x: -0.6, z: 1.4, leftRad: 0 };
    const [first] = wayTo(profiles.sedan, free, from, line, quick, 'D', [])!.moves;
    const tried = [{ from, move: first }, { from, move: first }, { from, move: first }];
    const [other] = wayTo(profiles.sedan, free, from, line, quick, 'D', tried)!.moves;
    expect([other.gear, Math.sign(other.lock)]).not.toEqual([first.gear, Math.sign(first.lock)]);
  });

  it('counts on the wheel as this driver turns it', () => {
    const from: Place = { x: -0.6, z: 1.4, leftRad: 0 };
    const hands: Hands = { ...quick, full: 0.8, light: 0.35 };
    for (const { lock } of wayTo(profiles.sedan, free, from, line, hands, 'D', [])!.moves) expect([0, 0.35, 0.8]).toContain(Math.abs(lock));
  });

  it('gets a car out of a corner it cannot leave in one go', () => {
    // Nose against a wall, no room to turn.
    const tight: Surroundings = { ...free, bounds: { left: -1.4, right: 9, front: -3.2, back: 20 } };
    const from: Place = { x: -0.3, z: 0.7, leftRad: 0 };
    const move = wayOut(profiles.sedan, tight, from, [line], quick, 'D', [])!;
    expect(move.gear).toBe('R');
  });

  it('leaves more room for who may brake much later than expected', () => {
    // Beside a kerb, behind a parked car.
    const street: Surroundings = {
      ...free, blocks: [{ left: -0.9, right: 0.9, front: -9, back: -3.6 }], bounds: { ...free.bounds, left: -5, right: 2 }, kerbX: 1.2,
    };
    const from: Place = { x: -1, z: 2.5, leftRad: 35 * deg };
    const spareM = (lateM: Hands['lateM']) => {
      const [{ gear, lock, metres }] = wayTo(profiles.sedan, street, from, line, { ...slow, lateM }, 'D', [])!.moves;
      let spare = 0;
      while (spare < 5 && roomAhead(profiles.sedan, street, from, gear, lock, metres + spare)) spare += 0.05;
      return spare;
    };
    expect(spareM({ D: 0.1, R: 0.1 })).toBeLessThan(0.6);
    expect(spareM({ D: 0.9, R: 0.6 })).toBeGreaterThan(0.6);
  });

  it('sees when there is no room to roll on', () => {
    const wall: Surroundings = { ...free, bounds: { ...free.bounds, front: -5 } };
    const from: Place = { x: 0, z: 0, leftRad: 0 };
    expect(roomAhead(profiles.sedan, wall, from, 'D', 0, 0.5)).toBe(true);
    expect(roomAhead(profiles.sedan, wall, from, 'D', 0, 2.5)).toBe(false);
    expect(roomAhead(profiles.sedan, wall, from, 'R', 0, 2.5)).toBe(true);
  });
});
