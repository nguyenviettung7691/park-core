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

/** The same numbers on every run, from 0 to 1. */
function sequence(seed: number): () => number {
  let state = seed * 7919 + 13;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// Nobody is late by the same time twice. These learners are drawn at random, not chosen.
const uneven = lessons.flatMap((lesson) => cars.flatMap((car) => Array.from({ length: 12 }, (_, seed) => ({ lesson, car, seed }))));

describe('a learner who is late by a different time at every cue', () => {
  it.each(casesNow(uneven, ({ lesson, car, seed }) => lesson > 2 && seed < 2 && (car === 'sedan') === (seed === 0)))(
    'finishes lesson $lesson in the $car (learner $seed)', ({ lesson, car, seed }) => {
      const random = sequence(seed + 100 * lesson + (car === 'cuv' ? 50 : 0));
      const between = (low: number, high: number) => low + (high - low) * random();
      const stopS = between(0.3, 2), restS = between(0.3, 3), partly = between(0, 0.4);
      const learner: Learner = {
        delayS: (cue) => (cue === null || cue.action.startsWith('stop') ? stopS : restS) * (1 + between(-partly, partly)),
        source: seed % 2 ? 'gamepad' : 'keyboard',
        // Not to the right: the passing car of lesson 4 needs the room.
        start: { rightM: between(-0.25, 0), aheadM: between(-0.35, 0.35), leftRad: between(-0.05, 0.05) },
      };
      const drive = followCues(lesson, car, learner, 240);
      expect(drive.outcome, JSON.stringify({ stopS, restS, partly, ...learner, cues: drive.cues })).toBe('finished');
      expect(drive.cues.length).toBeLessThanOrEqual(40);
    });

  // Two learners who once went wrong, with the seconds they took for one cue after the other.
  const lateBy = (times: readonly number[]) => {
    let cue = 0;
    return () => times[cue++ % times.length];
  };
  it('brakes half as late again as before, and does not hit the car in front', () => {
    const drive = followCues(4, 'cuv', {
      delayS: lateBy([2.12354, 2.94142, 1.23477, 3.20595, 3.04884, 2.33315]), source: 'keyboard', start: { rightM: 0.21556102053727955, aheadM: -0.24395867767743765, leftRad: -0.0433223067317158 },
    }, 240);
    expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
  });

  it('is stopped early the first time too, once it is known that they turn the wheel late', () => {
    const drive = followCues(1, 'sedan', {
      delayS: lateBy([2.99361, 3.88601, 2.16691]), source: 'keyboard',
      start: { rightM: -0.1524814508156851, aheadM: -0.09643898853100835, leftRad: -0.04150919926352799 },
    }, 240);
    expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
  });

  it('is not sent to and fro through a place too short for them to stop in', () => {
    const drive = followCues(3, 'sedan', {
      delayS: lateBy([
        1.54899, 1.44661, 1.40238, 1.11153, 1.52195, 1.25094, 1.44298, 1.26834, 1.05637, 1.82443, 1.51803, 1.50378,
        1.84813, 1.32153, 1.23946, 1.48744, 1.31688, 1.07754, 1.33368, 1.5477, 1.40396, 1.59248, 1.29061, 1.08158,
      ]),
      source: 'gamepad', start: { rightM: -0.04470631678123027, aheadM: -0.22946880725212393, leftRad: -0.00019607325084507188 },
    }, 240);
    expect(drive.outcome, JSON.stringify(drive.cues)).toBe('finished');
    expect(drive.cues.length).toBeLessThanOrEqual(25);
  });
});
