import { describe, expect, it, vi } from 'vitest';
import { createInstall } from './install';

/** A window that can report its display mode and receive the browser's install events. */
class FakeWindow extends EventTarget {
  standalone = false;
  matchMedia(query: string) {
    return { matches: query === '(display-mode: standalone)' && this.standalone };
  }
}

type Outcome = 'accepted' | 'dismissed';

/** The browser's install offer: a cancelable event carrying prompt() and userChoice. */
function offer(win: FakeWindow, { outcome = 'dismissed' as Outcome, refuse = false } = {}) {
  let choose!: (choice: { outcome: Outcome }) => void;
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: vi.fn(async () => {
      if (refuse) throw new DOMException('already used', 'InvalidStateError');
    }),
    userChoice: new Promise<{ outcome: Outcome }>((resolve) => { choose = resolve; }),
  });
  win.dispatchEvent(event);
  return { event, choose: () => choose({ outcome }) };
}

function setup() {
  const win = new FakeWindow();
  const install = createInstall(win as unknown as Window);
  const listener = vi.fn();
  install.subscribe(listener);
  return { win, install, listener };
}

describe('install controller (#4)', () => {
  it('an offer makes installation available', () => {
    const { win, install, listener } = setup();
    const { event } = offer(win);
    expect(install.available()).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(listener).toHaveBeenCalled();
  });

  it('listens from creation', () => {
    const win = new FakeWindow();
    const install = createInstall(win as unknown as Window);
    offer(win);
    expect(install.available()).toBe(true);
  });

  it('inside the installed window nothing is offered', () => {
    const win = new FakeWindow();
    win.standalone = true;
    const install = createInstall(win as unknown as Window);
    const { event } = offer(win);
    expect(install.available()).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('prompt opens the dialog once', () => {
    const { win, install } = setup();
    const { event } = offer(win);
    void install.prompt();
    expect(install.available()).toBe(false);
    void install.prompt();
    expect(event.prompt).toHaveBeenCalledTimes(1);
  });

  it('after a choice the offer is gone until the browser offers again', async () => {
    const { win, install } = setup();
    const first = offer(win, { outcome: 'dismissed' });
    const prompting = install.prompt();
    first.choose();
    await prompting;
    expect(install.available()).toBe(false);
    offer(win);
    expect(install.available()).toBe(true);
  });

  it('installing hides the offer', () => {
    const { win, install, listener } = setup();
    offer(win);
    listener.mockClear();
    win.dispatchEvent(new Event('appinstalled'));
    expect(install.available()).toBe(false);
    expect(listener).toHaveBeenCalled();
  });

  it('a refused prompt stays silent', async () => {
    const { win, install } = setup();
    offer(win, { refuse: true });
    await expect(install.prompt()).resolves.toBeUndefined();
    expect(install.available()).toBe(false);
  });

  it('prompt without an offer does nothing', async () => {
    const { install } = setup();
    await expect(install.prompt()).resolves.toBeUndefined();
  });

  it('unsubscribe stops notifications', () => {
    const win = new FakeWindow();
    const install = createInstall(win as unknown as Window);
    const listener = vi.fn();
    install.subscribe(listener)();
    offer(win);
    expect(listener).not.toHaveBeenCalled();
  });
});
