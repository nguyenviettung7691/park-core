// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { toggleFullscreen } from './fullscreen';

function fakeDocument(active: boolean, request: () => Promise<void>, exit: () => Promise<void>) {
  return {
    fullscreenElement: active ? {} : null,
    exitFullscreen: exit,
    documentElement: { requestFullscreen: request },
  } as unknown as Document;
}

describe('toggleFullscreen', () => {
  it('enters full screen when none is active', async () => {
    const request = vi.fn(async () => {});
    const exit = vi.fn(async () => {});
    await toggleFullscreen(fakeDocument(false, request, exit));
    expect(request).toHaveBeenCalledOnce();
    expect(exit).not.toHaveBeenCalled();
  });

  it('exits full screen when active', async () => {
    const request = vi.fn(async () => {});
    const exit = vi.fn(async () => {});
    await toggleFullscreen(fakeDocument(true, request, exit));
    expect(exit).toHaveBeenCalledOnce();
    expect(request).not.toHaveBeenCalled();
  });

  it('resolves when the browser refuses', async () => {
    const refuse = vi.fn(async () => { throw new TypeError('denied'); });
    await expect(toggleFullscreen(fakeDocument(false, refuse, refuse))).resolves.toBeUndefined();
    await expect(toggleFullscreen(fakeDocument(true, refuse, refuse))).resolves.toBeUndefined();
  });

  it('resolves when the API is missing', async () => {
    const doc = { fullscreenElement: null, documentElement: {} } as unknown as Document;
    await expect(toggleFullscreen(doc)).resolves.toBeUndefined();
  });
});
