// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { mountOfflineReady, mountOfflineUpdate, refreshOfflineStatus } from './offline-status';
import type { OfflineStatus } from '../pwa/offline';

afterEach(() => document.body.replaceChildren());

const NONE: OfflineStatus = { ready: false, updateReady: false, outdated: false };

function mount(status: OfflineStatus | undefined, onUpdate = vi.fn()) {
  mountOfflineReady(document.body, status);
  mountOfflineUpdate(document.body, status, onUpdate);
  return {
    onUpdate,
    ready: document.querySelector<HTMLElement>('#offline-ready')!,
    available: document.querySelector<HTMLElement>('#update-available')!,
    button: document.querySelector<HTMLButtonElement>('#update-now')!,
  };
}

it('shows nothing before the app is saved', () => {
  for (const status of [undefined, NONE]) {
    const { ready, available, button } = mount(status);
    expect([ready.textContent, available.textContent]).toEqual(['', '']);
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
  const { ready, available, button } = mount(NONE);
  refreshOfflineStatus(document.body, { ready: true, updateReady: true, outdated: false });
  expect(document.querySelector('#offline-ready')).toBe(ready);
  expect(ready.textContent).toBe('Sẵn sàng dùng ngoại tuyến');
  expect(document.querySelector('#update-now')).toBe(button);
  expect(button.hidden).toBe(false);
  refreshOfflineStatus(document.body, { ready: true, updateReady: false, outdated: false });
  expect(button.hidden).toBe(true);
  expect(available.textContent).toBe('');
});

it('refresh does nothing on a screen without the status', () => {
  expect(() => refreshOfflineStatus(document.body, NONE)).not.toThrow();
});
