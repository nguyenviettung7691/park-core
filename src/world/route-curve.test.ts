import { describe, expect, it } from 'vitest';
import type { GroundPoint } from '../contracts';
import { CAR_TURN_RADIUS_M, jointReaches, jointReachM, laneChangeJointM, shortestLaneChangeM } from './route-curve';

const along = (points: readonly GroundPoint[]): number[] => {
  const metres = [0];
  for (let i = 1; i < points.length; i += 1) {
    metres.push(metres[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
  }
  return metres;
};
const reachesOf = (points: readonly GroundPoint[], closed = false, tight = false) =>
  [...jointReaches(points, along(points), closed, (turnRad) => jointReachM('car', turnRad, tight))];

describe('how far a joint of a route is rounded off', () => {
  it('grows with the turn, and is at least half a metre for a car', () => {
    expect(jointReachM('car', 0.01)).toBe(0.5);
    expect(jointReachM('car', Math.PI / 2)).toBeCloseTo(8, 9);
    expect(jointReachM('pedestrian', Math.PI / 2)).toBeCloseTo(0.45, 9);
    expect(jointReachM('pedestrian', Math.PI / 2, true)).toBeCloseTo(0.15, 9);
    expect(jointReachM('pedestrian', -Math.PI / 2)).toBe(jointReachM('pedestrian', Math.PI / 2));
    // Right round: still a finite curve.
    expect(jointReachM('pedestrian', Math.PI)).toBeLessThan(3);
  });

  it('leaves straight joints and the ends of a route alone', () => {
    expect(reachesOf([[0, 0], [0, -10], [0, -20]])).toEqual([0, 0, 0]);
    expect(reachesOf([[0, 0], [0, -30], [30, -30]])).toEqual([0, 8, 0].map((m) => expect.closeTo(m, 9)));
  });

  it('never reaches past the ends of the pieces beside it, nor into the next joint\'s part', () => {
    const points: GroundPoint[] = [[0, 0], [0, -3], [2, -5], [2.5, -5], [12, -9], [12, -9.4]];
    const metres = along(points);
    const reaches = reachesOf(points);
    for (let i = 1; i < points.length; i += 1) {
      expect(reaches[i - 1]! + reaches[i]!).toBeLessThanOrEqual(metres[i]! - metres[i - 1]! + 1e-9);
    }
    expect(Math.min(...reaches.slice(1, -1))).toBeGreaterThan(0);
  });

  it('shares each piece of an arc evenly, so that the arc turns evenly', () => {
    const arc: GroundPoint[] = [[0, 10], ...Array.from({ length: 7 }, (_, i): GroundPoint => {
      const rad = (i / 6) * Math.PI / 2;
      return [6 - 6 * Math.cos(rad), -6 * Math.sin(rad)];
    }), [16, -6]];
    const reaches = reachesOf(arc);
    const halfPieceM = 6 * Math.sin(Math.PI / 24);
    for (const reachM of reaches.slice(2, 7)) expect(reachM).toBeCloseTo(halfPieceM, 9);
  });

  it('rounds the seam of a loop like any other corner', () => {
    const square: GroundPoint[] = [[0, 0], [0, -40], [40, -40], [40, 0], [0, 0]];
    expect(reachesOf(square, true)).toEqual([8, 8, 8, 8, 8].map((m) => expect.closeTo(m, 9)));
    expect(reachesOf(square)[0]).toBe(0);
  });
});

describe('changing lanes', () => {
  it.each([0.5, 1.6, 2.9, -2.9])('takes %f m aside in two turns no tighter than the car can', (lateralM) => {
    for (const lengthM of [shortestLaneChangeM(lateralM) + 0.01, 8, 16]) {
      if (lengthM < shortestLaneChangeM(lateralM)) continue;
      const jointM = laneChangeJointM(lateralM, lengthM);
      const turnRad = Math.atan2(Math.abs(lateralM), lengthM - 2 * jointM);
      expect(jointM / Math.tan(turnRad / 2)).toBeGreaterThanOrEqual(CAR_TURN_RADIUS_M - 0.05);
      expect(jointM).toBeLessThan(lengthM / 2);
    }
  });

  it('needs more road the further aside', () => {
    expect(shortestLaneChangeM(0)).toBe(0);
    expect(shortestLaneChangeM(1)).toBeLessThan(shortestLaneChangeM(2.9));
    expect(shortestLaneChangeM(-2)).toBe(shortestLaneChangeM(2));
  });
});
