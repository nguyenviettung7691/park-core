import { describe, expect, it } from 'vitest';
import { getPictureLayout, PICTURE_BORDER_PX } from './layout';

const both = { overhead: true, reversing: true };
/** Common window and screen shapes from 1280x720 to 2560x1440. */
const SIZES = [
  [1280, 720], [1280, 800], [1366, 768], [1280, 960], [1280, 1024], [1440, 900], [1536, 864], [1600, 900],
  [1600, 1200], [1680, 1050], [1920, 1080], [1920, 1200], [2048, 1152], [2560, 1080], [2560, 1440],
] as const;

describe('the pictures over the main view', () => {
  it('stand side by side at the bottom right, equally high', () => {
    expect(getPictureLayout(2560, 1440, both)).toEqual({
      overhead: { x: 2242, y: 1122, width: 300, height: 300 },
      reversing: { x: 1828, y: 1122, width: 400, height: 300 },
    });
  });

  it('have the corner to themselves when alone', () => {
    expect(getPictureLayout(1280, 720, { overhead: true, reversing: false })).toEqual({
      overhead: { x: 962, y: 402, width: 300, height: 300 }, reversing: null,
    });
    expect(getPictureLayout(1280, 720, { overhead: false, reversing: true })).toEqual({
      overhead: null, reversing: { x: 862, y: 402, width: 400, height: 300 },
    });
  });

  it.each(SIZES)('leave the dashboard its gear letter at %ix%i', (width, height) => {
    const { overhead, reversing } = getPictureLayout(width, height, both);
    expect(reversing!.x - PICTURE_BORDER_PX).toBeGreaterThanOrEqual(width / 2 + 0.2132 * height + 9);
    expect(reversing!.x + reversing!.width).toBeLessThan(overhead!.x - 2 * PICTURE_BORDER_PX);
    expect(reversing!.height).toBeGreaterThanOrEqual(160);
  });

  it('fit into small windows, and are gone from empty ones', () => {
    const { overhead, reversing } = getPictureLayout(390, 844, both);
    expect(reversing!.x).toBeGreaterThanOrEqual(18);
    expect(overhead!.x + overhead!.width).toBe(372);
    expect(getPictureLayout(300, 150, both).overhead!.y).toBeGreaterThanOrEqual(46);
    expect(getPictureLayout(0, 900, both)).toEqual({ overhead: null, reversing: null });
    expect(getPictureLayout(1280, 720, { overhead: false, reversing: false })).toEqual({ overhead: null, reversing: null });
  });
});

it.each([-1, NaN, Infinity])('rejects invalid layout dimensions: %s', (value) => {
  expect(() => getPictureLayout(value, 900, both)).toThrow(RangeError);
});
