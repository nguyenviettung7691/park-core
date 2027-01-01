// @vitest-environment jsdom
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import pkg from '../../package.json';
import { mountScreen, type InputSetup } from './screens';
import { shortStageTitle } from './lesson-path';
import { choicesOf, choose, chosen } from '../test/menu-choices';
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
const FREE_DRIVE_START = 'Bắt đầu lái tự do';
const follows = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
const start = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('#start-stage')!;

it('header shows the emblem, title and chip, and repeats no choice', () => {
  const { element } = mount();
  expect(element.querySelector('.brand-mark')?.getAttribute('src')).toBe('/park-core-mark.svg');
  expect(element.querySelector('h1')?.textContent).toBe(messages.appTitle);
  const header = element.querySelector('header')!.textContent;
  expect(header).toContain(messages.menuChip);
  for (const text of [messages.sedan, messages.keyboard, 'XE', 'ĐIỀU KHIỂN']) expect(header).not.toContain(text);
});

it.each([['keyboard', messages.keyboard], ['gamepad', messages.gamepad]] as const)(
  'the lesson picture is tagged with the car and the %s, and nothing else', (inputSource, name) => {
    const { element } = mount({ selectedVehicleId: 'cuv', settings: { ...context.settings, inputSource } });
    const stage = element.querySelector('.illustration-stage')!;
    const tags = [...stage.querySelectorAll('.briefing-chips > span')];
    expect(tags.map((tag) => tag.textContent)).toEqual([messages.cuv, name]);
    for (const tag of tags) expect(tag.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(stage.textContent).not.toContain('//');
  });

it('lesson cards leave out the number that their code shows', () => {
  expect(shortStageTitle(4)).toBe('Đường 1 chiều: đỗ song song');
  const { element } = mount();
  for (const stageId of STAGE_IDS) {
    const card = element.querySelector(`[data-stage-id="${stageId}"]`)!;
    const title = card.querySelector('.stage-card-title')!.textContent!;
    expect(title).toBe(shortStageTitle(stageId));
    expect(title).not.toContain('Giai đoạn');
    expect(messages[`stage${stageId}`].endsWith(title)).toBe(true);
  }
});

it('each lesson card has its own drawing behind it, hidden from screen readers', () => {
  const { element } = mount();
  const drawings = [...element.querySelectorAll('.stage-card .stage-card-art')];
  expect(drawings).toHaveLength(STAGE_IDS.length);
  for (const drawing of drawings) {
    expect(drawing.getAttribute('aria-hidden')).toBe('true');
    expect(drawing.querySelectorAll('svg')).toHaveLength(1);
    expect(drawing.querySelector('[role="img"]')).toBeNull();
  }
  expect(new Set(drawings.map((drawing) => drawing.innerHTML)).size).toBe(STAGE_IDS.length);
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
  expect(byText(element, FREE_DRIVE_START)?.disabled).toBe(true);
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
  expect(cards[0]!.textContent!.toUpperCase()).not.toContain('ĐANG CHỌN');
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

it('the progress bar has one part per lesson, and done, next and locked differ by more than colour (#230)', () => {
  const { element } = mount({
    progress: { ...context.progress, completedStages: [1, 2] }, unlockedStageIds: [1, 2, 3],
  });
  const bar = element.querySelector<HTMLElement>('.menu-roadmap [role="progressbar"]')!;
  const parts = [...bar.children] as HTMLElement[];
  expect(parts.map((part) => part.dataset.state))
    .toEqual(['completed', 'completed', 'ready', ...Array.from({ length: 6 }, () => 'locked')]);
  const marks = ['completed', 'ready', 'locked'].map((state) =>
    parts.find((part) => part.dataset.state === state)!.innerHTML);
  expect(new Set(marks).size).toBe(3);
  expect(follows(bar, element.querySelector('.stage-list')!)).toBe(true);
});

it('a screen reader hears the progress once, as a number (#230)', () => {
  const { element } = mount({
    progress: { ...context.progress, completedStages: [1, 2] }, unlockedStageIds: [1, 2, 3],
  });
  const bar = element.querySelector('.menu-roadmap [role="progressbar"]')!;
  expect(['aria-valuemin', 'aria-valuenow', 'aria-valuemax'].map((name) => bar.getAttribute(name)))
    .toEqual(['0', '2', String(STAGE_IDS.length)]);
  expect(bar.getAttribute('aria-valuetext')).toBe(`Đã hoàn thành 2 trên ${STAGE_IDS.length} bài`);
  expect(bar.getAttribute('aria-labelledby')).toBe(element.querySelector('.menu-roadmap h2')!.id);
  const text = [...element.querySelectorAll('.menu-roadmap p')].find((node) => node.textContent === menuProgress(2))!;
  expect(text.getAttribute('aria-hidden')).toBe('true');
});

it('two named buttons slide the row, and the lessons keep their order (#230)', () => {
  const { element } = mount();
  const list = element.querySelector('.stage-list')!;
  const buttons = [...element.querySelectorAll<HTMLButtonElement>('.menu-roadmap .section-head button')];
  expect(buttons.map((button) => button.getAttribute('aria-label')))
    .toEqual([messages.earlierLessons, messages.laterLessons]);
  for (const button of buttons) expect(button.getAttribute('aria-controls')).toBe(list.id);
  expect([...list.children].map((card) => (card as HTMLElement).dataset.stageId)).toEqual(STAGE_IDS.map(String));
});

it('the left and right arrow keys move the focus from card to card and stop at both ends (#230)', () => {
  const { element, action } = mount();
  const card = (stageId: number) => element.querySelector<HTMLElement>(`[data-stage-id="${stageId}"]`)!;
  const press = (key: string, more: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more });
    document.activeElement!.dispatchEvent(event);
    return event.defaultPrevented;
  };
  card(1).focus();
  expect(press('ArrowRight')).toBe(true);
  expect(document.activeElement).toBe(card(2));
  press('ArrowLeft');
  press('ArrowLeft');
  expect(document.activeElement).toBe(card(1));
  // Alt with an arrow goes back a page in the browser, and up and down scroll the menu.
  expect(press('ArrowRight', { altKey: true })).toBe(false);
  expect(press('ArrowDown')).toBe(false);
  expect(document.activeElement).toBe(card(1));
  card(9).focus();
  press('ArrowRight');
  expect(document.activeElement).toBe(card(9));
  expect(action).not.toHaveBeenCalled();
});

it('the bar under the header opens history, help, settings and the Vietnamese guide', () => {
  const { element, action } = mount({}, { ...keyboard, source: 'gamepad', ready: false });
  const bar = element.querySelector('.menu-bar')!;
  expect([...bar.querySelectorAll('button')].map((button) => button.textContent))
    .toEqual([messages.openHistory, messages.help, messages.settingsTitle]);
  for (const [label, emitted] of [
    [messages.openHistory, { type: 'open-history' }],
    [messages.help, { type: 'open-help' }],
    [messages.settingsTitle, { type: 'open-settings', tab: 'view' }],
  ] as const) {
    byText(element, label)!.click();
    expect(action).toHaveBeenLastCalledWith(emitted);
  }
  const links = [...element.querySelectorAll('a.guide-link')];
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['/guide/park-core-huong-dan-su-dung.pdf']);
  expect(bar.contains(links[0]!)).toBe(true);
  expect(bar.lastElementChild).toBe(links[0]);
  expect(follows(element.querySelector('.menu-header')!, bar)).toBe(true);
  expect(follows(bar, element.querySelector('.lesson-spotlight')!)).toBe(true);
});

it('the car and controls panel holds the car, the controls and nothing of free drive', () => {
  const { element, action } = mount({ selectedVehicleId: 'cuv' });
  const panel = element.querySelector('.vehicle-panel')!;
  expect(panel.querySelector('h2')?.textContent).toBe(messages.setupLabel);
  expect(choicesOf(panel, 'vehicle')).toEqual([['sedan', messages.sedan], ['cuv', messages.cuv]]);
  expect(chosen(panel, 'vehicle')).toBe('cuv');
  expect(choicesOf(panel, 'input-source')).toEqual([['keyboard', messages.keyboard], ['gamepad', messages.gamepad]]);
  expect(chosen(panel, 'input-source')).toBe('keyboard');
  expect(panel.querySelector('[id^="free-drive"], [id^="world-"], select')).toBeNull();
  expect(panel.querySelector('details > summary')?.textContent).toBe(messages.fullControls);
  choose(panel, 'vehicle', 'sedan');
  expect(action).toHaveBeenLastCalledWith({ type: 'select-vehicle', vehicleId: 'sedan' });
  choose(panel, 'input-source', 'gamepad');
  expect(action).toHaveBeenLastCalledWith({ type: 'select-input', source: 'gamepad', gamepadIndex: null });
});

it('the car stands as a picture where the turning one appears', () => {
  const { element } = mount({ selectedVehicleId: 'cuv' });
  const still = element.querySelector<HTMLImageElement>('.vehicle-panel [data-car-preview] img')!;
  expect(still.getAttribute('src')).toBe('/assets/menu/car-cuv.webp');
  expect(still.alt).toBe('');
});

it('a controller adds its device settings to the panel', () => {
  const { element } = mount({}, { ...keyboard, source: 'gamepad', index: 0, devices: [{ index: 0, id: 'wheel' }] });
  const panel = element.querySelector('.vehicle-panel')!;
  expect(panel.querySelector('select#input-device')).not.toBeNull();
  expect(panel.querySelector('[data-controller-profile]')).not.toBeNull();
  expect(panel.querySelector('#calibrate-device')).not.toBeNull();
});

it('the free-drive panel follows the car panel and holds everything that only it uses', () => {
  const { element, action } = mount({ selectedFreeDriveMap: 'alley' });
  const panel = element.querySelector('.free-drive-panel')!;
  expect(follows(element.querySelector('.vehicle-panel')!, panel)).toBe(true);
  expect(panel.querySelector('h2')?.textContent).toBe(messages.freeDrive);
  expect(panel.textContent).toContain('Lái tự do không mở khóa bài học.');
  for (const id of ['free-drive-map', 'free-drive-time', 'free-drive-weather', 'world-pedestrians', 'world-cars',
    'world-obstacles']) expect(panel.querySelector(`#${id}`)).not.toBeNull();
  const go = panel.querySelector<HTMLButtonElement>('#start-free-drive')!;
  // Seen as "Bắt đầu"; read out with what it starts.
  expect(go.textContent).toBe(FREE_DRIVE_START);
  expect(go.querySelector('.sr-only')?.textContent).toBe(' lái tự do');
  expect(go.classList.contains('primary-action')).toBe(true);
  go.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'free-drive' });
});

it('free-drive map tiles list every map in order with its picture, and emit the choice', () => {
  const { element, action } = mount({ selectedFreeDriveMap: 'park' });
  expect(choicesOf(element, 'free-drive-map')).toEqual([
    ['garage', 'Hầm gửi xe B1'], ['roadside', 'Đường 1 chiều'], ['alley', 'Ngõ hẹp'],
    ['two-way', 'Đường hai chiều'], ['park', 'Công viên – đường quê'], ['carpark', 'Bãi đỗ xe nhiều tầng'],
  ]);
  expect(chosen(element, 'free-drive-map')).toBe('park');
  expect(element.querySelector('#free-drive-map legend')?.textContent).toBe('Bản đồ lái tự do');
  const pictures = [...element.querySelectorAll('#free-drive-map img')].map((image) => image.getAttribute('src'));
  expect(pictures).toEqual(['garage', 'roadside', 'alley', 'two-way', 'park', 'carpark']
    .map((id) => `/assets/menu/map-${id}.jpg`));
  const large = element.querySelector('.map-large')!;
  expect(large.querySelector('img')?.getAttribute('src')).toBe('/assets/menu/map-park.jpg');
  expect(large.textContent).toBe('Công viên – đường quê');
  choose(element, 'free-drive-map', 'carpark');
  expect(action).toHaveBeenLastCalledWith({ type: 'select-free-drive-map', environmentId: 'carpark' });
});

it('time and weather tiles list every choice in order with an icon, preselected, and emit the pair', () => {
  const { element, action } = mount({
    selectedFreeDriveMap: 'roadside', selectedConditions: { timeOfDay: 'night', weather: 'storm' },
  });
  expect(choicesOf(element, 'free-drive-time')).toEqual([
    ['daybreak', 'Bình minh'], ['daytime', 'Buổi sáng'], ['noon', 'Giữa trưa'],
    ['afternoon', 'Buổi chiều'], ['sunset', 'Hoàng hôn'], ['night', 'Ban đêm'],
  ]);
  expect(choicesOf(element, 'free-drive-weather')).toEqual([
    ['clear', 'Trời quang'], ['cloudy', 'Nhiều mây'], ['fog', 'Sương mù'],
    ['light-rain', 'Mưa nhỏ'], ['heavy-rain', 'Mưa to'], ['storm', 'Giông bão'],
  ]);
  expect(chosen(element, 'free-drive-time')).toBe('night');
  expect(chosen(element, 'free-drive-weather')).toBe('storm');
  expect(element.querySelector('#free-drive-time legend')?.textContent).toBe('Thời điểm');
  expect(element.querySelector('#free-drive-weather legend')?.textContent).toBe('Thời tiết');
  for (const id of ['free-drive-time', 'free-drive-weather']) {
    expect(element.querySelectorAll(`#${id} label svg[aria-hidden="true"]`)).toHaveLength(6);
  }
  choose(element, 'free-drive-time', 'sunset');
  expect(action).toHaveBeenLastCalledWith({
    type: 'select-conditions', conditions: { timeOfDay: 'sunset', weather: 'storm' },
  });
  choose(element, 'free-drive-weather', 'fog');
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

it('footer has neither the free-drive note nor the trial notice', () => {
  const { element } = mount();
  expect(element.querySelector('footer.menu-notes')?.textContent).not.toContain(messages.sandboxLabel);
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
  expect(set.querySelectorAll('label svg[aria-hidden="true"]')).toHaveLength(3);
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

it('the obstacle switch works on the garage and keeps its saved value', () => {
  const { element, action } = mount({
    selectedFreeDriveMap: 'garage',
    selectedWorldElements: { pedestrians: true, cars: true, obstacles: false },
  });
  const box = element.querySelector<HTMLInputElement>('#world-obstacles')!;
  expect(box.disabled).toBe(false);
  expect(box.checked).toBe(false);
  box.checked = true;
  box.dispatchEvent(new Event('change'));
  expect(action).toHaveBeenCalledWith({
    type: 'select-world-elements', elements: { pedestrians: true, cars: true, obstacles: true },
  });
});

it('the header holds everything about the installed version, before the install button (#198)', () => {
  const element = document.createElement('div');
  document.body.append(element);
  mountScreen(element, { kind: 'menu' }, context, vi.fn(), {
    state: { kind: 'menu' }, preview: 'closed', installAvailable: true,
    offline: { ready: true, checking: false, fetching: false, updateReady: true, outdated: false },
  }, keyboard);
  const status = element.querySelector('.menu-header .menu-status')!;
  const text = (id: string) => status.querySelector(`#${id}`)?.textContent;
  expect(text('offline-ready')).toBe('Sẵn sàng dùng ngoại tuyến');
  expect(text('update-available')).toBe('Đã có phiên bản mới.');
  expect(text('update-now')).toBe('Cập nhật ngay');
  expect(text('app-version')).toContain(pkg.version);
  for (const id of ['offline-ready', 'update-now', 'app-version']) {
    expect(follows(status.querySelector(`#${id}`)!, status.querySelector('#install-app')!), id).toBe(true);
  }
  // Nothing about it is left above the choice of car.
  expect(element.querySelector('.menu-body')!.textContent).not.toContain('phiên bản mới');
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

it('focuses the lesson without scrolling the header out of view', () => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  const { element } = mount();
  expect(document.activeElement).toBe(element.querySelector('[data-stage-id="1"]'));
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  focus.mockRestore();
});

it('a drag of the row opens no lesson, and the very next key or click does', () => {
  const { element, action } = mount();
  const row = element.querySelector<HTMLElement>('.stage-list')!;
  const card = element.querySelector<HTMLElement>('[data-stage-id="3"]')!;
  row.setPointerCapture = () => {};
  const mouse = (target: EventTarget, type: string, clientX: number, buttons: number) => target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', clientX, buttons }));
  // A browser gives a mouse's click the number 1, and the click of a key 0.
  const click = (detail: number) => card.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
  const drag = () => {
    mouse(card, 'pointerdown', 300, 1);
    mouse(window, 'pointermove', 200, 1);
    mouse(row, 'pointerup', 200, 0);
  };
  drag();
  click(1);
  expect(action).not.toHaveBeenCalled();
  click(0);
  expect(action).toHaveBeenCalledTimes(1);
  // Let go outside the window, a drag brings no click that could end it.
  drag();
  mouse(card, 'pointerdown', 300, 1);
  mouse(row, 'pointerup', 300, 0);
  click(1);
  expect(action).toHaveBeenCalledTimes(2);
  expect(action).toHaveBeenLastCalledWith({ type: 'preview-stage', stageId: 3 });
});
