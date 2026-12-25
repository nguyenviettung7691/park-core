// @vitest-environment jsdom
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen, type InputSetup } from './screens';
import { roadmapColumns } from './main-menu';
import { INFO_PAGES, INFO_TOPICS, REPO_URL } from './info-content';
import type { ScreenContext } from '../runtime-types';
import { menuProgress, vi as messages } from '../messages';
import { STAGE_IDS } from '../lessons/stage-ids';
import { controllerProfiles } from '../input/profiles';

afterEach(() => document.body.replaceChildren());

const context: ScreenContext = {
  onboarding: { dismissed: true, status: 'persistent' },
  onboardingResetRequested: false,
  progress: { version: 2, completedStages: [], lastVehicle: 'sedan', lastFreeDriveMap: 'garage', lastTimeOfDay: 'noon', lastWeather: 'clear', lastWorldElements: DEFAULT_WORLD_ELEMENTS },
  settings: {
    version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
    cameraMode: 'driver', overhead: false, trajectory: false,
    inputSource: 'keyboard', preset: 'high', resolutionScale: 1,
    frameRateCap: 'display', antialias: true,
    mirrorQuality: 'high', overheadQuality: 'high',
  },
  selectedStageId: 1,
  selectedVehicleId: 'sedan',
  selectedFreeDriveMap: 'garage',
  selectedConditions: { timeOfDay: 'noon', weather: 'clear' },
  selectedWorldElements: DEFAULT_WORLD_ELEMENTS,
  previewStageId: null,
  unlockedStageIds: [1],
  recordStatus: { progress: 'persistent', settings: 'persistent', calibration: 'persistent' },
  resetRequested: null,
};
const keyboard: InputSetup = {
  source: 'keyboard', index: null, devices: [], ready: true, savedCalibrationAvailable: false,
  lookButtonsMissing: false, profiles: controllerProfiles, matchedProfileId: null,
};

function mount(ctx: Partial<ScreenContext> = {}, input: InputSetup | undefined = keyboard) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  mountScreen(element, { kind: 'menu' }, { ...context, ...ctx }, action, undefined, input);
  return { element, action };
}
const byText = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll('button')].find((node) => node.textContent === text);
const start = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('#start-stage')!;

it('header shows the emblem, title, chip and current vehicle and input', () => {
  const { element } = mount();
  expect(element.querySelector('.brand-mark')?.getAttribute('src')).toBe('/park-core-mark.svg');
  expect(element.querySelector('h1')?.textContent).toBe(messages.appTitle);
  const header = element.querySelector('header')!.textContent;
  for (const text of [messages.menuChip, messages.sedan, messages.keyboard]) expect(header).toContain(text);
});

it('names lessons 4 and 9 after the one-way street', () => {
  expect(messages.stage4).toBe('Giai đoạn 4 — Đường 1 chiều: đỗ song song');
  expect(messages.stage9).toBe('Giai đoạn 9 — Đường 1 chiều: đỗ song song thích ứng');
});

it('spotlight follows the preview', () => {
  const { element } = mount({ previewStageId: 4 });
  const spotlight = element.querySelector<HTMLElement>('.lesson-spotlight')!;
  expect(spotlight.querySelector('h2')?.textContent).toBe(messages.stage4);
  expect(spotlight.textContent).toContain(messages.menuStatusLocked);
  expect(spotlight.textContent).toContain(messages.menuLockedHint);
  expect(spotlight.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toBe(messages.menuArtLabel4);
});

it('start is disabled for a locked spotlight', () => {
  expect(start(mount({ previewStageId: 4 }).element).disabled).toBe(true);
  document.body.replaceChildren();
  const { element, action } = mount();
  expect(start(element).disabled).toBe(false);
  start(element).click();
  expect(action).toHaveBeenLastCalledWith({ type: 'start', stageId: 1, vehicleId: 'sedan' });
});

it('start and free drive wait for a ready controller', () => {
  const { element } = mount({}, { ...keyboard, source: 'gamepad', ready: false });
  expect(start(element).disabled).toBe(true);
  expect(byText(element, messages.freeDrive)?.disabled).toBe(true);
});

it('cards preview every stage and mark locked ones', () => {
  const { element, action } = mount();
  const cards = [...element.querySelectorAll<HTMLButtonElement>('[data-stage-id]')];
  expect(cards.map((card) => Number(card.dataset.stageId))).toEqual([...STAGE_IDS]);
  expect(cards.map((card) => card.querySelector('.stage-card-code')?.textContent))
    .toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09'].map((code) => `${messages.menuStagePrefix} ${code}`));
  expect(cards.every((card) => !card.disabled)).toBe(true);
  for (const card of cards.slice(1)) {
    expect(card.dataset.locked).toBe('true');
    expect(card.textContent).toContain(messages.lockedStage);
  }
  expect(cards[0]!.dataset.locked).toBeUndefined();
  expect(cards[0]!.getAttribute('aria-pressed')).toBe('true');
  expect(cards[0]!.textContent).toContain(messages.menuSelectedTag);
  cards[5]!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'preview-stage', stageId: 6 });
});

it('progress counts completed stages', () => {
  const { element } = mount({
    progress: {
      version: 2, completedStages: [1, 2], lastVehicle: 'sedan', lastFreeDriveMap: 'garage',
      lastTimeOfDay: 'noon', lastWeather: 'clear', lastWorldElements: DEFAULT_WORLD_ELEMENTS,
    },
    unlockedStageIds: [1, 2, 3],
  });
  expect(element.textContent).toContain(menuProgress(2));
  expect(menuProgress(2)).toBe(`Tiến độ: 2 / ${STAGE_IDS.length} hoàn thành`);
});

it('navigation buttons keep their exact labels', () => {
  const { element, action } = mount();
  const expected = [
    [messages.freeDrive, { type: 'free-drive' }],
    [messages.openHistory, { type: 'open-history' }],
    [messages.help, { type: 'open-help' }],
    [messages.settingsTitle, { type: 'open-settings', tab: 'view' }],
  ] as const;
  for (const [label, emitted] of expected) {
    byText(element, label)!.click();
    expect(action).toHaveBeenLastCalledWith(emitted);
  }
});

it('setup keeps the existing controls', () => {
  let { element } = mount();
  expect(element.querySelector('#vehicle')).not.toBeNull();
  expect(element.querySelector('#input-source')).not.toBeNull();
  expect(element.querySelector('details > summary')?.textContent).toBe(messages.fullControls);
  document.body.replaceChildren();
  ({ element } = mount({}, { ...keyboard, source: 'gamepad', index: 0, devices: [{ index: 0, id: 'wheel' }] }));
  expect(element.querySelector('#input-device')).not.toBeNull();
  expect(element.querySelector('[data-controller-profile]')).not.toBeNull();
  expect(element.querySelector('#calibrate-device')).not.toBeNull();
});

it('free-drive map picker lists every map in order and emits the choice', () => {
  const { element, action } = mount({ selectedFreeDriveMap: 'park' });
  const select = element.querySelector<HTMLSelectElement>('#free-drive-map')!;
  expect([...select.options].map((option) => [option.value, option.textContent])).toEqual([
    ['garage', 'Hầm gửi xe B1'], ['roadside', 'Đường 1 chiều'], ['alley', 'Ngõ hẹp'],
    ['two-way', 'Đường hai chiều'], ['park', 'Công viên – đường quê'], ['carpark', 'Bãi đỗ xe nhiều tầng'],
  ]);
  expect(select.value).toBe('park');
  const label = [...element.querySelectorAll('label')].find((node) => node.htmlFor === 'free-drive-map');
  expect(label?.textContent).toBe('Bản đồ lái tự do');
  select.value = 'alley';
  select.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({ type: 'select-free-drive-map', environmentId: 'alley' });
});

it('selecting the multi-storey car park emits its map id', () => {
  const { element, action } = mount();
  const select = element.querySelector<HTMLSelectElement>('#free-drive-map')!;
  expect(select.options).toHaveLength(6);
  expect(select.options[5]).toMatchObject({ value: 'carpark', textContent: 'Bãi đỗ xe nhiều tầng' });
  select.value = 'carpark';
  select.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({ type: 'select-free-drive-map', environmentId: 'carpark' });
});

it('time and weather selects list every choice in order, preselected, and emit the pair', () => {
  const { element, action } = mount({
    selectedFreeDriveMap: 'roadside', selectedConditions: { timeOfDay: 'night', weather: 'storm' },
  });
  const time = element.querySelector<HTMLSelectElement>('#free-drive-time')!;
  const weather = element.querySelector<HTMLSelectElement>('#free-drive-weather')!;
  expect([...time.options].map((option) => [option.value, option.textContent])).toEqual([
    ['daybreak', 'Bình minh'], ['daytime', 'Buổi sáng'], ['noon', 'Giữa trưa'],
    ['afternoon', 'Buổi chiều'], ['sunset', 'Hoàng hôn'], ['night', 'Ban đêm'],
  ]);
  expect([...weather.options].map((option) => [option.value, option.textContent])).toEqual([
    ['clear', 'Trời quang'], ['cloudy', 'Nhiều mây'], ['fog', 'Sương mù'],
    ['light-rain', 'Mưa nhỏ'], ['heavy-rain', 'Mưa to'], ['storm', 'Giông bão'],
  ]);
  expect(time.value).toBe('night');
  expect(weather.value).toBe('storm');
  const labelFor = (id: string) =>
    [...element.querySelectorAll('label')].find((node) => node.htmlFor === id)?.textContent;
  expect(labelFor('free-drive-time')).toBe('Thời điểm');
  expect(labelFor('free-drive-weather')).toBe('Thời tiết');
  // Both follow the map select.
  const map = element.querySelector('#free-drive-map')!;
  expect(map.compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(time.compareDocumentPosition(weather) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  time.value = 'sunset';
  time.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'select-conditions', conditions: { timeOfDay: 'sunset', weather: 'storm' },
  });
  weather.value = 'fog';
  weather.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenLastCalledWith({
    type: 'select-conditions', conditions: { timeOfDay: 'night', weather: 'fog' },
  });
});

it('notes that weather does not reach the indoor garage, and only there', () => {
  expect(mount({ selectedFreeDriveMap: 'garage' }).element.textContent)
    .toContain('Bản đồ trong nhà: thời tiết không ảnh hưởng');
  document.body.replaceChildren();
  expect(mount({ selectedFreeDriveMap: 'roadside' }).element.textContent)
    .not.toContain('Bản đồ trong nhà: thời tiết không ảnh hưởng');
});

it('footer keeps the free-drive note and moves the trial notice to the disclaimer', () => {
  const { element } = mount();
  expect(element.querySelector('footer.menu-notes')?.textContent).toContain(messages.sandboxLabel);
  expect(element.textContent).not.toContain(messages.menuNotice);
});

it('footer opens each information popup and links to GitHub', () => {
  const { element, action } = mount();
  const nav = element.querySelector<HTMLElement>('footer .menu-info')!;
  for (const topic of INFO_TOPICS) {
    byText(nav, INFO_PAGES[topic].title)!.click();
    expect(action).toHaveBeenLastCalledWith({ type: 'open-info', topic });
  }
  const link = nav.querySelector('a')!;
  expect(link.href).toBe(REPO_URL);
  expect(link.textContent).toBe('GitHub, mở trong thẻ mới');
  expect(nav.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(6);
});

it('gamepad source shows the gamepad guide in the full controls disclosure', () => {
  const { element } = mount({}, { ...keyboard, source: 'gamepad' });
  expect(element.querySelector('details.full-controls .gamepad-guide')).not.toBeNull();
  expect(element.querySelector('.gamepad-guide svg[data-controller-kind="gamepad"]')).not.toBeNull();
  const wheel = mount({}, { ...keyboard, source: 'gamepad', guideKind: 'wheel' });
  expect(wheel.element.querySelector('.gamepad-guide svg[data-controller-kind="wheel"]')).not.toBeNull();
});

it('world fieldset holds three switches checked from the saved elements', () => {
  const { element } = mount({
    selectedFreeDriveMap: 'alley', selectedWorldElements: { pedestrians: true, cars: false, obstacles: true },
  });
  const set = element.querySelector<HTMLFieldSetElement>('fieldset.world-elements')!;
  expect(set.querySelector('legend')?.textContent).toBe('Thế giới');
  const box = (id: string) => set.querySelector<HTMLInputElement>(`#${id}`)!;
  expect(box('world-pedestrians').checked).toBe(true);
  expect(box('world-cars').checked).toBe(false);
  expect(box('world-obstacles').checked).toBe(true);
  expect(set.textContent).toContain('Người đi bộ');
  expect(set.textContent).toContain('Xe đang chạy');
  expect(set.textContent).toContain('Vật cản');
});

it('unchecking a world switch emits the new elements', () => {
  const { element, action } = mount({ selectedFreeDriveMap: 'alley' });
  const cars = element.querySelector<HTMLInputElement>('#world-cars')!;
  cars.checked = false;
  cars.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenCalledWith({
    type: 'select-world-elements', elements: { pedestrians: true, cars: false, obstacles: true },
  });
});

it('obstacle switch is disabled with a note on maps without props, and keeps its saved value', () => {
  const off = { pedestrians: true, cars: true, obstacles: false };
  const garage = mount({ selectedFreeDriveMap: 'garage', selectedWorldElements: off }).element;
  const box = garage.querySelector<HTMLInputElement>('#world-obstacles')!;
  expect(box.disabled).toBe(true);
  expect(box.checked).toBe(false);
  const note = garage.querySelector<HTMLElement>(`#${box.getAttribute('aria-describedby')}`)!;
  expect(note.textContent).toBe('Bản đồ này không có vật cản');
  document.body.replaceChildren();
  const alley = mount({ selectedFreeDriveMap: 'alley', selectedWorldElements: off }).element;
  const open = alley.querySelector<HTMLInputElement>('#world-obstacles')!;
  expect(open.disabled).toBe(false);
  expect(open.hasAttribute('aria-describedby')).toBe(false);
  expect(alley.textContent).not.toContain('Bản đồ này không có vật cản');
});

it.each([[5, 5], [6, 3], [7, 4], [8, 4], [9, 5], [10, 5]])('lays %i roadmap cards out in balanced rows of %i', (count, columns) => {
  expect(roadmapColumns(count)).toBe(columns);
});

it('the roadmap carries its wide-screen column count', () => {
  const { element } = mount();
  const list = element.querySelector<HTMLElement>('.stage-list')!;
  expect(list.style.getPropertyValue('--stage-columns')).toBe(String(roadmapColumns(STAGE_IDS.length)));
});

it('the menu places the status above the setup panel', () => {
  const element = document.createElement('div');
  document.body.append(element);
  mountScreen(element, { kind: 'menu' }, context, vi.fn(), {
    state: { kind: 'menu' }, preview: 'closed', offline: { ready: true, updateReady: false, outdated: false },
  }, keyboard);
  const status = element.querySelector('#offline-status')!;
  const setup = element.querySelector('.setup-panel')!;
  expect(status.textContent).toContain('Sẵn sàng dùng ngoại tuyến');
  expect(status.compareDocumentPosition(setup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('the install button sits in the menu header', () => {
  const element = document.createElement('div');
  document.body.append(element);
  mountScreen(element, { kind: 'menu' }, context, vi.fn(), {
    state: { kind: 'menu' }, preview: 'closed', installAvailable: true,
  }, keyboard);
  const button = element.querySelector<HTMLButtonElement>('.menu-header #install-app');
  expect(button).not.toBeNull();
  expect(button!.hidden).toBe(false);
});

it('the nav ends with the two guide links, after the four buttons', () => {
  const { element, action } = mount({}, { ...keyboard, source: 'gamepad', ready: false });
  const nav = element.querySelector('.menu-nav')!;
  expect([...nav.children].map((child) => child.tagName))
    .toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON', 'A', 'A']);
  const links = [...nav.querySelectorAll('a')];
  expect(links.map((link) => [link.getAttribute('href'), link.target, link.querySelector('.guide-link-label')?.textContent]))
    .toEqual([
      ['/guide/park-core-huong-dan-su-dung.pdf', '_blank', messages.guideVi],
      ['/guide/park-core-user-guide-en.pdf', '_blank', messages.guideEn],
    ]);
  expect(links.map((link) => link.getAttribute('lang'))).toEqual([null, 'en']);
  for (const link of links) {
    expect(link.classList.contains('menu-nav-btn')).toBe(true);
    expect(link.querySelector('svg.menu-nav-icon')).not.toBeNull();
    link.addEventListener('click', (event) => event.preventDefault());
    link.click();
  }
  expect(action).not.toHaveBeenCalled();
});
