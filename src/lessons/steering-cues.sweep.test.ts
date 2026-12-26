import { describe, expect, it } from 'vitest';
import { vi as messages } from '../messages';
import { deriveGeometry } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';
import { casesNow } from '../world/sweep-test-utils';
import { followCues, type Learner } from './cue-follower-test-utils';
import type { StartOffset } from './lesson-sim-test-utils';
import { scenarios } from './scenarios';

// Lessons 1 to 4 on the real vehicle physics, driven by a learner who does only what the card says (#140).

const lessons = [1, 2, 3, 4] as const;
const cars = ['sedan', 'cuv'] as const;
const sources = ['keyboard', 'gamepad'] as const;

/** Seconds from a cue to acting on it. The last learner is quick one time and slow the next. */
const delays: Readonly<Record<string, () => () => number>> = {
  'at once': () => () => 0.2,
  'after 0.6 s': () => () => 0.6,
  'after 1 s': () => () => 1,
  unevenly: () => { let turn = 0; return () => [0.3, 1, 0.5, 0.8, 0.2, 0.9][turn++ % 6]; },
};
/** At the lesson's own start, and a little off it. */
const starts: Readonly<Record<string, StartOffset>> = {
  'at the start': {},
  'too far right and turned left': { rightM: 0.2, aheadM: -0.3, leftRad: 0.05 },
  'too far left and turned right': { rightM: -0.2, aheadM: 0.3, leftRad: -0.05 },
};
/** Hands differ too: how fast the wheel turns, and what counts as full lock and as lightly. */
const hands: readonly Pick<Learner, 'turnRate' | 'fullLock' | 'lightly'>[] = [
  { turnRate: 0.8, fullLock: 1, lightly: 0.25 },
  { turnRate: 0.5, fullLock: 0.88, lightly: 0.15 },
  { turnRate: 1.3, fullLock: 0.95, lightly: 0.4 },
];

const drives = lessons.flatMap((lesson) => cars.flatMap((car) => sources.flatMap((source) =>
  Object.keys(delays).flatMap((acts) => Object.keys(starts).map((start) => ({ lesson, car, source, acts, start }))))))
  .map((one, index) => ({ ...one, hand: index % hands.length }));

describe('a learner who only follows the cues', () => {
  it.each(casesNow(drives, ({ source, acts, start, car }) => (source === 'keyboard'
    ? acts === 'after 1 s' && start === (car === 'sedan' ? 'at the start' : 'too far right and turned left')
    : acts === 'unevenly' && start === 'too far left and turned right' && car === 'cuv')))(
    'finishes lesson $lesson in the $car on a $source, acting $acts, $start', ({ lesson, car, source, acts, start, hand }) => {
      const drive = followCues(lesson, car, { ...hands[hand], delayS: delays[acts](), source, start: starts[start] });
      expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
      // Who does brake when told to is not told off for it.
      expect(drive.cues.filter(({ cue }) => cue?.action === 'stop-now')).toEqual([]);
    });
});

// What the card tells the learner to watch for has to be what they see when they act on the next cue (#140).
const views = ([3, 4] as const).flatMap((lesson) => cars.flatMap((car) => (['at once', 'after 0.6 s', 'after 1 s'] as const)
  .flatMap((acts) => Object.keys(starts).map((start) => ({ lesson, car, acts, start })))));

describe('a car that has just stopped', () => {
  // It rocks on its springs for a moment. These stop so near the edge of the bay that this decides whether they are in it.
  it.each([['sedan', 0.68], ['cuv', 0.66]] as const)('is given no cue that goes away by itself (%s)', (car, delayS) => {
    const { outcome, cues } = followCues(3, car, { delayS: () => delayS, source: 'gamepad', turnRate: 1.2 });
    expect(outcome).toBe('finished');
    expect(cues.map(({ cue }) => cue?.watch)).toEqual(['angle-lane', 'cross-lane', 'parallel-bay', 'is-parallel', undefined]);
  });
});

describe('what a cue tells the learner to watch for', () => {
  it.each(casesNow(views, ({ acts, start }) => acts === 'after 0.6 s' && start === 'at the start'))(
    'is true in lesson $lesson in the $car, acting $acts, $start', ({ lesson, car, acts, start }) => {
      const delayS = delays[acts]();
      const lateS = delayS();
      const { cues } = followCues(lesson, car, { delayS, source: 'keyboard', start: starts[start] });
      const profile = profiles[car];
      const { region } = scenarios[lesson].target;
      /** The car as the learner acts on its first full lock back, from the middle of the bay. */
      const [xThen, zThen, leftDeg, mps] = cues.find(({ cue }) => cue?.action === 'full-left' && !cue.go)!.place;
      const leftRad = leftDeg * Math.PI / 180;
      const cos = Math.cos(leftRad), sin = Math.sin(leftRad);
      const forwardM = mps * lateS;
      const x = xThen - sin * forwardM, z = zThen - cos * forwardM;

      const angle = messages[lesson === 3 ? 'cueWatchAngleLane' : 'cueWatchAngleKerb'];
      // Read off when the learner straightens the wheel: that is what the first cue says to wait for.
      const shown = cues.find(({ cue }) => cue?.action === 'straighten')!.place;
      const radiusM = profile.wheelbaseM / Math.tan(profile.steeringWheelLockRad / profile.steeringRatio);
      const thenDeg = Math.abs(shown[2]) + Math.abs(shown[3]) * lateS / radiusM * 180 / Math.PI;
      expect(Math.abs(thenDeg - Number(/(\d+)°/.exec(angle)![1])), `${angle}: ${thenDeg}`).toBeLessThanOrEqual(6);

      if (lesson === 3) {
        // "until the nose is in the bay"
        const noseZ = z - cos * ((1 - profile.frontWeightFraction) * profile.wheelbaseM + profile.frontOverhangM);
        expect(region.halfLengthM - noseZ).toBeGreaterThan(0);
        return;
      }
      // "until the right mirror covers the tail of the car in front", from the driver's eye
      const { driverEyeLocalM: eye, mirrors } = deriveGeometry(profile);
      const bearingDeg = (rightM: number, backM: number) => Math.atan2(rightM - eye[0], eye[2] - backM) * 180 / Math.PI;
      const front = scenarios[4].obstacles.find(({ id }) => id === 'stage3-parked-rear')!;
      const tail = [-1, 1].map((side) => {
        const dx = front.centerM[0] + side * front.halfExtentsM[0] - region.centerM[0] - x;
        const dz = front.centerM[2] + front.halfExtentsM[2] - region.centerM[2] - z;
        return bearingDeg(cos * dx - sin * dz, sin * dx + cos * dz);
      });
      const [mirrorX, , mirrorZ] = mirrors.find(({ centerLocalM }) => centerLocalM[0] > 0.5)!.centerLocalM;
      const mirrorDeg = bearingDeg(mirrorX, mirrorZ);
      // Half a mirror wide, and a glance.
      expect(mirrorDeg, `${tail}`).toBeGreaterThan(tail[0] - 10);
      expect(mirrorDeg, `${tail}`).toBeLessThan(tail[1] + 10);
    });
});
