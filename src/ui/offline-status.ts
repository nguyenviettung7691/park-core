import { vi } from '../messages';
import type { OfflineStatus } from '../pwa/offline';

/*
 * Main-menu offline status (#4): "ready" in the header, an update above the panels (#133). The
 * elements always exist and are refreshed in place, so screen readers announce changes and a
 * redraw never moves the learner's focus.
 */

const NONE: OfflineStatus = { ready: false, updateReady: false, outdated: false };

export function mountOfflineReady(parent: HTMLElement, status: OfflineStatus | undefined): void {
  const ready = document.createElement('p');
  ready.id = 'offline-ready';
  ready.className = 'offline-ready';
  ready.setAttribute('role', 'status');
  parent.append(ready);
  refreshOfflineStatus(parent, status ?? NONE);
}

export function mountOfflineUpdate(
  parent: HTMLElement, status: OfflineStatus | undefined, onUpdate: () => void,
): void {
  const update = document.createElement('div');
  update.className = 'offline-update';
  const available = document.createElement('p');
  available.id = 'update-available';
  available.setAttribute('role', 'status');
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'update-now';
  button.className = 'primary-action';
  button.textContent = vi.updateNow;
  button.addEventListener('click', () => {
    if (button.disabled) return;
    button.disabled = true;
    onUpdate();
  });
  update.append(available, button);
  parent.append(update);
  refreshOfflineStatus(parent, status ?? NONE);
}

/** Refreshes whichever parts `root` holds. */
export function refreshOfflineStatus(root: HTMLElement, status: OfflineStatus): void {
  const ready = root.querySelector<HTMLElement>('#offline-ready');
  if (ready) ready.textContent = status.ready ? vi.offlineReady : '';
  const available = root.querySelector<HTMLElement>('#update-available');
  if (available) available.textContent = status.updateReady ? vi.updateAvailable : '';
  const button = root.querySelector<HTMLButtonElement>('#update-now');
  if (!button) return;
  button.hidden = !status.updateReady;
  // A change after the click means the release asked to take over may be gone (a newer one replaced it and took
  // no message): offer the button again. Asking twice is harmless.
  button.disabled = false;
}
