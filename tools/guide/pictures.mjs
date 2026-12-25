/* Resizes, encodes and compares the user guide's pictures (#3). */

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {{ width: number, height: number, data: Uint8Array | Uint8ClampedArray }} Pixels RGBA. */

const BLOCK = 16;
/** The largest mean difference per channel a block may have and still count as noise. */
const NOISE = 4;
/**
 * From this difference in one channel a single pixel counts as a change, such as the dot under one
 * grey letter. Repeated captures of one state differ by at most 23, at the edges of a drawing.
 */
const STRONG = 28;
const QUALITY = 0.8;

/**
 * Whether two pictures show the same thing. Judged block by block, so that a small change in a
 * large picture, such as one renamed button, is not averaged away.
 * @param {Pixels} a
 * @param {Pixels} b
 */
export function sameLook(a, b) {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let top = 0; top < a.height; top += BLOCK) {
    const bottom = Math.min(top + BLOCK, a.height);
    for (let left = 0; left < a.width; left += BLOCK) {
      const right = Math.min(left + BLOCK, a.width);
      let difference = 0;
      for (let y = top; y < bottom; y++) {
        for (let i = (y * a.width + left) * 4; i < (y * a.width + right) * 4; i += 4) {
          const red = Math.abs(a.data[i] - b.data[i]);
          const green = Math.abs(a.data[i + 1] - b.data[i + 1]);
          const blue = Math.abs(a.data[i + 2] - b.data[i + 2]);
          if (Math.max(red, green, blue) >= STRONG) return false;
          difference += red + green + blue;
        }
      }
      if (difference > NOISE * 3 * (right - left) * (bottom - top)) return false;
    }
  }
  return true;
}

/**
 * The picture as a JPEG `width` pixels wide, or at its own width when that is smaller.
 * @param {Page} page Any open page; the browser does the resizing.
 * @param {Buffer} png
 * @param {number} width
 * @returns {Promise<Buffer>}
 */
export async function encode(page, png, width) {
  const url = await page.evaluate(async ({ source, width, quality }) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(width, image.naturalWidth);
    canvas.height = Math.round(image.naturalHeight * canvas.width / image.naturalWidth);
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  }, { source: dataUrl(png), width, quality: QUALITY });
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/**
 * The pixels of a PNG or JPEG, for `sameLook`.
 * @param {Page} page
 * @param {Buffer} bytes
 * @returns {Promise<Pixels>}
 */
export async function decode(page, bytes) {
  const { width, height, base64 } = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    // A string crosses from the browser far faster than an array of millions of numbers.
    let binary = '';
    for (let i = 0; i < data.length; i += 0x8000) {
      binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
    }
    return { width: canvas.width, height: canvas.height, base64: btoa(binary) };
  }, dataUrl(bytes));
  return { width, height, data: Buffer.from(base64, 'base64') };
}

/* The browser reads the format from the bytes, not from this type. */
const dataUrl = (bytes) => `data:image/png;base64,${bytes.toString('base64')}`;
