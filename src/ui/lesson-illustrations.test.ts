// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import type { StageId } from '../contracts';
import { vi } from '../messages';
import { createParkingIllustration } from './illustrations';
import { createLessonIllustration } from './lesson-illustrations';

afterEach(() => document.body.replaceChildren());
const stages = [1, 2, 3, 4, 5] as const satisfies readonly StageId[];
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

it('stage 1 drives forward, stages 2 and 4 reverse straight', () => {
  const first = createLessonIllustration(1, 'sedan');
  expect(part(first, 'path-forward')).toHaveLength(1);
  expect(part(first, 'path-reverse')).toHaveLength(0);
  for (const id of [2, 4] as const) {
    const svg = createLessonIllustration(id, 'sedan');
    const reverse = part(svg, 'path-reverse');
    expect(reverse.length).toBeGreaterThan(0);
    expect(reverse.every(isStraight)).toBe(true);
    expect(part(svg, 'path-forward')).toHaveLength(0);
  }
});

it('stage 4 shows one neighbour, pillars and a wheel stop', () => {
  const svg = createLessonIllustration(4, 'sedan');
  expect(part(svg, 'neighbour')).toHaveLength(1);
  expect(part(svg, 'pillar').length).toBeGreaterThan(0);
  expect(part(svg, 'wheel-stop')).toHaveLength(1);
});

it('parallel stages park against the right curb', () => {
  for (const id of [3, 5] as const) {
    const curb = part(createLessonIllustration(id, 'sedan'), 'curb');
    expect(curb).toHaveLength(1);
    expect(curb[0]!.getAttribute('data-side')).toBe('right');
  }
  const fifth = createLessonIllustration(5, 'sedan');
  expect(part(fifth, 'offset-start')).toHaveLength(1);
  expect(part(fifth, 'path-forward')).toHaveLength(1);
});

it('ids do not collide', () => {
  document.body.append(...stages.map((id) => createLessonIllustration(id, 'cuv')), createParkingIllustration(1));
  const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});

it('stage 5 starts straight with only a sideways offset', () => {
  const player = part(createLessonIllustration(5, 'sedan'), 'player')[0]!;
  expect(player.getAttribute('transform')).toMatch(/rotate\(0\)/);
});
