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
