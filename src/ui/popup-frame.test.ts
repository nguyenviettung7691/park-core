// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi as vitest } from 'vitest';
import { createPopupFrame, trapFocus } from './popup-frame';
import { vi } from '../messages';

afterEach(() => document.body.replaceChildren());

function mount(onClose = () => {}, controller = new AbortController()) {
  const screen = document.createElement('section');
  document.body.append(screen);
  const frame = createPopupFrame(screen, { context: 'Cài đặt', onClose, signal: controller.signal });
  return { screen, frame, controller };
}

describe('createPopupFrame', () => {
  it('builds the frame', () => {
    const { screen, frame } = mount();
    expect(screen.classList.contains('game-popup')).toBe(true);
    expect(screen.classList.contains('app-popup')).toBe(true);
    expect(screen.querySelectorAll('.popup-corner[aria-hidden="true"]')).toHaveLength(4);
    expect(screen.querySelector('.popup-hairline')).not.toBeNull();
    const wordmark = screen.querySelector('header.popup-header .popup-wordmark')!;
    expect(wordmark.textContent).toBe(vi.appTitle);
    expect(wordmark.tagName).not.toBe('H1');
    expect(frame.context.textContent).toBe('Cài đặt');
    expect(screen.querySelector('.popup-close')!.getAttribute('aria-label')).toBe(vi.popupClose);
    expect(screen.lastElementChild).toBe(frame.body);
    expect(frame.body.className).toBe('popup-body');
  });

  it('close calls onClose until the signal aborts', () => {
    const onClose = vitest.fn();
    const { screen, controller } = mount(onClose);
    const close = screen.querySelector<HTMLButtonElement>('.popup-close')!;
    close.click();
    expect(onClose).toHaveBeenCalledTimes(1);
    controller.abort();
    close.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('trapFocus', () => {
  function setup() {
    const screen = document.createElement('section');
    screen.innerHTML = '<button id="a">a</button><input id="b"><button id="c">c</button>';
    document.body.append(screen);
    const onEscape = vitest.fn();
    trapFocus(screen, onEscape, new AbortController().signal);
    return { screen, onEscape };
  }
  const press = (target: HTMLElement, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  it('Escape calls onEscape and prevents default', () => {
    const { screen, onEscape } = setup();
    const event = press(screen.querySelector<HTMLElement>('#a')!, { code: 'Escape', key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('Tab on the last focusable wraps to the first', () => {
    const { screen } = setup();
    const last = screen.querySelector<HTMLElement>('#c')!;
    last.focus();
    expect(press(last, { key: 'Tab' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(screen.querySelector('#a'));
  });

  it('Tab wrap skips hidden buttons', () => {
    const { screen } = setup();
    const hidden = document.createElement('button');
    hidden.id = 'd';
    hidden.hidden = true;
    screen.append(hidden);
    const last = screen.querySelector<HTMLElement>('#c')!;
    last.focus();
    expect(press(last, { key: 'Tab' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(screen.querySelector('#a'));
    const first = screen.querySelector<HTMLElement>('#a')!;
    press(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('Tab wraps from a last link to the first focusable', () => {
    const { screen } = setup();
    screen.insertAdjacentHTML('beforeend', '<a id="d" href="https://example.com">d</a>');
    const first = screen.querySelector<HTMLElement>('#a')!;
    const link = screen.querySelector<HTMLElement>('#d')!;
    link.focus();
    expect(press(link, { key: 'Tab' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    press(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(link);
  });

  it('Shift+Tab on the first focusable wraps to the last', () => {
    const { screen } = setup();
    const first = screen.querySelector<HTMLElement>('#a')!;
    first.focus();
    expect(press(first, { key: 'Tab', shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(screen.querySelector('#c'));
  });

  it('a link takes part in the Tab loop', () => {
    const { screen } = setup();
    const link = document.createElement('a');
    link.href = '/guide/x.pdf';
    screen.append(link);
    const first = screen.querySelector<HTMLElement>('#a')!;
    link.focus();
    expect(press(link, { key: 'Tab' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(press(first, { key: 'Tab', shiftKey: true }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(link);
  });
});
