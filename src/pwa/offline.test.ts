import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOffline, type OfflineStatus } from './offline';

/** A service worker that can change state and announce it, like the browser's. */
class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installing';
  readonly postMessage = vi.fn();
  set(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  active: FakeWorker | null = null;
  readonly update = vi.fn(async () => undefined);
  /** The browser found a new worker script: it starts installing. */
  found(worker = new FakeWorker()) {
    this.installing = worker;
    this.dispatchEvent(new Event('updatefound'));
    return worker;
  }
  /** The installing worker finished downloading; with a release already active it waits. */
  installed(worker: FakeWorker) {
    this.installing = null;
    if (this.active) this.waiting = worker;
    worker.set('installed');
  }
}

class FakeContainer extends EventTarget {
  controller: FakeWorker | null = null;
  readonly registration = new FakeRegistration();
  register = vi.fn(async (_url: string) => this.registration);
  /** A new worker took control of this page. */
  takeOver(worker = new FakeWorker()) {
    this.controller = worker;
    this.registration.active = worker;
    this.registration.waiting = null;
    this.dispatchEvent(new Event('controllerchange'));
  }
}

function setup(prepare: (container: FakeContainer) => void = () => {}) {
  const container = new FakeContainer();
  prepare(container);
  const reloadPage = vi.fn();
  const offline = createOffline(container as unknown as ServiceWorkerContainer, reloadPage);
  const listener = vi.fn();
  offline.subscribe(listener);
  return { container, registration: container.registration, offline, reloadPage, listener };
}

/** A visitor who already has a saved release controlling the page. */
const saved = (container: FakeContainer) => {
  const worker = new FakeWorker();
  worker.state = 'activated';
  container.controller = worker;
  container.registration.active = worker;
};

/** Nothing saved, nothing going on. */
const NONE: OfflineStatus = { ready: false, checking: false, fetching: false, updateReady: false, outdated: false };

describe('createOffline', () => {
  it('registers /sw.js', async () => {
    const { container, offline } = setup();
    await offline.start();
    expect(container.register).toHaveBeenCalledTimes(1);
    expect(container.register).toHaveBeenCalledWith('/sw.js');
  });

  it('first install becomes ready without counting as an update', async () => {
    const { container, offline, listener, reloadPage } = setup();
    await offline.start();
    expect(offline.status().ready).toBe(false);
    container.takeOver();
    expect(offline.status()).toEqual({ ...NONE, ready: true });
    expect(listener).toHaveBeenCalled();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it('a later visit is ready at once', async () => {
    const { offline } = setup(saved);
    await offline.start();
    expect(offline.status().ready).toBe(true);
  });

  it('a first install that fails never becomes ready', async () => {
    const { registration, offline } = setup();
    await offline.start();
    const worker = registration.found();
    registration.installing = null;
    worker.set('redundant');
    expect(offline.status()).toEqual(NONE);
  });

  it('a downloaded release is offered', async () => {
    const { registration, offline, listener } = setup(saved);
    await offline.start();
    listener.mockClear();
    const worker = registration.found();
    expect(offline.status().updateReady).toBe(false);
    registration.installed(worker);
    expect(offline.status().updateReady).toBe(true);
    expect(listener).toHaveBeenCalled();
  });

  it('a release already waiting at start is offered', async () => {
    const { offline } = setup((container) => {
      saved(container);
      container.registration.waiting = new FakeWorker();
    });
    await offline.start();
    expect(offline.status().updateReady).toBe(true);
  });

  it('a worker installing at start is followed', async () => {
    const { registration, offline } = setup((container) => {
      saved(container);
      container.registration.installing = new FakeWorker();
    });
    await offline.start();
    registration.installed(registration.installing!);
    expect(offline.status().updateReady).toBe(true);
  });

  it('applyUpdate asks the waiting worker to take over', async () => {
    const waiting = new FakeWorker();
    const { offline, reloadPage } = setup((container) => {
      saved(container);
      container.registration.waiting = waiting;
    });
    await offline.start();
    offline.applyUpdate();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it('a takeover marks the page outdated but does not reload it', async () => {
    const { container, offline, reloadPage, listener } = setup(saved);
    await offline.start();
    listener.mockClear();
    container.takeOver();
    expect(offline.status().outdated).toBe(true);
    expect(listener).toHaveBeenCalled();
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it('a takeover after a hard reload also marks it outdated', async () => {
    // Ctrl+F5 leaves the page uncontrolled although a release is saved.
    const { container, offline } = setup((fake) => {
      fake.registration.active = new FakeWorker();
    });
    await offline.start();
    expect(offline.status().ready).toBe(false);
    container.takeOver();
    expect(offline.status().outdated).toBe(true);
  });

  it('reload runs once', () => {
    const { offline, reloadPage } = setup();
    offline.reload();
    offline.reload();
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it('start checks for an update when a release is already saved', async () => {
    const first = setup();
    await first.offline.start();
    expect(first.registration.update).not.toHaveBeenCalled();
    const later = setup(saved);
    await later.offline.start();
    expect(later.registration.update).toHaveBeenCalledTimes(1);
  });

  it('checkForUpdate asks the browser for a new release', async () => {
    const { registration, offline } = setup(saved);
    await offline.start();
    offline.checkForUpdate();
    expect(registration.update).toHaveBeenCalledTimes(2);
  });

  it('failures stay silent', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const missing = createOffline(null, vi.fn());
      await missing.start();
      missing.checkForUpdate();
      missing.applyUpdate();
      expect(missing.status()).toEqual(NONE);

      const rejected = setup((container) => {
        container.register = vi.fn(async () => { throw new DOMException('blocked', 'SecurityError'); });
      });
      await rejected.offline.start();
      rejected.offline.checkForUpdate();
      expect(rejected.offline.status().ready).toBe(false);

      const offlineCheck = setup(saved);
      offlineCheck.registration.update.mockRejectedValue(new TypeError('Failed to fetch'));
      await offlineCheck.offline.start();
      offlineCheck.offline.checkForUpdate();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('a register call that resolves without a registration is ignored', async () => {
    // Some environments (Playwright's serviceWorkers: 'block') resolve register() with nothing.
    const { offline } = setup((container) => {
      container.register = vi.fn(async () => undefined as unknown as FakeRegistration);
    });
    await expect(offline.start()).resolves.toBeUndefined();
    offline.checkForUpdate();
    offline.applyUpdate();
    expect(offline.status()).toEqual(NONE);
  });

  it('unsubscribe stops notifications', async () => {
    const container = new FakeContainer();
    const offline = createOffline(container as unknown as ServiceWorkerContainer, vi.fn());
    const listener = vi.fn();
    const unsubscribe = offline.subscribe(listener);
    await offline.start();
    unsubscribe();
    listener.mockClear();
    container.takeOver();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('looking for and fetching a newer release (#198)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  /** Started with a saved release; each check stays open until `end` or `fail` ends the oldest one. */
  async function started() {
    const f = setup(saved);
    await f.offline.start();
    await vi.advanceTimersByTimeAsync(5000);
    const open: { resolve(): void; reject(error: Error): void }[] = [];
    f.registration.update.mockImplementation(() => new Promise<undefined>((resolve, reject) => {
      open.push({ resolve: () => resolve(undefined), reject });
    }));
    f.listener.mockClear();
    const flush = () => vi.advanceTimersByTimeAsync(0);
    return {
      ...f,
      end: () => { open.shift()!.resolve(); return flush(); },
      fail: () => { open.shift()!.reject(new TypeError('Failed to fetch')); return flush(); },
    };
  }

  it('a check that takes a while is shown until it ends', async () => {
    const { offline, listener, end } = await started();
    offline.checkForUpdate();
    expect(offline.status().checking).toBe(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(offline.status().checking).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(offline.status().checking).toBe(true);
    await end();
    expect(offline.status()).toEqual({ ...NONE, ready: true });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('a quick check is never shown', async () => {
    const { offline, listener, end } = await started();
    offline.checkForUpdate();
    await vi.advanceTimersByTimeAsync(200);
    await end();
    await vi.advanceTimersByTimeAsync(5000);
    expect(offline.status().checking).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('a check that ends just after it was shown stays long enough to read', async () => {
    const { offline, end } = await started();
    offline.checkForUpdate();
    await vi.advanceTimersByTimeAsync(400);
    await end();
    await vi.advanceTimersByTimeAsync(500);
    expect(offline.status().checking).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(offline.status().checking).toBe(false);
  });

  it('a check that fails goes back to the state before', async () => {
    const { offline, listener, fail } = await started();
    offline.checkForUpdate();
    await vi.advanceTimersByTimeAsync(3000);
    expect(offline.status().checking).toBe(true);
    await fail();
    expect(offline.status()).toEqual({ ...NONE, ready: true });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('two checks at once are shown until both end', async () => {
    const { offline, end } = await started();
    offline.checkForUpdate();
    offline.checkForUpdate();
    await vi.advanceTimersByTimeAsync(3000);
    await end();
    expect(offline.status().checking).toBe(true);
    await end();
    expect(offline.status().checking).toBe(false);
  });

  it('a newer release is shown while it is fetched, then offered', async () => {
    const { registration, offline, listener } = await started();
    const worker = registration.found();
    expect(offline.status()).toEqual({ ...NONE, ready: true, fetching: true });
    expect(listener).toHaveBeenCalledTimes(1);
    registration.installed(worker);
    expect(offline.status()).toEqual({ ...NONE, ready: true, updateReady: true });
  });

  it('a fetch that fails goes back to the state before', async () => {
    const { registration, offline, listener } = await started();
    const worker = registration.found();
    listener.mockClear();
    // The browser reports the failure before it lets go of the worker.
    worker.set('redundant');
    expect(offline.status()).toEqual({ ...NONE, ready: true });
    expect(listener).toHaveBeenCalled();
  });

  it('the first download is no update', async () => {
    const { registration, offline, container } = setup();
    await offline.start();
    const worker = registration.found();
    offline.checkForUpdate();
    await vi.advanceTimersByTimeAsync(5000);
    // The browser would hold this check back until the download ends.
    expect(registration.update).not.toHaveBeenCalled();
    expect(offline.status()).toEqual(NONE);
    registration.installed(worker);
    container.takeOver(worker);
    expect(offline.status()).toEqual({ ...NONE, ready: true });
  });
});
