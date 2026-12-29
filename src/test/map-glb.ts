import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { EnvironmentId } from '../contracts';

interface GlbJson {
  readonly nodes: readonly { readonly name: string; readonly extras?: Readonly<Record<string, unknown>> }[];
}

/** What the checked-in model of a map says about itself, without its shapes. */
export function mapGlbJson(id: EnvironmentId): GlbJson {
  const bytes = readFileSync(resolve(`public/assets/environments/${id}.glb`));
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as GlbJson;
}
