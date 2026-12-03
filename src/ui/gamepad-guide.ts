import type { ControllerCalibration } from '../contracts';
import { vi } from '../messages';
import { renderTokenList } from './controls-guide';
import { createControllerIllustration } from './controller-illustrations';

/* Gamepad / wheel controls guide (UI batch 04, #41). */

// Longest first so `P / R / N / D` wins over the `R / D` inside it.
const GAMEPAD_TOKENS = /P \/ R \/ N \/ D|R \/ D|Q \/ E|D-pad|nút 0|Space|(?<![\p{L}\p{N}])F(?![\p{L}\p{N}])/gu;

export type GuideKind = 'gamepad' | 'wheel';

/** Matched profile wins; else wheels bind pedals as axes and gamepads as buttons. */
export function guideKindFor(
  profileKind: GuideKind | undefined, calibration: ControllerCalibration | undefined,
): GuideKind {
  if (profileKind) return profileKind;
  return calibration?.throttle.kind === 'axis' ? 'wheel' : 'gamepad';
}

export function renderGamepadGuide(kind: GuideKind): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'gamepad-guide';
  const figure = document.createElement('figure');
  figure.append(createControllerIllustration(kind, 'steering', { labels: true, idle: true }));
  const caption = document.createElement('figcaption');
  caption.textContent = vi.gamepadGuideCaption;
  figure.append(caption);
  root.append(figure, renderTokenList(vi.gamepadControls, GAMEPAD_TOKENS));
  return root;
}
