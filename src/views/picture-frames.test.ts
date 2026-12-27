// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { profiles } from '../vehicle/profiles';
import { getPictureLayout } from './layout';
import { mountPictureFrames, type PictureFrames } from './picture-frames';

const container = document.createElement('div');
let frames: PictureFrames;
const frame = (id: 'overhead' | 'reversing') => container.querySelector<HTMLElement>(`#${id}-frame`)!;
const mount = () => { frames = mountPictureFrames(container, profiles.sedan); };
afterEach(() => { frames.dispose(); });

describe('picture frames (#164)', () => {
  it('names each picture and stands exactly around it', () => {
    mount();
    const layout = getPictureLayout(1920, 1080, { overhead: true, reversing: true });
    frames.place(layout);
    for (const [id, name] of [['overhead', 'Camera 360°'], ['reversing', 'Camera lùi']] as const) {
      expect(frame(id).querySelector('.picture-name')!.textContent).toBe(name);
      const { left, top, width, height } = frame(id).style;
      const { x, y, width: w, height: h } = layout[id]!;
      expect([left, top, width, height]).toEqual([x, y, w, h].map((value) => `${value}px`));
    }
  });

  it('shows a frame only with its picture, and only where there is room for one', () => {
    mount();
    const both = { overhead: true, reversing: true };
    expect(frame('overhead').hidden && frame('reversing').hidden).toBe(true);
    frames.show(both);
    expect(frame('overhead').hidden && frame('reversing').hidden).toBe(true);
    frames.place(getPictureLayout(1920, 1080, both));
    expect(frame('overhead').hidden || frame('reversing').hidden).toBe(false);
    frames.show({ overhead: true, reversing: false });
    expect(frame('reversing').hidden).toBe(true);
    expect(frame('overhead').hidden).toBe(false);
  });

  it('labels the distances, and draws the bending lines where the path goes', () => {
    mount();
    const layout = getPictureLayout(1920, 1080, { overhead: true, reversing: true });
    frames.place(layout);
    expect([...frame('reversing').querySelectorAll('.guide-label')].map(({ textContent }) => textContent))
      .toEqual(['0,5 m', '1,5 m', '3 m']);
    frames.path({ left: [[0, 0], [0.5, 1]], right: [[1, 0.25]] });
    const { width, height } = layout.reversing!;
    const points = [...frame('reversing').querySelectorAll('.guide-path:not(.guide-outline)')]
      .map((node) => node.getAttribute('points'));
    expect(points).toEqual([
      `0.0,0.0 ${(width / 2).toFixed(1)},${height.toFixed(1)}`, `${width.toFixed(1)},${(height / 4).toFixed(1)}`,
    ]);
  });

  it('leaves nothing behind', () => {
    mount();
    frames.dispose();
    expect(container.childElementCount).toBe(0);
  });
});
