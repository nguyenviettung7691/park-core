import { expect, it, vi } from 'vitest';
import { createGraphicsOffer } from './graphics-offer';
import { createGraphicsOfferRecord } from './storage/graphics-offer';
import {
  applyGraphicsPreset, DEFAULT_GRAPHICS_CAPABILITIES, updateGraphicsSettings, type GraphicsSettings,
} from './views/graphics-settings';

const preset = (name: 'high' | 'balanced' | 'performance') =>
  applyGraphicsPreset(name, DEFAULT_GRAPHICS_CAPABILITIES);

/** An app that drives and stops; `screenHz` is what the browser manages when nothing is drawn. */
function setup({ screenHz = 60, saved = true } = {}) {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  };
  const stopMeasuring = vi.fn();
  let measured: ((frameMs: number) => void) | null = null;
  const visit = () => createGraphicsOffer(createGraphicsOfferRecord(() => saved ? storage : null), (done) => {
    measured = done;
    return () => { measured = null; stopMeasuring(); };
  });
  let offer = visit();
  const show = vi.fn();
  return {
    show, stopMeasuring,
    get offer() { return offer; },
    get measuring() { return measured !== null; },
    /** Closes the app and opens it again. */
    reopen() { offer = visit(); },
    start(settings: GraphicsSettings = preset('high')) { offer.startDrive(settings); offer.resumed(); },
    drive(fps: number, seconds = 20) { for (let i = 0; i < fps * seconds; i++) offer.loop(1 / fps); },
    stop() {
      offer.stopped(show);
      const done = measured;
      measured = null;
      done?.(1000 / screenHz);
      return offer.view();
    },
  };
}

it('offers the next lower level when a slow drive stops, and not before', () => {
  const app = setup();
  app.start();
  app.drive(30);
  expect(app.offer.view()).toBeNull();
  expect(app.measuring).toBe(false);
  expect(app.stop()).toEqual({ level: 'balanced', answer: null, remembered: false });
  expect(app.show).toHaveBeenCalledOnce();
});

it('never offers on a computer that keeps up, and does not even look at the screen then', () => {
  const app = setup();
  app.start();
  app.drive(60, 300);
  app.offer.stopped(app.show);
  expect(app.measuring).toBe(false);
  expect(app.show).not.toHaveBeenCalled();
});

it.each([
  ['a 30 Hz screen, or a browser saving energy at 30', 30, 30, false],
  ['a 30 Hz screen that the computer cannot keep up with either', 30, 18, true],
  ['a 50 Hz screen', 50, 49, false],
  ['a 60 Hz screen drawn at a steady 30', 60, 30, true],
  ['a 144 Hz screen drawn at 40', 144, 40, true],
] as const)('%s', (_name, screenHz, fps, offered) => {
  const app = setup({ screenHz });
  app.start();
  app.drive(fps);
  expect(app.stop() !== null).toBe(offered);
  expect(app.show).toHaveBeenCalledTimes(offered ? 1 : 0);
});

it.each([
  ['the lowest preset', preset('performance')],
  ['a 30 FPS cap', updateGraphicsSettings(preset('high'), { frameRateCap: 30 }, DEFAULT_GRAPHICS_CAPABILITIES)],
])('has nothing to offer below %s', (_name, settings) => {
  const app = setup();
  app.start(settings);
  app.drive(20, 60);
  expect(app.stop()).toBeNull();
});

it('remembers a no in the next visit and at every level', () => {
  const app = setup();
  app.start();
  app.drive(30);
  app.stop();
  expect(app.offer.answer(false)).toBeNull();
  expect(app.offer.view()).toEqual({ level: 'balanced', answer: 'declined', remembered: true });
  for (const settings of [preset('high'), preset('balanced')]) {
    app.reopen();
    app.start(settings);
    app.drive(20);
    expect(app.stop()).toBeNull();
  }
});

it('does not claim to remember an answer it could not save', () => {
  const app = setup({ saved: false });
  app.start();
  app.drive(30);
  app.stop();
  app.offer.answer(false);
  expect(app.offer.view()).toMatchObject({ answer: 'declined', remembered: false });
});

it('after a yes that is still slow it offers the last level once, and then nothing', () => {
  const app = setup();
  app.start();
  app.drive(20);
  app.stop();
  expect(app.offer.answer(true)).toBe('balanced');
  // The drive goes on with the graphics it was built with: nothing more to say in it.
  app.offer.resumed();
  expect(app.offer.view()).toBeNull();
  app.drive(20);
  expect(app.stop()).toBeNull();

  app.start(preset('balanced'));
  app.drive(20);
  expect(app.stop()?.level).toBe('performance');
  expect(app.offer.answer(true)).toBe('performance');
  // Turned up again by hand: the learner knows where the settings are.
  app.start(preset('high'));
  app.drive(20);
  expect(app.stop()).toBeNull();
});

it('an answer counts once', () => {
  const app = setup();
  expect(app.offer.answer(true)).toBeNull();
  app.start();
  app.drive(20);
  app.stop();
  app.offer.answer(false);
  expect(app.offer.answer(true)).toBeNull();
  expect(app.offer.view()?.answer).toBe('declined');
});

it('an unanswered offer stays for the rest of its drive, and comes back only in the next visit', () => {
  const app = setup();
  app.start();
  app.drive(30);
  expect(app.stop()).not.toBeNull();
  app.offer.resumed();
  app.drive(30, 1);
  expect(app.offer.view()).toMatchObject({ level: 'balanced', answer: null });
  app.offer.stopped(app.show);
  expect(app.measuring).toBe(false);

  app.start();
  app.drive(30);
  expect(app.stop()).toBeNull();
  app.reopen();
  app.start();
  app.drive(30);
  expect(app.stop()).not.toBeNull();
});

it.each(['resumed', 'endDrive'] as const)('gives up looking at the screen when the learner moves on: %s', (next) => {
  const app = setup();
  app.start();
  app.drive(30);
  app.offer.stopped(app.show);
  expect(app.measuring).toBe(true);
  app.offer[next]();
  expect(app.stopMeasuring).toHaveBeenCalledOnce();
  expect(app.measuring).toBe(false);
});

it('starts every drive from nothing', () => {
  const app = setup();
  app.start();
  app.drive(30);
  app.start();
  expect(app.stop()).toBeNull();
});
