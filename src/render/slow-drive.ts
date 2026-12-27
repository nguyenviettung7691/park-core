/** Five sixths of 60 frames a second, whatever the display: 80 on a 120 Hz screen is not slow. */
const SLOW_FRAME_S = 1 / 50;
/** Not judged after a start or a resume: the browser and the graphics driver are still settling. */
const SETTLE_S = 3;
/** A frame counts as no more than this, as in the drive's own clock (src/clock.ts), so one long frame is not a slow second. */
const LONGEST_FRAME_S = 0.1;
/** Slow seconds, less the good ones since, that make a drive slow. */
const SLOW_SECONDS = 8;

/** Notices a drive whose frames stay slow for several seconds (#174). */
export interface SlowDrive {
  /** The drive starts or goes on after a pause. */
  restart(): void;
  /** One turn of the drive's loop took this long. Called for every frame: numbers only, nothing is allocated. */
  frame(elapsedS: number): void;
  /** How long a frame took in the slow seconds; null while the drive is not slow. */
  frameMs(): number | null;
}

export function createSlowDrive(): SlowDrive {
  const tally = {
    settleS: SETTLE_S,
    /** The second being counted. */
    secondS: 0, frames: 0,
    /** Up with a slow second, down with a good one: a burst from another program is forgotten again. */
    balance: 0,
    /** All slow seconds together. */
    slowS: 0, slowFrames: 0,
  };
  return {
    restart() {
      tally.settleS = SETTLE_S;
      tally.secondS = 0;
      tally.frames = 0;
    },
    frame(elapsedS) {
      const frameS = Math.min(elapsedS, LONGEST_FRAME_S);
      if (tally.settleS > 0) {
        tally.settleS -= frameS;
        return;
      }
      tally.secondS += frameS;
      tally.frames += 1;
      if (tally.secondS < 1) return;
      if (tally.secondS > tally.frames * SLOW_FRAME_S) {
        tally.balance = Math.min(2 * SLOW_SECONDS, tally.balance + 1);
        tally.slowS += tally.secondS;
        tally.slowFrames += tally.frames;
      } else tally.balance = Math.max(0, tally.balance - 1);
      tally.secondS = 0;
      tally.frames = 0;
    },
    frameMs: () => tally.balance >= SLOW_SECONDS ? tally.slowS / tally.slowFrames * 1000 : null,
  };
}
