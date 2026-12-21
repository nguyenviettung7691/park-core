// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { mountInstallButton, refreshInstallButton } from './install-button';

afterEach(() => document.body.replaceChildren());

function mount(available: boolean, onInstall = vi.fn()) {
  mountInstallButton(document.body, available, onInstall);
  return { button: document.querySelector<HTMLButtonElement>('#install-app')!, onInstall };
}

it('hidden until the browser offers installation', () => {
  const { button } = mount(false);
  expect(button).not.toBeNull();
  expect(button.hidden).toBe(true);
});

it('shows the install button and reports a click', () => {
  const { button, onInstall } = mount(true);
  expect(button.hidden).toBe(false);
  expect(button.textContent).toBe('Cài đặt ứng dụng');
  expect(button.type).toBe('button');
  button.click();
  expect(onInstall).toHaveBeenCalledTimes(1);
});

it('refresh toggles the same button', () => {
  const { button } = mount(false);
  refreshInstallButton(button, true);
  expect(document.querySelector('#install-app')).toBe(button);
  expect(button.hidden).toBe(false);
  refreshInstallButton(button, false);
  expect(button.hidden).toBe(true);
});
