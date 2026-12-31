// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

describe('benchmark stylesheets', () => {
  it('benchmark CSS uses theme tokens only', () => {
    const css = read('style.css');
    expect(css).not.toMatch(/:root|^\s*(html|body|\*)[\s,{]/m);
    expect(css).not.toMatch(/--color-[\w-]+\s*:/);
    expect(css).toContain('var(--danger)');
  });

  it('standalone page loads the theme first', () => {
    const main = read('main.ts');
    const theme = main.indexOf("'../ui/theme.css'");
    const style = main.indexOf("'./style.css'");
    const base = main.indexOf("'./page-base.css'");
    expect(theme).toBeGreaterThanOrEqual(0);
    expect(theme).toBeLessThan(style);
    expect(style).toBeLessThan(base);
  });

  it('page base keeps hidden elements hidden', () => {
    expect(read('page-base.css')).toMatch(/\[hidden\]\s*\{[^}]*display:\s*none/);
  });

  it('dot pulse only runs when motion is allowed', () => {
    const css = read('style.css');
    const uses = [...css.matchAll(/animation:\s*bm-dot-pulse/g)];
    expect(uses).toHaveLength(1);
    const block = css.indexOf('@media (prefers-reduced-motion: no-preference)');
    expect(block).toBeGreaterThanOrEqual(0);
    const use = uses[0]!.index!;
    expect(use).toBeGreaterThan(block);
    expect(css.slice(block, use)).not.toMatch(/\n\}\n/);
  });

  it('measuring bar drops the popup shadow to keep the canvas uncomposited', () => {
    const css = read('style.css');
    const rule = css.match(/\.bm-bar\[data-state='measuring'\]\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/box-shadow:\s*none/);
    expect(rule![1]).not.toMatch(/backdrop-filter/);
  });

  it('embedded status card stays in flow instead of covering the form', () => {
    const css = read('style.css');
    const rule = css.match(/\.bm-root\[data-embedded='true'\]\s+\.bm-bar\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/position:\s*(sticky|static)/);
    expect(css.match(/\.bm-bar\s*\{([^}]*)\}/)![1]).toMatch(/position:\s*fixed/);
  });

  it('embedded status card is at the top of the page while a run covers it', () => {
    const css = read('style.css');
    const rule = css.match(/\.bm-root\[data-embedded='true'\] \.bm-bar:is\(\[data-state='loading'\], \[data-state='measuring'\]\)\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/position:\s*fixed/);
  });
});
