import type { InputSource } from '../contracts';
import { vi } from '../messages';
import { renderGamepadGuide } from './gamepad-guide';
import { renderTokenList } from './token-list';

/* Keycap rendering of the controls help (UI batch 03, #39). */

const KEY_PATTERN = /(?<![\p{L}\p{N}])(?:P→D|Space|Escape|[WSADQEFMCOTNLKRVBHI](?![\p{L}\p{N}])|→|↓|←)/gu;

export function renderControlsGuide(text: string): HTMLUListElement {
  return renderTokenList(text, KEY_PATTERN, 'P→D');
}

/** Guide for the selected input source; the gamepad guide draws a wheel or a gamepad. */
export function renderControlsFor(source: InputSource, kind?: 'gamepad' | 'wheel'): HTMLElement {
  return source === 'keyboard' ? renderControlsGuide(vi.controlsHelp) : renderGamepadGuide(kind ?? 'gamepad');
}
