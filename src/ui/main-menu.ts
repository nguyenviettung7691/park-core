import type { StageId } from '../contracts';
import { STAGE_IDS } from '../lessons/stage-ids';
import { menuProgress, vi } from '../messages';
import { ENVIRONMENT_IDS, isEnvironmentId } from '../world/environments';
import {
  isTimeOfDay, isWeather, TIMES_OF_DAY, WEATHERS,
} from '../world/weather/conditions';
import { hasObstacles, type WorldElements } from '../world/world-elements';
import type { ScreenAction, ScreenContext } from '../runtime-types';
import { MAP_NAMES, TIME_NAMES, WEATHER_NAMES } from './condition-labels';
import { renderControlsFor } from './controls-guide';
import { guideLink } from './guide-links';
import { createLessonIllustration } from './lesson-illustrations';
import { INFO_PAGES, INFO_TOPICS, REPO_URL, type InfoTopic } from './info-content';
import { externalLink } from './info-popup';
import type { InputSetup } from './screens';
import { mountOfflineStatus } from './offline-status';
import { mountInstallButton } from './install-button';
import type { OfflineStatus } from '../pwa/offline';

/* Main menu lesson hub (UI batch 02, #37). */

export interface MainMenuDeps {
  onAction(action: ScreenAction): void;
  readonly input?: InputSetup;
  readonly signal: AbortSignal;
  button(label: string, handler: () => void, parent?: HTMLElement): HTMLButtonElement;
  inputControls(parent: HTMLElement): void;
  persistenceNotices(parent: HTMLElement): void;
  readonly offline?: OfflineStatus;
  readonly installAvailable?: boolean;
}

const ICONS = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  dot: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  wheel: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3v6.5M4.5 15.5l5.5-2.5M19.5 15.5L14 13"/>',
  map: '<path d="M9 20l-5.5-2.7V4.5L9 7.2m0 12.8 6-3m-6 3V7.2m6 9.8 5.5 2.7V6.8L15 4m0 13V4m0 0L9 7.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.2-2.4 3.7m0 3h.01"/>',
  gear: '<path d="M10.33 4.32c.43-1.76 2.92-1.76 3.35 0a1.72 1.72 0 0 0 2.57 1.06c1.54-.94 3.31.83 2.37 2.37a1.72 1.72 0 0 0 1.07 2.57c1.75.43 1.75 2.92 0 3.35a1.72 1.72 0 0 0-1.07 2.57c.94 1.54-.83 3.31-2.37 2.37a1.72 1.72 0 0 0-2.57 1.07c-.43 1.75-2.92 1.75-3.35 0a1.72 1.72 0 0 0-2.57-1.07c-1.54.94-3.31-.83-2.37-2.37a1.72 1.72 0 0 0-1.07-2.57c-1.75-.43-1.75-2.92 0-3.35a1.72 1.72 0 0 0 1.07-2.57c-.94-1.54.83-3.31 2.37-2.37 1-.6 2.3-.07 2.57-1.06z"/><circle cx="12" cy="12" r="3"/>',
  book: '<path d="M12 6.5C10 5 7 4.5 3 5v13.5c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zm0 0V20"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  scale: '<path d="M12 4v16M8 20h8M5 7h14M5 7l-3 7a3.2 3.2 0 0 0 6 0zM19 7l-3 7a3.2 3.2 0 0 0 6 0z"/>',
  alert: '<path d="M12 4 2.5 20h19zM12 10v4.5m0 2.5h.01"/>',
  shield: '<path d="M12 3l7.5 2.8v5.7c0 4.4-3 7.8-7.5 9.5-4.5-1.7-7.5-5.1-7.5-9.5V5.8z"/><path d="M8.8 12l2.2 2.2 4.2-4.4"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5m0-9h.01"/>',
  github: '<path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/>',
} as const;

const INFO_ICONS: Readonly<Record<InfoTopic, keyof typeof ICONS>> = {
  license: 'scale', disclaimer: 'alert', security: 'shield', privacy: 'eye', about: 'info',
};

function icon(name: keyof typeof ICONS, className = 'action-icon'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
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

const pad = (stageId: StageId) => String(stageId).padStart(2, '0');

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
  const vehicleName = vi[context.selectedVehicleId];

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
  const badges = el('div', 'menu-badges', header);
  const badge = (label: string, value: string) => {
    const item = el('p', 'menu-badge', badges);
    el('span', 'menu-badge-label', item, label);
    el('span', 'menu-badge-value', item, value);
  };
  badge(vi.menuVehicleBadge, vehicleName);
  badge(vi.menuInputBadge, context.settings.inputSource === 'gamepad' ? vi.gamepad : vi.keyboard);
  mountInstallButton(badges, deps.installAvailable === true, () => onAction({ type: 'install-app' }));

  const body = el('div', 'menu-body', screen);

  // 2. Lesson spotlight
  const hero = el('section', 'lesson-spotlight', body);
  hero.setAttribute('aria-label', vi.menuSpotlightLabel);
  const stage = el('div', 'illustration-stage', hero);
  const tags = el('div', 'stage-tags', stage);
  const label = el('span', 'stage-label', tags, `${vi.menuStagePrefix} ${pad(spotlight)} // ${vi[`menuStageTag${spotlight}`]}`);
  label.prepend(el('span', 'stage-bullet'));
  el('span', 'stage-tag', tags,
    context.selectedVehicleId === 'cuv' ? vi.menuVehicleTagCuv : vi.menuVehicleTagSedan);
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

  // 3. Roadmap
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
    const top = el('span', 'stage-card-top', card);
    el('span', 'stage-card-code', top, `${vi.menuStagePrefix} ${pad(stageId)}`);
    if (stageId === spotlight) el('span', 'stage-card-selected', top, vi.menuSelectedTag);
    el('span', 'stage-card-title', card, vi[`stage${stageId}`]);
    const foot = el('span', `stage-card-status stage-card-status--${
      completed(stageId) ? 'completed' : unlocked(stageId) ? 'ready' : 'locked'}`, card);
    foot.append(icon(completed(stageId) ? 'check' : unlocked(stageId) ? 'dot' : 'lock', 'pill-icon'),
      completed(stageId) ? vi.completedStage : unlocked(stageId) ? vi.menuUnlocked : vi.lockedStage);
    card.addEventListener('click', () => onAction({ type: 'preview-stage', stageId }), { signal });
  }

  // Storage notices sit above the setup panel.
  const notices = el('div', 'menu-notices', body);
  deps.persistenceNotices(notices);
  if (!notices.childElementCount) notices.remove();
  mountOfflineStatus(body, deps.offline, () => onAction({ type: 'apply-update' }));

  // 4. Vehicle and controls
  const setup = el('section', 'setup-panel', body);
  setup.setAttribute('aria-label', vi.setupLabel);
  const setupHead = el('div', 'section-head', setup);
  const setupTitle = el('h2', 'section-title', setupHead);
  setupTitle.append(icon('wheel', 'section-icon'), vi.setupLabel);
  el('p', 'section-meta', setupHead, vi.menuSetupSubtitle);
  const vehicleLabel = el('label', '', setup, vi.vehicleLabel);
  vehicleLabel.htmlFor = 'vehicle';
  const select = el('select', '', setup);
  select.id = 'vehicle';
  for (const id of ['sedan', 'cuv'] as const) {
    const option = el('option', '', select, vi[id]);
    option.value = id;
  }
  select.value = context.selectedVehicleId;
  select.addEventListener('change', () => {
    if (select.value !== 'sedan' && select.value !== 'cuv') throw new RangeError('Invalid vehicle selection');
    onAction({ type: 'select-vehicle', vehicleId: select.value });
  }, { signal });
  const mapLabel = el('label', '', setup, vi.freeDriveMapLabel);
  mapLabel.htmlFor = 'free-drive-map';
  const mapSelect = el('select', '', setup);
  mapSelect.id = 'free-drive-map';
  for (const id of ENVIRONMENT_IDS) {
    const option = el('option', '', mapSelect, MAP_NAMES[id]);
    option.value = id;
  }
  mapSelect.value = context.selectedFreeDriveMap;
  mapSelect.addEventListener('change', () => {
    if (!isEnvironmentId(mapSelect.value)) throw new RangeError('Invalid map selection');
    onAction({ type: 'select-free-drive-map', environmentId: mapSelect.value });
  }, { signal });
  const conditions = context.selectedConditions;
  const timeLabel = el('label', '', setup, vi.timeOfDayLabel);
  timeLabel.htmlFor = 'free-drive-time';
  const timeSelect = el('select', '', setup);
  timeSelect.id = 'free-drive-time';
  for (const id of TIMES_OF_DAY) el('option', '', timeSelect, TIME_NAMES[id]).value = id;
  timeSelect.value = conditions.timeOfDay;
  timeSelect.addEventListener('change', () => {
    if (!isTimeOfDay(timeSelect.value)) throw new RangeError('Invalid time of day selection');
    onAction({ type: 'select-conditions', conditions: { ...conditions, timeOfDay: timeSelect.value } });
  }, { signal });
  const weatherLabel = el('label', '', setup, vi.weatherLabel);
  weatherLabel.htmlFor = 'free-drive-weather';
  const weatherSelect = el('select', '', setup);
  weatherSelect.id = 'free-drive-weather';
  for (const id of WEATHERS) el('option', '', weatherSelect, WEATHER_NAMES[id]).value = id;
  weatherSelect.value = conditions.weather;
  weatherSelect.addEventListener('change', () => {
    if (!isWeather(weatherSelect.value)) throw new RangeError('Invalid weather selection');
    onAction({ type: 'select-conditions', conditions: { ...conditions, weather: weatherSelect.value } });
  }, { signal });
  if (context.selectedFreeDriveMap === 'garage') {
    el('p', 'helper-note', setup, vi.indoorWeatherNote).id = 'indoor-weather-note';
    mapSelect.setAttribute('aria-describedby', 'indoor-weather-note');
  }
  const worldSet = el('fieldset', 'world-elements', setup);
  el('legend', '', worldSet, vi.worldElementsLabel);
  const elements = context.selectedWorldElements;
  const worldSwitches: readonly [keyof WorldElements, string, string][] = [
    ['pedestrians', 'world-pedestrians', vi.worldPedestrians],
    ['cars', 'world-cars', vi.worldCars],
    ['obstacles', 'world-obstacles', vi.worldObstacles],
  ];
  for (const [key, id, text] of worldSwitches) {
    const row = el('label', 'setting-row setting-switch', worldSet);
    row.htmlFor = id;
    el('span', 'setting-label', row, text);
    const input = el('input', 'switch-input', row);
    input.type = 'checkbox';
    input.id = id;
    input.name = id;
    input.setAttribute('role', 'switch');
    input.checked = elements[key];
    el('span', 'switch-track', row).setAttribute('aria-hidden', 'true');
    input.addEventListener('change', () => {
      onAction({ type: 'select-world-elements', elements: { ...elements, [key]: input.checked } });
    }, { signal });
    if (key === 'obstacles' && !hasObstacles(context.selectedFreeDriveMap)) {
      input.disabled = true;
      el('p', 'helper-note', worldSet, vi.noObstaclesNote).id = 'world-obstacles-note';
      input.setAttribute('aria-describedby', 'world-obstacles-note');
    }
  }
  deps.inputControls(setup);
  const details = el('details', 'full-controls', setup);
  el('summary', '', details, vi.fullControls);
  details.append(renderControlsFor(deps.input?.source ?? context.settings.inputSource, deps.input?.guideKind));

  // 5. Navigation
  const nav = el('nav', 'menu-nav', body);
  nav.setAttribute('aria-label', vi.menuNavLabel);
  const navItems: readonly [string, keyof typeof ICONS, ScreenAction][] = [
    [vi.freeDrive, 'map', { type: 'free-drive' }],
    [vi.openHistory, 'clock', { type: 'open-history' }],
    [vi.help, 'help', { type: 'open-help' }],
    [vi.settingsTitle, 'gear', { type: 'open-settings', tab: 'view' }],
  ];
  for (const [text, name, action] of navItems) {
    const item = deps.button(text, () => onAction(action), nav);
    item.className = 'menu-nav-btn';
    item.prepend(icon(name, 'menu-nav-icon'));
    item.append(icon('chevron', 'menu-nav-chevron'));
    if (action.type === 'free-drive') item.disabled = inputBlocked;
  }
  for (const lang of ['vi', 'en'] as const) {
    const link = guideLink(lang, 'menu-nav-btn');
    link.prepend(icon('book', 'menu-nav-icon'));
    nav.append(link);
  }

  // 6. Footer: a note, then the information popups (#131)
  const notes = el('footer', 'menu-notes', body);
  el('p', 'safety-note', notes, vi.sandboxLabel);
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
