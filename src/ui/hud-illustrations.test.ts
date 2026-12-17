// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createHudIcon, createSensorCar, formatNearest, setSensorCar } from './hud-illustrations';

const zones = (svg: SVGSVGElement, end: 'front' | 'rear') =>
  [...svg.querySelectorAll<SVGPathElement>(`g[data-end="${end}"] path[data-zone]`)];
const lit = (svg: SVGSVGElement, end: 'front' | 'rear') =>
  zones(svg, end).filter((z) => z.dataset.band !== 'clear').map((z) => [z.dataset.zone, z.dataset.band]);

describe('sensor car', () => {
  it('draws a body and five clear zones at each end', () => {
    const svg = createSensorCar();
    expect(svg.classList.contains('sensor-car')).toBe(true);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelector('.sensor-car-body')).not.toBeNull();
    for (const end of ['front', 'rear'] as const) {
      expect(zones(svg, end).map((z) => z.dataset.zone)).toEqual(
        ['left-outer', 'left', 'center', 'right', 'right-outer'],
      );
      expect(lit(svg, end)).toEqual([]);
    }
    expect(svg.textContent).toBe('');
  });

  it('mirrors the rear arc vertically', () => {
    const svg = createSensorCar();
    expect(svg.querySelector('g[data-end="front"]')?.getAttribute('transform')).toBeNull();
    expect(svg.querySelector('g[data-end="rear"]')?.getAttribute('transform')).toContain('-1');
  });

  it('lights only the zone named by each end, and clears with null', () => {
    const svg = createSensorCar();
    setSensorCar(svg,
      { id: 'front-left', band: 'yellow', distanceM: 1 },
      { id: 'rear-right-outer', band: 'green', distanceM: 2 });
    expect(lit(svg, 'front')).toEqual([['left', 'yellow']]);
    expect(lit(svg, 'rear')).toEqual([['right-outer', 'green']]);
    setSensorCar(svg, null, null);
    expect(lit(svg, 'front')).toEqual([]);
    expect(lit(svg, 'rear')).toEqual([]);
  });

  it('draws the stop band as red', () => {
    const svg = createSensorCar();
    setSensorCar(svg, { id: 'front-center', band: 'stop', distanceM: 0.2 }, null);
    expect(lit(svg, 'front')).toEqual([['center', 'red']]);
  });

  it('keeps adjacent zones visibly apart including round caps', () => {
    const strokeWidth = 4.5;
    const ends = zones(createSensorCar(), 'front').map((z) => {
      const n = z.getAttribute('d')!.match(/-?\d+(\.\d+)?/g)!.map(Number);
      return { start: [n[0], n[1]], end: [n[n.length - 2], n[n.length - 1]] };
    });
    for (let i = 0; i < ends.length - 1; i++) {
      const gap = Math.hypot(ends[i].end[0] - ends[i + 1].start[0], ends[i].end[1] - ends[i + 1].start[1]);
      expect(gap).toBeGreaterThan(strokeWidth);
    }
  });
});

describe('formatNearest', () => {
  it('reads 2.5m+ when nothing is detected', () => {
    expect(formatNearest(null, null)).toBe('2.5m+');
    expect(formatNearest({ id: 'front-center', band: 'clear', distanceM: null }, null)).toBe('2.5m+');
  });

  it('shows the nearest distance of either end with one decimal', () => {
    const front = { id: 'front-center', band: 'red', distanceM: 0.62 } as const;
    const rear = { id: 'rear-center', band: 'yellow', distanceM: 1.4 } as const;
    expect(formatNearest(front, rear)).toBe('0.6m');
    expect(formatNearest(null, rear)).toBe('1.4m');
  });
});

describe('HUD icons', () => {
  it.each(['parking-brake', 'throttle', 'brake'] as const)('draws a decorative %s icon', (name) => {
    const svg = createHudIcon(name);
    expect(svg.classList.contains('hud-icon')).toBe(true);
    expect(svg.dataset.icon).toBe(name);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(svg.querySelectorAll('path, rect, circle').length).toBeGreaterThan(0);
    expect(svg.textContent).toBe('');
  });
});
