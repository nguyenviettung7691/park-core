import type { StageId } from '../contracts';
import { STAGE_IDS } from '../lessons/stage-ids';
import { menuProgress, vi } from '../messages';
import type { ScreenAction, ScreenContext } from '../runtime-types';
import type { OfflineStatus } from '../pwa/offline';
import { renderFreeDrivePanel } from './free-drive-panel';
import { guideLink } from './guide-links';
import { INFO_PAGES, INFO_TOPICS, REPO_URL, type InfoTopic } from './info-content';
import { externalLink } from './info-popup';
import { mountInstallButton } from './install-button';
import { createLessonIllustration } from './lesson-illustrations';
import { el, icon, type MenuIcon } from './menu-icons';
import { mountOfflineReady, mountOfflineUpdate } from './offline-status';
import type { InputSetup } from './screens';
import { prepareIcon } from './session-prepare';
import { renderVehiclePanel } from './vehicle-panel';

/* Main menu: the lesson hub, then one panel for the car and controls and one for free drive (#37, #133). */

export interface MainMenuDeps {
  onAction(action: ScreenAction): void;
  readonly input?: InputSetup;
  readonly signal: AbortSignal;
  button(label: string, handler: () => void, parent?: HTMLElement): HTMLButtonElement;
  /** The choice of controls as tiles, and the settings of a chosen controller. */
  inputControls(parent: HTMLElement): void;
  persistenceNotices(parent: HTMLElement): void;
  readonly offline?: OfflineStatus;
  readonly installAvailable?: boolean;
}

const INFO_ICONS: Readonly<Record<InfoTopic, MenuIcon>> = {
  license: 'scale', disclaimer: 'alert', security: 'shield', privacy: 'eye', about: 'info',
};

const pad = (stageId: StageId) => String(stageId).padStart(2, '0');

/** "Giai đoạn 4 — Đường 1 chiều: …" without the number, for a card that already shows it. */
export function shortStageTitle(stageId: StageId): string {
  return vi[`stage${stageId}`].replace(/^Giai đoạn \d+ — /, '');
}

/** At most this many roadmap cards share a wide-screen row. */
const MAX_ROADMAP_COLUMNS = 5;

/** Wide-screen roadmap columns: the fewest rows of at most five, filled as evenly as possible (7 → 4 + 3). */
export function roadmapColumns(count: number): number {
  return Math.ceil(count / Math.ceil(count / MAX_ROADMAP_COLUMNS));
}

/** The lesson shown in the spotlight: a previewed (locked) lesson, else the selection. */
export function spotlightStage(context: ScreenContext): StageId {
  return context.previewStageId ?? context.selectedStageId;
}

export function renderMainMenu(screen: HTMLElement, context: ScreenContext, deps: MainMenuDeps): void {
  const { onAction, input, signal } = deps;
  const spotlight = spotlightStage(context);
  const unlocked = (stageId: StageId) => context.unlockedStageIds.includes(stageId);
  const completed = (stageId: StageId) => context.progress.completedStages.includes(stageId);
  const inputBlocked = input ? !input.ready : false;

  screen.classList.add('menu-shell', 'game-popup');
  for (const corner of ['tl', 'tr', 'bl', 'br']) {
    el('span', `popup-corner popup-corner--${corner}`, screen).setAttribute('aria-hidden', 'true');
  }
  el('div', 'popup-hairline', screen).setAttribute('aria-hidden', 'true');

  // 1. Header
  const header = el('header', 'menu-header', screen);
  const brand = el('div', 'menu-brand', header);
  const mark = el('img', 'brand-mark', brand);
  mark.src = '/park-core-mark.svg';
  mark.alt = '';
  mark.setAttribute('aria-hidden', 'true');
  const titles = el('div', 'menu-titles', brand);
  const titleRow = el('div', 'menu-title-row', titles);
  el('h1', 'menu-wordmark', titleRow, vi.appTitle);
  el('span', 'eyebrow eyebrow--chip menu-chip', titleRow, vi.menuChip);
  el('p', 'menu-tagline', titles, vi.menuTitle);
  const status = el('div', 'menu-status', header);
  mountOfflineReady(status, deps.offline);
  mountInstallButton(status, deps.installAvailable === true, () => onAction({ type: 'install-app' }));

  // 2. History, help, settings and the guide
  const bar = el('nav', 'menu-bar', screen);
  bar.setAttribute('aria-label', vi.menuNavLabel);
  const barItems: readonly [string, MenuIcon, ScreenAction][] = [
    [vi.openHistory, 'clock', { type: 'open-history' }],
    [vi.help, 'help', { type: 'open-help' }],
    [vi.settingsTitle, 'gear', { type: 'open-settings', tab: 'view' }],
  ];
  for (const [text, name, action] of barItems) {
    const item = deps.button(text, () => onAction(action), bar);
    item.className = 'menu-bar-item';
    item.prepend(icon(name));
  }
  const guide = guideLink('menu-bar-guide');
  guide.prepend(icon('book'));
  bar.append(guide);

  const body = el('div', 'menu-body', screen);

  // 3. Lesson spotlight
  const hero = el('section', 'lesson-spotlight', body);
  hero.setAttribute('aria-label', vi.menuSpotlightLabel);
  const stage = el('div', 'illustration-stage', hero);
  const tags = el('div', 'briefing-chips', stage);
  el('span', 'vehicle-chip', tags).append(prepareIcon('car'), vi[context.selectedVehicleId]);
  const source = context.settings.inputSource;
  el('span', 'meta-chip', tags).append(icon(source), vi[source]);
  const art = el('figure', 'stage-art', stage);
  art.append(createLessonIllustration(spotlight, context.selectedVehicleId));
  el('p', 'stage-caption', stage, vi[`menuStageCaption${spotlight}`]);

  const copy = el('div', 'spotlight-copy', hero);
  const eyebrowRow = el('div', 'spotlight-eyebrow', copy);
  el('p', 'eyebrow', eyebrowRow, vi.yourNextLesson);
  const state = completed(spotlight) ? 'completed' : unlocked(spotlight) ? 'ready' : 'locked';
  const pill = el('p', `status-pill status-pill--${state}`, eyebrowRow);
  pill.append(icon(state === 'completed' ? 'check' : state === 'ready' ? 'dot' : 'lock', 'pill-icon'),
    state === 'completed' ? vi.completedStage : state === 'ready' ? vi.menuStatusReady : vi.menuStatusLocked);
  el('h2', 'spotlight-title', copy, vi[`stage${spotlight}`]);
  el('p', 'spotlight-goal', copy, vi[`goal${spotlight}`]);
  const actions = el('div', 'spotlight-actions', copy);
  const start = el('button', 'primary-action', actions);
  start.type = 'button';
  start.id = 'start-stage';
  start.append(icon('play'), vi.startStage);
  start.disabled = !unlocked(spotlight) || inputBlocked;
  start.addEventListener('click', () => onAction({
    type: 'start', stageId: spotlight, vehicleId: context.selectedVehicleId,
  }), { signal });
  if (!unlocked(spotlight)) el('p', 'locked-hint', actions, vi.menuLockedHint);

  // 4. Roadmap
  const roadmap = el('section', 'menu-roadmap', body);
  const roadmapHead = el('div', 'section-head', roadmap);
  const roadmapTitle = el('h2', 'section-title', roadmapHead);
  roadmapTitle.id = 'roadmap-heading';
  el('span', 'section-bar', roadmapTitle).setAttribute('aria-hidden', 'true');
  roadmapTitle.append(vi.curriculum);
  roadmap.setAttribute('aria-labelledby', roadmapTitle.id);
  el('p', 'section-meta', roadmapHead, menuProgress(STAGE_IDS.filter(completed).length));
  const list = el('div', 'stage-list', roadmap);
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', vi.stageListLabel);
  list.style.setProperty('--stage-columns', String(roadmapColumns(STAGE_IDS.length)));
  for (const stageId of STAGE_IDS) {
    const card = el('button', 'stage-card', list);
    card.type = 'button';
    card.dataset.stageId = String(stageId);
    card.setAttribute('aria-pressed', String(stageId === spotlight));
    if (!unlocked(stageId)) card.dataset.locked = 'true';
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
    const foot = el('span', `stage-card-status stage-card-status--${
      completed(stageId) ? 'completed' : unlocked(stageId) ? 'ready' : 'locked'}`, card);
    foot.append(icon(completed(stageId) ? 'check' : unlocked(stageId) ? 'dot' : 'lock', 'pill-icon'),
      completed(stageId) ? vi.completedStage : unlocked(stageId) ? vi.menuUnlocked : vi.lockedStage);
    card.addEventListener('click', () => onAction({ type: 'preview-stage', stageId }), { signal });
  }

  // Storage and update notices sit above the panels.
  const notices = el('div', 'menu-notices', body);
  deps.persistenceNotices(notices);
  if (!notices.childElementCount) notices.remove();
  mountOfflineUpdate(body, deps.offline, () => onAction({ type: 'apply-update' }));

  // 5. What to drive and how, then free drive
  renderVehiclePanel(body, context, deps);
  renderFreeDrivePanel(body, context, deps);

  // 6. Footer: the information popups (#131)
  const notes = el('footer', 'menu-notes', body);
  const info = el('nav', 'menu-info', notes);
  info.setAttribute('aria-label', 'Thông tin về Park-Core');
  for (const topic of INFO_TOPICS) {
    const item = deps.button(INFO_PAGES[topic].title, () => onAction({ type: 'open-info', topic }), info);
    item.className = 'menu-info-item';
    item.prepend(icon(INFO_ICONS[topic], 'menu-info-icon'));
  }
  const repo = externalLink({ text: 'GitHub', href: REPO_URL }, 'menu-info-item');
  repo.prepend(icon('github', 'menu-info-icon'));
  info.append(repo);
}
