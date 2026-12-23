// Types for TypeScript that imports tools/guide/pictures.mjs.
import type { Page } from '@playwright/test';

export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** RGBA. */
  readonly data: Uint8Array | Uint8ClampedArray;
}

export function sameLook(a: Pixels, b: Pixels): boolean;
export function encode(page: Page, png: Buffer, width: number): Promise<Buffer>;
export function decode(page: Page, bytes: Buffer): Promise<Pixels>;
