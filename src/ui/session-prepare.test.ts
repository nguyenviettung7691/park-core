// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen } from './screens';
import type { ScreenContext } from '../runtime-types';
import type { StageId } from '../contracts';
import { vi as messages } from '../messages';
import { scenarios } from '../lessons/scenarios';

afterEach(() => document.body.replaceChildren());

const context: ScreenContext = {
  onboarding: { dismissed: true, status: 'persistent' },
  onboardingResetRequested: false,
  progress: { version: 1, completedStages: [], lastVehicle: 'sedan' },
  settings: {
    version: 1, volume: 0.5, muted: false, driverFovDeg: 60,
    cameraMode: 'driver', overhead: false, trajectory: false,
    inputSource: 'keyboard', preset: 'high', resolutionScale: 1,
    frameRateCap: 'display', antialias: true,
    mirrorQuality: 'high', overheadQuality: 'high',
  },
  selectedStageId: 1,
  selectedVehicleId: 'sedan',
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
  expect(screen.querySelector('p.eyebrow')?.textContent).toBe(`${messages.briefingEyebrow} 1 / 5`);
  expect(screen.querySelector('h2')?.textContent).toBe(messages.briefingStep);
});

it('briefing drawing follows lesson and vehicle', () => {
  const drawing = (screenContext: ScreenContext) => {
    const svg = mountBriefing(4, screenContext).screen.querySelector('svg[role="img"]')!;
    return { svg, markup: svg.innerHTML.replace(/ls\d+-/g, 'ls-') };
  };
  const sedan = drawing(context);
  expect(sedan.svg.getAttribute('data-lesson-stage')).toBe('4');
  expect(sedan.svg.getAttribute('aria-label')).toBe(messages.menuArtLabel4);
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
  const { screen } = mountBriefing(3, { ...context, selectedVehicleId: 'cuv' });
  expect(screen.textContent).toContain(messages.goal3);
  expect(screen.textContent).toContain(messages.cuv);
  expect(screen.querySelector('[role="status"]')?.textContent).toBe(messages.briefingNotice);
  const key = scenarios[3].steps[0]!.instructionKey;
  expect(screen.querySelector('.objective-card')?.textContent).toContain(messages[key]);
  expect(screen.querySelector('.objective-card p')?.textContent).toBe(messages[key]);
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
