import { vi } from '../messages';
import type { ScreenContext } from '../runtime-types';
import { ENVIRONMENT_IDS } from '../world/environments';
import { TIMES_OF_DAY, WEATHERS } from '../world/weather/conditions';
import { hasObstacles, type WorldElements } from '../world/world-elements';
import { renderChoices } from './choice-tiles';
import { MAP_NAMES, TIME_NAMES, WEATHER_NAMES } from './condition-labels';
import type { MainMenuDeps } from './main-menu';
import { el, icon, type MenuIcon } from './menu-icons';
import { mapPictureUrl } from './menu-pictures';
import { prepareIcon } from './session-prepare';

/* "Lái tự do": where and in what to drive without a lesson, and its start button (#133). */

const WORLD_SWITCHES: readonly [keyof WorldElements, MenuIcon, string][] = [
  ['pedestrians', 'pedestrian', vi.worldPedestrians],
  ['cars', 'car', vi.worldCars],
  ['obstacles', 'cone', vi.worldObstacles],
];

function mapPicture(id: ScreenContext['selectedFreeDriveMap']): HTMLImageElement {
  const image = document.createElement('img');
  image.src = mapPictureUrl(id);
  image.alt = '';
  return image;
}

export function renderFreeDrivePanel(parent: HTMLElement, context: ScreenContext, deps: MainMenuDeps): void {
  const { onAction, signal } = deps;
  const map = context.selectedFreeDriveMap;
  const conditions = context.selectedConditions;
  const indoorNote = map === 'garage' ? 'indoor-weather-note' : undefined;

  const panel = el('section', 'menu-panel free-drive-panel', parent);
  const head = el('div', 'section-head', panel);
  const title = el('h2', 'section-title', head);
  title.id = 'free-drive-heading';
  title.append(icon('map', 'section-icon'), vi.freeDrive);
  panel.setAttribute('aria-labelledby', title.id);
  el('p', 'panel-note', head, vi.sandboxLabel);

  const view = el('div', 'map-choice', panel);
  const large = el('figure', 'map-large', view);
  large.append(mapPicture(map));
  el('figcaption', '', large, MAP_NAMES[map]);
  renderChoices(view, {
    name: 'free-drive-map', legend: vi.freeDriveMapLabel, className: 'choices--maps', describedBy: indoorNote,
    choices: ENVIRONMENT_IDS.map((value) => ({
      value, label: MAP_NAMES[value], decorate: (face: HTMLElement) => face.prepend(mapPicture(value)),
    })),
    value: map, signal,
    onChange: (environmentId) => onAction({ type: 'select-free-drive-map', environmentId }),
  });

  const settings = el('div', 'free-drive-settings', panel);
  renderChoices(settings, {
    name: 'free-drive-time', legend: vi.timeOfDayLabel, className: 'choices--icons',
    choices: TIMES_OF_DAY.map((value) => ({
      value, label: TIME_NAMES[value], decorate: (face: HTMLElement) => face.prepend(prepareIcon(value)),
    })),
    value: conditions.timeOfDay, signal,
    onChange: (timeOfDay) => onAction({ type: 'select-conditions', conditions: { ...conditions, timeOfDay } }),
  });
  const weather = renderChoices(settings, {
    name: 'free-drive-weather', legend: vi.weatherLabel, className: 'choices--icons', describedBy: indoorNote,
    choices: WEATHERS.map((value) => ({
      value, label: WEATHER_NAMES[value], decorate: (face: HTMLElement) => face.prepend(prepareIcon(value)),
    })),
    value: conditions.weather, signal,
    onChange: (value) => onAction({ type: 'select-conditions', conditions: { ...conditions, weather: value } }),
  });
  if (indoorNote) el('p', 'helper-note', weather, vi.indoorWeatherNote).id = indoorNote;

  const world = el('fieldset', 'world-elements', settings);
  el('legend', '', world, vi.worldElementsLabel);
  const elements = context.selectedWorldElements;
  for (const [key, iconName, text] of WORLD_SWITCHES) {
    const id = `world-${key}`;
    const row = el('label', 'setting-row setting-switch', world);
    row.htmlFor = id;
    row.append(icon(iconName));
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
    if (key === 'obstacles' && !hasObstacles(map)) {
      input.disabled = true;
      el('p', 'helper-note', world, vi.noObstaclesNote).id = 'world-obstacles-note';
      input.setAttribute('aria-describedby', 'world-obstacles-note');
    }
  }

  const start = el('button', 'primary-action start-free-drive', settings);
  start.type = 'button';
  start.id = 'start-free-drive';
  start.append(icon('play'), vi.startFreeDrive);
  el('span', 'sr-only', start, vi.startFreeDriveSuffix);
  start.disabled = deps.input ? !deps.input.ready : false;
  start.addEventListener('click', () => onAction({ type: 'free-drive' }), { signal });
}
