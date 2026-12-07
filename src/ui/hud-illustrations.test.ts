// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createSensorArc, setSensorArc } from './hud-illustrations';

const zones = (svg: SVGSVGElement) =>
  [...svg.querySelectorAll<SVGPathElement>('path[data-zone]')];

describe('sensor arc', () => {
  it.each(['front', 'rear'] as const)('draws five zones for %s', (side) => {
    const svg = createSensorArc(side);
    expect(zones(svg).map((z) => z.dataset.zone)).toEqual(
      ['left-outer', 'left', 'center', 'right', 'right-outer'],
    );
    expect(svg.classList.contains('sensor-arc')).toBe(true);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelector('.sensor-arc-bumper')).not.toBeNull();
    expect(zones(svg).every((z) => z.dataset.band === 'clear')).toBe(true);
    expect(svg.textContent).toBe('');
  });

  it('mirrors the rear arc vertically', () => {
    expect(createSensorArc('front').querySelector('g')?.getAttribute('transform')).toBeNull();
    expect(createSensorArc('rear').querySelector('g')?.getAttribute('transform')).toContain('-1');
  });

  it('lights only the zone named by the sensor id suffix', () => {
    const svg = createSensorArc('rear');
    setSensorArc(svg, { id: 'rear-right-outer', band: 'red' });
    expect(zones(svg).map((z) => [z.dataset.zone, z.dataset.band])).toEqual([
      ['left-outer', 'clear'], ['left', 'clear'], ['center', 'clear'],
      ['right', 'clear'], ['right-outer', 'red'],
    ]);
  });

  it('moves the lit zone and clears with null', () => {
    const svg = createSensorArc('front');
    setSensorArc(svg, { id: 'front-center', band: 'yellow' });
    setSensorArc(svg, { id: 'front-left', band: 'green' });
    expect(zones(svg).filter((z) => z.dataset.band !== 'clear').map((z) => z.dataset.zone)).toEqual(['left']);
    setSensorArc(svg, null);
    expect(zones(svg).every((z) => z.dataset.band === 'clear')).toBe(true);
    expect(svg.textContent).toBe('');
  });

  it('keeps adjacent zones visibly apart including round caps', () => {
    const svg = createSensorArc('front');
    const strokeWidth = 4.5;
    const ends = zones(svg).map((z) => {
      const n = z.getAttribute('d')!.match(/-?\d+(\.\d+)?/g)!.map(Number);
      return { start: [n[0], n[1]], end: [n[n.length - 2], n[n.length - 1]] };
    });
    for (let i = 0; i < ends.length - 1; i++) {
      const gap = Math.hypot(ends[i].end[0] - ends[i + 1].start[0], ends[i].end[1] - ends[i + 1].start[1]);
      expect(gap).toBeGreaterThan(strokeWidth);
    }
  });
});
