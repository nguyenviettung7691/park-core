// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { mountOfflineStatus, refreshOfflineStatus } from './offline-status';
import { APP_BUILD, versionLine, versionSection } from './info-content';
import { createOffline, type OfflineStatus } from '../pwa/offline';

afterEach(() => document.body.replaceChildren());

const NONE: OfflineStatus = { ready: false, checking: false, fetching: false, updateReady: false, outdated: false };

function mount(status: OfflineStatus | undefined, onUpdate = vi.fn()) {
  mountOfflineStatus(document.body, status, onUpdate);
  const get = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  return {
    onUpdate,
    ready: get('offline-ready'), progress: get('update-progress'), available: get('update-available'),
    button: get<HTMLButtonElement>('update-now'), version: get('app-version'),
  };
}

it('shows only the version before the app is saved', () => {
  for (const status of [undefined, NONE]) {
    const { ready, progress, available, button, version } = mount(status);
    expect([ready.textContent, available.textContent]).toEqual(['', '']);
    expect(progress.hidden).toBe(true);
    expect(button.hidden).toBe(true);
    expect(version.textContent).not.toBe('');
    document.body.replaceChildren();
  }
});

it('shows the ready text', () => {
  const { ready } = mount({ ...NONE, ready: true });
  expect(ready.getAttribute('role')).toBe('status');
  expect(ready.textContent).toBe('Sẵn sàng dùng ngoại tuyến');
});

it('names the version and the build, and reads them out as Về ứng dụng does (#198)', () => {
  const { version } = mount(NONE);
  const { version: number, revision } = APP_BUILD;
  expect(version.querySelector('[aria-hidden]')!.textContent).toBe(versionLine(number, revision));
  expect(version.querySelector('.sr-only')!.textContent).toBe(versionSection(number, revision).paragraphs![0]);
});

it('says that it looks for an update, and that it fetches one (#198)', () => {
  const { ready, progress, available, button } = mount({ ...NONE, ready: true, checking: true });
  expect(progress.hidden).toBe(false);
  expect(progress.textContent).toBe('Đang tìm phiên bản mới…');
  expect(progress.querySelector('.update-bar')).not.toBeNull();
  refreshOfflineStatus(document.body, { ...NONE, ready: true, checking: true, fetching: true });
  expect(progress.hidden).toBe(false);
  expect(progress.textContent).toBe('Đang tải phiên bản mới…');
  expect(progress.querySelector('.update-bar')).not.toBeNull();
  expect(ready.textContent).toBe('Sẵn sàng dùng ngoại tuyến');
  expect(available.textContent).toBe('');
  expect(button.hidden).toBe(true);
  refreshOfflineStatus(document.body, { ...NONE, ready: true });
  expect(progress.hidden).toBe(true);
});

it('keeps offering a waiting update while it looks for or fetches a newer one (#198)', () => {
  for (const change of [{ checking: true }, { fetching: true }]) {
    const { progress, available, button } = mount({ ...NONE, ready: true, updateReady: true, ...change });
    expect(progress.hidden).toBe(true);
    expect(available.textContent).toBe('Đã có phiên bản mới.');
    expect(button.hidden).toBe(false);
    document.body.replaceChildren();
  }
});

it('a screen reader hears of a waiting update once, and of no check (#198)', () => {
  const { progress, available } = mount({ ...NONE, ready: true });
  expect(progress.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
  // A live region is read out whenever its content is written, the same words included.
  const heard: string[] = [];
  const observer = new MutationObserver(() => {});
  for (const region of document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')) {
    observer.observe(region, { childList: true, characterData: true, subtree: true });
  }
  const refresh = (change: Partial<OfflineStatus>) => {
    refreshOfflineStatus(document.body, { ...NONE, ready: true, ...change });
    if (observer.takeRecords().length > 0) heard.push(available.textContent!);
  };
  refresh({ checking: true });
  refresh({});
  refresh({ fetching: true });
  refresh({ updateReady: true });
  refresh({ updateReady: true, checking: true });
  refresh({ updateReady: true, fetching: true });
  refresh({ updateReady: true });
  expect(heard).toEqual(['Đã có phiên bản mới.']);
});

it('shows the update notice and button', () => {
  const { available, button, onUpdate } = mount({ ...NONE, ready: true, updateReady: true });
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
  refreshOfflineStatus(document.body, { ...NONE, ready: true, updateReady: true });
  expect(document.querySelector('#offline-ready')).toBe(ready);
  expect(ready.textContent).toBe('Sẵn sàng dùng ngoại tuyến');
  expect(document.querySelector('#update-now')).toBe(button);
  expect(button.hidden).toBe(false);
  refreshOfflineStatus(document.body, { ...NONE, ready: true });
  expect(button.hidden).toBe(true);
  expect(available.textContent).toBe('');
});

// The click asks the waiting release to take over. A newer one can finish downloading at that moment and discard
// it, message and all: the newer one then waits, and nothing redraws the menu.
it('offers the button again when a newer release replaces the one asked to take over (#176)', async () => {
  const worker = () => Object.assign(new EventTarget(), { postMessage: vi.fn() });
  const first = worker(), newer = worker();
  const registration = Object.assign(new EventTarget(),
    { active: worker(), waiting: first, installing: null as EventTarget | null, update: async () => undefined });
  const container = Object.assign(new EventTarget(), { controller: registration.active, register: async () => registration });
  const offline = createOffline(container as unknown as ServiceWorkerContainer, vi.fn());
  await offline.start();
  const { button } = mount(offline.status(), vi.fn(() => offline.applyUpdate()));
  offline.subscribe(() => refreshOfflineStatus(document.body, offline.status()));
  registration.installing = newer;
  registration.dispatchEvent(new Event('updatefound'));

  button.click();
  expect(first.postMessage).toHaveBeenCalledTimes(1);
  Object.assign(registration, { installing: null, waiting: newer });
  newer.dispatchEvent(new Event('statechange'));

  expect(button.hidden).toBe(false);
  expect(button.disabled).toBe(false);
  button.click();
  expect(newer.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
});

it('refresh does nothing on a screen without the status', () => {
  expect(() => refreshOfflineStatus(document.body, NONE)).not.toThrow();
});
