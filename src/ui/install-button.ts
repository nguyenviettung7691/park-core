import { vi } from '../messages';

/*
 * Main-menu install button (#4). It always exists and is shown or hidden in place, so an
 * install offer arriving while the learner is on the menu never redraws it or moves focus.
 */

const DOWNLOAD_ICON = '<path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/>';

export function mountInstallButton(parent: HTMLElement, available: boolean, onInstall: () => void): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'install-app';
  button.className = 'quiet-action install-action';
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('stroke', 'currentColor');
  icon.setAttribute('stroke-width', '2');
  icon.setAttribute('stroke-linecap', 'round');
  icon.setAttribute('stroke-linejoin', 'round');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('class', 'action-icon');
  icon.innerHTML = DOWNLOAD_ICON;
  button.append(icon, vi.installApp);
  button.addEventListener('click', onInstall);
  parent.append(button);
  refreshInstallButton(button, available);
}

export function refreshInstallButton(button: HTMLButtonElement, available: boolean): void {
  button.hidden = !available;
}
