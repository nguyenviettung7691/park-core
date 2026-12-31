/*
 * One timetable for all small pictures of a drive: the mirrors, the reversing camera, the 360° picture (#195).
 *
 * Each used to be drawn on a clock of its own, so every few frames they all fell on the same one, which then
 * was finished late. Here every frame gets its share of the work: as many pictures as fall due on average in the
 * time since the frame before. Over time each is drawn as often as its interval says, whatever the refresh rate,
 * but at most once in a frame.
 *
 * One more picture is one more entry in `intervalsMs`, and a draw where the caller goes through the due ones. One that
 * takes too long to share a frame with some of the others is kept apart from them (#202).
 */
export interface PictureTimetable<Id extends string> {
  /**
   * The pictures to draw in the frame at `nowMs`. One that was not in `shown` in the frame before is always among
   * them, so that it never opens on an old or empty picture; but the one that is kept apart waits for the next frame
   * without the others.
   */
  next(nowMs: number, shown: ReadonlySet<Id>): ReadonlySet<Id>;
  /** Makes the next frame draw these, whatever else is due. */
  renew(...ids: readonly Id[]): void;
  /** From now on this one falls due as often as this says (#228). */
  pace(id: Id, intervalMs: number): void;
}

interface Turn {
  drawnAtMs: number;
  /** How many drawings it is behind (above 0) or ahead of its interval. */
  behind: number;
}

/** Against rounding: four quarters of a drawing are a whole one. */
const ROUNDING = 1e-6;
/**
 * The next one is the picture that has waited longest for its interval. That alone draws the ones with a short
 * interval too seldom on a fast screen, so being behind counts as well; more than this makes the waits uneven.
 */
const BEHIND_WEIGHT = 0.5;

export function createPictureTimetable<Id extends string>(
  intervalsMs: Readonly<Record<Id, number>>,
  /** `id` is never drawn in the same frame as one of `from`. */
  apart?: { readonly id: Id; readonly from: readonly Id[] },
): PictureTimetable<Id> {
  const ids = Object.keys(intervalsMs) as Id[];
  const intervals: Record<Id, number> = { ...intervalsMs };
  /** One that is missing here is drawn at once. */
  const turns = new Map<Id, Turn>();
  let lastMs = Number.NEGATIVE_INFINITY;
  const clashes = (id: Id, due: ReadonlySet<Id>) => apart !== undefined &&
    (id === apart.id ? apart.from.some((other) => due.has(other)) : due.has(apart.id) && apart.from.includes(id));

  return {
    next(nowMs, shown) {
      const passedMs = Math.max(0, nowMs - lastMs);
      lastMs = nowMs;
      const due = new Set<Id>();
      const waiting: { readonly id: Id; readonly turn: Turn; readonly urgency: number }[] = [];
      let owed = 0;
      for (const id of ids) {
        const turn = turns.get(id);
        if (!shown.has(id)) {
          turns.delete(id);
        } else if (!turn && id !== apart?.id) {
          turns.set(id, { drawnAtMs: nowMs, behind: 0 });
          due.add(id);
        } else {
          const now = turn ?? { drawnAtMs: Number.NEGATIVE_INFINITY, behind: 1 };
          if (turn) turn.behind += Math.min(1, passedMs / intervals[id]);
          else turns.set(id, now);
          owed += now.behind;
          waiting.push({ id, turn: now, urgency: (nowMs - now.drawnAtMs) / intervals[id] + BEHIND_WEIGHT * now.behind });
        }
      }
      waiting.sort((a, b) => b.urgency - a.urgency);
      let left = Math.floor(owed + ROUNDING);
      for (const { id, turn } of waiting) {
        if (left <= 0) break;
        if (clashes(id, due)) continue;
        left -= 1;
        turn.drawnAtMs = nowMs;
        turn.behind -= 1;
        due.add(id);
      }
      return due;
    },
    renew(...renewed) {
      for (const id of renewed) turns.delete(id);
    },
    pace(id, intervalMs) {
      intervals[id] = intervalMs;
    },
  };
}
