/** Enough to outvote the frames in which the pause panel is drawn; a third of a second at 60 Hz. */
const FRAMES = 20;

/**
 * Times the browser's frames while the app draws nothing, and reports the usual time between two of them:
 * how fast the screen, or a browser that saves energy, lets anything be. Returns a function that stops it.
 */
export function measureDisplayPace(done: (frameMs: number) => void): () => void {
  const intervals: number[] = [];
  let last: number | null = null;
  function frame(stamp: number) {
    if (last !== null) intervals.push(stamp - last);
    last = stamp;
    if (intervals.length < FRAMES) handle = requestAnimationFrame(frame);
    else done(intervals.sort((a, b) => a - b)[FRAMES / 2]!);
  }
  let handle = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(handle);
}
