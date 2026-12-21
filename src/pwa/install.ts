// Installation (#4 requirement 4): holds the browser's install offer so the main menu can show
// an install button only while the browser offers one, and open its dialog only on a click.

/** Chromium's install offer; not in TypeScript's DOM types. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface InstallController {
  /** The browser has offered installation and the app is not already in its own window. */
  available(): boolean;
  subscribe(listener: () => void): () => void;
  /** Opens the browser's install dialog once per offer. Never rejects. */
  prompt(): Promise<void>;
}

export function createInstall(win: Window): InstallController {
  const listeners = new Set<() => void>();
  let offer: BeforeInstallPromptEvent | null = null;
  const notify = () => listeners.forEach((listener) => listener());
  const installed = () => win.matchMedia('(display-mode: standalone)').matches;

  win.addEventListener('beforeinstallprompt', (event) => {
    if (installed()) return;
    // Keep the browser's own mini-infobar away; the menu button offers installation instead.
    event.preventDefault();
    offer = event as BeforeInstallPromptEvent;
    notify();
  });
  win.addEventListener('appinstalled', () => {
    offer = null;
    notify();
  });

  return {
    available: () => offer !== null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async prompt() {
      const current = offer;
      if (!current) return;
      // Clear first: the button hides at once and a second click finds nothing to open.
      offer = null;
      notify();
      try {
        await current.prompt();
        await current.userChoice;
      } catch {
        // The browser refused (offer already used); the button is already hidden.
      }
    },
  };
}
