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

/** `box` with `margin` more on every side. */
export function withMargin(box: Box, margin: number): Box {
  return {
    x: box.x - margin, y: box.y - margin, width: box.width + 2 * margin, height: box.height + 2 * margin,
  };
}

/** Where the number of an element goes: on its top-left corner, or clear of it above or below. */
export type MarkerPlace = 'corner' | 'above' | 'below';

/** The square of `size` in which the number of the element at `box` is drawn. */
export function markerBox(box: Box, place: MarkerPlace, size: number): Box {
  // Mostly outside the corner, so that it stays clear of the element's own text.
  if (place === 'corner') return { x: box.x - size * 0.7, y: box.y - size * 0.7, width: size, height: size };
  const gap = size / 5;
  return {
    x: box.x + (box.width - size) / 2,
    y: place === 'above' ? box.y - gap - size : box.y + box.height + gap,
    width: size, height: size,
  };
}
