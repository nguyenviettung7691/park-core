// @vitest-environment jsdom
import { formatControls } from './control-text';
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen } from './screens';
import type { AssetLoadProgress, ScreenContext, ShellView } from '../runtime-types';
import type { MessageKey, StageId } from '../contracts';
import { vi as messages } from '../messages';
import { scenarios } from '../lessons/scenarios';
import { STAGE_IDS } from '../lessons/stage-ids';
import { TIME_NAMES, WEATHER_NAMES } from './condition-labels';
import { prepareIcon } from './session-prepare';
import type { TimeOfDay, Weather } from '../world/weather/conditions';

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
  unlockedStageIds: [1],
  recordStatus: { progress: 'persistent', settings: 'persistent', calibration: 'persistent' },
  resetRequested: null,
};

function mountBriefing(stageId: StageId, screenContext: ScreenContext = context) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  mountScreen(element, { kind: 'briefing', stageId }, screenContext, action);
  return { element, action, screen: element.querySelector<HTMLElement>('main')! };
}

const actionButtons = (element: HTMLElement) =>
  [...element.querySelectorAll<HTMLButtonElement>('button:not(.popup-close)')];

it('briefing uses the shared frame', () => {
  const { screen } = mountBriefing(1);
  expect(screen.classList.contains('app-popup')).toBe(true);
  expect(screen.classList.contains('briefing')).toBe(true);
  expect(screen.querySelector('.popup-context')?.textContent).toContain(messages.briefingContext);
  expect(screen.dataset.screen).toBe('briefing');
});

it('briefing title, eyebrow and headings', () => {
  const { screen } = mountBriefing(1);
  const stageHeadings = [...screen.querySelectorAll('h1,h2,h3')]
    .filter((heading) => /giai đoạn/i.test(heading.textContent ?? ''));
  expect(stageHeadings).toHaveLength(1);
  expect(stageHeadings[0]?.tagName).toBe('H1');
  expect(stageHeadings[0]?.textContent).toBe(messages.stage1);
  expect(screen.querySelector('p.eyebrow')?.textContent).toBe(`${messages.briefingEyebrow} 1 / 9`);
  expect(screen.querySelector('h2')?.textContent).toBe(messages.briefingStep);
});

it('briefing eyebrow counts against the last lesson', () => {
  const last = STAGE_IDS[STAGE_IDS.length - 1]!;
  const { screen } = mountBriefing(last);
  expect(screen.querySelector('p.eyebrow')?.textContent)
    .toBe(`${messages.briefingEyebrow} ${last} / ${last}`);
});

it('briefing shows the lesson time of day and weather', () => {
  const stageId: StageId = 4;
  const { timeOfDay, weather } = scenarios[stageId].conditions;
  const { screen } = mountBriefing(stageId);
  const meta = screen.querySelector('.briefing-meta')?.textContent ?? '';
  expect(meta).toContain(TIME_NAMES[timeOfDay]);
  expect(meta).toContain(WEATHER_NAMES[weather]);
});

it('briefing drawing follows lesson and vehicle', () => {
  const drawing = (screenContext: ScreenContext) => {
    const svg = mountBriefing(6, screenContext).screen.querySelector('svg[role="img"]')!;
    return { svg, markup: svg.innerHTML.replace(/ls\d+-/g, 'ls-') };
  };
  const sedan = drawing(context);
  expect(sedan.svg.getAttribute('data-lesson-stage')).toBe('6');
  expect(sedan.svg.getAttribute('aria-label')).toBe(messages.menuArtLabel6);
  expect(drawing(context).markup).toBe(sedan.markup);
  expect(drawing({ ...context, selectedVehicleId: 'cuv' }).markup).not.toBe(sedan.markup);
});

it('briefing is a labelled dialog', () => {
  const { screen } = mountBriefing(2);
  expect(screen.getAttribute('role')).toBe('dialog');
  expect(screen.getAttribute('aria-modal')).toBe('true');
  expect(screen.getAttribute('aria-label')).toBe(messages.stage2);
});

it('briefing copy', () => {
  const { screen } = mountBriefing(4, { ...context, selectedVehicleId: 'cuv' });
  expect(screen.textContent).toContain(messages.goal4);
  expect(screen.textContent).toContain(messages.cuv);
  expect(screen.querySelector('[role="status"]')?.textContent).toBe(messages.briefingNotice);
  const key = scenarios[4].steps[0]!.instructionKey;
  expect(screen.querySelector('.objective-card')?.textContent).toContain(formatControls(messages[key]));
  expect(screen.querySelector('.objective-card p')?.textContent).toBe(formatControls(messages[key]));
});

it('briefing actions', () => {
  const { screen, action } = mountBriefing(1);
  const buttons = actionButtons(screen);
  expect(buttons.map((button) => button.textContent)).toEqual([messages.startDriving, messages.closePreview]);
  expect(document.activeElement).toBe(buttons[0]);
  buttons[0]!.click();
  expect(action).toHaveBeenCalledWith({ type: 'start-driving' });
});

it('briefing close and Escape go to menu', () => {
  const { screen, action } = mountBriefing(1);
  screen.querySelector<HTMLButtonElement>('.popup-close')!.click();
  expect(action).toHaveBeenLastCalledWith({ type: 'menu' });
  action.mockClear();
  screen.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
  expect(action).toHaveBeenCalledWith({ type: 'menu' });
});

function mountView(state: ShellView['state'], progress: AssetLoadProgress | null = null) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const view: ShellView = { state, preview: 'closed', assetLoadProgress: progress };
  mountScreen(element, state, context, action, view);
  return { element, action, screen: element.querySelector<HTMLElement>('main')! };
}

const loading = (mode: 'lesson' | 'sandbox', progress: AssetLoadProgress | null = null) =>
  mountView({ kind: 'loading', stageId: 1, mode }, progress);
const failure = (messageKey: MessageKey, retryable: boolean) =>
  mountView({ kind: 'error', messageKey, retryable });

it('loading context by mode', () => {
  expect(loading('lesson').screen.querySelector('.popup-context')?.textContent)
    .toContain(messages.loadingContextLesson);
  expect(loading('sandbox').screen.querySelector('.popup-context')?.textContent)
    .toContain(messages.loadingContextSandbox);
});

it('loading status text by mode before progress', () => {
  const status = (screen: HTMLElement) => screen.querySelector('[role="status"]')?.textContent;
  expect(status(loading('lesson').screen)).toBe(messages.loadingLesson);
  expect(status(loading('sandbox').screen)).toBe(messages.loadingAssets);
  expect(status(loading('lesson', { resource: 'vehicle', loadedBytes: 1, totalBytes: null }).screen))
    .toBe(messages.loadingVehicle);
  expect(status(loading('sandbox', { resource: 'npc-vehicle', loadedBytes: 1, totalBytes: 2 }).screen))
    .toBe(messages.loadingNpcVehicle);
});

it('indeterminate progress without total', () => {
  const { screen } = loading('lesson', { resource: 'environment', loadedBytes: 5, totalBytes: null });
  const progress = screen.querySelector('progress')!;
  expect(screen.querySelectorAll('progress')).toHaveLength(1);
  expect(progress.hasAttribute('value')).toBe(false);
  expect(progress.getAttribute('aria-label')).toBe(messages.loadingEnvironment);
});

it('determinate progress has no runner state', () => {
  const { screen } = loading('sandbox', { resource: 'vehicle', loadedBytes: 300, totalBytes: 240 });
  const progress = screen.querySelector('progress')!;
  expect(progress.value).toBe(240);
  expect(progress.max).toBe(240);
  expect(progress.matches(':indeterminate')).toBe(false);
});

it('Escape on loading goes to menu and does not propagate', () => {
  const { screen, action } = loading('lesson');
  const spy = vi.fn();
  document.addEventListener('keydown', spy);
  screen.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
  document.removeEventListener('keydown', spy);
  expect(spy).not.toHaveBeenCalled();
  expect(action).toHaveBeenCalledWith({ type: 'menu' });
});

it('loading back button', () => {
  const { screen } = loading('lesson');
  const buttons = actionButtons(screen);
  expect(buttons.map((button) => button.textContent)).toEqual([messages.closePreview]);
  expect(buttons[0]!.className).toContain('primary-action');
  expect(screen.getAttribute('role')).toBe('dialog');
  expect(screen.getAttribute('aria-label')).toBe(messages.appTitle);
});

it('error frame and alert', () => {
  const { screen } = failure('rendererFailed', true);
  expect(screen.classList.contains('error-popup')).toBe(true);
  const alert = screen.querySelector('p[role="alert"]');
  expect(alert?.textContent).toBe(messages.rendererFailed);
  const callout = screen.querySelector('.popup-callout--danger');
  expect(callout?.contains(alert)).toBe(true);
  expect(callout?.querySelector('svg, .action-icon')).not.toBeNull();
  expect(alert?.querySelector('svg, .action-icon')).toBeNull();
  expect(screen.querySelector('.popup-context')?.textContent).toContain(messages.errorContext);
});

it('error buttons by kind', () => {
  const texts = (screen: HTMLElement) => actionButtons(screen).map((button) => button.textContent);
  const retry = failure('rendererFailed', true).screen;
  expect(texts(retry)).toEqual([messages.retry, messages.closePreview]);
  expect(actionButtons(retry)[0]!.className).toContain('primary-action');
  expect(actionButtons(retry)[1]!.className).not.toContain('primary-action');
  expect(texts(failure('webglContextLost', true).screen)).toEqual([messages.reload, messages.closePreview]);
  const fatal = failure('webglUnsupported', false).screen;
  expect(texts(fatal)).toEqual([messages.closePreview]);
  expect(actionButtons(fatal)[0]!.className).toContain('primary-action');
});

it('error retry action', () => {
  const { screen, action } = failure('rendererFailed', true);
  actionButtons(screen)[0]!.click();
  expect(action).toHaveBeenCalledWith({ type: 'retry' });
});

it('gives every time of day and weather its own icon', () => {
  const ids = [...Object.keys(TIME_NAMES), ...Object.keys(WEATHER_NAMES)] as (TimeOfDay | Weather)[];
  const drawings = ids.map((id) => prepareIcon(id).innerHTML);
  expect(drawings.every((drawing) => drawing.length > 0 && drawing !== 'undefined')).toBe(true);
  expect(new Set(drawings).size).toBe(12);
});

it('puts an icon on every briefing tag without changing its text', () => {
  const { screen } = mountBriefing(1);
  const tags = [...screen.querySelectorAll('.meta-chip')];
  const { timeOfDay, weather } = scenarios[1].conditions;
  expect(tags.map((tag) => tag.textContent)).toEqual([TIME_NAMES[timeOfDay], WEATHER_NAMES[weather]]);
  for (const tag of tags) expect(tag.querySelector('svg.action-icon[aria-hidden="true"]')).not.toBeNull();
});
