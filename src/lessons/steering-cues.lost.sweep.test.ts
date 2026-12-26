import { describe, expect, it } from 'vitest';
import { vi as messages } from '../messages';
import { casesNow } from '../world/sweep-test-utils';
import { followCues } from './cue-follower-test-utils';
import { CUE_WATCH_MESSAGES } from './steering-cues';

// Lessons 1 to 4 on the real vehicle physics, driven by a learner who first steers without the card (#140).

const lessons = [1, 2, 3, 4] as const;
const cars = ['sedan', 'cuv'] as const;

/** Steering before the learner looks at the card: 1 to the left, -1 to the right. */
const wrongTurns = {
  'the wrong way': [{ steering: 1, forS: 3 }],
  'to and fro': [{ steering: -1, forS: 2 }, { steering: 1, forS: 3 }, { steering: 0, forS: 1.5 }],
  'nowhere': [{ steering: 0, forS: 6 }],
  'hard over': [{ steering: -1, forS: 6 }],
} as const;
const lost = lessons.flatMap((lesson) => cars.flatMap((car) =>
  (Object.keys(wrongTurns) as (keyof typeof wrongTurns)[]).map((turned) => ({ lesson, car, turned }))));

describe('a learner who first steers without looking at the card', () => {
  it.each(casesNow(lost, ({ car, turned }) => car === 'sedan' && turned === 'to and fro'))(
    'is led back in lesson $lesson in the $car after steering $turned', ({ lesson, car, turned }) => {
      const drive = followCues(lesson, car, { delayS: () => 0.6, source: 'keyboard', wander: wrongTurns[turned] });
      expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
      // "Stop" is followed by the reason, never by something to go on doing.
      for (const { cue } of drive.cues) {
        if (cue?.action.startsWith('stop')) expect(messages[CUE_WATCH_MESSAGES[cue.watch]]).not.toMatch(/^(Lăn|Lùi|Giữ|Hướng|Nhìn)/);
      }
      // Never the same two cues again and again.
      const shown = drive.cues.map(({ cue }) => JSON.stringify(cue));
      const pairs = shown.slice(1).map((cue, index) => shown[index] + cue);
      for (const pair of pairs) expect(pairs.filter((other) => other === pair).length, pair).toBeLessThanOrEqual(3);
    });
});

describe('a slow reader who first steers without looking at the card', () => {
  const astray = lessons.flatMap((lesson) => cars.flatMap((car) => [-1, -0.5, 0.5, 1].map((steering) => ({ lesson, car, steering }))));
  it.each(casesNow(astray, ({ lesson, car, steering }) => lesson === 4 && car === 'sedan' && steering === 1))(
    'is not sent back and forth in lesson $lesson in the $car after steering $steering', ({ lesson, car, steering }) => {
      const drive = followCues(lesson, car, {
        delayS: (cue) => cue === null || cue.action.startsWith('stop') ? 0.6 : 2, source: 'gamepad', wander: [{ steering, forS: 4 }],
      }, 240);
      expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
      expect(drive.cues.length).toBeLessThanOrEqual(25);
    });
});

describe('a learner who rolls straight past the bay', () => {
  // They look at the card again a moment after it said to stop, or only much later.
  const past = ([[3, 8.5], [3, 9.5], [3, 12], [4, 10], [4, 10.5], [4, 13], [4, 16]] as const)
    .flatMap(([lesson, forS]) => cars.map((car) => ({ lesson, car, forS })));
  it.each(casesNow(past, ({ car, forS }) => car === 'sedan' && (forS === 8.5 || forS === 10.5 || forS === 13)))(
    'goes back to the start of lesson $lesson in the $car after $forS s and comes in again', ({ lesson, car, forS }) => {
      const drive = followCues(lesson, car, { delayS: () => 0.5, source: 'gamepad', wander: [{ steering: 0, forS }] });
      expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
      const told = drive.cues.map(({ cue }) => cue?.watch);
      expect(told).toContain('back-to-start');
      expect(told.indexOf('at-start')).toBeGreaterThan(told.indexOf('back-to-start'));
      expect(drive.cues.length, JSON.stringify(told)).toBeLessThanOrEqual(20);
    });
});
