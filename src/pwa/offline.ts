/**
 * Offline use and updates (#4): registers the generated service worker (`/sw.js`) and
 * reports what it means for this page. The app decides when acting on it is safe.
 *
 * The plugin's own page script is not used: it reloads every open tab the moment a new
 * release takes over, which would interrupt a drive in another tab.
 */
export interface OfflineStatus {
  /** This page is served by a complete saved release. */
  readonly ready: boolean;
  /** A newer release is fully downloaded and waiting. */
  readonly updateReady: boolean;
  /** A newer release took over; this page's code is old and must reload. */
  readonly outdated: boolean;
}

export interface OfflineController {
  /** Registers the service worker. Never rejects. */
  start(): Promise<void>;
  status(): OfflineStatus;
  subscribe(listener: () => void): () => void;
  /** Asks the browser for a newer release; silent on failure (offline). */
  checkForUpdate(): void;
  /** Lets the waiting release take over. */
  applyUpdate(): void;
  /** Reloads the page, at most once. */
  reload(): void;
}

export function createOffline(
  container: ServiceWorkerContainer | null, reloadPage: () => void,
): OfflineController {
  const listeners = new Set<() => void>();
  let registration: ServiceWorkerRegistration | null = null;
  // A release was saved before this takeover, so a takeover replaces this page's code.
  let hadRelease = container?.controller != null;
  let outdated = false;
  let reloaded = false;

  const notify = () => { for (const listener of [...listeners]) listener(); };
  const watch = (worker: ServiceWorker | null) => worker?.addEventListener('statechange', notify);
  const check = () => { void registration?.update().catch(() => {}); };

  container?.addEventListener('controllerchange', () => {
    if (hadRelease) outdated = true;
    hadRelease = true;
    notify();
  });

  return {
    async start() {
      if (!container) return;
      let registered: ServiceWorkerRegistration | undefined;
      try {
        registered = await container.register('/sw.js');
      } catch {
        return;
      }
      // Some environments (Playwright's serviceWorkers: 'block') resolve with nothing.
      if (!registered) return;
      registration = registered;
      if (registered.active) {
        hadRelease = true;
        check();
      }
      watch(registered.installing);
      registered.addEventListener('updatefound', () => watch(registered.installing));
      notify();
    },
    status() {
      return {
        ready: container?.controller != null,
        updateReady: registration?.waiting != null && registration.active != null,
        outdated,
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    checkForUpdate: check,
    applyUpdate() {
      registration?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    },
    reload() {
      if (reloaded) return;
      reloaded = true;
      reloadPage();
    },
  };
}
