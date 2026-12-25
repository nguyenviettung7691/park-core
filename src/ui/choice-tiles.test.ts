// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { choicesOf, chosen } from '../test/menu-choices';
import { renderChoices } from './choice-tiles';

afterEach(() => document.body.replaceChildren());

const choices = [{ value: 'a', label: 'Một' }, { value: 'b', label: 'Hai' }] as const;

function mount(extra: { describedBy?: string } = {}) {
  const onChange = vi.fn();
  const controller = new AbortController();
  const group = renderChoices<'a' | 'b'>(document.body, {
    name: 'letters', legend: 'Chữ', choices, value: 'b', signal: controller.signal, onChange, ...extra,
  });
  return { group, onChange, controller };
}

it('is a named group of radio buttons with the current one checked', () => {
  const { group } = mount();
  expect(group.tagName).toBe('FIELDSET');
  expect(group.id).toBe('letters');
  expect(group.querySelector('legend')?.textContent).toBe('Chữ');
  expect(choicesOf(document, 'letters')).toEqual([['a', 'Một'], ['b', 'Hai']]);
  expect(chosen(document, 'letters')).toBe('b');
  const radios = [...group.querySelectorAll('input')];
  expect(radios.map(({ type, name, id }) => [type, name, id]))
    .toEqual([['radio', 'letters', 'letters-a'], ['radio', 'letters', 'letters-b']]);
});

it('reports the value that was picked', () => {
  const { onChange } = mount();
  document.querySelector<HTMLInputElement>('#letters-a')!.click();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith('a');
});

it('stops reporting once its screen is gone', () => {
  const { onChange, controller } = mount();
  controller.abort();
  document.querySelector<HTMLInputElement>('#letters-a')!.click();
  expect(onChange).not.toHaveBeenCalled();
});

it('is described by a note only when there is one', () => {
  expect(mount().group.hasAttribute('aria-describedby')).toBe(false);
  document.body.replaceChildren();
  expect(mount({ describedBy: 'note' }).group.getAttribute('aria-describedby')).toBe('note');
});

it('lets a choice draw its own face', () => {
  renderChoices(document.body, {
    name: 'icons', legend: 'Hình', value: 'x', signal: new AbortController().signal, onChange: vi.fn(),
    choices: [{ value: 'x', label: 'Có hình', decorate: (face) => face.prepend(document.createElement('img')) }],
  });
  const face = document.querySelector('#icons .choice-face')!;
  expect(face.firstElementChild?.tagName).toBe('IMG');
  expect(face.textContent).toBe('Có hình');
});
