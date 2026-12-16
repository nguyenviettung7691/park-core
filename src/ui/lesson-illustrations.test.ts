// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import type { StageId } from '../contracts';
import { vi } from '../messages';
import { createLessonIllustration } from './lesson-illustrations';

afterEach(() => document.body.replaceChildren());
const stages = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const satisfies readonly StageId[];
const part = (svg: SVGSVGElement, name: string) => [...svg.querySelectorAll(`[data-part="${name}"]`)];
const isStraight = (path: Element) => !/[AaCcQqSsTt]/.test(path.getAttribute('d') ?? '');

it('each stage has its accessible description', () => {
  for (const id of stages) {
    const svg = createLessonIllustration(id, 'sedan');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toBe(vi[`menuArtLabel${id}`]);
  }
});

it('player size follows the vehicle', () => {
  const sedan = part(createLessonIllustration(1, 'sedan'), 'player')[0]!;
  expect([sedan.getAttribute('data-width'), sedan.getAttribute('data-length')]).toEqual(['46', '100']);
  const cuv = part(createLessonIllustration(1, 'cuv'), 'player')[0]!;
  expect([cuv.getAttribute('data-width'), cuv.getAttribute('data-length')]).toEqual(['52', '106']);
});

it('stage 1 drives forward, stages 2 and 6 reverse straight', () => {
  const first = createLessonIllustration(1, 'sedan');
  expect(part(first, 'path-forward')).toHaveLength(1);
  expect(part(first, 'path-reverse')).toHaveLength(0);
  for (const id of [2, 6] as const) {
    const svg = createLessonIllustration(id, 'sedan');
    const reverse = part(svg, 'path-reverse');
    expect(reverse.length).toBeGreaterThan(0);
    expect(reverse.every(isStraight)).toBe(true);
    expect(part(svg, 'path-forward')).toHaveLength(0);
  }
});

it('stage 6 shows one neighbour, pillars and a wheel stop', () => {
  const svg = createLessonIllustration(6, 'sedan');
  expect(part(svg, 'neighbour')).toHaveLength(1);
  expect(part(svg, 'pillar').length).toBeGreaterThan(0);
  expect(part(svg, 'wheel-stop')).toHaveLength(1);
});

it('parallel stages park against the right curb', () => {
  for (const id of [4, 8, 9] as const) {
    const curb = part(createLessonIllustration(id, 'sedan'), 'curb');
    expect(curb).toHaveLength(1);
    expect(curb[0]!.getAttribute('data-side')).toBe('right');
  }
  const last = createLessonIllustration(9, 'sedan');
  expect(part(last, 'offset-start')).toHaveLength(1);
  expect(part(last, 'path-forward')).toHaveLength(1);
});

it('ids do not collide', () => {
  document.body.append(...stages.map((id) => createLessonIllustration(id, 'cuv')));
  const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});

it('stage 9 starts straight with only a sideways offset', () => {
  const player = part(createLessonIllustration(9, 'sedan'), 'player')[0]!;
  expect(player.getAttribute('transform')).toMatch(/rotate\(0\)/);
});

it('stage 3 pulls forward into a lay-by on the right with the indicator on', () => {
  const svg = createLessonIllustration(3, 'sedan');
  expect(part(svg, 'lay-by')).toHaveLength(1);
  expect(part(svg, 'lay-by')[0]!.getAttribute('data-side')).toBe('right');
  expect(part(svg, 'path-forward')).toHaveLength(1);
  expect(part(svg, 'path-reverse')).toHaveLength(0);
  expect(svg.querySelector('[data-part="player"] circle[fill="#fbbf24"]')).not.toBeNull();
});

it('stage 5 reverses into an alley bay on the right, behind which a car is parked', () => {
  const svg = createLessonIllustration(5, 'sedan');
  expect(part(svg, 'bay')).toHaveLength(1);
  expect(part(svg, 'bay')[0]!.getAttribute('data-side')).toBe('right');
  expect(part(svg, 'neighbour')).toHaveLength(1);
  expect(part(svg, 'path-reverse')).toHaveLength(1);
  expect(part(svg, 'path-reverse').every(isStraight)).toBe(false);
  expect(part(svg, 'path-forward')).toHaveLength(0);
  expect([...svg.querySelectorAll('text')].some((node) => node.textContent === 'R')).toBe(true);
});

const num = (node: Element, name: string) => Number(node.getAttribute(name));
const translateX = (node: Element) => Number(/translate\(([-\d.]+)/.exec(node.getAttribute('transform') ?? '')![1]);

it('stage 3 orders the verge trees as the park does: n3 behind the spawn, n4 past the footpath', () => {
  const svg = createLessonIllustration(3, 'sedan');
  const player = part(svg, 'player')[0]!;
  const rear = translateX(player) - num(player, 'data-length') / 2;
  const [behind, ahead] = part(svg, 'tree').sort((a, b) => num(a, 'cx') - num(b, 'cx'));
  const footpath = part(svg, 'footpath')[0]!;
  expect(num(behind!, 'cx') + num(behind!, 'r')).toBeLessThanOrEqual(rear);
  expect(num(ahead!, 'cx') - num(ahead!, 'r')).toBeGreaterThanOrEqual(num(footpath, 'x') + num(footpath, 'width'));
});

it('stage 5 draws house c4 at lane C\'s mouth to scale (22 px per metre from the bay start)', () => {
  const svg = createLessonIllustration(5, 'sedan');
  const bay = part(svg, 'bay')[0]!;
  const c4 = part(svg, 'house-c4')[0]!;
  // Bay starts at x = 0; c4's front is at x = 14.8.
  expect(num(c4, 'x')).toBeCloseTo(num(bay, 'x') + 14.8 * 22, -0.5);
});

it('stage 7 turns forward off the aisle into an angled bay on the right as a car passes behind', () => {
  const svg = createLessonIllustration(7, 'sedan');
  const target = part(svg, 'angled-bay').filter((node) => node.getAttribute('data-target') === 'true');
  expect(target).toHaveLength(1);
  expect(target[0]!.getAttribute('data-side')).toBe('right');
  expect(part(svg, 'angled-bay').length).toBeGreaterThan(1);
  expect(part(svg, 'path-forward')).toHaveLength(1);
  expect(part(svg, 'path-forward').every(isStraight)).toBe(false);
  expect(part(svg, 'path-reverse')).toHaveLength(0);
  expect(part(svg, 'passing-car')).toHaveLength(1);
  expect(svg.querySelector('[data-part="player"] circle[fill="#fbbf24"]')).not.toBeNull();
  expect([...svg.querySelectorAll('text')].some((node) => node.textContent === 'D')).toBe(true);
});

it('stage 7 draws the passing car wholly behind the learner\'s tail', () => {
  const translateY = (node: Element) =>
    Number(/translate\([-\d.]+ ([-\d.]+)\)/.exec(node.getAttribute('transform') ?? '')![1]);
  for (const vehicleId of ['sedan', 'cuv'] as const) {
    const svg = createLessonIllustration(7, vehicleId);
    const player = part(svg, 'player')[0]!;
    const passing = part(svg, 'passing-car')[0]!;
    // The passing car is drawn side-on (rotated 90 degrees): its top edge is half its width up.
    const passingWidth = num(passing.querySelector(':scope > rect[stroke]')!, 'width');
    expect(translateY(player) + num(player, 'data-length') / 2, vehicleId)
      .toBeLessThan(translateY(passing) - passingWidth / 2);
  }
});

it('stage 8 reverses into a gap between parked cars on a two-way street, pedestrians but no oncoming car', () => {
  const svg = createLessonIllustration(8, 'sedan');
  expect(part(svg, 'centre-line')).toHaveLength(1);
  expect(part(svg, 'parked').length).toBeGreaterThanOrEqual(2);
  expect(part(svg, 'path-reverse')).toHaveLength(1);
  expect(part(svg, 'path-reverse').every(isStraight)).toBe(false);
  expect(part(svg, 'path-forward')).toHaveLength(0);
  expect(part(svg, 'pedestrian')).toHaveLength(2);
  expect(part(svg, 'passing-car')).toHaveLength(0);
  expect(svg.querySelector('[data-part="player"] circle[fill="#fbbf24"]')).not.toBeNull();
  expect([...svg.querySelectorAll('text')].some((node) => node.textContent === 'R')).toBe(true);
});

it('stage 8 draws the crossing pedestrian on the kerb-side half, walking away from the kerb', () => {
  const svg = createLessonIllustration(8, 'sedan');
  // The north kerb is drawn below the dashed centre line; the mid-block crossing walks from the
  // kerb-side pavement (world z = +5.2) across to the far side (z = -5.2), i.e. up the drawing.
  const centreY = Number(/M0 (\d+)H/.exec(part(svg, 'centre-line')[0]!.getAttribute('d')!)![1]);
  const kerbY = Number(/M0 (\d+)H/.exec(part(svg, 'curb')[0]!.getAttribute('d')!)![1]);
  expect(kerbY).toBeGreaterThan(centreY);
  const crossing = part(svg, 'pedestrian').find((node) =>
    /^M\d+ \d+V\d+/.test(node.querySelector('path')!.getAttribute('d')!))!;
  expect(crossing).toBeDefined();
  const cy = Number(crossing.querySelector('circle')!.getAttribute('cy'));
  expect(cy).toBeGreaterThan(centreY);
  expect(cy).toBeLessThan(kerbY);
  const [, fromY, toY] = /^M\d+ (\d+)V(\d+)/.exec(crossing.querySelector('path')!.getAttribute('d')!)!;
  expect(Number(toY)).toBeLessThan(Number(fromY));
});
