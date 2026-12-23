/* Which part of the page a user guide picture keeps (#3). */

/** In CSS pixels from the top left of the viewport. */
export interface Box { x: number; y: number; width: number; height: number }

/** The smallest box around all of `boxes`. */
export function around(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x, y,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
  };
}

/** Throws when a part of `box` would not be in the picture. `what` names it in the message. */
export function requireInside(what: string, box: Box, frame: Box): void {
  // Layout gives fractions of a pixel.
  const inside = box.x > frame.x - 1 && box.y > frame.y - 1
    && box.x + box.width < frame.x + frame.width + 1 && box.y + box.height < frame.y + frame.height + 1;
  if (!inside) throw new Error(`${what} is outside the frame: ${JSON.stringify({ box, frame })}`);
}

/** `box` with `margin` more on every side, cut off at `limit`. */
export function withMargin(box: Box, margin: number, limit: Box): Box {
  const x = Math.max(box.x - margin, limit.x);
  const y = Math.max(box.y - margin, limit.y);
  return {
    x, y,
    width: Math.min(box.x + box.width + margin, limit.x + limit.width) - x,
    height: Math.min(box.y + box.height + margin, limit.y + limit.height) - y,
  };
}
