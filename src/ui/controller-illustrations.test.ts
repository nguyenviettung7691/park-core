// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { vi } from '../messages';
import { createControllerIllustration, type CalibrationPart } from './controller-illustrations';

const PARTS: CalibrationPart[] = ['steering', 'throttle', 'brake', 'reverse', 'drive', 'look', 'look-stick'];
const KINDS = ['wheel', 'gamepad'] as const;

function labels(svg: SVGSVGElement): string[] {
  return [...svg.querySelectorAll('text[data-guide-label]')].map((t) => t.textContent ?? '');
}

describe('controller illustrations', () => {
  it('marks only the requested part active', () => {
    for (const kind of KINDS) {
      for (const part of PARTS) {
        const svg = createControllerIllustration(kind, part);
        const expected = kind === 'wheel' && part === 'look-stick' ? 'look' : part;
        expect(svg.getAttribute('data-highlighted-part')).toBe(expected);
        const active = [...svg.querySelectorAll('[data-active="true"]')];
        expect(active.length).toBeGreaterThan(0);
        for (const el of active) expect(el.getAttribute('data-part')).toBe(expected);
      }
    }
  });

  it('keeps role, label and kind', () => {
    const svg = createControllerIllustration('gamepad', 'look');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(
      `${vi.controllerIllustration} — ${vi.gamepadIllustration} — ${vi.calibrationPartLook}`,
    );
    expect(svg.getAttribute('data-controller-kind')).toBe('gamepad');
  });

  it('idle label omits the part segment', () => {
    const svg = createControllerIllustration('wheel', 'steering', { idle: true });
    expect(svg.getAttribute('aria-label')).toBe(
      `${vi.controllerIllustration} — ${vi.wheelIllustration}`,
    );
  });

  it('gamepad has a right stick and four face buttons in one look group', () => {
    const svg = createControllerIllustration('gamepad', 'look');
    expect(svg.querySelector('[data-part="look-stick"]')).not.toBeNull();
    expect(svg.querySelectorAll('[data-part="look"] circle')).toHaveLength(4);
  });

  it('wheel rotates with direction', () => {
    const transform = (direction?: 'left' | 'right') =>
      createControllerIllustration('wheel', 'steering', { direction })
        .querySelector('[data-part="steering"]')?.getAttribute('transform') ?? '';
    expect(transform('left')).toContain('rotate(-36');
    expect(transform('right')).toContain('rotate(36');
    expect(transform()).not.toContain('rotate');
  });

  it('stick shows an arrow for direction', () => {
    const svg = createControllerIllustration('gamepad', 'steering', { direction: 'left' });
    expect(svg.querySelector('[data-direction-cue="left"]')).not.toBeNull();
    expect(createControllerIllustration('gamepad', 'steering')
      .querySelector('[data-direction-cue]')).toBeNull();
  });

  it('filter ids are unique per instance', () => {
    const a = createControllerIllustration('gamepad', 'brake');
    const b = createControllerIllustration('gamepad', 'brake');
    const idA = a.querySelector('filter')?.id ?? '';
    const idB = b.querySelector('filter')?.id ?? '';
    expect(idA).not.toBe('');
    expect(idA).not.toBe(idB);
    expect(a.querySelector('[filter]')?.getAttribute('filter')).toBe(`url(#${idA})`);
    expect(b.querySelector('[filter]')?.getAttribute('filter')).toBe(`url(#${idB})`);
  });

  it('guide mode labels', () => {
    const pad = createControllerIllustration('gamepad', 'steering', { labels: true, idle: true });
    expect(labels(pad).sort()).toEqual([
      vi.guideSteer, vi.illusThrottleTrigger, vi.illusBrakeTrigger, 'R / D',
      vi.guideShifter, vi.guideHandbrake, vi.guideLook,
    ].sort());
    const wheel = createControllerIllustration('wheel', 'steering', { labels: true, idle: true });
    expect(labels(wheel).sort()).toEqual([
      vi.guideSteer, vi.illusThrottlePedal, vi.illusBrakePedal, 'R / D', vi.guideLook,
    ].sort());
    for (const svg of [pad, wheel]) {
      expect(svg.getAttribute('data-highlighted-part')).toBe('none');
      expect(svg.querySelector('[data-active]')).toBeNull();
    }
  });

  it('labels off by default', () => {
    expect(createControllerIllustration('gamepad', 'brake').querySelector('[data-guide-label]')).toBeNull();
  });
});
