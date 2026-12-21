import { vi } from '../messages';
import type { OfflineStatus } from '../pwa/offline';

/*
 * Main-menu offline status (#4). The elements always exist and are refreshed in place, so
 * screen readers announce changes and a redraw never moves the learner's focus.
 */

export function mountOfflineStatus(
  parent: HTMLElement, status: OfflineStatus | undefined, onUpdate: () => void,
): void {
  const root = document.createElement('div');
  root.id = 'offline-status';
  root.className = 'offline-status';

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

  const ready = document.createElement('p');
  ready.id = 'offline-ready';
  ready.className = 'offline-ready';
  ready.setAttribute('role', 'status');

  root.append(update, ready);
  parent.append(root);
  refreshOfflineStatus(root, status ?? { ready: false, updateReady: false, outdated: false });
}

export function refreshOfflineStatus(root: HTMLElement, status: OfflineStatus): void {
  const available = root.querySelector<HTMLElement>('#update-available');
  const button = root.querySelector<HTMLButtonElement>('#update-now');
  const ready = root.querySelector<HTMLElement>('#offline-ready');
  if (!available || !button || !ready) return;
  available.textContent = status.updateReady ? vi.updateAvailable : '';
  button.hidden = !status.updateReady;
  ready.textContent = status.ready ? vi.offlineReady : '';
  root.toggleAttribute('data-update', status.updateReady);
  root.toggleAttribute('data-ready', status.ready);
}
