import { describe, expect, it } from 'vitest';
import type { ActorPose } from '../world/actors';
import {
  actorDistanceM, actorGain, actorPan, actorSpeedMps, npcEngineTargets, selectNearestCars, stepsDue,
  type Listener, type NpcEngineTargets,
} from './actor-model';

const listener: Listener = { positionM: [0, 0, 0], headingRad: 0 };

function pose(id: string, kind: ActorPose['kind'], x: number, z: number, visible = true): ActorPose {
  return {
    id, kind, visible, positionM: [x, 0, z], yawRad: 0, pitchRad: 0, braking: false, strideM: 0, steerRad: 0, indicator: 'off', reversing: false,
  };
}

describe('actor distance, gain and pan', () => {
  it('measures horizontal distance and is Infinity when non-finite', () => {
    expect(actorDistanceM(listener, [3, 9, 4])).toBeCloseTo(5);
    expect(actorDistanceM(listener, [Number.NaN, 0, 0])).toBe(Infinity);
    expect(actorDistanceM({ positionM: [0, 0, Number.NaN], headingRad: 0 }, [1, 0, 0])).toBe(Infinity);
  });

  it('falls from 1 at close range to 0 at the range limit', () => {
    expect(actorGain(1, 'car')).toBe(1);
    expect(actorGain(25, 'car')).toBe(0);
    expect(actorGain(8, 'pedestrian')).toBe(0);
    expect(actorGain(30, 'car')).toBe(0);
    expect(actorGain(Number.NaN, 'car')).toBe(0);
    expect(actorGain(Infinity, 'pedestrian')).toBe(0);
    for (const kind of ['car', 'pedestrian'] as const) {
      const range = kind === 'car' ? 25 : 8;
      let last = actorGain(1.5, kind);
      for (let d = 2; d < range; d += 0.5) {
        const g = actorGain(d, kind);
        expect(g).toBeLessThan(last);
        expect(g).toBeGreaterThan(0);
        last = g;
      }
    }
  });

  it('pans toward the side the actor is on', () => {
    expect(actorPan(listener, [5, 0, 0])).toBeGreaterThan(0.99);
    expect(actorPan(listener, [-5, 0, 0])).toBeLessThan(-0.99);
    expect(actorPan(listener, [0, 0, 5])).toBeCloseTo(0);
    expect(actorPan(listener, [0.001, 0, 0])).toBe(0);
    expect(actorPan(listener, [Number.NaN, 0, 3])).toBe(0);
    expect(actorPan({ positionM: [0, 0, 0], headingRad: Number.NaN }, [3, 0, 0])).toBe(0);
    // Heading pi/2: right vector (0, -1).
    expect(actorPan({ positionM: [0, 0, 0], headingRad: Math.PI / 2 }, [0, 0, -4])).toBeCloseTo(1);
  });
});

describe('selectNearestCars', () => {
  it('keeps visible in-range cars, nearest first, capped, into out', () => {
    const poses = [
      pose('ped', 'pedestrian', 1, 0),
      pose('far', 'car', 40, 0),
      pose('hidden', 'car', 2, 0, false),
      pose('c3', 'car', 15, 0),
      pose('c1', 'car', 5, 0),
      pose('c2', 'car', 0, -10),
      pose('c4', 'car', 20, 0),
      pose('nan', 'car', Number.NaN, 0),
    ];
    const out: ActorPose[] = [poses[0]!];
    const result = selectNearestCars(poses, listener, 3, out);
    expect(result).toBe(out);
    expect(result.map((p) => p.id)).toEqual(['c1', 'c2', 'c3']);
    expect(selectNearestCars(poses, listener, 10, out).map((p) => p.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
    expect(selectNearestCars([], listener, 3, out)).toHaveLength(0);
  });
});

describe('actorSpeedMps', () => {
  it('divides distance by time and guards bad input', () => {
    expect(actorSpeedMps([0, 0, 0], [1, 0, 0], 0.5)).toBeCloseTo(2);
    expect(actorSpeedMps([0, 0, 0], [1, 0, 0], 0)).toBe(0);
    expect(actorSpeedMps([0, 0, 0], [1, 0, 0], Number.NaN)).toBe(0);
    expect(actorSpeedMps([0, 0, 0], [Number.NaN, 0, 0], 0.5)).toBe(0);
    expect(actorSpeedMps([0, 0, 0], [6, 0, 0], 0.5)).toBe(0);
  });
});

describe('stepsDue', () => {
  it('counts boundaries crossed and rejects resets and jumps', () => {
    expect(stepsDue(0, 0.8)).toBe(1);
    expect(stepsDue(0, 1.5)).toBe(2);
    expect(stepsDue(0, 5)).toBe(0);
    expect(stepsDue(2, 1)).toBe(0);
    expect(stepsDue(0.6, 0.65)).toBe(0);
    expect(stepsDue(0, Number.NaN)).toBe(0);
    expect(stepsDue(Number.NaN, 1)).toBe(0);
    expect(stepsDue(0, 1.9)).toBe(2);
  });
});

describe('npcEngineTargets', () => {
  it('rises with speed, brightens within a limit, and dips when braking', () => {
    const out: NpcEngineTargets = { frequencyHz: 0, cutoffHz: 0, gain: 0, wheelGain: 0 };
    const idle = { ...npcEngineTargets(0, false, out) };
    expect(npcEngineTargets(5, false, out)).toBe(out);
    const mid = { ...out };
    expect(mid.frequencyHz).toBeGreaterThan(idle.frequencyHz);
    expect(idle.frequencyHz).toBeCloseTo(800 / 30);
    expect(idle.gain).toBeGreaterThan(0);
    expect(idle.wheelGain).toBe(0);
    expect(mid.wheelGain).toBeGreaterThan(0);
    const fast = { ...npcEngineTargets(40, false, out) };
    expect(fast.cutoffHz).toBe(900);
    expect(fast.gain).toBeLessThanOrEqual(1);
    expect(fast.wheelGain).toBe(1);
    expect(fast.frequencyHz).toBeCloseTo((800 + 300 * 12) / 30);
    expect(npcEngineTargets(5, true, out).gain).toBeLessThan(mid.gain);
  });
});
