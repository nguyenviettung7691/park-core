import { vi } from '../messages';
import type { OfflineStatus } from '../pwa/offline';
import { APP_BUILD, versionLine, versionSection } from './info-content';
import { el } from './menu-icons';

/*
 * Everything about the installed version, in the main menu's header (#4, #198): looking for an update, fetching
 * it, ready to update, ready offline, and which version this is. The elements always exist and are refreshed in
 * place, so screen readers announce changes and a redraw never moves the learner's focus.
 */

const NONE: OfflineStatus = { ready: false, checking: false, fetching: false, updateReady: false, outdated: false };

export function mountOfflineStatus(
  parent: HTMLElement, status: OfflineStatus | undefined, onUpdate: () => void,
): void {
  const update = el('div', 'offline-update', parent);
  // Not a live region: the menu looks for an update each time it opens, and nobody wants to hear that.
  const progress = el('p', 'update-progress', update);
  progress.id = 'update-progress';
  el('span', 'update-progress-text', progress);
  el('span', 'update-bar', progress).setAttribute('aria-hidden', 'true');
  const available = el('p', 'update-available', update);
  available.id = 'update-available';
  available.setAttribute('role', 'status');
  const button = el('button', 'primary-action', update, vi.updateNow);
  button.type = 'button';
  button.id = 'update-now';
  button.addEventListener('click', () => {
    if (button.disabled) return;
    button.disabled = true;
    onUpdate();
  });

  const installed = el('div', 'installed-version', parent);
  const ready = el('p', 'offline-ready', installed);
  ready.id = 'offline-ready';
  ready.setAttribute('role', 'status');
  const version = el('p', 'app-version', installed);
  version.id = 'app-version';
  el('span', '', version, versionLine(APP_BUILD.version, APP_BUILD.revision)).setAttribute('aria-hidden', 'true');
  el('span', 'sr-only', version, versionSection(APP_BUILD.version, APP_BUILD.revision).paragraphs![0]);
  refreshOfflineStatus(parent, status ?? NONE);
}

/** Writes only what changed: a live region is read out again even when the same words are written. */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** Refreshes the status that `root` holds, if it holds one. */
export function refreshOfflineStatus(root: HTMLElement, status: OfflineStatus): void {
  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector);
  const ready = find('#offline-ready');
  const progress = find('#update-progress');
  const available = find('#update-available');
  const button = find<HTMLButtonElement>('#update-now');
  if (!ready || !progress || !available || !button) return;
  setText(ready, status.ready ? vi.offlineReady : '');
  // An update that waits stays on offer while a still newer one is looked for or fetched.
  progress.hidden = status.updateReady || !(status.checking || status.fetching);
  setText(progress.querySelector<HTMLElement>('.update-progress-text')!,
    status.fetching ? vi.updateFetching : vi.updateChecking);
  setText(available, status.updateReady ? vi.updateAvailable : '');
  button.hidden = !status.updateReady;
  // A change after the click means the release asked to take over may be gone (a newer one replaced it and took
  // no message): offer the button again. Asking twice is harmless.
  button.disabled = false;
}
