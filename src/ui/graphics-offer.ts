import type { GraphicsOfferView } from '../graphics-offer';
import { vi } from '../messages';
import type { ScreenAction } from '../runtime-types';

/* The offer of lower graphics after a slow drive (#174), in the pause panel and the results. */

const TEXT_ID = 'graphics-offer-text';
/** The buttons that must stay where they are on the screen when the offer opens above them. */
const MAIN_BUTTON = '.pause-dock__actions .primary-action, .popup-actions .primary-action';

function levelName(view: GraphicsOfferView): string {
  return view.level === 'balanced' ? vi.graphicsPresetBalanced : vi.graphicsPresetPerformance;
}

/** The lines to read: the question, or what came of it. */
function textOf(view: GraphicsOfferView, restart: string | undefined): readonly string[] {
  if (view.answer === null) return [vi.graphicsOfferTitle, vi.graphicsOfferBody.replace('{level}', levelName(view))];
  if (view.answer === 'accepted') {
    const accepted = vi.graphicsOfferAccepted.replace('{level}', levelName(view));
    return [restart ? `${accepted} ${vi.graphicsOfferRestart.replace('{button}', restart)}` : accepted];
  }
  return [view.remembered ? `${vi.graphicsOfferDeclined} ${vi.graphicsOfferFinal}` : vi.graphicsOfferDeclined];
}

function fill(slot: HTMLElement, view: GraphicsOfferView | null, onAction: (action: ScreenAction) => void) {
  const status = slot.querySelector<HTMLElement>('[role="status"]')!;
  slot.querySelector('.graphics-offer__actions')?.remove();
  slot.toggleAttribute('data-open', view !== null);
  slot.classList.toggle('popup-callout', view !== null);
  slot.classList.toggle('popup-callout--info', view !== null);
  status.replaceChildren(...(view ? textOf(view, slot.dataset.restart) : []).map((line) => {
    const paragraph = document.createElement('p');
    paragraph.textContent = line;
    return paragraph;
  }));
  if (!view || view.answer !== null) return;
  const actions = document.createElement('div');
  actions.className = 'graphics-offer__actions';
  for (const accept of [true, false]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quiet-action';
    button.textContent = accept ? vi.graphicsOfferAccept : vi.graphicsOfferDecline;
    button.setAttribute('aria-describedby', TEXT_ID);
    button.addEventListener('click', () => onAction({ type: 'answer-graphics-offer', accept }));
    actions.append(button);
  }
  slot.append(actions);
}

/**
 * Adds the place for the offer, empty while there is none: a screen reader announces only what is put into a status
 * it already knows. `restart` names the button that starts the next drive from this panel.
 */
export function renderGraphicsOffer(
  parent: HTMLElement, view: GraphicsOfferView | null, onAction: (action: ScreenAction) => void, restart?: string,
): void {
  const slot = document.createElement('div');
  slot.className = 'graphics-offer';
  slot.dataset.graphicsOffer = '';
  if (restart) slot.dataset.restart = restart;
  const status = document.createElement('div');
  status.id = TEXT_ID;
  status.setAttribute('role', 'status');
  status.tabIndex = -1;
  slot.append(status);
  parent.append(slot);
  fill(slot, view, onAction);
}

/** Shows the offer, or its answer, in the panel that is open, if it has a place for it. */
export function refreshGraphicsOffer(
  root: HTMLElement, view: GraphicsOfferView | null, onAction: (action: ScreenAction) => void,
): void {
  const slot = root.querySelector<HTMLElement>('[data-graphics-offer]');
  if (!slot) return;
  const answering = slot.contains(document.activeElement);
  const main = root.querySelector(MAIN_BUTTON);
  const top = main?.getBoundingClientRect().top ?? 0;
  fill(slot, view, onAction);
  if (main && slot.parentElement) slot.parentElement.scrollTop += main.getBoundingClientRect().top - top;
  // The answered button is gone. Not on to the next button: a held Enter would press it.
  if (answering) slot.querySelector<HTMLElement>('[role="status"]')!.focus({ preventScroll: true });
}
