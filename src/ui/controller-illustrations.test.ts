// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { vi } from '../messages';
import { createControllerIllustration, type CalibrationPart } from './controller-illustrations';

const PARTS: CalibrationPart[] = [
  'steering', 'throttle', 'brake', 'reverse', 'drive', 'look', 'look-stick',
  'signal-left', 'signal-right', 'recenter', 'pause', 'mirror', 'headlights', 'wipers',
  'seatbelt', 'hazard', 'ignition', 'acknowledge', 'view-camera', 'view-360', 'view-trajectory', 'view-sensors', 'view-reversing',
];
const NEW_PARTS: CalibrationPart[] = ['signal-left', 'signal-right', 'recenter', 'pause', 'mirror'];
const KINDS = ['wheel', 'gamepad'] as const;

function labels(svg: SVGSVGElement): string[] {
  return [...svg.querySelectorAll('text[data-guide-label]')].map((t) => t.textContent ?? '');
}

describe('controller illustrations', () => {
  it('marks only the requested part active', () => {
    for (const kind of KINDS) {
      for (const part of PARTS) {
        const svg = createControllerIllustration(kind, part);
        const expected = kind === 'wheel' && (part === 'look-stick' || part === 'recenter') ? 'look'
          : kind === 'gamepad' && (part === 'reverse' || part === 'drive') ? 'none' : part;
        expect(svg.getAttribute('data-highlighted-part')).toBe(expected);
        const active = [...svg.querySelectorAll('[data-active="true"]')];
        if (expected === 'none') { expect(active).toHaveLength(0); continue; }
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

  it('gamepad "look around" leader ends at the look stick, clear of the face buttons', () => {
    const svg = createControllerIllustration('gamepad', 'steering', { labels: true, idle: true });
    const label = [...svg.querySelectorAll('text[data-guide-label]')].find((t) => t.textContent === vi.guideLook)!;
    const leader = label.previousElementSibling!;
    expect(leader.classList.contains('ci-leader')).toBe(true);
    const points = (leader.getAttribute('points') ?? '').trim().split(/\s+/).map((p) => p.split(',').map(Number));
    const [endX, endY] = points.at(-1)!;
    const stick = svg.querySelector('[data-part="look-stick"]')!.getAttribute('transform')!;
    const [, sx, sy] = /translate\((\S+) (\S+)\)/.exec(stick)!.map(Number);
    expect(Math.hypot(endX! - sx!, endY! - sy!)).toBeLessThanOrEqual(15);
    // Face buttons sit in the look group at translate(268 114); no leader segment may cross one.
    const [, gx, gy] = /translate\((\S+) (\S+)\)/
      .exec(svg.querySelector('[data-part="look"]')!.getAttribute('transform')!)!.map(Number);
    for (const face of svg.querySelectorAll('[data-part="look"] circle')) {
      const cx = gx! + Number(face.getAttribute('cx'));
      const cy = gy! + Number(face.getAttribute('cy'));
      const r = Number(face.getAttribute('r'));
      for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1]!;
        const [bx, by] = points[i]!;
        const t = Math.max(0, Math.min(1, ((cx - ax!) * (bx! - ax!) + (cy - ay!) * (by! - ay!)) /
          ((bx! - ax!) ** 2 + (by! - ay!) ** 2)));
        const distance = Math.hypot(ax! + t * (bx! - ax!) - cx, ay! + t * (by! - ay!) - cy);
        expect(distance).toBeGreaterThan(r);
      }
    }
  });

  it('gamepad has a right stick and X/Y/B face buttons in one look group', () => {
    const svg = createControllerIllustration('gamepad', 'look');
    expect(svg.querySelector('[data-part="look-stick"]')).not.toBeNull();
    expect(svg.querySelectorAll('[data-part="look"] circle')).toHaveLength(3);
  });

  it('gamepad draws Xbox parts', () => {
    const svg = createControllerIllustration('gamepad', 'steering');
    for (const part of ['signal-left', 'signal-right', 'look', 'recenter', 'pause', 'mirror']) {
      expect(svg.querySelector(`[data-part="${part}"]`), part).not.toBeNull();
    }
    const texts = [...svg.querySelectorAll('text')].map((t) => t.textContent);
    for (const letter of ['A', 'B', 'X', 'Y']) expect(texts).toContain(letter);
    const look = [...svg.querySelectorAll('[data-part="look"] text')].map((t) => t.textContent).sort();
    expect(look).toEqual(['B', 'X', 'Y']);
    const handbrake = svg.querySelector('[data-part="handbrake"]')!;
    expect(handbrake.querySelectorAll('circle')).toHaveLength(1);
    expect(handbrake.textContent).toContain('A');
  });

  it('gamepad has no R/D parts', () => {
    const svg = createControllerIllustration('gamepad', 'steering');
    expect(svg.querySelector('[data-part="reverse"]')).toBeNull();
    expect(svg.querySelector('[data-part="drive"]')).toBeNull();
  });

  it('wheel keeps R/D and adds signal/pause/mirror parts', () => {
    const svg = createControllerIllustration('wheel', 'steering');
    for (const part of ['reverse', 'drive', 'signal-left', 'signal-right', 'pause', 'mirror']) {
      expect(svg.querySelector(`[data-part="${part}"]`), part).not.toBeNull();
    }
  });

  it('highlighting a new part sets data-active', () => {
    for (const kind of KINDS) {
      for (const part of NEW_PARTS) {
        const svg = createControllerIllustration(kind, part);
        const target = kind === 'wheel' && part === 'recenter' ? 'look' : part;
        expect(svg.querySelector(`[data-part="${target}"]`)?.getAttribute('data-active'), `${kind} ${part}`).toBe('true');
      }
    }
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
      vi.guideSteer, vi.illusThrottleTrigger, vi.illusBrakeTrigger,
      vi.guideShifter, vi.guideHandbrake, vi.guideLook,
      vi.guideSignals, vi.guidePauseMirror, vi.guideRecenter, vi.guideLookFace, vi.guideLamps,
      vi.guideConfirm, vi.guideViews,
    ].sort());
    const wheel = createControllerIllustration('wheel', 'steering', { labels: true, idle: true });
    expect(labels(wheel).sort()).toEqual([
      vi.guideSteer, vi.illusThrottlePedal, vi.illusBrakePedal, 'R / D', vi.guideLook,
      vi.guideWheelExtras,
    ].sort());
    for (const svg of [pad, wheel]) {
      expect(svg.getAttribute('data-highlighted-part')).toBe('none');
      expect(svg.querySelector('[data-active]')).toBeNull();
    }
  });

  it('guide mode shows the new callouts', () => {
    const pad = labels(createControllerIllustration('gamepad', 'steering', { labels: true, idle: true }));
    for (const text of [vi.guideSignals, vi.guidePauseMirror, vi.guideRecenter]) expect(pad).toContain(text);
    expect(labels(createControllerIllustration('wheel', 'steering', { labels: true, idle: true })))
      .toContain(vi.guideWheelExtras);
  });

  it('guide mode shows the L3 lamps callout', () => {
    const pad = labels(createControllerIllustration('gamepad', 'steering', { labels: true, idle: true }));
    expect(pad).toContain(vi.guideLamps);
    expect(vi.guideLamps).toBe('L3: đèn pha · giữ L3: gạt mưa');
  });

  it('highlighting headlights or wipers sets data-active', () => {
    for (const kind of KINDS) {
      for (const part of ['headlights', 'wipers'] as const) {
        const svg = createControllerIllustration(kind, part);
        expect(svg.getAttribute('data-highlighted-part')).toBe(part);
        expect(svg.querySelector(`[data-part="${part}"][data-active="true"]`)).not.toBeNull();
      }
    }
  });

  it('highlighting a secondary switch sets data-active (#100)', () => {
    for (const kind of KINDS) {
      for (const part of ['seatbelt', 'hazard', 'ignition', 'acknowledge', 'view-camera', 'view-360', 'view-trajectory', 'view-sensors', 'view-reversing'] as const) {
        const svg = createControllerIllustration(kind, part);
        expect(svg.getAttribute('data-highlighted-part')).toBe(part);
        expect(svg.querySelector(`[data-part="${part}"][data-active="true"]`)).not.toBeNull();
      }
    }
  });

  it('draws the active part over the parts that share its place', () => {
    for (const part of ['hazard', 'acknowledge', 'view-camera'] as const) {
      const svg = createControllerIllustration('gamepad', part);
      expect([...svg.querySelectorAll('[data-part]')].at(-1)?.getAttribute('data-part'), part).toBe(part);
    }
  });

  it('labels off by default', () => {
    expect(createControllerIllustration('gamepad', 'brake').querySelector('[data-guide-label]')).toBeNull();
  });
});
