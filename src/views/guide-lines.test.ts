import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from 'three';
import { profiles } from '../vehicle/profiles';
import { createGuideLines } from './guide-lines';
import { distanceGuides, type Spot } from './reversing-camera';

/** The corners in use, in pixels from the top left. */
function corners(geometry: BufferGeometry, width: number, height: number) {
  const { position, tint } = geometry.attributes;
  const count = geometry.drawRange.count / 3 + 2;
  return Array.from({ length: count }, (_, i) => ({
    x: (position!.getX(i) + 1) / 2 * width, y: (1 - position!.getY(i)) / 2 * height,
    color: [tint!.getX(i), tint!.getY(i), tint!.getZ(i)],
  }));
}

describe('the guide lines on the camera screen (#201)', () => {
  const [width, height, widthPx] = [512, 384, 10];
  const make = () => createGuideLines(profiles.sedan, { width, height, widthPx });

  it('runs along each distance line, half its width to either side', () => {
    const lines = make();
    const drawn = corners(lines.mesh.geometry, width, height);
    for (const { line } of distanceGuides(profiles.sedan)) {
      // Not at the bends and ends.
      for (const i of [5, 20, 35]) {
        const [x, y] = [line[i]![0] * width, line[i]![1] * height];
        const away = drawn.map((corner) => Math.hypot(corner.x - x, corner.y - y)).sort((a, b) => a - b);
        expect(away[0]).toBeCloseTo(widthPx / 2, 1);
        expect(away[1]).toBeCloseTo(widthPx / 2, 1);
      }
    }
    lines.dispose();
  });

  it('draws the way the car will take in white, and takes the last one away', () => {
    const lines = make();
    const fixed = lines.mesh.geometry.drawRange.count;
    const way = (x: number): Spot[] => [[x, 0.9], [x, 0.5], [x, 0.2]];
    lines.path({ left: way(0.3), right: way(0.7) });
    const both = corners(lines.mesh.geometry, width, height);
    for (const x of [0.3, 0.7]) {
      const near = both.filter((corner) => Math.abs(corner.x - x * width) <= widthPx / 2 + 0.01 && Math.abs(corner.y - height / 2) < 1);
      expect(near.length).toBeGreaterThanOrEqual(2);
      expect(near.at(-1)!.color).toEqual([1, 1, 1]);
    }
    lines.path({ left: way(0.4), right: [] });
    expect(lines.mesh.geometry.drawRange.count).toBeLessThan(both.length * 3);
    lines.path({ left: [], right: [[0.5, 0.5]] });
    expect(lines.mesh.geometry.drawRange.count).toBe(fixed);
    lines.dispose();
  });

  it('never runs from the end of one line to the start of the next', () => {
    const lines = make();
    lines.path({ left: [[0.1, 0.1], [0.1, 0.2]], right: [[0.9, 0.1], [0.9, 0.2]] });
    const drawn = corners(lines.mesh.geometry, width, height);
    // Two corners stand side by side. What joins two lines has no width.
    for (let i = 0; i + 3 < drawn.length; i += 2) {
      const [a, b, c, d] = drawn.slice(i, i + 4) as [typeof drawn[0], typeof drawn[0], typeof drawn[0], typeof drawn[0]];
      const long = Math.hypot(c.x - a.x, c.y - a.y);
      const wide = Math.max(Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(d.x - c.x, d.y - c.y));
      if (long > 60) expect(wide).toBeLessThan(0.01);
    }
    lines.dispose();
  });
});
