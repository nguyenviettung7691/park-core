import { describe, expect, it } from 'vitest';
import { casesNow } from '../world/sweep-test-utils';
import { followCues, type Learner } from './cue-follower-test-utils';
import type { StartOffset } from './lesson-sim-test-utils';

// Lessons 1 to 4 on the real vehicle physics, driven by learners who need long to read a card of two lines (#140).

const lessons = [1, 2, 3, 4] as const;
const cars = ['sedan', 'cuv'] as const;
const sources = ['keyboard', 'gamepad'] as const;
const starts: Readonly<Record<string, StartOffset>> = {
  'at the start': {},
  'too far right and turned left': { rightM: 0.2, aheadM: -0.3, leftRad: 0.05 },
  'too far left and turned right': { rightM: -0.2, aheadM: 0.3, leftRad: -0.05 },
};

/** Seconds from a cue to acting on it. */
const readers: Readonly<Record<string, Pick<Learner, 'delayS' | 'brakesToReadS'>>> = {
  'after 1.5 s': { delayS: () => 1.5 },
  'after 2 s': { delayS: () => 2 },
  'after 1 s on a stop and 3 s on the rest': { delayS: (cue) => cue === null || cue.action.startsWith('stop') ? 1 : 3 },
  'after 2 s standing still, braking at every new cue': { delayS: () => 2, brakesToReadS: 0.4 },
  'after 3 s standing still, braking at every new cue': { delayS: () => 3, brakesToReadS: 0.7 },
};

const drives = lessons.flatMap((lesson) => cars.flatMap((car) => sources.flatMap((source) =>
  Object.keys(starts).map((start) => ({ lesson, car, source, start })))));
const slow = drives.flatMap((one) => Object.keys(readers).map((acts) => ({ ...one, acts })));

describe('a learner who reads slowly', () => {
  it.each(casesNow(slow, ({ lesson, car, source, start, acts }) => lesson > 2 && start === 'at the start'
    && (acts === 'after 2 s' ? source === 'keyboard' : acts.startsWith('after 1 s') && source === 'gamepad' && car === 'sedan')))(
    'finishes lesson $lesson in the $car on a $source, acting $acts, $start', ({ lesson, car, source, start, acts }) => {
      const drive = followCues(lesson, car, { ...readers[acts], source, start: starts[start] }, 180);
      expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
      // Not round and round.
      expect(drive.cues.length).toBeLessThanOrEqual(25);
      // Corrected one move at a time: what the card says the car will look like is what the learner then sees.
      drive.cues.forEach(({ cue }, index) => {
        const [stop, rest] = drive.cues.slice(index + 1);
        if (!cue?.go || !stop?.cue || stop.cue.action !== 'stop' || !rest) return;
        const [, , leftDeg] = rest.place, metres = Math.hypot(rest.place[0] - drive.cues[index].place[0], rest.place[1] - drive.cues[index].place[1]);
        if (cue.watch.startsWith('parallel-')) expect(Math.abs(leftDeg), JSON.stringify(drive.cues)).toBeLessThan(6);
        if (cue.watch === 'angle-slight') expect(Math.abs(Math.abs(leftDeg) - 13), JSON.stringify(drive.cues)).toBeLessThan(9);
        if (cue.watch === 'cross-short') expect(metres, JSON.stringify(drive.cues)).toBeLessThan(1.6);
      });
    });

  // Three seconds is further than the car needs from one cue to the next: it need not finish, but it stays safe.
  it.each(casesNow(drives, ({ lesson, car, source, start }) => source === 'keyboard' && car === 'sedan'
    && (lesson === 1 ? start === 'too far right and turned left' : lesson === 4 && start === 'at the start')))(
    'keeps lesson $lesson in the $car on a $source safe and is never stuck, acting after 3 s, $start', ({ lesson, car, source, start }) => {
      const drive = followCues(lesson, car, { delayS: () => 3, source, start: starts[start] }, 180);
      expect(['finished', 'too slow'], JSON.stringify(drive.cues)).toContain(drive.outcome);
      if (drive.outcome !== 'finished') expect(drive.seconds - drive.cues.at(-1)!.atS, JSON.stringify(drive.cues)).toBeLessThan(30);
    });
});
