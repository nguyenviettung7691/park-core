import { describe, expect, it } from 'vitest';
import { sameLook } from '../../tools/guide/pictures.mjs';
import { SHOTS } from '../../tools/guide/shots.mjs';
import { STATES } from '../../tests/guide/states';

function picture(width = 1280, height = 720, value = 100) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(value) };
}

/** Raises red, green and blue by `by` in a rectangle. */
function raise(image, by, [left, top, width, height] = [0, 0, image.width, image.height]) {
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) {
      for (let channel = 0; channel < 3; channel++) image.data[(y * image.width + x) * 4 + channel] += by;
    }
  }
  return image;
}

describe('sameLook', () => {
  it('accepts identical pictures', () => {
    expect(sameLook(picture(), picture())).toBe(true);
  });

  it('accepts noise of 1 in every pixel', () => {
    expect(sameLook(picture(), raise(picture(), 1))).toBe(true);
  });

  it('rejects one changed 16×16 block in a large picture', () => {
    expect(sameLook(picture(), raise(picture(), 40, [640, 352, 16, 16]))).toBe(false);
  });

  it('allows a block mean of 4 and no more', () => {
    expect(sameLook(picture(), raise(picture(), 4, [0, 0, 16, 16]))).toBe(true);
    expect(sameLook(picture(), raise(picture(), 5, [0, 0, 16, 16]))).toBe(false);
  });

  // The dot under one letter of grey text: its block's mean moves by only 2 to 3.
  it('rejects a pixel that changed strongly, however small the block mean', () => {
    expect(sameLook(picture(), raise(picture(), 28, [643, 355, 1, 1]))).toBe(false);
    expect(sameLook(raise(picture(), 60, [643, 355, 2, 2]), picture())).toBe(false);
  });

  // Two captures of one state: the edges of a drawing, 9 pixels in a block by up to 23.
  it('accepts the noise measured at the edges of a drawing', () => {
    expect(sameLook(picture(), raise(raise(picture(), 1), 22, [640, 352, 3, 3]))).toBe(true);
  });

  it('judges the partial blocks at the right and bottom edges on their own pixels', () => {
    for (const corner of [[32, 0, 4, 16], [0, 32, 16, 4], [32, 32, 4, 4]]) {
      expect(sameLook(picture(36, 36), raise(picture(36, 36), 40, corner)), String(corner)).toBe(false);
    }
  });

  it('rejects different sizes', () => {
    expect(sameLook(picture(), picture(1280, 719))).toBe(false);
    expect(sameLook(picture(32, 16), picture(16, 32))).toBe(false);
  });
});

describe('SHOTS', () => {
  const selector = expect.stringMatching(/\S/);

  it('has unique ids that can name a picture file', () => {
    const ids = SHOTS.map((shot) => shot.id);
    expect(ids).toEqual([...new Set(ids)]);
    for (const id of ids) expect(id).toMatch(/^[\w-]+$/);
  });

  it.each(SHOTS)('$id is well formed', (shot) => {
    expect(['ui', 'drive', 'fixture']).toContain(shot.group);
    expect(Object.keys(STATES)).toContain(shot.state);
    expect([1280, 800]).toContain(shot.width);
    if (shot.crop !== undefined) expect(shot.crop).toEqual(selector);
    if (shot.markers !== undefined) {
      expect(shot.markers.length).toBeGreaterThan(0);
      expect(shot.markers).toEqual(shot.markers.map(() => selector));
    }
  });

  it('has the sample pictures', () => {
    expect(SHOTS.map((shot) => shot.id)).toEqual(expect.arrayContaining(['menu', 'hud-lesson']));
  });
});
