import { globSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { normalizePaths, selectTests } from '../../tools/affected-tests.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const map = JSON.parse(readFileSync(join(root, 'tests/browser/affected-map.json'), 'utf8'));
const exists = () => true;
const select = (changed, existing = exists) => selectTests({ changed, existing, map });
const browserSpecs = readdirSync(join(root, 'tests/browser')).filter((name) => name.endsWith('.spec.ts'));

describe('affected test selection', () => {
  it('docs-only change selects smoke and no unit tests', () => {
    expect(select(['docs/x.md', 'README.md', '.github/workflows/pages.yml', 'LICENSE']))
      .toEqual({ unit: 'none', browser: { mode: 'smoke' } });
  });

  it('src/world change selects mapped specs and changed units', () => {
    const selection = select(['src/world/actors.ts']);
    expect(selection.unit).toBe('changed');
    expect(selection.browser.mode).toBe('selected');
    expect(selection.browser.specs).toEqual(expect.arrayContaining(['maps.spec.ts', 'npc-headlights.spec.ts']));
    expect(selection.browser.reasons['maps.spec.ts']).toContain('src/world/actors.ts');
  });

  it('shared src file selects full', () => {
    const selection = select(['src/world/actors.ts', 'src/app.ts']);
    expect(selection.browser.mode).toBe('full');
    expect(selection.browser.reasons).toContain('src/app.ts');
    expect(selection.unit).toBe('changed');
  });

  it('root html and configs select full', () => {
    for (const path of ['index.html', 'vite.config.ts', 'playwright.config.ts', 'package.json']) {
      const selection = select([path]);
      expect(selection.browser.mode, path).toBe('full');
      expect(selection.unit, path).toBe('full');
    }
  });

  it('test helper selects full', () => {
    expect(select(['tests/ui-journey.ts']).browser.mode).toBe('full');
    expect(select(['tests/browser/lesson-driver.ts']).browser.mode).toBe('full');
    expect(select(['tests/browser/fixtures/phase-8.ts']).browser.mode).toBe('full');
  });

  it('changed spec selects itself', () => {
    const selection = select(['tests/browser/weather.spec.ts']);
    expect(selection.browser).toEqual({
      mode: 'selected', specs: ['weather.spec.ts'], reasons: { 'weather.spec.ts': ['tests/browser/weather.spec.ts'] },
    });
    expect(selection.unit).toBe('full');
  });

  it('deleted spec is not selected', () => {
    expect(select(['tests/browser/weather.spec.ts'], () => false).browser).toEqual({ mode: 'smoke' });
  });

  it('deleted unmapped src file selects full', () => {
    expect(select(['src/old-module.ts'], () => false).browser.mode).toBe('full');
  });

  it('public/assets change runs full unit tests and the asset specs', () => {
    const selection = select(['public/assets/vehicles/sedan.glb']);
    expect(selection.unit).toBe('full');
    expect(selection.browser.specs).toEqual(expect.arrayContaining(['asset-review.spec.ts', 'phase-8-assets.spec.ts']));
  });

  it('editing the selector itself selects no browser specs', () => {
    expect(select(['tools/affected-tests.mjs', 'tests/browser/affected-map.json', 'src/test/affected-tests.test.mjs']))
      .toEqual({ unit: 'full', browser: { mode: 'smoke' } });
  });

  it('normalizes CRLF and backslashes', () => {
    expect(normalizePaths(['src\\world\\a.ts\r', '', '  ', 'src/world/a.ts'])).toEqual(['src/world/a.ts']);
  });
});

describe('affected map guard', () => {
  const mapped = new Set(map.entries.flatMap((entry) => entry.specs));

  it('every browser spec is reachable from the map', () => {
    expect(browserSpecs.filter((spec) => !mapped.has(spec))).toEqual([]);
  });

  it('every mapped spec file exists', () => {
    expect([...mapped].filter((spec) => !browserSpecs.includes(spec))).toEqual([]);
  });

  it('every map glob matches an existing file', () => {
    const globs = [...map.ignore, ...map.entries.flatMap((entry) => entry.paths)];
    expect(globs.filter((glob) => globSync(glob, { cwd: root }).length === 0)).toEqual([]);
  });
});
