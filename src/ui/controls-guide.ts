import type { InputSource } from '../contracts';
import type { DeviceContext } from '../input/bindings';
import { controlsTemplate, guideContext } from './controls-lines';
import { renderGamepadGuide } from './gamepad-guide';
import { renderTokenList } from './token-list';

/* Keycap rendering of the controls help (UI batch 03, #39; device-aware #102). */

// Device-structural keys only: movement, gear-gate arrows and P→D. Action keys are `{tokens}`.
const KEY_PATTERN = /(?<![\p{L}\p{N}])(?:P→D|[WSAD](?![\p{L}\p{N}])|→|↓|←)/gu;

export function renderControlsGuide(text: string, ctx?: DeviceContext): HTMLUListElement {
  return renderTokenList(text, KEY_PATTERN, 'P→D', ctx);
}

/** Guide for the selected input source; the gamepad guide draws a wheel or a gamepad. */
export function renderControlsFor(source: InputSource, kind?: 'gamepad' | 'wheel'): HTMLElement {
  return source === 'keyboard'
    ? renderControlsGuide(controlsTemplate('keyboard'), guideContext('keyboard', kind ?? 'gamepad'))
    : renderGamepadGuide(kind ?? 'gamepad');
}
