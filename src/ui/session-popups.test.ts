// @vitest-environment jsdom
import { DEFAULT_WORLD_ELEMENTS } from '../world/world-elements';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState, AttemptSummary, DriveFacts } from '../contracts';
import { pathOf } from '../lessons/attempt-path-test-utils';
import { factRows, summaryRows } from './attempt-summary';
import { mountScreen, type InputSetup } from './screens';
import { PAUSE_TITLE_ID, renderPausePanel, type PauseDeps } from './session-popups';
import type { ScreenContext, ShellView } from '../runtime-types';
import { refreshGraphicsOffer } from './graphics-offer';
import type { GraphicsOfferView } from '../graphics-offer';
import { controllerProfiles } from '../input/profiles';
import { vi as messages } from '../messages';
import { scenarios } from '../lessons/scenarios';

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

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

const keyboard: InputSetup = {
  source: 'keyboard', index: null, devices: [], ready: true, savedCalibrationAvailable: false,
  lookButtonsMissing: false, profiles: [], matchedProfileId: null,
};

const lesson = { stageId: 2 as const, stepIndex: 0, stepDwellS: 0, parkingDwellS: 0,
  acknowledgedStepIds: [] };

const GUIDE_TOGGLE = messages.controlsToggleHide;
beforeEach(() => vi.stubGlobal('innerHeight', 1080));

function mountLessonPause(input: InputSetup | undefined = keyboard, more: Partial<ShellView> = {}) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const state = { kind: 'paused', lesson, reason: 'user' } as const;
  mountScreen(element, state, context, action, { state, preview: 'paused', ...more }, input);
  return { element, action, screen: element.querySelector<HTMLElement>('main')! };
}

function mountDrivePause(
  pauseReason?: 'contact', input: InputSetup | undefined = keyboard,
) {
  const element = document.createElement('div');
  document.body.append(element);
  const action = vi.fn();
  const state = { kind: 'menu' } as const;
  const view: ShellView = { state, preview: 'paused', ...(pauseReason ? { pauseReason } : {}) };
  mountScreen(element, state, { ...context, selectedVehicleId: 'cuv' }, action, view, input);
  return { element, action, screen: element.querySelector<HTMLElement>('main')! };
}

const buttonNames = (element: HTMLElement) =>
  [...element.querySelectorAll<HTMLButtonElement>('button')]
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);

it('lesson pause: eyebrow, lesson title, all the actions, then the controls', () => {
  const { screen } = mountLessonPause();
  expect(screen.dataset.screen).toBe('paused');
  expect(screen.classList.contains('pause-dock')).toBe(true);
  expect(screen.querySelector('.eyebrow')?.textContent).toBe(messages.pauseLessonEyebrow);
  expect(screen.querySelector('h1')?.textContent).toBe(messages[scenarios[2].titleKey]);
  expect(buttonNames(screen)).toEqual([
    messages.resumeLesson, messages.settingsTitle, messages.help,
    messages.retryLesson, messages.closePreview, GUIDE_TOGGLE,
  ]);
  const source = screen.querySelector('#input-source')!;
  const guide = screen.querySelector('.controls-guide-list')!;
  expect(source.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.textContent).not.toContain(messages.pausedNotice);
  expect(document.activeElement?.textContent).toBe(messages.resumeLesson);
});

it('free-drive pause: badge title, vehicle chip, all the actions, then the controls', () => {
  const { screen } = mountDrivePause();
  expect(screen.dataset.screen).toBe('menu');
  expect(screen.classList.contains('preview-paused')).toBe(true);
  expect(screen.classList.contains('pause-dock')).toBe(true);
  expect(screen.querySelector('.eyebrow')?.textContent).toBe(messages.pauseDriveEyebrow);
  expect(screen.querySelector('h1')?.textContent).toBe(messages.previewBadge);
  expect(screen.querySelector('.vehicle-chip')?.textContent).toBe(messages.cuv);
  expect(buttonNames(screen)).toEqual([
    messages.resumePreview, messages.settingsTitle, messages.help, messages.resetPreview,
    messages.closePreview, GUIDE_TOGGLE,
  ]);
  expect(screen.querySelector('[data-car-lamp]')).toBeNull();
  expect(screen.querySelector('.quick-settings')).toBeNull();
  const source = screen.querySelector('#input-source')!;
  const resume = [...screen.querySelectorAll('button')].find((b) => b.textContent === messages.resumePreview)!;
  expect(resume.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.textContent).not.toContain(messages.pausedNotice);
  expect(document.activeElement).toBe(resume);
});

it('free-drive resume is disabled while the input is not ready', () => {
  const { screen } = mountDrivePause(undefined, { ...keyboard, ready: false });
  const resume = [...screen.querySelectorAll('button')].find((b) => b.textContent === messages.resumePreview)!;
  expect(resume.disabled).toBe(true);
});

it('lesson resume is disabled while the input is not ready', () => {
  const { screen } = mountLessonPause({ ...keyboard, ready: false });
  const resume = [...screen.querySelectorAll('button')].find((b) => b.textContent === messages.resumeLesson)!;
  expect(resume.disabled).toBe(true);
  expect(document.activeElement).not.toBe(resume);
});

it('contact stop: alertdialog with danger callout, back nearby first, then the reset, no resume, guide or input', () => {
  const { screen } = mountDrivePause('contact');
  expect(screen.getAttribute('role')).toBe('alertdialog');
  expect(screen.querySelector('.eyebrow')?.textContent).toBe(messages.contactStopEyebrow);
  expect(screen.querySelector('h1')?.textContent).toBe(messages.previewBadge);
  expect(screen.querySelector('.vehicle-chip')?.textContent).toBe(messages.cuv);
  expect(screen.querySelector('.popup-callout--danger')?.textContent).toBe(messages.contactStop);
  expect(buttonNames(screen)).toEqual([
    messages.putBack, messages.resetPreview, messages.settingsTitle, messages.help, messages.closePreview,
  ]);
  expect([...screen.querySelectorAll('.primary-action')].map((b) => b.textContent)).toEqual([messages.putBack]);
  expect(screen.querySelector('[data-quick-setting]')).toBeNull();
  expect(screen.querySelector('select')).toBeNull();
  expect(screen.querySelector('.controls-guide-list')).toBeNull();
  expect(document.activeElement?.textContent).toBe(messages.putBack);
});

it.each(['contactStop', 'contactStopCar', 'contactStopPedestrian', 'contactStopMapEnd'] as const)(
  'names the choices of the contact stop in their order: %s', (key) => {
    const at = [messages.putBack, messages.resetPreview, messages.closePreview]
      .map((label) => messages[key].toLowerCase().indexOf(label.toLowerCase()));
    expect(at.every((index) => index > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

it('offers to put the car back nearby after a contact only', () => {
  for (const { screen } of [mountLessonPause(), mountDrivePause()]) {
    expect(buttonNames(screen)).not.toContain(messages.putBack);
    document.body.replaceChildren();
  }
});

it('labels each pause variant as a modal dialog by its title', () => {
  for (const { screen, role } of [
    { ...mountLessonPause(), role: 'dialog' },
    { ...mountDrivePause(), role: 'dialog' },
    { ...mountDrivePause('contact'), role: 'alertdialog' },
  ]) {
    expect(screen.getAttribute('role')).toBe(role);
    expect(screen.getAttribute('aria-modal')).toBe('true');
    expect(screen.getAttribute('aria-labelledby')).toBe(PAUSE_TITLE_ID);
    expect(screen.querySelector(`#${PAUSE_TITLE_ID}`)?.tagName).toBe('H1');
    document.body.replaceChildren();
  }
});

it('dispatches the pause actions', () => {
  const { screen, action } = mountLessonPause();
  const click = (name: string) =>
    [...screen.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
  click(messages.resumeLesson);
  click(messages.settingsTitle);
  click(messages.help);
  click(messages.retryLesson);
  click(messages.closePreview);
  expect(action.mock.calls.map(([value]) => value)).toEqual([
    { type: 'resume' }, { type: 'open-settings', tab: 'view' }, { type: 'open-help' },
    { type: 'retry' }, { type: 'menu' },
  ]);
  const contact = mountDrivePause('contact');
  for (const name of [messages.putBack, messages.resetPreview]) {
    [...contact.screen.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
  }
  expect(contact.action.mock.calls.map(([value]) => value)).toEqual([{ type: 'put-back' }, { type: 'reset-preview' }]);
});

it('has no headlight, wiper or quick-setting buttons in any pause variant', () => {
  for (const mounted of [mountLessonPause(), mountDrivePause(), mountDrivePause('contact')]) {
    expect(mounted.screen.querySelector('[data-car-lamp]')).toBeNull();
    expect(mounted.screen.querySelector('.quick-settings')).toBeNull();
    expect(mounted.screen.querySelector('[data-quick-setting]')).toBeNull();
    expect(mounted.screen.textContent).not.toContain(messages.quickSettings);
    document.body.replaceChildren();
  }
});

it('the controls guide toggles shown and hidden while the input source stays visible', () => {
  for (const mounted of [mountLessonPause(), mountDrivePause()]) {
    const toggle = [...mounted.screen.querySelectorAll('button')]
      .find((b) => b.getAttribute('aria-controls'))!;
    const guide = mounted.screen.querySelector<HTMLElement>(`#${toggle.getAttribute('aria-controls')}`)!;
    expect(toggle.textContent).toBe(messages.controlsToggleHide);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(guide.hidden).toBe(false);
    expect(guide.querySelector('.controls-guide-list')).not.toBeNull();
    toggle.click();
    expect(toggle.textContent).toBe(messages.controlsToggleShow);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(guide.hidden).toBe(true);
    expect(mounted.screen.querySelector<HTMLElement>('#input-source')!.closest('[hidden]')).toBeNull();
    toggle.click();
    expect(guide.hidden).toBe(false);
    // The app keeps the choice for the next pause of this drive.
    expect(mounted.action.mock.calls.map(([value]) => value)).toEqual([
      { type: 'show-controls', shown: false }, { type: 'show-controls', shown: true },
    ]);
    expect(mounted.screen.contains(toggle)).toBe(true);
    document.body.replaceChildren();
  }
});

describe('the controls guide when the pause menu opens (#235)', () => {
  const guideShown = (screen: HTMLElement) => {
    const toggle = screen.querySelector<HTMLButtonElement>('[aria-controls]')!;
    const guide = screen.querySelector<HTMLElement>(`#${toggle.getAttribute('aria-controls')}`)!;
    expect(toggle.getAttribute('aria-expanded')).toBe(String(!guide.hidden));
    expect(toggle.textContent).toBe(guide.hidden ? messages.controlsToggleShow : messages.controlsToggleHide);
    return !guide.hidden;
  };
  it.each([[720, false], [768, false], [1080, true]])('in a window %i px high: open %s', (heightPx, open) => {
    vi.stubGlobal('innerHeight', heightPx);
    expect(guideShown(mountLessonPause().screen)).toBe(open);
    document.body.replaceChildren();
    const drive = mountDrivePause();
    expect(guideShown(drive.screen)).toBe(open);
    expect(drive.action).not.toHaveBeenCalled();
  });

  it.each([true, false])('stays as the learner left it, whatever the window: %s', (controlsShown) => {
    vi.stubGlobal('innerHeight', controlsShown ? 720 : 1080);
    expect(guideShown(mountLessonPause(keyboard, { controlsShown }).screen)).toBe(controlsShown);
  });
});

it('renders the controls through the deps', () => {
  const screen = document.createElement('main');
  document.body.append(screen);
  const signal = new AbortController().signal;
  const deps: PauseDeps = {
    onAction: vi.fn(), signal, settings: context.settings,
    inputControls: vi.fn((parent: HTMLElement) => { parent.append('input-controls'); }),
    controlsHelp: vi.fn((parent: HTMLElement) => { parent.append('controls-help'); }),
    resumeDisabled: false,
  };
  renderPausePanel(screen, { kind: 'lesson', stageId: 1 }, deps);
  expect(deps.inputControls).toHaveBeenCalledOnce();
  expect(deps.controlsHelp).toHaveBeenCalledOnce();
  expect(screen.textContent).toContain('input-controls');
  expect(screen.textContent).toContain('controls-help');
});

it('keeps Tab inside the panel and Escape dispatches nothing', () => {
  const { screen, action } = mountLessonPause();
  const focusable = [...screen.querySelectorAll<HTMLElement>('button, select')];
  const first = focusable[0]!; const last = focusable[focusable.length - 1]!;
  last.focus();
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  expect(document.activeElement).toBe(first);
  first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
  expect(document.activeElement).toBe(last);
  const escape = new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true, cancelable: true });
  first.dispatchEvent(escape);
  expect(action).not.toHaveBeenCalled();
});

it('renders the gamepad guide when the gamepad is the input source', () => {
  const { screen } = mountLessonPause({ ...keyboard, source: 'gamepad', guideKind: 'wheel' });
  expect(screen.querySelector('.gamepad-guide')).not.toBeNull();
});

describe('recap popups', () => {
  const summary: AttemptSummary = {
    stageId: 4, vehicleId: 'cuv', outcome: 'success', failureReason: null, obstacleId: null,
    elapsedSimulationS: 42.5, closestSampledClearanceM: 0.31, peakSpeedMps: 2, directionChanges: 3,
    curbTouches: 1, nearMisses: [], acknowledgedStepIds: [], usedAids: [], observations: [],
  } as unknown as AttemptSummary;

  function mountRecap(state: Extract<AppState, { kind: 'success' | 'fail' }>) {
    const element = document.createElement('div');
    document.body.append(element);
    const action = vi.fn();
    mountScreen(element, state, context, action);
    return { action, screen: element.querySelector<HTMLElement>('main')! };
  }
  const success = { kind: 'success', summary, historyStatus: 'persistent' } as const;
  const fail = {
    kind: 'fail', summary: { ...summary, outcome: 'fail', failureReason: 'collision' },
    historyStatus: 'persistent',
  } as const;

  it('success: dialog, ordered content and actions, primary focus', () => {
    const { screen } = mountRecap(success);
    expect(screen.getAttribute('role')).toBe('dialog');
    expect(screen.getAttribute('aria-modal')).toBe('true');
    expect(screen.querySelector('h1')?.textContent).toBe(messages.successTitle);
    expect(screen.querySelector('.eyebrow')?.textContent).toBe(`${messages.stage4} · ${messages.cuv}`);
    const figure = screen.querySelector('.recap-figure svg.lesson-illustration');
    expect(figure?.getAttribute('data-lesson-stage')).toBe('4');
    expect(figure?.getAttribute('aria-label')).toBe(messages.menuArtLabel4);
    expect(screen.querySelector('.recap-badge')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.querySelector('[data-recap-outcome]')?.textContent).toBe(messages.recapSuccess);
    expect(screen.querySelector('[data-practice-tip]')).toBeNull();
    expect(buttonNames(screen)).toEqual([
      messages.popupClose, messages.continue, messages.retryLesson, messages.closePreview,
    ]);
    expect(document.activeElement?.textContent).toBe(messages.continue);
  });

  it('fail: alert dialog, reason badge, practice tip and retry primary', () => {
    const { screen } = mountRecap(fail);
    expect(screen.getAttribute('role')).toBe('alertdialog');
    expect(screen.querySelector('h1')?.textContent).toBe(messages.failTitle);
    expect(screen.querySelector('.recap-figure')).toBeNull();
    expect(screen.querySelector('[data-recap-outcome]')?.textContent).toBe(messages.failureCollision);
    expect(screen.querySelector('[data-practice-tip] h2')?.textContent).toBe(messages.practiceLabel);
    expect(screen.querySelector('[data-practice-tip] p')?.textContent).toBe(messages.practiceCollision);
    expect(buttonNames(screen)).toEqual([messages.popupClose, messages.retryLesson, messages.closePreview]);
    expect(document.activeElement?.textContent).toBe(messages.retryLesson);
  });

  it.each([success, fail])('close button and Escape return to the menu (%#)', (state) => {
    const { screen, action } = mountRecap(state);
    screen.querySelector<HTMLButtonElement>('.popup-close')!.click();
    expect(action).toHaveBeenLastCalledWith({ type: 'menu' });
    action.mockClear();
    screen.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
    expect(action).toHaveBeenCalledWith({ type: 'menu' });
  });

  it('actions dispatch continue and retry', () => {
    const { screen, action } = mountRecap(success);
    const click = (label: string) => [...screen.querySelectorAll('button')]
      .find((button) => button.textContent === label)!.click();
    click(messages.continue);
    click(messages.retryLesson);
    expect(action.mock.calls).toEqual([[{ type: 'continue' }], [{ type: 'retry' }]]);
  });

  it.each([success, fail])('shows the attempt from above between the result and the rest (%#)', (state) => {
    const path = pathOf(4, 'cuv', [{ speedMps: 1, forS: 3 }], state.kind === 'fail' ? { failedAt: [1, -10] } : {});
    const { screen } = mountRecap({ ...state, summary: { ...state.summary, path } as AttemptSummary } as typeof state);
    const figure = screen.querySelector('.path-view')!;
    const title = screen.querySelector('h1')!, outcome = screen.querySelector('[data-recap-outcome]')!;
    expect(title.compareDocumentPosition(figure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(figure.compareDocumentPosition(outcome) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // What the picture shows, in words: with the result, before the numbers and the buttons.
    const words = screen.querySelector('.path-legend')!;
    expect(outcome.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(words.nextElementSibling).toBe(screen.querySelector('.recap-details'));
    // The picture of the lesson would say less, beside that of the attempt.
    expect(screen.querySelector('.lesson-illustration')).toBeNull();
    expect(document.activeElement?.textContent).toBe(state.kind === 'success' ? messages.continue : messages.retryLesson);
    // The slider is a stop of its own between the cross and the buttons.
    const stops = [...screen.querySelectorAll('button, input, summary')].map((stop) => stop.id || stop.textContent);
    expect(stops.slice(1, 3)).toEqual(['path-slider', messages.metricDetails]);
  });

  it('opens an attempt without a path as before', () => {
    const { screen } = mountRecap(fail);
    expect(screen.querySelector('.path-view, input[type="range"]')).toBeNull();
  });

  it('details lists the summary rows as term and description pairs', () => {
    const { screen } = mountRecap(fail);
    expect(screen.querySelector('details summary')?.textContent).toBe(messages.metricDetails);
    const rows = summaryRows(fail.summary as AttemptSummary)
      .filter((row): row is readonly [string, string] => typeof row !== 'string');
    const shown = [...screen.querySelectorAll('details dt')].map((term, index) =>
      [term.textContent, screen.querySelectorAll('details dd')[index]?.textContent]);
    expect(shown).toEqual(rows);
  });
});

describe('the recap of a bay in free drive (#204)', () => {
  const facts: DriveFacts = {
    vehicleId: 'cuv', elapsedSimulationS: 42.5, closestSampledClearanceM: 0.31, peakSpeedMps: 2, directionChanges: 3,
    curbTouches: 1, nearMisses: [{ actorId: 'ped-1', atS: 4 }], usedAids: ['chase'],
  };
  function mountParked() {
    const element = document.createElement('div');
    document.body.append(element);
    const action = vi.fn();
    const state = { kind: 'menu' } as const;
    mountScreen(element, state, context, action, { state, preview: 'paused', parkedFacts: facts }, keyboard);
    return { action, screen: element.querySelector<HTMLElement>('main')! };
  }

  it('shows the facts at once, says they are not kept, and offers to drive on first', () => {
    const { screen } = mountParked();
    expect(screen.getAttribute('role')).toBe('dialog');
    expect(screen.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(screen.getAttribute('aria-labelledby')!)?.textContent).toBe(messages.bayParkedTitle);
    expect(screen.querySelector('.pause-dock')).toBeNull();
    const terms = [...screen.querySelectorAll('dt')].map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    expect(terms).toEqual(factRows(facts));
    expect(screen.textContent).toContain(messages.bayParkedNote);
    // Facts, not a verdict or a step of a lesson.
    expect(terms.map(([label]) => label)).not.toContain(messages.historyAcknowledged);
    expect(screen.querySelector('[data-recap-outcome], .recap-badge, [data-practice-tip]')).toBeNull();
    expect(buttonNames(screen)).toEqual([messages.popupClose, messages.bayDriveOn, messages.closePreview]);
    expect(document.activeElement?.textContent).toBe(messages.bayDriveOn);
  });

  it('drives on with the button, the cross or Escape, and leaves for the menu only when asked', () => {
    const { screen, action } = mountParked();
    screen.querySelector<HTMLButtonElement>('.primary-action')!.click();
    screen.querySelector<HTMLButtonElement>('.popup-close')!.click();
    screen.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
    [...screen.querySelectorAll('button')].find((button) => button.textContent === messages.closePreview)!.click();
    expect(action.mock.calls.map(([{ type }]) => type)).toEqual(['resume', 'resume', 'resume', 'menu']);
  });
});

describe('device panel in the pause menu (#116)', () => {
  const pad = {
    source: 'gamepad' as const, index: 0, devices: [{ index: 0, id: 'Unknown pad' }],
    lookButtonsMissing: true, profiles: controllerProfiles, matchedProfileId: null,
  };

  it('offers only what gets a controller going again', () => {
    const { screen, action } = mountLessonPause({ ...pad, ready: false, savedCalibrationAvailable: true });
    for (const id of ['input-source', 'input-device', 'calibrate-device', 'verify-saved-calibration']) {
      expect(screen.querySelector(`#${id}`), id).not.toBeNull();
    }
    expect(screen.textContent).toContain(messages.controllerNeedsSetup);
    for (const gone of ['.helper-note', '#profile-match-status', '[data-controller-profile]',
      '#discover-devices', '#look-buttons-notice']) {
      expect(screen.querySelector(gone), gone).toBeNull();
    }
    screen.querySelector<HTMLButtonElement>('#verify-saved-calibration')!.click();
    expect(action).toHaveBeenCalledWith({ type: 'verify-saved-calibration' });
  });

  it('shows no notice and no saved-calibration button once the controller is ready', () => {
    const { screen } = mountLessonPause({ ...pad, ready: true, savedCalibrationAvailable: false });
    expect(screen.textContent).not.toContain(messages.controllerNeedsSetup);
    expect(screen.querySelector('#verify-saved-calibration')).toBeNull();
    expect(screen.querySelector('#calibrate-device')).not.toBeNull();
  });
});

describe('the offer of lower graphics (#174)', () => {
  const asked: GraphicsOfferView = { level: 'balanced', answer: null, remembered: false };
  const summary = {
    stageId: 4, vehicleId: 'cuv', outcome: 'success', failureReason: null, obstacleId: null,
    elapsedSimulationS: 42.5, closestSampledClearanceM: 0.31, peakSpeedMps: 2, directionChanges: 3,
    curbTouches: 1, nearMisses: [], acknowledgedStepIds: [], usedAids: [], observations: [],
  } as unknown as AttemptSummary;
  const places = {
    'lesson pause': [{ kind: 'paused', lesson, reason: 'user' }, messages.resumeLesson, messages.retryLesson],
    'free-drive pause': [{ kind: 'menu' }, messages.resumePreview, messages.resetPreview],
    'results, passed': [{ kind: 'success', summary, historyStatus: 'persistent' }, messages.continue, null],
    'results, failed': [{ kind: 'fail', summary: { ...summary, outcome: 'fail', failureReason: 'collision' },
      historyStatus: 'persistent' }, messages.retryLesson, null],
  } as unknown as Record<string, [AppState, string, string | null]>;

  function mount(place: string, graphicsOffer: GraphicsOfferView | null, input: InputSetup = keyboard) {
    const [state] = places[place]!;
    const element = document.createElement('div');
    document.body.append(element);
    const action = vi.fn();
    mountScreen(element, state, context, action, { state, preview: 'paused', graphicsOffer }, input);
    const offer = element.querySelector<HTMLElement>('[data-graphics-offer]')!;
    return { element, action, offer, status: offer?.querySelector<HTMLElement>('[role="status"]') };
  }

  describe.each(Object.keys(places))('%s', (place) => {
    const [, main, restart] = places[place]!;

    it('has an empty place for it: a screen reader only announces what is put into a known one', () => {
      const { offer, status } = mount(place, null);
      expect(status!.textContent).toBe('');
      expect(offer.querySelector('button')).toBeNull();
      expect(offer.dataset.open).toBeUndefined();
      expect(document.activeElement?.textContent).toBe(main);
    });

    it.each(['drawn with it', 'filled later'])('names the level and leaves the focus on the main button: %s', (how) => {
      const { element, action, offer, status } = mount(place, how === 'drawn with it' ? asked : null);
      if (how === 'filled later') refreshGraphicsOffer(element, asked, action);
      expect(status!.textContent).toContain(messages.graphicsOfferTitle);
      expect(status!.textContent).toContain(`“${messages.graphicsPresetBalanced}”`);
      expect(document.activeElement?.textContent).toBe(main);
      const [accept, decline] = [...offer.querySelectorAll('button')];
      expect([accept!.textContent, decline!.textContent])
        .toEqual([messages.graphicsOfferAccept, messages.graphicsOfferDecline]);
      for (const button of [accept!, decline!]) expect(button.getAttribute('aria-describedby')).toBe(status!.id);
      accept!.click();
      decline!.click();
      expect(action.mock.calls).toEqual([
        [{ type: 'answer-graphics-offer', accept: true }], [{ type: 'answer-graphics-offer', accept: false }],
      ]);
    });

    it('replaces the question by the answer and moves the focus to it, away from any button', () => {
      const { element, action, offer, status } = mount(place, asked);
      offer.querySelector('button')!.focus();
      refreshGraphicsOffer(element, { ...asked, answer: 'accepted', remembered: true }, action);
      expect(offer.querySelector('button')).toBeNull();
      expect(document.activeElement).toBe(status);
      expect(status!.textContent).toContain(messages.graphicsPresetBalanced);
      expect(status!.textContent).not.toContain(messages.graphicsOfferTitle);
      // The pause panel says how to have it at once; the drive in the results is over.
      if (restart) expect(status!.textContent).toContain(`“${restart}”`);
      else expect(status!.textContent).not.toContain('“' + messages.retryLesson);
    });

    it.each([true, false])('says a no is final only when it was saved: %s', (remembered) => {
      const { status } = mount(place, { ...asked, answer: 'declined', remembered });
      expect(status!.textContent).toContain(messages.graphicsOfferDeclined);
      expect(status!.textContent!.includes(messages.graphicsOfferFinal)).toBe(remembered);
    });
  });

  it('is no part of the alert after a contact stop', () => {
    const element = document.createElement('div');
    document.body.append(element);
    const state = { kind: 'menu' } as const;
    mountScreen(element, state, context, vi.fn(),
      { state, preview: 'paused', pauseReason: 'contact', graphicsOffer: asked }, keyboard);
    expect(element.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(element.querySelector('[data-graphics-offer]')).toBeNull();
  });

  it('does not take the focus when resuming is not possible yet', () => {
    const pad: InputSetup = { ...keyboard, source: 'gamepad', ready: false };
    const { offer } = mount('lesson pause', asked, pad);
    expect(offer.contains(document.activeElement)).toBe(false);
    expect(document.activeElement?.textContent).toBe(messages.settingsTitle);
  });
});
