// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { mountOfflineStatus, refreshOfflineStatus } from './offline-status';
import type { OfflineStatus } from '../pwa/offline';

afterEach(() => document.body.replaceChildren());

const NONE: OfflineStatus = { ready: false, updateReady: false, outdated: false };

function mount(status: OfflineStatus | undefined, onUpdate = vi.fn()) {
  mountOfflineStatus(document.body, status, onUpdate);
  const root = document.querySelector<HTMLElement>('#offline-status')!;
  return {
    root, onUpdate,
    ready: root.querySelector<HTMLElement>('#offline-ready')!,
    available: root.querySelector<HTMLElement>('#update-available')!,
    button: root.querySelector<HTMLButtonElement>('#update-now')!,
  };
}

it('shows nothing before the app is saved', () => {
  for (const status of [undefined, NONE]) {
    const { root, button } = mount(status);
    expect(root.textContent?.replace(button.textContent ?? '', '').trim()).toBe('');
    expect(button.hidden).toBe(true);
    document.body.replaceChildren();
  }
});

it('shows the ready text', () => {
  const { ready } = mount({ ...NONE, ready: true });
  expect(ready.getAttribute('role')).toBe('status');
  expect(ready.textContent).toBe('Sẵn sàng dùng ngoại tuyến');
});

it('shows the update notice and button', () => {
  const { available, button, onUpdate } = mount({ ready: true, updateReady: true, outdated: false });
  expect(available.getAttribute('role')).toBe('status');
  expect(available.textContent).toBe('Đã có phiên bản mới.');
  expect(button.hidden).toBe(false);
  expect(button.textContent).toBe('Cập nhật ngay');
  button.click();
  button.click();
  expect(onUpdate).toHaveBeenCalledTimes(1);
  expect(button.disabled).toBe(true);
});

it('refresh keeps the same elements', () => {
  const { root, ready, button } = mount(NONE);
  refreshOfflineStatus(root, { ready: true, updateReady: true, outdated: false });
  expect(root.querySelector('#offline-ready')).toBe(ready);
  expect(ready.textContent).toBe('Sẵn sàng dùng ngoại tuyến');
  expect(root.querySelector('#update-now')).toBe(button);
  expect(button.hidden).toBe(false);
  refreshOfflineStatus(root, { ready: true, updateReady: false, outdated: false });
  expect(button.hidden).toBe(true);
  expect(root.querySelector('#update-available')?.textContent).toBe('');
});
