import type { VehicleId } from '../contracts';
import { vi } from '../messages';
import type { OverlayReturn, ScreenAction, ScreenContext, SettingsTab } from '../runtime-types';
import { renderControlsFor } from './controls-guide';
import type { InputSetup } from './screens';
import { createPopupFrame } from './popup-frame';
import { mountViewSettings, type MountedViewSettings } from './view-settings';

/* Game-style Settings popup (UI batch 03, #39). */

export interface SettingsPopupDeps {
  onAction(action: ScreenAction): void;
  readonly signal: AbortSignal;
  readonly seat: { readonly vehicleId: VehicleId; readonly adjustable: boolean };
  inputControls(parent: HTMLElement): void;
  persistenceNotices(parent: HTMLElement): void;
  readonly input?: InputSetup;
}

const TABS = ['view', 'audio', 'input'] as const satisfies readonly SettingsTab[];
const TAB_LABELS = { view: vi.viewTab, audio: vi.audioTab, input: vi.inputTab } as const;
const PANEL_ID = 'settings-panel';

/** Settings opened over the paused preview (directly or via onboarding) keep graphics locked. */
export function settingsGraphicsDisabled(returnTo: OverlayReturn): boolean {
  return returnTo.kind === 'paused' || (returnTo.kind === 'onboarding' && returnTo.origin === 'paused');
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function renderTabs(parent: HTMLElement, active: SettingsTab, deps: SettingsPopupDeps) {
  const tablist = el('div', 'settings-tabs', parent);
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', vi.settingsTabsLabel);
  TABS.forEach((tab, index) => {
    const selected = tab === active;
    const button = el('button', 'settings-tab', tablist, TAB_LABELS[tab]);
    button.type = 'button';
    button.id = `settings-tab-${tab}`;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(selected));
    button.setAttribute('aria-controls', PANEL_ID);
    button.tabIndex = selected ? 0 : -1;
    button.addEventListener('click', () => deps.onAction({ type: 'open-settings', tab }),
      { signal: deps.signal });
    button.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      deps.onAction({ type: 'open-settings', tab: TABS[(index + step + TABS.length) % TABS.length]! });
    }, { signal: deps.signal });
  });
}

/** Renders Settings into `screen`; returns the view/audio settings mount (undefined on the input tab). */
export function renderSettingsPopup(
  screen: HTMLElement,
  overlay: { readonly tab: SettingsTab; readonly returnTo: OverlayReturn },
  context: ScreenContext,
  deps: SettingsPopupDeps,
): MountedViewSettings | undefined {
  const close = () => deps.onAction({ type: 'close-overlay' });
  const { body } = createPopupFrame(screen, {
    context: `${vi.settingsTitle} · ${TAB_LABELS[overlay.tab]}`, onClose: close, signal: deps.signal,
  });
  el('h1', 'popup-title', body, vi.settingsTitle);
  renderTabs(body, overlay.tab, deps);

  const panel = el('div', 'settings-panel', body);
  panel.id = PANEL_ID;
  panel.setAttribute('role', 'tabpanel');
  panel.setAttribute('aria-labelledby', `settings-tab-${overlay.tab}`);
  let mounted: MountedViewSettings | undefined;
  if (overlay.tab === 'input') {
    const card = el('section', 'popup-card', panel);
    el('h2', 'popup-card-title', card, vi.settingsGroupInput);
    const controls = el('div', 'settings-input', card);
    deps.inputControls(controls);
    const guide = el('details', 'controls-guide', card);
    el('summary', '', guide, vi.fullControls);
    guide.append(renderControlsFor(deps.input?.source ?? context.settings.inputSource, deps.input?.guideKind));
  } else {
    mounted = mountViewSettings(panel, context.settings, overlay.tab, deps.onAction, {
      graphicsDisabled: settingsGraphicsDisabled(overlay.returnTo),
      seat: deps.seat,
    });
  }

  const notices = el('div', 'settings-notices', body);
  deps.persistenceNotices(notices);
  if (!notices.childElementCount) notices.remove();

  const actions = el('div', 'popup-actions', body);
  const back = el('button', 'quiet-action', actions, vi.tutorialBack);
  back.type = 'button';
  back.addEventListener('click', close, { signal: deps.signal });
  return mounted;
}
