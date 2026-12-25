// Types for TypeScript that imports tools/guide/shots.mjs.
export type Marker = string | { readonly selector: string; readonly place: 'above' | 'below' };

export interface Shot {
  readonly id: string;
  readonly group: 'ui' | 'drive' | 'fixture';
  readonly state: string;
  readonly args?: Record<string, unknown>;
  readonly window: readonly [width: number, height: number];
  readonly crop?: string;
  readonly margin?: number;
  readonly zoom?: 2;
  readonly markers?: readonly Marker[];
  readonly width: 1280 | 800 | 640;
}

export const SHOTS: readonly Shot[];
