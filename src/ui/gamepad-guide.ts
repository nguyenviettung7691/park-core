import type { ControllerCalibration } from '../contracts';
import { vi } from '../messages';
import { renderTokenList } from './token-list';
import { createControllerIllustration } from './controller-illustrations';

/* Gamepad / wheel controls guide (UI batch 04, #41). */

// Single letters only when standalone, so letters inside Vietnamese words stay text.
const GAMEPAD_TOKENS = /R \/ D|Q \/ E|D-pad|nút 0|Space|Escape|(?<![\p{L}\p{N}])[FMCOTN](?![\p{L}\p{N}])/gu;

export type GuideKind = 'gamepad' | 'wheel';

/** Matched profile wins; else wheels bind pedals as axes and gamepads as buttons. */
export function guideKindFor(
  profileKind: GuideKind | undefined, calibration: ControllerCalibration | undefined,
): GuideKind {
  if (profileKind) return profileKind;
  return calibration?.throttle.kind === 'axis' ? 'wheel' : 'gamepad';
}

/** Gamepad controls copy as a keycapped list: the full guide, or onboarding's short summary. */
export function renderGamepadControls(text: string = vi.gamepadControls): HTMLUListElement {
  return renderTokenList(text, GAMEPAD_TOKENS);
}

export function renderGamepadGuide(kind: GuideKind): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'gamepad-guide';
  const figure = document.createElement('figure');
  figure.append(createControllerIllustration(kind, 'steering', { labels: true, idle: true }));
  const caption = document.createElement('figcaption');
  caption.textContent = vi.gamepadGuideCaption;
  figure.append(caption);
  root.append(figure, renderGamepadControls());
  return root;
}
