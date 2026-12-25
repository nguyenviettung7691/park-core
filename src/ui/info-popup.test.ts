// @vitest-environment jsdom
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, expect, it, vi } from 'vitest';
import { mountScreen } from './screens';
import type { ScreenContext, ShellView } from '../runtime-types';
import { vi as messages } from '../messages';
import { INFO_PAGES, INFO_TOPICS, type InfoTopic } from './info-content';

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

function mountInfo(topic: InfoTopic) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const view: ShellView = { state: { kind: 'menu' }, preview: 'closed', overlay: { kind: 'info', topic } };
  mountScreen(element, view.state, context, action, view);
  return { element, action };
}

it.each(INFO_TOPICS)('shows every section of %s', (topic) => {
  const { element } = mountInfo(topic);
  const page = INFO_PAGES[topic];
  const dialog = element.querySelector('[role="dialog"]')!;
  expect(dialog.getAttribute('aria-label')).toBe(page.title);
  expect(dialog.querySelector('h1')?.textContent).toBe(page.title);
  expect([...dialog.querySelectorAll('h2')].map((heading) => heading.textContent))
    .toEqual(page.sections.map((section) => section.heading));
  for (const text of page.sections.flatMap((section) =>
    [...(section.paragraphs ?? []), ...(section.items ?? []).map((item) => item.text)])) {
    expect(dialog.textContent).toContain(text);
  }
  const links = page.sections.flatMap((section) =>
    [...(section.items ?? []).flatMap((item) => item.link ?? []), ...(section.links ?? [])]);
  expect([...dialog.querySelectorAll('a')].map((link) => link.getAttribute('href')))
    .toEqual(links.map((link) => link.href));
});

it('highlights the trial notice in the disclaimer', () => {
  expect(mountInfo('disclaimer').element.querySelector('.popup-callout--warn')?.textContent)
    .toBe(messages.menuNotice);
});

it('opens external links safely and says they open a new tab', () => {
  const links = [...mountInfo('license').element.querySelectorAll('a')];
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.querySelector('.sr-only')?.textContent).toBe(', mở trong thẻ mới');
  }
});

it('opens with the title focused, so a long text starts at the top', () => {
  const { element } = mountInfo('license');
  expect(document.activeElement).toBe(element.querySelector('h1'));
});

it('keeps Tab inside a popup without links, and lets the keyboard return to its text', () => {
  const { element } = mountInfo('disclaimer');
  const close = element.querySelector<HTMLButtonElement>('.popup-close')!;
  const text = element.querySelector<HTMLElement>('.popup-body')!;
  const press = (shiftKey: boolean) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Tab', shiftKey });
    document.activeElement!.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(press(false)).toBe(true);
  expect(document.activeElement).toBe(close);
  expect(press(true)).toBe(true);
  expect(document.activeElement).toBe(text);
  expect(text.getAttribute('role')).toBe('region');
  expect(document.getElementById(text.getAttribute('aria-labelledby')!)?.textContent)
    .toBe(INFO_PAGES.disclaimer.title);
});

it('closes with Escape and with the close button', () => {
  const { element, action } = mountInfo('privacy');
  element.querySelector('h1')!.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, code: 'Escape', key: 'Escape' }));
  element.querySelector<HTMLButtonElement>('.popup-close')!.click();
  expect(action.mock.calls).toEqual([[{ type: 'close-overlay' }], [{ type: 'close-overlay' }]]);
});
