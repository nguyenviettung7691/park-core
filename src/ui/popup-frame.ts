import { vi } from '../messages';

export interface PopupFrameOptions {
  readonly context: string;
  readonly onClose: () => void;
  readonly signal: AbortSignal;
}

const FOCUSABLE = 'a[href]:not([hidden]), button:not(:disabled):not([hidden]), ' +
  'input:not(:disabled):not([hidden]), select:not(:disabled):not([hidden]), summary';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function closeIcon(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('action-icon');
  svg.innerHTML = '<path d="M6 18 18 6M6 6l12 12"/>';
  return svg;
}

/** Builds the shared game-style popup frame inside `screen`; content goes in the returned `body`. */
export function createPopupFrame(
  screen: HTMLElement, options: PopupFrameOptions,
): { readonly body: HTMLDivElement; readonly context: HTMLSpanElement } {
  screen.classList.add('game-popup', 'app-popup');
  for (const corner of ['tl', 'tr', 'bl', 'br']) {
    el('span', `popup-corner popup-corner--${corner}`, screen).setAttribute('aria-hidden', 'true');
  }
  el('div', 'popup-hairline', screen).setAttribute('aria-hidden', 'true');

  const header = el('header', 'popup-header', screen);
  const brand = el('div', 'popup-brand', header);
  const emblem = el('img', 'popup-emblem', brand);
  emblem.src = '/park-core-mark.svg';
  emblem.alt = '';
  el('span', 'popup-wordmark', brand, vi.appTitle);
  const headerEnd = el('div', 'popup-brand', header);
  const context = el('span', 'popup-context', headerEnd);
  el('span', 'popup-context-dot', context).setAttribute('aria-hidden', 'true');
  context.append(options.context);
  const close = el('button', 'popup-close', headerEnd);
  close.type = 'button';
  close.setAttribute('aria-label', vi.popupClose);
  close.append(closeIcon());
  close.addEventListener('click', () => options.onClose(), { signal: options.signal });

  const body = el('div', 'popup-body', screen);
  return { body, context };
}

/** A popup whose text may hold no controls makes its scrolling body a stop, so the keyboard can scroll it. */
const SCROLL_STOP = '.popup-body[tabindex="0"]';

/** Escape calls `onEscape`; Tab / Shift+Tab wrap focus within `screen`. */
export function trapFocus(screen: HTMLElement, onEscape: () => void, signal: AbortSignal): void {
  screen.addEventListener('keydown', (event) => {
    if (event.code === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      onEscape();
    } else if (event.key === 'Tab') {
      const focusable = [...screen.querySelectorAll<HTMLElement>(`${FOCUSABLE}, ${SCROLL_STOP}`)];
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      // The last stop, or past it: a focused title (tabindex -1) is in no list.
      const atEnd = active === last || (active && last && screen.contains(active)
        && Boolean(last.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING));
      if (event.shiftKey && active === first) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && atEnd) {
        event.preventDefault(); first?.focus();
      }
    }
  }, { signal });
}
