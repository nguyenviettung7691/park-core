// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { vi as messages } from '../messages';
import { profiles } from '../vehicle/profiles';
import { createScreenArt } from './screen-art';

/** Takes note of the words. jsdom draws nothing. */
function recordWords() {
  const words = new Map<HTMLCanvasElement, string[]>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const own: string[] = [];
    words.set(this, own);
    return new Proxy({}, {
      get: (target, name) => name in target ? target[name as never] : (...args: unknown[]) => {
        if (name === 'fillText') own.push(args[0] as string);
        return name === 'measureText' ? { width: 100 } : undefined;
      },
    }) as never;
  });
  return words;
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'fonts');
});

describe('the words on the camera screen (#201)', () => {
  it('says that no camera is on, names each picture, and labels the distances', () => {
    const words = recordWords();
    const art = createScreenArt(profiles.sedan);
    const on = (texture: { image: unknown }) => words.get(texture.image as HTMLCanvasElement)!;
    // One sentence, as the user guide quotes it, on two lines.
    expect(messages.noCameraActive).toBe('Không có camera nào đang hoạt động');
    expect(on(art.none)).toEqual(['Không có camera nào', 'đang hoạt động']);
    expect(on(art.overhead).join(' ')).toBe('Camera 360°');
    expect(on(art.reversing)).toEqual(['0,5 m', '1,5 m', '3 m', 'Camera lùi']);
    art.dispose();
  });

  it('writes them again once the font has loaded, and not when it was there already', async () => {
    for (const [there, again] of [[false, 1], [true, 0]] as const) {
      recordWords();
      const load = vi.fn(() => Promise.resolve([]));
      Object.defineProperty(document, 'fonts', { configurable: true, value: { check: () => there, load } });
      const art = createScreenArt(profiles.sedan);
      const { version } = art.none;
      await new Promise((resolve) => { setTimeout(resolve); });
      expect(art.none.version - version, `font there: ${there}`).toBe(again);
      art.dispose();
      vi.restoreAllMocks();
    }
  });

  it('leaves the drive alone when the font never comes', async () => {
    recordWords();
    Object.defineProperty(document, 'fonts', {
      configurable: true, value: { check: () => false, load: () => Promise.reject(new Error('offline')) },
    });
    const art = createScreenArt(profiles.sedan);
    const { version } = art.none;
    await new Promise((resolve) => { setTimeout(resolve); });
    expect(art.none.version).toBe(version);
    art.dispose();
  });
});
