// Types for TypeScript that imports tools/guide/shots.mjs.
export interface Shot {
  readonly id: string;
  readonly group: 'ui' | 'drive' | 'fixture';
  readonly state: string;
  readonly args?: Record<string, unknown>;
  readonly crop?: string;
  readonly markers?: readonly string[];
  readonly width: 1280 | 800;
}

export const SHOTS: readonly Shot[];
