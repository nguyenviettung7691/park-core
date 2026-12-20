import type { ControllerCalibration } from '../contracts';
import { vi } from '../messages';
import type { DeviceContext } from '../input/bindings';
import { controlsTemplate, guideContext } from './controls-lines';
import { renderTokenList } from './token-list';
import { createControllerIllustration } from './controller-illustrations';

/* Gamepad / wheel controls guide (UI batch 04, #41). */

// Device-structural text only; action keys come from `{tokens}` in the templates (#102).
const GAMEPAD_TOKENS = /D-pad/gu;

export type GuideKind = 'gamepad' | 'wheel';

/** Matched profile wins; else wheels bind pedals as axes and gamepads as buttons. */
export function guideKindFor(
  profileKind: GuideKind | undefined, calibration: ControllerCalibration | undefined,
): GuideKind {
  if (profileKind) return profileKind;
  return calibration?.throttle.kind === 'axis' ? 'wheel' : 'gamepad';
}

/** Gamepad controls copy as a keycapped list: the full guide, or onboarding's short summary. */
export function renderGamepadControls(
  text: string = controlsTemplate('gamepad'), ctx?: DeviceContext,
): HTMLUListElement {
  return renderTokenList(text, GAMEPAD_TOKENS, undefined, ctx);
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
  const controls = (value: GuideKind) =>
    renderGamepadControls(controlsTemplate(value), guideContext('gamepad', value));
  let list = controls(kind);
  const switcher = renderKindSwitch(kind, (next) => {
    const replacement = draw(next);
    art.replaceWith(replacement);
    art = replacement;
    caption.textContent = captionFor(next);
    const nextList = controls(next);
    list.replaceWith(nextList);
    list = nextList;
  });
  root.append(figure, switcher, list);
  return root;
}
