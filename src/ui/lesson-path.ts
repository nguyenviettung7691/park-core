import type { StageId } from '../contracts';
import { STAGE_IDS } from '../lessons/stage-ids';
import { menuProgress, menuProgressSpoken, vi } from '../messages';
import type { ScreenContext } from '../runtime-types';
import { createLessonIllustration } from './lesson-illustrations';
import type { MainMenuDeps } from './main-menu';
import { el, icon } from './menu-icons';

/* "Lộ trình luyện tập" in the main menu: a bar with the progress over one row of cards that slides (#230). */

const pad = (stageId: StageId) => String(stageId).padStart(2, '0');

/** "Giai đoạn 4 — Đường 1 chiều: …" without the number, for a card that already shows it. */
export function shortStageTitle(stageId: StageId): string {
  return vi[`stage${stageId}`].replace(/^Giai đoạn \d+ — /, '');
}

/** The lesson shown in the spotlight: a previewed (locked) lesson, else the selection. */
export function spotlightStage(context: ScreenContext): StageId {
  return context.previewStageId ?? context.selectedStageId;
}

/** A mouse that moves this far sideways with its button down drags the row. Anything less is a click. */
const DRAG_PX = 6;

const STATES = {
  completed: { icon: 'check', text: vi.completedStage },
  ready: { icon: 'dot', text: vi.menuUnlocked },
  locked: { icon: 'lock', text: vi.lockedStage },
} as const;

export function renderLessonPath(body: HTMLElement, context: ScreenContext, { onAction, signal }: MainMenuDeps): void {
  const spotlight = spotlightStage(context);
  const completed = (stageId: StageId) => context.progress.completedStages.includes(stageId);
  const stateOf = (stageId: StageId): keyof typeof STATES => completed(stageId) ? 'completed'
    : context.unlockedStageIds.includes(stageId) ? 'ready' : 'locked';

  const path = el('section', 'menu-roadmap', body);
  const head = el('div', 'section-head', path);
  const title = el('h2', 'section-title', head);
  title.id = 'roadmap-heading';
  el('span', 'section-bar', title).setAttribute('aria-hidden', 'true');
  title.append(vi.curriculum);
  path.setAttribute('aria-labelledby', title.id);

  const done = STAGE_IDS.filter(completed).length;
  const bar = el('div', 'lesson-progress', head);
  for (const [name, value] of Object.entries({
    role: 'progressbar', 'aria-labelledby': title.id, 'aria-valuemin': 0, 'aria-valuenow': done,
    'aria-valuemax': STAGE_IDS.length, 'aria-valuetext': menuProgressSpoken(done),
  })) bar.setAttribute(name, String(value));
  for (const stageId of STAGE_IDS) {
    const part = el('span', 'lesson-progress-part', bar);
    part.dataset.state = stateOf(stageId);
    // A locked part is hatched instead.
    if (stateOf(stageId) !== 'locked') part.append(icon(STATES[stateOf(stageId)].icon, 'pill-icon'));
  }
  // The bar says the same to a screen reader.
  el('p', 'section-meta', head, menuProgress(done)).setAttribute('aria-hidden', 'true');

  const list = el('div', 'stage-list', path);
  list.id = 'lesson-row';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', vi.stageListLabel);
  for (const stageId of STAGE_IDS) {
    const state = stateOf(stageId);
    const card = el('button', 'stage-card', list);
    card.type = 'button';
    card.dataset.stageId = String(stageId);
    card.setAttribute('aria-pressed', String(stageId === spotlight));
    if (state === 'locked') card.dataset.locked = 'true';
    const drawing = createLessonIllustration(stageId, context.selectedVehicleId);
    drawing.removeAttribute('role');
    drawing.removeAttribute('aria-label');
    // The same as the spotlight drawing's, whose ids these would repeat.
    drawing.querySelector('defs')?.remove();
    const backdrop = el('span', 'stage-card-art', card);
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.append(drawing);
    const top = el('span', 'stage-card-top', card);
    el('span', 'stage-card-code', top, `${vi.menuStagePrefix} ${pad(stageId)}`);
    el('span', 'stage-card-title', card, shortStageTitle(stageId));
    el('span', `stage-card-status stage-card-status--${state}`, card)
      .append(icon(STATES[state].icon, 'pill-icon'), STATES[state].text);
    card.addEventListener('click', () => onAction({ type: 'preview-stage', stageId }), { signal });
  }

  addSlideButtons(head, list, signal);
  slideWithMouse(list, signal);
  list.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    // Otherwise the browser slides the row and leaves the focused card behind.
    event.preventDefault();
    const cards = [...list.querySelectorAll('button')];
    cards[cards.findIndex((card) => card === document.activeElement) + step]?.focus();
  }, { signal });
  list.addEventListener('focusin', ({ target }) => {
    // The browser leaves a card that is partly in view cut off. A mouse's card must not slide away under it.
    if (target instanceof HTMLElement && target.matches(':focus-visible')) slideIntoView(list, target);
  }, { signal });
}

const rowOf = (root: HTMLElement) => root.querySelector<HTMLElement>('.stage-list');
const chosenCard = (list: HTMLElement) => list.querySelector<HTMLElement>('[aria-pressed="true"]');

/** Where the row of a menu stands, for the menu that is drawn after it. */
export interface LessonRowPlace {
  readonly left: number;
  readonly lesson: string | undefined;
}

/** Null when no menu shows. */
export function lessonRowPlace(root: HTMLElement): LessonRowPlace | null {
  const list = rowOf(root);
  return list && { left: list.scrollLeft, lesson: chosenCard(list)?.dataset.stageId };
}

/**
 * Puts the row of a new menu in its place, once it is in the page. A menu that opens has the chosen lesson in the
 * middle. One that was only drawn again stays where it was, and shows all of a lesson that has just been chosen.
 */
export function placeLessonRow(root: HTMLElement, before: LessonRowPlace | null): void {
  const list = rowOf(root);
  const card = list && chosenCard(list);
  if (!card) return;
  if (!before) {
    list.scrollLeft = card.offsetLeft - (list.clientWidth - card.offsetWidth) / 2;
    return;
  }
  list.scrollLeft = before.left;
  if (card.dataset.stageId !== before.lesson) slideIntoView(list, card);
}

/** Slides no further than it must, and never moves the page up or down as `scrollIntoView` would. */
function slideIntoView(list: HTMLElement, card: HTMLElement): void {
  const edge = parseFloat(getComputedStyle(list).paddingLeft);
  const furthest = card.offsetLeft - edge;
  const least = card.offsetLeft + card.offsetWidth + edge - list.clientWidth;
  if (list.scrollLeft > furthest) slideTo(list, furthest);
  else if (list.scrollLeft < least) slideTo(list, least);
}

function slideTo(list: HTMLElement, left: number): void {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  list.scrollTo({ left, behavior: still ? 'auto' : 'smooth' });
}

/** Each press slides by the cards that fit, and starts the row with a whole one. */
function addSlideButtons(head: HTMLElement, list: HTMLElement, signal: AbortSignal): void {
  const group = el('div', 'row-buttons', head);
  const buttons = ([['left', vi.earlierLessons, -1], ['right', vi.laterLessons, 1]] as const).map(([side, name, way]) => {
    const button = el('button', 'row-button', group);
    button.type = 'button';
    button.setAttribute('aria-label', name);
    button.setAttribute('aria-controls', list.id);
    button.append(icon(side));
    button.addEventListener('click', () => {
      const [first, second] = list.querySelectorAll<HTMLElement>('.stage-card');
      const pitch = second!.offsetLeft - first!.offsetLeft;
      const fitting = Math.max(1, Math.floor((list.clientWidth - 2 * first!.offsetLeft) / pitch));
      slideTo(list, (Math.round(list.scrollLeft / pitch) + way * fitting) * pitch);
    }, { signal });
    return button;
  });
  // Dimmed at its end of the row, but not disabled: that would take the focus away from under a finger on Enter.
  const refresh = () => {
    const end = list.scrollWidth - list.clientWidth;
    buttons[0]!.setAttribute('aria-disabled', String(list.scrollLeft < 1));
    buttons[1]!.setAttribute('aria-disabled', String(list.scrollLeft > end - 1));
  };
  list.addEventListener('scroll', refresh, { passive: true, signal });
  if (typeof ResizeObserver === 'undefined') return;
  // Also tells when the row is first laid out.
  const observer = new ResizeObserver(refresh);
  observer.observe(list);
  signal.addEventListener('abort', () => observer.disconnect());
}

/** A finger, a touchpad and a wheel slide the row by the browser's own means. A mouse needs this. */
function slideWithMouse(list: HTMLElement, signal: AbortSignal): void {
  let from: { readonly x: number; readonly place: number } | null = null;
  let dragged = false;
  list.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button === 0) from = { x: event.clientX, place: list.scrollLeft };
  }, { signal });
  // On the window: a fast hand can leave the row with its first move.
  window.addEventListener('pointermove', (event) => {
    // Let go outside the row before it became a drag.
    if (!(event.buttons & 1)) from = null;
    if (!from) return;
    const moved = event.clientX - from.x;
    if (!dragged) {
      if (Math.abs(moved) < DRAG_PX) return;
      dragged = true;
      // Only now: a captured pointer would click the row instead of the card.
      list.setPointerCapture(event.pointerId);
      list.dataset.dragging = '';
    }
    list.scrollLeft = from.place - moved;
  }, { signal });
  for (const end of ['pointerup', 'pointercancel'] as const) {
    list.addEventListener(end, () => {
      from = null;
      delete list.dataset.dragging;
      // The click that ends a drag comes before this.
      setTimeout(() => { dragged = false; });
    }, { signal });
  }
  list.addEventListener('click', (event) => { if (dragged) event.stopPropagation(); }, { capture: true, signal });
}
