import { describe, expect, it } from 'vitest';
import { createPictureTimetable } from './picture-timetable';

/** As in cameras.ts at high quality. The path estimate takes a turn like a picture (#217). */
const PICTURES = {
  rear: 1000 / 15, left: 1000 / 15, right: 1000 / 15, path: 1000 / 30, reversing: 1000 / 30, surround: 1000 / 45,
} as const;
type Id = keyof typeof PICTURES;
const ALL = new Set(Object.keys(PICTURES) as Id[]);

/** Starts of the frames of a screen, each up to 6 % of a frame early or late. */
const frameTimes = (hz: number, seconds: number): number[] =>
  Array.from({ length: Math.round(hz * seconds) }, (_, i) => (i + 0.06 * Math.sin(i * 2.4)) * 1000 / hz);

/** How often each picture was drawn before #195: whenever its interval had passed, on a clock of its own. */
function onClocksOfTheirOwn(times: readonly number[], intervalMs: number): number {
  let count = 0, last = Number.NEGATIVE_INFINITY;
  for (const time of times) if (time - last >= intervalMs) { count++; last = time; }
  return count;
}

describe('createPictureTimetable', () => {
  it.each([20, 30, 45, 50, 59.95, 60, 75, 90, 100, 120, 144, 165, 240])(
    'spreads the pictures evenly at %s Hz, none less often than on a clock of its own', (hz) => {
      const times = frameTimes(hz, 20);
      const timetable = createPictureTimetable(PICTURES);
      const frames = times.map((time) => [...timetable.next(time, ALL)]);
      expect(frames[0]).toHaveLength(ALL.size);

      // What a frame has to draw on average, one more for the odd ones. A screen's frames are not all the same length.
      const average = [...ALL].reduce((sum, id) => sum + Math.min(1, 1000 / hz / PICTURES[id]), 0);
      const most = Math.max(...frames.slice(1).map((drawn) => drawn.length));
      expect(most).toBeLessThanOrEqual(Math.min(ALL.size, Math.ceil(average * 1.13)));

      for (const id of ALL) {
        const drawn = times.filter((_, i) => frames[i]!.includes(id));
        expect(drawn.length, id).toBeGreaterThanOrEqual(onClocksOfTheirOwn(times, PICTURES[id]) - 1);
        const gaps = drawn.slice(1).map((time, i) => time - drawn[i]!);
        // At the usual 60 Hz never older than on a clock of its own: its interval and the frame it just missed.
        const mostMs = (hz === 60 || hz === 59.95 ? 1 : 1.5) * PICTURES[id] + 1.15 * 1000 / hz;
        expect(Math.max(...gaps), id).toBeLessThanOrEqual(mostMs);
      }
    });

  it('has at 60 Hz two and three turns in every other frame, and two without the path estimate', () => {
    for (const [shown, most, average] of [[ALL, 3, 2.5], [new Set([...ALL].filter((id) => id !== 'path')), 2, 2]] as const) {
      const timetable = createPictureTimetable(PICTURES);
      const counts = Array.from({ length: 240 }, (_, i) => timetable.next(i * 1000 / 60, shown).size).slice(1);
      expect(Math.max(...counts)).toBe(most);
      expect(Math.min(...counts)).toBe(2);
      expect(counts.reduce((sum, count) => sum + count, 0) / counts.length).toBeCloseTo(average, 1);
    }
  });

  it('draws a picture at once when it comes on, and takes nothing from the others for it', () => {
    const timetable = createPictureTimetable(PICTURES);
    const mirrors = new Set<Id>(['rear', 'left', 'right']);
    const times = frameTimes(60, 4);
    const without = times.map((time) => timetable.next(time, mirrors));
    const other = createPictureTimetable(PICTURES);
    const on = new Set<Id>([...mirrors, 'reversing']);
    times.forEach((time, i) => {
      // It is on in every tenth frame only.
      const drawn = other.next(time, i % 10 === 0 ? on : mirrors);
      expect(drawn.has('reversing')).toBe(i % 10 === 0);
      expect([...drawn].filter((id) => id !== 'reversing')).toEqual([...without[i]!]);
    });
  });

  it('draws a picture as often as its new pace says from the moment it changes, and the others as before (#228)', () => {
    const timetable = createPictureTimetable(PICTURES), times = frameTimes(60, 30);
    const paces = [15, 10, 2, 15] as const, part = times.length / paces.length;
    const frames = times.map((time, i) => {
      for (const id of ['rear', 'left', 'right'] as const) timetable.pace(id, 1000 / paces[Math.floor(i / part)]!);
      return timetable.next(time, ALL);
    });
    paces.forEach((hz, k) => {
      const [from, to] = [Math.ceil(k * part), Math.floor((k + 1) * part)];
      const seconds = (to - from) / 60, now = frames.slice(Math.max(1, from), to);
      for (const id of ['rear', 'left', 'right'] as const) {
        const drawnAt = now.flatMap((drawn, i) => (drawn.has(id) ? [i] : []));
        expect(Math.abs(drawnAt.length - hz * seconds), `${id} ${hz}`).toBeLessThanOrEqual(1);
        // It does not wait out the old pace first.
        expect(drawnAt[0]! / 60, `${id} ${hz}`).toBeLessThanOrEqual(1.5 / hz + 2 / 60);
      }
      expect(Math.abs(now.filter((drawn) => drawn.has('reversing')).length - 30 * seconds)).toBeLessThanOrEqual(1);
      expect(Math.max(...now.map((drawn) => drawn.size))).toBeLessThanOrEqual(3);
    });
  });

  it('draws a renewed picture in the next frame, even at the same time', () => {
    const timetable = createPictureTimetable(PICTURES);
    timetable.next(0, ALL);
    expect(timetable.next(0, ALL).size).toBe(0);
    timetable.renew('left', 'reversing');
    expect([...timetable.next(0, ALL)]).toEqual(['left', 'reversing']);
    expect(timetable.next(0, ALL).size).toBe(0);
  });

  it('draws each picture once after a long stop, and is even again from then on', () => {
    const timetable = createPictureTimetable(PICTURES);
    for (const time of frameTimes(60, 1)) timetable.next(time, ALL);
    expect(timetable.next(60_000, ALL).size).toBe(ALL.size);
    const after = frameTimes(60, 2).slice(1).map((time) => timetable.next(60_000 + time, ALL).size);
    expect(Math.max(...after)).toBeLessThanOrEqual(3);
  });

  it('finds room for one more picture', () => {
    const more = { ...PICTURES, extra: 1000 / 15 };
    const all = new Set(Object.keys(more) as (keyof typeof more)[]);
    const timetable = createPictureTimetable(more);
    const frames = frameTimes(60, 10).map((time) => timetable.next(time, all));
    expect(Math.max(...frames.slice(1).map((drawn) => drawn.size))).toBe(3);
    expect(frames.filter((drawn) => drawn.has('extra')).length).toBeGreaterThanOrEqual(149);
  });

  describe('with a picture that is never drawn together with some of the others (#202)', () => {
    const MORE = { ...PICTURES, round: 100 };
    type More = keyof typeof MORE;
    const MIRRORS = ['rear', 'left', 'right'] as const;
    const IN_CAR = new Set<More>([...MIRRORS, 'round']), EVERYTHING = new Set(Object.keys(MORE) as More[]);
    const create = () => createPictureTimetable<More>(MORE, { id: 'round', from: MIRRORS });
    const clashes = (drawn: ReadonlySet<More>) => drawn.has('round') && MIRRORS.some((id) => drawn.has(id));

    it.each([30, 45, 60, 75, 120, 144, 240])('keeps them apart at %s Hz, and draws none of them less often', (hz) => {
      for (const shown of [IN_CAR, EVERYTHING]) {
        const times = frameTimes(hz, 20), timetable = create();
        const frames = times.map((time) => timetable.next(time, shown));
        expect(frames.filter(clashes)).toEqual([]);
        for (const id of shown) {
          const drawn = times.filter((_, i) => frames[i]!.has(id));
          expect(drawn.length, id).toBeGreaterThanOrEqual(onClocksOfTheirOwn(times, MORE[id]) - 1);
          const gaps = drawn.slice(1).map((time, i) => time - drawn[i]!);
          expect(Math.max(...gaps), id).toBeLessThanOrEqual(1.5 * MORE[id] + 2.2 * 1000 / hz);
        }
      }
    });

    it('still draws all of them on a computer that is too slow for it', () => {
      const times = frameTimes(20, 20), timetable = create();
      const frames = times.map((time) => timetable.next(time, IN_CAR));
      expect(frames.filter(clashes)).toEqual([]);
      for (const id of IN_CAR) expect(frames.filter((drawn) => drawn.has(id)).length, id).toBeGreaterThan(20 * 5);
    });

    it('draws it in the frame after it comes on where the others are due as well, or at once', () => {
      const start = create();
      expect([...start.next(0, IN_CAR)]).toEqual(MIRRORS);
      expect([...start.next(1000 / 60, IN_CAR)]).toEqual(['round']);

      const mirrors = new Set<More>(MIRRORS);
      for (let quiet = 1; quiet < 30; quiet++) {
        const timetable = create();
        for (let i = 0; i < quiet; i++) timetable.next(i * 1000 / 60, mirrors);
        expect([...timetable.next(quiet * 1000 / 60, IN_CAR)]).toEqual(['round']);
      }
    });

    it('draws it after the others when all are renewed', () => {
      const timetable = create();
      for (const time of frameTimes(60, 1)) timetable.next(time, IN_CAR);
      timetable.renew(...IN_CAR);
      expect([...timetable.next(1000, IN_CAR)]).toEqual(MIRRORS);
      expect([...timetable.next(1000 + 1000 / 60, IN_CAR)]).toEqual(['round']);
    });
  });
});
