/*
 * One timetable for all small pictures of a drive: the mirrors, the reversing camera, the 360° picture (#195).
 *
 * Each used to be drawn on a clock of its own, so every few frames they all fell on the same one, which then
 * was finished late. Here every frame gets its share of the work: as many pictures as fall due on average in the
 * time since the frame before. Over time each is drawn as often as its interval says, whatever the refresh rate,
 * but at most once in a frame.
 *
 * One more picture is one more entry in `intervalsMs`, and a draw where the caller goes through the due ones.
 */
export interface PictureTimetable<Id extends string> {
  /**
   * The pictures to draw in the frame at `nowMs`. One that was not in `shown` in the frame before is always among
   * them, so that it never opens on an old or empty picture.
   */
  next(nowMs: number, shown: ReadonlySet<Id>): ReadonlySet<Id>;
  /** Makes the next frame draw these, whatever else is due. */
  renew(...ids: readonly Id[]): void;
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
): PictureTimetable<Id> {
  const ids = Object.keys(intervalsMs) as Id[];
  /** One that is missing here is drawn at once. */
  const turns = new Map<Id, Turn>();
  let lastMs = Number.NEGATIVE_INFINITY;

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
        } else if (!turn) {
          turns.set(id, { drawnAtMs: nowMs, behind: 0 });
          due.add(id);
        } else {
          turn.behind += Math.min(1, passedMs / intervalsMs[id]);
          owed += turn.behind;
          waiting.push({ id, turn, urgency: (nowMs - turn.drawnAtMs) / intervalsMs[id] + BEHIND_WEIGHT * turn.behind });
        }
      }
      waiting.sort((a, b) => b.urgency - a.urgency);
      for (const { id, turn } of waiting.slice(0, Math.floor(owed + ROUNDING))) {
        turn.drawnAtMs = nowMs;
        turn.behind -= 1;
        due.add(id);
      }
      return due;
    },
    renew(...renewed) {
      for (const id of renewed) turns.delete(id);
    },
  };
}
