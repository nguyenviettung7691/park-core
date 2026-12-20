import { vi } from '../messages';
import type { InputSource } from '../contracts';
import type { OnboardingStep, ScreenAction, ScreenContext, ShellOverlay } from '../runtime-types';
import type { InputSetup } from './screens';
import {
  createGamepadIllustration, createGoalIllustration, createKeyboardIllustration, createReadyIllustration,
  createWheelIllustration,
} from './onboarding-illustrations';
import { trapFocus } from './popup-frame';
import { formatControls, getDeviceContext, renderControls } from './control-text';
import { guideContext } from './controls-lines';
import { renderGamepadControls, renderKindSwitch, type GuideKind } from './gamepad-guide';

const ICONS = {
  next: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  back: '<path d="M19 12H5m6 6-6-6 6-6"/>',
  close: '<path d="M6 18 18 6M6 6l12 12"/>',
  gear: '<path d="M10.33 4.32c.43-1.76 2.92-1.76 3.35 0a1.72 1.72 0 0 0 2.57 1.06c1.54-.94 3.31.83 2.37 2.37a1.72 1.72 0 0 0 1.07 2.57c1.75.43 1.75 2.92 0 3.35a1.72 1.72 0 0 0-1.07 2.57c.94 1.54-.83 3.31-2.37 2.37a1.72 1.72 0 0 0-2.57 1.07c-.43 1.75-2.92 1.75-3.35 0a1.72 1.72 0 0 0-2.57-1.07c-1.54.94-3.31-.83-2.37-2.37a1.72 1.72 0 0 0-1.07-2.57c-1.75-.43-1.75-2.92 0-3.35a1.72 1.72 0 0 0 1.07-2.57c-.94-1.54.83-3.31 2.37-2.37 1-.6 2.3-.07 2.57-1.06z"/><circle cx="12" cy="12" r="3"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M9 10h.01M12 10h.01M15 10h.01M18 10h.01M7.5 14h9"/>',
  gamepad: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M3.5 12h6M14.5 12h6M12 14.5v6"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/>',
} as const;

/** Set while a device-switch click is in flight, so the redraw puts focus back on the switch. */
let refocusSwitch = false;

function icon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('action-icon');
  svg.innerHTML = ICONS[name];
  return svg;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent?: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent?.append(element);
  return element;
}

/** Appends `sentence` to `parent`, rendering the first whole-word `token` as a keycap. */
function withKeycap(parent: HTMLElement, sentence: string, token: string, variant = ''): void {
  const match = new RegExp(`(^|\\s)${token}(?=[\\s.,]|$)`).exec(sentence);
  if (!match) { parent.append(sentence); return; }
  const start = match.index + match[1]!.length;
  parent.append(sentence.slice(0, start));
  el('kbd', `keycap ${variant}`.trim(), parent, token);
  parent.append(sentence.slice(start + token.length));
}

function keycaps(parent: HTMLElement, keys: readonly (readonly [string, string])[]): void {
  const group = el('span', 'keycap-group', parent);
  group.setAttribute('aria-hidden', 'true');
  for (const [label, variant] of keys) el('kbd', `keycap ${variant}`.trim(), group, label);
}

function backdrop(origin: Extract<ShellOverlay, { kind: 'onboarding' }>['origin']): HTMLElement {
  if (origin === 'paused') {
    const scrim = el('div', 'onboarding-scrim');
    scrim.setAttribute('aria-hidden', 'true');
    return scrim;
  }
  const scene = el('div', 'onboarding-scene');
  scene.setAttribute('aria-hidden', 'true');
  el('div', 'sim-floor', scene);
  const bays = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  bays.setAttribute('viewBox', '0 0 1440 900');
  bays.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  bays.classList.add('sim-bays');
  bays.innerHTML = `<g stroke="#8b5cf6" stroke-width="1.5" fill="rgb(139 92 246 / 0.04)">
    <polygon points="240,680 390,520 510,520 380,680"/><polygon points="410,680 540,520 660,520 550,680"/>
    <polygon points="880,680 790,520 910,520 1020,680"/><polygon points="1050,680 940,520 1060,520 1190,680"/></g>`;
  scene.append(bays);
  return scene;
}

export function mountOnboarding(
  root: HTMLElement, overlay: Extract<ShellOverlay, { kind: 'onboarding' }>,
  context: ScreenContext, input: InputSetup | undefined,
  onAction: (action: ScreenAction) => void,
): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  const step = overlay.step;
  const keyboard = context.settings.inputSource === 'keyboard';
  const stepNames = [vi.tutorialStepGoal, vi.tutorialStepControls, vi.tutorialStepReady] as const;

  const wrapper = el('main', 'onboarding-overlay');
  wrapper.dataset.screen = 'onboarding';
  wrapper.dataset.onboardingStep = String(step);
  wrapper.append(backdrop(overlay.origin));

  const screen = el('section', 'screen panel game-popup onboarding', wrapper);
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-modal', 'true');
  screen.setAttribute('aria-labelledby', 'onboarding-headline');
  // Modal: Tab wraps inside. Escape has never closed the tutorial, so it stays a no-op.
  trapFocus(screen, () => {}, signal);
  for (const corner of ['tl', 'tr', 'bl', 'br']) {
    el('span', `popup-corner popup-corner--${corner}`, screen).setAttribute('aria-hidden', 'true');
  }
  el('div', 'popup-hairline', screen).setAttribute('aria-hidden', 'true');

  function button(parent: HTMLElement, label: string, action: ScreenAction, className: string,
    lead?: keyof typeof ICONS, trail?: keyof typeof ICONS): HTMLButtonElement {
    const element = el('button', className, parent);
    element.type = 'button';
    element.dataset.action = action.type;
    if (lead) element.append(icon(lead));
    element.append(label);
    if (trail) element.append(icon(trail));
    element.addEventListener('click', () => onAction(action), { signal });
    return element;
  }

  // Header
  const header = el('header', 'popup-header', screen);
  const brand = el('div', 'popup-brand', header);
  const emblem = el('img', 'popup-emblem', brand);
  emblem.src = '/park-core-mark.svg';
  emblem.alt = '';
  el('h1', 'popup-wordmark', brand, vi.appTitle);
  const headerEnd = el('div', 'popup-brand', header);
  el('span', 'popup-context', headerEnd, vi.tutorialLabel);
  const close = el('button', 'popup-close', headerEnd);
  close.type = 'button';
  close.dataset.action = 'dismiss-tutorial';
  close.setAttribute('aria-label', vi.tutorialClose);
  close.title = vi.skipTutorial;
  close.append(icon('close'));
  close.addEventListener('click', () => onAction({ type: 'dismiss-tutorial' }), { signal });

  // Body: illustration stage + step content
  const body = el('div', 'onboarding-body', screen);
  const stage = el('div', 'illustration-stage', body);
  const tags = el('div', 'stage-tags', stage);
  const art = el('figure', 'stage-art', stage);
  const caption = el('p', 'stage-caption', stage);
  const content = el('div', 'step-content anim-stage', body);
  const top = el('div', 'step-top', content);
  el('p', 'eyebrow eyebrow--chip', top, `0${step + 1} / 03 · ${stepNames[step]}`);
  const headline = el('h2', 'step-headline', content);
  headline.id = 'onboarding-headline';

  let stageLabel: string = vi.tutorialGoalStage;
  let stageTag: string = vi.tutorialGoalTag;
  let captionText: string = vi.tutorialGoalCaption;

  if (step === 0) {
    art.append(createGoalIllustration());
    const [first, rest] = vi.tutorialGoal.split(/(?<=\.)\s/);
    el('span', 'headline-line', headline, `${first} `);
    el('span', 'headline-line headline-accent', headline, rest ?? '');
    const lead = el('p', 'step-lead', content);
    withKeycap(lead, vi.tutorialGoalCopy, 'P', 'keycap--accent');
    const cards = el('ol', 'goal-cards', content);
    [vi.tutorialGoalInside, vi.tutorialGoalStopP, vi.tutorialGoalBrake].forEach((title, index) => {
      const card = el('li', 'goal-card', cards);
      el('span', 'eyebrow', card, `${vi.tutorialGoalStep} ${index + 1}`);
      el('span', 'goal-card-title', card, title);
    });
  } else if (step === 1) {
    stageLabel = keyboard ? vi.tutorialKeyboardStage : vi.tutorialGamepadStage;
    stageTag = keyboard ? vi.keyboard : vi.gamepad;
    captionText = keyboard ? vi.tutorialKeyboardCaption : vi.tutorialGamepadCaption;
    if (keyboard) {
      art.append(createKeyboardIllustration());
    } else {
      // Local state: a full re-render of the step resets it to the detected kind.
      const drawKind = (kind: GuideKind) => kind === 'wheel' ? createWheelIllustration() : createGamepadIllustration();
      const startKind: GuideKind = input?.guideKind ?? 'gamepad';
      let shown: Element = drawKind(startKind);
      stageLabel = startKind === 'wheel' ? vi.tutorialWheelStage : vi.tutorialGamepadStage;
      captionText = startKind === 'wheel' ? vi.tutorialWheelCaption : vi.tutorialGamepadCaption;
      art.append(shown, renderKindSwitch(startKind, (kind) => {
        const next = drawKind(kind);
        shown.replaceWith(next);
        shown = next;
        // tagLabel's last child is the label text (a bullet span comes first).
        tagLabel.lastChild!.textContent = kind === 'wheel' ? vi.tutorialWheelStage : vi.tutorialGamepadStage;
        caption.textContent = kind === 'wheel' ? vi.tutorialWheelCaption : vi.tutorialGamepadCaption;
      }, signal));
    }
    headline.textContent = vi.tutorialControls;

    const switcher = el('div', 'device-switch', top);
    switcher.setAttribute('role', 'group');
    switcher.setAttribute('aria-label', vi.tutorialDeviceLabel);
    for (const source of ['keyboard', 'gamepad'] as const satisfies readonly InputSource[]) {
      const option = el('button', 'device-option', switcher);
      option.type = 'button';
      option.dataset.inputSource = source;
      option.setAttribute('aria-pressed', String(context.settings.inputSource === source));
      option.append(icon(source), source === 'keyboard' ? vi.keyboard : vi.gamepad);
      option.addEventListener('click', () => {
        if (context.settings.inputSource === source) return;
        refocusSwitch = true;
        const gamepadIndex = source === 'gamepad' ? input?.index ?? input?.devices[0]?.index ?? null : null;
        onAction({ type: 'select-input', source, gamepadIndex });
      }, { signal });
    }

    const cards = el('div', 'control-cards', content);
    if (keyboard) {
      const rows: readonly [readonly (readonly [string, string])[], string][] = [
        [[['W', 'keycap--accent'], ['S', 'keycap--warn']], vi.keyboardPedals],
        [[['A', ''], ['D', '']], vi.keyboardSteer],
        [[['↑↓←→', 'keycap--accent']], vi.keyboardGear],
      ];
      for (const [keys, text] of rows) {
        const card = el('div', 'control-row', cards);
        keycaps(card, keys);
        el('p', '', card, text);
      }
      el('p', 'control-extra', cards, formatControls(vi.keyboardExtra));
    } else {
      // A short keycapped summary; the full gamepad guide lives in Help.
      el('div', 'control-row control-row--text', cards).append(renderGamepadControls(
        vi.tutorialGamepadControls, guideContext('gamepad', getDeviceContext().kind)));
      const ready = Boolean(input?.ready);
      const banner = el('p', `controller-status controller-status--${ready ? 'ready' : 'needs-setup'}`, content);
      banner.dataset.controllerStatus = ready ? 'ready' : 'needs-setup';
      el('span', 'status-dot', banner).setAttribute('aria-hidden', 'true');
      banner.append(ready ? vi.tutorialControllerReady : vi.controllerNeedsSetup);
    }
  } else {
    stageLabel = vi.tutorialReadyStage;
    stageTag = vi.tutorialReadyTag;
    captionText = formatControls(vi.tutorialReadyCaption);
    art.append(createReadyIllustration());
    headline.textContent = vi.tutorialReady;
    const lead = el('p', 'step-lead', content);
    lead.append(renderControls(vi.tutorialReadyCopy));
    const notice = el('div', 'notice-callout', content);
    const title = el('p', 'notice-title', notice);
    title.append(icon('info'), vi.tutorialNoticeTitle);
    el('p', '', notice, vi.menuNotice);
  }

  const tagLabel = el('span', 'stage-label', tags, stageLabel);
  tagLabel.prepend(el('span', 'stage-bullet'));
  el('span', 'stage-tag', tags, stageTag);
  caption.textContent = captionText;

  if (context.onboarding.status !== 'persistent') {
    const resetRequired = context.onboarding.status === 'reset-required';
    const notice = el('p', `storage-notice ${resetRequired ? 'storage-notice--alert' : ''}`.trim(), content,
      `${vi.tutorialRecord}: ${resetRequired ? vi.unreadableRecord : vi.sessionOnlyRecord}`);
    notice.setAttribute('role', resetRequired ? 'alert' : 'status');
  }

  const footer = el('footer', 'action-row step-actions', content);
  const main = el('div', 'step-actions-main', footer);
  if (step > 0) button(main, vi.tutorialBack, { type: 'tutorial-back' }, 'quiet-action', 'back');
  const primary = step === 2
    ? button(main, vi.finishTutorial, { type: 'dismiss-tutorial' }, 'primary-action', undefined, 'next')
    : button(main, vi.tutorialNext, { type: 'tutorial-next' }, 'primary-action', undefined, 'next');
  if (step === 1) button(main, vi.inputSetup, { type: 'open-settings', tab: 'input' }, 'accent-action', 'gear');
  button(footer, vi.skipTutorial, { type: 'dismiss-tutorial' }, 'ghost-action');

  // Stepper
  const stepper = el('nav', 'stepper', screen);
  stepper.setAttribute('aria-label', vi.tutorialStepsLabel);
  const tablist = el('ol', 'stepper-tabs', stepper);
  stepNames.forEach((name, index) => {
    const item = el('li', 'stepper-item', tablist);
    const tab = el('button', 'stepper-tab', item);
    tab.type = 'button';
    if (index === step) tab.setAttribute('aria-current', 'step');
    tab.dataset.stepTab = String(index);
    tab.dataset.action = 'tutorial-go';
    tab.dataset.state = index < step ? 'done' : index === step ? 'current' : 'upcoming';
    const bar = el('span', 'stepper-bar', tab);
    bar.setAttribute('aria-hidden', 'true');
    el('span', 'stepper-fill', bar);
    const row = el('span', 'stepper-row', tab);
    const label = el('span', 'stepper-label', row);
    el('span', 'stepper-number', label, `0${index + 1} · `);
    label.append(name);
    el('span', 'stepper-status', row,
      index < step ? vi.tutorialStepDone : index === step ? vi.tutorialStepCurrent : '');
    tab.addEventListener('click', () => {
      if (index !== step) onAction({ type: 'tutorial-go', step: index as OnboardingStep });
    }, { signal });
  });

  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement) return;
    if (event.key === 'ArrowRight' && step < 2) {
      event.preventDefault();
      onAction({ type: 'tutorial-next' });
    } else if (event.key === 'ArrowLeft' && step > 0) {
      event.preventDefault();
      onAction({ type: 'tutorial-back' });
    }
  }, { signal });

  root.append(wrapper);
  const pressedSwitch = screen.querySelector<HTMLButtonElement>('[data-input-source][aria-pressed="true"]');
  if (refocusSwitch && step === 1 && pressedSwitch) pressedSwitch.focus();
  else primary.focus();
  refocusSwitch = false;
  return () => { listeners.abort(); wrapper.remove(); };
}
