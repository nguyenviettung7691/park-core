import type { InputSource } from '../contracts';
import { vi } from '../messages';
import { renderGamepadGuide } from './gamepad-guide';

/* Keycap rendering of the controls help (UI batch 03, #39). */

const KEY_PATTERN = /(?<![\p{L}\p{N}])(?:P→D|Space|Escape|[WSADQEFM](?![\p{L}\p{N}])|→|↓|←)/gu;

function appendLine(
  list: HTMLUListElement, line: string, pattern: RegExp, accent: string | undefined,
): void {
  const item = document.createElement('li');
  let cursor = 0;
  for (const match of line.matchAll(pattern)) {
    const at = match.index;
    if (at > cursor) item.append(line.slice(cursor, at));
    const key = document.createElement('kbd');
    key.className = match[0] === accent ? 'keycap keycap--accent' : 'keycap';
    key.textContent = match[0];
    item.append(key);
    cursor = at + match[0].length;
  }
  if (cursor < line.length) item.append(line.slice(cursor));
  list.append(item);
}

/** Lines split after "; " and ". "; tokens matching `pattern` (global) become kbd, other text stays text. */
export function renderTokenList(text: string, pattern: RegExp, accent?: string): HTMLUListElement {
  const list = document.createElement('ul');
  list.className = 'controls-guide-list';
  for (const line of text.split(/(?<=[;.] )/)) appendLine(list, line, pattern, accent);
  return list;
}

export function renderControlsGuide(text: string): HTMLUListElement {
  return renderTokenList(text, KEY_PATTERN, 'P→D');
}

/** Guide for the selected input source; the gamepad guide draws a wheel or a gamepad. */
export function renderControlsFor(source: InputSource, kind?: 'gamepad' | 'wheel'): HTMLElement {
  return source === 'keyboard' ? renderControlsGuide(vi.controlsHelp) : renderGamepadGuide(kind ?? 'gamepad');
}
