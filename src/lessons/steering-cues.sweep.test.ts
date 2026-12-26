import { describe, expect, it } from 'vitest';
import { casesNow } from '../world/sweep-test-utils';
import { followCues, type Learner } from './cue-follower-test-utils';
import type { StartOffset } from './lesson-sim-test-utils';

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
    });
});
