import { describe, expect, it } from 'vitest';
import { casesNow } from '../world/sweep-test-utils';
import { followCues } from './cue-follower-test-utils';

// Lessons 1 to 4 on the real vehicle physics, driven by a learner who does not see one of the cues (#140).

const lessons = [1, 2, 3, 4] as const;
const cars = ['sedan', 'cuv'] as const;

const missed = lessons.flatMap((lesson) => cars.flatMap((car) => [0, 1, 2, 3, 4, 5, 6, 7].flatMap((cue) =>
  [0.2, 1].map((delayS) => ({ lesson, car, cue, delayS })))));

describe('a learner who misses one cue', () => {
  it.each(casesNow(missed, ({ lesson, car, cue, delayS }) => lesson > 2 && delayS === 0.2 && cue < 4 && car === (cue % 2 ? 'cuv' : 'sedan')))(
    'is led back in lesson $lesson in the $car after missing cue $cue, acting after $delayS s', ({ lesson, car, cue, delayS }) => {
      const source = cue % 2 ? 'gamepad' : 'keyboard';
      const drive = followCues(lesson, car, { delayS: () => delayS, source, missedCue: cue });
      expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
    });
});
