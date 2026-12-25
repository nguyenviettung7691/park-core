import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { carPictureUrl, mapPictureUrl } from '../ui/menu-pictures';
import { ENVIRONMENT_IDS } from '../world/environments';

/* The main menu's pictures (#133) must show the models the app ships today. */

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const served = (url) => resolve(root, `public${url}`);
const VEHICLES = ['sedan', 'cuv'];
const pictures = [
  ...ENVIRONMENT_IDS.map((id) => ({ name: `map-${id}`, url: mapPictureUrl(id), model: `/assets/environments/${id}.glb` })),
  ...VEHICLES.map((id) => ({ name: `car-${id}`, url: carPictureUrl(id), model: `/assets/vehicles/${id}.glb` })),
];
const recorded = () => JSON.parse(readFileSync(resolve(root, 'tools/menu-pictures.json'), 'utf8'));

describe('menu pictures', () => {
  it('has one for every map and car, and no other', () => {
    expect(Object.keys(recorded()).sort()).toEqual(pictures.map(({ name }) => name).sort());
  });

  it.each(pictures)('$name was taken from the current model', ({ name, model }) => {
    const hash = createHash('sha256').update(readFileSync(served(model))).digest('hex');
    expect(recorded()[name], `${model} has changed: run "npm run menu:pictures" and commit the pictures`).toBe(hash);
  });

  it.each(pictures)('$name is there and at most 60 KB', ({ url }) => {
    expect(existsSync(served(url))).toBe(true);
    expect(statSync(served(url)).size).toBeLessThanOrEqual(60 * 1024);
  });
});
