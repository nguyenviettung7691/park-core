import type { ControllerCalibration } from '../contracts';
import { vi } from '../messages';
import { renderTokenList } from './token-list';
import { createControllerIllustration } from './controller-illustrations';

/* Gamepad / wheel controls guide (UI batch 04, #41). */

// Single letters only when standalone, so letters inside Vietnamese words stay text.
const GAMEPAD_TOKENS = /R \/ D|Q \/ E|LB \/ RB|X \/ Y \/ B|D-pad|nút 0|Space|Escape|R3|L3|LT|RT|View|Menu|(?<![\p{L}\p{N}])[ABXYFMCOTNLKHI](?![\p{L}\p{N}])/gu;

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

/** Gamepad / wheel toggle for the guide figures; the caller swaps the art in `onChange`. */
export function renderKindSwitch(
  current: GuideKind, onChange: (kind: GuideKind) => void, signal?: AbortSignal,
): HTMLDivElement {
  const group = document.createElement('div');
  group.className = 'device-switch device-switch--small';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', vi.illustrationKindLabel);
  const buttons = new Map<GuideKind, HTMLButtonElement>();
  const select = (kind: GuideKind) => {
    for (const [value, button] of buttons) button.setAttribute('aria-pressed', String(value === kind));
  };
  for (const kind of ['gamepad', 'wheel'] as const) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'device-option';
    button.dataset.guideKind = kind;
    button.textContent = kind === 'gamepad' ? vi.gamepadIllustration : vi.wheelIllustration;
    button.addEventListener('click', () => {
      select(kind);
      onChange(kind);
    }, { signal });
    buttons.set(kind, button);
    group.append(button);
  }
  select(current);
  return group;
}

export function renderGamepadGuide(kind: GuideKind): HTMLDivElement {
  const root = document.createElement('div');
  root.className = 'gamepad-guide';
  const figure = document.createElement('figure');
  const draw = (value: GuideKind) => createControllerIllustration(value, 'steering', { labels: true, idle: true });
  let art: Element = draw(kind);
  figure.append(art);
  const caption = document.createElement('figcaption');
  const captionFor = (value: GuideKind) => value === 'wheel' ? vi.wheelGuideCaption : vi.gamepadGuideCaption;
  caption.textContent = captionFor(kind);
  figure.append(caption);
  const switcher = renderKindSwitch(kind, (next) => {
    const replacement = draw(next);
    art.replaceWith(replacement);
    art = replacement;
    caption.textContent = captionFor(next);
  });
  root.append(figure, switcher, renderGamepadControls());
  return root;
}
